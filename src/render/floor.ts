import { CircleGeometry, Color, Mesh, ShaderMaterial, Vector4, type Vector3 } from 'three';
import type { Bounce, Pattern } from '../core';
import { EXPOSE, LAMP_UNIFORMS, MAX_LAMPS, type Lamps } from './lamps';
import type { SceneTheme } from './theme';

const MAX_RIPPLES = 10;
/** How long a ripple lasts, in seconds. */
const RIPPLE = 0.9;

const vertexShader = /* glsl */ `
  varying vec3 vWorld;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }`;

const fragmentShader = /* glsl */ `
  ${LAMP_UNIFORMS}
  uniform vec3 background;
  uniform float mirrored;
  uniform float pool;
  uniform vec4 extent; // the middle, in x and z, and how far it goes before it starts and has finished fading
  uniform vec4 ripples[${MAX_RIPPLES}]; // x, z, age and strength
  uniform vec3 rippleColor[${MAX_RIPPLES}];
  uniform float spread; // how far ripples go
  varying vec3 vWorld;
  ${EXPOSE}

  void main() {
    float fade = 1.0 - smoothstep(extent.z, extent.w, distance(vWorld.xz, extent.xy));
    vec3 look = normalize(vWorld - cameraPosition);
    float graze = 1.0 - max(0.0, -look.y);
    float shine = mirrored * fade * (0.2 + 0.8 * graze * graze * graze);
    vec3 color = vec3(0.0);
    for (int i = 0; i < ${MAX_LAMPS}; i++) {
      if (i >= lampCount) break;
      vec3 way = lampAt[i] - vWorld;
      float apart = dot(way, way);
      float light = pool * fade * max(0.0, way.y) * inversesqrt(apart) / (apart + 0.05);
      // Its reflection is where it would be under the floor. How near does this line of sight pass to that?
      vec3 to = vec3(lampAt[i].x, 2.0 * vWorld.y - lampAt[i].y, lampAt[i].z) - cameraPosition;
      vec3 off = to - look * dot(to, look);
      // Polished floors smear reflections towards the viewer, and more so the further away things are.
      float blur = 0.0016 + 0.004 * way.y * way.y;
      float miss = dot(off.xz, off.xz) + off.y * off.y * 0.1;
      float near = max(0.0, 1.0 - 9.0 * miss);
      color += lampColor[i] * (light + shine * 0.0022 * near * near / (miss + blur));
    }
    for (int i = 0; i < ${MAX_RIPPLES}; i++) {
      if (ripples[i].w <= 0.0) break;
      float age = ripples[i].z;
      float away = distance(vWorld.xz, ripples[i].xy);
      float front = 0.04 + spread * (1.0 - (1.0 - age) * (1.0 - age));
      float ring = (away - front) / (0.008 + 0.022 * age);
      float echo = (away - front * 0.62) / (0.008 + 0.018 * age);
      color += rippleColor[i] * (exp(-ring * ring) + 0.35 * exp(-echo * echo)) * ripples[i].w * (1.0 - age) * (1.0 - age);
    }
    gl_FragColor = vec4(background + expose(color), 1.0);
    #include <colorspace_fragment>
  }`;

/** A polished floor, that lights shine on and are reflected in. It fades into the background before it ends. */
export class Floor extends Mesh<CircleGeometry, ShaderMaterial> {
  private hits: Bounce[] = [];
  private colors: Color[] = [];
  private pattern?: Pattern;

  constructor(lamps: Lamps) {
    super(new CircleGeometry(1, 64), new ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: {
        ...lamps.uniforms,
        background: { value: new Color() },
        mirrored: { value: 0 },
        pool: { value: 0 },
        extent: { value: new Vector4() },
        spread: { value: 0 },
        ripples: { value: Array.from({ length: MAX_RIPPLES }, () => new Vector4()) },
        rippleColor: { value: Array.from({ length: MAX_RIPPLES }, () => new Color()) },
      },
    }));
    this.rotation.x = -Math.PI / 2;
    // The last solid thing to be drawn, so that nothing is worked out for what is hidden behind the rest.
    this.renderOrder = 1;
  }

  private get uniforms() {
    return this.material.uniforms;
  }

  setTheme(theme: SceneTheme): void {
    this.uniforms.background.value.set(theme.background);
    this.uniforms.pool.value = theme.pool;
    this.uniforms.mirrored.value = theme.mirror;
    // Without lights to shine on it, it looks the same as the background.
    this.visible = theme.pool > 0 || theme.mirror > 0;
  }

  setPattern(pattern: Pattern, colors: string[], center: Vector3, reach: number, ripples: boolean): void {
    this.pattern = pattern;
    this.colors = colors.map((c) => new Color(c));
    this.position.set(center.x, 0, center.z);
    this.uniforms.extent.value.set(center.x, center.z, reach * 0.8, reach * 2.6);
    this.scale.setScalar(reach * 2.6);
    // Songs have many small panels, close together.
    this.uniforms.spread.value = pattern.isSong ? 0.26 : 0.6;
    const level = (b: Bounce) => pattern.surfaces[b.surface].normal.y > 0.8 && b.position.y < 0.3;
    this.hits = ripples && pattern.hasBounces ? pattern.bouncesBetween(0, pattern.period).filter(level) : [];
  }

  /** Lays the floor at a height, with ripples where props have just hit it. */
  update(time: number, height: number): void {
    if (!this.visible) return;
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

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
