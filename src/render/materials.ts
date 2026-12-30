import { DoubleSide, LineBasicMaterial, MeshBasicMaterial, MeshStandardMaterial } from 'three';
import type { SceneTheme } from './theme';

const SURFACE_OPACITY = 0.55;
const EDGE_OPACITY = 0.5;

/**
 * One set of materials for the life of the stage. Patterns are rebuilt many times a
 * second while a slider moves, and new materials would mean compiling shaders each time.
 */
export class Materials {
  /** White, for each instance to tint. */
  readonly prop = new MeshStandardMaterial({ roughness: 0.42 });
  /** For props that are lights themselves. */
  readonly lamp = new MeshBasicMaterial();
  readonly handle = new MeshStandardMaterial({ roughness: 0.5 });
  readonly figure = new MeshStandardMaterial({ roughness: 0.95 });
  /** For jugglers who come and go. */
  readonly visitor = new MeshStandardMaterial({ roughness: 0.95, transparent: true });
  readonly trail = new MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, side: DoubleSide,
  });
  readonly path = new LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.55 });
  readonly surface = new MeshStandardMaterial({
    roughness: 0.9, transparent: true, opacity: SURFACE_OPACITY, side: DoubleSide, depthWrite: false,
  });
  readonly edge = new LineBasicMaterial({ transparent: true, opacity: EDGE_OPACITY });

  /** One for each surface with a note, since they light up separately. Kept for the next pattern. */
  private readonly panels: MeshStandardMaterial[] = [];

  panel(index: number, color: string): MeshStandardMaterial {
    const panel = (this.panels[index] ??= new MeshStandardMaterial({
      roughness: 0.6, transparent: true, side: DoubleSide, depthWrite: false,
    }));
    panel.color.set(color);
    panel.emissive.set(color);
    return panel;
  }

  setTheme(theme: SceneTheme): void {
    this.handle.color.set(theme.handle);
    this.figure.color.set(theme.figure);
    this.visitor.color.set(theme.figure);
    this.surface.color.set(theme.surface);
    this.edge.color.set(theme.line);
  }

  fadeSurfaces(presence: number): void {
    this.surface.opacity = SURFACE_OPACITY * presence;
    this.edge.opacity = EDGE_OPACITY * presence;
  }

  dispose(): void {
    const { prop, lamp, handle, figure, visitor, trail, path, surface, edge } = this;
    for (const material of [prop, lamp, handle, figure, visitor, trail, path, surface, edge, ...this.panels]) material.dispose();
  }
}
