import {
  DoubleSide, LineBasicMaterial, MeshBasicMaterial, MeshLambertMaterial, ShaderMaterial,
} from 'three';
import { EXPOSE, Lamps } from './lamps';
import type { SceneTheme } from './theme';

const EDGE_OPACITY = 0.5;

const prop = /* glsl */ `
    varying vec3 vTint;
    varying vec3 vNormal;
    varying vec3 vEye;
    void main() {
      vTint = instanceColor;
      vec4 at = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      vNormal = normalMatrix * mat3(instanceMatrix) * normal;
      vEye = -at.xyz;
      gl_Position = projectionMatrix * at;
    }`;

/** Props that are lights: white-hot in the middle, and their own colour towards the edge. */
const LAMP = {
  vertexShader: prop,
  fragmentShader: /* glsl */ `
    varying vec3 vTint;
    varying vec3 vNormal;
    varying vec3 vEye;
    ${EXPOSE}
    void main() {
      float facing = abs(dot(normalize(vNormal), normalize(vEye)));
      gl_FragColor = vec4(expose(vTint * (1.0 + 1.3 * facing) + vec3(0.5) * facing * facing * facing * facing), 1.0);
      #include <colorspace_fragment>
    }`,
};

/** Props by day: satin, and lit softly from above. */
const SATIN = {
  vertexShader: prop,
  fragmentShader: /* glsl */ `
    varying vec3 vTint;
    varying vec3 vNormal;
    varying vec3 vEye;
    void main() {
      vec3 normal = normalize(vNormal);
      vec3 eye = normalize(vEye);
      vec3 up = normalize((viewMatrix * vec4(-0.16, 1.0, -0.24, 0.0)).xyz);
      float facing = max(0.0, dot(normal, eye));
      float above = dot(normal, up) * 0.5 + 0.5;
      float shine = max(0.0, dot(normal, normalize(up + eye)));
      shine *= shine * shine;
      shine *= shine * shine;
      float edge = 1.0 - facing;
      vec3 color = vTint * (0.32 + 0.62 * above + 0.12 * facing) + 0.16 * shine * shine + 0.1 * edge * edge * edge * above;
      gl_FragColor = vec4(color, 1.0);
      #include <colorspace_fragment>
    }`,
};

/**
 * One set of materials for the life of the stage. Patterns are rebuilt many times a
 * second while a slider moves, and new materials would mean compiling shaders each time.
 */
export class Materials {
  /** The light that props give off, which falls on jugglers and handles. */
  readonly lamps = new Lamps();
  readonly prop = new ShaderMaterial(SATIN);
  /** For props that are lights themselves. */
  readonly lamp = new ShaderMaterial(LAMP);
  readonly handle = this.lamps.light(new MeshLambertMaterial());
  readonly figure = this.lamps.light(new MeshLambertMaterial());
  /** For jugglers who come and go. */
  readonly visitor = this.lamps.light(new MeshLambertMaterial({ transparent: true }));
  readonly trail = new MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, side: DoubleSide,
  });
  readonly path = new LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.55 });
  readonly surface = new MeshLambertMaterial({ transparent: true, side: DoubleSide, depthWrite: false });
  readonly edge = new LineBasicMaterial({ transparent: true, opacity: EDGE_OPACITY });

  /** One for each surface with a note, since they light up separately. Kept for the next pattern. */
  private readonly panels: MeshLambertMaterial[] = [];

  panel(index: number, color: string): MeshLambertMaterial {
    const panel = (this.panels[index] ??= new MeshLambertMaterial({
      transparent: true, side: DoubleSide, depthWrite: false,
    }));
    panel.color.set(color);
    panel.emissive.set(color);
    return panel;
  }

  private surfaceOpacity = 1;

  setTheme(theme: SceneTheme): void {
    this.surfaceOpacity = theme.surfaceOpacity;
    this.lamps.uniforms.rim.value.set(theme.rim);
    this.handle.color.set(theme.handle);
    this.figure.color.set(theme.figure);
    this.visitor.color.set(theme.figure);
    this.surface.color.set(theme.surface);
    this.edge.color.set(theme.line);
  }

  fadeSurfaces(presence: number): void {
    this.surface.opacity = this.surfaceOpacity * presence;
    this.edge.opacity = EDGE_OPACITY * presence;
  }

  dispose(): void {
    const { prop, lamp, handle, figure, visitor, trail, path, surface, edge } = this;
    for (const material of [prop, lamp, handle, figure, visitor, trail, path, surface, edge, ...this.panels]) material.dispose();
  }
}
