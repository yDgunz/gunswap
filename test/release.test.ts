import { describe, expect, it } from 'vitest';
import { createHandPose, createPropPose, DEFAULT_SPEC, FLOURISHES, Pattern, SURFACE_PRESETS, type PatternSpec, type PropKind, type Vec3 } from '../src/core';

/** Speed of something either side of a moment. */
function speeds(sample: (time: number) => Vec3, time: number): [Vec3, Vec3] {
  const step = 1e-4;
  const between = (from: number) => {
    const [a, b] = [sample(from), sample(from + step)];
    return { x: (b.x - a.x) / step, y: (b.y - a.y) / step, z: (b.z - a.z) / step };
  };
  return [between(time - step * 1.5), between(time + step * 0.5)];
}
const apart = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

describe('letting go', () => {
  const cases: [string, Partial<PatternSpec>][] = (['ball', 'club', 'ring'] as PropKind[]).flatMap((kind) =>
    ['3', '531', '441', '7', '(4,2x)(2x,4)'].map((siteswap): [string, Partial<PatternSpec>] => [`${siteswap} with a ${kind}`, { siteswap, props: [kind] }]),
  );
  cases.push(['chops', { siteswap: '3', props: ['club'], ...FLOURISHES.chops }]);
  cases.push(['a bounce', { siteswap: '5B', surfaces: SURFACE_PRESETS.floor }]);

  it.each(cases)('happens at the speed of the throw: %s', (_, spec) => {
    const pattern = new Pattern({ ...DEFAULT_SPEC, ...spec });
    const { beat } = pattern.spec;
    const prop = createPropPose();
    const hand = createHandPose();
    let releases = 0;
    pattern.props.forEach(({ kind }, i) => {
      const propAt = (time: number) => (pattern.sampleProp(prop, i, time), { ...prop.position });
      for (const side of ['left', 'right'] as const) {
        const grip = (time: number) => (pattern.sampleHand(hand, 0, side, time), hand);
        const handAt = (time: number) => ({ ...grip(time).position });
        // A hand that was touching the prop, and a moment later isn't.
        const reach = kind === 'ball' ? 0 : kind === 'club' ? 0.17 : 0.145;
        const isHeld = (time: number) => Math.abs(apart(propAt(time), handAt(time)) - reach) < 1e-9;
        const step = beat / 60;
        for (let time = pattern.period; time < pattern.period * 2; time += step) {
          if (!isHeld(time) || isHeld(time + step)) continue;
          let [from, to] = [time, time + step];
          for (let n = 0; n < 30; n++) {
            const middle = (from + to) / 2;
            if (isHeld(middle)) from = middle;
            else to = middle;
          }
          releases++;
          const [before, after] = speeds(propAt, from);
          expect(apart(before, after)).toBeLessThan(0.05);
          if (kind === 'ball') expect(apart(speeds(handAt, from)[0], after)).toBeLessThan(0.05);
        }
      }
    });
    expect(releases).toBeGreaterThan(0);
  });
});
