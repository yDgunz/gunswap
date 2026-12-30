import { useEffect, useState } from 'react';

/** The browser's own full screen mode, where it has one. (iPhones don't, nor do some embedded pages.) */
export function useFullscreen() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const update = () => setOn(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', update);
    return () => document.removeEventListener('fullscreenchange', update);
  }, []);
  const toggle = () => {
    const change = on ? document.exitFullscreen() : document.documentElement.requestFullscreen();
    change.catch(() => {}); // Refused. The page still fills the window.
  };
  return { available: document.fullscreenEnabled, on, toggle };
}
