import { useEffect, useState } from 'react';
import type { Pattern } from '../core';
import type { Stage } from '../render/stage';
import type { Performance } from './useRoutine';

/** Says which trick of a routine is being done. */
export function Caption({ stage, pattern, act }: { stage: Stage; pattern: Pattern; act: Performance }) {
  const [current, setCurrent] = useState(0);
  useEffect(
    () =>
      stage.follow((time) => {
        const beat = pattern.beatAt(time);
        setCurrent(act.captions.filter((c) => c.beat <= beat).length - 1);
      }),
    [stage, pattern, act],
  );
  const { siteswap, note } = act.captions[current] ?? act.captions[0];
  return (
    <p className="caption" key={`${siteswap} ${note}`}>
      <b className="mono">{siteswap}</b> {note}
    </p>
  );
}
