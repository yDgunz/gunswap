import { composeAct, type RandomOptions } from '../core';

/** Composes the next act of a routine without disturbing the one being performed. */
self.onmessage = ({ data }: MessageEvent<RandomOptions>) => self.postMessage(composeAct(data));
