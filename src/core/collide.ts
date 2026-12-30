import { createPropPose, type Pattern } from './pattern';
import { PROP_SHAPES } from './props';
import { distance } from './vec3';

/** How many pairs of props pass through each other during one repeat of the pattern. */
export function countCollisions(pattern: Pattern, samplesPerBeat = 12): number {
  const { props, period, spec } = pattern;
  const poses = props.map(createPropPose);
  const touching = new Set<number>();
  let collisions = 0;
  const step = spec.beat / samplesPerBeat;
  for (let time = 0; time < period; time += step) {
    poses.forEach((pose, i) => pattern.sampleProp(pose, i, time));
    for (let i = 0; i < props.length; i++) {
      for (let j = i + 1; j < props.length; j++) {
        const reach = PROP_SHAPES[props[i].kind].radius + PROP_SHAPES[props[j].kind].radius;
        const pair = i * props.length + j;
        if (poses[i].presence < 1 || poses[j].presence < 1) continue;
        if (distance(poses[i].position, poses[j].position) >= reach) touching.delete(pair);
        else if (!touching.has(pair)) {
          touching.add(pair);
          collisions++;
        }
      }
    }
  }
  return collisions;
}
