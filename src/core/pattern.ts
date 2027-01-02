import { PatternError } from './errors';
import { BODY } from './body';
import { solveBounce } from './bounce';
import { fall, Flight, GRAVITY } from './flight';
import { parseHandPaths } from './handPath';
import { HandTrack, hermiteInto, type Carry, type HandPose, type Knot } from './handTrack';
import { parseSiteswap, type Notation, type Side } from './notation';
import {
  defaultTurns, gripDirectionInto, PROP_SHAPES, ringTurn, Spin, type AxisMotion, type PropKind,
} from './props';
import { buildSchedule, lcm, type Schedule, type Toss, type Visit } from './schedule';
import { arrange, Frame, type Stance } from './stance';
import { toSurface, type Surface, type SurfaceSpec } from './surface';
import { add, addScaled, clamp, dot, mod, normalize, scale, setInto, smoothstep, sub, vec, type Vec3 } from './vec3';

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
  /** 1 while in play, fading to 0 as the prop leaves. */
  presence: number;
  /** 1 in the air and 0 in a hand, changing just inside each end of a carry. */
  loose: number;
}

export const createPropPose = (): PropPose => ({ position: vec(), axis: vec(0, 1, 0), presence: 1, loose: 1 });
export const createHandPose = (): HandPose => ({
  position: vec(),
  palm: vec(0, 1, 0),
  fingers: vec(0, 0, -1),
  grip: 0,
  kind: 'ball',
  nextKind: 'ball',
  change: 0,
  lean: vec(0, 0, -1),
});

/** Throws leave at least this much of a beat to fly, and hands this much to reach the next catch. */
const MIN_FLIGHT = 0.3;
const MIN_EMPTY = 0.25;
/** How far a prop would turn at full speed in the time a wrist takes to follow it, in radians. It turns about a seventh of this. */
const WRIST_TURN = 1.5;
/** Short enough for the turn of a prop to be steady, in seconds. */
const INSTANT = 1e-4;
/** How long a prop takes to be fully in a hand, or out of it, in seconds. */
const TAKE = 0.07;
/** How much higher than usual balls are clawed, in metres. Any lower, and hands can't point up to let them by. */
const CLAW_HEIGHT = 0.18;
/** Gap between props thrown together, as a multiple of their radius. */
const MULTIPLEX_GAP = 2.4;

/** How far above the hands props go when they leave, and come from when they enter, in metres. */
const SKY = 2.7;
/** A long pattern, that changes as it goes along, has at least this many beats. */
const ROUTINE = 40;
/** A juggler with nothing to do for this many seconds leaves, if there are others. */
const LONG_ABSENCE = 7;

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
  bounces: Omit<Bounce, 'prop'>[];
}

/** A prop hitting a surface. */
export interface Bounce {
  /** In seconds. */
  time: number;
  prop: number;
  /** Who threw it. */
  juggler: number;
  /** Which surface, by its place in the pattern's list. */
  surface: number;
  position: Vec3;
  /** How fast it goes into the surface, in metres per second. */
  speed: number;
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
  /** When each juggler is away, and when anything is on its way to or from a bounce. In seconds. */
  private readonly absences: Span[][];
  private readonly bounceSpans: Span[];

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

