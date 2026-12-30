import type { Grip } from './notation';
import type { Frame } from './stance';
import {
  add, addScaled, Arc, length, lerp, mod, normalize, scale, smoothstep, sub, vec, type Vec3,
} from './vec3';

/** Where a hand is and which way it is turned. Reused between frames, so copy it to keep it. */
export interface HandPose {
  position: Vec3;
  /** Unit vector out of the palm. */
  palm: Vec3;
  /** Rough direction of the fingers. Not necessarily square to the palm. */
  fingers: Vec3;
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
  catchGrip: Grip;
  tossGrip: Grip;
}

interface Knot {
  time: number;
  position: Vec3;
  velocity: Vec3;
}

interface Turn {
  start: number;
  end: number;
  palm: Arc;
  fingers: Arc;
}

/** Hands follow the props they catch and throw, but only up to this much overshoot, in metres. */
const MAX_FOLLOW = 0.42;
/** How far a hand sinks below the straight line to its next catch. */
const EMPTY_DIP = 0.035;
/** With longer than this until its next catch, a hand comes to rest, after and until `SETTLE`. In seconds. */
const LONG_WAIT = 1.8;
const SETTLE = 0.6;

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

  constructor(carries: Carry[], private readonly period: number, frame: Frame, side: number) {
    if (carries.length === 0) carries = [idle(period, frame, side)];
    const next = (i: number): Carry => {
      const carry = carries[(i + 1) % carries.length];
      return i + 1 < carries.length ? carry : { ...carry, start: carry.start + period, end: carry.end + period };
    };
    this.knots = buildKnots(carries, next, period);
    this.turns = buildTurns(carries, next, frame, side);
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

function hermiteInto(out: Vec3, a: Knot, b: Knot, t: number): void {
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
    const follow = (velocity?: Vec3) => velocity && limit(velocity, MAX_FOLLOW / (c.end - c.start));
    // A path with one point is caught and thrown in the same place.
    const carry = c.carry.length > 1 ? c.carry : [c.carry[0], c.carry[0]];
    carry.forEach((position, k) => {
      const time = c.start + ((c.end - c.start) * k) / (carry.length - 1);
      const velocity = k === 0 ? follow(c.catchVelocity) : k === carry.length - 1 ? follow(c.tossVelocity) : undefined;
      points.push({ time, position, velocity });
    });

    const after = next(i);
    if (after.start - c.end > LONG_WAIT && !c.empty.length) {
      const rest = (position: Vec3) => addScaled(position, vec(0, 1, 0), -EMPTY_DIP * 2);
      points.push(
        { time: c.end + SETTLE, position: rest(carry[carry.length - 1]), velocity: vec() },
        { time: after.start - SETTLE, position: rest(after.carry[0]), velocity: vec() },
      );
      return;
    }
    const middle = addScaled(lerp(carry[carry.length - 1], after.carry[0], 0.5), vec(0, 1, 0), -EMPTY_DIP);
    const empty = c.empty.length ? c.empty : [middle];
    empty.forEach((position, k) => {
      points.push({ time: c.end + ((after.start - c.end) * (k + 1)) / (empty.length + 1), position });
    });
  });

  // Anywhere the props don't set the pace, head from the previous waypoint towards the next one.
  const n = points.length;
  const knots = points.map((p, i): Knot => {
    const before = points[(i + n - 1) % n];
    const after = points[(i + 1) % n];
    const span = mod(after.time - before.time, period) || period;
    return { ...p, velocity: p.velocity ?? scale(sub(after.position, before.position), 1 / span) };
  });
  knots.push({ ...knots[0], time: knots[0].time + period });
  return knots;
}

function buildTurns(carries: Carry[], next: (i: number) => Carry, frame: Frame, side: number): Turn[] {
  const right = frame.direction(vec(1, 0, 0));
  const fingers = (grip: Grip) =>
    normalize(frame.direction(grip === 'penguin' ? vec(side, 0, 0.8) : vec(-0.25 * side, 0, -1)));
  const palmUp = (velocity: Vec3 | undefined, sign: number, grip: Grip) =>
    palmDirection(velocity ? scale(velocity, sign) : vec(0, 1, 0), grip);

  return carries.flatMap((c, i) => {
    const after = next(i);
    const caught = palmUp(c.catchVelocity, -1, c.catchGrip);
    const thrown = palmUp(c.tossVelocity, 1, c.tossGrip);
    const ready = palmUp(after.catchVelocity, -1, after.catchGrip);
    const turn = (start: number, end: number, a: Vec3, b: Vec3, ga: Grip, gb: Grip): Turn => ({
      start,
      end,
      palm: new Arc(a, b, right),
      fingers: new Arc(fingers(ga), fingers(gb), vec(0, side, 0)),
    });
    return [
      turn(c.start, c.end, caught, thrown, c.catchGrip, c.tossGrip),
      turn(c.end, after.start, thrown, ready, c.tossGrip, after.catchGrip),
    ];
  });
}

/** Palms push throws and meet catches, without swinging all the way round for low, flat ones. */
function palmDirection(push: Vec3, grip: Grip): Vec3 {
  const speed = length(push);
  const upright = (push.y < 0 ? -1 : 1) * Math.max(Math.abs(push.y), speed * 0.8, 1e-3);
  const direction = normalize(vec(push.x * 0.6, upright, push.z * 0.6));
  return grip === 'claw' ? scale(direction, -1) : direction;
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
