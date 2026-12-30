import {
  BufferGeometry, Color, Group, InstancedMesh, LatheGeometry, Matrix4, Quaternion,
  SphereGeometry, Vector2, Vector3,
} from 'three';
import { PROP_SHAPES, type Pattern, type PropKind, type PropPose } from '../core';
import type { Materials } from './materials';

/** Each kind of prop is one or two meshes turned about the y axis. Tinted parts take the prop's colour. */
const PARTS: Record<PropKind, { geometry: BufferGeometry; tinted: boolean }[]> = {
  ball: [{ geometry: new SphereGeometry(PROP_SHAPES.ball.radius, 32, 20), tinted: true }],
  ring: [
    { geometry: lathe([[0.128, -0.003], [0.162, -0.003], [0.162, 0.003], [0.128, 0.003], [0.128, -0.003]], 56), tinted: true },
  ],
  club: [
    {
      geometry: lathe(
        [[0.013, -0.09], [0.021, -0.02], [0.034, 0.06], [0.043, 0.13], [0.044, 0.165], [0.038, 0.2], [0.025, 0.232], [0.02, 0.245], [0, 0.247]],
        24,
        true,
      ),
      tinted: true,
    },
    {
      geometry: lathe([[0, -0.272], [0.014, -0.27], [0.018, -0.26], [0.012, -0.247], [0.0105, -0.235], [0.0115, -0.16], [0.0135, -0.088]], 16, true),
      tinted: false,
    },
  ],
};

function lathe(profile: [number, number][], segments: number, smooth = false): BufferGeometry {
  const geometry = new LatheGeometry(profile.map(([x, y]) => new Vector2(x, y)), segments);
  if (smooth) return geometry;
  const flat = geometry.toNonIndexed();
  flat.computeVertexNormals();
  geometry.dispose();
  return flat;
}

const Y = new Vector3(0, 1, 0);

/** Draws every prop of a pattern with a single draw call for each kind of part. */
export class PropMeshes extends Group {
  /** Where each prop lives: its instance index within the meshes for its kind. */
  private readonly slots: { meshes: InstancedMesh[]; index: number }[] = [];
  private readonly placement = new Matrix4();
  private readonly turn = new Quaternion();
  private readonly size = new Vector3();

  constructor(pattern: Pattern, colors: string[], materials: Materials, lit = false) {
    super();
    const body = lit ? materials.lamp : materials.prop;
    const kinds = new Set(pattern.props.map((p) => p.kind));
    const meshes = new Map<PropKind, InstancedMesh[]>();
    for (const kind of kinds) {
      const count = pattern.props.filter((p) => p.kind === kind).length;
      const parts = PARTS[kind].map(({ geometry, tinted }) => {
        const mesh = new InstancedMesh(geometry, tinted ? body : materials.handle, count);
        mesh.castShadow = true;
        mesh.frustumCulled = false;
        mesh.userData.tinted = tinted;
        return mesh;
      });
      meshes.set(kind, parts);
      this.add(...parts);
    }
    const used = new Map<PropKind, number>();
    const color = new Color();
    pattern.props.forEach(({ kind }, i) => {
      const index = used.get(kind) ?? 0;
      used.set(kind, index + 1);
      const slot = { meshes: meshes.get(kind)!, index };
      this.slots.push(slot);
      for (const mesh of slot.meshes) if (mesh.userData.tinted) mesh.setColorAt(index, color.set(colors[i]));
    });
  }

  setPose(prop: number, pose: PropPose): void {
    const { meshes, index } = this.slots[prop];
    this.turn.setFromUnitVectors(Y, pose.axis as Vector3);
    // Props shrink into the distance as they leave.
    this.placement.compose(pose.position as Vector3, this.turn, this.size.setScalar(pose.presence));
    for (const mesh of meshes) {
      mesh.setMatrixAt(index, this.placement);
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const mesh of this.children as InstancedMesh[]) mesh.dispose();
  }
}
