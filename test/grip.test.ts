import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { createHandPose, DEFAULT_SPEC, Pattern } from '../src/core';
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
    const angle = (digit: number, grip: number, handle: number) => {
      const joints: [Quaternion, Quaternion] = [new Quaternion(), new Quaternion()];
      bend(joints, digit, 1, grip, handle);
// How far the tip has turned from pointing ahead towards pointing back over the palm.
      const tip = new Vector3(0, 0, -1).applyQuaternion(joints[1]).applyQuaternion(joints[0]);
      return Math.atan2(tip.y, -tip.z);
    };
    DIGITS.slice(0, 4).forEach((_, digit) => {
      for (const handle of [0, 1]) {
        const closed = angle(digit, 1, handle);
        // Past straight back is further, not less.
        expect(closed < -1 ? closed + 2 * Math.PI : closed).toBeGreaterThan(angle(digit, 0, handle));
        expect(angle(digit, 0, handle)).toBeGreaterThan(angle(digit, -1, handle));
      }
    });
  });
});
