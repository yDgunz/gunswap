import { PatternError } from './errors';
import { BODY } from './body';
import { solveBounce } from './bounce';
import { Flight } from './flight';
import { parseHandPaths } from './handPath';
import { HandTrack, type Carry, type HandPose } from './handTrack';
import { parseSiteswap, type Notation, type Side } from './notation';
import {
  defaultTurns, gripDirectionInto, PROP_SHAPES, ringTurn, Spin, type AxisMotion, type PropKind,
} from './props';
import { buildSchedule, lcm, type Schedule, type Toss, type Visit } from './schedule';
import { arrange, Frame, type Stance } from './stance';
import { toSurface, type Surface, type SurfaceSpec } from './surface';
import { add, addScaled, clamp, mod, normalize, scale, setInto, smoothstep, vec, type Vec3 } from './vec3';

/** Everything that defines a pattern. Plain data, so it can be stored, shared and compared. */
export interface PatternSpec {
  siteswap: string;
  /** Seconds per beat. Longer beats mean higher throws. */
  beat: number;
  /** Beats a prop spends in the hand. */
  dwell: number;
  /** Hand paths in centimetres. See `parseHandPaths`. */
  path: string;
  startingSide: Side;
  /** Dealt out to the props in turn. */
  props: PropKind[];
  /** Restitution of bounces, from 0 to 1. */
  bounciness: number;
  /** Jugglers without a stance here stand in a circle. */
  jugglers: Stance[];
  surfaces: SurfaceSpec[];
}

export const DEFAULT_SPEC: PatternSpec = {
  siteswap: '3',
  beat: 0.26,
  dwell: 0.8,
  path: '(30)(10)',
  startingSide: 'right',
  props: ['ball'],
  bounciness: 0.9,
  jugglers: [],
  surfaces: [],
};

export const DEFAULT_SPACING = 2.2;

export interface PropPose {
  position: Vec3;
  /** Unit vector along the prop's axis of symmetry. */
  axis: Vec3;
}

export const createPropPose = (): PropPose => ({ position: vec(), axis: vec(0, 1, 0) });
export const createHandPose = (): HandPose => ({
  position: vec(),
  palm: vec(0, 1, 0),
  fingers: vec(0, 0, -1),
});

/** Throws leave at least this much of a beat to fly, and hands this much to reach the next catch. */
const MIN_FLIGHT = 0.3;
const MIN_EMPTY = 0.25;
/** Gap between props thrown together, as a multiple of their radius. */
const MULTIPLEX_GAP = 2.1;

/** One leg of a prop's journey, in seconds from the start of the first beat. */
interface Segment {
  start: number;
  end: number;
  sampleInto(out: PropPose, time: number): void;
}

interface Orbit {
  start: number;
  duration: number;
  segments: Segment[];
}

/**
 * A pattern compiled into closed-form motion.
 *
 * Nothing is simulated or baked into frames: any prop or hand can be sampled at any
 * time, in any order, at any frame rate, without allocating.
 */
export class Pattern {
  readonly props: { kind: PropKind; orbit: number }[] = [];
  readonly frames: Frame[];
  readonly surfaces: Surface[];
  /** Seconds until every hand repeats. */
  readonly period: number;
  /** Seconds until every prop is back where it started. */
  readonly loop: number;

  readonly notation: Notation;
  readonly schedule: Schedule;
  private readonly orbits: Orbit[] = [];
  /** Which orbit each prop follows, and how many seconds ahead of its start it is. */
  private readonly tracks: { orbit: Orbit; lead: number }[] = [];
  private readonly hands: Record<Side, HandTrack>[];

  constructor(readonly spec: PatternSpec) {
    validate(spec);
    const notation = parseSiteswap(spec.siteswap);
    const schedule = buildSchedule(notation, parseHandPaths(spec.path), spec.startingSide);
    this.notation = notation;
    this.schedule = schedule;
    this.period = schedule.period * spec.beat;
    this.loop = this.period * schedule.orbits.reduce((n, o) => lcm(n, o.props), 1);

    const count = notation.jugglers.length;
    const circle = arrange(count, 'facing', DEFAULT_SPACING);
    this.frames = circle.map((stance, i) => new Frame(spec.jugglers[i] ?? stance));
    this.surfaces = spec.surfaces.map(toSurface);

    // Props are dealt out here because a club leaves the hand differently from a ball.
    const kinds = schedule.orbits.map((_, i) => spec.props[i % spec.props.length]);
    const compiler = new Compiler(spec, schedule, this.frames, this.surfaces, kinds);
    this.hands = this.frames.map((_, j) => ({
      left: compiler.handTrack(j, 'left'),
      right: compiler.handTrack(j, 'right'),
    }));
    schedule.orbits.forEach(({ props }, i) => {
      const orbit = compiler.orbit(i, this.hands);
      this.orbits.push(orbit);
      for (let k = 0; k < props; k++) {
        this.props.push({ kind: kinds[i], orbit: i });
        this.tracks.push({ orbit, lead: k * this.period });
      }
    });
  }

