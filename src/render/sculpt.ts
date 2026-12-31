import { solveArm, type Vec3 } from '../core';
import { add, normalize, scale, sub, vec } from '../core/vec3';

/** How finely the body is modelled, and the hands, which have gaps between their fingers. In metres. */
const CELL = 0.0125;
const FINE = 0.004;
/** Space is searched for the surface in blocks this many cells wide. */
const BLOCK = 5;

/** The arms are modelled as they are when waiting for a catch, so that they are hardly ever bent far from it. */
const WRIST = vec(0.235, 1.0, 0.03);
const { shoulder: SHOULDER, elbow: ELBOW } = solveArm(WRIST, 1);
/** From the middle of the hand back to the wrist. */
export const WRIST_BACK = 0.05;

/** The joints of the right arm as it is modelled. The left is its mirror image. */
export const REST = { shoulder: SHOULDER, elbow: ELBOW, wrist: WRIST };

/**
 * What moves the body: the torso, then for each arm its upper half, two halves of the forearm that share its twist, and the hand,
 * then three for each finger and thumb, and last the head.
 */
export const BONES = 40;
export const HEAD = BONES - 1;
export const boneOf = (side: 1 | -1, part: 0 | 1 | 2 | 3): number => (side > 0 ? 1 : 5) + part;
export const fingerBoneOf = (side: 1 | -1, digit: number, joint: number): number => (side > 0 ? 9 : 24) + digit * 3 + joint;

const { sqrt, min, max, abs, hypot } = Math;
const unit = (v: number) => min(1, max(0, v));
const smooth = (from: number, to: number, v: number) => {
  const t = unit((v - from) / (to - from));
  return t * t * (3 - 2 * t);
};

/** Joins two shapes, given the distance to each, with a fillet about as wide as `k`. */
function blend(a: number, b: number, k: number): number {
  const h = max(k - abs(a - b), 0) / k;
  return min(a, b) - (h * h * h * k) / 6;
}

/** Distance to a rod that tapers from one radius to another. */
function rod(x: number, y: number, z: number, a: Vec3, b: Vec3, from: number, to: number): number {
  const [dx, dy, dz] = [b.x - a.x, b.y - a.y, b.z - a.z];
  const t = unit(((x - a.x) * dx + (y - a.y) * dy + (z - a.z) * dz) / (dx * dx + dy * dy + dz * dz));
  return hypot(x - a.x - dx * t, y - a.y - dy * t, z - a.z - dz * t) - (from + (to - from) * t);
}

/** Roughly the distance to an ellipsoid. */
function egg(x: number, y: number, z: number, rx: number, ry: number, rz: number): number {
  const near = sqrt((x / rx) ** 2 + (y / ry) ** 2 + (z / rz) ** 2);
  const slope = sqrt((x / (rx * rx)) ** 2 + (y / (ry * ry)) ** 2 + (z / (rz * rz)) ** 2);
  return slope < 1e-6 ? -min(rx, ry, rz) : (near * (near - 1)) / slope;
}

const SPINE = SHOULDER.z;
/** What the head turns about, at the top of the neck. */
export const NECK = vec(0, 1.545, SPINE);
/** The slope from the neck to the shoulder. */
const YOKE = [vec(0.014, 1.492, SPINE + 0.008), vec(SHOULDER.x - 0.045, SHOULDER.y + 0.006, SPINE)];

/** Head to hips, but without the head: an ellipse at every height. These are half its width and half its depth, from the bottom up. */
const TORSO = [
  [1.03, 0.105, 0.075], [1.07, 0.106, 0.0762], [1.13, 0.1115, 0.0785], [1.21, 0.124, 0.082],
  [1.29, 0.14, 0.086], [1.35, 0.146, 0.083], [1.4, 0.134, 0.072], [1.44, 0.092, 0.056], [1.475, 0.054, 0.044], [1.51, 0.041, 0.04],
  [1.56, 0.038, 0.039], [1.6, 0.038, 0.039],
];

