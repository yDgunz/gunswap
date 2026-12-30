import { BufferAttribute, BufferGeometry, Vector3 } from 'three';
import { solveArm, type Vec3 } from '../core';
import { vec } from '../core/vec3';

/** How finely the body is modelled, in metres. */
const CELL = 0.0075;
/** Space is searched for the surface in blocks this many cells wide. */
const BLOCK = 5;

/** A hand is a palm for balls, or a fist for things with a handle. */
export type HandShape = 'palm' | 'fist';

/** The arms are modelled as they are when waiting for a catch, so that they are hardly ever bent far from it. */
const WRIST = vec(0.235, 1.0, 0.03);
const { shoulder: SHOULDER, elbow: ELBOW } = solveArm(WRIST, 1);
/** From the middle of the hand back to the wrist. */
export const WRIST_BACK: Record<HandShape, number> = { palm: 0.05, fist: 0.034 };

/** The joints of the right arm as it is modelled. The left is its mirror image. */
export const REST = { shoulder: SHOULDER, elbow: ELBOW, wrist: WRIST };

/** What moves the body: the torso, then for each arm its upper half, two halves of the forearm that share its twist, and the hand. */
export const BONES = 9;
export const boneOf = (side: 1 | -1, part: 0 | 1 | 2 | 3): number => (side > 0 ? 1 : 5) + part;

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
const finger = (x: number, reach: number, r: number): Rod[] => [
  [vec(x * 0.92, -0.004, -0.022), vec(x * 1.02, 0.001, -0.022 - reach * 0.5), r * 1.08, r],
  [vec(x * 1.02, 0.001, -0.022 - reach * 0.5), vec(x * 1.0, 0.015, -0.022 - reach * 0.93), r, r * 0.82],
];
/** Relative to the middle of the hand: +x is the thumb's side of a right hand, +y is out of the palm, and −z is where fingers point. */
const FINGERS = [finger(0.027, 0.064, 0.0088), finger(0.0092, 0.071, 0.0091), finger(-0.0092, 0.067, 0.0088), finger(-0.0265, 0.054, 0.0079)];
const THUMB: Rod[] = [
  [vec(0.02, -0.003, 0.022), vec(0.044, 0.006, -0.004), 0.0135, 0.0105],
  [vec(0.044, 0.006, -0.004), vec(0.05, 0.019, -0.031), 0.0105, 0.0085],
];
const HEEL = vec(0, -0.003, 0.012);

function openHand(x: number, y: number, z: number, wrist: number): number {
  let d = egg(x, y + 0.004, z + 0.002, 0.039, 0.0145, 0.04);
  d = blend(d, rod(x, y, z, HEEL, vec(0, 0, wrist), 0.02, 0.0185), 0.03);
  let fingers = Infinity;
  for (const [near, far] of FINGERS)
    fingers = min(fingers, blend(rod(x, y, z, ...near), rod(x, y, z, ...far), 0.006));
  d = blend(d, fingers, 0.014);
  return blend(d, blend(rod(x, y, z, ...THUMB[0]), rod(x, y, z, ...THUMB[1]), 0.01), 0.016);
}

/** Closed around a handle that goes through the middle. */
function fist(x: number, y: number, z: number, wrist: number): number {
  let d = egg(x, y + 0.002, z + 0.004, 0.033, 0.03, 0.034);
  // Knuckles, wrapped round the front.
  for (const at of [0.021, 0.007, -0.007, -0.021])
    d = blend(d, hypot(x - at, y - 0.004, z + 0.024) - 0.0125, 0.009);
  d = blend(d, rod(x, y, z, vec(0.024, 0.008, 0.012), vec(0.026, 0.026, -0.016), 0.012, 0.0095), 0.012);
  return blend(d, rod(x, y, z, vec(0, 0, 0.008), vec(0, 0, wrist), 0.022, 0.0185), 0.028);
}