  get jugglerCount(): number {
    return this.frames.length;
  }

  sampleProp(out: PropPose, prop: number, time: number): void {
    const { orbit, lead } = this.tracks[prop];
    sampleOrbit(out, orbit, time + lead);
  }

  sampleHand(out: HandPose, juggler: number, side: Side, time: number): void {
    this.hands[juggler][side].sampleInto(out, time);
  }

  /** Each distinct path that props follow, and how long one trip round it takes. */
  get paths(): { duration: number; sampleInto(out: PropPose, time: number): void }[] {
    return this.orbits.map((orbit) => ({
      duration: orbit.duration,
      sampleInto: (out, time) => sampleOrbit(out, orbit, orbit.start + time),
    }));
  }

  /** Which beat of the siteswap, as written, is being thrown. */
  beatAt(time: number): number {
    return Math.floor(mod(time / this.spec.beat, this.notation.length));
  }
}

function sampleOrbit(out: PropPose, { start, duration, segments }: Orbit, time: number): void {
  const t = start + mod(time - start, duration);
  let lo = 0;
  let hi = segments.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (segments[mid].start <= t) lo = mid;
    else hi = mid - 1;
  }
  segments[lo].sampleInto(out, t);
}

function validate({ beat, dwell, bounciness, props }: PatternSpec): void {
  if (!(beat > 0)) throw new PatternError('The beat must be longer than zero');
  if (!(dwell > 0 && dwell < 2)) throw new PatternError('The dwell must be between 0 and 2 beats');
  if (!(bounciness > 0 && bounciness <= 1)) throw new PatternError('Bounciness must be between 0 and 1');
  if (props.length === 0) throw new PatternError('Choose at least one kind of prop');
}

const signOf = (side: Side): number => (side === 'left' ? -1 : 1);

interface Leg {
  flight: Flight;
  axis: AxisMotion;
  /** Spin rate in the thrower's and the catcher's hand, in radians per second. */
  tossRate: number;
  catchRate: number;
}

/** Turns a schedule into motion: first flights, then the hands that serve them, then prop orbits. */
class Compiler {
  private readonly kindOf = new Map<Toss, PropKind>();
  private readonly previous = new Map<Toss, Toss>();
  private readonly dwells = new Map<Visit, number>();
  private readonly legs = new Map<Toss, Leg>();

  constructor(
    private readonly spec: PatternSpec,
    private readonly schedule: Schedule,
    private readonly frames: Frame[],
    private readonly surfaces: Surface[],
    kinds: PropKind[],
  ) {
    schedule.orbits.forEach(({ tosses }, i) => {
      for (const toss of tosses) {
        this.kindOf.set(toss, kinds[i]);
        this.previous.set(toss.next, toss);
      }
    });
    for (const visit of schedule.visits) this.dwells.set(visit, this.dwellOf(visit));
    for (const visit of schedule.visits)
      for (const toss of visit.tosses) if (!toss.spec.held) this.legs.set(toss, this.legOf(toss));
  }

  /** Beats that a visit's props stay in the hand before being thrown. */
  private dwellOf(visit: Visit): number {
    const { visits, period } = this.schedule;
    const wanted = visit.tosses.find((t) => t.spec.dwell !== undefined)?.spec.dwell ?? this.spec.dwell;
    const gaps = visits
      .filter((v) => v.juggler === visit.juggler && v.side === visit.side)
      .map((v) => mod(v.beat - visit.beat, period) || period);
    const flights = visit.tosses.filter((t) => !t.spec.held).map((t) => t.spec.value);
    return Math.min(wanted, Math.min(...gaps) - MIN_EMPTY, Math.min(...flights) - MIN_FLIGHT);
  }

