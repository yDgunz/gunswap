import { BufferAttribute, BufferGeometry } from 'three';
import { sculpt, type Part, type Sculpture } from './sculpt';
import SculptWorker from './sculpt.worker?worker&inline';

const known = new Map<Part, BufferGeometry>();

function geometryOf({ position, normal, bones, weights, index }: Sculpture): BufferGeometry {
  return new BufferGeometry()
    .setAttribute('position', new BufferAttribute(position, 3))
    .setAttribute('normal', new BufferAttribute(normal, 3))
    .setAttribute('skinIndex', new BufferAttribute(bones, 4))
    .setAttribute('skinWeight', new BufferAttribute(weights, 4))
    .setIndex(new BufferAttribute(index, 1));
}

/** Shared by every juggler, for the life of the page. Models it now, if that hasn't been done. */
export function sculptureOf(part: Part): BufferGeometry {
  const geometry = known.get(part) ?? geometryOf(sculpt(part));
  known.set(part, geometry);
  return geometry;
}

/** Has something modelled in the background, for later. If that isn't possible it will be done when needed. */
export function sculptAhead(part: Part): void {
  if (known.has(part)) return;
  const worker = new SculptWorker();
  worker.onmessage = ({ data }: MessageEvent<Sculpture>) => {
    if (!known.has(part)) known.set(part, geometryOf(data));
    worker.terminate();
  };
  worker.onerror = () => worker.terminate();
  worker.postMessage(part);
}
