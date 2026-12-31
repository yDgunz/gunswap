import {
  add, addScaled, clamp, cross, dot, length, normalize, reject, rotate, scale, smoothstep, sub, vec, type Vec3,
} from './vec3';

/**
 * The juggler's skeleton, in metres, for someone 1.75 m tall. Positions are in the juggler's own frame: +x is
 * to their right, y is height above the floor and +z is behind them. Only the right side is given, as the left
 * is its mirror image.
 */
export const BODY = {
  /** Height of y = 0 in a hand path. */
  handHeight: 1.05,
  /** What the ribcage turns about: the middle of the small of the back. */
  lumbar: vec(0, 1.1, 0.29),
  /** Where the collarbone hinges on the breastbone. */
  collar: vec(0.022, 1.432, 0.225),
  /** The ball of the upper arm, when the arm hangs. */
  shoulder: vec(0.18, 1.405, 0.28),
  upperArm: 0.31,
  forearm: 0.275,
  /** Radii of the arm, tapering from joint to joint. */
  armRadius: { shoulder: 0.038, elbow: 0.03, wrist: 0.021 },
  /**
   * The trunk is an ellipse at every height, from the hips to the top of the neck: half its width, half its depth,
   * and how far back its middle is from the shoulders. That goes in at the waist, out at the ribs and in at the neck, as spines do.
   */
  torso: [
    { y: 1, width: 0.122, depth: 0.084, back: -0.003 },
    { y: 1.05, width: 0.115, depth: 0.079, back: -0.008 },
    { y: 1.1, width: 0.108, depth: 0.077, back: -0.01 },
    { y: 1.16, width: 0.109, depth: 0.079, back: -0.007 },
    { y: 1.22, width: 0.119, depth: 0.084, back: 0 },
    { y: 1.28, width: 0.131, depth: 0.088, back: 0.005 },
    { y: 1.34, width: 0.139, depth: 0.086, back: 0.008 },
    { y: 1.385, width: 0.134, depth: 0.081, back: 0.007 },
    { y: 1.425, width: 0.104, depth: 0.068, back: 0.004 },
    { y: 1.46, width: 0.066, depth: 0.052, back: 0 },
    { y: 1.5, width: 0.048, depth: 0.046, back: -0.007 },
    { y: 1.55, width: 0.045, depth: 0.046, back: -0.014 },
    { y: 1.6, width: 0.045, depth: 0.046, back: -0.018 },
  ],
} as const;

const DEGREES = Math.PI / 180;

/** How the ribcage is turned from facing straight ahead, in radians: to the left, over to the left, and back. */
export interface Posture {
  turn: number;
  lean: number;
  arch: number;
}
export const UPRIGHT: Readonly<Posture> = Object.freeze({ turn: 0, lean: 0, arch: 0 });

const X = vec(1, 0, 0);
const Y = vec(0, 1, 0);
const Z = vec(0, 0, 1);
/** Turns a direction the way the ribcage is turned. */
export const withChest = (v: Vec3, { turn, lean, arch }: Posture): Vec3 => rotate(rotate(rotate(v, X, arch), Z, lean), Y, turn);
/** The reverse of `withChest`. */
export const againstChest = (v: Vec3, { turn, lean, arch }: Posture): Vec3 => rotate(rotate(rotate(v, Y, -turn), Z, -lean), X, -arch);

/** Space to leave between an arm's surface and the torso. */
const CLEARANCE = 0.012;
/** The top of the upper arm is meant to join the torso, so only look below this fraction of it. */
const ARMPIT = 0.4;
const SWIVEL_STEP = Math.PI / 36;
const MAX_SWIVEL = (Math.PI * 5) / 6;

/** The furthest that a collarbone swings forward, back and up. */
const PROTRACT = 30 * DEGREES;
const RETRACT = 16 * DEGREES;
const SHRUG = 18 * DEGREES;
/** Of the way that an arm is raised past the first part, this much is done by the shoulder blade. */
const RHYTHM = 1 / 3;
const SETTING = 35 * DEGREES;

