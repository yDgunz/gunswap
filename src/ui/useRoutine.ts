import { useEffect } from 'react';
import { composing, labelProps, prelude, type Act, type Collision, type Pattern, type RandomOptions, type Tableau } from '../core';
import type { Stage } from '../render/stage';
import { patternOf } from './patternOf';
import RoutineWorker from './routine.worker?worker&inline';

/** The act of an endless routine that is being performed. */
export interface Performance extends Act {
  options: RandomOptions;
  collisions: Collision[];
  /** How many acts there have been before it. */
  turn: number;
  /** Which colour each prop has. They keep them from act to act. */
  tints?: number[];
  /** Seconds that the act before it went on for, or went round in. */
  lap?: number;
}

/** The moment at which an act can take over. */
const opening = ({ spec, handover }: Act): Tableau => ({ pattern: patternOf(spec), time: handover * spec.beat });

/** Opens a routine. It goes no further than its beginning until an act has been composed, so as not to keep anyone waiting. */
export function startRoutine(options: RandomOptions): Performance {
  const act = prelude(options);
  return { ...act, collisions: [], options, turn: 0, tints: labelProps(opening(act)) };
}

/** Beats within which one act can take over from another. */
const WINDOW = 4;

/** Has the next act ready by the end of each one, and hands over when they coincide. */
export function useRoutine(
  stage: Stage | undefined,
  pattern: Pattern,
  act: Performance | undefined,
  onNext: (act: Performance) => void,
): void {
  useEffect(() => {
    if (!stage || !act) return;
    let next: (Act & { collisions: Collision[] }) | undefined;
    let timer = 0;
    /** Does what it can ahead of time, a little in each of several frames, so that the change isn't felt. */
    const prepare = (coming: NonNullable<typeof next>) => {
      const steps = [() => patternOf(coming.spec), () => stage.prepare(patternOf(coming.spec)), () => (next = coming)];
      const go = () => {
        steps.shift()!();
        if (steps.length) timer = window.setTimeout(go, 50);
      };
      go();
    };
    const worker = new RoutineWorker();
    worker.onmessage = ({ data }: MessageEvent<NonNullable<typeof next>>) => prepare(data);
    // Not every page allows workers. Without one, fit the work in between frames.
    worker.onerror = () => {
      const steps = composing(act.options);
      const go = () => {
        const { done, value } = steps.next();
        if (done) prepare({ ...value, collisions: [] });
        else timer = window.setTimeout(go, 60);
      };
      go();
    };
    worker.postMessage(act.options);

    const { beat } = pattern.spec;
    const start = act.handover * beat;
    const lap = act.every ? act.every * beat : pattern.period;
    const stop = stage.follow((time) => {
      const played = time - start;
      if (!next || played < lap || played % lap > WINDOW * beat) return;
      const tints = labelProps(opening(next), { pattern, time: lap + start, labels: act.tints });
      onNext({ ...next, options: act.options, turn: act.turn + 1, tints, lap });
      next = undefined;
    });
    return () => {
      stop();
      clearTimeout(timer);
      worker.terminate();
    };
  }, [stage, pattern, act, onNext]);
}
