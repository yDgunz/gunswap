import { describe, expect, it } from 'vitest';
import { REST_WRIST, trunkBone } from '../src/render/rig';
import { sculpt } from '../src/render/sculpt';

describe.each(['whole', 'arms'] as const)('the body: %s', (part) => {
  const { index, weights, bones, position } = sculpt(part);

  it('has no holes in it', () => {
    // Every edge of a closed surface belongs to one triangle on each side.
    const edges = new Map<string, number>();
    for (let i = 0; i < index.length; i += 3) {
      const corners = [0, 1, 2].map((n) => index[i + n]);
      corners.forEach((a, n) => {
        const b = corners[(n + 1) % 3];
        const key = a < b ? `${a} ${b}` : `${b} ${a}`;
        edges.set(key, (edges.get(key) ?? 0) + (a < b ? 1 : -1));
      });
    }
    expect(edges.size).toBeGreaterThan(5_000);
    expect([...edges.values()].filter((n) => n !== 0)).toHaveLength(0);
  });

  it('has bones to move all of it', () => {
    for (let i = 0; i < weights.length; i += 4)
      expect(weights[i] + weights[i + 1] + weights[i + 2] + weights[i + 3]).toBeCloseTo(1, 5);
  });

  it('has hands that go with the arm alone', () => {
    for (let v = 0; v < position.length / 3; v++) {
      if (position[v * 3 + 2] > REST_WRIST.z || Math.abs(position[v * 3]) < REST_WRIST.x - 0.06) continue;
      for (let n = v * 4; n < v * 4 + 4; n++) if (weights[n] > 0) expect(bones[n]).toBeGreaterThan(trunkBone('head'));
    }
  });

  it('has few enough points for a short index', () => {
    expect(position.length / 3).toBeLessThan(65536);
  });
});
