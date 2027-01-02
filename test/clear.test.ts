import { MeshBasicMaterial, Vector3, type Bone } from 'three';
import { describe, expect, it } from 'vitest';
import { againstChest, BODY, createHandPose, createPropPose, DEFAULT_SPEC, Pattern, postureInto, torsoDistance, UPRIGHT } from '../src/core';
import { add, addScaled, distance, sub, type Vec3 } from '../src/core/vec3';
import { EXAMPLES } from '../src/library/examples';
import { Figure } from '../src/render/figure';
import { armBone, fingerBone } from '../src/render/rig';

const BALL = 0.036;
const SIDES = ['right', 'left'] as const;
/** The thinnest parts of a forearm and an upper arm, in metres. */
const FOREARM = 0.02;
const UPPER_ARM = 0.03;
/** Half the thickness of a palm and a finger. */
const PALM = 0.012;
const FINGER = 0.007;

/** How far a point is from the line between two others. */
function fromLine(p: Vec3, a: Vec3, b: Vec3): number {
  const along = sub(b, a);
  const u = ((p.x - a.x) * along.x + (p.y - a.y) * along.y + (p.z - a.z) * along.z) / distance(a, b) ** 2;
  return distance(p, addScaled(a, along, Math.min(1, Math.max(0, u))));
}

describe('nothing goes through a juggler', () => {
  it.each(EXAMPLES.flatMap((g) => g.examples).map((e) => [e.name, e.spec] as const))('in %s', (_, spec) => {
    const pattern = new Pattern(spec);
    const figures = pattern.frames.map((_, j) => new Figure(pattern, j, new MeshBasicMaterial()));
    const [prop, hand] = [createPropPose(), createHandPose()];
    let [arm, palm, body, crossed] = [Infinity, Infinity, Infinity, Infinity];
    for (let t = 0; t < Math.min(6, pattern.period); t += 1 / 60) {
      figures.forEach((figure, j) => {
        figure.update(t);
        const frame = pattern.frames[j];
        const posture = postureInto({ ...UPRIGHT }, pattern, j, t);
        const arms = SIDES.map((name) => {
          const side = name === 'right' ? 1 : -1;
          const { bones } = figure as unknown as { bones: Bone[] };
          const at = (part: 'upper' | 'below' | 'hand'): Vector3 => bones[armBone(side, part)].position;
          const grip = bones[armBone(side, 'hand')];
          const knuckles = new Vector3(0, 0, -0.075).applyQuaternion(grip.quaternion).add(grip.position);
          const joints = [0, 1, 2, 3, 4].map((digit) => [0, 1, 2].map((n) => bones[fingerBone(side, digit, n)].position));
          pattern.sampleHand(hand, j, name, t);
          return { shoulder: at('upper'), elbow: at('below'), wrist: at('hand'), hand: frame.local(hand.position), knuckles, joints };
        });
        for (let i = 0; i <= 8; i++) {
          const p = addScaled(arms[0].elbow, sub(arms[0].wrist, arms[0].elbow), i / 8);
          crossed = Math.min(crossed, fromLine(p, arms[1].elbow, arms[1].wrist));
        }
        pattern.props.forEach(({ kind }, i) => {
          pattern.sampleProp(prop, i, t);
          if (kind !== 'ball' || prop.presence < 0.5) return;
          const p = frame.local(prop.position);
          const chest = add(BODY.lumbar, againstChest(sub(p, BODY.lumbar), posture));
          body = Math.min(body, torsoDistance(chest.x, chest.y, chest.z) - BALL);
          for (const { shoulder, elbow, wrist, hand, knuckles, joints } of arms) {
            if (prop.loose === 1 && distance(p, wrist) < 0.2) {
              palm = Math.min(palm, fromLine(p, wrist, knuckles) - PALM - BALL);
              for (const [a, b, c] of joints) palm = Math.min(palm, fromLine(p, a, b) - FINGER - BALL, fromLine(p, b, c) - FINGER - BALL);
            }
            if (distance(p, hand) < 0.09) continue;
            arm = Math.min(arm, fromLine(p, elbow, wrist) - FOREARM - BALL, fromLine(p, shoulder, elbow) - UPPER_ARM - BALL);
          }
        });
      });
    }
    expect(arm).toBeGreaterThan(-0.002);
    // Skin gives a little.
    expect(palm).toBeGreaterThan(-0.008);
    expect(body).toBeGreaterThan(0);
    expect(crossed).toBeGreaterThan(2 * FOREARM);
  });
});

it('claws from above all the way from catch to throw', () => {
  const pattern = new Pattern({ ...DEFAULT_SPEC, siteswap: '3C{C}T{C}' });
  const hand = createHandPose();
  for (let t = 0; t < pattern.period; t += 0.01)
    for (const side of SIDES) {
      pattern.sampleHand(hand, 0, side, t);
      expect(hand.palm.y).toBeLessThan(-0.99);
    }
  // Fingers point up to throw, and ahead while the ball is held.
  const { beat, dwell } = pattern.spec;
  pattern.sampleHand(hand, 0, 'right', dwell * beat);
  expect(hand.fingers.y).toBeGreaterThan(0.9);
  pattern.sampleHand(hand, 0, 'right', (dwell * beat) / 2);
  expect(hand.fingers.y).toBeLessThan(0.1);
});
