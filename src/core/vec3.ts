/**
 * Minimal vector maths. Anything with x, y and z works as a Vec3, including a
 * three.js Vector3, so the core never needs to import a renderer.
 *
 * The plain helpers allocate and are for compile-time work. The `*Into` helpers
 * write to an existing object and are safe to call on every frame.
 */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export const vec = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });
export const add = (a: Vec3, b: Vec3): Vec3 => vec(a.x + b.x, a.y + b.y, a.z + b.z);
export const sub = (a: Vec3, b: Vec3): Vec3 => vec(a.x - b.x, a.y - b.y, a.z - b.z);
export const scale = (a: Vec3, s: number): Vec3 => vec(a.x * s, a.y * s, a.z * s);
export const addScaled = (a: Vec3, b: Vec3, s: number): Vec3 =>
  vec(a.x + b.x * s, a.y + b.y * s, a.z + b.z * s);
export const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => addScaled(a, sub(b, a), t);
export const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
export const cross = (a: Vec3, b: Vec3): Vec3 =>
  vec(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
export const length = (a: Vec3): number => Math.hypot(a.x, a.y, a.z);
export const distance = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

export function normalize(a: Vec3, fallback: Vec3 = UP): Vec3 {
  const l = length(a);
  return l > 1e-9 ? scale(a, 1 / l) : { ...fallback };
}

/** The part of `a` perpendicular to the unit vector `axis`. */
export const reject = (a: Vec3, axis: Vec3): Vec3 => addScaled(a, axis, -dot(a, axis));

export const UP: Readonly<Vec3> = Object.freeze(vec(0, 1, 0));

export function setInto(out: Vec3, x: number, y: number, z: number): void {
  out.x = x;
  out.y = y;
  out.z = z;
}

/** Rotates `a` by `angle` around the unit vector `axis` (Rodrigues). `out` may be `a`. */
export function rotateInto(out: Vec3, a: Vec3, axis: Vec3, angle: number): void {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const k = dot(a, axis) * (1 - c);
  const { x, y, z } = a;
  out.x = x * c + (axis.y * z - axis.z * y) * s + axis.x * k;
  out.y = y * c + (axis.z * x - axis.x * z) * s + axis.y * k;
  out.z = z * c + (axis.x * y - axis.y * x) * s + axis.z * k;
}

export function rotate(a: Vec3, axis: Vec3, angle: number): Vec3 {
  const out = vec();
  rotateInto(out, a, axis, angle);
  return out;
}

/** The shortest rotation taking one direction to another, ready to be sampled. */
export class Arc {
  private readonly axis: Vec3;
  private readonly angle: number;

  /** `hinge` is the axis to turn around when the directions are opposite and the arc is ambiguous. */
  constructor(private readonly from: Vec3, to: Vec3, hinge: Vec3) {
    const normal = cross(from, to);
    const sine = length(normal);
    this.angle = Math.atan2(sine, dot(from, to));
    this.axis = sine > 0.02 ? scale(normal, 1 / sine) : normalize(reject(hinge, from));
  }

  sampleInto(out: Vec3, u: number): void {
    rotateInto(out, this.from, this.axis, this.angle * u);
  }
}

export const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));
export const smoothstep = (u: number): number => u * u * (3 - 2 * u);
/** Modulo that is never negative. */
export const mod = (a: number, n: number): number => ((a % n) + n) % n;
