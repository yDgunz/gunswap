import {
  BufferAttribute, BufferGeometry, Color, CustomBlending, DoubleSide, DynamicDrawUsage, Group, MaxEquation, Mesh,
  OneFactor, Points, ShaderMaterial, Vector3,
} from 'three';
import { createPropPose, type Pattern } from '../core';
import { EXPOSE, LAMP_OF } from './lamps';

const SAMPLES = 36;
/** How long the light lingers, in seconds of juggling. */
const DURATION = 0.26;
/** How long what is left of it takes to die away once a prop is in a hand. */
const DYING = 0.13;
/** Half the width of the ribbon, most of which is glow. */
const WIDTH = 0.06;
/** How wide the glow around a light is, in metres. */
const FLARE = 0.64;

const ribbonShader = {
  vertexShader: /* glsl */ `
    attribute vec3 tint;
    attribute vec2 place; // across the ribbon from -1 to 1, and age from 0 to 1
    attribute float presence; // and how long the light stayed in one place
    varying vec3 vTint;
    varying float vAcross;
    varying float vFade;
    void main() {
      vTint = tint;
      vAcross = place.x;
      vFade = pow(1.0 - place.y, 1.6) * presence;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    varying vec3 vTint;
    varying float vAcross;
    varying float vFade;
    ${EXPOSE}
    void main() {
      float away = abs(vAcross);
      float left = 1.0 - away;
      float core = 1.0 - smoothstep(0.09, 0.24, away);
      gl_FragColor = vec4(expose((vTint * (0.28 * left * left * left) + mix(vTint, vec3(1.0), 0.12 * vFade) * core * 1.3) * vFade), 1.0);
      #include <colorspace_fragment>
    }`,
};

const flareShader = {
  vertexShader: /* glsl */ `
    attribute vec3 tint;
    attribute float presence;
    uniform float pixels; // height of the canvas
    varying vec3 vTint;
    void main() {
      vTint = tint;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      gl_PointSize = presence * ${FLARE.toFixed(2)} * projectionMatrix[1][1] * pixels * 0.5 / gl_Position.w;
    }`,
  fragmentShader: /* glsl */ `
    varying vec3 vTint;
    ${EXPOSE}
    void main() {
      float away = min(1.0, length(gl_PointCoord - 0.5) * 2.0);
      float left = 1.0 - away;
      float cube = left * left * left;
      float tight = cube * left;
      gl_FragColor = vec4(expose(vTint * (0.7 * tight * tight + 0.07 * cube)), 1.0);
      #include <colorspace_fragment>
      // A little grain keeps such a faint gradient from showing steps.
      gl_FragColor.rgb += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
    }`,
};

/**
 * Where lights overlap, the brightest wins. Adding them up would turn crossings white, and
 * leave spikes where a ribbon overlaps itself on a tight turn.
 */
const light = {
  transparent: true,
  depthWrite: false,
  side: DoubleSide,
  blending: CustomBlending,
  blendEquation: MaxEquation,
  blendSrc: OneFactor,
  blendDst: OneFactor,
};

/** Shared for the life of the page, so that shaders are only compiled once. */
const RIBBON = new ShaderMaterial({ ...ribbonShader, ...light });
const FLARES = new ShaderMaterial({ ...flareShader, ...light, uniforms: { pixels: { value: 1 } } });

/**
 * Props as lights in a long exposure. Like `Trails`, this is sampled from the pattern's past,
 * so a paused or scrubbed scene has exactly the light it would have had.
 */
export class LightTrails extends Group {
  private readonly pose = createPropPose();
  private readonly points = Array.from({ length: SAMPLES }, () => new Vector3());
  private readonly side = new Vector3();
  private readonly before = new Vector3();
  private readonly toCamera = new Vector3();
  private readonly ribbon: BufferAttribute;
  private readonly heads: BufferAttribute;
  private readonly presence: BufferAttribute;
  private readonly headPresence: BufferAttribute;