    const { beat } = spec;
    this.absences = this.frames.map((_, j) => {
      const visits = schedule.visits.filter((v) => v.juggler === j);
      return this.frames.length === 1
        ? []
        : visits
            .map((v, i): Span => {
              const next = visits[i + 1]?.beat ?? visits[0].beat + schedule.period;
              return { start: (v.beat + 1) * beat, end: next * beat };
            })
            .filter((gap) => gap.end - gap.start > LONG_ABSENCE);
    });
    this.bounceSpans = schedule.visits.flatMap((v) =>
      v.tosses
        .filter((t) => t.spec.bounce)
        .map((t) => ({ start: v.beat * beat, end: (v.beat + t.beats) * beat })),
    );
  }

  get jugglerCount(): number {
    return this.frames.length;
  }

  /** Whether it is a string of different tricks, instead of one that repeats. */
  get isRoutine(): boolean {
    return this.notation.length >= ROUTINE && !this.isSong;
  }

  /** Whether it plays a tune. Only then do surfaces have notes of their own. */
  get isSong(): boolean {
    return this.surfaces.some((s) => s.note !== undefined);
  }

  /** Seconds worth playing before it is all the same again. In a routine or a song, never mind which prop is which. */
  get span(): number {
    return this.isRoutine || this.isSong ? this.period : this.loop;
  }

  /** Whether a juggler is there: 1 if so, 0 if not, and in between as they come and go. */
  jugglerPresence(juggler: number, time: number): number {
    for (const { start, end } of this.absences[juggler]) {
      const into = mod(time - start, this.period);
      const left = end - start - into;
      if (left > 0) return clamp(Math.max(1 - (into - 0.8) / 1.6, 1 - (left - 0.7) / 1.6), 0, 1);
    }
    return 1;
  }

  /** How much the surfaces matter: 1 while anything is bouncing, fading out before and after. */
  bouncing(time: number): number {
    if (!this.isRoutine) return 1;
    let level = 0;
    for (const { start, end } of this.bounceSpans) {
      const into = mod(time - start, this.period);
      const after = into - (end - start);
      if (after <= 0) return 1;
      level = Math.max(level, 1 - after, 1 - (this.period - into));
    }
    return level;
  }

  sampleProp(out: PropPose, prop: number, time: number): void {
    const { orbit, lead } = this.tracks[prop];
    sampleOrbit(out, orbit, time + lead);
  }

  sampleHand(out: HandPose, juggler: number, side: Side, time: number): void {
    this.hands[juggler][side].sampleInto(out, time);
  }

  get hasBounces(): boolean {
    return this.bounceSpans.length > 0;
  }

  /** Every bounce from one time up to another. */
  bouncesBetween(from: number, to: number): Bounce[] {
    return this.tracks.flatMap(({ orbit, lead }, prop) =>
      orbit.bounces.flatMap((bounce) => {
        const times: Bounce[] = [];
        for (let time = from + mod(bounce.time - lead - from, orbit.duration); time < to; time += orbit.duration)
          times.push({ ...bounce, time, prop });
        return times;
      }),
    );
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

interface Span {
  start: number;
  end: number;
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
  out.presence = out.loose = 1;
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
  /** For a prop that goes away: how it comes back. */
  back?: Leg;
}

/** Sets which way a prop leans at a time while it's held. */
type Lean = (out: Vec3, time: number) => void;

/** Turns a schedule into motion: first flights, then the hands that serve them, then prop orbits. */
class Compiler {
  private readonly kindOf = new Map<Toss, PropKind>();
  private readonly previous = new Map<Toss, Toss>();
  private readonly dwells = new Map<Visit, number>();
  private readonly legs = new Map<Toss, Leg>();
  private readonly carries = new Map<Visit, Vec3[]>();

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
    for (const visit of schedule.visits) {
      this.dwells.set(visit, this.dwellOf(visit));
      this.carries.set(visit, this.carryOf(visit));
    }
    for (const visit of schedule.visits)
      for (const toss of visit.tosses) if (!toss.spec.held) this.legs.set(toss, this.legOf(toss));
  }

  /** Waypoints from catch to throw in world space, higher up at either end if that is a claw. */
  private carryOf(visit: Visit): Vec3[] {
    const { carry } = visit.path;
    const clawed = (tosses: Toss[], end: 'catch' | 'toss') =>
      tosses.some((t) => this.kindOf.get(t) === 'ball' && !t.spec.held && t.spec[end] === 'claw') ? CLAW_HEIGHT : 0;
    const [caught, thrown] = [clawed(visit.tosses.map((t) => this.previous.get(t)!), 'catch'), clawed(visit.tosses, 'toss')];
    // A path with one point is caught and thrown in the same place.
    const last = Math.max(1, carry.length - 1);
    return (carry.length > 1 ? carry : [carry[0], carry[0]]).map((p, i) => {
      const point = this.world(visit, p);
      return { ...point, y: point.y + caught + ((thrown - caught) * i) / last };
    });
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
    if (toss.spec.leaves) return this.awayAndBack(toss);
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
      : this.endDirection(from, kind, 'thrown');
    const catchDirection = this.endDirection(to, kind, 'caught');

    const release = this.inHand(toss, this.carries.get(from)!.at(-1)!);
    const arrival = this.inHand(next, this.carries.get(to)![0]);
    const start = addScaled(release, tossDirection, shape.grip);
    const end = addScaled(arrival, catchDirection, shape.grip);
    const flight = spec.bounce ? this.bounceFlight(toss, start, end, duration) : Flight.direct(start, end, duration);

    const right = this.right(from);
    if (kind !== 'club')
      return { flight, axis: ringTurn(right, this.right(to)), tossRate: 0, catchRate: 0 };
    // Clubs keep to the plane they are thrown in, so if a path says where they point, spin them along that way.
    const forwards = add(tossDirection, catchDirection);
    const across = vec(-forwards.z, 0, forwards.x);
    const isAimed = (aimAt(from, 'thrown') || aimAt(to, 'caught')) && Math.hypot(across.x, across.z) > 0.2;
    const spin = new Spin(tossDirection, catchDirection, isAimed ? normalize(across) : right, spec.spin?.turns ?? defaultTurns(spec));
    return {
      flight,
      axis: spin,
      tossRate: spin.rate(duration, right),
      catchRate: spin.rate(duration, this.right(to)),
    };
  }

  /** Up out of sight, and later down again into another hand. Both take as long as falling does. */
  private awayAndBack(toss: Toss): Leg {
    const { from, next } = toss;
    const kind = this.kindOf.get(toss)!;
    const shape = PROP_SHAPES[kind];
    const duration = Math.min(Math.sqrt((2 * SKY) / GRAVITY), toss.beats * this.spec.beat * 0.4);
    const half = (visit: Visit, hand: Vec3, which: 'thrown' | 'caught', up: boolean): Leg => {
      const right = this.right(visit);
      const grip = this.endDirection(visit, kind, which);
      const near = addScaled(hand, grip, shape.grip);
      const far = add(near, addScaled(vec(0, SKY, 0), right, signOf(visit.side) * 0.25));
      const spin = kind === 'club' ? new Spin(grip, grip, right, 1) : undefined;
      const rate = spin?.rate(duration, right) ?? 0;
      return {
        flight: up ? Flight.direct(near, far, duration) : Flight.direct(far, near, duration),
        axis: spin ?? ringTurn(right, right),
        tossRate: rate,
        catchRate: rate,
      };
    };
    const to = next.from;
    return {
      ...half(from, this.inHand(toss, this.carries.get(from)!.at(-1)!), 'thrown', true),
      back: half(to, this.inHand(next, this.carries.get(to)![0]), 'caught', false),
    };
  }

  /** The part of a toss that ends in a hand. */
  private arrival(toss: Toss): Leg {
    const leg = this.legs.get(toss)!;
    return leg.back ?? leg;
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
      const start = visit.beat * beat;
      const end = start + this.dwells.get(visit)! * beat;
      const lean = this.lean(visit.tosses[0], start, end);
      const catchVelocity = average(caught.map((t) => this.arrival(t).flight.catchVelocity));
      const tossVelocity = average(thrown.map((t) => this.legs.get(t)!.flight.tossVelocity));
      return {
        start,
        end,
        carry: this.carries.get(visit)!,
        empty: visit.path.empty.map((p) => this.world(visit, p)),
        catchVelocity,
        tossVelocity,
        meet: catchVelocity && this.heldVelocity(catchVelocity, visit.tosses[0], lean, start, start + INSTANT),
        release: tossVelocity && this.heldVelocity(tossVelocity, visit.tosses[0], lean, end - INSTANT, end),
        catchGrip: caught[0]?.spec.catch ?? 'standard',
        tossGrip: thrown[0]?.spec.toss ?? 'standard',
        kind: this.kindOf.get(visit.tosses[0])!,
        lean,
      };
    });
    return new HandTrack(carries, this.schedule.period * beat, this.frames[juggler], signOf(side));
  }

  orbit(index: number, hands: Record<Side, HandTrack>[]): Orbit {
    const { beat } = this.spec;
    const { tosses } = this.schedule.orbits[index];
    const segments: Segment[] = [];
    const bounces: Orbit['bounces'] = [];
    const start = tosses[0].from.beat;
    let at = start;
    for (const toss of tosses) {
      const { from, spec } = toss;
      const released = at + (spec.held ? toss.beats : this.dwells.get(from)!);
      const caught = at + toss.beats;
      segments.push(this.carrySegment(toss, at * beat, released * beat, hands[from.juggler][from.side]));
      if (!spec.held) {
        const leg = this.legs.get(toss)!;
        if (leg.back) segments.push(...awaySegments(leg, leg.back, released * beat, caught * beat));
        else segments.push(flightSegment(leg, released * beat));
        spec.bounce?.surfaces.forEach((surface, i) => {
          const [before, after] = [leg.flight.arcs[i], leg.flight.arcs[i + 1]];
          const incoming = fall(before.velocity, after.start - before.start);
          const speed = Math.abs(dot(incoming, this.surfaces[surface].normal));
          bounces.push({ time: released * beat + after.start, juggler: from.juggler, surface, position: after.position, speed });
        });
      }
      at = caught;
    }
    return { start: start * beat, duration: (at - start) * beat, segments, bounces };
  }

  /** A prop that turns as it's thrown is moving at one speed in the middle, and another where it is held. */
  private heldVelocity(middle: Vec3, toss: Toss, lean: Lean, from: number, to: number): Vec3 {
    const reach = PROP_SHAPES[this.kindOf.get(toss)!].grip;
    if (!reach) return middle;
    const [before, after] = [vec(), vec()];
    lean(before, from);
    lean(after, to);
    const rate = reach / (to - from);
    return addScaled(addScaled(middle, after, -rate), before, rate);
  }

  /** Which way a prop leans while in the hand, as it rolls from its catch to its throw angle. */
  private lean(toss: Toss, start: number, end: number): Lean {
    const { spec, from } = toss;
    const kind = this.kindOf.get(toss)!;
    const shape = PROP_SHAPES[kind];
    const before = this.previous.get(toss)!;
    const wasHeld = before.spec.held;
    const angleIn = wasHeld ? shape.resting : shape.caught;
    const angleOut = spec.held ? shape.resting : shape.thrown;
    const span = end - start;
    // Give with the spin of the catch and wind up for the throw, for no longer than a wrist can.
    const rateIn = wasHeld ? 0 : this.arrival(before).catchRate;
    const rateOut = spec.held ? 0 : this.legs.get(toss)!.tossRate;
    const timeIn = Math.min(span / 2, WRIST_TURN / Math.abs(rateIn));
    const timeOut = Math.min(span / 2, WRIST_TURN / Math.abs(rateOut));

    const side = signOf(from.side);
    const { stance } = this.frames[from.juggler];
    const cos = Math.cos((stance.facing * Math.PI) / 180);
    const sin = Math.sin((stance.facing * Math.PI) / 180);
    // An explicit handle direction overrides the usual throw angle, so blend into it.
    const custom = kind === 'club' && !spec.held && spec.spin?.handle ? this.legs.get(toss)!.axis : undefined;
    const release = vec();
    custom?.sampleInto(release, 0);

    const plain = (out: Vec3, time: number) => {
      const u = clamp((time - start) / span, 0, 1);
      const blend = smoothstep(u);
      // Each turns at just the rate of the flight where they meet, and has no effect at its other end.
      const i = Math.min(1, (u * span) / timeIn);
      const o = Math.min(1, ((1 - u) * span) / timeOut);
      const angle = angleIn * (1 - blend) + angleOut * blend
        + rateIn * timeIn * i * (1 - i) ** 2 - rateOut * timeOut * o * (1 - o) ** 2;
      gripDirectionInto(out, angle, side);
      const l = Math.hypot(out.x, out.y, out.z);
      setInto(out, (out.x * cos - out.z * sin) / l, out.y / l, (out.x * sin + out.z * cos) / l);
      if (!custom) return;
      setInto(
        out,
        out.x + (release.x - out.x) * blend,
        out.y + (release.y - out.y) * blend,
        out.z + (release.z - out.z) * blend,
      );
      const m = Math.hypot(out.x, out.y, out.z) || 1;
      setInto(out, out.x / m, out.y / m, out.z / m);
    };
    const isAimed = from.path.aims.some(Boolean) || aimAt(before.from, 'thrown') || aimAt(toss.next.from, 'caught');
    return kind === 'club' && isAimed ? this.flourish(toss, plain, start) : plain;
  }

  /** The way a club leans when its path says where to point it, between its usual catch and throw. */
  private flourish(toss: Toss, plain: Lean, start: number): Lean {
    const visit = toss.from;
    const before = this.previous.get(toss)!;
    const aims = visit.path.aims.length > 1 ? visit.path.aims : [visit.path.aims[0], visit.path.aims[0]];
    const last = aims.length - 1;
    // One that stays in the hand is still for the rest of its time there, as the hand is.
    const end = start + this.dwells.get(visit)! * this.spec.beat;
    const at = (time: number) => {
      const out = vec();
      plain(out, time);
      return out;
    };
    const points = aims.flatMap((aim, i) => {
      const time = start + ((end - start) * i) / last;
      // One that isn't in flight before or after rests as it usually does.
      const isStill = (i === 0 && before.spec.held) || (i === last && toss.spec.held);
      if (aim && !isStill) return [{ time, position: this.aimed(visit, aim) }];
      return i === 0 || i === last ? [{ time, position: at(time) }] : [];
    });
    const between = (a: Vec3, b: Vec3, seconds: number) => scale(sub(b, a), 1 / seconds);
    const knots = points.map((p, i): Knot => ({
      ...p,
      // Meet the spin of the flights, and otherwise head from one direction towards the next.
      velocity:
        i === 0 ? (before.spec.held ? vec() : turning(this.arrival(before), 1))
        : i === points.length - 1 ? (toss.spec.held ? vec() : turning(this.legs.get(toss)!, 0))
        : between(points[i - 1].position, points[i + 1].position, points[i + 1].time - points[i - 1].time),
    }));
    return (out, time) => {
      let i = 1;
      if (toss.spec.held && time >= end) return plain(out, time);
      while (i < knots.length - 1 && knots[i].time < time) i++;
      hermiteInto(out, knots[i - 1], knots[i], time);
      const l = Math.hypot(out.x, out.y, out.z) || 1;
      setInto(out, out.x / l, out.y / l, out.z / l);
    };
  }

  /** A prop in the hand goes where the hand goes. */
  private carrySegment(toss: Toss, start: number, end: number, hand: HandTrack): Segment {
    const { spec, from, next } = toss;
    const kind = this.kindOf.get(toss)!;
    const right = this.right(from);
    const reach = PROP_SHAPES[kind].grip;
    const offsetIn = this.inHand(toss, vec());
    const offsetOut = spec.held ? this.inHand(next, vec()) : offsetIn;
    const lean = this.lean(toss, start, end);
    const grip = vec();
    return {
      start,
      end,
      sampleInto(out, time) {
        const blend = smoothstep(clamp((time - start) / (end - start), 0, 1));
        out.loose = smoothstep(clamp(1 - Math.min(time - start, end - time) / TAKE, 0, 1));
        hand.positionInto(out.position, time);
        out.position.x += offsetIn.x + (offsetOut.x - offsetIn.x) * blend;
        out.position.z += offsetIn.z + (offsetOut.z - offsetIn.z) * blend;
        if (kind === 'ball') return setInto(out.axis, right.x, right.y, right.z);
        lean(grip, time);
        out.position.x += grip.x * reach;
        out.position.y += grip.y * reach;
        out.position.z += grip.z * reach;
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

  /** Which way a prop points as it is caught or thrown. */
  private endDirection(visit: Visit, kind: PropKind, which: 'thrown' | 'caught'): Vec3 {
    const aim = kind === 'club' && aimAt(visit, which);
    return aim ? this.aimed(visit, aim) : this.gripDirection(visit, PROP_SHAPES[kind][which]);
  }

  /** A direction from a hand path in world space. */
  private aimed(visit: Visit, aim: Vec3): Vec3 {
    return this.frames[visit.juggler].direction(vec(aim.x * signOf(visit.side), aim.y, aim.z));
  }

  private gripDirection(visit: Visit, angle: number): Vec3 {
    const direction = vec();
    gripDirectionInto(direction, angle, signOf(visit.side));
    return this.frames[visit.juggler].direction(normalize(direction));
  }
}

/** Which way a hand path says to point a club as it is caught or thrown, if it does. */
const aimAt = ({ path }: Visit, which: 'thrown' | 'caught'): Vec3 | undefined => path.aims.at(which === 'thrown' ? -1 : 0);

/** How fast the direction of a prop changes as it leaves a hand, at 0, or reaches one, at 1. */
function turning({ axis, flight }: Leg, end: 0 | 1): Vec3 {
  const [a, b] = [vec(), vec()];
  const part = INSTANT / flight.duration;
  axis.sampleInto(a, end - end * part);
  axis.sampleInto(b, end + (1 - end) * part);
  return scale(sub(b, a), 1 / INSTANT);
}

const flightSegment = (leg: Leg, start: number): Segment => ({
  start,
  end: start + leg.flight.duration,
  sampleInto(out, time) {
    const t = time - start;
    leg.flight.positionInto(out.position, t);
    leg.axis.sampleInto(out.axis, t / leg.flight.duration);
  },
});

/** Fades out on the way up, waits out of sight, and fades in on the way down. */
function awaySegments(out: Leg, back: Leg, start: number, end: number): Segment[] {
  const fade = (leg: Leg, from: number, rising: boolean): Segment => {
    const flight = flightSegment(leg, from);
    return {
      ...flight,
      sampleInto(pose, time) {
        flight.sampleInto(pose, time);
        const u = (time - from) / leg.flight.duration;
        pose.presence = smoothstep(clamp((rising ? 1 - u : u) / 0.45, 0, 1));
      },
    };
  };
  const [gone, returning] = [start + out.flight.duration, end - back.flight.duration];
  const [a, b] = [vec(), vec()];
  out.flight.positionInto(a, out.flight.duration);
  back.flight.positionInto(b, 0);
  const hidden: Segment = {
    start: gone,
    end: returning,
    sampleInto(pose, time) {
      const u = (time - gone) / (returning - gone);
      setInto(pose.position, a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u, a.z + (b.z - a.z) * u);
      setInto(pose.axis, 0, 1, 0);
      pose.presence = 0;
    },
  };
  return [fade(out, start, true), hidden, fade(back, returning, false)];
}

function average(vectors: Vec3[]): Vec3 | undefined {
  if (vectors.length === 0) return undefined;
  return scale(vectors.reduce(add), 1 / vectors.length);
}
