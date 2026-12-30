import { searchSiteswaps, type SearchOptions, type SearchResult } from '../core';

export interface SearchUpdate {
  results: SearchResult[];
  /** Set on the last update. `complete` is false if there was more to find. */
  done?: { complete: boolean };
}

export const RESULT_LIMIT = 600;
const TIME_LIMIT = 8000;
const BATCH = 100;

/** Searches off the main thread, so the juggling never stutters. */
self.onmessage = ({ data }: MessageEvent<SearchOptions>) => {
  const started = performance.now();
  let results: SearchResult[] = [];
  let count = 0;
  let complete = true;
  for (const result of searchSiteswaps(data)) {
    if (count >= RESULT_LIMIT || performance.now() - started > TIME_LIMIT) {
      complete = false;
      break;
    }
    results.push(result);
    count++;
    if (results.length === BATCH) {
      self.postMessage({ results } satisfies SearchUpdate);
      results = [];
    }
  }
  self.postMessage({ results, done: { complete } } satisfies SearchUpdate);
};
