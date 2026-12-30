import { useEffect, useRef } from 'react';
import type { Collision, Pattern } from '../core';
import type { Stage } from '../render/stage';

interface Props {
  stage: Stage;
  pattern: Pattern;
  collisions: Collision[];
  onShow: (time: number) => void;
}

/** How long the light stays on after props touch, in seconds of juggling. */
const GLOW = 0.15;

/** A quiet note that props touch, with a light that comes on as they do. Pressing it shows where, one after another. */
export function Touching({ stage, pattern, collisions, onShow }: Props) {
  const button = useRef<HTMLButtonElement>(null);
  const next = useRef(0);
  useEffect(() => {
    next.current = 0;
    return stage.follow((time) => {
      const now = time % pattern.period;
      const lit = collisions.some((c) => (now - c.time + pattern.period) % pattern.period < GLOW);
      button.current?.toggleAttribute('data-now', lit);
    });
  }, [stage, pattern, collisions]);

  const show = () => {
    onShow(collisions[next.current % collisions.length].time);
    next.current++;
  };
  return (
    <button ref={button} type="button" className="touching" title="Show where" onClick={show}>
      Props touch {times(collisions.length)}
    </button>
  );
}

export const times = (count: number): string => (count === 1 ? 'once' : count === 2 ? 'twice' : `${count} times`);
