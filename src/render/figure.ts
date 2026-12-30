import {
  CapsuleGeometry, Group, LatheGeometry, Matrix4, Mesh, MeshStandardMaterial, Object3D, SphereGeometry, Vector2, Vector3,
} from 'three';
import { BODY, createHandPose, type Frame, type HandPose, type Pattern, type Side } from '../core';

/** Shared by every juggler. Limbs lie along y, and are moved between joints and stretched to fit. */
const HEAD = new SphereGeometry(0.1, 32, 24).scale(0.84, 1.12, 0.94);
const TORSO = new LatheGeometry(
  [
    [0, 0.9], [0.04, 0.903], [0.075, 0.915], [0.1, 0.94], [0.112, 0.98], [0.115, 1.03], [0.12, 1.1], [0.135, 1.19],
    [0.152, 1.28], [0.162, 1.35], [0.163, 1.395], [0.15, 1.43], [0.115, 1.455], [0.07, 1.472], [0.043, 1.492],
    [0.036, 1.53], [0, 1.56],
  ].map(([x, y]) => new Vector2(x, y)),
  48,
).scale(1.3, 1, 0.64);
const HAND = new SphereGeometry(1, 24, 16).scale(0.042, 0.013, 0.062);
const JOINT = new SphereGeometry(1, 20, 14);
const UPPER_ARM_RADIUS = 0.031;
const UPPER_ARM = new CapsuleGeometry(UPPER_ARM_RADIUS, BODY.upperArm, 6, 16);
const FOREARM = new CapsuleGeometry(0.024, BODY.forearm, 6, 16);

const UP = new Vector3(0, 1, 0);

/** Distance from the hand's middle back to the wrist, and from the palm out to the prop's centre. */
const WRIST = 0.055;
const PALM_GAP = { ball: 0.05, ring: 0.02, club: 0.022 };

interface Arm {
  side: Side;
  shoulder: Vector3;
  /** Which way the elbow points. */
  pole: Vector3;
  /** Away from the body on this arm's side, and straight ahead. */
  outwards: Vector3;
  ahead: Vector3;
  upper: Mesh;
  fore: Mesh;
  elbow: Mesh;
  hand: Mesh;
}

/** A simple juggler: head, torso, and arms that reach for wherever the pattern puts the hands. */
export class Figure extends Group {
  /** Head and torso, without the arms. */
  readonly body = new Group();
  private readonly arms: Arm[];
  private readonly pose: HandPose = createHandPose();
  private readonly wrist = new Vector3();
  private readonly reach = new Vector3();
  private readonly bend = new Vector3();
  private readonly elbowAt = new Vector3();
  private readonly basis = new Matrix4();
  private readonly right = new Vector3();
  private readonly back = new Vector3();
  private readonly palmGap: number;

  constructor(private readonly pattern: Pattern, private readonly juggler: number, material: MeshStandardMaterial) {
    super();
    const frame = pattern.frames[juggler];
    const { shoulder } = BODY;
    const { body } = this;
    const torso = mesh(TORSO, material);
    const head = mesh(HEAD, material);
    head.position.set(0, 1.645, -0.012);
    body.add(torso, head);
    const at = frame.point({ x: 0, y: 0, z: shoulder.z });
    body.position.set(at.x, at.y, at.z);
    body.rotation.y = (-frame.stance.facing * Math.PI) / 180;
    this.add(body);

    this.palmGap = Math.max(...pattern.props.map((p) => PALM_GAP[p.kind]));
    this.arms = (['left', 'right'] as const).map((side) => this.arm(side, frame, material));
  }

  private arm(side: Side, frame: Frame, material: MeshStandardMaterial): Arm {
    const sign = side === 'left' ? -1 : 1;
    const { shoulder } = BODY;
    const s = frame.point({ x: shoulder.x * sign, y: shoulder.y, z: shoulder.z });
    const p = frame.direction({ x: 0.45 * sign, y: -1, z: 0.35 });
    const o = frame.direction({ x: sign, y: 0, z: 0 });
    const f = frame.direction({ x: 0, y: 0, z: -1 });
    const arm: Arm = {
      side,
      shoulder: new Vector3(s.x, s.y, s.z),
      pole: new Vector3(p.x, p.y, p.z).normalize(),
      outwards: new Vector3(o.x, o.y, o.z),
      ahead: new Vector3(f.x, f.y, f.z),
      upper: mesh(UPPER_ARM, material),
      fore: mesh(FOREARM, material),
      elbow: mesh(JOINT, material),
      hand: mesh(HAND, material),
    };
    const ball = mesh(JOINT, material);
    ball.position.copy(arm.shoulder);
    ball.scale.setScalar(0.039);
    arm.elbow.scale.setScalar(UPPER_ARM_RADIUS);
    this.add(ball, arm.upper, arm.fore, arm.elbow, arm.hand);
    return arm;
  }

  update(time: number): void {
    for (const arm of this.arms) {
      const { pose } = this;
      this.pattern.sampleHand(pose, this.juggler, arm.side, time);
      this.placeHand(arm, pose);
      this.placeArm(arm);
    }
  }

  private placeHand({ hand }: Arm, { position, palm, fingers }: HandPose): void {
    const { basis, right, back, wrist } = this;
    // Square the fingers up with the palm. The hand's long axis is z and its palm is +y.
    right.set(fingers.x, fingers.y, fingers.z).cross(palm as Vector3).normalize();
    back.copy(right).cross(palm as Vector3);
    basis.makeBasis(right, palm as Vector3, back);
    hand.quaternion.setFromRotationMatrix(basis);
    hand.position.copy(position as Vector3).addScaledVector(palm as Vector3, -this.palmGap);
    wrist.copy(hand.position).addScaledVector(back, WRIST);
  }

  /** Two-bone inverse kinematics. Arms stretch a little rather than let go of a wide pattern. */
  private placeArm({ shoulder, pole, outwards, ahead, upper, fore, elbow }: Arm): void {
    const { wrist, reach, bend, elbowAt } = this;
    const a = BODY.upperArm;
    const b = BODY.forearm;
    reach.copy(wrist).sub(shoulder);
    const distance = reach.length();
    const stretch = Math.max(1, distance / ((a + b) * 0.995));
    reach.divideScalar(distance);
    const along = (distance * distance + (a * a - b * b) * stretch * stretch) / (2 * distance);
    const out = Math.sqrt(Math.max(0, a * a * stretch * stretch - along * along));
    // An arm reaching across the body carries its elbow out in front of the chest.
    const across = Math.min(1, Math.max(0, -reach.dot(outwards) * 2));
    bend.copy(pole).addScaledVector(ahead, across * 1.6).addScaledVector(outwards, across * 0.5);
    bend.addScaledVector(reach, -bend.dot(reach)).normalize();
    elbowAt.copy(shoulder).addScaledVector(reach, along).addScaledVector(bend, out);
    elbow.position.copy(elbowAt);
    span(upper, shoulder, elbowAt, a);
    span(fore, elbowAt, wrist, b);
  }

}

function mesh(geometry: Mesh['geometry'], material: MeshStandardMaterial): Mesh {
  const result = new Mesh(geometry, material);
  result.castShadow = true;
  result.frustumCulled = false;
  return result;
}

const direction = new Vector3();

/** Lays a limb of the given natural length between two points. */
function span(object: Object3D, from: Vector3, to: Vector3, length: number): void {
  direction.copy(to).sub(from);
  const distance = direction.length();
  object.position.copy(from).addScaledVector(direction, 0.5);
  object.quaternion.setFromUnitVectors(UP, direction.divideScalar(distance));
  object.scale.set(1, distance / length, 1);
}
