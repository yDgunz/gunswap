import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Pattern } from '../core';
import type { Stage, View } from '../render/stage';

interface Props {
  stage: Stage;
  pattern: Pattern;
  playing: boolean;
  speed: number;
  /** What is being juggled, if it has a name. */
  title?: ReactNode;
  /** Takes the place of the siteswap above the scrubber. */
  diagram?: ReactNode;
  /** For a routine, says what is going on instead of spelling it all out. */
  caption?: ReactNode;
  onPlaying: (playing: boolean) => void;
  onSpeed: (speed: number) => void;
}

const VIEWS: [View, string][] = [['front', 'Front'], ['side', 'Side'], ['juggler', 'Juggler'], ['top', 'Top']];
const SPEEDS = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2];

/**
 * Playback controls. The scrubber and the highlighted throw follow every frame, so
 * they are updated directly instead of through React.
 */
export function Transport({ stage, pattern, playing, speed, title, diagram, caption, onPlaying, onSpeed }: Props) {
  const scrubber = useRef<HTMLInputElement>(null);
  const ticker = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(stage.currentView);

  useEffect(() => {
    stage.onView = setCurrent;
    setCurrent(stage.currentView);
    return () => {
      stage.onView = undefined;
    };
  }, [stage]);

  const ticking = !diagram && !caption;
  useEffect(() => {
    const throws = [...(ticker.current?.querySelectorAll<HTMLElement>('[data-beats]') ?? [])].map((element) => ({
      element,
      beats: new Set(element.dataset.beats!.split(',').map(Number)),
    }));
    let lit = -1;
    const follow = (time: number) => {
      if (scrubber.current) scrubber.current.value = String((time % pattern.span) / pattern.span);
      const beat = pattern.beatAt(time);
      if (beat === lit) return;
      lit = beat;
      let first: HTMLElement | undefined;
      for (const { element, beats } of throws) {
        const now = beats.has(beat);
        element.classList.toggle('now', now);
        if (now) first ??= element;
      }
      // Keep up with patterns that are too long to fit.
      const strip = ticker.current;
      if (first && strip && strip.scrollWidth > strip.clientWidth)
        strip.scrollLeft = first.offsetLeft - strip.offsetLeft - (strip.clientWidth - first.offsetWidth) / 2;
    };
    return stage.follow(follow);
  }, [stage, pattern, ticking]);

  return (
    <div className="transport">
      <p className="title">{title}</p>
      {caption}
      {diagram}
      {ticking && (
        <div className="ticker mono" ref={ticker} aria-hidden="true">
          {pieces(pattern).map(({ text, beats }, i) =>
            beats.length ? <b key={i} data-beats={beats.join()}>{text}</b> : <span key={i}>{text}</span>,
          )}
        </div>
      )}
      <input
        ref={scrubber}
        type="range"
        className="scrubber controls"
        aria-label="Position in the pattern"
        min={0}
        max={1}
        step="any"
        defaultValue={0}
        onInput={(e) => {
          onPlaying(false);
          stage.seek(Number(e.currentTarget.value) * pattern.span * 0.99999);
        }}
      />
      <div className="buttons controls">
        <button type="button" className="play" onClick={() => onPlaying(!playing)} aria-label={playing ? 'Pause' : 'Play'}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d={playing ? 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z' : 'M8 5l11 7-11 7z'} />
          </svg>
        </button>
        <label className="speed">
          <span>Speed</span>
          <select value={speed} onChange={(e) => onSpeed(Number(e.target.value))}>
            {SPEEDS.map((s) => <option key={s} value={s}>{s}×</option>)}
          </select>
        </label>
        <div className="choice views" role="group" aria-label="Camera">
          {VIEWS.map(([view, name]) => (
            <button key={view} type="button" aria-pressed={view === current} onClick={() => stage.glideTo(view)}>{name}</button>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Splits the siteswap into throws, each with the beats it is thrown on, and the text in between. */
function pieces({ notation, spec: { siteswap } }: Pattern): { text: string; beats: number[] }[] {
  const throws = new Map<number, { end: number; beats: number[] }>();
  for (const { beat, throws: thrown } of notation.jugglers.flat())
    for (const { at, end } of thrown) {
      const known = throws.get(at) ?? { end, beats: [] };
      known.beats.push(beat);
      throws.set(at, known);
    }
  const result: { text: string; beats: number[] }[] = [];
  let position = 0;
  for (const [at, { end, beats }] of [...throws].sort(([a], [b]) => a - b)) {
    if (at > position) result.push({ text: siteswap.slice(position, at), beats: [] });
    result.push({ text: siteswap.slice(at, end), beats });
    position = end;
  }
  if (position < siteswap.length) result.push({ text: siteswap.slice(position), beats: [] });
  return result;
}
