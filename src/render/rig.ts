import { Euler, Matrix4, Quaternion, Vector3, type Bone } from 'three';
import { BODY, measureJoints, PALM_UP, solveArm, UPRIGHT, type ArmPose, type Posture, type Vec3 } from '../core';
import { vec } from '../core/vec3';

/**
 * The bones that move the body's surface, and how they hang together. Everything is in the juggler's own frame.
 */

/** Along the spine, from the hips up. */
const TRUNK = ['pelvis', 'loin', 'chest', 'neck', 'head'] as const;
/**
 * In each arm. The two long parts twist along their length, which takes several bones: under the skin, the end of a
 * forearm by the elbow only hinges, while the other rolls right over with the hand. Muscles are bones that swell.
 */
export const FOREARM = ['below', 'near', 'middle', 'far', 'cuff'] as const;
const ARM = ['collar', 'upper', 'above', ...FOREARM, 'hand', 'biceps', 'triceps', 'flexors'] as const;
export type TrunkPart = (typeof TRUNK)[number];
export type ArmPart = (typeof ARM)[number];
export type Sign = 1 | -1;

const FINGER_BONES = 5 * 3;
const ARM_BONES = ARM.length + FINGER_BONES;
export const BONES = TRUNK.length + 2 * ARM_BONES;
const firstOf = (side: Sign): number => TRUNK.length + (side > 0 ? 0 : ARM_BONES);
export const trunkBone = (part: TrunkPart): number => TRUNK.indexOf(part);
export const armBone = (side: Sign, part: ArmPart): number => firstOf(side) + ARM.indexOf(part);
export const fingerBone = (side: Sign, digit: number, joint: number): number => firstOf(side) + ARM.length + digit * 3 + joint;

/** Where the neck grows from the ribcage, and the head from the neck. */
const NAPE = vec(0, 1.47, BODY.shoulder.z);
export const SKULL = vec(0, 1.55, BODY.shoulder.z - 0.014);

/** The arms are modelled waiting for a catch, palm up and fingers ahead, so that they are hardly ever bent far from it. */
export const REST_WRIST = vec(0.22, 1.0, 0.035);
export const REST_ARM: ArmPose = solveArm(REST_WRIST, 1);
const REST_JOINTS = measureJoints(REST_ARM, REST_WRIST, vec(0, 1, 0), vec(0, 0, -1));

const UP = new Vector3(0, 1, 0);
const euler = new Euler();
const matrix = new Matrix4();
const [axisX, axisY, axisZ] = [new Vector3(), new Vector3(), new Vector3()];
const [from, to] = [new Vector3(), new Vector3()];

/** Turns about x, then z, then y, like `withChest` and `withCollar`. */
const turned = (out: Quaternion, x: number, y: number, z: number): Quaternion => out.setFromEuler(euler.set(x, y, z, 'YZX'));

/** The way a bone is turned when its y goes from one joint to another, and its x is the hinge of the elbow. */
function along(out: Quaternion, start: Vec3, end: Vec3, hinge: Vec3): Quaternion {
  axisY.set(end.x - start.x, end.y - start.y, end.z - start.z).normalize();
  axisX.copy(hinge as Vector3).addScaledVector(axisY, -axisY.dot(hinge as Vector3)).normalize();
  axisZ.crossVectors(axisX, axisY);
  return out.setFromRotationMatrix(matrix.makeBasis(axisX, axisY, axisZ));
}

const wrap = (angle: number): number => angle - Math.round(angle / (2 * Math.PI)) * 2 * Math.PI;
/** How far something is turned about the y axis, apart from any swing to the side. */
const twistOf = ({ y, w }: Quaternion): number => wrap(2 * Math.atan2(y, w));

const REST_COLLAR_BACK = turned(new Quaternion(), 0, REST_ARM.forward, REST_ARM.up).invert();
const REST_UPPER = along(new Quaternion(), REST_ARM.shoulder, REST_ARM.elbow, REST_ARM.hinge);
const REST_FORE = along(new Quaternion(), REST_ARM.elbow, REST_WRIST, REST_ARM.hinge);

/** How much of the twist of the upper arm shows by the shoulder and by the elbow, and of the forearm's roll from the elbow to the wrist. */
const TWIST = { upper: 0.25, above: 0.9 };
const ROLL = [0.05, 0.27, 0.5, 0.73, 0.95];
/** How much thicker muscles get. */
const SWELL = { biceps: 0.2, triceps: 0.12, flexors: 0.1 };

const collar = new Quaternion();
const upper = new Quaternion();
const swung = new Quaternion();
const above = new Quaternion();
const fore = new Quaternion();
const part = new Quaternion();
const spin = new Quaternion();

