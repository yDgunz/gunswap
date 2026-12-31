import { describe, expect, it } from 'vitest';
import {
  againstChest, armClearance, BODY, createHandPose, Pattern, postureInto, solveArm, UPRIGHT, type Side, type Vec3,
} from '../src/core';
import { add, distance, sub, vec } from '../src/core/vec3';
import { EXAMPLES } from '../src/library/examples';

const SIDES: [Side, number][] = [['left', -1], ['right', 1]];

describe('solveArm', () => {
  it('keeps the bones their own length', () => {
    const wrist = vec(0.3, 1.05, 0);
    const { shoulder, elbow, stretch } = solveArm(wrist, 1);
    expect(stretch).toBe(1);
    expect(distance(shoulder, elbow)).toBeCloseTo(BODY.upperArm, 6);
    expect(distance(elbow, wrist)).toBeCloseTo(BODY.forearm, 6);
  });

  it('treats both arms alike', () => {
    const right = solveArm(vec(-0.2, 1, 0), 1).elbow;
    const left = solveArm(vec(0.2, 1, 0), -1).elbow;
    expect(left.x).toBeCloseTo(-right.x, 9);
    expect(left.y).toBeCloseTo(right.y, 9);
  });

  it.each(EXAMPLES.flatMap((g) => g.examples).map((e) => [e.name, e.spec] as const))(
    'keeps arms out of the body, and smooth, in %s',
    (_, spec) => {
      const pattern = new Pattern(spec);
      const hand = createHandPose();
      const posture = { ...UPRIGHT };
      const inChest = (p: Vec3) => add(BODY.lumbar, againstChest(sub(p, BODY.lumbar), posture));
      const dt = 0.002;
      let [worst, fastest, longest] = [Infinity, 0, 1];
      for (const [side, sign] of SIDES) {
        let last;
        for (let t = 0; t < pattern.period; t += dt) {
          pattern.sampleHand(hand, 0, side, t);
          const wrist = pattern.frames[0].local(hand.position);
          const { shoulder, elbow, stretch } = solveArm(wrist, sign, postureInto(posture, pattern, 0, t));
          worst = Math.min(worst, armClearance(inChest(shoulder), inChest(elbow), inChest(wrist)));
          longest = Math.max(longest, stretch);
          if (last) fastest = Math.max(fastest, distance(last, elbow) / dt);
          last = elbow;
        }
      }
      expect({ clear: worst > 0, smooth: fastest < 12, inReach: longest < 1.2 }, `${worst} ${fastest} ${longest}`)
        .toEqual({ clear: true, smooth: true, inReach: true });
    },
  );
});
