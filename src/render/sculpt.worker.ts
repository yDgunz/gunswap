import { sculpt, type Part } from './sculpt';

/** Models part of a body without holding up the show. */
self.onmessage = ({ data }: MessageEvent<Part>) => {
  const made = sculpt(data);
  self.postMessage(made, { transfer: Object.values(made).map((numbers) => numbers.buffer) });
};
