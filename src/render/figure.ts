import { CatmullRomCurve3, Group, LatheGeometry, Matrix4, Mesh, SphereGeometry, Vector2, Vector3, type Material } from 'three';
import { BODY, createHandPose, solveArm, type HandPose, type Pattern, type Side, type Vec3 } from '../core';

const { armRadius } = BODY;

/** Shared by every juggler. Limbs lie along y, and are moved between joints and stretched to fit. */
const HEAD = new SphereGeometry(0.098, 48, 32).scale(0.84, 1.13, 0.94);
const TORSO = torso();
const UPPER_ARM = limb(armRadius.shoulder, armRadius.elbow, BODY.upperArm);
/** Joins the arm to the torso, wherever the shoulder has rolled to. */
const COLLAR = limb(armRadius.shoulder, armRadius.shoulder, 0.09);
/** Where it starts from, inside the torso. */
const COLLAR_ROOT = { x: 0.115, y: BODY.shoulder.y - 0.005, z: BODY.shoulder.z };
const FOREARM = limb(armRadius.elbow, armRadius.wrist, BODY.forearm);
/** A cupped palm for balls, and a closed fist for things with a handle. */
const PALM = new SphereGeometry(1, 32, 24).scale(0.036, 0.018, 0.048);
const FIST = new SphereGeometry(1, 32, 24).scale(0.03, 0.031, 0.036);

const UP = new Vector3(0, 1, 0);

/** Distance from the middle of the hand back to the wrist, and from the prop to the middle of the hand. */
const PALM_FIT = { wrist: 0.036, gap: 0.05 };
const FIST_FIT = { wrist: 0.02, gap: 0 };

interface Arm {
  side: Side;
  collar: Mesh;
  upper: Mesh;
  fore: Mesh;
  hand: Mesh;
}

/** How far away jugglers come from, in metres. */
const STEP_BACK = 1.5;

/** A simple juggler: head, torso, and arms that reach for wherever the pattern puts the hands. */
export class Figure extends Group {
  /** Head and torso, without the arms. */
  readonly body = new Group();
  private readonly arms: Arm[];
  private readonly fit: typeof PALM_FIT;
  private readonly pose: HandPose = createHandPose();
  private readonly wrist = new Vector3();
  private readonly shoulder = new Vector3();
  private readonly root = new Vector3();
  private readonly elbow = new Vector3();
  private readonly basis = new Matrix4();
  private readonly right = new Vector3();
  private readonly back = new Vector3();

  constructor(private readonly pattern: Pattern, private readonly juggler: number, private readonly material: Material) {
    super();
    const frame = pattern.frames[juggler];
    const head = mesh(HEAD, material);
    head.position.set(0, 1.63, -0.012);
    this.body.add(mesh(TORSO, material), head);
    this.body.position.copy(frame.point({ x: 0, y: 0, z: BODY.shoulder.z }) as Vector3);
    this.body.rotation.y = (-frame.stance.facing * Math.PI) / 180;
    this.add(this.body);

    const cupped = pattern.props.some((p) => p.kind === 'ball');
    this.fit = cupped ? PALM_FIT : FIST_FIT;
    this.arms = (['left', 'right'] as const).map((side) => {
      const arm: Arm = {
        side,
        collar: mesh(COLLAR, material),
        upper: mesh(UPPER_ARM, material),
        fore: mesh(FOREARM, material),
        hand: mesh(cupped ? PALM : FIST, material),
      };
      this.add(arm.collar, arm.upper, arm.fore, arm.hand);
      return arm;
    });
  }

  update(time: number): void {
    const frame = this.pattern.frames[this.juggler];
    // Step back into the dark to leave, and out of it to join in.
    const presence = this.pattern.jugglerPresence(this.juggler, time);
    this.visible = presence > 0;
    if (!this.visible) return;
    if (this.material.transparent) this.material.opacity = presence;
    this.position.copy(frame.direction({ x: 0, y: 0, z: STEP_BACK * (1 - presence) ** 2 }) as Vector3);
    for (const arm of this.arms) {
      this.pattern.sampleHand(this.pose, this.juggler, arm.side, time);
      this.placeHand(arm.hand, this.pose);
      const side = arm.side === 'left' ? -1 : 1;
      const { shoulder, elbow } = solveArm(frame.local(this.wrist), side);
      this.root.copy(frame.point({ ...COLLAR_ROOT, x: COLLAR_ROOT.x * side }) as Vector3);
      this.shoulder.copy(frame.point(shoulder) as Vector3);
      this.elbow.copy(frame.point(elbow) as Vector3);
      span(arm.collar, this.root, this.shoulder, 0.09);
      span(arm.upper, this.shoulder, this.elbow, BODY.upperArm);
      span(arm.fore, this.elbow, this.wrist, BODY.forearm);
    }
  }

  private placeHand(hand: Mesh, { position, palm, fingers }: HandPose): void {
    const { basis, right, back, wrist, fit } = this;
    // Square the fingers up with the palm. The hand's long axis is z and its palm is +y.
    right.copy(fingers as Vector3).cross(palm as Vector3).normalize();
    back.copy(right).cross(palm as Vector3);
    basis.makeBasis(right, palm as Vector3, back);
    hand.quaternion.setFromRotationMatrix(basis);
    hand.position.copy(position as Vector3).addScaledVector(palm as Vector3, -fit.gap);
    wrist.copy(hand.position).addScaledVector(back, fit.wrist);
  }
}

function torso(): LatheGeometry {
  const outline = new CatmullRomCurve3(BODY.torso.map(({ y, width, depth }) => new Vector3(width, y, depth)))
    .getPoints(BODY.torso.length * 5)
    .map(({ x, y, z }) => ({ width: Math.max(0, x), y, depth: Math.max(0, z) }));
  // Turn the widths into a round shape, then flatten each height to its own depth.
  const geometry = new LatheGeometry(outline.map(({ y, width }) => new Vector2(width, y)), 64);
  const position = geometry.attributes.position;
  for (let i = 0; i < position.count; i++) {
    const { width, depth } = outline[i % outline.length];
    if (width > 0) position.setZ(i, (position.getZ(i) * depth) / width);
  }
  geometry.computeVertexNormals();
  return geometry;
}

/** A tapered limb with rounded ends, whose joints are `length` apart. */
function limb(from: number, to: number, length: number): LatheGeometry {
  const profile: Vector2[] = [];
  const steps = 10;
  for (let i = 0; i <= steps; i++) {
    const angle = (i / steps) * (Math.PI / 2);
    profile.push(new Vector2(from * Math.sin(angle), -length / 2 - from * Math.cos(angle)));
  }
  for (let i = 0; i <= steps; i++) {
    const angle = (i / steps) * (Math.PI / 2);
    profile.push(new Vector2(to * Math.cos(angle), length / 2 + to * Math.sin(angle)));
  }
  return new LatheGeometry(profile, 24);
}

function mesh(geometry: Mesh['geometry'], material: Material): Mesh {
  const result = new Mesh(geometry, material);
  result.castShadow = true;
  result.frustumCulled = false;
  return result;
}

const direction = new Vector3();

/** Lays a limb of the given natural length between two points. */
function span(object: Mesh, from: Vec3, to: Vec3, length: number): void {
  direction.copy(to as Vector3).sub(from as Vector3);
  const distance = direction.length();
  object.position.copy(from as Vector3).addScaledVector(direction, 0.5);
  object.quaternion.setFromUnitVectors(UP, direction.divideScalar(distance));
  object.scale.set(1, distance / length, 1);
}
