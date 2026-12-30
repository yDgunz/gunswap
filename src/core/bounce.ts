import { PatternError } from './errors';
import { fall, Flight, GRAVITY, type Parabola } from './flight';
import type { BounceSpec, BounceStyle } from './notation';
import type { Surface } from './surface';
import { add, addScaled, distance, dot, length, scale, sub, vec, type Vec3 } from './vec3';

/**
 * Finds how to throw a ball so that it bounces off the given surfaces, in order,
 * and arrives at a given point at a given time.
 *
 * Between bounces a ball follows a parabola, so the time it meets a plane is the
 * root of a quadratic and a whole path can be traced exactly, with no time steps.
 * That leaves one unknown, the throw velocity, which is refined with Newton's
 * method. A throw usually has several solutions (a lift and a force bounce can take
 * equally long), so the search starts from throws aimed all over the first surface,
 * at many speeds, and gathers every distinct answer before choosing between them.
 */
export interface BounceProblem {
  from: Vec3;
  to: Vec3;
  duration: number;
  bounce: BounceSpec;
  surfaces: Surface[];
  radius: number;
  /** Coefficient of restitution: the share of speed into the surface that comes back out. */
  bounciness: number;
}

const AIM_TIMES = 24;
const AIM_GRID = [-0.9, -0.45, 0, 0.45, 0.9];
const NEWTON_STEPS = 25;
/** Acceptable miss at the catch, in metres. */
const TOLERANCE = 1e-6;
const EPSILON = 1e-6;

const cache = new Map<string, Flight | PatternError>();
const CACHE_LIMIT = 2000;

export function solveBounce(problem: BounceProblem): Flight {
  const key = JSON.stringify(problem, (_, v) => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v));
  let result = cache.get(key);
  if (!result) {
    result = solve(problem);
    if (cache.size >= CACHE_LIMIT) cache.clear();
    cache.set(key, result);
  }
  if (result instanceof PatternError) throw result;
  return result;
}

function solve(problem: BounceProblem): Flight | PatternError {
  const { style, surfaces: order } = problem.bounce;
  const missing = order.find((i) => i >= problem.surfaces.length);
  if (missing !== undefined)
    return new PatternError(
      problem.surfaces.length ? `There is no surface ${missing} to bounce off` : 'Add a surface to bounce off',
    );

  const solutions = findThrows(problem);
  const match = solutions.find((s) => !style || styleOf(s) === style);
  if (match) return match;

  const time = `${problem.duration.toFixed(2)}s`;
  if (solutions.length === 0)
    return new PatternError(
      `No bounce fits in ${time}. Try a different beat length, or move or enlarge the surface`,
    );
  const others = [...new Set(solutions.map(styleOf))].join(' or ');
  return new PatternError(`No ${style} bounce takes ${time}, but a ${others} bounce does`);
}

/** Every way to make the bounce, gentlest throw first. */
export function findThrows(problem: BounceProblem): Flight[] {
  const found: Flight[] = [];
  for (const guess of aim(problem)) {
    const velocity = refine(problem, guess);
    const arcs = velocity && trace(problem, velocity);
    if (!arcs || !isClear(problem, arcs)) continue;
    const isNew = found.every((f) => distance(f.tossVelocity, arcs[0].velocity) > 1e-3);
    if (isNew) found.push(new Flight(arcs, problem.duration));
  }
  return found.sort((a, b) => length(a.tossVelocity) - length(b.tossVelocity));
}

export function styleOf(flight: Pick<Flight, 'tossVelocity' | 'catchVelocity'>): BounceStyle {
  const rising = flight.catchVelocity.y > 0;
  if (flight.tossVelocity.y > 0) return rising ? 'lift' : 'hyperlift';
  return rising ? 'hyperforce' : 'force';
}

/** Throws that would reach a spread of points on the first surface at a spread of times. */
function* aim({ from, to, duration, bounce, surfaces }: BounceProblem): Generator<Vec3> {
  const first = surfaces[bounce.surfaces[0]];
  // Level surfaces never deflect a ball sideways, so where to aim is already decided by the catch.
  const level = bounce.surfaces.every((i) => Math.abs(surfaces[i].normal.y) > 1 - 1e-9);
  const targets = level
    ? [{ ...scale(add(from, to), 0.5), y: first.center.y }]
    : AIM_GRID.flatMap((u) =>
        AIM_GRID.map((v) =>
          addScaled(addScaled(first.center, first.right, u * first.size), first.up, v * first.size),
        ),
      );
  for (let i = 1; i <= AIM_TIMES; i++) {
    const t = (duration * i) / (AIM_TIMES + 1);
    for (const target of targets) yield Flight.direct(from, target, t).tossVelocity;
  }
}

