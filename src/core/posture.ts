import { BODY, type Posture } from './body';
import { createHandPose, type Pattern } from './pattern';
import { vec } from './vec3';

/** Bodies follow what the hands do over this long either side of now, in seconds, from this many moments. */
const REACH = 0.32;
const MOMENTS = 7;
/** Where hands are most of the time, which has the ribcage straight. */
const HOME = vec(0, BODY.handHeight - 0.04, 0);
/** How far the ribcage turns, leans and arches for each metre that hands go, and at most. In radians. */
const TURN = { rate: 0.55, most: 0.2 };
const LEAN = { rate: 0.35, most: 0.09 };
const ARCH = { rate: 0.3, most: 0.08 };

const hand = createHandPose();
const within = (angle: number, most: number): number => most * Math.tanh(angle / most);

/**
 * How a juggler's ribcage follows their hands: round towards the one that reaches further forward, over towards the side
 * that they are both on, and back as they go up. It is calm, and worked out afresh, so any time can be asked for.
 */
export function postureInto(out: Posture, pattern: Pattern, juggler: number, time: number): Posture {
  const frame = pattern.frames[juggler];
  // How far ahead the right hand is of the left, and where the middle of them is.
  let [ahead, aside, above, total] = [0, 0, 0, 0];
  for (let i = 0; i < MOMENTS; i++) {
    const u = (2 * (i + 0.5)) / MOMENTS - 1;
    const weight = (1 - u * u) ** 2;
    total += weight;
    for (const side of ['left', 'right'] as const) {
      pattern.sampleHand(hand, juggler, side, time + u * REACH);
      const { x, y, z } = frame.local(hand.position);
      ahead += (side === 'left' ? z : -z) * weight;
      aside += (x - HOME.x) * weight * 0.5;
      above += (y - HOME.y) * weight * 0.5;
    }
  }
  out.turn = within((ahead / total - (aside / total) * 1.2) * TURN.rate, TURN.most);
  out.lean = within((-aside / total) * LEAN.rate, LEAN.most);
  out.arch = within((above / total) * ARCH.rate, ARCH.most);
  return out;
}
