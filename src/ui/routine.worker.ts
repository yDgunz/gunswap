import { composeAct, findCollisions, Pattern, type RandomOptions } from '../core';

/** Composes the next act of a routine without disturbing the one being performed. */
self.onmessage = ({ data }: MessageEvent<RandomOptions>) => {
  const act = composeAct(data);
  self.postMessage({ ...act, collisions: findCollisions(new Pattern(act.spec)) });
};
