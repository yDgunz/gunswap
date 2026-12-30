import { BufferAttribute, BufferGeometry, Vector3 } from 'three';
import { solveArm, type Vec3 } from '../core';
import { vec } from '../core/vec3';

/** How finely the body is modelled, in metres. */
const CELL = 0.0075;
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
 * and then two for each finger and thumb.
 */
export const BONES = 29;
export const boneOf = (side: 1 | -1, part: 0 | 1 | 2 | 3): number => (side > 0 ? 1 : 5) + part;
export const fingerBoneOf = (side: 1 | -1, digit: number, joint: 0 | 1): number => (side > 0 ? 9 : 19) + digit * 2 + joint;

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
/** The slope from the neck to the shoulder. */
const YOKE = [vec(0.014, 1.492, SPINE + 0.008), vec(SHOULDER.x - 0.045, SHOULDER.y + 0.006, SPINE)];

/** Head to hips, but without the head: an ellipse at every height. These are half its width and half its depth, from the bottom up. */
const TORSO = [
  [1.03, 0.104, 0.075], [1.07, 0.107, 0.077], [1.13, 0.111, 0.078], [1.21, 0.124, 0.082],
  [1.29, 0.14, 0.086], [1.35, 0.146, 0.083], [1.4, 0.134, 0.072], [1.44, 0.092, 0.056], [1.475, 0.054, 0.044], [1.51, 0.041, 0.04],
  [1.56, 0.038, 0.039], [1.6, 0.038, 0.039],
];

/** Half the thickness of the arm, as a smooth function of the way from the shoulder to the elbow, and from there to the wrist. */
const UPPER = [0.0365, 0.0398, 0.0385, 0.0345, 0.0305, 0.0275];
const LOWER = [0.0275, 0.0295, 0.0285, 0.0245, 0.0205, 0.0185];

function torso(x: number, y: number, z: number): number {
  const low = TORSO[0][0];
  const high = TORSO[TORSO.length - 1][0];
  const level = min(high, max(low, y));
  let i = 0;
  while (i < TORSO.length - 2 && TORSO[i + 1][0] < level) i++;
  const [a, b] = [TORSO[i], TORSO[i + 1]];
  const t = (level - a[0]) / (b[0] - a[0]);
  // Smooth through the heights that are given, instead of having a crease at each.
  const [before, after] = [TORSO[max(0, i - 1)], TORSO[min(TORSO.length - 1, i + 2)]];
  const curve = (n: 1 | 2) => {
    const m0 = ((b[n] - before[n]) / (b[0] - before[0])) * (b[0] - a[0]);
    const m1 = ((after[n] - a[n]) / (after[0] - a[0])) * (b[0] - a[0]);
    return a[n] * (1 + 2 * t) * (1 - t) ** 2 + m0 * t * (1 - t) ** 2 + b[n] * t * t * (3 - 2 * t) + m1 * t * t * (t - 1);
  };
  // Shrunk by the size of its rounded ends.
  const round = 0.025;
  const [w, d] = [curve(1) - round, curve(2) - round];
  const near = sqrt((x / w) ** 2 + (z / d) ** 2);
  const slope = sqrt((x / (w * w)) ** 2 + (z / (d * d)) ** 2);
  const sideways = near < 1e-6 ? -min(w, d) : (near * (near - 1)) / slope;
  const beyond = abs(y - level);
  return (beyond > 0 ? hypot(max(0, sideways), beyond) : sideways) - round;
}

