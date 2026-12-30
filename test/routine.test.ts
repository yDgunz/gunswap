import { describe, expect, it } from 'vitest';
import { DEFAULT_SPEC, createPropPose, Pattern } from '../src/core';
import { presentAt } from './routines';

const pattern = (siteswap: string) => new Pattern({ ...DEFAULT_SPEC, siteswap });

describe('props that come and go', () => {
  // A ball drops in to go from 3 to 4, and another leaves again.
  const changing = pattern('333333333333 4444I 4444444444444445O 33333333');

  it('changes how many props there are', () => {
    const { beat } = changing.spec;
    expect(presentAt(changing, 9 * beat)).toHaveLength(3);
    expect(presentAt(changing, 25 * beat)).toHaveLength(4);
  });

  it('moves everything smoothly', () => {
    const pose = createPropPose();
    const step = 0.002;
    changing.props.forEach((_, i) => {
      let before = { x: 0, y: 0, z: 0, seen: false };
      for (let t = 0; t < changing.loop; t += step) {
        changing.sampleProp(pose, i, t);
        const { x, y, z } = pose.position;
        const seen = pose.presence > 0;
        if (seen && before.seen)
          expect(Math.hypot(x - before.x, y - before.y, z - before.z)).toBeLessThan(0.03);
        before = { x, y, z, seen };
      }
    });
  });

  it.each([
    ['3333O', 'have to match'],
    ['30I', 'empty hand'],
  ])('explains what is wrong with %s', (siteswap, message) => {
    expect(() => pattern(siteswap)).toThrow(message);
  });
});
