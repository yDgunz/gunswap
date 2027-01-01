import type { Grip } from './notation';
import type { PropKind } from './props';
import type { Frame } from './stance';
import {
  add, addScaled, Arc, clamp, dot, length, lerp, mod, normalize, scale, setInto, smoothstep, sub, vec, type Vec3,
} from './vec3';

/** Where a hand is and which way it is turned. Reused between frames, so copy it to keep it. */
export interface HandPose {
  position: Vec3;
  /** Unit vector out of the palm. */
  palm: Vec3;
  /** Rough direction of the fingers. Not necessarily square to the palm. */
  fingers: Vec3;
  /** How far closed it is: 1 around a prop, 0 at ease, and -1 with its fingers spread, just after a throw. */
  grip: number;
  /** What it is shaped to hold, and what it is changing to be ready for next, from 0 to 1. */
  kind: PropKind;
  nextKind: PropKind;
  change: number;
  /** Unit vector from the hand to the middle of what it holds, or is about to. */
  lean: Vec3;
}

/** A visit as the hand experiences it, in world space and seconds. */
export interface Carry {
  start: number;
  end: number;
  /** Waypoints from catch to throw, then on the way to the next catch. */
  carry: Vec3[];
  empty: Vec3[];
  /** Average velocity of the props as they arrive and leave. Undefined for props that just stay held. */
  catchVelocity?: Vec3;
  tossVelocity?: Vec3;
  /** The same for the part of them that is held, which is what the hand moves with. */
  meet?: Vec3;
  release?: Vec3;
  catchGrip: Grip;
  tossGrip: Grip;
  /** What is held, if anything is. */
  kind?: PropKind;
  /** Sets the direction from the hand to the middle of it, at a time while it is held. */
  lean?: (out: Vec3, time: number) => void;
}

export interface Knot {
  time: number;
  position: Vec3;
  velocity: Vec3;
}

interface Turn {
  start: number;
  end: number;
  palm: Arc | Roll;
  fingers: Arc;
}

/** Hands give with the props they catch, but only up to this much overshoot, in metres. */
const MAX_FOLLOW = 0.42;
/**
 * Hands always get up to the speed of a throw. The faster it is, the less time that takes, so that they
 * never scoop far below the path or carry on far beyond it. This is speed times time, in metres.
 */
const SWING = 0.45;
/** Slowing down again can take a little longer. */
const FOLLOW_THROUGH = 0.5;
/** So can getting up to the speed of a catch. */
const REACH = 0.5;
/** How much of that is between the path and where the swing starts and ends. */
const SWING_DEPTH = 0.07;
/** How far a hand sinks below the straight line to its next catch. */
const EMPTY_DIP = 0.035;
/** With longer than this until its next catch, a hand comes to rest, after and until `SETTLE`. In seconds. */
const LONG_WAIT = 1.8;
const SETTLE = 0.6;
/** With longer than this, it drifts evenly across, without swinging up or down on the way. */
const WAIT = 0.75;

/** When a hand has hold of something, and when it next will. */
interface Hold {
  start: number;
  end: number;
  next: number;
  caught: boolean;
  thrown: boolean;
  /** Whether there is anything to hold at all. */
  full: boolean;
  kind: PropKind;
  nextKind: PropKind;
  /** Which way what is held leans, at a time while it is. */
  lean?: (out: Vec3, time: number) => void;
  /** Which way it leans as it leaves, and as the next thing arrives. */
  leaving: Vec3;
  /** How fast it is turning then, which hands go along with. */
  parting: Vec3;
  meeting: Vec3;
  arriving: Vec3;
}

function leanAt({ lean }: Carry, time: number): Vec3 {
  const out = vec(0, 0, -1);
  lean?.(out, time);
  return out;
}

const INSTANT = 1e-4;

/** How fast what a hand holds is turning, just after a time. */
function leaningAt(carry: Carry, time: number): Vec3 {
  return scale(sub(leanAt(carry, time + INSTANT), leanAt(carry, time)), 1 / INSTANT);
}

/** How far a hand would go on turning at full speed as it stops following a throw, in radians. It turns about a seventh of this. */
const WRIST_FOLLOW = 1.8;

