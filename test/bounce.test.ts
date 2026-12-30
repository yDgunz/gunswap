import { describe, expect, it } from 'vitest';
import { SURFACE_PRESETS, toSurface, type SurfaceSpec } from '../src/core';
import { findThrows, solveBounce, styleOf, type BounceProblem } from '../src/core/bounce';
import { distance, dot, sub, vec } from '../src/core/vec3';

const problem = (surfaces: SurfaceSpec[], duration: number, order = [0]): BounceProblem => ({
  from: vec(0.2, 1.05, 0),
  to: vec(-0.25, 1.05, 0),
  duration,
  bounce: { surfaces: order },
  surfaces: surfaces.map(toSurface),
  radius: 0.036,
  bounciness: 0.9,
});

describe('findThrows', () => {
  it.each([
    ['floor', 1, [0]],
    ['floor', 1.8, [0, 0]],
    ['slope', 1, [0]],
    ['wall', 0.8, [0]],
    ['floorAndWall', 0.9, [0, 1]],
    ['floorAndWall', 1.4, [1, 0]],
    ['valley', 1.4, [0, 1]],
  ] as const)('bounces off %s in %f s', (preset, duration, order) => {
    const p = problem(SURFACE_PRESETS[preset], duration, [...order]);
    const flights = findThrows(p);
    expect(flights.length).toBeGreaterThan(0);
    for (const flight of flights) {
      const position = vec();
      flight.positionInto(position, duration);
      expect(distance(position, p.to)).toBeLessThan(1e-5);
      expect(flight.arcs).toHaveLength(order.length + 1);
      flight.arcs.slice(1).forEach((arc, i) => {
        // At each bounce the ball rests against the right surface, inside its edges.
        const surface = p.surfaces[order[i]];
        const offset = sub(arc.position, surface.center);
        expect(Math.abs(dot(offset, surface.normal))).toBeCloseTo(p.radius, 6);
        expect(Math.abs(dot(offset, surface.right))).toBeLessThanOrEqual(surface.size);
        expect(Math.abs(dot(offset, surface.up))).toBeLessThanOrEqual(surface.size);
      });
    }
  });

  it('finds lifts and forces that take equally long', () => {
    const styles = findThrows(problem(SURFACE_PRESETS.floor, 1.4)).map(styleOf);
    expect(new Set(styles)).toEqual(new Set(['lift', 'hyperlift', 'force']));
  });

  it('never goes through another surface', () => {
    const lid: SurfaceSpec = { x: 0, y: 0.5, z: 0, tilt: 0, heading: 0, size: 2 };
    expect(findThrows(problem([...SURFACE_PRESETS.floor, lid], 1))).toHaveLength(0);
  });
});

describe('solveBounce', () => {
  it('suggests what would work instead', () => {
    const p = problem(SURFACE_PRESETS.floor, 0.9);
    p.bounce = { style: 'lift', surfaces: [0] };
    expect(() => solveBounce(p)).toThrow(/a force bounce does/);
  });
});