/** Everything but the arms. */
function trunk(x: number, y: number, z: number): number {
  const head = blend(
    egg(x, y - 1.648, z - SPINE + 0.004, 0.078, 0.098, 0.09), egg(x, y - 1.588, z - SPINE + 0.024, 0.052, 0.055, 0.058), 0.05,
  );
  const hips = egg(x, y - TORSO[0][0], z - SPINE, TORSO[0][1], 0.095, TORSO[0][2]);
  return blend(min(torso(x, y, z - SPINE), hips), head, 0.03);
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

const arm = (x: number, y: number, z: number) =>
  blend(limb(x, y, z, SHOULDER, ELBOW, UPPER), limb(x, y, z, ELBOW, WRIST, LOWER), 0.025);

type Rod = [Vec3, Vec3, number, number];
/** Two rods, end to end. */
type Digit = [Rod, Rod];
const digit = (knuckle: Vec3, middle: Vec3, tip: Vec3, sizes: [number, number, number]): Digit => [
  [knuckle, middle, sizes[0], sizes[1]], [middle, tip, sizes[1], sizes[2]],
];
/** Modelled fanned out and nearly flat, which keeps them apart. `Grip` brings them together. */
const finger = (x: number, reach: number, r: number): Digit => {
  const out = (along: number) => x * (0.95 + along * 0.62);
  return digit(
    vec(out(0), -0.003, -0.024), vec(out(0.52), 0, -0.024 - reach * 0.52), vec(out(1), 0.006, -0.024 - reach * 0.97),
    [r * 1.08, r, r * 0.84],
  );
};
/**
 * The index to the little finger, then the thumb. Relative to the middle of the hand: +x is the thumb's side
 * of a right hand, +y is out of the palm, and −z is where fingers point.
 */
export const DIGITS: Digit[] = [
  finger(0.0275, 0.066, 0.0088), finger(0.0093, 0.073, 0.0091), finger(-0.0093, 0.069, 0.0088), finger(-0.027, 0.056, 0.0079),
  digit(vec(0.02, -0.003, 0.022), vec(0.046, 0.004, -0.003), vec(0.059, 0.013, -0.029), [0.0135, 0.0105, 0.0085]),
];
const THUMB = 4;
const HEEL = vec(0, -0.003, 0.012);

function hand(x: number, y: number, z: number): number {
  let d = egg(x, y + 0.004, z + 0.002, 0.039, 0.0145, 0.04);
  d = blend(d, rod(x, y, z, HEEL, vec(0, 0, WRIST_BACK), 0.02, 0.0185), 0.03);
  let fingers = Infinity;
  for (const [near, far] of DIGITS.slice(0, THUMB)) fingers = min(fingers, blend(rod(x, y, z, ...near), rod(x, y, z, ...far), 0.006));
  d = blend(d, fingers, 0.014);
  const [near, far] = DIGITS[THUMB];
  return blend(d, blend(rod(x, y, z, ...near), rod(x, y, z, ...far), 0.01), 0.016);
}

/** The whole juggler, or only what they see of themselves. */
export type Part = 'whole' | 'arms';

/** Distance to the surface of the right half of the body. The left half is its mirror image. */
function distance(part: Part, x: number, y: number, z: number): number {
  const limbs = blend(arm(x, y, z), hand(x - WRIST.x, y - WRIST.y, z - WRIST.z + WRIST_BACK), 0.02);
  if (part === 'arms') return limbs;
  // Only the shoulder grows out of the body. Further down, arms that come close don't stick to it.
  const joined = 0.004 + 0.056 * smooth(1.24, 1.36, y);
  const body = blend(trunk(x, y, z), rod(x, y, z, YOKE[0], YOKE[1], 0.02, 0.034), 0.055);
  return blend(body, limbs, joined);
}

/** How much each finger bone moves a point near the hand, as a share of all that moves it. */
function weighDigits(x: number, y: number, z: number): number[] {
  const apart = DIGITS.map(([near, far]) => min(rod(x, y, z, ...near), rod(x, y, z, ...far)));
  const nearest = min(...apart);
  // Skin between two fingers goes with both.
  const claims = apart.map((d) => max(0, 1 - (d - nearest) / 0.005));
  const total = claims.reduce((sum, c) => sum + c, 0);
  return DIGITS.flatMap(([[knuckle, middle], [, tip]], n) => {
    const beyond = (from: Vec3, to: Vec3, at: Vec3, soft: number) => {
      const [dx, dy, dz] = [to.x - from.x, to.y - from.y, to.z - from.z];
      return smooth(-soft, soft, ((x - at.x) * dx + (y - at.y) * dy + (z - at.z) * dz) / hypot(dx, dy, dz));
    };
    const share = (claims[n] / total) * beyond(knuckle, middle, knuckle, n === THUMB ? 0.014 : 0.009);
    const end = share * beyond(knuckle, tip, middle, 0.008);
    return [share - end, end];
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
  const isFore = isArm * smooth(-0.03, 0.03, upper - fore);
  const isHand = isFore * smooth(-0.022, 0.016, down - length);
  const isTwisted = isFore * smooth(0.25, 0.8, down / length) - isHand;
  const others = [1 - isArm, isArm - isFore, isFore - isHand - max(0, isTwisted), max(0, isTwisted)];
  if (isHand < 1) return [...others, isHand];
  const digits = weighDigits(x - WRIST.x, y - WRIST.y, z - WRIST.z + WRIST_BACK);
  return [...others, 1 - digits.reduce((sum, d) => sum + d, 0), ...digits];
}

/**
 * Models a body in one piece, by finding the surface of shapes that melt into each other.
 * Every small cell that the surface goes through gets a point, and neighbouring points are joined up.
 */
export function sculpt(part: Part): BufferGeometry {
  const field = (x: number, y: number, z: number) => distance(part, abs(x), y, z);
  const start = { x: -0.36, y: 0.88, z: -0.14 };
  const [nx, ny, nz] = [2 * Math.ceil(0.36 / CELL), Math.ceil(0.9 / CELL), Math.ceil(0.56 / CELL)];
  start.x = (-nx / 2) * CELL;
  const at = (i: number, j: number, k: number) => i + (nx + 1) * (j + (ny + 1) * k);
  const values = new Float32Array((nx + 1) * (ny + 1) * (nz + 1)).fill(1);
  // Most of space is nowhere near the surface. Work out the right half, and copy it.
  const half = (BLOCK * CELL) / 2;
  const near = half * sqrt(3) * 1.5;
  for (let k = 0; k <= nz; k += BLOCK)
    for (let j = 0; j <= ny; j += BLOCK)
      for (let i = nx / 2; i <= nx; i += BLOCK) {
        const middle = field(start.x + i * CELL + half, start.y + j * CELL + half, start.z + k * CELL + half);
        const known = abs(middle) > near;
        for (let c = k; c < min(k + BLOCK, nz + 1); c++)
          for (let b = j; b < min(j + BLOCK, ny + 1); b++)
            for (let a = i; a < min(i + BLOCK, nx + 1); a++) {
              const value = known ? middle : field(start.x + a * CELL, start.y + b * CELL, start.z + c * CELL);
              values[at(a, b, c)] = values[at(nx - a, b, c)] = value;
            }
      }

  const vertexOf = new Int32Array(values.length).fill(-1);
  const positions: number[] = [];
  const normals: number[] = [];
  const corners = new Float32Array(8);
  const slope = new Vector3();
  const measure = (x: number, y: number, z: number) => {
    const h = 0.0008;
    return slope.set(
      field(x + h, y, z) - field(x - h, y, z), field(x, y + h, z) - field(x, y - h, z), field(x, y, z + h) - field(x, y, z - h),
    ).divideScalar(2 * h);
  };
  for (let k = 0; k < nz; k++)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        let inside = 0;
        for (let c = 0; c < 8; c++) {
          corners[c] = values[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))];
          if (corners[c] < 0) inside++;
        }
        if (inside === 0 || inside === 8) continue;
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
        [x, y, z] = [start.x + (i + x / n) * CELL, start.y + (j + y / n) * CELL, start.z + (k + z / n) * CELL];
        // Then settle on the surface itself.
        measure(x, y, z);
        const push = max(-CELL, min(CELL, field(x, y, z) / max(0.3, slope.lengthSq())));
        positions.push(x - slope.x * push, y - slope.y * push, z - slope.z * push);
        slope.normalize();
        normals.push(slope.x, slope.y, slope.z);
        vertexOf[at(i, j, k)] = positions.length / 3 - 1;
      }

  const count = positions.length / 3;
  const bones = new Uint8Array(count * 4);
  const weights = new Float32Array(count * 4);
  for (let v = 0; v < count; v++) {
    const x = positions[v * 3];
    const side = x < 0 ? -1 : 1;
    const all = weigh(part, abs(x), positions[v * 3 + 1], positions[v * 3 + 2]);
    const most = all.map((_, b) => b).sort((a, b) => all[b] - all[a]).slice(0, 4);
    const total = most.reduce((sum, b) => sum + all[b], 0);
    most.forEach((bone, n) => {
      bones[v * 4 + n] = bone === 0 ? 0 : bone < 5 ? boneOf(side, (bone - 1) as 0 | 1 | 2 | 3) : fingerBoneOf(side, (bone - 5) >> 1, ((bone - 5) & 1) as 0 | 1);
      weights[v * 4 + n] = all[bone] / total;
    });
  }

  // Wherever an edge between cells crosses the surface, join up the points of the four cells around it.
  const index: number[] = [];
  const steps = [at(1, 0, 0), at(0, 1, 0), at(0, 0, 1)];
  for (let k = 1; k < nz; k++)
    for (let j = 1; j < ny; j++)
      for (let i = 1; i < nx; i++) {
        const here = at(i, j, k);
        for (let axis = 0; axis < 3; axis++) {
          const isIn = values[here] < 0;
          if (isIn === values[here + steps[axis]] < 0) continue;
          const [u, v] = [steps[(axis + 1) % 3], steps[(axis + 2) % 3]];
          const [a, b, c, d] = [vertexOf[here - u - v], vertexOf[here - v], vertexOf[here], vertexOf[here - u]];
          if (isIn) index.push(a, b, c, a, c, d);
          else index.push(a, c, b, a, d, c);
        }
      }

  return new BufferGeometry()
    .setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
    .setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3))
    .setAttribute('skinIndex', new BufferAttribute(bones, 4))
    .setAttribute('skinWeight', new BufferAttribute(weights, 4))
    .setIndex(index);
}

const sculptures = new Map<Part, BufferGeometry>();

/** Shared by every juggler, for the life of the page. */
export function sculptureOf(part: Part): BufferGeometry {
  const known = sculptures.get(part) ?? sculpt(part);
  sculptures.set(part, known);
  return known;
}