  constructor(private readonly pattern: Pattern, colors: string[]) {
    super();
    const count = pattern.props.length;
    const vertices = count * SAMPLES * 2;
    const tint = new Float32Array(vertices * 3);
    const place = new Float32Array(vertices * 2);
    const headTint = new Float32Array(count * 3);
    const index: number[] = [];
    const color = new Color();
    pattern.props.forEach((_, prop) => {
      color.set(colors[prop]).toArray(headTint, prop * 3);
      for (let i = 0; i < SAMPLES; i++) {
        const v = (prop * SAMPLES + i) * 2;
        color.toArray(tint, v * 3);
        color.toArray(tint, v * 3 + 3);
        place.set([-1, i / (SAMPLES - 1), 1, i / (SAMPLES - 1)], v * 2);
        if (i > 0) index.push(v - 2, v - 1, v, v, v - 1, v + 1);
      }
    });
    this.ribbon = new BufferAttribute(new Float32Array(vertices * 3), 3).setUsage(DynamicDrawUsage);
    this.heads = new BufferAttribute(new Float32Array(count * 3), 3).setUsage(DynamicDrawUsage);
    this.presence = new BufferAttribute(new Float32Array(vertices), 1).setUsage(DynamicDrawUsage);
    this.headPresence = new BufferAttribute(new Float32Array(count), 1).setUsage(DynamicDrawUsage);
    const ribbons = new BufferGeometry()
      .setAttribute('position', this.ribbon)
      .setAttribute('presence', this.presence)
      .setAttribute('tint', new BufferAttribute(tint, 3))
      .setAttribute('place', new BufferAttribute(place, 2))
      .setIndex(index);
    const flares = new BufferGeometry()
      .setAttribute('position', this.heads)
      .setAttribute('presence', this.headPresence)
      .setAttribute('tint', new BufferAttribute(headTint, 3));
    this.add(new Mesh(ribbons, RIBBON), new Points(flares, FLARES));
    for (const part of this.children) part.frustumCulled = false;
  }

  /** Glows are sized for a picture this many pixels high. */
  setPixels(pixels: number): void {
    FLARES.uniforms.pixels.value = pixels;
  }

  update(time: number, camera: Vector3): void {
    const { points, side, before, toCamera, pattern, pose } = this;
    const out = this.ribbon.array;
    let o = 0;
    pattern.props.forEach(({ kind }, prop) => {
      // Going back in time: how long ago it was last in the air, and how much light is left from then on.
      let caught = Infinity;
      let left = 1;
      points.forEach((point, i) => {
        pattern.sampleProp(pose, prop, time - (i * DURATION) / (SAMPLES - 1));
        LAMP_OF[kind](point, pose);
        if (pose.loose === 1) caught = Math.min(caught, (i * DURATION) / (SAMPLES - 1));
        // The line starts where it was thrown.
        if (caught < Infinity) left = Math.min(left, pose.loose);
        const v = (prop * SAMPLES + i) * 2;
        this.presence.array[v] = this.presence.array[v + 1] = pose.presence * left;
        if (i === 0) this.headPresence.array[prop] = pose.presence;
      });
      points[0].toArray(this.heads.array, prop * 3);
      // As in a real long exposure, the slower the light, the brighter its line.
      const alive = Math.max(0, 1 - caught / DYING);
      points.forEach((_, i) => {
        const newer = Math.max(0, i - 1);
        const older = Math.min(SAMPLES - 1, i + 1);
        const speed = (points[newer].distanceTo(points[older]) * (SAMPLES - 1)) / ((older - newer) * DURATION);
        const v = (prop * SAMPLES + i) * 2;
        this.presence.array[v] = this.presence.array[v + 1] *= alive * Math.min(1.35, Math.sqrt(2.6 / (speed + 0.6)));
      });
      points.forEach((here, i) => {
        const newer = points[Math.max(0, i - 2)];
        const older = points[Math.min(SAMPLES - 1, i + 2)];
        // Face the camera, square to the direction of travel.
        toCamera.subVectors(camera, here);
        side.subVectors(newer, older).cross(toCamera);
        side.normalize();
        // Where the path doubles back, turn the ribbon gradually instead of twisting it over.
        if (i > 0) {
          if (side.dot(before) < 0) side.negate();
          side.lerp(before, 0.5).normalize();
        }
        before.copy(side);
        // Older light is thinner as well as fainter.
        side.multiplyScalar(WIDTH * (1 - (0.7 * i) / (SAMPLES - 1)));
        out[o++] = here.x + side.x;
        out[o++] = here.y + side.y;
        out[o++] = here.z + side.z;
        out[o++] = here.x - side.x;
        out[o++] = here.y - side.y;
        out[o++] = here.z - side.z;
      });
    });
    for (const attribute of [this.ribbon, this.heads, this.presence, this.headPresence]) attribute.needsUpdate = true;
  }

  dispose(): void {
    for (const part of this.children as Mesh[]) part.geometry.dispose();
  }
}
