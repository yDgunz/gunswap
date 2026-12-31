import { BODY, type Vec3 } from '../core';
import { add, addScaled, cross, normalize, scale, sub, vec } from '../core/vec3';
import { armBone, fingerBone, FOREARM, REST_ARM, REST_WRIST as WRIST, SKULL, trunkBone, type ArmPart, type Sign, type TrunkPart } from './rig';

/** How finely the body is modelled, and the hands, which have gaps between their fingers. In metres. */
const CELL = 0.0125;
const FINE = 0.004;
/** Space is searched for the surface in blocks this many cells wide. */
const BLOCK = 5;

const { shoulder: SHOULDER, elbow: ELBOW } = REST_ARM;
/** From the middle of the hand back to the wrist. */
export const WRIST_BACK = 0.058;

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

/** Distance to a limb whose thickness changes along it. */
function limb(x: number, y: number, z: number, [a, b, sizes]: Limb): number {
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
/** From one place to another, and half the thickness at even steps between. Muscles are these too, thickest in the middle. */
type Limb = [Vec3, Vec3, number[]];

const SPINE = BODY.shoulder.z;
const { torso: TORSO, collar: COLLAR } = BODY;
/** How far down the hips go from the bottom of that. */
const HIPS = 0.11;

/** The hips, which round off so gradually that there's no telling where they start. `down` is from there. */
function hips(x: number, down: number, z: number): number {
  const { width, depth } = TORSO[0];
  const u = down / HIPS;
  const steep = hypot((2 * x) / (width * width), (2.6 * u ** 1.6) / HIPS, (2 * z) / (depth * depth));
  return ((x / width) ** 2 + (z / depth) ** 2 + u ** 2.6 - 1) / max(12, steep);
}

function torso(x: number, y: number, fromSpine: number): number {
  const low = TORSO[0].y;
  const high = TORSO[TORSO.length - 1].y;
  if (y < low) return hips(x, low - y, fromSpine - TORSO[0].back);
  const level = min(high, y);
  let i = 0;
  while (i < TORSO.length - 2 && TORSO[i + 1].y < level) i++;
  const [a, b] = [TORSO[i], TORSO[i + 1]];
  const t = (level - a.y) / (b.y - a.y);
  // Smooth through the heights that are given, instead of having a crease at each.
  const [before, after] = [TORSO[max(0, i - 1)], TORSO[min(TORSO.length - 1, i + 2)]];
  const curve = (n: 'width' | 'depth' | 'back') => {
    // Going straight down at the bottom, to meet the hips.
    const m0 = i === 0 ? 0 : ((b[n] - before[n]) / (b.y - before.y)) * (b.y - a.y);
    const m1 = ((after[n] - a[n]) / (after.y - a.y)) * (b.y - a.y);
    return a[n] * (1 + 2 * t) * (1 - t) ** 2 + m0 * t * (1 - t) ** 2 + b[n] * t * t * (3 - 2 * t) + m1 * t * t * (t - 1);
  };
  const [w, d, z] = [curve('width'), curve('depth'), fromSpine - curve('back')];
  const near = sqrt((x / w) ** 2 + (z / d) ** 2);
  const slope = sqrt((x / (w * w)) ** 2 + (z / (d * d)) ** 2);
  const sideways = near < 1e-6 ? -min(w, d) : (near * (near - 1)) / slope;
  const beyond = abs(y - level);
  return beyond > 0 ? hypot(max(0, sideways), beyond) : sideways;
}

/** From the breastbone out to the front of the shoulder. */
const CHEST: Limb = [vec(0.04, 1.338, SPINE - 0.05), vec(SHOULDER.x - 0.035, 1.378, SPINE - 0.03), [0.022, 0.031, 0.033, 0.029, 0.022]];
/** From the armpit down to the small of the back. */
const LATS: Limb = [vec(0.122, 1.365, SPINE + 0.018), vec(0.082, 1.15, SPINE + 0.004), [0.02, 0.029, 0.029, 0.023, 0.014]];
/** Over the shoulder blade. */
const BLADE: Limb = [vec(0.06, 1.41, SPINE + 0.048), vec(0.075, 1.27, SPINE + 0.056), [0.016, 0.0245, 0.0255, 0.0225, 0.015]];
/** The slope from the neck to the shoulder. */
const YOKE: Limb = [vec(0.014, 1.515, SPINE + 0.008), vec(SHOULDER.x - 0.012, SHOULDER.y + 0.004, SPINE + 0.004), [0.026, 0.024, 0.0265, 0.031, 0.034]];
/** The collarbone, just under the skin. */
const CLAVICLE: Limb = [vec(COLLAR.x, COLLAR.y, COLLAR.z + 0.007), vec(SHOULDER.x - 0.03, SHOULDER.y + 0.026, SPINE - 0.012), [0.009, 0.0085, 0.009]];
/** From behind the ear to the breastbone, which turns the head. */
const STRAP: Limb = [vec(0.038, 1.575, SPINE - 0.004), vec(0.016, 1.445, COLLAR.z + 0.008), [0.011, 0.0125, 0.0115, 0.009]];

/** Everything but the arms. */
function trunk(x: number, y: number, z: number): number {
  const head = blend(
    egg(x, y - 1.652, z - SPINE + 0.014, 0.077, 0.096, 0.091), egg(x, y - 1.592, z - SPINE + 0.036, 0.051, 0.054, 0.056), 0.05,
  );
  const fromSpine = z - SPINE;
  const bare = torso(x, y, fromSpine);
  // Nothing on the ribs stands out further than this, and nothing below them does at all.
  if (bare > 0.13 || y < 1.08) return blend(bare, head, 0.03);
  let ribs = blend(bare, limb(x, y, z, CHEST), 0.05);
  ribs = blend(blend(ribs, limb(x, y, z, LATS), 0.035), limb(x, y, z, BLADE), 0.055);
  ribs = blend(blend(ribs, limb(x, y, z, YOKE), 0.045), limb(x, y, z, STRAP), 0.022);
  return blend(blend(ribs, limb(x, y, z, CLAVICLE), 0.045), head, 0.03);
}

/** Which way each half of the arm goes, and then which way is in towards the body, and towards the side that it bends to. */
const DOWN = normalize(sub(ELBOW, SHOULDER));
const ON = normalize(sub(WRIST, ELBOW));
const IN = REST_ARM.hinge;
const [FRONT, OVER] = [cross(DOWN, IN), cross(ON, IN)];
/** A place in the upper arm or the forearm, so far along it, in towards the body, and to the side that it bends to. */
const inUpper = (along: number, inward: number, front: number) => addScaled(addScaled(addScaled(SHOULDER, DOWN, along), IN, inward), FRONT, front);
const inFore = (along: number, inward: number, over: number) => addScaled(addScaled(addScaled(ELBOW, ON, along), IN, inward), OVER, over);
const [UPPER, LOWER] = [BODY.upperArm, BODY.forearm];

/** Where the arm leaves its line before the elbow, and joins the next one after it. It curves from one to the other. */
const [BEFORE, AFTER] = [SHOULDER, WRIST].map((end) => add(ELBOW, scale(normalize(sub(end, ELBOW)), 0.05)));
const JOINT = 0.0295;
const HUMERUS: Limb = [SHOULDER, BEFORE, [0.0365, 0.0365, 0.033, 0.031, 0.03, JOINT]];
/** The two bones of the forearm. One is thick at the elbow, and the other at the wrist, on the side of the thumb. */
const ULNA: Limb = [AFTER, vec(WRIST.x - 0.0085, WRIST.y, WRIST.z), [JOINT, 0.0275, 0.0235, 0.0195, 0.0165, 0.0155]];
const RADIUS: Limb = [AFTER, vec(WRIST.x + 0.0085, WRIST.y, WRIST.z), [JOINT, 0.027, 0.0235, 0.0205, 0.0178, 0.0165]];
/** The muscle that caps the shoulder. */
const DELTOID: Limb = [inUpper(0.012, -0.002, 0), inUpper(0.15, -0.007, 0.001), [0.034, 0.0405, 0.0375, 0.029, 0.017]];
const BICEPS: Limb = [inUpper(0.09, 0.002, 0.008), inUpper(UPPER - 0.035, 0, 0.01), [0.014, 0.025, 0.029, 0.026, 0.014]];
const TRICEPS: Limb = [inUpper(0.06, 0, -0.009), inUpper(UPPER - 0.05, 0, -0.004), [0.014, 0.027, 0.0295, 0.0255, 0.018]];
/** The muscles that close the hand are on the inside of the forearm, and those that hold it up are on the outside. */
const FLEXORS: Limb = [inFore(0.022, 0.008, 0), inFore(0.17, 0.007, 0.002), [0.018, 0.0245, 0.0245, 0.018, 0.01]];
const EXTENSORS: Limb = [inFore(0.022, -0.007, 0.004), inFore(0.165, -0.008, 0.002), [0.016, 0.0235, 0.024, 0.019, 0.011]];

/** The bend of the elbow, with the point of the bone at the back of it. */
function elbow(x: number, y: number, z: number): number {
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
  return nearest - JOINT;
}

function arm(x: number, y: number, z: number): number {
  // No part of it is thicker than this, so from further off there is no need to look closely.
  const away = min(rod(x, y, z, SHOULDER, ELBOW, 0.055, 0.045), rod(x, y, z, ELBOW, WRIST, 0.045, 0.03));
  if (away > 0.05) return away;
  const fore = blend(limb(x, y, z, ULNA), limb(x, y, z, RADIUS), 0.012);
  let d = min(limb(x, y, z, HUMERUS), elbow(x, y, z), fore);
  for (const muscle of [BICEPS, TRICEPS, FLEXORS, EXTENSORS]) d = blend(d, limb(x, y, z, muscle), 0.02);
  return blend(d, limb(x, y, z, DELTOID), 0.03);
}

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
  return blend(trunk(x, y, z), limbs, 0.004 + 0.046 * smooth(1.25, 1.37, y));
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

type Claim = [(side: Sign) => number, number];
const ofTrunk = (part: TrunkPart, share: number): Claim => [() => trunkBone(part), share];
const ofArm = (part: ArmPart, share: number): Claim => [(side) => armBone(side, part), share];

/** How much each bone moves a point on the right half. Only a few of them do at once. */
function weigh(part: Part, x: number, y: number, z: number): Claim[] {
  const upper = rod(x, y, z, SHOULDER, ELBOW, 0.042, 0.03);
  const fore = rod(x, y, z, ELBOW, WRIST, 0.031, 0.0185);
  /** Metres along each half of the arm, and how far to the front of the upper one. */
  const along = (from: Vec3, way: Vec3) => (x - from.x) * way.x + (y - from.y) * way.y + (z - from.z) * way.z;
  const down = along(SHOULDER, DOWN);
  const on = along(ELBOW, ON);
  const front = along(SHOULDER, FRONT);

  const isArm = part === 'arms' ? 1 : smooth(-0.06, 0.07, trunk(x, y, z) - min(upper, fore, hand(x - WRIST.x, y - WRIST.y, z - WRIST.z + WRIST_BACK))) * smooth(1.56, 1.46, y);
  const isFore = isArm * smooth(-0.045, 0.045, upper - fore);
  const isHand = isFore * smooth(-0.022, 0.016, on - LOWER);
  const claims: Claim[] = [];

  // The trunk, shared out from the hips to the head, and with what lies over the shoulder blade and collarbone going with those.
  const isTrunk = 1 - isArm;
  if (isTrunk > 0) {
    const overLoin = smooth(1.0, 1.12, y);
    const overChest = smooth(1.09, 1.25, y);
    const overNeck = smooth(1.445, 1.51, y);
    const overHead = smooth(SKULL.y - 0.05, SKULL.y + 0.03, y);
    const onCollar = overChest * (1 - overNeck) * smooth(0.045, 0.15, x) * smooth(1.27, 1.39, y);
    claims.push(
      ofTrunk('pelvis', isTrunk * (1 - overLoin)), ofTrunk('loin', isTrunk * (overLoin - overChest)),
      ofTrunk('chest', isTrunk * (overChest - overNeck - onCollar)), ofArm('collar', isTrunk * onCollar),
      ofTrunk('neck', isTrunk * (overNeck - overHead)), ofTrunk('head', isTrunk * overHead),
    );
  }
  const isUpper = isArm - isFore;
  if (isUpper > 0) {
    const belly = smooth(0.08, 0.15, down) * smooth(UPPER - 0.02, UPPER - 0.1, down);
    const biceps = belly * smooth(-0.004, 0.018, front);
    const triceps = belly * smooth(0.004, -0.018, front);
    const twisted = smooth(0.05, 0.22, down);
    // The very top of the shoulder is halfway between the blade that it hangs from and the arm.
    const capped = part === 'arms' ? 0 : 0.5 * smooth(0.1, -0.04, down);
    const rest = isUpper * (1 - biceps - triceps);
    claims.push(
      ofArm('biceps', isUpper * biceps), ofArm('triceps', isUpper * triceps),
      ofArm('collar', rest * capped), ofArm('upper', rest * (1 - capped) * (1 - twisted)), ofArm('above', rest * (1 - capped) * twisted),
    );
  }
  const isRolled = isFore - isHand;
  if (isRolled > 0) {
    const share = on / LOWER;
    const belly = 0.6 * smooth(0.05, 0.2, share) * smooth(0.5, 0.3, share);
    // Each bone of the forearm hands over to the next.
    const place = unit((share - 0.08) / 0.85) * (FOREARM.length - 1);
    FOREARM.forEach((name, n) => claims.push(ofArm(name, isRolled * (1 - belly) * max(0, 1 - abs(place - n)))));
    claims.push(ofArm('flexors', isRolled * belly));
  }
  if (isHand < 1) claims.push(ofArm('hand', isHand));
  else {
    const digits = weighDigits(x - WRIST.x, y - WRIST.y, z - WRIST.z + WRIST_BACK);
    claims.push(ofArm('hand', 1 - digits.reduce((sum, d) => sum + d, 0)));
    digits.forEach((share, n) => claims.push([(side) => fingerBone(side, Math.floor(n / 3), n % 3), share]));
  }
  // Those that mean the same bone go together, so that they count as one.
  return claims.reduce<Claim[]>((all, claim) => {
    const same = all.find(([bone]) => bone(1) === claim[0](1));
    if (same) same[1] += claim[1];
    else if (claim[1] > 0) all.push(claim);
    return all;
  }, []);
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
    const claims = weigh(part, positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]);
    const most = claims.sort((a, b) => b[1] - a[1]).slice(0, 4);
    const total = most.reduce((sum, [, share]) => sum + share, 0);
    most.forEach(([bone, share], n) => {
      for (const side of [1, -1] as const) {
        const at = (side > 0 ? v : v + 1) * 4 + n;
        weights[at] = share / total;
        bones[at] = bone(side);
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
