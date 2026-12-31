import { Quaternion } from 'three';
import { describe, expect, it } from 'vitest';
import { Pattern } from '../src/core';
import { EXAMPLES } from '../src/library/examples';
import { gazeInto } from '../src/render/gaze';

const DEGREES = Math.PI / 180;

describe('where jugglers look', () => {
  it.each(EXAMPLES.flatMap((g) => g.examples).map((e) => [e.name, e.spec] as const))('is calm in %s', (_, spec) => {
    const pattern = new Pattern(spec);
    const [before, now] = [new Quaternion(), new Quaternion()];
    const dt = 1 / 60;
    let [fastest, furthest] = [0, 0];
    gazeInto(before, pattern, 0, 0);
    for (let t = dt; t < Math.min(3, pattern.period); t += dt) {
      gazeInto(now, pattern, 0, t);
      fastest = Math.max(fastest, now.angleTo(before) / dt);
      furthest = Math.max(furthest, now.angleTo(new Quaternion()));
      before.copy(now);
    }
    expect(fastest).toBeLessThan(80 * DEGREES);
    expect(furthest).toBeLessThan(24 * DEGREES);
  });

  it('is up at high throws, and down at low ones', () => {
    const tip = (name: string) => {
      const spec = EXAMPLES.flatMap((g) => g.examples).find((e) => e.name === name)!.spec;
      const out = new Quaternion();
      gazeInto(out, new Pattern(spec), 0, 0);
      return out.x;
    };
    expect(tip('Five ball cascade')).toBeGreaterThan(0.05);
    expect(tip('Cascade')).toBeLessThan(-0.02);
  });
});