/**
 * Places the bones of an arm, given how the right arm goes that it is, or that is its mirror image.
 * `hand` is how that one's hand is turned from the way it is modelled, and `grip` how tightly it is closed.
 */
export function poseArm(bones: Bone[], side: Sign, arm: ArmPose, posture: Posture, wrist: Vec3, hand: Quaternion, grip: number): void {
  const { stretch } = arm;
  const set = (name: ArmPart, at: Vec3, turn: Quaternion, length = 1, girth = 1) => {
    const bone = bones[armBone(side, name)];
    bone.position.set(at.x * side, at.y, at.z);
    // In a mirror, turns about y and z go the other way.
    bone.quaternion.set(turn.x, turn.y * side, turn.z * side, turn.w);
    bone.scale.set(girth, length, girth);
  };

  // The collarbone and the shoulder blade ride on the ribcage.
  turned(collar, posture.arch, posture.turn, posture.lean).multiply(turned(part, 0, arm.forward, arm.up));
  set('collar', arm.collar, collar);

  // The ball of the shoulder lets the upper arm swing any way, and twist. The twist shows more the nearer it is to the elbow.
  along(upper, arm.shoulder, arm.elbow, arm.hinge);
  swung.copy(collar).multiply(REST_COLLAR_BACK).multiply(REST_UPPER);
  spin.setFromUnitVectors(from.copy(UP).applyQuaternion(swung), to.copy(UP).applyQuaternion(upper));
  swung.premultiply(spin);
  const twist = twistOf(part.copy(swung).invert().multiply(upper));
  const twisted = (out: Quaternion, share: number) => out.copy(swung).multiply(spin.setFromAxisAngle(UP, twist * share));
  set('upper', arm.shoulder, twisted(part, TWIST.upper), stretch);
  set('above', arm.shoulder, twisted(above, TWIST.above), stretch);

  // An elbow is only a hinge. To turn the hand over, one bone of the forearm rolls round the other.
  along(fore, arm.elbow, wrist, arm.hinge);
  const over = twistOf(part.copy(fore).invert().multiply(hand).multiply(REST_FORE));
  // Palms go from up to down against the clock, seen from the elbow. The way round has to be the one that a real arm takes.
  const roll = REST_JOINTS.roll - PALM_UP - wrap(REST_JOINTS.roll - PALM_UP - over);
  const rolled = (share: number) => part.copy(fore).multiply(spin.setFromAxisAngle(UP, roll * share));
  FOREARM.forEach((name, i) => set(name, arm.elbow, rolled(ROLL[i]), stretch));
  // Muscles bunch up as they shorten: those in the forearm to close the hand, the biceps to bend the elbow, and the triceps to straighten it.
  set('flexors', arm.elbow, rolled(ROLL[1]), stretch, 1 + SWELL.flexors * Math.max(0, grip));
  set('hand', wrist, hand);
  const bent = to.angleTo(from.copy(UP).applyQuaternion(fore));
  const curl = Math.tanh((bent - REST_JOINTS.elbow) / 0.9);
  set('biceps', arm.shoulder, above, stretch, 1 + SWELL.biceps * curl);
  set('triceps', arm.shoulder, above, stretch, 1 - SWELL.triceps * curl);
}

/** Turns the trunk, sharing out along the spine what lies between the hips, the ribcage and the head. */
export function poseTrunk(bones: Bone[], posture: Posture, gaze: Quaternion): void {
  const [pelvis, loin, chest, neck, head] = TRUNK.map((name) => bones[trunkBone(name)]);
  const lumbar = BODY.lumbar as unknown as Vector3;
  for (const bone of [pelvis, loin, chest]) bone.position.copy(lumbar);
  turned(chest.quaternion, posture.arch, posture.turn, posture.lean);
  loin.quaternion.identity().slerp(chest.quaternion, 0.5);
  const carried = (out: Vector3, joint: Vec3, base: Vec3, by: Bone) =>
    out.subVectors(joint as Vector3, base as Vector3).applyQuaternion(by.quaternion).add(by.position);
  carried(neck.position, NAPE, BODY.lumbar, chest);
  // Eyes stay on what they watch, whichever way the ribcage goes.
  neck.quaternion.copy(chest.quaternion).slerp(gaze, 0.5);
  carried(head.position, SKULL, NAPE, neck);
  head.quaternion.copy(gaze);
}

/** Puts a body in the pose that it is modelled in. */
export function rest(bones: Bone[]): void {
  poseTrunk(bones, UPRIGHT, new Quaternion());
  for (const side of [1, -1] as const) poseArm(bones, side, REST_ARM, UPRIGHT, REST_WRIST, new Quaternion(), 0);
}
