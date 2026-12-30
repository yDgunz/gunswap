import {
  Box3, Color, DirectionalLight, HemisphereLight, PCFShadowMap, PerspectiveCamera, Scene, Spherical, Vector3,
  PMREMGenerator, WebGLRenderer, type Texture,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createPropPose, type Pattern, type Vec3 } from '../core';
import { Figure } from './figure';
import { Finish } from './finish';
import { Floor } from './floor';
import { expandByJuggler, Framing, HIGHEST_FLOOR } from './framing';
import { Materials } from './materials';
import { PropMeshes } from './propMeshes';
import { PathLines, SurfaceMeshes } from './scenery';
import { colorsOf, pathColor, SCENE_THEMES, type Palette, type SceneTheme } from './theme';
import { LightTrails } from './lightTrails';
import { Trails } from './trails';

export interface Look {
  theme: 'light' | 'dark';
  palette: Palette;
  figure: boolean;
  trails: boolean;
  paths: boolean;
  /** Turns the lights out, and the props into lights. */
  glow: boolean;
}

/** How to put a pattern on show. */
export interface Cue {
  /** A new one starts the pattern afresh and reframes the camera, while the same one means it has been adjusted. */
  id: number;
  /** In a routine, goes up with each act. An act takes over from the last without a pause. */
  turn?: number;
  /** Where to start, in seconds. Acts take over from each other here. */
  start?: number;
  /** How long the act before went on for, in seconds. */
  lap?: number;
  /** Which colour each prop has, if not simply the next. */
  tints?: number[];
}

export type View = 'front' | 'side' | 'juggler' | 'top';

const FOV = 32;
/** Closer and wider, as if standing just behind the juggler. */
const JUGGLER_FOV = 58;

/** How long the camera takes to move between views, in milliseconds. */
const GLIDE_TIME = 600;
/** How far the camera wanders to either side during a routine, in radians. */
const DRIFT = 0.4;
/** Where to see two people facing each other, and the shape of what they are doing. */
const BESIDE = new Vector3(1, 0.3, -0.45);
const UP = new Vector3(0, 1, 0);
/** How finely to draw, from best to fastest. If a device can't keep up, it moves on to the next. */
const QUALITY = [
  { ratio: 1.75, reflections: true },
  { ratio: 1.4, reflections: true },
  { ratio: 1.15, reflections: true },
  { ratio: 1, reflections: false },
];
/** Large windows are drawn less finely, or they would have far more to draw than small ones. */
const MOST_PIXELS = 2.6e6;
/** It can't keep up if frames take longer than this on average, in milliseconds, over this many of them. */
const SLOW_FRAME = 19;
const TRIAL = 45;
const STILL = matchMedia('(prefers-reduced-motion: reduce)');

/** Where the camera is: what it looks at, and which way and how far it stands back from that. */
interface Shot {
  target: Vector3;
  offset: Spherical;
  fov: number;
}

interface Glide {
  from: Shot;
  to: Shot;
  start: number;
}

/** Swings around the target, instead of cutting through the juggler. */
function between(from: Shot, to: Shot, t: number): Shot {
  const mix = (a: number, b: number) => a + (b - a) * t;
  let turn = to.offset.theta - from.offset.theta;
  // Go the short way round.
  turn -= Math.round(turn / (2 * Math.PI)) * 2 * Math.PI;
  return {
    target: from.target.clone().lerp(to.target, t),
    offset: new Spherical(
      mix(from.offset.radius, to.offset.radius),
      mix(from.offset.phi, to.offset.phi),
      from.offset.theta + turn * t,
    ),
    fov: mix(from.fov, to.fov),
  };
}

/** Passing, and walls the juggler faces, are best seen from the side. */
const bestView = (pattern: Pattern): View =>
  pattern.isRoutine || pattern.isSong ? 'front' : pattern.jugglerCount > 1 || pattern.surfaces.some((s) => s.normal.z > 0.7) ? 'side' : 'front';

/**
 * Owns the canvas. Give it a pattern and it draws it, only rendering when something
 * has changed: a paused scene costs nothing.
 */
export class Stage {
  /** Run on each rendered frame, for whatever follows playback. */
  private readonly followers = new Set<(time: number) => void>();

  /** Called when the camera settles on a view, or leaves it because someone moved it. */
  onView?: (view: View | undefined) => void;

