import { Box3, Vector3 } from 'three';
import { createPropPose, type Frame, type Pattern } from '../core';

/** The space a juggler takes up. */
export function expandByJuggler(box: Box3, frame: Frame): void {
  for (const x of [-0.38, 0.38])
    for (const y of [0.85, 1.78]) box.expandByPoint(frame.point({ x, y, z: 0.35 }) as Vector3);
}

const SAMPLES_PER_BEAT = 6;
/** The camera sees this many beats either side of now, and takes this many more to get there. */
const LOOK = 3;
const EASE = 5;

/** Where the floor is if nothing needs it to be lower: just under the juggler. */
export const HIGHEST_FLOOR = 0.8;

/**
 * What the camera should have in view during a routine, as props and people come and go.
 * It is worked out in advance as a smooth function of time, so scrubbing works too.
 */
export class Framing {
  /** For each beat, the corners of the space in use, then how much company the first juggler has. */
  private readonly beats: number[][];

  /** For each beat, how high the floor can be. */
  private readonly floors: number[];

  /** `ground` is the height of what props bounce on, if they do. */
  constructor(private readonly pattern: Pattern, margin: number, ground = -Infinity) {
    const count = pattern.schedule.period;
    const pose = createPropPose();
    const at = (i: number) => ((i % count) + count) % count;
    const lowest = new Array<number>(count).fill(HIGHEST_FLOOR);
    const boxes = Array.from({ length: count }, (_, i) => {
      const box = new Box3();
      for (let s = 0; s < SAMPLES_PER_BEAT; s++) {
        const time = (i + s / SAMPLES_PER_BEAT) * pattern.spec.beat;
        for (let prop = 0; prop < pattern.props.length; prop++) {
          pattern.sampleProp(pose, prop, time);
          if (pose.presence === 1) box.expandByPoint(pose.position as Vector3);
        }
      }
      box.expandByScalar(margin);
      lowest[i] = Math.max(ground, Math.min(HIGHEST_FLOOR, box.min.y));
      pattern.frames.forEach((frame, j) => this.present(j, i) && expandByJuggler(box, frame));
      return box;
    });
    // Look at least as far ahead as the easing reaches, so that nothing ever goes through it.
    const reach = Array.from({ length: 2 * EASE + 3 }, (_, k) => k - EASE - 1);
    const depths = lowest.map((_, i) => Math.min(...reach.map((k) => lowest[at(i + k)])));
    this.floors = depths.map((_, i) => ease((k) => depths[at(i + k)]));
    const targets = boxes.map((box, i) => {
      const all = box.clone();
      for (let k = -LOOK; k <= LOOK; k++) all.union(boxes[at(i + k)]);
      const company = Number(pattern.frames.some((_, j) => j > 0 && this.present(j, i)));
      return [...all.min.toArray(), ...all.max.toArray(), company];
    });
    this.beats = targets.map((target, i) => target.map((_, n) => ease((k) => targets[at(i + k)][n])));
  }

  /** How high the floor is. It sinks out of the way when props are about to go lower. */
  floorAt(time: number): number {
    const { floors } = this;
    const beat = time / this.pattern.spec.beat;
    const i = Math.floor(beat);
    const at = (n: number) => floors[((n % floors.length) + floors.length) % floors.length];
    return at(i) + (at(i + 1) - at(i)) * (beat - i);
  }

  /** Sets the box, and returns the company, from 0 to 1. */
  sampleInto(box: Box3, time: number): number {
    const { beats } = this;
    const beat = time / this.pattern.spec.beat;
    const i = Math.floor(beat);
    const at = (n: number) => beats[((n % beats.length) + beats.length) % beats.length];
    const [a, b] = [at(i), at(i + 1)];
    const v = a.map((value, n) => value + (b[n] - value) * (beat - i));
    box.min.set(v[0], v[1], v[2]);
    box.max.set(v[3], v[4], v[5]);
    return v[6];
  }

  private present(juggler: number, beat: number): boolean {
    return this.pattern.jugglerPresence(juggler, beat * this.pattern.spec.beat) > 0;
  }
}

/** Averages the values around a beat, the nearest counting most. */
function ease(valueAt: (offset: number) => number): number {
  let sum = 0;
  let total = 0;
  for (let k = -EASE; k <= EASE; k++) {
    const weight = 1 + Math.cos((Math.PI * k) / (EASE + 1));
    total += weight;
    sum += valueAt(k) * weight;
  }
  return sum / total;
}
