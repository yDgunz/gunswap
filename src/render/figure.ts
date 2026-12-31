import { Bone, Group, Matrix4, Quaternion, Skeleton, SkinnedMesh, Vector3, type Material } from 'three';
import {
  createHandPose, measureJoints, postureInto, softly, solveArm, UPRIGHT, type HandPose, type Pattern, type Posture, type Side, type Vec3,
} from '../core';
import { gazeInto } from './gaze';
import { bend, easeRoll, hold } from './grip';
import { armBone, BONES, fingerBone, poseArm, poseTrunk, rest, type Sign } from './rig';
import { DIGITS, WRIST_BACK } from './sculpt';
import { sculptureOf } from './sculptures';

const UP = new Vector3(0, 1, 0);
const PALM = new Vector3();
/** How far away jugglers come from, in metres. */
const STEP_BACK = 1.5;
const JOINTS = [0, 1, 2];

/** Where a finger bends, from the wrist. */
function jointOf(side: Sign, digit: number, joint: number): Vector3 {
  const { x, y, z } = DIGITS[digit][joint][0];
  return new Vector3(x * side, y, z - WRIST_BACK);
}

const digitsOf = (bones: Bone[], side: Sign): Bone[][] =>
  DIGITS.map((_, digit) => JOINTS.map((joint) => bones[fingerBone(side, digit, joint)]));

/** Makes a skeleton in the pose that the body is modelled in. */
function createBones(): Bone[] {
  const bones = Array.from({ length: BONES }, () => new Bone());
  // Fingers belong to the hand, and everything else is put in its place directly.
  for (const side of [1, -1] as const)
    digitsOf(bones, side).forEach((joints, digit) => {
      joints.forEach((bone, joint) => {
        bone.position.copy(jointOf(side, digit, joint));
        if (joint > 0) bone.position.sub(jointOf(side, digit, joint - 1));
        (joint > 0 ? joints[joint - 1] : bones[armBone(side, 'hand')]).add(bone);
      });
    });
  rest(bones);
  return bones;
}

/** For each bone, the way back from where it is modelled. */
const INVERSES = (() => {
  const bones = createBones();
  new Group().add(...bones.filter((bone) => !bone.parent)).updateMatrixWorld();
  return bones.map((bone) => bone.matrixWorld.clone().invert());
})();

/** Forearms roll this far from thumb up with ease, in radians. Past that, elbows lift to help palms down, or tuck in to help them up. */
const EASY_ROLL = 1.25;
const MOST_LIFT = 1.1;
const MOST_TUCK = 0.25;
const helping = (excess: number, most: number) => most * Math.tanh(softly(excess, 0.15) / most);

const copy = (out: Vec3, { x, y, z }: Vec3, side: Sign) => {
  out.x = x * side;
  out.y = y;
  out.z = z;
};

/** A simple juggler, all of a piece, whose arms reach for wherever the pattern puts the hands. */
export class Figure extends Group {
  private readonly body: SkinnedMesh;
  private readonly bones = createBones();
  private readonly digits = { left: digitsOf(this.bones, -1), right: digitsOf(this.bones, 1) };
  private readonly pose: HandPose = createHandPose();
  private readonly posture: Posture = { ...UPRIGHT };
  private readonly gaze = new Quaternion();
  private readonly wrist = new Vector3();
  private readonly hand = new Quaternion();
  private readonly way = new Vector3();

  constructor(private readonly pattern: Pattern, private readonly juggler: number, private readonly material: Material) {
    super();
    this.body = new SkinnedMesh(sculptureOf('whole'), material);
    this.body.bind(new Skeleton(this.bones, INVERSES), new Matrix4());
    this.body.frustumCulled = false;
    this.quaternion.setFromAxisAngle(UP, (-pattern.frames[juggler].stance.facing * Math.PI) / 180);
    this.add(this.body, ...this.bones.filter((bone) => !bone.parent));
  }

  /** Whether there is only as much of them to be seen as they can see themselves. */
  set isViewer(isViewer: boolean) {
    this.body.geometry = sculptureOf(isViewer ? 'arms' : 'whole');
  }

  update(time: number): void {
    const { pattern, juggler, posture, gaze, bones } = this;
    // Step back into the dark to leave, and out of it to join in.
    const presence = pattern.jugglerPresence(juggler, time);
    this.visible = presence > 0;
    if (!this.visible) return;
    if (this.material.transparent) this.material.opacity = presence;
    this.position.copy(pattern.frames[juggler].point({ x: 0, y: 0, z: STEP_BACK * (1 - presence) ** 2 }) as Vector3);
    postureInto(posture, pattern, juggler, time);
    gazeInto(gaze, pattern, juggler, time);
    poseTrunk(bones, posture, gaze);
    this.placeArm('left', time);
    this.placeArm('right', time);
  }

  /** Finds how the arm goes as if it were the right one, and then puts it on whichever side it is. */
  private placeArm(name: Side, time: number): void {
    const { pattern, juggler, posture, pose, wrist, hand, way, bones } = this;
    const side = name === 'left' ? -1 : 1;
    pattern.sampleHand(pose, juggler, name, time);
    const frame = pattern.frames[juggler];
    copy(pose.position, frame.local(pose.position), side);
    for (const direction of [pose.palm, pose.fingers, pose.lean]) copy(direction, frame.localDirection(direction), side);
    const leaning = { turn: posture.turn * side, lean: posture.lean * side, arch: posture.arch };

    // Where the forearm comes from depends on the hand, but hardly, so go by where the prop is.
    way.copy(pose.position as Vector3).sub(solveArm(pose.position, 1, leaning).elbow as Vector3);
    hold(pose, way, hand, wrist);
    wrist.add(way.set(0, 0, WRIST_BACK).applyQuaternion(hand));
    const relaxed = solveArm(wrist, 1, leaning);
    const { roll } = measureJoints(relaxed, wrist, PALM.set(0, 1, 0).applyQuaternion(hand), way.set(0, 0, -1).applyQuaternion(hand));
    easeRoll(pose, roll, way.copy(wrist).sub(relaxed.elbow as Vector3), hand, wrist);
    const arm = solveArm(wrist, 1, leaning, helping(roll - EASY_ROLL, MOST_LIFT) - helping(-roll - EASY_ROLL, MOST_TUCK));
    poseArm(bones, side, arm, leaning, wrist, hand, pose.grip);
    this.digits[name].forEach((joints, digit) => bend(joints, digit, side, pose));
  }

  dispose(): void {
    this.body.skeleton.dispose();
  }
}
