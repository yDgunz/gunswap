import { useEffect } from 'react';
import { composeAct, labelProps, Pattern, type Act, type RandomOptions, type Tableau } from '../core';
import type { Stage } from '../render/stage';
import RoutineWorker from './routine.worker?worker&inline';

/** The act of an endless routine that is being performed. */
export interface Performance extends Act {
  options: RandomOptions;
  /** How many acts there have been before it. */
  turn: number;
  /** Which colour each prop has. They keep them from act to act. */
  tints?: number[];
}

/** The moment at which an act can take over. */
const opening = ({ spec, handover }: Act): Tableau => ({ pattern: new Pattern(spec), time: handover * spec.beat });

/** Opens a routine. This has to be quick, so it takes the first act that comes along. */
export function startRoutine(options: RandomOptions): Performance {
  const act = composeAct(options, Math.random, 1);
  return { ...act, options, turn: 0, tints: labelProps(opening(act)) };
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
    let next: Act | undefined;
    const worker = new RoutineWorker();
    worker.onmessage = ({ data }: MessageEvent<Act>) => (next = data);
    // Without a worker, an act that goes round again is better than one that stutters.
    worker.onerror = () => worker.terminate();
    worker.postMessage(act.options);

    const { beat } = pattern.spec;
    const start = act.handover * beat;
    const stop = stage.follow((time) => {
      const played = time - start;
      if (!next || played < pattern.period || played % pattern.period > WINDOW * beat) return;
      const tints = labelProps(opening(next), { pattern, time: pattern.period + start, labels: act.tints });
      onNext({ ...next, options: act.options, turn: act.turn + 1, tints });
      next = undefined;
    });
    return () => {
      stop();
      worker.terminate();
    };
  }, [stage, pattern, act, onNext]);
}
