import { useCallback, useEffect, useRef, useState } from 'react';
import type { SearchOptions, SearchResult } from '../core';
import type { SearchUpdate } from './search.worker';
import SearchWorker from './search.worker?worker&inline';

export interface SearchState {
  results: SearchResult[];
  status: 'idle' | 'searching' | 'complete' | 'partial' | 'failed';
}

const IDLE: SearchState = { results: [], status: 'idle' };

/** Runs searches in a worker. Starting another, or stopping, abandons the one in progress. */
export function useSearch() {
  const [state, setState] = useState(IDLE);
  const worker = useRef<Worker>(undefined);

  const stop = useCallback(() => {
    worker.current?.terminate();
    worker.current = undefined;
    setState((s) => (s.status === 'searching' ? { ...s, status: 'partial' } : s));
  }, []);

  const start = useCallback((options: SearchOptions) => {
    worker.current?.terminate();
    const current = new SearchWorker();
    worker.current = current;
    setState({ results: [], status: 'searching' });
    current.onmessage = ({ data }: MessageEvent<SearchUpdate>) => {
      if (worker.current !== current) return;
      setState((s) => ({
        results: [...s.results, ...data.results],
        status: data.done ? (data.done.complete ? 'complete' : 'partial') : 'searching',
      }));
      if (data.done) current.terminate();
    };
    current.onerror = () => {
      if (worker.current === current) setState((s) => ({ ...s, status: 'failed' }));
    };
    current.postMessage(options);
  }, []);

  useEffect(() => () => worker.current?.terminate(), []);
  return { ...state, start, stop };
}
