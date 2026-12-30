import {
  AdditiveBlending, HalfFloatType, NoBlending, ShaderMaterial, Vector2, WebGLRenderTarget, type Camera, type Scene,
  type WebGLRenderer,
} from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const vertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }`;

const quad = (fragmentShader: string, uniforms: Record<string, { value: unknown }>, blending: typeof NoBlending | typeof AdditiveBlending = NoBlending) =>
  new ShaderMaterial({ vertexShader, fragmentShader, uniforms, blending, depthTest: false, depthWrite: false });

/** Shrinks a picture. Five samples, placed between pixels, take in sixteen of them. */
const shrink = /* glsl */ `
  uniform sampler2D picture;
  uniform vec2 texel;
  uniform float threshold;
  varying vec2 vUv;
  vec3 at(float x, float y) { return min(texture2D(picture, vUv + vec2(x, y) * texel).rgb, vec3(8.0)); }
  void main() {
    vec3 color = at(0.0, 0.0) * 0.5 + (at(-1.0, -1.0) + at(1.0, -1.0) + at(-1.0, 1.0) + at(1.0, 1.0)) * 0.125;
    float brightness = max(color.r, max(color.g, color.b));
    gl_FragColor = vec4(color * smoothstep(threshold, threshold * 2.0 + 0.0001, brightness), 1.0);
  }`;

/** Enlarges it again, smoothly. */
const grow = /* glsl */ `
  uniform sampler2D picture;
  uniform vec2 texel;
  uniform float strength;
  varying vec2 vUv;
  vec3 at(float x, float y) { return texture2D(picture, vUv + vec2(x, y) * texel).rgb; }
  void main() {
    vec3 color = (at(-1.0, 0.0) + at(1.0, 0.0) + at(0.0, -1.0) + at(0.0, 1.0)) / 12.0
      + (at(-0.5, -0.5) + at(0.5, -0.5) + at(-0.5, 0.5) + at(0.5, 0.5)) / 6.0;
    gl_FragColor = vec4(color * strength, 1.0);
  }`;

/** Develops the picture like film: bright colours burn towards white, corners darken, and grain keeps gradients smooth. */
const film = /* glsl */ `
  uniform sampler2D picture;
  uniform sampler2D glow;
  uniform float glowing;
  varying vec2 vUv;
  void main() {
    vec3 color = texture2D(picture, vUv).rgb;
    if (glowing > 0.0) {
      color += texture2D(glow, vUv).rgb * glowing;
      vec2 off = vUv - 0.5;
      color *= 1.0 - 0.9 * dot(off, off);
      color = 1.0 - exp(-color * 1.6);
    }
    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
    float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    gl_FragColor.rgb += (grain - 0.5) / 255.0;
  }`;

/** How many times the picture is halved. Each time makes for a wider glow. */
const HALVINGS = 6;
const GLOW = 0.16;

/**
 * Draws the scene, and makes its lights glow, with room for them to be brighter than the screen can show.
 * The full size picture is only gone over once. All the blurring is done on small ones.
 */
export class Finish {
  private readonly scene = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4 });
  private readonly sizes = Array.from(
    { length: HALVINGS }, () => new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false }),
  );
  private readonly shrink = quad(shrink, { picture: { value: null }, texel: { value: new Vector2() }, threshold: { value: 0 } });
  private readonly grow = quad(grow, { picture: { value: null }, texel: { value: new Vector2() }, strength: { value: 1 } }, AdditiveBlending);
  private readonly film = quad(film, { picture: { value: null }, glow: { value: null }, glowing: { value: 0 } });
  private readonly quad = new FullScreenQuad();

  constructor(private readonly renderer: WebGLRenderer) {
    this.film.uniforms.picture.value = this.scene.texture;
    // The first halving is only a step on the way. What glows is a quarter of the size or less.
    this.film.uniforms.glow.value = this.sizes[1].texture;
  }

  /** In pixels. */
  setSize(width: number, height: number): void {
    this.scene.setSize(Math.round(width), Math.round(height));
    this.sizes.forEach((size, i) =>
      size.setSize(Math.max(1, Math.round(width / 2 ** (i + 1))), Math.max(1, Math.round(height / 2 ** (i + 1)))),
    );
  }

  render(scene: Scene, camera: Camera, glowing: boolean): void {
    const { renderer, sizes } = this;
    renderer.setRenderTarget(this.scene);
    renderer.clear();
    renderer.render(scene, camera);
    this.film.uniforms.glowing.value = glowing ? GLOW : 0;
    if (glowing) {
      const { autoClear } = renderer;
      renderer.autoClear = false;
      [this.scene, ...sizes].slice(0, -1).forEach((from, i) => {
        this.shrink.uniforms.threshold.value = i === 0 ? 0.35 : 0;
        this.pass(this.shrink, from, sizes[i]);
      });
      for (let i = sizes.length - 1; i > 1; i--) this.pass(this.grow, sizes[i], sizes[i - 1]);
      renderer.autoClear = autoClear;
    }
    this.quad.material = this.film;
    renderer.setRenderTarget(null);
    this.quad.render(renderer);
  }

  private pass(material: ShaderMaterial, from: WebGLRenderTarget, to: WebGLRenderTarget): void {
    material.uniforms.picture.value = from.texture;
    material.uniforms.texel.value.set(1 / from.width, 1 / from.height);
    this.quad.material = material;
    this.renderer.setRenderTarget(to);
    this.quad.render(this.renderer);
  }

  dispose(): void {
    for (const part of [this.scene, ...this.sizes, this.shrink, this.grow, this.film, this.quad]) part.dispose();
  }
}
