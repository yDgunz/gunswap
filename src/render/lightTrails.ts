import {
  BufferAttribute, BufferGeometry, Color, CustomBlending, DoubleSide, DynamicDrawUsage, Group, MaxEquation, Mesh,
  OneFactor, Points, ShaderMaterial, Vector3,
} from 'three';
import { createPropPose, type Pattern } from '../core';
import { EXPOSE, LAMP_OF } from './lamps';

const SAMPLES = 36;
/** How long the light lingers, in seconds of juggling. */
const DURATION = 0.26;
/** Half the width of the ribbon, most of which is glow. */
const WIDTH = 0.06;
/** How wide the glow around a light is, in metres. */
const FLARE = 1;

const ribbonShader = {
  vertexShader: /* glsl */ `
    attribute vec3 tint;
    attribute vec2 place; // across the ribbon from -1 to 1, and age from 0 to 1
    attribute float presence; // and how long the light stayed in one place
    varying vec3 vTint;
    varying vec2 vPlace;
    varying float vPresence;
    void main() {
      vPresence = presence;
      vTint = tint;
      vPlace = place;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    varying vec3 vTint;
    varying vec2 vPlace;
    varying float vPresence;
    ${EXPOSE}
    void main() {
      float away = abs(vPlace.x);
      float fade = pow(1.0 - vPlace.y, 1.8) * vPresence;
      // Older light is thinner as well as fainter.
      float width = mix(0.07, 0.2, fade);
      float core = 1.0 - smoothstep(width * 0.35, width, away);
      float glow = pow(1.0 - away, 3.5) * 0.3;
      gl_FragColor = vec4(expose((vTint * glow + mix(vTint, vec3(1.0), 0.12 * fade) * core * 1.3) * fade), 1.0);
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
      gl_FragColor = vec4(expose(vTint * (0.75 * pow(left, 14.0) + 0.07 * left * left * left)), 1.0);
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
      points.forEach((point, i) => {
        pattern.sampleProp(pose, prop, time - (i * DURATION) / (SAMPLES - 1));
        LAMP_OF[kind](point, pose);
        const v = (prop * SAMPLES + i) * 2;
        this.presence.array[v] = this.presence.array[v + 1] = pose.presence;
      });
      points[0].toArray(this.heads.array, prop * 3);
      this.headPresence.array[prop] = this.presence.array[prop * SAMPLES * 2];
      // As in a real long exposure, the slower the light, the brighter its line.
      points.forEach((_, i) => {
        const newer = Math.max(0, i - 1);
        const older = Math.min(SAMPLES - 1, i + 1);
        const speed = (points[newer].distanceTo(points[older]) * (SAMPLES - 1)) / ((older - newer) * DURATION);
        const v = (prop * SAMPLES + i) * 2;
        this.presence.array[v] = this.presence.array[v + 1] *= Math.min(1.35, Math.sqrt(2.6 / (speed + 0.6)));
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
        side.multiplyScalar(WIDTH);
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
