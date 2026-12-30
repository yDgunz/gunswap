import { describe, expect, it } from 'vitest';
import {
  createHandPose, createPropPose, DEFAULT_SPEC, joinTricks, Pattern, randomRoutine, SURFACE_PRESETS, swapLandings, timedThrows,
} from '../src/core';
import { distance } from '../src/core/vec3';
import { EXAMPLES } from '../src/library/examples';

const pattern = (siteswap: string) =>
  new Pattern({ ...DEFAULT_SPEC, siteswap, surfaces: SURFACE_PRESETS.floor });
/** Swaps the landings of the throws on two beats. */
const swap = (siteswap: string, first: number, second: number) => {
  const p = pattern(siteswap);
  const throws = timedThrows(p, 0, 20);
  return swapLandings(p, throws.find((t) => t.beat === first)!, throws.find((t) => t.beat === second)!);
};

function seeded(seed: number): () => number {
  return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
}

describe('timedThrows', () => {
  it.each(['3', '531', '504', '(6x,4)*', '[54]24', '<3P3|3P3>', '97531'])('agrees with the motion of %s', (siteswap) => {
    const p = pattern(siteswap);
    const [prop, hand] = [createPropPose(), createHandPose()];
    for (const t of timedThrows(p, -5, 25)) {
      if (t.prop === undefined) continue;
      for (const moment of [t, t.to]) {
        p.sampleProp(prop, t.prop, moment.beat * p.spec.beat);
        p.sampleHand(hand, moment.juggler, moment.side, moment.beat * p.spec.beat);
        expect(distance(prop.position, hand.position)).toBeLessThan(0.12);
      }
    }
  });
});

describe('swapLandings', () => {
  it('does the swaps that every juggler knows', () => {
    expect(swap('333', 0, 1)).toBe('423');
    expect(swap('441', 0, 2)).toBe('342');
    expect(swap('333', 0, 2)).toBe('531');
    expect(swap('40', 0, 3)).toBe('31');
    expect(swap('31', 1, 2)).toBe('04');
  });

  it('writes short patterns out when it has to', () => {
    expect(swap('3', 0, 1)).toBe('423');
    expect(swap('3', 0, 2)).toBe('531');
    expect(swap('(4,2x)*', 0, 2)).toBe('(4x,2)*');
  });

  it('only stops bouncing what has become too low to', () => {
    expect(swap('5B5B5B', 0, 2)).toBe('7B5B3');
  });

  it('refuses the impossible', () => {
    expect(swap('3', 0, 0)).toBeUndefined(); // nothing to swap with
    expect(swap('51', 0, 7)).toBeUndefined(); // lands before it is thrown
  });

  it('always leaves a valid siteswap with as many props', () => {
    let swaps = 0;
    for (const { spec } of EXAMPLES.flatMap((g) => g.examples)) {
      const p = new Pattern(spec);
      const throws = timedThrows(p, 0, 14);
      for (const a of throws.slice(0, 8)) {
        for (const b of throws) {
          const siteswap = swapLandings(p, a, b);
          if (!siteswap) continue;
          const swapped = new Pattern({ ...spec, siteswap: siteswap.replace(/B(\{.*?\})?/g, ''), surfaces: [] });
          expect(swapped.props, `${spec.siteswap} to ${siteswap}`).toHaveLength(p.props.length);
          swaps++;
        }
      }
    }
    expect(swaps).toBeGreaterThan(500);
  });
});

describe('routines', () => {
  it('joins tricks by way of their states', () => {
    const { siteswap } = joinTricks([['3'], ['51']], 3);
    // Up into the shower with a 4, and out again with a 2.
    expect(siteswap).toBe('333333333 4 5151515151 2');
  });

  const styles = ['ball', 'bounce', 'club', 'ring'] as const;
  it.each(styles.flatMap((style) => [3, 4, 5, 6, 7, 8].map((props) => [props, style] as const)))(
    'performs with %i: %s',
    (props, style) => {
      const random = seeded(props);
      for (let i = 0; i < 3; i++) {
        const spec = randomRoutine({ style, props }, random);
        expect(new Pattern(spec).props).toHaveLength(props);
        expect(spec.siteswap.split(' ').length).toBeGreaterThanOrEqual(5);
        expect(spec.siteswap.includes('B')).toBe(style === 'bounce');
      }
    },
  );
});
