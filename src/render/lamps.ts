import { Color, Vector3, type Camera, type Material } from 'three';
import { createPropPose, type Pattern, type PropKind, type PropPose } from '../core';

/** How many props can light up what is around them. */
export const MAX_LAMPS = 16;

/** Which part of a prop carries the light: the middle of a ball, the end of a club, the top of a ring. */
export const LAMP_OF: Record<PropKind, (out: Vector3, pose: PropPose) => void> = {
  ball: (out, { position }) => void out.copy(position as Vector3),
  club: (out, { position, axis }) => void out.copy(position as Vector3).addScaledVector(axis as Vector3, 0.2),
  ring: (out, { position, axis }) => {
    const across = Math.hypot(axis.x, axis.z) || 1;
    out.set(-axis.x * axis.y, across * across, -axis.z * axis.y).normalize().multiplyScalar(0.145);
    out.add(position as Vector3);
  },
};

/**
 * The props as sources of light. Real point lights would mean compiling every shader again
 * whenever the number of props changed, so these are plain uniforms that shaders share.
 */
export class Lamps {
  readonly uniforms = {
    lampAt: { value: Array.from({ length: MAX_LAMPS }, () => new Vector3()) },
    lampColor: { value: Array.from({ length: MAX_LAMPS }, () => new Color()) },
    /** Where they are for the camera, which saves working it out for every pixel. */
    lampNear: { value: Array.from({ length: MAX_LAMPS }, () => new Vector3()) },
    lampCount: { value: 0 },
    /** The light that catches the edges of things. */
    rim: { value: new Color(0) },
  };
  private readonly colors: Color[] = [];
  private readonly pose = createPropPose();

  /** Lights them, or puts them all out if there are no colours. */
  setColors(colors: string[]): void {
    this.colors.splice(0, Infinity, ...colors.slice(0, MAX_LAMPS).map((c) => new Color(c)));
    this.uniforms.lampCount.value = this.colors.length;
  }

  update(pattern: Pattern, time: number, camera: Camera): void {
    const { lampAt, lampNear, lampColor } = this.uniforms;
    this.colors.forEach((color, prop) => {
      pattern.sampleProp(this.pose, prop, time);
      LAMP_OF[pattern.props[prop].kind](lampAt.value[prop], this.pose);
      lampNear.value[prop].copy(lampAt.value[prop]).applyMatrix4(camera.matrixWorldInverse);
      lampColor.value[prop].copy(color).multiplyScalar(this.pose.presence);
    });
  }

  /** Has a standard material lit by the lamps too. */
  light<T extends Material>(material: T): T {
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${LAMP_UNIFORMS}\n${EXPOSE}\nuniform vec3 lampNear[${MAX_LAMPS}];\nuniform vec3 rim;`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${LIT_BY_LAMPS}`)
        .replace('#include <opaque_fragment>', '#include <opaque_fragment>\nif (lampCount > 0) gl_FragColor.rgb = expose(gl_FragColor.rgb);');
    };
    material.customProgramCacheKey = () => 'lamps';
    return material;
  }
}

/** As on film, however bright a light is, its colour is never cut off. It burns towards white instead. */
export const EXPOSE = /* glsl */ `
  vec3 expose(vec3 color) { return 1.0 - exp(-1.6 * color); }`;

export const LAMP_UNIFORMS = /* glsl */ `
  uniform vec3 lampAt[${MAX_LAMPS}];
  uniform vec3 lampColor[${MAX_LAMPS}];
  uniform int lampCount;`;

/** Soft light that wraps round, with a satin shine, and a faint edge to pick things out from the dark. */
const LIT_BY_LAMPS = /* glsl */ `
  {
    vec3 eye = normalize(vViewPosition);
    vec3 lit = vec3(0.0);
    for (int i = 0; i < ${MAX_LAMPS}; i++) {
      if (i >= lampCount) break;
      vec3 way = lampNear[i] + vViewPosition;
      float apart = dot(way, way);
      way *= inversesqrt(apart);
      float facing = max(0.0, dot(normal, way) * 0.8 + 0.2);
      vec3 between = way + eye;
      float shine = max(0.0, dot(normal, between));
      shine *= shine / dot(between, between);
      shine *= shine;
      shine *= shine;
      shine *= shine;
      // Fingers closed around a light let some of it through.
      float through = max(0.0, 1.0 - 150.0 * apart);
      lit += lampColor[i] * (facing * (0.021 * facing + 0.026 * shine) / (apart + 0.022) + 0.45 * through * through * through);
    }
    float edge = 1.0 - max(0.0, dot(normal, eye));
    totalEmissiveRadiance += lit + rim * (edge * edge * edge);
  }`;
