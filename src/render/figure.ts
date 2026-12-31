import {
  Bone, Group, Matrix4, Quaternion, Skeleton, SkinnedMesh, Vector3, type Material,
} from 'three';
import { createHandPose, solveArm, type HandPose, type Pattern, type Side, type Vec3 } from '../core';
import { bend, hold } from './grip';
import { gazeInto } from './gaze';
import { boneOf, BONES, DIGITS, fingerBoneOf, HEAD, NECK, REST, WRIST_BACK } from './sculpt';
import { sculptureOf } from './sculptures';

const UP = new Vector3(0, 1, 0);
/** How far away jugglers come from, in metres. */
const STEP_BACK = 1.5;

/** How an arm is laid out when it is modelled, with each half pointing along y. */
interface RestPose {
  upper: Quaternion;
  fore: Quaternion;
  lengths: { upper: number; fore: number };
}

const rest = (side: 1 | -1): RestPose & { joints: Record<'shoulder' | 'elbow' | 'wrist', Vector3> } => {
  const flip = ({ x, y, z }: Vec3) => new Vector3(x * side, y, z);
  const joints = { shoulder: flip(REST.shoulder), elbow: flip(REST.elbow), wrist: flip(REST.wrist) };
  const upper = joints.elbow.clone().sub(joints.shoulder);
  const fore = joints.wrist.clone().sub(joints.elbow);
  return {
    joints,
    lengths: { upper: upper.length(), fore: fore.length() },
    upper: new Quaternion().setFromUnitVectors(UP, upper.normalize()),
    fore: new Quaternion().setFromUnitVectors(UP, fore.normalize()),
  };
};
const RESTS = { left: rest(-1), right: rest(1) };

const JOINTS = [0, 1, 2];

/** Where a finger bends, from the wrist. */
function jointOf(side: 1 | -1, digit: number, joint: number): Vector3 {
  const { x, y, z } = DIGITS[digit][joint][0];
  return new Vector3(x * side, y, z - WRIST_BACK);
}

/** For each bone, the way back from where it is modelled. */
const INVERSES = Array.from({ length: BONES }, () => new Matrix4());
INVERSES[HEAD].makeTranslation(-NECK.x, -NECK.y, -NECK.z);
for (const side of ['left', 'right'] as const) {
  const sign = side === 'left' ? -1 : 1;
  const { joints, upper, fore } = RESTS[side];
  const place = (part: 0 | 1 | 2 | 3, at: Vector3, turn: Quaternion) =>
    INVERSES[boneOf(sign, part)].compose(at, turn, new Vector3(1, 1, 1)).invert();
  place(0, joints.shoulder, upper);
  place(1, joints.elbow, fore);
  place(2, joints.elbow, fore);
  place(3, joints.wrist, new Quaternion());
  DIGITS.forEach((_, digit) => {
    for (const joint of JOINTS) {
      const { x, y, z } = jointOf(sign, digit, joint).add(joints.wrist);
      INVERSES[fingerBoneOf(sign, digit, joint)].makeTranslation(-x, -y, -z);
    }
  });
}

/** A simple juggler, all of a piece, whose arms reach for wherever the pattern puts the hands. */
export class Figure extends Group {
  private readonly body: SkinnedMesh;
  private readonly bones = Array.from({ length: BONES }, () => new Bone());
  private readonly fingers: Record<Side, Bone[][]> = { left: [], right: [] };
  private readonly pose: HandPose = createHandPose();
  private readonly facing = new Quaternion();
  private readonly wrist = new Vector3();
  private readonly shoulder = new Vector3();
  private readonly elbow = new Vector3();
  private readonly right: Vector3;
  private readonly way = new Vector3();
  private readonly from = new Vector3();
  private readonly turn = new Quaternion();
  private readonly hand = new Quaternion();
  private readonly gaze = new Quaternion();

