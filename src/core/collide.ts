import { createPropPose, type Pattern, type PropPose } from './pattern';
import { PROP_SHAPES, type PropKind } from './props';
import { clamp, cross, dot, length, normalize, sub, addScaled, distance, type Vec3 } from './vec3';

/** Two props going through each other. */
export interface Collision {
  /** When they first touch, in seconds. */
  time: number;
  props: [number, number];
}

interface Search {
  /** Seconds to look between. All of the pattern, unless told otherwise. */
  from?: number;
  to?: number;
  /** Stop after finding this many. */
  limit?: number;
}

const STEPS_PER_BEAT = 12;
/** Pairs that come close within a step are looked at this many times during it. */
const CLOSE_STEPS = 8;
/** How far a prop can stray from a straight line within a step, in metres. A bounce is the worst case. */
const STRAY = 0.05;
/** Props are ignored once they have faded this much on their way in or out. */
const FADED = 0.3;

/** Finds every time that props touch during one repeat of a pattern, using their real shapes. */
export function findCollisions(pattern: Pattern, { from = 0, to = from + pattern.period, limit = Infinity }: Search = {}): Collision[] {
  const { props } = pattern;
  const found: Collision[] = [];
  const touching = new Set<number>();
  const steps = Math.ceil(((to - from) / pattern.spec.beat) * STEPS_PER_BEAT);
  const step = (to - from) / steps;
  let before = props.map(createPropPose);
  let after = props.map(createPropPose);
  const [a, b] = [createPropPose(), createPropPose()];
  before.forEach((pose, i) => pattern.sampleProp(pose, i, from));

  for (let n = 0; n < steps; n++) {
    const start = from + n * step;
    after.forEach((pose, i) => pattern.sampleProp(pose, i, start + step));
    for (let i = 0; i < props.length; i++) {
      if (before[i].presence <= FADED && after[i].presence <= FADED) continue;
      for (let j = i + 1; j < props.length; j++) {
        const pair = i * props.length + j;
        const [p, q] = [props[i].kind, props[j].kind];
        if (nearest(before[i], before[j], after[i], after[j]) > REACH[p] + REACH[q] + STRAY) {
          touching.delete(pair);
          continue;
        }
        if (p !== 'ring' && q !== 'ring' && rodGap(p, before[i], q, before[j]) > travel(before[i], before[j], after[i], after[j])) {
          touching.delete(pair);
          continue;
        }
        for (let k = 1; k <= CLOSE_STEPS; k++) {
          const time = start + (step * k) / CLOSE_STEPS;
          pattern.sampleProp(a, i, time);
          pattern.sampleProp(b, j, time);
          if (Math.min(a.presence, b.presence) <= FADED || !touch(p, a, q, b)) touching.delete(pair);
          else if (!touching.has(pair)) {
            touching.add(pair);
            found.push({ time, props: [i, j] });
            if (found.length >= limit) return found;
          }
        }
      }
    }
    [before, after] = [after, before];
  }
  return found;
}

export const countCollisions = (pattern: Pattern): number => findCollisions(pattern).length;

export const hasCollisions = (pattern: Pattern, search?: Search): boolean =>
  findCollisions(pattern, { ...search, limit: 1 }).length > 0;

/** How close two props' middles come, if both move in straight lines. */
function nearest(a: PropPose, b: PropPose, a2: PropPose, b2: PropPose): number {
  const x = a.position.x - b.position.x;
  const y = a.position.y - b.position.y;
  const z = a.position.z - b.position.z;
  const dx = a2.position.x - b2.position.x - x;
  const dy = a2.position.y - b2.position.y - y;
  const dz = a2.position.z - b2.position.z - z;
  const u = clamp(-(x * dx + y * dy + z * dz) / (dx * dx + dy * dy + dz * dz || 1), 0, 1);
  return Math.hypot(x + dx * u, y + dy * u, z + dz * u);
}

/** The most that two clubs or balls can close in on each other by within a step, spinning included. */
function travel(a: PropPose, b: PropPose, a2: PropPose, b2: PropPose): number {
  const x = a2.position.x - b2.position.x - a.position.x + b.position.x;
  const y = a2.position.y - b2.position.y - a.position.y + b.position.y;
  const z = a2.position.z - b2.position.z - a.position.z + b.position.z;
  return Math.hypot(x, y, z) + CLUB_HALF * (distance(a.axis, a2.axis) + distance(b.axis, b2.axis)) + STRAY;
}

/** The furthest that any part of a prop is from its middle. */
const REACH: Record<PropKind, number> = { ball: PROP_SHAPES.ball.radius, ring: 0.162, club: 0.272 };

/** Whether two props overlap. */
export function touch(p: PropKind, a: PropPose, q: PropKind, b: PropPose): boolean {
  if (p === 'ring' && q === 'ring') return ringsTouch(a, b);
  if (p === 'ring') return rodTouchesRing(q, b, a);
  if (q === 'ring') return rodTouchesRing(p, a, b);
  return rodsTouch(p, a, q, b);
}

/** Half the length of a club, and how thick it is along the way. A ball is a rod without any length. */
const CLUB_HALF = 0.25;
const CLUB_RADII = [0.016, 0.012, 0.013, 0.018, 0.034, 0.044, 0.024];