/** Distance to the surface of the right half of the body. The left half is its mirror image. */
function distance(shape: HandShape, x: number, y: number, z: number): number {
  const wrist = WRIST_BACK[shape];
  const [hx, hy, hz] = [x - WRIST.x, y - WRIST.y, z - WRIST.z + wrist];
  const hand = shape === 'palm' ? openHand(hx, hy, hz, wrist) : fist(hx, hy, hz, wrist);
  // Only the shoulder grows out of the body. Further down, arms that come close don't stick to it.
  const joined = 0.004 + 0.056 * smooth(1.24, 1.36, y);
  const body = blend(trunk(x, y, z), rod(x, y, z, YOKE[0], YOKE[1], 0.02, 0.034), 0.055);
  return blend(body, blend(arm(x, y, z), hand, 0.02), joined);
}

/** How much each bone moves a point on the right half. Only a few of them do at once. */
function weigh(x: number, y: number, z: number): number[] {
  const upper = rod(x, y, z, SHOULDER, ELBOW, 0.04, 0.0265);
  const fore = rod(x, y, z, ELBOW, WRIST, 0.028, 0.0185);
  const [dx, dy, dz] = [WRIST.x - ELBOW.x, WRIST.y - ELBOW.y, WRIST.z - ELBOW.z];
  const length = hypot(dx, dy, dz);
  /** Metres from the elbow, along the forearm. */
  const down = ((x - ELBOW.x) * dx + (y - ELBOW.y) * dy + (z - ELBOW.z) * dz) / length;

  const isArm = smooth(-0.045, 0.05, trunk(x, y, z) - min(upper, fore)) * smooth(1.56, 1.46, y);
  const isFore = isArm * smooth(-0.03, 0.03, upper - fore);
  const isHand = isFore * smooth(-0.022, 0.016, down - length);
  const isTwisted = isFore * smooth(0.25, 0.8, down / length) - isHand;
  return [1 - isArm, isArm - isFore, isFore - isHand - max(0, isTwisted), max(0, isTwisted), isHand];
}

export interface Sculpture {
  /** Head and torso, up to where the arms begin. */
  trunk: BufferGeometry;
  arms: BufferGeometry;
}

/**
 * Models a whole body in one piece, by finding the surface of shapes that melt into each other.
 * Every small cell that the surface goes through gets a point, and neighbouring points are joined up.
 */
export function sculpt(shape: HandShape): Sculpture {
  const field = (x: number, y: number, z: number) => distance(shape, abs(x), y, z);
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
  const inArm = new Uint8Array(count);
  for (let v = 0; v < count; v++) {
    const x = positions[v * 3];
    const side = x < 0 ? -1 : 1;
    const all = weigh(abs(x), positions[v * 3 + 1], positions[v * 3 + 2]);
    const most = [0, 1, 2, 3, 4].sort((a, b) => all[b] - all[a]).slice(0, 4);
    const total = most.reduce((sum, b) => sum + all[b], 0);
    most.forEach((bone, n) => {
      bones[v * 4 + n] = bone === 0 ? 0 : boneOf(side, (bone - 1) as 0 | 1 | 2 | 3);
      weights[v * 4 + n] = all[bone] / total;
    });
    inArm[v] = Number(all[0] < 0.5);
  }

  // Wherever an edge between cells crosses the surface, join up the points of the four cells around it.
  const [trunkIndex, armIndex]: [number[], number[]] = [[], []];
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
          const index = inArm[a] + inArm[b] + inArm[c] + inArm[d] > 1 ? armIndex : trunkIndex;
          if (isIn) index.push(a, b, c, a, c, d);
          else index.push(a, c, b, a, d, c);
        }
      }

  const shared = new BufferGeometry()
    .setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
    .setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3))
    .setAttribute('skinIndex', new BufferAttribute(bones, 4))
    .setAttribute('skinWeight', new BufferAttribute(weights, 4));
  const part = (index: number[]) => {
    const geometry = new BufferGeometry();
    for (const [name, attribute] of Object.entries(shared.attributes)) geometry.setAttribute(name, attribute);
    return geometry.setIndex(index);
  };
  return { trunk: part(trunkIndex), arms: part(armIndex) };
}

const sculptures = new Map<HandShape, Sculpture>();

/** Shared by every juggler, for the life of the page. */
export function sculptureOf(shape: HandShape): Sculpture {
  const known = sculptures.get(shape) ?? sculpt(shape);
  sculptures.set(shape, known);
  return known;
}