/** How far down the hips go from there. */
const HIPS = 0.125;

/** The hips, which round off so gradually that there's no telling where they start. `down` is from there. */
function hips(x: number, down: number, z: number): number {
  const [, w, d] = TORSO[0];
  const u = down / HIPS;
  const steep = hypot((2 * x) / (w * w), (2.6 * u ** 1.6) / HIPS, (2 * z) / (d * d));
  return ((x / w) ** 2 + (z / d) ** 2 + u ** 2.6 - 1) / max(12, steep);
}

/** Half the thickness of the arm, as a smooth function of the way from the shoulder to the elbow, and from there to the wrist. */
const UPPER = [0.0365, 0.0395, 0.0383, 0.0352, 0.0322, 0.0302];
const LOWER = [0.0302, 0.0298, 0.0278, 0.0245, 0.0208, 0.0185];

function torso(x: number, y: number, z: number): number {
  const low = TORSO[0][0];
  const high = TORSO[TORSO.length - 1][0];
  if (y < low) return hips(x, low - y, z);
  const level = min(high, max(low, y));
  let i = 0;
  while (i < TORSO.length - 2 && TORSO[i + 1][0] < level) i++;
  const [a, b] = [TORSO[i], TORSO[i + 1]];
  const t = (level - a[0]) / (b[0] - a[0]);
  // Smooth through the heights that are given, instead of having a crease at each.
  const [before, after] = [TORSO[max(0, i - 1)], TORSO[min(TORSO.length - 1, i + 2)]];
  const curve = (n: 1 | 2) => {
    // Going straight down at the bottom, to meet the hips.
    const m0 = i === 0 ? 0 : ((b[n] - before[n]) / (b[0] - before[0])) * (b[0] - a[0]);
    const m1 = ((after[n] - a[n]) / (after[0] - a[0])) * (b[0] - a[0]);
    return a[n] * (1 + 2 * t) * (1 - t) ** 2 + m0 * t * (1 - t) ** 2 + b[n] * t * t * (3 - 2 * t) + m1 * t * t * (t - 1);
  };
  const [w, d] = [curve(1), curve(2)];
  const near = sqrt((x / w) ** 2 + (z / d) ** 2);
  const slope = sqrt((x / (w * w)) ** 2 + (z / (d * d)) ** 2);
  const sideways = near < 1e-6 ? -min(w, d) : (near * (near - 1)) / slope;
  const beyond = abs(y - level);
  return beyond > 0 ? hypot(max(0, sideways), beyond) : sideways;
}

/** Everything but the arms. */
function trunk(x: number, y: number, z: number): number {
  const head = blend(
    egg(x, y - 1.648, z - SPINE + 0.004, 0.078, 0.098, 0.09), egg(x, y - 1.588, z - SPINE + 0.024, 0.052, 0.055, 0.058), 0.05,
  );
  return blend(torso(x, y, z - SPINE), head, 0.03);
}

/** Distance to a limb whose thickness changes along it. */
function limb(x: number, y: number, z: number, a: Vec3, b: Vec3, sizes: number[]): number {
  const [dx, dy, dz] = [b.x - a.x, b.y - a.y, b.z - a.z];
  const t = unit(((x - a.x) * dx + (y - a.y) * dy + (z - a.z) * dz) / (dx * dx + dy * dy + dz * dz));
  // A curve through all of them, with no corners.
  const place = t * (sizes.length - 1);
  const i = min(sizes.length - 2, Math.floor(place));
  const u = place - i;
  const [p, q, r, s] = [sizes[max(0, i - 1)], sizes[i], sizes[i + 1], sizes[min(sizes.length - 1, i + 2)]];
  const size = q + 0.5 * u * (r - p + u * (2 * p - 5 * q + 4 * r - s + u * (3 * (q - r) + s - p)));
  return hypot(x - a.x - dx * t, y - a.y - dy * t, z - a.z - dz * t) - size;
}

