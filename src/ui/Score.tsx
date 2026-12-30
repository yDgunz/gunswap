import { useEffect, useMemo, useRef } from 'react';
import { noteName, noteOf, type Pattern } from '../core';
import type { Stage } from '../render/stage';
import { noteColor } from '../render/theme';

interface Column {
  time: number;
  /** What each juggler plays at that moment, from high to low. */
  notes: number[][];
}

/** Notes this close together, in seconds, are played at once. */
const TOGETHER = 0.01;

function columnsOf(pattern: Pattern): Column[] {
  const columns: Column[] = [];
  for (const { time, juggler, surface } of pattern.bouncesBetween(0, pattern.period).sort((a, b) => a.time - b.time)) {
    let column = columns.at(-1);
    if (!column || time - column.time > TOGETHER) {
      column = { time, notes: pattern.frames.map(() => []) };
      columns.push(column);
    }
    column.notes[juggler].push(noteOf(pattern.surfaces, surface));
  }
  for (const { notes } of columns) for (const chord of notes) chord.sort((a, b) => b - a);
  return columns;
}

/** The notes of a song in the order that they are played, one juggler above the other, with their latest lit up. */
export function Score({ stage, pattern, title }: { stage: Stage; pattern: Pattern; title?: string }) {
  const strip = useRef<HTMLDivElement>(null);
  const columns = useMemo(() => columnsOf(pattern), [pattern]);
  // As many rows for each juggler as they ever play notes at once.
  const rows = pattern.frames.map((_, j) => Math.max(...columns.map((c) => c.notes[j].length)));
  useEffect(() => {
    let current = -1;
    return stage.follow((time) => {
      const now = time % pattern.period;
      let latest = columns.filter((c) => c.time <= now).length - 1;
      // Before the first note, the last one of the time before is still sounding.
      if (latest < 0) latest = columns.length - 1;
      const row = strip.current;
      if (latest === current || !row) return;
      current = latest;
      row.querySelectorAll('.now').forEach((e) => e.classList.remove('now'));
      pattern.frames.forEach((_, j) => {
        for (let back = 0; back < columns.length; back++) {
          const i = (latest - back + columns.length) % columns.length;
          if (!columns[i].notes[j].length) continue;
          row.children[i].querySelectorAll(`[data-juggler='${j}']`).forEach((e) => e.classList.add('now'));
          break;
        }
      });
      const element = row.children[latest] as HTMLElement;
      if (row.scrollWidth > row.clientWidth)
        row.scrollLeft = element.offsetLeft - row.offsetLeft - (row.clientWidth - element.offsetWidth) / 2;
    });
  }, [stage, pattern, columns]);

  return (
    <div aria-hidden="true">
      {title && <p className="caption">{title}</p>}
      <div className="ticker score" ref={strip}>
        {columns.map(({ notes }, i) => (
          <span key={i}>
            {rows.flatMap((count, j) =>
              Array.from({ length: count }, (_, k) => {
                const note = notes[j][k];
                if (note === undefined) return <i key={`${j} ${k}`} />;
                return <b key={`${j} ${k}`} data-juggler={j} style={{ '--note': noteColor(note) }}>{noteName(note).replace(/\d/, '')}</b>;
              }),
            )}
          </span>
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
