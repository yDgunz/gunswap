import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { createHandPose, createPropPose, DEFAULT_SPEC, Pattern, type PropKind } from '../src/core';
import { bend } from '../src/render/grip';
import { DIGITS } from '../src/render/sculpt';

describe('grip', () => {
  const pattern = new Pattern({ ...DEFAULT_SPEC, siteswap: '3' });
  const grips = Array.from({ length: 600 }, (_, i) => {
    const hand = createHandPose();
    pattern.sampleHand(hand, 0, 'right', (pattern.period * i) / 600);
    return hand.grip;
  });

  it('closes around a prop, and opens wide to throw it', () => {
    expect(Math.max(...grips)).toBeCloseTo(1, 3);
    expect(Math.min(...grips)).toBeCloseTo(-1, 3);
  });

  it('never jumps', () => {
    const jumps = grips.map((g, i) => Math.abs(g - grips[(i + 1) % grips.length]));
    expect(Math.max(...jumps)).toBeLessThan((pattern.period / 600) * 40);
  });

  it('keeps hold of what is never thrown', () => {
    const still = new Pattern({ ...DEFAULT_SPEC, siteswap: '2' });
    const hand = createHandPose();
    for (let i = 0; i < 20; i++) {
      still.sampleHand(hand, 0, 'right', (still.period * i) / 20);
      expect(hand.grip).toBe(1);
    }
  });

  it('bends every finger further the more it closes', () => {
    /** How far the tip has turned from pointing ahead towards pointing back over the palm. */
    const angle = (digit: number, grip: number, kind: PropKind) => {
      const joints = [0, 1, 2].map(() => ({ quaternion: new Quaternion() }));
      bend(joints, digit, 1, { ...createHandPose(), grip, kind, nextKind: kind });
      const tip = new Vector3(0, 0, -1);
      for (const { quaternion } of joints.reverse()) tip.applyQuaternion(quaternion);
      const turned = Math.atan2(tip.y, -tip.z);
      // Past straight back is further, not less.
      return turned < -1 ? turned + 2 * Math.PI : turned;
    };
    DIGITS.slice(0, 4).forEach((_, digit) => {
      for (const kind of ['ball', 'club'] as const) {
        expect(angle(digit, 1, kind)).toBeGreaterThan(angle(digit, 0, kind));
        expect(angle(digit, 0, kind)).toBeGreaterThan(angle(digit, -1, kind));
      }
    });
  });

  it('leans with a club from catch to throw, and is ready for the next', () => {
    const clubs = new Pattern({ ...DEFAULT_SPEC, siteswap: '3', props: ['club'] });
    const hand = createHandPose();
    const before = createHandPose();
    const prop = createPropPose();
    for (let i = 0; i <= 600; i++) {
      const time = (clubs.period * i) / 600;
      clubs.sampleHand(hand, 0, 'right', time);
      if (i > 0) expect(Math.hypot(hand.lean.x - before.lean.x, hand.lean.y - before.lean.y, hand.lean.z - before.lean.z)).toBeLessThan(0.1);
      Object.assign(before.lean, hand.lean);
      if (hand.grip < 1) continue;
      const apart = clubs.props.map((_, n) => {
        clubs.sampleProp(prop, n, time);
        return Math.hypot(prop.axis.x - hand.lean.x, prop.axis.y - hand.lean.y, prop.axis.z - hand.lean.z);
      });
      expect(Math.min(...apart)).toBeLessThan(1e-6);
    }
  });
});
