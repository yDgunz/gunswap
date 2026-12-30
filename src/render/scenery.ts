import {
  BufferGeometry, Color, Float32BufferAttribute, Group, Line, LineLoop, Matrix4, Mesh, PlaneGeometry, Vector3,
  type LineBasicMaterial, type MeshStandardMaterial,
} from 'three';
import { createPropPose, type Bounce, type Pattern } from '../core';
import type { Materials } from './materials';
import { noteColor } from './theme';

const SAMPLES_PER_SECOND = 90;

/** The whole route each prop takes, as thin lines. */
export class PathLines extends Group {
  constructor(pattern: Pattern, colorOf: (path: number) => string, material: LineBasicMaterial) {
    super();
    const pose = createPropPose();
    pattern.paths.forEach((path, i) => {
      const steps = Math.ceil(path.duration * SAMPLES_PER_SECOND);
      const points = new Float32Array(steps * 3);
      const colors = new Float32Array(steps * 3);
      const color = new Color(colorOf(i));
      for (let s = 0; s < steps; s++) {
        path.sampleInto(pose, (path.duration * s) / steps);
        points.set([pose.position.x, pose.position.y, pose.position.z], s * 3);
        color.toArray(colors, s * 3);
      }
      const geometry = new BufferGeometry()
        .setAttribute('position', new Float32BufferAttribute(points, 3))
        .setAttribute('color', new Float32BufferAttribute(colors, 3));
      this.add(new LineLoop(geometry, material));
    });
  }

  dispose(): void {
    disposeGeometry(this);
  }
}

/** How visible a panel with a note is at rest, and how fast its light dies away after a hit, in seconds. */
const PANEL_OPACITY = 0.5;
const PANEL_GLOW = 0.12;
const FADE = 0.22;
/** A hit this fast, in metres per second, lights a panel up fully. */
const BRIGHTEST = 6;

/** The squares that props bounce off. Those with a note have its colour, and light up when they are hit. */
export class SurfaceMeshes extends Group {
  private readonly panels: { material: MeshStandardMaterial; hits: Bounce[] }[] = [];

  constructor(private readonly pattern: Pattern, private readonly materials: Materials) {
    super();
    const bounces = pattern.bouncesBetween(0, pattern.period);
    for (const [i, { center, right, up, normal, size, note }] of pattern.surfaces.entries()) {
      const panel = note === undefined ? undefined : materials.panel(i, noteColor(note));
      if (panel) this.panels.push({ material: panel, hits: bounces.filter((b) => b.surface === i) });
      const square = new Mesh(new PlaneGeometry(size * 2, size * 2), panel ?? materials.surface);
      square.receiveShadow = true;
      const s = size;
      const edge = new Line(
        new BufferGeometry().setFromPoints(
          [[-s, -s], [s, -s], [s, s], [-s, s], [-s, -s]].map(([x, y]) => new Vector3(x, y, 0)),
        ),
        materials.edge,
      );
      const holder = new Group();
      holder.add(square, edge);
      holder.applyMatrix4(
        new Matrix4()
          .makeBasis(new Vector3().copy(right as Vector3), new Vector3().copy(up as Vector3), new Vector3().copy(normal as Vector3))
          .setPosition(center.x, center.y, center.z),
      );
      this.add(holder);
    }
  }

  /** Fades them out while there is nothing to bounce on them, and lights up those that have just been hit. */
  update(time: number): void {
    const { period } = this.pattern;
    const presence = this.pattern.bouncing(time);
    this.visible = presence > 0;
    this.materials.fadeSurfaces(presence);
    for (const { material, hits } of this.panels) {
      let light = 0;
      for (const hit of hits) {
        const since = (((time - hit.time) % period) + period) % period;
        light = Math.max(light, Math.min(1, hit.speed / BRIGHTEST) * Math.exp(-since / FADE));
      }
      material.emissiveIntensity = PANEL_GLOW + light;
      material.opacity = presence * (PANEL_OPACITY + (1 - PANEL_OPACITY) * light);
    }
  }

  dispose(): void {
    disposeGeometry(this);
  }
}

function disposeGeometry(group: Group): void {
  group.traverse((object) => {
    if (object instanceof Mesh || object instanceof Line) object.geometry.dispose();
  });
}
