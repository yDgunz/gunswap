import { DoubleSide, LineBasicMaterial, MeshBasicMaterial, MeshStandardMaterial, ShadowMaterial } from 'three';
import type { SceneTheme } from './theme';

/**
 * One set of materials for the life of the stage. Patterns are rebuilt many times a
 * second while a slider moves, and new materials would mean compiling shaders each time.
 */
export class Materials {
  /** White, for each instance to tint. */
  readonly prop = new MeshStandardMaterial({ roughness: 0.5 });
  readonly handle = new MeshStandardMaterial({ roughness: 0.5 });
  readonly figure = new MeshStandardMaterial({ roughness: 0.75 });
  readonly trail = new MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, side: DoubleSide,
  });
  readonly path = new LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.55 });
  readonly surface = new MeshStandardMaterial({
    roughness: 0.9, transparent: true, opacity: 0.55, side: DoubleSide, depthWrite: false,
  });
  readonly edge = new LineBasicMaterial({ transparent: true, opacity: 0.5 });
  readonly ground = new ShadowMaterial();

  setTheme(theme: SceneTheme): void {
    this.handle.color.set(theme.handle);
    this.figure.color.set(theme.figure);
    this.surface.color.set(theme.surface);
    this.edge.color.set(theme.line);
    this.ground.opacity = theme.shadow;
  }

  dispose(): void {
    const { prop, handle, figure, trail, path, surface, edge, ground } = this;
    for (const material of [prop, handle, figure, trail, path, surface, edge, ground]) material.dispose();
  }
}
