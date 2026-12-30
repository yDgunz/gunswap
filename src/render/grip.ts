import { Quaternion, Vector3 } from 'three';
import type { Vec3 } from '../core';
import { DIGITS } from './sculpt';

/** What a hand closes around: a ball, or a rod that is a handle or the rim of a ring. */
interface Held {
  radius: number;
  /** From the middle of the hand to the middle of what it holds. */
  gap: number;
  isRod: boolean;
}

const BALL: Held = { radius: 0.036, gap: 0.048, isRod: false };
const ROD: Held = { radius: 0.012, gap: 0.025, isRod: true };
/** A handle lies across the hand at an angle, so the hand turns in to meet it. In radians. */
const ACROSS = 0.75;

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const gapOf = (handle: number): number => mix(BALL.gap, ROD.gap, handle);
export const turnOf = (grip: number, handle: number): number => ACROSS * handle * mix(0.35, 1, Math.max(0, grip));

const DEGREES = Math.PI / 180;
/** The furthest that joints bend. */
const MOST = [95 * DEGREES, 105 * DEGREES];
/** How far bent they are at ease, and bent back when flung open. */
const EASY = [16 * DEGREES, 20 * DEGREES];
const OPEN = [-20 * DEGREES, -9 * DEGREES];
const THUMB_EASY = [4 * DEGREES, 6 * DEGREES];
const THUMB_OPEN = [-20 * DEGREES, -14 * DEGREES];

const vector = ({ x, y, z }: Vec3) => new Vector3(x, y, z);

/** One finger of a right hand, or its thumb. */
interface Bend {
  /** What the first joint turns about to bend, and to go from side to side. */
  axis: Vector3;
  /** How far it is fanned out, in radians, as it is modelled. */
  fan: number;
  open: number[];
  easy: number[];
  /** Bent until it touches a ball, and a rod. */
  ball: number[];
  rod: number[];
}

const PALM = new Vector3(0, 1, 0);

/** Bends each joint in turn until the part beyond it touches what is held. */
function close([[knuckle, middle, , size], [, tip]]: (typeof DIGITS)[number], axis: Vector3, fan: number, held: Held): number[] {
  // Straight ahead, for a hand that is turned.
  const along = new Vector3(0, 0, -1).applyAxisAngle(PALM, -ACROSS);
  const apart = (p: Vector3) => {
    const from = p.clone().sub(new Vector3(0, held.gap, 0));
    if (held.isRod) from.addScaledVector(along, -from.dot(along));
    return from.length() - held.radius - size * 0.9;
  };
  const touches = (a: Vector3, b: Vector3) => [0.35, 0.6, 0.85, 1].some((t) => apart(a.clone().lerp(b, t)) < 0);
  const start = vector(knuckle);
  const first = vector(middle).sub(start).applyAxisAngle(PALM, fan);
  const second = vector(tip).sub(vector(middle)).applyAxisAngle(PALM, fan);
  const step = DEGREES;
  let [a, b] = [0, 0];
  const at = (angle: number) => first.clone().applyAxisAngle(axis, angle).add(start);
  while (a < MOST[0] && !touches(start, at(a + step))) a += step;
  // Stopping a little short leaves the tip something to curl round.
  if (!held.isRod) a *= 0.8;
  const joint = at(a);
  while (b < MOST[1] && !touches(joint, second.clone().applyAxisAngle(axis, a + b + step).add(joint))) b += step;
  return [a, b];
}

const BENDS: Bend[] = DIGITS.map((digit, n) => {
  const [[knuckle, middle]] = digit;
  const way = vector(middle).sub(vector(knuckle));
  const isThumb = n === DIGITS.length - 1;
  // Fingers all bend the same way. The thumb bends towards the middle of the ball.
  const axis = isThumb ? way.clone().cross(new Vector3(0, BALL.gap, -0.004).sub(vector(knuckle))).normalize() : new Vector3(1, 0, 0);
  const fan = isThumb ? 0 : Math.atan2(way.x, -way.z);
  return {
    axis, fan,
    open: isThumb ? THUMB_OPEN : OPEN,
    easy: isThumb ? THUMB_EASY : EASY,
    ball: close(digit, axis, fan * 0.75, BALL),
    rod: close(digit, axis, fan, ROD),
  };
});

const AXIS = new Vector3();
const SPREAD = new Quaternion();

/**
 * Turns the two joints of a finger. `grip` goes from flung open, at −1, through at ease, at 0, to closed, at 1,
 * around something between a ball, if `handle` is 0, and a rod.
 */
export function bend(joints: [Quaternion, Quaternion], digit: number, side: 1 | -1, grip: number, handle: number): void {
  const { axis, fan, open, easy, ball, rod } = BENDS[digit];
  const closed = Math.max(0, grip);
  const angle = (n: 0 | 1) =>
    grip < 0 ? mix(easy[n], open[n], -grip) : mix(easy[n], mix(ball[n], rod[n], handle), closed);
  // A left hand is a mirror image of a right one.
  AXIS.set(axis.x, axis.y * side, axis.z * side);
  // Fingers come together as they close.
  const together = fan * side * (grip < 0 ? 0.45 * (1 + grip) : mix(0.45, mix(0.75, 1, handle), closed));
  SPREAD.setFromAxisAngle(PALM, together);
  joints[0].setFromAxisAngle(AXIS, angle(0)).multiply(SPREAD);
  // The second joint bends about the same line, which the first has turned with it.
  AXIS.applyQuaternion(SPREAD.invert());
  joints[1].setFromAxisAngle(AXIS, angle(1));
}
