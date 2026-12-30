import { useEffect, useState } from 'react';

const DELAY = 2500;
const SIGNS_OF_LIFE = ['pointermove', 'pointerdown', 'keydown', 'focusin'] as const;

/** Whether nobody has touched anything for a while. Never true unless `active`. */
export function useIdle(active: boolean): boolean {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    if (!active) return;
    let timer: ReturnType<typeof setTimeout>;
    const wait = () => {
      timer = setTimeout(() => (inUse() ? wait() : setIdle(true)), DELAY);
    };
    const wake = () => {
      clearTimeout(timer);
      setIdle(false);
      wait();
    };
    wait();
    for (const sign of SIGNS_OF_LIFE) addEventListener(sign, wake);
    return () => {
      clearTimeout(timer);
      setIdle(false);
      for (const sign of SIGNS_OF_LIFE) removeEventListener(sign, wake);
    };
  }, [active]);
  return idle;
}

/** A mouse resting on a control, or keyboard focus in one. After a tap, touch screens go on hovering. */
function inUse(): boolean {
  return (
    !!document.querySelector('.controls:focus-visible, .controls :focus-visible') ||
    (matchMedia('(hover: hover)').matches && !!document.querySelector('.controls:hover'))
  );
}
