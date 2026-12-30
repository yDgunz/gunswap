import { useEffect, useState } from 'react';

/** State that is remembered between visits, where the browser allows it. */
export function useStored<T>(name: string, initial: T) {
  const key = `gunswap.${name}`;
  const [value, setValue] = useState<T>(() => {
    try {
      const stored = localStorage.getItem(key);
      return stored === null ? initial : JSON.parse(stored);
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Private browsing. It just won't be remembered.
    }
  }, [key, value]);
  return [value, setValue] as const;
}
