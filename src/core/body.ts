import { add, addScaled, clamp, cross, length, normalize, reject, scale, smoothstep, sub, vec, type Vec3 } from './vec3';

/**
 * The juggler's proportions, in metres. Positions are in the juggler's own frame: +x is
 * to their right, y is height above the floor and +z is behind them.
 */
export const BODY = {
  /** Height of y = 0 in a hand path. */
  handHeight: 1.05,
  /** The right shoulder. The left is its mirror image, and the spine runs between them. */
  shoulder: vec(0.19, 1.405, 0.28),
  upperArm: 0.31,
  forearm: 0.29,
  /** Radii of the arm, tapering from joint to joint. */
  armRadius: { shoulder: 0.036, elbow: 0.028, wrist: 0.021 },
  /** The torso is an ellipse at every height: half its width and half its depth, from the bottom up. */
  torso: [
    { y: 0.93, width: 0, depth: 0 },
    { y: 0.935, width: 0.045, depth: 0.034 },
    { y: 0.955, width: 0.08, depth: 0.06 },
    { y: 0.99, width: 0.099, depth: 0.073 },
    { y: 1.04, width: 0.106, depth: 0.077 },
    { y: 1.12, width: 0.112, depth: 0.079 },
    { y: 1.21, width: 0.127, depth: 0.084 },
    { y: 1.29, width: 0.144, depth: 0.087 },
    { y: 1.35, width: 0.157, depth: 0.083 },
    { y: 1.395, width: 0.163, depth: 0.073 },
    { y: 1.425, width: 0.15, depth: 0.061 },
    { y: 1.448, width: 0.112, depth: 0.05 },
    { y: 1.466, width: 0.066, depth: 0.042 },
    { y: 1.485, width: 0.041, depth: 0.037 },
    { y: 1.53, width: 0.034, depth: 0.034 },
    { y: 1.56, width: 0, depth: 0 },
  ],
} as const;

/** Space to leave between an arm's surface and the torso. */
const CLEARANCE = 0.012;
/** The top of the upper arm is meant to join the torso, so only look below this fraction of it. */
const ARMPIT = 0.4;
const SWIVEL_STEP = Math.PI / 36;
const MAX_SWIVEL = (Math.PI * 5) / 6;

/** How far a shoulder rolls forward and in when its arm reaches right across the body. */
const SHOULDER_ROLL = vec(-0.025, -0.01, -0.095);

export interface ArmPose {
  shoulder: Vec3;
  elbow: Vec3;
  /** How much longer the arm has to be to reach. 1 unless the hand is out of range. */
  stretch: number;
}

/** How straight arms get, and how near they are to that when they start to give. */
const STRAIGHT = 0.992;
const GIVE = 0.09;

/**
 * How much longer an arm is made, to reach a share of its length away. An elbow would snap into line as its arm
 * became quite straight, so arms never do, and instead give a little as they come close.
 */
function stretchFor(reach: number): number {
  const needed = reach / STRAIGHT;
  const near = Math.max(0, GIVE - Math.abs(needed - 1)) / GIVE;
  return Math.max(1, needed) + (near * near * GIVE) / 4;
}

/**
 * Finds the elbow for a hand position. `side` is 1 for the right arm and -1 for the left.
 *
 * Once the shoulder and wrist are placed, the elbow can only swivel on a circle between them.
 * It hangs down in a relaxed position if it can, and otherwise lifts out sideways just
 * far enough to keep the arm clear of the body.
 */
export function solveArm(wrist: Vec3, side: number): ArmPose {
  const across = smoothstep(clamp((0.12 - wrist.x * side) / 0.36, 0, 1));
  const rolled = addScaled(BODY.shoulder, SHOULDER_ROLL, across);
  const shoulder = vec(rolled.x * side, rolled.y, rolled.z);
  const reach = sub(wrist, shoulder);
  const distance = length(reach);
  const axis = scale(reach, 1 / distance);
  const stretch = stretchFor(distance / (BODY.upperArm + BODY.forearm));
  const a = BODY.upperArm * stretch;
  const b = BODY.forearm * stretch;
  const along = (distance * distance + a * a - b * b) / (2 * distance);
  const radius = Math.sqrt(Math.max(0, a * a - along * along));

  const middle = addScaled(shoulder, axis, along);
  const relaxed = normalize(reject(vec(0.4 * side, -1, 0.3), axis));
  const lifted = scale(cross(axis, relaxed), -side);
  const elbowAt = (swivel: number) =>
    add(middle, add(scale(relaxed, radius * Math.cos(swivel)), scale(lifted, radius * Math.sin(swivel))));
  const roomAt = (swivel: number) => armClearance(shoulder, elbowAt(swivel), wrist) - CLEARANCE;

  let best = 0;
  let mostRoom = roomAt(0);
  for (let swivel = SWIVEL_STEP; mostRoom < 0 && swivel <= MAX_SWIVEL; swivel += SWIVEL_STEP) {
    const room = roomAt(swivel);
    if (room > mostRoom) [best, mostRoom] = [swivel, room];
  }
  if (best > 0 && mostRoom >= 0) {
    // Settle on the exact angle where the arm comes free, so that it moves smoothly.
    let touching = best - SWIVEL_STEP;
    for (let i = 0; i < 10; i++) {
      const between = (touching + best) / 2;
      if (roomAt(between) < 0) touching = between;
      else best = between;
    }
  }
  return { shoulder, elbow: elbowAt(best), stretch };
}

/** The smallest gap between the surfaces of an arm and the torso. Negative if they overlap. */
export function armClearance(shoulder: Vec3, elbow: Vec3, wrist: Vec3): number {
  const { armRadius } = BODY;
  let gap = Infinity;
  const check = (from: Vec3, to: Vec3, r0: number, r1: number, start: number, samples: number) => {
    for (let i = 0; i <= samples; i++) {
      const u = start + ((1 - start) * i) / samples;
      const x = from.x + (to.x - from.x) * u;
      const y = from.y + (to.y - from.y) * u;
      const z = from.z + (to.z - from.z) * u;
      gap = Math.min(gap, torsoDistance(x, y, z) - (r0 + (r1 - r0) * u));
    }
  };
  check(shoulder, elbow, armRadius.shoulder, armRadius.elbow, ARMPIT, 6);
  check(elbow, wrist, armRadius.elbow, armRadius.wrist, 0, 12);
  return gap;
}

/** Roughly how far a point is from the torso's surface, measured level with it. */
function torsoDistance(x: number, y: number, z: number): number {
  const { torso, shoulder } = BODY;
  const dz = z - shoulder.z;
  const away = Math.hypot(x, dz);
  // Below and above the torso, measure to its nearest end.
  const low = torso[2];
  const high = torso[torso.length - 5];
  const level = Math.min(high.y, Math.max(low.y, y));
  let i = 2;
  while (torso[i + 1].y < level) i++;
  const [below, above] = [torso[i], torso[i + 1]];
  const u = (level - below.y) / (above.y - below.y);
  const width = below.width + (above.width - below.width) * u;
  const depth = below.depth + (above.depth - below.depth) * u;
  // The ellipse's radius in this direction.
  const edge = away > 1e-6 ? 1 / Math.hypot(x / away / width, dz / away / depth) : 0;
  const sideways = away - edge;
  const vertical = Math.abs(y - level);
  return vertical > 0 ? Math.hypot(Math.max(0, sideways), vertical) : sideways;
}
