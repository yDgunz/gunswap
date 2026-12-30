import { describe, expect, it } from 'vitest';
import {
  composeAct, countCollisions, createHandPose, createPropPose, DEFAULT_SPEC, labelProps, Pattern, type RandomOptions,
} from '../src/core';

/** A repeatable stand-in for Math.random. */
function seeded(seed: number): () => number {
  let state = seed + 1;
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
}

const pattern = (siteswap: string) => new Pattern({ ...DEFAULT_SPEC, siteswap });

const presentAt = (p: Pattern, time: number) => {
  const pose = createPropPose();
  return p.props.flatMap((_, i) => {
    p.sampleProp(pose, i, time);
    return pose.presence === 1 ? [{ i, ...pose.position }] : [];
  });
};

describe('props that come and go', () => {
  // A ball drops in to go from 3 to 4, and another leaves again.
  const changing = pattern('333333333333 4444I 4444444444444445O 33333333');

  it('changes how many props there are', () => {
    const { beat } = changing.spec;
    expect(presentAt(changing, 9 * beat)).toHaveLength(3);
    expect(presentAt(changing, 25 * beat)).toHaveLength(4);
  });

  it('moves everything smoothly', () => {
    const pose = createPropPose();
    const step = 0.002;
    changing.props.forEach((_, i) => {
      let before = { x: 0, y: 0, z: 0, seen: false };
      for (let t = 0; t < changing.loop; t += step) {
        changing.sampleProp(pose, i, t);
        const { x, y, z } = pose.position;
        const seen = pose.presence > 0;
        if (seen && before.seen)
          expect(Math.hypot(x - before.x, y - before.y, z - before.z)).toBeLessThan(0.03);
        before = { x, y, z, seen };
      }
    });
  });

  it.each([
    ['3333O', 'have to match'],
    ['30I', 'empty hand'],
  ])('explains what is wrong with %s', (siteswap, message) => {
    expect(() => pattern(siteswap)).toThrow(message);
  });
});

describe('routines', () => {
  const choices: RandomOptions[] = [
    {},
    { mode: 'passing' },
    ...(['ball', 'bounce', 'club', 'ring'] as const).flatMap((style) =>
      [undefined, 3, 4, 5, 6, 7, 8].map((props) => ({ style, props })),
    ),
  ];

  it.each(choices)('performs with %o', (options) => {
    const random = seeded(options.props ?? 1);
    const acts = [1, 2, 3].map(() => composeAct(options, random, 1));
    const patterns = acts.map((act) => new Pattern(act.spec));
    patterns.forEach((p, i) => {
      expect(p.isRoutine).toBe(true);
      expect(p.schedule.period % 2).toBe(0);
      expect(p.spec.siteswap).toMatch(/O/);
      expect(p.spec.siteswap).toMatch(/I/);
      expect(acts[i].captions.length).toBeGreaterThan(5);
      if (options.style === 'bounce') expect(p.spec.siteswap).toContain('B');
      if (options.mode === 'passing') expect(p.jugglerCount).toBe(2);
    });
    // Each act can take over from the one before, along with the light it left behind.
    for (const [a, b] of [[0, 1], [1, 2]]) {
      const [from, to] = [patterns[a], patterns[b]];
      const start = acts[b].handover * to.spec.beat;
      const labels = labelProps({ pattern: to, time: start }, { pattern: from, time: from.period + start });
      expect(new Set(labels).size).toBe(to.props.length);
      const hands = [createHandPose(), createHandPose()];
      const props = [createPropPose(), createPropPose()];
      for (let t = start - 1; t < start + 0.3; t += 0.05) {
        for (const side of ['left', 'right'] as const) {
          from.sampleHand(hands[0], 0, side, from.period + t);
          to.sampleHand(hands[1], 0, side, t);
          expect(hands[1].position.x).toBeCloseTo(hands[0].position.x, 3);
          expect(hands[1].position.y).toBeCloseTo(hands[0].position.y, 3);
        }
        for (const { i } of presentAt(to, t)) {
          from.sampleProp(props[0], labels[i], from.period + t);
          to.sampleProp(props[1], i, t);
          expect(props[1].position.y).toBeCloseTo(props[0].position.y, 3);
          expect(props[1].axis.y).toBeCloseTo(props[0].axis.y, 2);
        }
      }
    }
  });

  it('seldom lets three props touch', () => {
    const random = seeded(9);
    for (let i = 0; i < 5; i++) expect(countCollisions(new Pattern(composeAct({}, random).spec))).toBeLessThan(25);
  });
});
