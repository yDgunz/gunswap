import { useEffect, useRef } from 'react';

/** Runs an action when its key is pressed, unless the key means something to what has focus. */
export function useShortcuts(actions: Record<string, () => void>): void {
  const latest = useRef(actions);
  useEffect(() => {
    latest.current = actions;
  });
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement;
      if (target.closest('input:not([type="checkbox"]), select, textarea')) return;
      if (event.key === ' ' && target.closest('button, summary, input')) return;
      const action = latest.current[event.key.toLowerCase()];
      if (!action) return;
      event.preventDefault();
      // Holding an arrow keeps stepping, but holding a letter shouldn't flicker.
      if (event.repeat && !event.key.startsWith('Arrow')) return;
      action();
    };
    addEventListener('keydown', press);
    return () => removeEventListener('keydown', press);
  }, []);
}