  constructor(private readonly pattern: Pattern, private readonly juggler: number, private readonly material: Material) {
    super();
    const frame = pattern.frames[juggler];
    this.body = new SkinnedMesh(sculptureOf('whole'), material);
    this.body.bind(new Skeleton(this.bones, INVERSES), new Matrix4());
    this.body.frustumCulled = false;
    this.right = new Vector3().copy(frame.direction({ x: 1, y: 0, z: 0 }) as Vector3);
    this.facing.setFromAxisAngle(UP, (-frame.stance.facing * Math.PI) / 180);
    this.bones[0].position.copy(frame.point({ x: 0, y: 0, z: 0 }) as Vector3);
    this.bones[0].quaternion.copy(this.facing);
    this.bones[HEAD].position.copy(frame.point(NECK) as Vector3);
    // Fingers belong to the hand, and everything else is put in its place directly.
    for (const side of [1, -1] as const)
      DIGITS.forEach((_, digit) => {
        const joints = JOINTS.map((joint) => this.bones[fingerBoneOf(side, digit, joint)]);
        joints.forEach((bone, joint) => {
          bone.position.copy(jointOf(side, digit, joint));
          if (joint > 0) bone.position.sub(jointOf(side, digit, joint - 1));
          (joint > 0 ? joints[joint - 1] : this.bones[boneOf(side, 3)]).add(bone);
        });
        this.fingers[side > 0 ? 'right' : 'left'].push(joints);
      });
    this.add(this.body, ...this.bones.slice(0, 9), this.bones[HEAD]);
  }

  /** Whether there is only as much of them to be seen as they can see themselves. */
  set isViewer(isViewer: boolean) {
    this.body.geometry = sculptureOf(isViewer ? 'arms' : 'whole');
  }

  update(time: number): void {
    const frame = this.pattern.frames[this.juggler];
    // Step back into the dark to leave, and out of it to join in.
    const presence = this.pattern.jugglerPresence(this.juggler, time);
    this.visible = presence > 0;
    if (!this.visible) return;
    if (this.material.transparent) this.material.opacity = presence;
    this.position.copy(frame.direction({ x: 0, y: 0, z: STEP_BACK * (1 - presence) ** 2 }) as Vector3);
    gazeInto(this.gaze, this.pattern, this.juggler, time);
    this.bones[HEAD].quaternion.copy(this.facing).multiply(this.gaze);
    for (const side of ['left', 'right'] as const) {
      this.pattern.sampleHand(this.pose, this.juggler, side, time);
      this.placeArm(side);
    }
  }

  private placeArm(side: Side): void {
    const { bones, pose, right, wrist, shoulder, elbow, hand, turn, way, from } = this;
    const frame = this.pattern.frames[this.juggler];
    const sign = side === 'left' ? -1 : 1;
    const { upper, fore, lengths } = RESTS[side];
    const [upperBone, foreBone, twistBone, handBone] = ([0, 1, 2, 3] as const).map((part) => bones[boneOf(sign, part)]);

    // Where the forearm comes from depends on the hand, but hardly, so go by where the prop is.
    const reach = solveArm(frame.local(pose.position), sign);
    way.copy(pose.position as Vector3).sub(frame.point(reach.elbow) as Vector3);
    hold(pose, sign, way, right, hand, wrist);
    wrist.add(from.set(0, 0, WRIST_BACK).applyQuaternion(hand));
    const arm = solveArm(frame.local(wrist), sign);
    shoulder.copy(frame.point(arm.shoulder) as Vector3);
    elbow.copy(frame.point(arm.elbow) as Vector3);

    // Swing each half round from where it was modelled by the shortest way, which keeps it from twisting.
    turn.copy(this.facing);
    const swing = (bone: Bone, start: Vector3, end: Vector3, natural: Quaternion, length: number) => {
      way.copy(end).sub(start);
      bone.position.copy(start);
      bone.scale.y = way.length() / length;
      from.copy(UP).applyQuaternion(natural).applyQuaternion(turn);
      turn.premultiply(SWING.setFromUnitVectors(from, way.normalize()));
      bone.quaternion.copy(turn).multiply(natural);
    };
    swing(upperBone, shoulder, elbow, upper, lengths.upper);
    swing(foreBone, elbow, wrist, fore, lengths.fore);
    handBone.position.copy(wrist);
    handBone.quaternion.copy(hand);
    this.fingers[side].forEach((joints, digit) => bend(joints, digit, sign, pose));

    // The hand's turn about the forearm is spread along it, as in a real one.
    const { x, y, z, w } = turn.conjugate().premultiply(hand);
    let twist = 2 * Math.atan2(x * way.x + y * way.y + z * way.z, w);
    twist -= Math.round(twist / (2 * Math.PI)) * 2 * Math.PI;
    twistBone.position.copy(foreBone.position);
    twistBone.scale.copy(foreBone.scale);
    twistBone.quaternion.copy(foreBone.quaternion).premultiply(SWING.setFromAxisAngle(way, twist * 0.7));
    foreBone.quaternion.premultiply(SWING.setFromAxisAngle(way, twist * 0.2));
  }

  dispose(): void {
    this.body.skeleton.dispose();
  }
}

const SWING = new Quaternion();
