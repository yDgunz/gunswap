import {
  DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Matrix4, PlaneGeometry, Quaternion, ShaderMaterial, Vector3,
} from 'three';
import { PROP_SHAPES, type Pattern, type PropPose, type Surface } from '../core';

/** How much wider a shadow gets with each metre that a prop is above it, and half the size of what casts it, for each kind. */
const SPREAD = 0.16;
const SIZE = { ball: PROP_SHAPES.ball.radius * 1.5, club: 0.05, ring: 0.05 };
/** Half the width and half the depth of a juggler's, which is soft enough to go with any pose. */
const BODY_SIZE = [0.36, 0.25];
/** Just far enough above the ground to be seen. */
const LIFT = 0.003;

const MATERIAL = new ShaderMaterial({
  transparent: true,
  depthWrite: false,
  uniforms: { strength: { value: 0 } },
  vertexShader: /* glsl */ `
    attribute float shade;
    varying vec2 vPlace;
    varying float vShade;
    void main() {
      vPlace = position.xy;
      vShade = shade;
      gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform float strength;
    varying vec2 vPlace;
    varying float vShade;
    void main() {
      float left = max(0.0, 1.0 - dot(vPlace, vPlace));
      gl_FragColor = vec4(0.0, 0.0, 0.0, strength * vShade * left * left);
    }`,
});

const FLAT = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2);
const UP = new Vector3(0, 1, 0);

/** Soft shadows on the ground, straight below things. They tighten and darken as a prop comes down to meet its own. */
export class Shadows extends InstancedMesh<PlaneGeometry, ShaderMaterial> {
  private readonly shade: InstancedBufferAttribute;
  /** What is level enough for a shadow to lie on, and whether it is there now. */
  private readonly grounds: Surface[];
  private grounded = false;
  private floor = 0;
  private readonly at = new Vector3();
  private readonly size = new Vector3();
  private readonly placement = new Matrix4();
  private readonly turn = new Quaternion();

  constructor(private readonly pattern: Pattern, private readonly hasBodies: boolean, strength: number) {
    super(new PlaneGeometry(2, 2), MATERIAL, pattern.props.length + pattern.jugglerCount);
    MATERIAL.uniforms.strength.value = strength;
    this.shade = new InstancedBufferAttribute(new Float32Array(this.count), 1).setUsage(DynamicDrawUsage);
    this.geometry.setAttribute('shade', this.shade);
    this.instanceMatrix.setUsage(DynamicDrawUsage);
    this.grounds = pattern.surfaces.filter((s) => s.normal.y > 0.8);
    this.frustumCulled = false;
    // On top of anything that props bounce on, and under everything else.
    this.renderOrder = 1;
  }

  /** Begins a frame, with the floor at some height, and the jugglers' own shadows. */
  start(time: number, floor: number): void {
    const { pattern, at, size, turn } = this;
    this.floor = floor;
    const n = pattern.props.length;
    pattern.frames.forEach((frame, j) => {
      at.copy(frame.point({ x: 0, y: 0, z: 0.16 }) as Vector3).setY(floor + LIFT);
      turn.setFromAxisAngle(UP, (-frame.stance.facing * Math.PI) / 180).multiply(FLAT);
      this.setMatrixAt(n + j, this.placement.compose(at, turn, size.set(BODY_SIZE[0], BODY_SIZE[1], 1)));
      this.shade.array[n + j] = this.hasBodies ? pattern.jugglerPresence(j, time) : 0;
    });
    this.grounded = pattern.bouncing(time) > 0.5;
    this.instanceMatrix.needsUpdate = this.shade.needsUpdate = true;
  }

  setPose(prop: number, { position, axis, presence }: PropPose): void {
    let ground = this.floor;
    if (this.grounded)
      for (const { center, size, normal } of this.grounds) {
        const [dx, dz] = [position.x - center.x, position.z - center.z];
        if (Math.max(Math.abs(dx), Math.abs(dz)) > size) continue;
        const height = center.y - (dx * normal.x + dz * normal.z) / normal.y;
        if (height < position.y) ground = Math.max(ground, height);
      }
    const { kind } = this.pattern.props[prop];
    const above = Math.max(0, position.y - ground);
    const radius = SIZE[kind] + SPREAD * above;
    // Long things cast long shadows, when they lie down.
    const lying = Math.hypot(axis.x, axis.z);
    const long = kind === 'club' ? 0.2 * lying : kind === 'ring' ? 0.12 : 0;
    const angle = kind === 'ring' ? Math.atan2(axis.x, axis.z) : Math.atan2(-axis.z, axis.x);
    this.turn.setFromAxisAngle(UP, lying > 0.01 ? angle : 0).multiply(FLAT);
    this.at.set(position.x, ground + LIFT, position.z);
    this.setMatrixAt(prop, this.placement.compose(this.at, this.turn, this.size.set(radius + long, radius, 1)));
    this.shade.array[prop] = (presence * SIZE[kind]) / radius;
  }

  override dispose(): this {
    this.geometry.dispose();
    super.dispose();
    return this;
  }
}