export interface ArmPose {
  /** How far the collarbone has swung forward and up, in radians. */
  forward: number;
  up: number;
  collar: Vec3;
  shoulder: Vec3;
  elbow: Vec3;
  /** The axis that the elbow bends about, which points in towards the body when the arm hangs. */
  hinge: Vec3;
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

const mirrored = ({ x, y, z }: Vec3): Vec3 => vec(-x, y, z);

/**
 * Finds how an arm is placed for its wrist to be somewhere. `side` is 1 for the right arm and -1 for the left.
 *
 * The collarbone swings to carry the shoulder towards what the hand reaches for, and up as the arm is raised.
 * Then the elbow can only swivel on a circle between shoulder and wrist. It hangs down in a relaxed position if it can,
 * and otherwise lifts out sideways just far enough to keep the arm clear of the body. `lift` has it lift at least so far.
 */
export function solveArm(wrist: Vec3, side: number, posture: Posture = UPRIGHT, lift = 0): ArmPose {
  if (side < 0) {
    const { forward, up, stretch, ...arm } = solveArm(mirrored(wrist), 1, { turn: -posture.turn, lean: -posture.lean, arch: posture.arch }, lift);
    const hinge = scale(mirrored(arm.hinge), -1);
    return { forward, up, stretch, collar: mirrored(arm.collar), shoulder: mirrored(arm.shoulder), elbow: mirrored(arm.elbow), hinge };
  }
  // Everything happens on the ribcage, so work it out as if that were upright.
  const hand = add(BODY.lumbar, againstChest(sub(wrist, BODY.lumbar), posture));
  const reach = scale(sub(hand, BODY.shoulder), 1 / (BODY.upperArm + BODY.forearm));
  const across = smoothstep(clamp((0.12 - hand.x) / 0.36, 0, 1));
  const ahead = 0.55 * smoothstep(clamp((-reach.z - 0.25) / 0.85, 0, 1));
  const behind = smoothstep(clamp((reach.z + 0.05) / 0.5, 0, 1)) * (1 - across);
  const forward = PROTRACT * (1 - (1 - across) * (1 - ahead)) - RETRACT * behind;
  const hanging = bendArm(shoulderAt(forward, 0), hand, lift);
  // How far the upper arm is raised says how far the shoulder goes up with it.
  const raised = Math.acos(clamp((BODY.shoulder.y - hanging.elbow.y) / BODY.upperArm, -1, 1));
  const up = SHRUG * Math.tanh((RHYTHM * softly(raised - SETTING, 0.2)) / SHRUG);
  const shoulder = shoulderAt(forward, up);
  const { elbow, hinge, stretch } = bendArm(shoulder, hand, lift);
  const place = (p: Vec3) => add(BODY.lumbar, withChest(sub(p, BODY.lumbar), posture));
  return { forward, up, stretch, collar: place(BODY.collar), shoulder: place(shoulder), elbow: place(elbow), hinge: withChest(hinge, posture) };
}

/** `v` where it is positive and 0 where it isn't, but with a smooth start about as wide as `k`. */
export const softly = (v: number, k: number): number => (v + Math.sqrt(v * v + k * k)) / 2;

/** Turns a direction the way that the right collarbone swings, going forward first and then up. */
export const withCollar = (v: Vec3, forward: number, up: number): Vec3 => rotate(rotate(v, Z, up), Y, forward);

function shoulderAt(forward: number, up: number): Vec3 {
  return add(BODY.collar, withCollar(sub(BODY.shoulder, BODY.collar), forward, up));
}

/** Bends the right arm to reach from its shoulder to its wrist. */
function bendArm(shoulder: Vec3, wrist: Vec3, lift: number): Pick<ArmPose, 'elbow' | 'hinge' | 'stretch'> {
  const reach = sub(wrist, shoulder);
  const distance = length(reach);
  const axis = scale(reach, 1 / distance);
  const stretch = stretchFor(distance / (BODY.upperArm + BODY.forearm));
  const a = BODY.upperArm * stretch;
  const b = BODY.forearm * stretch;
  const along = (distance * distance + a * a - b * b) / (2 * distance);
  const radius = Math.sqrt(Math.max(0, a * a - along * along));

  const middle = addScaled(shoulder, axis, along);
  const relaxed = normalize(reject(vec(0.4, -1, 0.3), axis));
  const lifted = cross(relaxed, axis);
  const towards = (swivel: number) => add(scale(relaxed, Math.cos(swivel)), scale(lifted, Math.sin(swivel)));
  const elbowAt = (swivel: number) => addScaled(middle, towards(swivel), radius);
  const roomAt = (swivel: number) => armClearance(shoulder, elbowAt(swivel), wrist) - CLEARANCE;

  let best = lift;
  let mostRoom = roomAt(lift);
  for (let swivel = lift + SWIVEL_STEP; mostRoom < 0 && swivel <= MAX_SWIVEL; swivel += SWIVEL_STEP) {
    const room = roomAt(swivel);
    if (room > mostRoom) [best, mostRoom] = [swivel, room];
  }
  if (best > lift && mostRoom >= 0) {
    // Settle on the exact angle where the arm comes free, so that it moves smoothly.
    let touching = best - SWIVEL_STEP;
    for (let i = 0; i < 10; i++) {
      const between = (touching + best) / 2;
      if (roomAt(between) < 0) touching = between;
      else best = between;
    }
  }
  return { elbow: elbowAt(best), hinge: cross(axis, towards(best)), stretch };
}

/** The smallest gap between the surfaces of an arm and an upright torso. Negative if they overlap. */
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

/** The part of the torso that arms could touch: from the hips to the top of the ribs. Lower down it rounds off. */
const RIBS = 8;
const HIP = 0.06;

/** Roughly how far a point is from the torso's surface, measured level with it. */
export function torsoDistance(x: number, y: number, z: number): number {
  const { torso, shoulder } = BODY;
  // Below and above the torso, measure to its nearest end.
  const low = torso[0].y - HIP;
  const level = Math.min(torso[RIBS].y, Math.max(low, y));
  let i = 0;
  while (torso[i + 1].y < level) i++;
  const [below, above] = [torso[i], torso[i + 1]];
  const u = Math.max(0, (level - below.y) / (above.y - below.y));
  const taper = level < below.y ? Math.sqrt(1 - ((below.y - level) / (HIP * 1.6)) ** 2) : 1;
  const width = (below.width + (above.width - below.width) * u) * taper;
  const depth = (below.depth + (above.depth - below.depth) * u) * taper;
  const dz = z - shoulder.z - (below.back + (above.back - below.back) * u);
  const away = Math.hypot(x, dz);
  // The ellipse's radius in this direction.
  const edge = away > 1e-6 ? 1 / Math.hypot(x / away / width, dz / away / depth) : 0;
  const sideways = away - edge;
  const vertical = Math.abs(y - level);
  return vertical > 0 ? Math.hypot(Math.max(0, sideways), vertical) : sideways;
}

/** How a wrist bends, and how a forearm is rolled, in radians. */
export interface Joints {
  /** How far the elbow is bent from straight. */
  elbow: number;
  /** How far the forearm is rolled from having the thumb up: palm down is more, and palm up is less. */
  roll: number;
  /** How far the hand is bent towards its palm, and sideways towards the thumb. */
  flex: number;
  tilt: number;
}

/** Rolls are measured as far either way of this. */
export const PALM_UP = -60 * DEGREES;
const wrapped = (angle: number): number => angle - Math.round(angle / (2 * Math.PI)) * 2 * Math.PI;

/** Measures the joints of a right arm, from how its hand is turned: which way its palm faces and its fingers point. */
export function measureJoints({ shoulder, elbow, hinge }: Pick<ArmPose, 'shoulder' | 'elbow' | 'hinge'>, wrist: Vec3, palm: Vec3, fingers: Vec3): Joints {
  const upper = normalize(sub(elbow, shoulder));
  const fore = normalize(sub(wrist, elbow));
  const thumb = normalize(cross(fingers, palm));
  // The palm, as it would be if the wrist were straight.
  const level = swingBack(palm, fingers, fore);
  const inner = cross(fore, hinge);
  return {
    elbow: Math.acos(clamp(dot(upper, fore), -1, 1)),
    // With the thumb up the palm faces along the hinge, inwards. With the palm up it faces the way that the elbow bends.
    // No forearm gets near half a turn, but palms are asked to turn up too far more often than down, so that is measured further.
    roll: PALM_UP + wrapped(Math.atan2(-dot(level, inner), dot(level, hinge)) - PALM_UP),
    flex: Math.atan2(-dot(fore, palm), dot(fore, fingers)),
    tilt: Math.asin(clamp(-dot(fore, thumb), -1, 1)),
  };
}

/** Turns `v` by the shortest rotation that takes one direction to another. */
function swingBack(v: Vec3, from: Vec3, to: Vec3): Vec3 {
  const axis = cross(from, to);
  const sine = length(axis);
  return sine < 1e-6 ? v : rotate(v, scale(axis, 1 / sine), Math.atan2(sine, dot(from, to)));
}