/** How long it takes to close on a prop, to let go of it, to spread the fingers after it, and to relax. In seconds, at most. */
const CLOSE = 0.09;
const OPEN = 0.07;
const SPREAD = 0.08;
const RELAX = 0.25;
/** How far closed a hand is as it lets go, and while it waits for a catch. */
const RELEASE = 0.05;
const READY = -0.35;

/**
 * The path of one hand, repeating every `period` seconds.
 *
 * Positions are a cubic Hermite spline through every waypoint. At a catch or a throw
 * its velocity matches the prop's, so the hand gives with the catch, scoops, and
 * follows through after the release without any special cases.
 */
export class HandTrack {
  private readonly knots: Knot[];
  private readonly turns: Turn[];
  private readonly holds: Hold[];

  constructor(carries: Carry[], private readonly period: number, frame: Frame, side: number) {
    if (carries.length === 0) carries = [idle(period, frame, side)];
    const next = (i: number): Carry => {
      const carry = carries[(i + 1) % carries.length];
      return i + 1 < carries.length ? carry : { ...carry, start: carry.start + period, end: carry.end + period };
    };
    this.knots = buildKnots(carries, next, period);
    this.turns = buildTurns(carries, next, period, frame, side);
    this.holds = carries.map((c, i) => {
      const after = next(i);
      const following = carries[(i + 1) % carries.length];
      return {
        start: c.start, end: c.end, next: after.start, caught: !!c.catchVelocity, thrown: !!c.tossVelocity, full: !!c.kind,
        kind: c.kind ?? 'ball', nextKind: after.kind ?? 'ball', lean: c.lean,
        leaving: leanAt(c, c.end), arriving: leanAt(following, following.start),
        parting: c.tossVelocity ? leaningAt(c, c.end - INSTANT) : vec(),
        meeting: following.catchVelocity ? leaningAt(following, following.start) : vec(),
      };
    });
  }

  sampleInto(out: HandPose, time: number): void {
    this.positionInto(out.position, time);
    const { turns } = this;
    const t = turns[0].start + mod(time - turns[0].start, this.period);
    let i = turns.length - 1;
    while (i > 0 && turns[i].start > t) i--;
    const { start, end, palm, fingers } = turns[i];
    const u = smoothstep(Math.min(1, (t - start) / (end - start)));
    palm.sampleInto(out.palm, u);
    fingers.sampleInto(out.fingers, u);
    this.gripInto(out, time);
  }

  /** Closes on each prop as it lands, lets go just before the throw, and springs open after it. */
  private gripInto(out: HandPose, time: number): void {
    const { holds } = this;
    const t = holds[0].start + mod(time - holds[0].start, this.period);
    let i = holds.length - 1;
    while (i > 0 && holds[i].start > t) i--;
    const hold = holds[i];
    const { start, end, next, caught, thrown, full, kind, nextKind, lean, leaving } = hold;
    const move = (from: number, to: number, begin: number, length: number) =>
      from + (to - from) * smoothstep(Math.min(1, Math.max(0, (t - begin) / length)));
    out.kind = kind;
    out.nextKind = nextKind;
    out.change = 0;
    if (t < end) {
      if (lean) lean(out.lean, t);
      else setInto(out.lean, leaving.x, leaving.y, leaving.z);
      const held = end - start;
      const closing = Math.min(CLOSE, held * 0.4);
      const opening = Math.min(OPEN, held * 0.35);
      out.grip = caught ? move(READY, 1, start, closing) : Number(full);
      if (thrown) out.grip = move(out.grip, RELEASE, end - opening, opening);
    } else if (thrown) {
      const empty = next - end;
      const spring = Math.min(SPREAD, empty * 0.3);
      out.grip = t < end + spring ? move(RELEASE, -1, end, spring) : move(-1, READY, end + spring, Math.min(RELAX, empty * 0.65));
      out.change = move(0, 1, end, empty);
      this.leanInto(out.lean, hold, t);
    } else {
      out.grip = Number(full);
      this.leanInto(out.lean, hold, t);
    }
  }

