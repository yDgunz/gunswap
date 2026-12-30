import { Color, Mesh, PlaneGeometry, ShaderMaterial, ShadowMaterial, Vector4, type Vector3 } from 'three';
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
    if (fade <= 0.0) {
      gl_FragColor = vec4(background, 1.0);
      #include <colorspace_fragment>
      return;
    }
    vec3 look = normalize(vWorld - cameraPosition);
    float shine = mirrored * fade * (0.2 + 0.8 * pow(1.0 - max(0.0, -look.y), 3.0));
    vec3 color = vec3(0.0);
    for (int i = 0; i < ${MAX_LAMPS}; i++) {
      if (i >= lampCount) break;
      vec3 way = lampAt[i] - vWorld;
      float apart = dot(way, way);
      color += lampColor[i] * pool * fade * max(0.0, way.y) / (sqrt(apart) * (apart + 0.05));
      // Its reflection is where it would be under the floor. How near does this line of sight pass to that?
      vec3 to = vec3(lampAt[i].x, 2.0 * vWorld.y - lampAt[i].y, lampAt[i].z) - cameraPosition;
      vec3 off = to - look * dot(to, look);
      // Polished floors smear reflections towards the viewer, and more so the further away things are.
      float blur = 0.0016 + 0.004 * way.y * way.y;
      color += lampColor[i] * shine * 0.0022 / (off.x * off.x + off.z * off.z + off.y * off.y * 0.09 + blur)
        * exp(-22.0 * (dot(off.xz, off.xz) + off.y * off.y * 0.12));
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
    gl_FragColor = vec4(background + expose(color), 1.0);
    #include <colorspace_fragment>
  }`;

/** A polished floor, that lights shine on and are reflected in. It fades into the background before it ends. */
export class Floor extends Mesh<PlaneGeometry, ShaderMaterial> {
  private readonly shadow = new Mesh(new PlaneGeometry(1, 1), new ShadowMaterial({ opacity: 0.1, depthWrite: false }));
  private hits: Bounce[] = [];
  private colors: Color[] = [];
  private pattern?: Pattern;

  constructor(lamps: Lamps) {
    super(new PlaneGeometry(1, 1), new ShaderMaterial({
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
    this.uniforms.mirrored.value = theme.mirror;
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

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.shadow.geometry.dispose();
    this.shadow.material.dispose();
  }
}