/** Where the arm leaves its line before the elbow, and joins the next one after it. It curves from one to the other. */
const [BEFORE, AFTER] = [SHOULDER, WRIST].map((end) => add(ELBOW, scale(normalize(sub(end, ELBOW)), 0.056)));

function bend(x: number, y: number, z: number): number {
  const away = hypot(x - ELBOW.x, y - ELBOW.y, z - ELBOW.z) - 0.095;
  if (away > 0.04) return away;
  // Close in on the nearest place along the curve.
  let [t, step, nearest] = [0.5, 0.25, Infinity];
  const from = (u: number) => {
    const [a, b, c] = [(1 - u) ** 2, 2 * u * (1 - u), u * u];
    return hypot(
      x - a * BEFORE.x - b * ELBOW.x - c * AFTER.x, y - a * BEFORE.y - b * ELBOW.y - c * AFTER.y,
      z - a * BEFORE.z - b * ELBOW.z - c * AFTER.z,
    );
  };
  for (; step > 0.002; step /= 2) {
    const [low, high] = [from(t - step), from(t + step)];
    t += low < high ? -step : step;
    nearest = min(nearest, low, high);
  }
  return nearest - LOWER[0];
}

const arm = (x: number, y: number, z: number) =>
  min(limb(x, y, z, SHOULDER, BEFORE, UPPER), bend(x, y, z), limb(x, y, z, AFTER, WRIST, LOWER));

type Rod = [Vec3, Vec3, number, number];
/** Three rods, end to end. */
export type Digit = Rod[];
const digit = (points: Vec3[], sizes: number[]): Digit =>
  points.slice(1).map((point, i) => [points[i], point, sizes[i], sizes[i + 1]]);
/** Modelled fanned out and nearly flat, which keeps them apart. `bend` brings them together. */
const finger = (x: number, front: number, length: number, r: number): Digit => {
  const point = (along: number, y: number) => vec(x * (1 + 0.8 * along), y, front - length * along);
  return digit([point(0, -0.003), point(0.46, -0.0015), point(0.76, 0.001), point(1, 0.004)], [r * 1.08, r, r * 0.95, r * 0.85]);
};
/**
 * The index to the little finger, then the thumb. Relative to the middle of the hand: +x is the thumb's side
 * of a right hand, +y is out of the palm, and −z is where fingers point.
 */
export const DIGITS: Digit[] = [
  finger(0.0285, -0.034, 0.07, 0.0083), finger(0.0095, -0.037, 0.077, 0.0085),
  finger(-0.0095, -0.034, 0.072, 0.0082), finger(-0.0275, -0.027, 0.057, 0.0075),
  digit(
    [vec(0.016, -0.004, 0.03), vec(0.04, 0.002, 0.007), vec(0.056, 0.007, -0.016), vec(0.065, 0.011, -0.037)],
    [0.0138, 0.0112, 0.0098, 0.008],
  ),
];
const THUMB = 4;
const FINGERS = DIGITS.slice(0, THUMB);
const alongDigit = (x: number, y: number, z: number, rods: Digit): number => {
  let d = Infinity;
  for (const [from, to, start, end] of rods) d = min(d, rod(x, y, z, from, to, start, end));
  return d;
};

function hand(x: number, y: number, z: number): number {
  // From far away, all that matters is that it is.
  const away = hypot(x - 0.01, y, z + 0.03) - 0.1;
  if (away > 0.05) return away;
  let d = rod(x, y, z, vec(0, -0.002, 0.012), vec(0, 0, WRIST_BACK), 0.019, 0.0185);
  // The palm is what lies between the wrist and each knuckle.
  for (const [[knuckle]] of FINGERS)
    d = blend(d, rod(x, y, z, vec(knuckle.x * 0.62, -0.002, 0.022), knuckle, 0.0125, 0.0092), 0.016);
  let fingers = Infinity;
  for (const f of FINGERS) fingers = min(fingers, alongDigit(x, y, z, f));
  d = blend(d, fingers, 0.004);
  return blend(d, alongDigit(x, y, z, DIGITS[THUMB]), 0.014);
}