/** Newton's method on the throw velocity, backing off whenever a step makes things worse. */
function refine(problem: BounceProblem, guess: Vec3): Vec3 | undefined {
  let velocity = guess;
  let miss = missOf(problem, velocity);
  for (let i = 0; i < NEWTON_STEPS && miss; i++) {
    const error = length(miss);
    if (error < TOLERANCE) return velocity;

    const h = 1e-6;
    const dx = missOf(problem, add(velocity, vec(h, 0, 0)));
    const dy = missOf(problem, add(velocity, vec(0, h, 0)));
    const dz = missOf(problem, add(velocity, vec(0, 0, h)));
    if (!dx || !dy || !dz) return undefined;
    const slope = (d: Vec3) => scale(sub(d, miss!), 1 / h);
    const step = solveLinear(slope(dx), slope(dy), slope(dz), miss);
    if (!step) return undefined;

    let next: Vec3 | undefined;
    let nextMiss: Vec3 | undefined;
    for (let size = 1; size > 0.01; size /= 2) {
      next = addScaled(velocity, step, -size);
      nextMiss = missOf(problem, next);
      if (nextMiss && length(nextMiss) < error) break;
      nextMiss = undefined;
    }
    if (!next || !nextMiss) return undefined;
    velocity = next;
    miss = nextMiss;
  }
  return undefined;
}

/** How far from the target the ball is when it should be caught. */
function missOf(problem: BounceProblem, velocity: Vec3): Vec3 | undefined {
  const arcs = trace(problem, velocity);
  if (!arcs) return undefined;
  const last = arcs[arcs.length - 1];
  return sub(along(last, problem.duration - last.start), problem.to);
}

/**
 * Follows a throw through its bounces, treating each surface as an endless plane.
 * Undefined if it can't make every bounce before the catch.
 */
function trace(problem: BounceProblem, velocity: Vec3): Parabola[] | undefined {
  const { duration, bounce, surfaces, radius, bounciness } = problem;
  let arc: Parabola = { start: 0, position: problem.from, velocity };
  const arcs = [arc];
  for (const index of bounce.surfaces) {
    const { normal } = surfaces[index];
    const t = timeToHit(arc, surfaces[index], radius);
    if (t === undefined || arc.start + t >= duration) return undefined;
    const incoming = fall(arc.velocity, t);
    arc = {
      start: arc.start + t,
      position: along(arc, t),
      velocity: addScaled(incoming, normal, -(1 + bounciness) * dot(incoming, normal)),
    };
    arcs.push(arc);
  }
  return arcs;
}

/** Seconds until the ball, on either side, first touches the surface's plane. */
function timeToHit(arc: Parabola, { center, normal }: Surface, radius: number): number | undefined {
  const height = dot(sub(arc.position, center), normal);
  const side = Math.sign(height) || 1;
  // Solve a·t² + b·t + c = 0 for the gap between the ball and the plane.
  const a = (-side * normal.y * GRAVITY) / 2;
  const b = side * dot(arc.velocity, normal);
  const c = side * height - radius;
  // Clear of the plane, or touching it because it has just bounced. Any deeper is a bad start.
  if (c < -EPSILON) return undefined;
  if (Math.abs(a) < 1e-9) {
    const t = -c / b;
    return t > EPSILON ? t : undefined;
  }
  const discriminant = b * b - 4 * a * c;
  if (discriminant < 0) return undefined;
  const root = Math.sqrt(discriminant);
  const early = Math.min((-b - root) / (2 * a), (-b + root) / (2 * a));
  const late = Math.max((-b - root) / (2 * a), (-b + root) / (2 * a));
  if (early > EPSILON) return early;
  return late > EPSILON ? late : undefined;
}

/** Whether every bounce lands on the actual square, with no other surface in the way. */
function isClear({ surfaces, bounce, radius, duration }: BounceProblem, arcs: Parabola[]): boolean {
  return arcs.every((arc, i) => {
    const end = (arcs[i + 1]?.start ?? duration) - arc.start;
    const target = bounce.surfaces[i];
    if (i < bounce.surfaces.length && !isWithin(surfaces[target], along(arc, end))) return false;
    return surfaces.every((surface, s) => {
      if (s === target) return true;
      const t = timeToHit(arc, surface, radius);
      return t === undefined || t >= end - EPSILON || !isWithin(surface, along(arc, t));
    });
  });
}

function isWithin({ center, right, up, size }: Surface, point: Vec3): boolean {
  const offset = sub(point, center);
  return Math.abs(dot(offset, right)) <= size && Math.abs(dot(offset, up)) <= size;
}

const along = ({ position, velocity }: Parabola, t: number): Vec3 => {
  const point = addScaled(position, velocity, t);
  point.y -= (GRAVITY / 2) * t * t;
  return point;
};

/** Solves [a b c]·x = d, where a, b and c are columns. */
export function solveLinear(a: Vec3, b: Vec3, c: Vec3, d: Vec3): Vec3 | undefined {
  const det = triple(a, b, c);
  if (Math.abs(det) < 1e-12) return undefined;
  return vec(triple(d, b, c) / det, triple(a, d, c) / det, triple(a, b, d) / det);
}

const triple = (a: Vec3, b: Vec3, c: Vec3): number =>
  a.x * (b.y * c.z - b.z * c.y) - b.x * (a.y * c.z - a.z * c.y) + c.x * (a.y * b.z - a.z * b.y);
