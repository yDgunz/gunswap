import { useEffect, useRef } from 'react';
import { Music } from '../audio/music';
import type { Pattern } from '../core';
import type { Stage } from '../render/stage';

/** Plays the pattern's bounces while `on`. Browsers only allow sound once someone has clicked, so start with it off. */
export function useMusic(on: boolean, stage: Stage | undefined, pattern: Pattern, speed: number, playing: boolean): void {
  const latest = useRef({ pattern, speed, playing });
  useEffect(() => {
    latest.current = { pattern, speed, playing };
  });
  useEffect(() => {
    if (!on || !stage) return;
    const music = new Music();
    const stop = stage.follow((time) => {
      const { pattern, speed, playing } = latest.current;
      music.follow(pattern, time, speed, playing);
    });
    return () => {
      stop();
      music.dispose();
    };
  }, [on, stage]);
}