  /** Turns an empty hand from one prop towards the next, following through as one leaves and moving with the other to meet it. */
  private leanInto(out: Vec3, { end, next, leaving, arriving, parting, meeting }: Hold, time: number): void {
    const empty = next - end;
    const u = smoothstep((time - end) / empty);
    const a = follow(length(parting), time - end, empty);
    const b = -follow(length(meeting), next - time, empty);
    const x = leaving.x + (arriving.x - leaving.x) * u + parting.x * a + meeting.x * b;
    const y = leaving.y + (arriving.y - leaving.y) * u + parting.y * a + meeting.y * b;
    const z = leaving.z + (arriving.z - leaving.z) * u + parting.z * a + meeting.z * b;
    const l = Math.hypot(x, y, z);
    // Exactly opposite directions have nothing in between.
    if (l > 1e-3) setInto(out, x / l, y / l, z / l);
  }

  positionInto(out: Vec3, time: number): void {
    const { knots } = this;
    const t = knots[0].time + mod(time - knots[0].time, this.period);
    let lo = 0;
    let hi = knots.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (knots[mid].time <= t) lo = mid;
      else hi = mid;
    }
    hermiteInto(out, knots[lo], knots[hi], t);
  }
}

/** For how long something that starts at full speed has gone on turning, as it comes to a stop. In seconds of full speed. */
function follow(rate: number, since: number, longest: number): number {
  if (rate < 1e-6) return 0;
  const time = Math.min(longest, WRIST_FOLLOW / rate);
  const u = Math.min(1, since / time);
  return time * u * (1 - u) ** 2;
}

export function hermiteInto(out: Vec3, a: Knot, b: Knot, t: number): void {
  const h = b.time - a.time;
  const u = Math.min(1, Math.max(0, (t - a.time) / h));
  const v = 1 - u;
  const pa = v * v * (1 + 2 * u);
  const pb = u * u * (1 + 2 * v);
  const ma = u * v * v * h;
  const mb = -u * u * v * h;
  out.x = a.position.x * pa + b.position.x * pb + a.velocity.x * ma + b.velocity.x * mb;
  out.y = a.position.y * pa + b.position.y * pb + a.velocity.y * ma + b.velocity.y * mb;
  out.z = a.position.z * pa + b.position.z * pb + a.velocity.z * ma + b.velocity.z * mb;
}

function buildKnots(carries: Carry[], next: (i: number) => Carry, period: number): Knot[] {
  const points: { time: number; position: Vec3; velocity?: Vec3 }[] = [];
  carries.forEach((c, i) => {
    const follow = ({ meet, start, end }: Carry) => meet && limit(meet, MAX_FOLLOW / (end - start));
    /**
     * Where a hand starts or stops moving with a throw or a catch at `to`, on the way to or from a point `gap` seconds
     * away, unless it takes all that time.
     */
    const swing = (from: Vec3, to: Vec3, time: number, gap: number, velocity = c.release, distance = gap < 0 ? SWING : FOLLOW_THROUGH) => {
      if (!velocity) return;
      const part = distance / (length(velocity) * Math.abs(gap));
      if (part > 0.8) return;
      const span = gap * part;
      points.push({ time: time + span, position: addScaled(lerp(to, from, part), velocity, span * SWING_DEPTH) });
    };
    // A path with one point is caught and thrown in the same place.
    const carry = c.carry.length > 1 ? c.carry : [c.carry[0], c.carry[0]];
    carry.forEach((position, k) => {
      const time = c.start + ((c.end - c.start) * k) / (carry.length - 1);
      const velocity = k === 0 ? follow(c) : k === carry.length - 1 ? c.release : undefined;
      if (k > 0 && k === carry.length - 1) swing(carry[k - 1], position, time, (c.start - c.end) / k);
      points.push({ time, position, velocity });
    });

    const after = next(i);
    const reach = (from: Vec3, gap: number) => swing(from, after.carry[0], after.start, -gap, follow(after), REACH);
    if (after.start - c.end > LONG_WAIT && !c.empty.length) {
      const rest = (position: Vec3) => addScaled(position, vec(0, 1, 0), -EMPTY_DIP * 2);
      swing(rest(carry[carry.length - 1]), carry[carry.length - 1], c.end, SETTLE);
      points.push(
        { time: c.end + SETTLE, position: rest(carry[carry.length - 1]), velocity: vec() },
        { time: after.start - SETTLE, position: rest(after.carry[0]), velocity: vec() },
      );
      reach(rest(after.carry[0]), SETTLE);
      return;
    }
    const middle = addScaled(lerp(carry[carry.length - 1], after.carry[0], 0.5), vec(0, 1, 0), -EMPTY_DIP);
    const empty = c.empty.length ? c.empty : [middle];
    const wait = after.start - c.end;
    const drift = wait > WAIT && !c.empty.length ? { ...scale(sub(after.carry[0], carry[carry.length - 1]), 1 / wait), y: 0 } : undefined;
    swing(empty[0], carry[carry.length - 1], c.end, wait / (empty.length + 1));
    empty.forEach((position, k) => {
      points.push({ time: c.end + (wait * (k + 1)) / (empty.length + 1), position, velocity: drift });
    });
    reach(empty[empty.length - 1], wait / (empty.length + 1));
  });

  const knots = easeThrough(points, period);
  knots.push({ ...knots[0], time: knots[0].time + period });
  return knots;
}