  private legOf(toss: Toss): Leg {
    const { spec, from, next } = toss;
    const to = next.from;
    const kind = this.kindOf.get(toss)!;
    const shape = PROP_SHAPES[kind];
    const duration = (spec.value - this.dwells.get(from)!) * this.spec.beat;

    const tossDirection = spec.spin?.handle
      ? this.frames[from.juggler].direction(
          // The handle is given for the right hand, and points away from the body of the club.
          normalize(vec(-spec.spin.handle[0] * signOf(from.side), -spec.spin.handle[1], -spec.spin.handle[2])),
        )
      : this.gripDirection(from, shape.thrown);
    const catchDirection = this.gripDirection(to, shape.caught);

    const release = this.inHand(toss, this.world(from, from.path.carry.at(-1)!));
    const arrival = this.inHand(next, this.world(to, to.path.carry[0]));
    const start = addScaled(release, tossDirection, shape.grip);
    const end = addScaled(arrival, catchDirection, shape.grip);
    const flight = spec.bounce ? this.bounceFlight(toss, start, end, duration) : Flight.direct(start, end, duration);

    const right = this.right(from);
    if (kind !== 'club')
      return { flight, axis: ringTurn(right, this.right(to)), tossRate: 0, catchRate: 0 };
    const spin = new Spin(tossDirection, catchDirection, right, spec.spin?.turns ?? defaultTurns(spec));
    return {
      flight,
      axis: spin,
      tossRate: spin.rate(duration, right),
      catchRate: spin.rate(duration, this.right(to)),
    };
  }

  private bounceFlight(toss: Toss, from: Vec3, to: Vec3, duration: number): Flight {
    try {
      return solveBounce({
        from,
        to,
        duration,
        bounce: toss.spec.bounce!,
        surfaces: this.surfaces,
        radius: PROP_SHAPES[this.kindOf.get(toss)!].radius,
        bounciness: this.spec.bounciness,
      });
    } catch (error) {
      if (error instanceof PatternError) throw new PatternError(error.message, toss.spec.at);
      throw error;
    }
  }

  handTrack(juggler: number, side: Side): HandTrack {
    const { beat } = this.spec;
    const visits = this.schedule.visits.filter((v) => v.juggler === juggler && v.side === side);
    const carries = visits.map((visit): Carry => {
      const thrown = visit.tosses.filter((t) => !t.spec.held);
      const caught = visit.tosses.map((t) => this.previous.get(t)!).filter((t) => !t.spec.held);
      return {
        start: visit.beat * beat,
        end: (visit.beat + this.dwells.get(visit)!) * beat,
        carry: visit.path.carry.map((p) => this.world(visit, p)),
        empty: visit.path.empty.map((p) => this.world(visit, p)),
        catchVelocity: average(caught.map((t) => this.legs.get(t)!.flight.catchVelocity)),
        tossVelocity: average(thrown.map((t) => this.legs.get(t)!.flight.tossVelocity)),
        catchGrip: caught[0]?.spec.catch ?? 'standard',
        tossGrip: thrown[0]?.spec.toss ?? 'standard',
      };
    });
    return new HandTrack(carries, this.schedule.period * beat, this.frames[juggler], signOf(side));
  }

  orbit(index: number, hands: Record<Side, HandTrack>[]): Orbit {
    const { beat } = this.spec;
    const { tosses } = this.schedule.orbits[index];
    const segments: Segment[] = [];
    const start = tosses[0].from.beat;
    let at = start;
    for (const toss of tosses) {
      const { from, spec } = toss;
      const released = at + (spec.held ? spec.value : this.dwells.get(from)!);
      const caught = at + spec.value;
      segments.push(this.carrySegment(toss, at * beat, released * beat, hands[from.juggler][from.side]));
      if (!spec.held) {
        const leg = this.legs.get(toss)!;
        segments.push({
          start: released * beat,
          end: caught * beat,
          sampleInto(out, time) {
            const t = time - this.start;
            leg.flight.positionInto(out.position, t);
            leg.axis.sampleInto(out.axis, t / leg.flight.duration);
          },
        });
      }
      at = caught;
    }
    return { start: start * beat, duration: (at - start) * beat, segments };
  }

