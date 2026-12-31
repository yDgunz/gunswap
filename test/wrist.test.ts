import { Bone, MeshBasicMaterial, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SPEC, fitFlourish, FLOURISHES, Pattern, type PatternSpec, type PropKind } from '../src/core';
import { EXAMPLES } from '../src/library/examples';
import { Figure } from '../src/render/figure';
import { armBone } from '../src/render/rig';

/** The most that either hand bends from the line of its forearm, in degrees. */
function furthestBend(spec: PatternSpec): number {
  const pattern = new Pattern(spec);
  const figure = new Figure(pattern, 0, new MeshBasicMaterial());
  const bones = (figure as unknown as { bones: Bone[] }).bones;
  const [points, arm] = [new Vector3(), new Vector3()];
  let furthest = 0;
  for (let i = 0; i < 300; i++) {
    figure.update((pattern.period * i) / 300);
    for (const side of [-1, 1] as const) {
      const hand = bones[armBone(side, 'hand')];
      points.set(0, 0, -1).applyQuaternion(hand.quaternion);
      arm.copy(hand.position).sub(bones[armBone(side, 'below')].position);
      furthest = Math.max(furthest, points.angleTo(arm));
    }
  }
  return (furthest * 180) / Math.PI;
}

describe('wrists', () => {
  const limits: [PropKind, number][] = [['ball', 37], ['club', 30], ['ring', 50]];
  it.each(limits.flatMap(([kind, limit]) => ['3', '5', '7', '531', '441', '51'].map((s) => [kind, s, limit] as const)))(
    'stay easy with a %s in %s',
    (kind, siteswap, limit) => {
      expect(furthestBend({ ...DEFAULT_SPEC, siteswap, props: [kind] })).toBeLessThan(limit);
    },
  );

  it.each(Object.entries(FLOURISHES).flatMap(([name, flourish]) => ['3', '4', '5', '53'].map((s) => [name, s, flourish] as const)))(
    'stay easy in %s with %s',
    (_, siteswap, flourish) => {
      expect(furthestBend({ ...DEFAULT_SPEC, siteswap, ...fitFlourish(flourish, siteswap), beat: 0.28, props: ['club'] })).toBeLessThan(55);
    },
  );

  it.each(EXAMPLES.flatMap((g) => g.examples).map((e) => [e.name, e.spec] as const))('never bend too far in %s', (_, spec) => {
    expect(furthestBend(spec)).toBeLessThan(75);
  });

  it.each(EXAMPLES.flatMap((g) => g.examples).map((e) => [e.name, e.spec] as const))('never flip over in %s', (_, spec) => {
    const pattern = new Pattern(spec);
    const figure = new Figure(pattern, 0, new MeshBasicMaterial());
    const hands = ([-1, 1] as const).map((side) => (figure as unknown as { bones: Bone[] }).bones[armBone(side, 'hand')]);
    const last = hands.map(() => new Quaternion());
    let fastest = 0;
    for (let i = 0; i <= Math.min(3000, pattern.period * 600); i++) {
      figure.update(i / 600);
      hands.forEach((hand, k) => {
        if (i) fastest = Math.max(fastest, last[k].angleTo(hand.quaternion));
        last[k].copy(hand.quaternion);
      });
    }
    expect((fastest * 180) / Math.PI).toBeLessThan(10);
  });

  it.each([['ball', '3'], ['club', '3'], ['ring', '3'], ['club', '4'], ['ring', '5']] as const)('turn without jolts, with a %s in %s', (kind, siteswap) => {
    const figure = new Figure(new Pattern({ ...DEFAULT_SPEC, siteswap, props: [kind] }), 0, new MeshBasicMaterial());
    const hand = (figure as unknown as { bones: Bone[] }).bones[armBone(1, 'hand')];
    const dt = 1 / 240;
    const last = new Quaternion();
    const [rate, before] = [new Vector3(), new Vector3()];
    let worst = 0;
    for (let i = 0; i < 500; i++) {
      figure.update(i * dt);
      const { x, y, z, w } = last.conjugate().premultiply(hand.quaternion);
      rate.set(x, y, z).multiplyScalar((w < 0 ? -2 : 2) / dt);
      if (i > 1) worst = Math.max(worst, rate.distanceTo(before) / dt);
      before.copy(rate);
      last.copy(hand.quaternion);
    }
    // In radians per second, per second. Stopping dead after a throw would be over 1300.
    expect(worst).toBeLessThan(1000);
  });
});