  private speed = 1;
  private time = 0;
  private playing = true;
  private pattern?: Pattern;
  private cue?: Cue;
  private look: Look;

  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(FOV, 1, 0.05, 60);
  private readonly controls: OrbitControls;
  private readonly sun = new DirectionalLight('#ffffff');
  private readonly sky = new HemisphereLight('#ffffff', '#c4c9d4');
  /** Shines from the camera, so that whatever side is on view is evenly lit. */
  private readonly fill = new DirectionalLight('#ffffff');
  /** A softly lit room for shiny things to reflect. */
  private readonly room: Texture;
  private readonly materials = new Materials();
  private readonly floor = new Floor(this.materials.lamps);
  private readonly finish: Finish;
  private quality = 0;
  private frames = { count: 0, time: 0 };
  /** Just after drawing less finely, how long frames took before that. It is 0 once there is no more to gain. */
  private pace = Infinity;
  private readonly resizer: ResizeObserver;

  private props?: PropMeshes;
  private trails?: Trails | LightTrails;
  private paths?: PathLines;
  private surfaces?: SurfaceMeshes;
  private figures: Figure[] = [];
  private readonly pose = createPropPose();

  private readonly bounds = new Box3();
  /** Where the floor is, unless the pattern is a routine. */
  private floorHeight = HIGHEST_FLOOR;
  /** In a routine, the camera follows the action. */
  private framing?: Framing;
  private view: View = 'front';
  /** Stop reframing once someone has taken hold of the camera. */
  private framed = true;
  private glide?: Glide;
  private request = 0;
  private lastFrame = 0;

  /**
   * The canvas can run underneath other things. `clearArea` is an element covering the part
   * that is always in plain view, and patterns are framed to fit inside it.
   */
  constructor(private readonly canvas: HTMLCanvasElement, private readonly clearArea: HTMLElement, look: Look) {
    this.look = look;
    this.renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;

    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.radius = 9;
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.01;
    this.scene.add(this.sun, this.sun.target, this.sky, this.fill, this.fill.target, this.floor);
    const generator = new PMREMGenerator(this.renderer);
    this.room = generator.fromScene(new RoomEnvironment(), 0.04).texture;
    generator.dispose();
    this.scene.environment = this.room;
    this.finish = new Finish(this.renderer);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.minDistance = 0.3;
    this.controls.maxDistance = 25;
    this.controls.addEventListener('change', this.invalidate);
    this.controls.addEventListener('start', () => {
      this.framed = false;
      this.glide = undefined;
      this.showBodies();
      this.onView?.(undefined);
    });

    this.resizer = new ResizeObserver(() => this.resize());
    this.resizer.observe(canvas);
    this.resizer.observe(clearArea);
    this.applyTheme();
  }

  show(pattern: Pattern, cue: Cue): void {
    const fresh = cue.id !== this.cue?.id;
    const nextAct = !fresh && cue.turn !== undefined && cue.turn !== this.cue?.turn;
    this.cue = cue;
    const crowdChanged = !nextAct && pattern.jugglerCount !== this.pattern?.jugglerCount;
    // Keep the same point in the pattern when its timing is adjusted.
    const start = cue.start ?? 0;
    if (fresh) this.time = start;
    else if (nextAct && this.pattern) this.time = start + ((this.time - start) % (cue.lap ?? this.pattern.period));
    else if (this.pattern) this.time *= pattern.spec.beat / this.pattern.spec.beat;
    this.pattern = pattern;
    this.measure(pattern);
    this.rebuild();
    if (fresh || crowdChanged) this.setView(bestView(pattern));
    else if (this.framed) this.frame();
    this.invalidate();
  }

  setLook(look: Look): void {
    this.look = look;
    this.applyTheme();
    this.rebuild();
    this.invalidate();
  }

  setView(view: View): void {
    this.view = view;
    this.framed = true;
    this.glide = undefined;
    this.frame();
    this.invalidate();
    this.onView?.(view);
  }

  /** Like `setView`, but moves the camera there smoothly. */
  glideTo(view: View): void {
    const from = this.shot();
    this.setView(view);
    if (STILL.matches) return;
    this.glide = { from, to: this.shot(), start: performance.now() };
    this.setShot(from);
    this.showBodies();
  }

  /** The view on show, if the camera hasn't been moved away from it. */
  get currentView(): View | undefined {
    return this.framed ? this.view : undefined;
  }

  setPlaying(playing: boolean): void {
    this.playing = playing;
    this.lastFrame = 0;
    this.invalidate();
  }

  setSpeed(speed: number): void {
    this.speed = speed;
  }

