import { add, scale, sub, type Vec3 } from './vec3';

export const GRAVITY = 9.8;

/** One stretch of free fall. `start` is seconds since the throw. */
export interface Parabola {
  start: number;
  position: Vec3;
  velocity: Vec3;
}

/** A prop's path from hand to hand: a parabola, or several joined by bounces. */
export class Flight {
  constructor(readonly arcs: Parabola[], readonly duration: number) {}

  /** The only throw that gets from one point to the other in the given time. */
  static direct(from: Vec3, to: Vec3, duration: number): Flight {
    const velocity = scale(sub(to, from), 1 / duration);
    velocity.y += (GRAVITY * duration) / 2;
    return new Flight([{ start: 0, position: from, velocity }], duration);
  }

  positionInto(out: Vec3, t: number): void {
    const { arcs } = this;
    let i = arcs.length - 1;
    while (i > 0 && arcs[i].start > t) i--;
    const { start, position, velocity } = arcs[i];
    const s = t - start;
    out.x = position.x + velocity.x * s;
    out.y = position.y + velocity.y * s - (GRAVITY / 2) * s * s;
    out.z = position.z + velocity.z * s;
  }

  get tossVelocity(): Vec3 {
    return this.arcs[0].velocity;
  }

  get catchVelocity(): Vec3 {
    const { start, velocity } = this.arcs[this.arcs.length - 1];
    return fall(velocity, this.duration - start);
  }
}

/** Velocity after `t` seconds of free fall. */
export const fall = (velocity: Vec3, t: number): Vec3 => add(velocity, { x: 0, y: -GRAVITY * t, z: 0 });