function radiusAt(kind: PropKind, along: number): number {
  if (kind === 'ball') return PROP_SHAPES.ball.radius;
  const place = ((along + CLUB_HALF) / (2 * CLUB_HALF)) * (CLUB_RADII.length - 1);
  const i = Math.min(CLUB_RADII.length - 2, Math.floor(place));
  return CLUB_RADII[i] + (CLUB_RADII[i + 1] - CLUB_RADII[i]) * (place - i);
}

const halfLength = (kind: PropKind): number => (kind === 'club' ? CLUB_HALF : 0);

/** Places along a club to check, since it can touch by its widest part and not where it is nearest. */
const STATIONS = Array.from({ length: 13 }, (_, i) => CLUB_HALF * (i / 6 - 1));
const stationsOf = (kind: PropKind): number[] => (kind === 'club' ? STATIONS : [0]);

const THICKEST: Record<'ball' | 'club', number> = { ball: PROP_SHAPES.ball.radius, club: Math.max(...CLUB_RADII) };

/** The least room there can be between two rods, taking them to be as thick all along as at their widest. */
function rodGap(p: 'ball' | 'club', a: PropPose, q: 'ball' | 'club', b: PropPose): number {
  const [m, n] = [a.axis, b.axis];
  const x = a.position.x - b.position.x;
  const y = a.position.y - b.position.y;
  const z = a.position.z - b.position.z;
  const [ha, hb] = [halfLength(p), halfLength(q)];
  const c = m.x * n.x + m.y * n.y + m.z * n.z;
  const d = m.x * x + m.y * y + m.z * z;
  const e = n.x * x + n.y * y + n.z * z;
  const square = 1 - c * c;
  let s = square > 1e-6 ? clamp((c * e - d) / square, -ha, ha) : 0;
  const t = clamp(s * c + e, -hb, hb);
  s = clamp(t * c - d, -ha, ha);
  const apart = Math.hypot(x + m.x * s - n.x * t, y + m.y * s - n.y * t, z + m.z * s - n.z * t);
  return apart - THICKEST[p] - THICKEST[q];
}

function rodsTouch(p: 'ball' | 'club', a: PropPose, q: 'ball' | 'club', b: PropPose): boolean {
  if (rodGap(p, a, q, b) > 0) return false;
  return rodTouches(p, a, q, b) || (q === 'club' && rodTouches(q, b, p, a));
}

/** Compares places along one rod with the nearest points of the other. */
function rodTouches(p: PropKind, a: PropPose, q: PropKind, b: PropPose): boolean {
  const between = sub(a.position, b.position);
  const c = dot(a.axis, b.axis);
  const [d, e] = [dot(a.axis, between), dot(b.axis, between)];
  const half = halfLength(q);
  const square = 1 - c * c;
  const nearest = square > 1e-6 ? clamp((c * e - d) / square, -halfLength(p), halfLength(p)) : 0;
  return [nearest, ...stationsOf(p)].some((s) => {
    const t = clamp(s * c + e, -half, half);
    const gap = distance(addScaled(a.position, a.axis, s), addScaled(b.position, b.axis, t));
    return gap < radiusAt(p, s) + radiusAt(q, t);
  });
}

/** Rings are flat, between these distances from the middle. */
const RING = { inner: 0.128, middle: 0.145, outer: 0.162, thickness: 0.008 };

/** Where a point is from a ring's point of view: how far off its plane, and how far from its middle. */
function seenFrom(ring: PropPose, point: Vec3): { off: number; out: number } {
  const from = sub(point, ring.position);
  const off = dot(from, ring.axis);
  return { off, out: length(addScaled(from, ring.axis, -off)) };
}

const onBand = (out: number, margin: number): boolean => out > RING.inner - margin && out < RING.outer + margin;

function rodTouchesRing(kind: PropKind, rod: PropPose, ring: PropPose): boolean {
  const half = halfLength(kind);
  const slope = dot(rod.axis, ring.axis);
  const { off } = seenFrom(ring, rod.position);
  // Besides where it goes through the plane of the ring, it can lie across it.
  const through = Math.abs(slope) > 1e-6 ? clamp(-off / slope, -half, half) : 0;
  return [through, ...stationsOf(kind)].some((along) => {
    const radius = radiusAt(kind, along);
    const seen = seenFrom(ring, addScaled(rod.position, rod.axis, along));
    return Math.abs(seen.off) < radius && onBand(seen.out, radius);
  });
}

function ringsTouch(a: PropPose, b: PropPose): boolean {
  const apart = sub(b.position, a.position);
  const line = cross(a.axis, b.axis);
  const tilt = length(line);
  // Edge to edge in much the same plane.
  if (tilt * RING.middle < RING.thickness)
    return Math.abs(dot(apart, a.axis)) < RING.thickness && length(apart) < 2 * RING.outer;
  return crosses(a, b) || crosses(b, a);
}

/** Whether the middle of one ring's band goes through the other's. */
function crosses(a: PropPose, b: PropPose): boolean {
  // Points on the circle are middle ± along the line where the planes meet, so find that line's distance.
  const along = normalize(cross(a.axis, b.axis));
  const down = cross(along, a.axis);
  const nearestPoint = -dot(sub(a.position, b.position), b.axis) / dot(down, b.axis);
  const square = RING.middle ** 2 - nearestPoint ** 2;
  if (square < 0) return false;
  const root = Math.sqrt(square);
  const middle = addScaled(a.position, down, nearestPoint);
  return [-root, root].some((s) => onBand(seenFrom(b, addScaled(middle, along, s)).out, RING.outer - RING.middle));
}
