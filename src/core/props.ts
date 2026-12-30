import type { Toss } from './schedule';
import {
  Arc, clamp, cross, dot, normalize, reject, rotate, rotateInto, smoothstep, vec, type Vec3,
} from './vec3';

export type PropKind = 'ball' | 'ring' | 'club';

/**
 * Every prop is round about one axis: the length of a club, or the line through the
 * middle of a ring. That makes the axis direction all there is to its orientation.
 */
interface PropShape {
  /** Collision radius, in metres. */
  radius: number;
  /** Distance from the hand to the middle of the prop. */
  grip: number;
  /** Angle of the prop in the hand when caught, thrown and held. 0 is forwards, π/2 is up. */
  caught: number;
  thrown: number;
  resting: number;
}

const DEGREES = Math.PI / 180;

export const PROP_SHAPES: Record<PropKind, PropShape> = {
  ball: { radius: 0.036, grip: 0, caught: 0, thrown: 0, resting: 0 },
  ring: { radius: 0.05, grip: 0.145, caught: 78 * DEGREES, thrown: 52 * DEGREES, resting: 62 * DEGREES },
  // Held by the middle of the handle, and always tipped up a little.
  club: { radius: 0.05, grip: 0.17, caught: 58 * DEGREES, thrown: 16 * DEGREES, resting: 34 * DEGREES },
};

/** The direction from hand to prop, in the juggler's frame, for an angle in the hand. */
export function gripDirectionInto(out: Vec3, angle: number, side: number): void {
  // Turned out slightly, in line with the forearms.
  const forwards = -Math.cos(angle);
  out.x = -0.1 * side * forwards;
  out.y = Math.sin(angle);
  out.z = forwards;
}

/** Turns in flight for a throw that doesn't say: singles for 3s, doubles for 4s and 5s. */
export function defaultTurns({ value }: Toss['spec']): number {
  return value <= 2 ? 0 : Math.floor(value / 2);
}

/** How a prop's axis moves between leaving one hand and reaching another. */
export interface AxisMotion {
  sampleInto(out: Vec3, u: number): void;
}

/** An end-over-end spin that starts and finishes in given directions. */
export class Spin implements AxisMotion {
  private readonly angle: number;
  private readonly correction: Vec3;
  private readonly correctionAngle: number;
  private readonly axis: Vec3;

  /** `sideways` is the thrower's right. Positive turns bring the far end up and back over. */
  constructor(private readonly from: Vec3, to: Vec3, sideways: Vec3, turns: number) {
    this.axis = normalize(reject(sideways, from));
    // Whole turns only return the prop to where it began, so add the part turn that remains.
    const goal = normalize(reject(to, this.axis), from);
    let remainder = Math.atan2(dot(cross(from, goal), this.axis), dot(from, goal));
    if (remainder < -Math.PI / 2) remainder += 2 * Math.PI;
    this.angle = turns * 2 * Math.PI + remainder;
    // Then lean gradually out of the plane of the spin to finish exactly on target.
    const end = rotate(from, this.axis, this.angle);
    this.correction = normalize(cross(end, to));
    this.correctionAngle = Math.acos(clamp(dot(end, to), -1, 1));
  }

  sampleInto(out: Vec3, u: number): void {
    rotateInto(out, this.from, this.axis, this.angle * u);
    rotateInto(out, out, this.correction, this.correctionAngle * smoothstep(u));
  }

  /** Radians per second, as seen by a juggler whose right is `sideways`. */
  rate(duration: number, sideways: Vec3): number {
    return (this.angle / duration) * dot(this.axis, sideways);
  }
}

/** A ring stays on edge and only turns to face the catcher. */
export const ringTurn = (from: Vec3, to: Vec3): AxisMotion => {
  // Both faces of a ring look alike, so turn towards whichever is nearer.
  const target = dot(from, to) < 0 ? vec(-to.x, -to.y, -to.z) : to;
  return new Arc(from, target, vec(0, 1, 0));
};
