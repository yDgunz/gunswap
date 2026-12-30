import {
  BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Mesh, Vector3, type MeshBasicMaterial,
} from 'three';
import { createPropPose, type Pattern } from '../core';

const SAMPLES = 14;
const DURATION = 0.2;

/**
 * Tapering ribbons behind every prop, in one draw call. They are sampled from the
 * pattern's past rather than remembered, so they are right even when paused or scrubbing.
 */
export class Trails extends Mesh<BufferGeometry, MeshBasicMaterial> {
  private readonly points = Array.from({ length: SAMPLES }, createPropPose);
  private readonly side = new Vector3();
  private readonly toCamera = new Vector3();

  constructor(
    private readonly pattern: Pattern,
    colorOf: (prop: number, path: number) => string,
    material: MeshBasicMaterial,
  ) {
    const vertices = pattern.props.length * SAMPLES * 2;
    const geometry = new BufferGeometry();
    const position = new BufferAttribute(new Float32Array(vertices * 3), 3).setUsage(DynamicDrawUsage);
    const colors = new Float32Array(vertices * 4);
    const index: number[] = [];
    const color = new Color();
    pattern.props.forEach(({ orbit }, prop) => {
      color.set(colorOf(prop, orbit));
      for (let i = 0; i < SAMPLES; i++) {
        const v = (prop * SAMPLES + i) * 2;
        const fade = 0.45 * (1 - i / (SAMPLES - 1)) ** 1.5;
        color.toArray(colors, v * 4);
        color.toArray(colors, v * 4 + 4);
        colors[v * 4 + 3] = colors[v * 4 + 7] = fade;
        if (i > 0) index.push(v - 2, v - 1, v, v, v - 1, v + 1);
      }
    });
    geometry.setAttribute('position', position);
    geometry.setAttribute('color', new BufferAttribute(colors, 4));
    geometry.setIndex(index);
    super(geometry, material);
    this.frustumCulled = false;
  }

  update(time: number, camera: Vector3): void {
    const { points, side, toCamera, pattern } = this;
    const attribute = this.geometry.attributes.position as BufferAttribute;
    const out = attribute.array;
    let o = 0;
    for (let prop = 0; prop < pattern.props.length; prop++) {
      const width = pattern.props[prop].kind === 'ball' ? 0.03 : 0.014;
      points.forEach((p, i) => pattern.sampleProp(p, prop, time - (i * DURATION) / (SAMPLES - 1)));
      for (let i = 0; i < SAMPLES; i++) {
        const here = points[i].position;
        const newer = points[Math.max(0, i - 1)].position;
        const older = points[Math.min(SAMPLES - 1, i + 1)].position;
        // Face the camera, square to the direction of travel.
        toCamera.set(camera.x - here.x, camera.y - here.y, camera.z - here.z);
        side.set(newer.x - older.x, newer.y - older.y, newer.z - older.z).cross(toCamera);
        const w = (width * (1 - i / SAMPLES)) / (side.length() || 1);
        out[o++] = here.x + side.x * w;
        out[o++] = here.y + side.y * w;
        out[o++] = here.z + side.z * w;
        out[o++] = here.x - side.x * w;
        out[o++] = here.y - side.y * w;
        out[o++] = here.z - side.z * w;
      }
    }
    attribute.needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
  }
}
