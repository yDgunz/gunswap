import { Euler, type Quaternion } from 'three';
import { createPropPose, type Pattern } from '../core';
import { SKULL } from './rig';

/** Eyes take in this long either side of now, in seconds, by looking at this many moments. It keeps heads calm. */
const REACH = 0.6;
const MOMENTS = 13;
/** How much of the way eyes go is done by the head, and the furthest that it tips and turns, in radians. */
const SHARE = 0.55;
const MOST_TIP = 0.26;
const MOST_TURN = 0.3;
/** Eyes are this far above the neck and in front of it. */
const EYES = { up: 0.1, front: 0.1 };
/** What jugglers watch is no nearer than this, in metres. */
const NEAREST = 0.45;
/** How far to one side something is when it counts for half as much. */
const ASIDE = 0.55;
/** Where they look with nothing to see, and how much that counts against what there is. */
const REST = { y: 1.6, z: 0.6, weight: 0.8 };

const pose = createPropPose();
const angles = new Euler(0, 0, 0, 'YXZ');

/**
 * Turns a head towards what is in the air, the highest things most, as jugglers do. It is worked out from the
 * pattern each time rather than followed, so it is right when paused or scrubbing.
 */
export function gazeInto(out: Quaternion, pattern: Pattern, juggler: number, time: number): void {
  const frame = pattern.frames[juggler];
  const { weight: rest } = REST;
  let [x, y, z, total] = [0, REST.y * rest, REST.z * rest, rest];
  for (let i = 0; i < MOMENTS; i++) {
    const u = (2 * (i + 0.5)) / MOMENTS - 1;
    const near = (1 - u * u) ** 2;
    for (let prop = 0; prop < pattern.props.length; prop++) {
      pattern.sampleProp(pose, prop, time + u * REACH);
      const at = frame.local(pose.position);
      const ahead = SKULL.z - EYES.front - at.z;
      // Nobody looks at what is behind them or far below, and hardly at what is off to one side.
      const weight = near * pose.presence * Math.max(0, at.y - 1) ** 2 * Math.max(0, Math.min(1, ahead * 4))
        / (1 + (at.x / ASIDE) ** 4);
      x += at.x * weight;
      y += at.y * weight;
      z += Math.max(NEAREST, ahead) * weight;
      total += weight;
    }
  }
  const turn = Math.atan2(x, z) * SHARE;
  const tip = Math.atan2(y - (SKULL.y + EYES.up) * total, z) * SHARE;
  angles.set(MOST_TIP * Math.tanh(tip / MOST_TIP), -MOST_TURN * Math.tanh(turn / MOST_TURN), 0);
  out.setFromEuler(angles);
}