  /** Calls back now and on every frame, until the function it returns is called. */
  follow(follower: (time: number) => void): () => void {
    this.followers.add(follower);
    follower(this.time);
    return () => this.followers.delete(follower);
  }

  seek(time: number): void {
    this.time = time;
    this.invalidate();
  }

  /** Moves to the nearest start of a beat after, or before, where it is now. */
  step(beats: 1 | -1): void {
    if (!this.pattern) return;
    const { beat } = this.pattern.spec;
    const { span } = this.pattern;
    // Land just inside the beat, so that rounding can't put it in the one before.
    const nudge = beat * 1e-4;
    const now = this.time / beat;
    const next = beats > 0 ? Math.floor(now + 1e-6) + 1 : Math.ceil(now - 1e-3) - 1;
    this.seek(((next * beat + span) % span) + nudge);
  }

  get currentTime(): number {
    return this.time;
  }

  dispose(): void {
    cancelAnimationFrame(this.request);
    this.resizer.disconnect();
    this.controls.dispose();
    this.clear();
    this.materials.dispose();
    this.sun.dispose();
    this.fill.dispose();
    this.room.dispose();
    this.floor.dispose();
    this.finish.dispose();
    this.renderer.dispose();
  }

  private readonly invalidate = (): void => {
    this.request ||= requestAnimationFrame(this.render);
  };

  private readonly render = (now: number): void => {
    this.request = 0;
    if (this.playing) {
      // A long gap means the tab was hidden, so carry on from where it was.
      if (this.lastFrame) this.judge(now - this.lastFrame);
      const elapsed = this.lastFrame ? Math.min((now - this.lastFrame) / 1000, 0.1) : 0;
      this.time += elapsed * this.speed;
      this.lastFrame = now;
      this.invalidate();
    }
    if (this.framed && this.framing) this.frame();
    this.advanceGlide(now);
    this.controls.update();
    this.draw();
    for (const follower of this.followers) follower(this.time);
  };

  /** Draws less finely if frames are taking too long. */
  private judge(elapsed: number): void {
    // Longer gaps are from the tab being hidden, or a pattern being prepared.
    if (elapsed > 250 || !this.pace) return;
    const { frames } = this;
    frames.time += elapsed;
    if (++frames.count < TRIAL) return;
    const pace = frames.time / frames.count;
    this.frames = { count: 0, time: 0 };
    const helped = pace < this.pace * 0.92;
    this.pace = Infinity;
    if (!helped) {
      // That didn't help, so something else sets the pace, such as a phone saving power. Look as good as before.
      this.quality--;
      this.pace = 0;
    } else if (pace > SLOW_FRAME && this.quality < QUALITY.length - 1) {
      this.quality++;
      this.pace = pace;
    } else return;
    this.resize();
  }

  private shot(): Shot {
    const { camera, controls } = this;
    const offset = new Spherical().setFromVector3(camera.position.clone().sub(controls.target));
    return { target: controls.target.clone(), offset, fov: camera.fov };
  }

  private setShot({ target, offset, fov }: Shot): void {
    this.controls.target.copy(target);
    this.camera.position.setFromSpherical(offset).add(target);
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
  }

  private advanceGlide(now: number): void {
    if (!this.glide) return;
    const { from, start } = this.glide;
    // A routine may have moved on in the meantime.
    const to = this.framing ? this.shot() : this.glide.to;
    const t = Math.min(1, Math.max(0, (now - start) / GLIDE_TIME));
    this.setShot(between(from, to, t * t * (3 - 2 * t)));
    if (t === 1) {
      this.glide = undefined;
      this.showBodies();
    }
    this.invalidate();
  }

  private draw(): void {
    const { pattern, time, pose } = this;
    if (pattern && this.props) {
      for (let i = 0; i < pattern.props.length; i++) {
        pattern.sampleProp(pose, i, time);
        this.props.setPose(i, pose);
      }
      for (const figure of this.figures) figure.update(time);
      this.surfaces?.update(time);
      this.trails?.update(time, this.camera.position);
      this.materials.lamps.update(pattern, time);
      this.floor.update(time, this.framing?.floorAt(time) ?? this.floorHeight);
    }
    this.fill.position.copy(this.camera.position);
    this.fill.target.position.copy(this.controls.target);
    const { trails, floor, renderer } = this;
    if (trails instanceof LightTrails) trails.setPixels(floor.pixels);
    floor.reflect(renderer, this.scene, this.camera);
    if (trails instanceof LightTrails) trails.setPixels(this.canvas.height);
    this.finish.render(this.scene, this.camera, this.look.glow);
  }