/** A surface, as plain numbers, so that a worker can make one and hand it over. */
export interface Sculpture {
  position: Float32Array;
  normal: Float32Array;
  /** The four bones that move each point, and how much each of them does. */
  bones: Uint8Array;
  weights: Float32Array;
  index: Uint16Array;
}

/** The whole juggler, or only what they see of themselves. */
export type Part = 'whole' | 'arms';

/** Distance to the surface of the right half of the body. The left half is its mirror image. */
function distance(part: Part, x: number, y: number, z: number): number {
  const limbs = blend(arm(x, y, z), hand(x - WRIST.x, y - WRIST.y, z - WRIST.z + WRIST_BACK), 0.03);
  if (part === 'arms') return limbs;
  // Only the shoulder grows out of the body. Further down, arms that come close don't stick to it.
  const joined = 0.004 + 0.056 * smooth(1.24, 1.36, y);
  const body = blend(trunk(x, y, z), rod(x, y, z, YOKE[0], YOKE[1], 0.02, 0.034), 0.055);
  return blend(body, limbs, joined);
}

/** How much each finger bone moves a point near the hand, as a share of all that moves it. */
function weighDigits(x: number, y: number, z: number): number[] {
  const apart = DIGITS.map((rods) => alongDigit(x, y, z, rods));
  const nearest = min(...apart);
  // The little skin there is between two fingers goes with both, and there is more of it by the thumb.
  const byThumb = nearest === apart[THUMB];
  const claims = apart.map((d, n) => max(0, 1 - (d - nearest) / (byThumb || n === THUMB ? 0.014 : 0.002)));
  const total = claims.reduce((sum, c) => sum + c, 0);
  return DIGITS.flatMap((rods, n) => {
    /** How far past the start of a part of the finger the point is, from 0 to 1. */
    const past = ([from, to]: Rod, soft: number) => {
      const [dx, dy, dz] = [to.x - from.x, to.y - from.y, to.z - from.z];
      return smooth(-soft, soft, ((x - from.x) * dx + (y - from.y) * dy + (z - from.z) * dz) / hypot(dx, dy, dz));
    };
    const first = (claims[n] / total) * past(rods[0], n === THUMB ? 0.021 : 0.007);
    const second = first * past(rods[1], 0.006);
    const third = second * past(rods[2], 0.005);
    return [first - second, second - third, third];
  });
}

/** How much each bone moves a point on the right half. Only a few of them do at once. */
function weigh(part: Part, x: number, y: number, z: number): number[] {
  const upper = rod(x, y, z, SHOULDER, ELBOW, 0.04, 0.0265);
  const fore = rod(x, y, z, ELBOW, WRIST, 0.028, 0.0185);
  const [dx, dy, dz] = [WRIST.x - ELBOW.x, WRIST.y - ELBOW.y, WRIST.z - ELBOW.z];
  const length = hypot(dx, dy, dz);
  /** Metres from the elbow, along the forearm. */
  const down = ((x - ELBOW.x) * dx + (y - ELBOW.y) * dy + (z - ELBOW.z) * dz) / length;

  const isArm = part === 'arms' ? 1 : smooth(-0.045, 0.05, trunk(x, y, z) - min(upper, fore)) * smooth(1.56, 1.46, y);
  const isFore = isArm * smooth(-0.045, 0.045, upper - fore);
  const isHand = isFore * smooth(-0.022, 0.016, down - length);
  const isTwisted = isFore * smooth(0.25, 0.8, down / length) - isHand;
  const isHead = (1 - isArm) * smooth(NECK.y - 0.06, NECK.y + 0.035, y);
  const others = [1 - isArm - isHead, isHead, isArm - isFore, isFore - isHand - max(0, isTwisted), max(0, isTwisted)];
  if (isHand < 1) return [...others, isHand];
  const digits = weighDigits(x - WRIST.x, y - WRIST.y, z - WRIST.z + WRIST_BACK);
  return [...others, 1 - digits.reduce((sum, d) => sum + d, 0), ...digits];
}

