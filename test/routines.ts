import { expect, it } from 'vitest';
import {
  composeAct, createHandPose, createPropPose, findCollisions, labelProps, Pattern, prelude, type RandomOptions,
} from '../src/core';

/** A repeatable stand-in for Math.random. */
export function seeded(seed: number): () => number {
  let state = seed + 1;
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
}

export const presentAt = (p: Pattern, time: number) => {
  const pose = createPropPose();
  return p.props.flatMap((_, i) => {
    p.sampleProp(pose, i, time);
    return pose.presence === 1 ? [{ i, ...pose.position }] : [];
  });
};

/** Composes acts, and checks that nothing touches and that each can take over from the one before. */
export function testRoutines(choices: RandomOptions[]): void {
  it.each(choices)('performs with %o', { timeout: 60_000 }, (options) => {
    const random = seeded(options.props ?? 1);
    const acts = [prelude(options), composeAct(options, random), composeAct(options, random)];
    const patterns = acts.map((act) => new Pattern(act.spec));
    patterns.slice(1).forEach((p, i) => {
      expect(findCollisions(p)).toEqual([]);
      expect(p.isRoutine).toBe(true);
      expect(p.schedule.period % 2).toBe(0);
      expect(p.spec.siteswap).toMatch(/O/);
      expect(p.spec.siteswap).toMatch(/I/);
      expect(acts[i + 1].captions.length).toBeGreaterThan(5);
      if (options.style === 'bounce') expect(p.spec.siteswap).toContain('B');
      if (options.mode === 'passing') expect(p.jugglerCount).toBe(2);
    });
    // Each act can take over from the one before, along with the light it left behind.
    for (const [a, b] of [[0, 1], [1, 2]]) {
      const [from, to] = [patterns[a], patterns[b]];
      const lap = (acts[a].every ?? from.schedule.period) * from.spec.beat;
      const start = acts[b].handover * to.spec.beat;
      const labels = labelProps({ pattern: to, time: start }, { pattern: from, time: lap + start });
      expect(new Set(labels).size).toBe(to.props.length);
      const hands = [createHandPose(), createHandPose()];
      const props = [createPropPose(), createPropPose()];
      for (let t = start - 1; t < start + 0.3; t += 0.05) {
        for (const side of ['left', 'right'] as const) {
          from.sampleHand(hands[0], 0, side, lap + t);
          to.sampleHand(hands[1], 0, side, t);
          expect(hands[1].position.x).toBeCloseTo(hands[0].position.x, 3);
          expect(hands[1].position.y).toBeCloseTo(hands[0].position.y, 3);
        }
        for (const { i } of presentAt(to, t)) {
          from.sampleProp(props[0], labels[i], lap + t);
          to.sampleProp(props[1], i, t);
          expect(props[1].position.y).toBeCloseTo(props[0].position.y, 3);
          expect(props[1].axis.y).toBeCloseTo(props[0].axis.y, 2);
        }
      }
    }
  });
}

/** Every number of props, for one style. */
export const allCounts = (style: RandomOptions['style']): RandomOptions[] =>
  [undefined, 3, 4, 5, 6, 7, 8].map((props) => ({ style, props }));
