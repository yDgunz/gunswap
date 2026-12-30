import {
  Color, HalfFloatType, LinearMipmapLinearFilter, Matrix4, Mesh, PerspectiveCamera, Plane, PlaneGeometry, ShaderMaterial, ShadowMaterial, Vector2,
  Vector3, Vector4, WebGLRenderTarget, type Scene, type WebGLRenderer,
} from 'three';
import type { Bounce, Pattern } from '../core';
import { LAMP_UNIFORMS, MAX_LAMPS, type Lamps } from './lamps';
import type { SceneTheme } from './theme';

/** Reflections are blurred anyway, so they are drawn this much smaller. */
const SHRINK = 4;
const MAX_RIPPLES = 10;
/** How long a ripple lasts, in seconds. */
const RIPPLE = 0.9;

const vertexShader = /* glsl */ `
  uniform mat4 mirror;
  varying vec4 vMirrored;
  varying vec3 vWorld;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vMirrored = mirror * world;
    gl_Position = projectionMatrix * viewMatrix * world;
  }`;

const fragmentShader = /* glsl */ `
  ${LAMP_UNIFORMS}
  uniform sampler2D reflection;
  uniform vec2 texel;
  uniform vec3 background;
  uniform float mirrored;
  uniform float pool;
  uniform vec4 extent; // the middle, in x and z, and how far it goes before it starts and has finished fading
  uniform vec4 ripples[${MAX_RIPPLES}]; // x, z, age and strength
  uniform vec3 rippleColor[${MAX_RIPPLES}];
  uniform float spread; // how far ripples go
  varying vec4 vMirrored;
  varying vec3 vWorld;

  void main() {
    float fade = 1.0 - smoothstep(extent.z, extent.w, distance(vWorld.xz, extent.xy));
    if (fade <= 0.0) {
      gl_FragColor = vec4(background, 1.0);
      #include <colorspace_fragment>
      return;
    }
    vec2 at = vMirrored.xy / vMirrored.w;
    // Polished floors smear reflections towards the viewer.
    vec3 seen = vec3(0.0);
    float total = 0.0;
    // Two samples in each of five rows, staggered, from a picture that has been blurred by shrinking.
    for (int y = -2; y <= 2; y++)
      for (int x = 0; x < 2; x++) {
        float weight = exp(-0.35 * float(y * y));
        seen += min(textureLod(reflection, at + vec2(float(x) * 2.4 - 1.2 + 0.6 * mod(float(y), 2.0), float(y) * 2.8) * texel, 1.5).rgb, vec3(4.0)) * weight;
        total += weight;
      }
    seen /= total;

    vec3 eye = normalize(cameraPosition - vWorld);
    float glancing = pow(1.0 - max(0.0, eye.y), 3.0);
    vec3 color = mix(background, seen, mirrored * (0.25 + 0.75 * glancing) * fade);

    for (int i = 0; i < ${MAX_LAMPS}; i++) {
      if (i >= lampCount) break;
      vec3 way = lampAt[i] - vWorld;
      float apart = dot(way, way);
      color += lampColor[i] * pool * fade * max(0.0, way.y) / (sqrt(apart) * (apart + 0.05));
    }
    for (int i = 0; i < ${MAX_RIPPLES}; i++) {
      if (ripples[i].w <= 0.0) continue;
      float age = ripples[i].z;
      float away = distance(vWorld.xz, ripples[i].xy);
      float front = 0.04 + spread * (1.0 - (1.0 - age) * (1.0 - age));
      float ring = exp(-pow((away - front) / (0.008 + 0.022 * age), 2.0));
      float echo = 0.35 * exp(-pow((away - front * 0.62) / (0.008 + 0.018 * age), 2.0));
      color += rippleColor[i] * (ring + echo) * ripples[i].w * (1.0 - age) * (1.0 - age);
    }
    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
  }`;

/** The polished floor that everything is reflected in. It fades into the background before it ends. */
export class Floor extends Mesh<PlaneGeometry, ShaderMaterial> {
  /** Whether there are reflections. Without them it costs next to nothing. */
  reflective = true;
  private readonly target = new WebGLRenderTarget(1, 1, {
    type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter,
  });
  private readonly eye = new PerspectiveCamera();
  private readonly shadow = new Mesh(new PlaneGeometry(1, 1), new ShadowMaterial({ opacity: 0.1, depthWrite: false }));
  private hits: Bounce[] = [];
  private colors: Color[] = [];
  private pattern?: Pattern;
  private strength = 0;

