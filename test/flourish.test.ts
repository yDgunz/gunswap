import { describe, expect, it } from 'vitest';
import { countCollisions, createHandPose, createPropPose, DEFAULT_SPEC, FLOURISHES, Pattern } from '../src/core';
import { parseHandPaths } from '../src/core/handPath';
import { distance, dot } from '../src/core/vec3';

const club = { ...DEFAULT_SPEC, beat: 0.28, props: ['club' as const] };
const poseAt = (pattern: Pattern, prop: number, time: number) => {
  const pose = createPropPose();
  pattern.sampleProp(pose, prop, time);
  return pose;
};

describe.each(Object.entries(FLOURISHES))('%s', (_, path) => {
  it('points clubs the way the path says, on both sides', () => {
    const pattern = new Pattern({ ...club, siteswap: '3', path });
    const { aims } = parseHandPaths(path)[0][0];
    const { beat, dwell } = pattern.spec;
    // The right hand catches on beat 0 and the left on beat 1.
    for (const [start, side] of [[0, 1], [1, -1]]) {
      aims.forEach((aim, i) => {
        if (!aim) return;
        const time = pattern.period + (start + (dwell * i) / (aims.length - 1)) * beat;
        const best = Math.max(...pattern.props.map((_, p) => dot(poseAt(pattern, p, time).axis, { ...aim, x: aim.x * side })));
        expect(best).toBeCloseTo(1, 6);
      });
    }
  });

  it.each(['3', '4', '5', '441', '531'])('never touches another club in %s, or jumps', (siteswap) => {
    const pattern = new Pattern({ ...club, siteswap, path });
    expect(countCollisions(pattern)).toBe(0);
    const step = 1 / 2000;
    for (let t = 0; t < pattern.loop; t += step) {
      const [a, b] = [poseAt(pattern, 0, t), poseAt(pattern, 0, t + step)];
      expect(distance(a.axis, b.axis)).toBeLessThan(0.03);
      expect(distance(a.position, b.position)).toBeLessThan(0.01);
    }
  });

  it('turns a club that stays in the hand, along with the hand', () => {
    const pattern = new Pattern({ ...club, siteswap: '2', path });
    const hand = createHandPose();
    let least = 1;
    for (let t = 0; t < pattern.period; t += 0.01) {
      pattern.sampleHand(hand, 0, 'right', t);
      const held = pattern.props.map((_, p) => poseAt(pattern, p, t)).find((p) => Math.abs(distance(p.position, hand.position) - 0.17) < 1e-6)!;
      expect(distance(held.axis, hand.lean)).toBeLessThan(0.02);
      least = Math.min(least, dot(held.axis, poseAt(pattern, 0, 0).axis));
    }
    expect(least).toBeLessThan(0.9);
  });
});