/** How many times to go over the velocities. Each time gets them several times closer. */
const EASINGS = 24;

/**
 * Anywhere the props don't set the pace, goes through at whatever velocity keeps the acceleration
 * from jumping, so that there is never a jolt. Neighbours depend on each other, so this is worked out bit by bit.
 */
function easeThrough(points: { time: number; position: Vec3; velocity?: Vec3 }[], period: number): Knot[] {
  const n = points.length;
  const gap = (from: number, to: number) => mod(points[to].time - points[from].time, period) || period;
  const free = points.flatMap(({ position, velocity }, i) => {
    if (velocity) return [];
    const [before, after] = [(i + n - 1) % n, (i + 1) % n];
    const [a, b] = [1 / gap(before, i), 1 / gap(i, after)];
    const pull = add(scale(sub(position, points[before].position), 3 * a * a), scale(sub(points[after].position, position), 3 * b * b));
    return [{ i, before, after, a, b, pull }];
  });
  const knots = points.map((p): Knot => ({ ...p, velocity: p.velocity ?? vec() }));
  for (let pass = 0; pass < EASINGS && free.length; pass++)
    for (const { i, before, after, a, b, pull } of free) {
      const others = add(scale(knots[before].velocity, a), scale(knots[after].velocity, b));
      knots[i].velocity = scale(sub(pull, others), 1 / (2 * (a + b)));
    }
  return knots;
}

/** A palm turning over. The forearm rolls, so it faces inwards on the way. */
class Roll {
  constructor(private readonly from: Vec3, private readonly to: Vec3, private readonly inwards: Vec3) {}

  sampleInto(out: Vec3, u: number): void {
    // Half a circle, at an even speed.
    const c = Math.sin(Math.PI * u);
    const b = (1 - Math.cos(Math.PI * u)) / 2;
    const a = 1 - b;
    const { from, to, inwards } = this;
    setInto(
      out,
      from.x * a + to.x * b + inwards.x * c,
      from.y * a + to.y * b + inwards.y * c,
      from.z * a + to.z * b + inwards.z * c,
    );
    const l = length(out);
    setInto(out, out.x / l, out.y / l, out.z / l);
  }
}

/** How long it takes to turn a palm right over, in seconds. With less time, props are pushed down with the palm facing in. */
const TURN_OVER = 0.42;
const LEAST_TURN = 0.45;
/** The least a palm faces the way its prop goes, as a cosine. Less is asked of ones that have to turn over. */
const CLEAR = 0.1;
const CLEAR_OVER = -0.25;
/** How far up a clawing palm faces as a prop comes and goes, compared with inwards. A palm facing down would be in its way. */
const CLAW_OPEN = 0.3;