  constructor(lamps: Lamps) {
    super(new PlaneGeometry(1, 1), new ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: {
        ...lamps.uniforms,
        reflection: { value: null },
        mirror: { value: new Matrix4() },
        texel: { value: new Vector2() },
        background: { value: new Color() },
        mirrored: { value: 0 },
        pool: { value: 0 },
        extent: { value: new Vector4() },
        spread: { value: 0 },
        ripples: { value: Array.from({ length: MAX_RIPPLES }, () => new Vector4()) },
        rippleColor: { value: Array.from({ length: MAX_RIPPLES }, () => new Color()) },
      },
    }));
    this.uniforms.reflection.value = this.target.texture;
    this.rotation.x = -Math.PI / 2;
    this.scale.setScalar(60);
    this.shadow.receiveShadow = true;
    this.shadow.position.z = 1e-5;
    this.add(this.shadow);
    // Everything else lies on it, or is above it.
    this.renderOrder = -2;
    this.shadow.renderOrder = -1;
  }

  private get uniforms() {
    return this.material.uniforms;
  }

  setTheme(theme: SceneTheme): void {
    this.uniforms.background.value.set(theme.background);
    this.uniforms.pool.value = theme.pool;
    this.strength = theme.mirror;
    this.shadow.material.opacity = theme.shadow;
    this.shadow.visible = theme.shadow > 0;
  }

  setPattern(pattern: Pattern, colors: string[], center: Vector3, reach: number, ripples: boolean): void {
    this.pattern = pattern;
    this.colors = colors.map((c) => new Color(c));
    this.position.set(center.x, 0, center.z);
    this.uniforms.extent.value.set(center.x, center.z, reach * 0.8, reach * 2.6);
    // Songs have many small panels, close together.
    this.uniforms.spread.value = pattern.isSong ? 0.26 : 0.6;
    const level = (b: Bounce) => pattern.surfaces[b.surface].normal.y > 0.8 && b.position.y < 0.3;
    this.hits = ripples && pattern.hasBounces ? pattern.bouncesBetween(0, pattern.period).filter(level) : [];
  }

  /** Lays the floor at a height, with ripples where props have just hit it. */
  update(time: number, height: number): void {
    this.position.y = height;
    const { ripples, rippleColor } = this.uniforms;
    const period = this.pattern?.period ?? 1;
    let used = 0;
    for (const { time: at, position, prop, speed } of this.hits) {
      const age = ((((time - at) % period) + period) % period) / RIPPLE;
      if (age >= 1 || used === MAX_RIPPLES) continue;
      ripples.value[used].set(position.x, position.z, age, Math.min(1.4, 0.25 + speed / 5));
      rippleColor.value[used++].copy(this.colors[prop]);
    }
    for (; used < MAX_RIPPLES; used++) ripples.value[used].w = 0;
  }

  setSize(width: number, height: number): void {
    this.target.setSize(Math.max(1, Math.round(width / SHRINK)), Math.max(1, Math.round(height / SHRINK)));
    this.uniforms.texel.value.set(1 / this.target.width, 1 / this.target.height);
  }

  /** Height in pixels of the picture that reflections are drawn in. */
  get pixels(): number {
    return this.target.height;
  }

  /** Draws the scene as seen from under the floor. */
  reflect(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera): void {
    const { eye, target } = this;
    const height = this.position.y;
    camera.updateMatrixWorld();
    const position = new Vector3().setFromMatrixPosition(camera.matrixWorld);
    const above = position.y > height;
    this.uniforms.mirrored.value = this.reflective && above ? this.strength : 0;
    if (!this.reflective || !above || !this.strength) return;

    const flip = (v: Vector3) => v.set(v.x, 2 * height - v.y, v.z);
    const ahead = new Vector3(0, 0, -1).applyMatrix4(camera.matrixWorld);
    const up = new Vector3(0, 1, 0).transformDirection(camera.matrixWorld);
    up.y *= -1;
    eye.position.copy(flip(position));
    eye.up.copy(up);
    eye.lookAt(flip(ahead));
    // This is a turn and not a mirror image, so left and right are swapped. The texture is looked up the same way.
    eye.projectionMatrix.copy(camera.projectionMatrix);
    // The view is off centre when things are laid over the scene, which has to be mirrored too.
    eye.projectionMatrix.elements[8] *= -1;
    eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();
    eye.updateMatrixWorld();
    this.clip(height);
    this.uniforms.mirror.value
      .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(eye.projectionMatrix)
      .multiply(eye.matrixWorldInverse);

    const { autoUpdate } = renderer.shadowMap;
    this.visible = false;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(scene, eye);
    renderer.setRenderTarget(null);
    renderer.shadowMap.autoUpdate = autoUpdate;
    this.visible = true;
  }

  /** Leaves out whatever is below the floor, by moving the near side of the view up to it. */
  private clip(height: number): void {
    const { eye } = this;
    const plane = new Plane(new Vector3(0, 1, 0), -height + 0.004).applyMatrix4(eye.matrixWorldInverse);
    const side = new Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const e = eye.projectionMatrix.elements;
    const corner = new Vector4(
      (Math.sign(side.x) + e[8]) / e[0], (Math.sign(side.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14],
    );
    side.multiplyScalar(2 / side.dot(corner));
    [e[2], e[6], e[10], e[14]] = [side.x, side.y, side.z + 1, side.w];
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.shadow.geometry.dispose();
    this.shadow.material.dispose();
    this.target.dispose();
  }
}
