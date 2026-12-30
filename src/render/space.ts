import { Box3, Vector3 } from 'three';
import { createPropPose, type Pattern } from '../core';
import { expandByJuggler, Framing, HIGHEST_FLOOR } from './framing';

/** The space that a pattern takes up. */
export interface Space {
  bounds: Box3;
  /** Where the floor is, unless the pattern is a routine. */
  floor: number;
  /** In a routine, the camera follows the action. */
  framing?: Framing;
}

const known = new WeakMap<Pattern, Space>();

/** Measures a pattern, or remembers what it measured. */
export function spaceOf(pattern: Pattern): Space {
  const space = known.get(pattern) ?? measure(pattern);
  known.set(pattern, space);
  return space;
}

function measure(pattern: Pattern): Space {
  const bounds = new Box3();
  const pose = createPropPose();
  for (const path of pattern.paths) {
    const steps = Math.ceil(path.duration * 24);
    for (let i = 0; i < steps; i++) {
      path.sampleInto(pose, (path.duration * i) / steps);
      if (pose.presence === 1) bounds.expandByPoint(pose.position as Vector3);
    }
  }
  for (const frame of pattern.frames) expandByJuggler(bounds, frame);
  const grounds: number[] = [];
  for (const { center, right, up, normal, size } of pattern.surfaces) {
    let lowest = Infinity;
    for (const [a, b] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
      const corner = new Vector3().copy(center as Vector3);
      corner.addScaledVector(right as Vector3, a * size * 0.8).addScaledVector(up as Vector3, b * size * 0.8);
      bounds.expandByPoint(corner);
      lowest = Math.min(lowest, center.y + (a * right.y + b * up.y) * size);
    }
    if (normal.y > 0.8) grounds.push(lowest);
  }
  const largest = pattern.props.some((p) => p.kind === 'club') ? 0.2 : pattern.props.some((p) => p.kind === 'ring') ? 0.16 : 0.08;
  bounds.expandByScalar(largest);
  // Just below anything that props bounce on.
  const ground = grounds.length ? Math.min(...grounds) - 0.004 : -Infinity;
  const floor = Math.max(ground, Math.min(HIGHEST_FLOOR, bounds.min.y));
  const framing = pattern.isRoutine ? new Framing(pattern, largest, ground) : undefined;
  return { bounds, floor, framing };
}
