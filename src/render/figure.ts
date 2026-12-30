import {
  Bone, Group, Matrix4, Mesh, Quaternion, Skeleton, SkinnedMesh, SphereGeometry, Vector3, type Material,
} from 'three';
import { createHandPose, solveArm, type HandPose, type Pattern, type Side, type Vec3 } from '../core';
import { boneOf, BONES, REST, sculptureOf, WRIST_BACK, type HandShape } from './sculpt';

const UP = new Vector3(0, 1, 0);
/** From a prop to the middle of the hand that holds it. */
const GAP: Record<HandShape, number> = { palm: 0.048, fist: 0 };
/** How far away jugglers come from, in metres. */
const STEP_BACK = 1.5;
/** Closes off the arms when there is no body for them to belong to. */
const STUMP = new SphereGeometry(0.046, 24, 16);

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

/** For each bone, the way back from where it is modelled. */
const INVERSES = Array.from({ length: BONES }, () => new Matrix4());
for (const side of ['left', 'right'] as const) {
  const sign = side === 'left' ? -1 : 1;
  const { joints, upper, fore } = RESTS[side];
  const place = (part: 0 | 1 | 2 | 3, at: Vector3, turn: Quaternion) =>
    INVERSES[boneOf(sign, part)].compose(at, turn, new Vector3(1, 1, 1)).invert();
  place(0, joints.shoulder, upper);
  place(1, joints.elbow, fore);
  place(2, joints.elbow, fore);
  place(3, joints.wrist, new Quaternion());
}

/** A simple juggler, all of a piece, whose arms reach for wherever the pattern puts the hands. */
export class Figure extends Group {
  /** Head and torso, without the arms. */
  readonly body: SkinnedMesh;
  private readonly bones = Array.from({ length: BONES }, () => new Bone());
  private readonly stumps: Mesh[];
  private readonly shape: HandShape;
  private readonly pose: HandPose = createHandPose();
  private readonly facing = new Quaternion();
  private readonly wrist = new Vector3();
  private readonly shoulder = new Vector3();
  private readonly elbow = new Vector3();
  private readonly basis = new Matrix4();
  private readonly right = new Vector3();
  private readonly back = new Vector3();
  private readonly way = new Vector3();
  private readonly from = new Vector3();
  private readonly turn = new Quaternion();
  private readonly hand = new Quaternion();

  constructor(private readonly pattern: Pattern, private readonly juggler: number, private readonly material: Material) {
    super();
    const frame = pattern.frames[juggler];
    this.shape = pattern.props.some((p) => p.kind === 'ball') ? 'palm' : 'fist';
    const { trunk, arms } = sculptureOf(this.shape);
    const skeleton = new Skeleton(this.bones, INVERSES);
    const part = (geometry: typeof trunk) => {
      const mesh = new SkinnedMesh(geometry, material);
      mesh.bind(skeleton, new Matrix4());
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      return mesh;
    };
    this.body = part(trunk);
    this.stumps = [new Mesh(STUMP, material), new Mesh(STUMP, material)];
    this.facing.setFromAxisAngle(UP, (-frame.stance.facing * Math.PI) / 180);
    this.bones[0].position.copy(frame.point({ x: 0, y: 0, z: 0 }) as Vector3);
    this.bones[0].quaternion.copy(this.facing);
    this.add(this.body, part(arms), ...this.stumps, ...this.bones);
  }

  update(time: number): void {
    const frame = this.pattern.frames[this.juggler];
    // Step back into the dark to leave, and out of it to join in.
    const presence = this.pattern.jugglerPresence(this.juggler, time);
    this.visible = presence > 0;
    if (!this.visible) return;
    if (this.material.transparent) this.material.opacity = presence;
    this.position.copy(frame.direction({ x: 0, y: 0, z: STEP_BACK * (1 - presence) ** 2 }) as Vector3);
    (['left', 'right'] as const).forEach((side, i) => {
      this.pattern.sampleHand(this.pose, this.juggler, side, time);
      this.placeArm(side);
      this.stumps[i].visible = !this.body.visible;
      this.stumps[i].position.copy(this.shoulder);
    });
  }

  private placeArm(side: Side): void {
    const { bones, pose, basis, right, back, wrist, shoulder, elbow, hand, turn, way, from } = this;
    const frame = this.pattern.frames[this.juggler];
    const sign = side === 'left' ? -1 : 1;
    const { upper, fore, lengths } = RESTS[side];
    const [upperBone, foreBone, twistBone, handBone] = ([0, 1, 2, 3] as const).map((part) => bones[boneOf(sign, part)]);

    // Square the fingers up with the palm. The hand's long axis is z and its palm is +y.
    right.copy(pose.fingers as Vector3).cross(pose.palm as Vector3).normalize();
    back.copy(right).cross(pose.palm as Vector3);
    hand.setFromRotationMatrix(basis.makeBasis(right, pose.palm as Vector3, back));
    wrist.copy(pose.position as Vector3)
      .addScaledVector(pose.palm as Vector3, -GAP[this.shape])
      .addScaledVector(back, WRIST_BACK[this.shape]);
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