/** Places to look for the surface along one direction: close together from `low` to `high`, and further apart elsewhere. */
function rule(from: number, to: number, low: number, high: number): number[] {
  const marks = [from];
  while (marks[marks.length - 1] < to || (marks.length - 1) % BLOCK) {
    const at = marks[marks.length - 1];
    marks.push(at + min(CELL, FINE + 0.35 * max(0, low - CELL - at, at - high)));
  }
  return marks;
}

/** Goes through all of the cells in some blocks. */
function eachCell(blocks: [number, number, number][], visit: (i: number, j: number, k: number) => void): void {
  for (const [i, j, k] of blocks)
    for (let c = k; c < k + BLOCK; c++)
      for (let b = j; b < j + BLOCK; b++) for (let a = i; a < i + BLOCK; a++) visit(a, b, c);
}

/**
 * Models a body in one piece, by finding the surface of shapes that melt into each other.
 * Every small cell that the surface goes through gets a point, and neighbouring points are joined up.
 */
export function sculpt(part: Part): Sculpture {
  const field = (x: number, y: number, z: number) => distance(part, abs(x), y, z);
  const right = rule(0, 0.36, WRIST.x - 0.06, WRIST.x + 0.08);
  const xs = [...right.slice(1).reverse().map((x) => -x), ...right];
  const ys = rule(0.88, 1.78, WRIST.y - 0.025, WRIST.y + 0.03);
  const zs = rule(-0.17, 0.42, -0.17, WRIST.z - 0.02);
  const [nx, ny, nz] = [xs.length - 1, ys.length - 1, zs.length - 1];
  const at = (i: number, j: number, k: number) => i + (nx + 1) * (j + (ny + 1) * k);
  const values = new Float32Array((nx + 1) * (ny + 1) * (nz + 1)).fill(1);
  /** Corners of the blocks on the right half that the surface could go through. Most of space is nowhere near it. */
  const near: [number, number, number][] = [];
  for (let k = 0; k < nz; k += BLOCK)
    for (let j = 0; j < ny; j += BLOCK)
      for (let i = nx / 2; i < nx; i += BLOCK) {
        const [x, y, z] = [xs[i] + xs[i + BLOCK], ys[j] + ys[j + BLOCK], zs[k] + zs[k + BLOCK]].map((sum) => sum / 2);
        const middle = field(x, y, z);
        const known = abs(middle) > hypot(x - xs[i], y - ys[j], z - zs[k]) * 1.5;
        if (!known) near.push([i, j, k]);
        for (let c = k; c <= k + BLOCK; c++)
          for (let b = j; b <= j + BLOCK; b++)
            for (let a = i; a <= i + BLOCK; a++) {
              // Where blocks meet, what has been worked out already is as good or better.
              if (known && values[at(a, b, c)] !== 1) continue;
              values[at(a, b, c)] = values[at(nx - a, b, c)] = known ? middle : field(xs[a], ys[b], zs[c]);
            }
      }

  const vertexOf = new Int32Array(values.length).fill(-1);
  const positions: number[] = [];
  const normals: number[] = [];
  const corners = new Float32Array(8);
  /** The steepest way out, from four places around a point. */
  const slopeAt = (x: number, y: number, z: number): [number, number, number] => {
    const h = 0.0006;
    const [a, b, c, d] = [field(x + h, y - h, z - h), field(x - h, y - h, z + h), field(x - h, y + h, z - h), field(x + h, y + h, z + h)];
    return [(a - b - c + d) / (4 * h), (-a - b + c + d) / (4 * h), (-a + b - c + d) / (4 * h)];
  };
  eachCell(near, (i, j, k) => {
    let inside = 0;
    for (let c = 0; c < 8; c++) {
      corners[c] = values[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))];
      if (corners[c] < 0) inside++;
    }
    if (inside === 0 || inside === 8) return;
    // Start from the average of where the surface crosses the cell's edges.
    let [x, y, z, n] = [0, 0, 0, 0];
    for (let c = 0; c < 8; c++)
      for (const bit of [1, 2, 4]) {
        if (c & bit || corners[c] < 0 === corners[c | bit] < 0) continue;
        const t = corners[c] / (corners[c] - corners[c | bit]);
        x += (c & 1) + (bit === 1 ? t : 0);
        y += ((c >> 1) & 1) + (bit === 2 ? t : 0);
        z += (c >> 2) + (bit === 4 ? t : 0);
        n++;
      }
    const [w, h, d] = [xs[i + 1] - xs[i], ys[j + 1] - ys[j], zs[k + 1] - zs[k]];
    [x, y, z] = [xs[i] + (x / n) * w, ys[j] + (y / n) * h, zs[k] + (z / n) * d];
    const most = min(w, h, d);
    // Then settle on the surface itself.
    const [n1, n2, n3] = slopeAt(x, y, z);
    const steep = hypot(n1, n2, n3);
    const push = max(-most, min(most, field(x, y, z) / max(0.3, steep * steep)));
    [x, y, z] = [x - n1 * push, y - n2 * push, z - n3 * push];
    // Points on the left come right after the ones that they mirror.
    vertexOf[at(i, j, k)] = positions.length / 3;
    vertexOf[at(nx - 1 - i, j, k)] = positions.length / 3 + 1;
    positions.push(x, y, z, -x, y, z);
    normals.push(n1 / steep, n2 / steep, n3 / steep, -n1 / steep, n2 / steep, n3 / steep);
  });

  const count = positions.length / 3;
  const bones = new Uint8Array(count * 4);
  const weights = new Float32Array(count * 4);
  for (let v = 0; v < count; v += 2) {
    const all = weigh(part, positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]);
    const most = all.map((_, b) => b).filter((b) => all[b] > 0).sort((a, b) => all[b] - all[a]).slice(0, 4);
    const total = most.reduce((sum, b) => sum + all[b], 0);
    most.forEach((bone, n) => {
      for (const side of [1, -1] as const) {
        const at = (side > 0 ? v : v + 1) * 4 + n;
        weights[at] = all[bone] / total;
        if (bone >= 6) bones[at] = fingerBoneOf(side, Math.floor((bone - 6) / 3), (bone - 6) % 3);
        else if (bone > 1) bones[at] = boneOf(side, (bone - 2) as 0 | 1 | 2 | 3);
        else if (bone === 1) bones[at] = HEAD;
      }
    });
  }

  // Wherever an edge between cells crosses the surface, join up the points of the four cells around it.
  const index: number[] = [];
  const steps = [at(1, 0, 0), at(0, 1, 0), at(0, 0, 1)];
  const join = (i: number, j: number, k: number) => {
    const here = at(i, j, k);
    for (let axis = 0; axis < 3; axis++) {
      const isIn = values[here] < 0;
      if (isIn === values[here + steps[axis]] < 0) continue;
      const [u, v] = [steps[(axis + 1) % 3], steps[(axis + 2) % 3]];
      const [a, b, c, d] = [vertexOf[here - u - v], vertexOf[here - v], vertexOf[here], vertexOf[here - u]];
      if (isIn) index.push(a, b, c, a, c, d);
      else index.push(a, c, b, a, d, c);
    }
  };
  eachCell(near, (i, j, k) => {
    join(i, j, k);
    // The left half is its mirror image.
    join(nx - 1 - i, j, k);
  });

  return { position: new Float32Array(positions), normal: new Float32Array(normals), bones, weights, index: new Uint16Array(index) };
}