  /** A prop in the hand: it goes where the hand goes, while rolling from its catch to its throw angle. */
  private carrySegment(toss: Toss, start: number, end: number, hand: HandTrack): Segment {
    const { spec, from, next } = toss;
    const kind = this.kindOf.get(toss)!;
    const shape = PROP_SHAPES[kind];
    const before = this.previous.get(toss)!;
    const wasHeld = before.spec.held;
    const angleIn = wasHeld ? shape.resting : shape.caught;
    const angleOut = spec.held ? shape.resting : shape.thrown;
    const span = end - start;
    // Give with the spin of the catch and wind up for the throw, within what a wrist can do.
    const wrist = (rate: number) => clamp(rate * span, -1.6, 1.6);
    const rollIn = wasHeld ? 0 : wrist(this.legs.get(before)!.catchRate);
    const rollOut = spec.held ? 0 : wrist(this.legs.get(toss)!.tossRate);

    const side = signOf(from.side);
    const { stance } = this.frames[from.juggler];
    const cos = Math.cos((stance.facing * Math.PI) / 180);
    const sin = Math.sin((stance.facing * Math.PI) / 180);
    const right = this.right(from);
    const offsetIn = this.inHand(toss, vec());
    const offsetOut = spec.held ? this.inHand(next, vec()) : offsetIn;
    // An explicit handle direction overrides the usual throw angle, so blend into it.
    const custom = kind === 'club' && !spec.held && spec.spin?.handle ? this.legs.get(toss)!.axis : undefined;
    const release = vec();
    custom?.sampleInto(release, 0);

    const grip = vec();
    return {
      start,
      end,
      sampleInto(out, time) {
        const u = clamp((time - start) / span, 0, 1);
        const v = 1 - u;
        const blend = smoothstep(u);
        hand.positionInto(out.position, time);
        out.position.x += offsetIn.x + (offsetOut.x - offsetIn.x) * blend;
        out.position.z += offsetIn.z + (offsetOut.z - offsetIn.z) * blend;
        if (kind === 'ball') return setInto(out.axis, right.x, right.y, right.z);

        const angle = angleIn * (1 - blend) + angleOut * blend + rollIn * u * v * v - rollOut * u * u * v;
        gripDirectionInto(grip, angle, side);
        const l = Math.hypot(grip.x, grip.y, grip.z);
        setInto(grip, (grip.x * cos - grip.z * sin) / l, grip.y / l, (grip.x * sin + grip.z * cos) / l);
        if (custom) {
          setInto(
            grip,
            grip.x + (release.x - grip.x) * blend,
            grip.y + (release.y - grip.y) * blend,
            grip.z + (release.z - grip.z) * blend,
          );
          const m = Math.hypot(grip.x, grip.y, grip.z) || 1;
          setInto(grip, grip.x / m, grip.y / m, grip.z / m);
        }
        out.position.x += grip.x * shape.grip;
        out.position.y += grip.y * shape.grip;
        out.position.z += grip.z * shape.grip;
        if (kind === 'club') setInto(out.axis, grip.x, grip.y, grip.z);
        else setInto(out.axis, right.x, right.y, right.z);
      },
    };
  }

  /** A hand path waypoint in world space. */
  private world(visit: Visit, point: Vec3): Vec3 {
    const mirrored = vec(point.x * signOf(visit.side), point.y + BODY.handHeight, point.z);
    return this.frames[visit.juggler].point(mirrored);
  }

  /** Shifts a hand position sideways to make room for the other props in a multiplex. */
  private inHand(toss: Toss, hand: Vec3): Vec3 {
    const { tosses } = toss.from;
    const gap = PROP_SHAPES[this.kindOf.get(toss)!].radius * MULTIPLEX_GAP;
    return addScaled(hand, this.right(toss.from), (toss.slot - (tosses.length - 1) / 2) * gap);
  }

  private right(visit: Visit): Vec3 {
    return this.frames[visit.juggler].direction(vec(1, 0, 0));
  }

  private gripDirection(visit: Visit, angle: number): Vec3 {
    const direction = vec();
    gripDirectionInto(direction, angle, signOf(visit.side));
    return this.frames[visit.juggler].direction(normalize(direction));
  }
}

function average(vectors: Vec3[]): Vec3 | undefined {
  if (vectors.length === 0) return undefined;
  return scale(vectors.reduce(add), 1 / vectors.length);
}