function buildTurns(carries: Carry[], next: (i: number) => Carry, period: number, frame: Frame, side: number): Turn[] {
  const before = (i: number): Carry => (i > 0 ? carries[i - 1] : { ...carries[carries.length - 1], end: carries[carries.length - 1].end - period });
  const right = frame.direction(vec(1, 0, 0));
  const up = vec(0, 1, 0);
  const inwards = scale(right, -side);
  const fingers = (grip: Grip) =>
    normalize(frame.direction(grip === 'penguin' ? vec(side, 0, 0.8) : vec(-0.25 * side, 0, -1)));
  const claw = normalize(add(inwards, scale(up, CLAW_OPEN)));
  const palmUp = (velocity: Vec3 | undefined, sign: number, grip: Grip) =>
    grip === 'claw' ? claw : palmDirection(velocity ? scale(velocity, sign) : vec(0, 1, 0));
  /** On top of what it holds, or as near to that as there is time for. */
  const onTop = ({ start, end, catchGrip, tossGrip }: Carry): Vec3 => {
    const out = vec();
    const way = clamp((end - start) / TURN_OVER, LEAST_TURN, 1);
    // There is further to go if the palm also has to end up, or start, facing up.
    new Arc(claw, vec(0, -1, 0), right).sampleInto(out, catchGrip === tossGrip ? way : way / 4);
    return out;
  };

  /** A palm that would face down, but only as far over as there is time for on both sides of it, and out of the way of the prop. */
  const over = (palm: Vec3, push: Vec3 | undefined, ...room: number[]): Vec3 => {
    let out = palm;
    if (palm.y < 0) {
      const way = clamp(Math.min(...room) / TURN_OVER, LEAST_TURN, 1);
      out = vec();
      new Roll(vec(-palm.x, -palm.y, -palm.z), palm, inwards).sampleInto(out, way);
    }
    if (!push) return out;
    const away = normalize(push);
    return normalize(addScaled(out, away, Math.max(0, (palm.y < 0 ? CLEAR_OVER : CLEAR) - dot(out, away))));
  };
  const caughtPalm = (c: Carry, waited: number) => over(palmUp(c.catchVelocity, -1, c.catchGrip), c.catchVelocity && scale(c.catchVelocity, -1), waited, c.end - c.start);

  return carries.flatMap((c, i) => {
    const after = next(i);
    const waits = after.start - c.end;
    const caught = caughtPalm(c, c.start - before(i).end);
    const thrown = over(palmUp(c.tossVelocity, 1, c.tossGrip), c.tossVelocity, c.end - c.start, waits);
    const ready = caughtPalm(after, waits);
    const turn = (start: number, end: number, a: Vec3, b: Vec3, ga: Grip, gb: Grip): Turn => ({
      start,
      end,
      palm: dot(a, up) * dot(b, up) < 0 ? new Roll(a, b, inwards) : new Arc(a, b, right),
      fingers: new Arc(fingers(ga), fingers(gb), vec(0, side, 0)),
    });
    const middle = (c.start + c.end) / 2;
    const top = onTop(c);
    // Hands stay beside the handles of clubs.
    const held = c.kind !== 'club' && (c.catchGrip === 'claw' || c.tossGrip === 'claw')
      ? [turn(c.start, middle, caught, top, c.catchGrip, c.tossGrip), turn(middle, c.end, top, thrown, c.tossGrip, c.tossGrip)]
      : [turn(c.start, c.end, caught, thrown, c.catchGrip, c.tossGrip)];
    return [
      ...held,
      turn(c.end, after.start, thrown, ready, c.tossGrip, after.catchGrip),
    ];
  });
}

/** Palms push throws and meet catches, without swinging all the way round for low, flat ones. They only face down if that is mostly downwards. */
function palmDirection(push: Vec3): Vec3 {
  const speed = length(push);
  const upright = (push.y < -0.6 * speed ? -1 : 1) * Math.max(Math.abs(push.y), speed * 0.8, 1e-3);
  return normalize(vec(push.x * 0.6, upright, push.z * 0.6));
}

function limit(velocity: Vec3, max: number): Vec3 {
  const speed = length(velocity);
  return speed > max ? scale(velocity, max / speed) : velocity;
}

/** A hand with nothing to do rests at the juggler's side. */
function idle(period: number, frame: Frame, side: number): Carry {
  const rest = add(frame.point(vec(0.3 * side, 0, -0.02)), vec(0, 0.85, 0));
  return {
    start: 0,
    end: period / 2,
    carry: [rest],
    empty: [rest],
    catchGrip: 'standard',
    tossGrip: 'standard',
  };
}