  private get theme(): SceneTheme {
    return SCENE_THEMES[this.look.glow ? 'glow' : this.look.theme];
  }

  private applyTheme(): void {
    const { theme } = this;
    this.scene.background = new Color(theme.background);
    this.materials.setTheme(theme);
    this.floor.setTheme(theme);
    this.sun.intensity = 1.1 * theme.daylight;
    this.fill.intensity = 0.6 * theme.daylight;
    this.sky.intensity = 1.1 * theme.daylight;
    this.scene.environmentIntensity = 0.3 * theme.daylight;
  }

  private clear(): void {
    for (const part of [this.props, this.trails, this.paths, this.surfaces]) {
      if (part) this.scene.remove(part);
      part?.dispose();
    }
    this.scene.remove(...this.figures);
    for (const figure of this.figures) figure.dispose();
    this.props = this.trails = this.paths = this.surfaces = undefined;
    this.figures = [];
  }

  private rebuild(): void {
    const { pattern, look, materials } = this;
    this.clear();
    if (!pattern) return;
    const { theme } = this;
    const colors = colorsOf(pattern, look.palette, this.cue?.tints);
    this.props = new PropMeshes(pattern, colors, materials, look.glow);
    this.surfaces = new SurfaceMeshes(pattern, materials);
    this.sun.castShadow = !look.glow;
    materials.lamps.setColors(look.glow ? colors : []);
    const size = this.bounds.getSize(new Vector3());
    this.floor.setPattern(pattern, colors, this.bounds.getCenter(new Vector3()), Math.max(1, size.x, size.z), look.glow);
    if (look.glow) this.trails = new LightTrails(pattern, colors);
    else if (look.trails) this.trails = new Trails(pattern, colors, materials.trail);
    // There would be far too many of them in a routine.
    if (look.paths && !pattern.isRoutine) {
      // A path shared by props of several colours is drawn in a neutral one.
      const shared = pattern.paths.length < pattern.props.length;
      const colorOf = (path: number) => (shared && pathColor(look.palette, path)) || (shared ? theme.line : colors[path]);
      this.paths = new PathLines(pattern, colorOf, materials.path);
    }
    if (look.figure) this.figures = pattern.frames.map((_, j) => new Figure(pattern, j, pattern.isRoutine && j > 0 ? materials.visitor : materials.figure));
    for (const part of [this.surfaces, this.props, this.trails, this.paths, ...this.figures])
      if (part) this.scene.add(part);
    this.showBodies();
  }

  /** Finds the space the pattern needs, and points the light at it. */
  private measure(pattern: Pattern): void {
    const { bounds, pose } = this;
    bounds.makeEmpty();
    for (const path of pattern.paths) {
      const steps = Math.ceil(path.duration * 24);
      for (let i = 0; i < steps; i++) {
        path.sampleInto(pose, (path.duration * i) / steps);
        if (pose.presence === 1) bounds.expandByPoint(pose.position as Vector3);
      }
    }
    for (const frame of pattern.frames) expandByJuggler(bounds, frame);
    const grounds: number[] = [];
    for (const { center, right, up, normal, size } of pattern.surfaces) {
      let lowest = Infinity;
      for (const [a, b] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
        const corner = new Vector3().copy(center as Vector3);
        corner.addScaledVector(right as Vector3, a * size * 0.8).addScaledVector(up as Vector3, b * size * 0.8);
        bounds.expandByPoint(corner);
        lowest = Math.min(lowest, center.y + (a * right.y + b * up.y) * size);
      }
      if (normal.y > 0.8) grounds.push(lowest);
    }
    const largest = pattern.props.some((p) => p.kind === 'club') ? 0.2 : pattern.props.some((p) => p.kind === 'ring') ? 0.16 : 0.08;
    bounds.expandByScalar(largest);
    // Just below anything that props bounce on.
    const ground = grounds.length ? Math.min(...grounds) - 0.004 : -Infinity;
    this.floorHeight = Math.max(ground, Math.min(HIGHEST_FLOOR, bounds.min.y));
    this.framing = pattern.isRoutine ? new Framing(pattern, largest, ground) : undefined;

    const center = bounds.getCenter(new Vector3());
    const reach = bounds.getSize(new Vector3()).length() / 2 + 0.3;
    this.sun.target.position.copy(center);
    this.sun.position.copy(center).add(new Vector3(-0.16, 1, -0.24).multiplyScalar(reach + 4));
    const { camera } = this.sun.shadow;
    camera.left = camera.bottom = -reach;
    camera.right = camera.top = reach;
    camera.near = 0.5;
    camera.far = reach * 2 + center.y + 6;
    camera.updateProjectionMatrix();
  }

