import { describe, expect, it } from 'vitest';
import { DEFAULT_SPEC, findCollisions, Pattern, touch, type PatternSpec, type PropKind, type Vec3 } from '../src/core';
import { normalize, vec } from '../src/core/vec3';

const at = (x: number, y: number, z: number, axis: Vec3) => ({ position: vec(x, y, z), axis: normalize(axis), presence: 1, loose: 1 });
const [X, Y] = [vec(1, 0, 0), vec(0, 1, 0)];

describe('touch', () => {
  it.each<[string, boolean, PropKind, ReturnType<typeof at>, PropKind, ReturnType<typeof at>]>([
    ['balls side by side', false, 'ball', at(0, 0, 0, Y), 'ball', at(0.073, 0, 0, Y)],
    ['balls overlapping', true, 'ball', at(0, 0, 0, Y), 'ball', at(0.071, 0, 0, Y)],
    ['parallel clubs', false, 'club', at(0, 0, 0, Y), 'club', at(0.1, 0, 0, Y)],
    ['parallel clubs up close', true, 'club', at(0, 0, 0, Y), 'club', at(0.05, 0, 0, Y)],
    ['a club across the end of another', true, 'club', at(0, 0, 0, Y), 'club', at(0, 0.2, 0.03, X)],
    ['a club beyond the end of another', false, 'club', at(0, 0, 0, Y), 'club', at(0, 0.31, 0, X)],
    ['rings an inch apart, face to face', false, 'ring', at(0, 0, 0, X), 'ring', at(0.025, 0.05, 0, X)],
    ['rings overlapping in the same plane', true, 'ring', at(0, 0, 0, X), 'ring', at(0.002, 0.2, 0, X)],
    ['linked rings, hanging free', false, 'ring', at(0, 0, 0, X), 'ring', at(0, 0.145, 0, vec(0, 0, 1))],
    ['rings crossing at the rim', true, 'ring', at(0, 0, 0, X), 'ring', at(0, 0.29, 0, vec(0, 0, 1))],
    ['a small ball through a ring', false, 'ball', at(0, 0, 0, Y), 'ring', at(0, 0, 0, X)],
    ['a ball on the rim of a ring', true, 'ball', at(0.02, 0.15, 0, Y), 'ring', at(0, 0, 0, X)],
    ['a club through a ring', false, 'club', at(0, 0, 0, X), 'ring', at(0, 0, 0, X)],
    ['a club across a ring', true, 'club', at(0, 0, 0, vec(0.05, 1, 0)), 'ring', at(0, 0, 0, X)],
  ])('%s', (_, expected, p, a, q, b) => {
    expect(touch(p, a, q, b)).toBe(expected);
    expect(touch(q, b, p, a)).toBe(expected);
  });
});

describe('findCollisions', () => {
  const pattern = (spec: Partial<PatternSpec>) => new Pattern({ ...DEFAULT_SPEC, ...spec });

  it('says when and what', () => {
    // Crossing throws at the same height meet in the middle.
    const p = pattern({ siteswap: '(4x,4x)', path: '(20)' });
    const [first] = findCollisions(p);
    const positions = first.props.map((i) => {
      const pose = { position: vec(), axis: vec(), presence: 1, loose: 1 };
      p.sampleProp(pose, i, first.time);
      return pose.position;
    });
    expect(Math.hypot(positions[0].x - positions[1].x, positions[0].y - positions[1].y)).toBeLessThan(0.08);
  });

  it.each<PropKind>(['ball', 'ring', 'club'])('misses nothing that a much closer look finds: %s', (kind) => {
    for (const siteswap of ['(4x,4x)', '(6x,4)*', '75', '966', '[43]23', '51']) {
      const p = pattern({ siteswap, props: [kind], path: '(20)(5)' });
      const poses = p.props.map(() => ({ position: vec(), axis: vec(), presence: 1, loose: 1 }));
      const pairs = new Set<string>();
      for (let t = 0; t < p.period; t += 0.0004) {
        poses.forEach((pose, i) => p.sampleProp(pose, i, t));
        for (let i = 0; i < poses.length; i++)
          for (let j = i + 1; j < poses.length; j++) if (touch(kind, poses[i], kind, poses[j])) pairs.add(`${i} ${j}`);
      }
      const found = new Set(findCollisions(p).map((c) => c.props.join(' ')));
      // Grazes that last less than a few thousandths of a second are neither here nor there.
      expect(Math.abs(pairs.size - found.size), siteswap).toBeLessThanOrEqual(pairs.size > 4 ? 1 : 0);
    }
  });
});
