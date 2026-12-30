import { useEffect, useMemo, useRef } from 'react';
import { noteName, type Pattern } from '../core';
import type { Stage } from '../render/stage';
import { noteColor } from '../render/theme';

/** The notes of a song in the order that they are played, with the latest lit up. */
export function Score({ stage, pattern, title }: { stage: Stage; pattern: Pattern; title?: string }) {
  const strip = useRef<HTMLDivElement>(null);
  const notes = useMemo(
    () =>
      pattern
        .bouncesBetween(0, pattern.period)
        .sort((a, b) => a.time - b.time)
        .map(({ time, surface }) => ({ time, note: pattern.surfaces[surface].note })),
    [pattern],
  );
  useEffect(() => {
    let lit = -1;
    return stage.follow((time) => {
      const now = time % pattern.period;
      let latest = notes.filter((n) => n.time <= now).length - 1;
      // Before the first note, the last one of the time before is still sounding.
      if (latest < 0) latest = notes.length - 1;
      const row = strip.current;
      if (latest === lit || !row) return;
      row.children[lit]?.classList.remove('now');
      lit = latest;
      const element = row.children[lit] as HTMLElement;
      element.classList.add('now');
      if (row.scrollWidth > row.clientWidth)
        row.scrollLeft = element.offsetLeft - row.offsetLeft - (row.clientWidth - element.offsetWidth) / 2;
    });
  }, [stage, pattern, notes]);

  return (
    <div aria-hidden="true">
      {title && <p className="caption">{title}</p>}
      <div className="ticker score" ref={strip}>
        {notes.map(({ note }, i) => (
          <b key={i} style={note === undefined ? undefined : { '--note': noteColor(note) }}>
            {note === undefined ? '·' : noteName(note).replace(/\d/, '')}
          </b>
        ))}
      </div>
    </div>
  );
}

declare module 'react' {
  interface CSSProperties {
    '--note'?: string;
  }
}