  /** Puts the camera where the whole pattern is in view. */
  private frame(): void {
    if (!this.pattern || this.bounds.isEmpty()) return;
    const { camera, controls, bounds, view } = this;
    const company = this.framing?.sampleInto(bounds, this.time) ?? 0;
    const center = bounds.getCenter(new Vector3());
    const { frames: [first], isSong } = this.pattern;
    // Look down on a group, so that nobody stands in front of anyone else.
    const height = this.pattern.jugglerCount > 2 ? 0.55 : 0.16;
    const directions: Record<View, Vec3> = {
      // High enough to see which panel is which in a song.
      front: { x: isSong ? 0 : 0.12, y: isSong ? 0.5 : 0.1, z: -1 },
      side: { x: 1, y: height, z: -0.18 },
      juggler: first.direction({ x: 0, y: 0.12, z: 1 }),
      top: { x: 0, y: 1, z: 0.001 },
    };
    const direction = new Vector3().copy(directions[view] as Vector3);
    if (this.framing && view === 'front') {
      // Go round towards the side when someone is standing in front, and wander a little.
      direction.lerp(BESIDE, company).applyAxisAngle(UP, this.drift());
    }
    direction.normalize();
    camera.fov = view === 'juggler' ? JUGGLER_FOV : FOV;
    controls.target.copy(center);
    camera.position.copy(center).add(direction);
    camera.lookAt(center);
    camera.updateMatrixWorld();
    camera.position.addScaledVector(direction, this.fitDistance(center, direction) - 1);
    camera.updateProjectionMatrix();
    controls.update();
    this.showBodies();
  }

  /** How far round the camera has wandered, in radians. Acts take over from each other where there is none. */
  private drift(): number {
    if (!this.pattern || STILL.matches) return 0;
    const turn = (this.time - (this.cue?.start ?? 0)) / this.pattern.period;
    return DRIFT * Math.sin(turn * 2 * Math.PI * 3);
  }

  /** From the juggler's own view, their body would hide the pattern. It stays until the camera gets there. */
  private showBodies(): void {
    this.figures.forEach((figure, i) => (figure.body.visible = this.view !== 'juggler' || !!this.glide || i > 0));
  }

  /** How far back along `direction` every corner of the bounds comes into view. */
  private fitDistance(center: Vector3, direction: Vector3): number {
    const { camera, bounds } = this;
    const right = new Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    const up = new Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
    const tangent = Math.tan((camera.fov * Math.PI) / 360);
    let distance = 0;
    for (let i = 0; i < 8; i++) {
      const corner = new Vector3(
        i & 1 ? bounds.max.x : bounds.min.x,
        i & 2 ? bounds.max.y : bounds.min.y,
        i & 4 ? bounds.max.z : bounds.min.z,
      ).sub(center);
      const needed = Math.max(
        Math.abs(corner.dot(up)) / tangent,
        Math.abs(corner.dot(right)) / (tangent * camera.aspect),
      );
      distance = Math.max(distance, needed + corner.dot(direction));
    }
    return distance * 1.06;
  }

  private resize(): void {
    const whole = this.canvas.getBoundingClientRect();
    const clear = this.clearArea.getBoundingClientRect();
    if (!whole.width || !whole.height || !clear.width || !clear.height) return;
    const { ratio, reflections } = QUALITY[this.quality];
    const pixels = Math.min(window.devicePixelRatio, ratio, Math.sqrt(MOST_PIXELS / (whole.width * whole.height)));
    this.renderer.setPixelRatio(pixels);
    this.renderer.setSize(whole.width, whole.height, false);
    this.finish.setSize(whole.width * pixels, whole.height * pixels);
    this.floor.setSize(whole.width * pixels, whole.height * pixels);
    this.floor.reflective = reflections;
    // The camera is aimed at the clear area, and its view extended to the rest of the canvas.
    this.camera.setViewOffset(
      clear.width, clear.height, whole.left - clear.left, whole.top - clear.top, whole.width, whole.height,
    );
    if (this.framed) this.frame();
    // Resizing clears the canvas, so draw now instead of flashing blank until the next frame.
    this.draw();
  }
}
