import { describe, expect, it } from 'vitest';
import { sculpt } from '../src/render/sculpt';

describe.each(['palm', 'fist'] as const)('a body with a %s', (shape) => {
  const { trunk, arms } = sculpt(shape);

  it('has no holes in it', () => {
    // Every edge of a closed surface belongs to one triangle on each side.
    const edges = new Map<string, number>();
    for (const { index } of [trunk, arms])
      for (let i = 0; i < index!.count; i += 3) {
        const corners = [0, 1, 2].map((n) => index!.getX(i + n));
        corners.forEach((a, n) => {
          const b = corners[(n + 1) % 3];
          const key = a < b ? `${a} ${b}` : `${b} ${a}`;
          edges.set(key, (edges.get(key) ?? 0) + (a < b ? 1 : -1));
        });
      }
    expect(edges.size).toBeGreaterThan(10_000);
    expect([...edges.values()].filter((n) => n !== 0)).toHaveLength(0);
  });

  it('has bones to move all of it', () => {
    const weights = trunk.attributes.skinWeight;
    for (let i = 0; i < weights.count; i++) {
      const sum = weights.getX(i) + weights.getY(i) + weights.getZ(i) + weights.getW(i);
      expect(sum).toBeCloseTo(1, 5);
    }
  });
});
