import { describe, expect, it } from 'vitest';
import { countCollisions, createHandPose, createPropPose, DEFAULT_SPEC, fitFlourish, FLOURISHES, Pattern } from '../src/core';
import { parseHandPaths } from '../src/core/handPath';
import { distance, dot } from '../src/core/vec3';

const club = { ...DEFAULT_SPEC, beat: 0.28, props: ['club' as const] };
const poseAt = (pattern: Pattern, prop: number, time: number) => {
  const pose = createPropPose();
  pattern.sampleProp(pose, prop, time);
  return pose;
};

describe.each(Object.entries(FLOURISHES))('%s', (_, flourish) => {
  it('points clubs the way the path says, on both sides', () => {
    const pattern = new Pattern({ ...club, siteswap: '3', ...flourish });
    const { aims } = parseHandPaths(flourish.path)[0][0];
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

  it.each(['3', '4', '5', '53'])('never touches another club in %s, or jumps', (siteswap) => {
    const pattern = new Pattern({ ...club, siteswap, ...fitFlourish(flourish, siteswap) });
    expect(countCollisions(pattern)).toBe(0);
    const step = 1 / 2000;
    for (let t = 0; t < pattern.loop; t += step) {
      const [a, b] = [poseAt(pattern, 0, t), poseAt(pattern, 0, t + step)];
      expect(distance(a.axis, b.axis)).toBeLessThan(0.03);
      expect(distance(a.position, b.position)).toBeLessThan(0.01);
    }
  });

  it('turns a club that stays in the hand, along with the hand', () => {
    const pattern = new Pattern({ ...club, siteswap: '2', ...flourish });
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

it('chops over the club that the other hand throws, from out to the side', () => {
  const pattern = new Pattern({ ...club, siteswap: '3', ...FLOURISHES.chops });
  const { beat, dwell, period } = { ...pattern.spec, period: pattern.period };
  const hand = createHandPose();
  /** Which prop a hand has hold of. */
  const heldBy = (side: 'left' | 'right', time: number) => {
    pattern.sampleHand(hand, 0, side, time);
    return pattern.props.findIndex((_, p) => Math.abs(distance(poseAt(pattern, p, time).position, hand.position) - 0.17) < 1e-6);
  };
  const chopped = heldBy('right', period + 0.1 * beat);
  const thrown = heldBy('left', period + (dwell - 1.05) * beat);
  // It is already pointing out as it lands, and nearly level.
  const landing = poseAt(pattern, chopped, period).axis;
  expect(landing.x).toBeGreaterThan(0.9);
  expect(Math.abs(landing.y)).toBeLessThan(0.4);
  const passes: number[] = [];
  let side = 1;
  for (let t = 0; t < dwell * beat; t += 0.002) {
    const [a, b] = [poseAt(pattern, chopped, period + t), poseAt(pattern, thrown, period + t)];
    if (t < (dwell - 1) * beat || Math.sign(a.position.x - b.position.x) === side) continue;
    side = -side;
    passes.push(a.position.y - b.position.y);
  }
  expect(passes).toHaveLength(1);
  expect(passes[0]).toBeGreaterThan(0.2);
});

// Side swings go out before they come in.
it.each(Object.entries(FLOURISHES).filter(([name]) => name !== 'side swings'))('carries %s one way, without coming back', (_, flourish) => {
  const pattern = new Pattern({ ...club, siteswap: '3', ...flourish });
  const hand = createHandPose();
  const end = pattern.spec.dwell * pattern.spec.beat;
  let furthest = Infinity;
  for (let t = 0; t <= end; t += 0.002) {
    pattern.sampleHand(hand, 0, 'right', t);
    // Hands give a little with a catch.
    expect(hand.position.x).toBeLessThan(furthest + 0.01);
    furthest = Math.min(furthest, hand.position.x);
  }
  // It is caught ready for the trick, and thrown from it.
  const { aims } = parseHandPaths(flourish.path)[0][0];
  expect(aims[0]).toBeDefined();
  expect(aims.at(-1)).toBeDefined();
});

it('leaves low throws alone if there is no time for more', () => {
  const { chops, fans } = FLOURISHES;
  expect(fitFlourish(chops, '501').path).toBe(`${chops.path}.(30)(10)`);
  expect(fitFlourish(chops, '53')).toEqual(chops);
  expect(fitFlourish(fans, '51')).toEqual(fans);
});
