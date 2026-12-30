import { describe, expect, it } from 'vitest';
import {
  buildSchedule, DEFAULT_SEARCH, hasCollisions, Machine, parseSiteswap, Pattern, randomPattern, searchSiteswaps, stateOf,
  type SearchOptions,
} from '../src/core';
import { parseHandPaths } from '../src/core/handPath';

const find = (options: Partial<SearchOptions>) =>
  [...searchSiteswaps({ ...DEFAULT_SEARCH, ...options })].map((r) => r.siteswap);
const schedule = (text: string) => buildSchedule(parseSiteswap(text), parseHandPaths('(20)'), 'right');

/** A seeded generator, so failures can be repeated. */
function seeded(seed: number): () => number {
  return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
}

describe('searchSiteswaps', () => {
  it('finds exactly as many patterns as theory predicts', () => {
    // There are (n+1)^p - n^p siteswaps of period p, before removing repeats and rotations.
    expect(find({ props: 3, minPeriod: 3, maxPeriod: 3, maxThrow: 9 })).toHaveLength((4 ** 3 - 3 ** 3 - 1) / 3);
    expect(find({ props: 4, minPeriod: 5, maxPeriod: 5, maxThrow: 20 })).toHaveLength((5 ** 5 - 4 ** 5 - 1) / 5);
  });

  it.each([
    { props: 4, maxPeriod: 4 },
    { props: 4, maxPeriod: 3, multiplex: 2 },
    { props: 4, maxPeriod: 4, mode: 'sync' as const },
    { props: 4, maxPeriod: 2, maxThrow: 6, mode: 'sync' as const, multiplex: 2 },
    { props: 6, maxPeriod: 3, maxThrow: 4, mode: 'passing' as const },
    { props: 5, maxPeriod: 2, maxThrow: 3, mode: 'passing' as const, jugglers: 3 },
  ])('only finds valid, distinct patterns: %j', (options) => {
    const found = find(options);
    expect(found.length).toBeGreaterThan(0);
    expect(new Set(found).size).toBe(found.length);
    for (const siteswap of found) expect(schedule(siteswap).propCount, siteswap).toBe(options.props);
  });

  it('filters by state and by throw', () => {
    const base = { props: 3, maxPeriod: 3 };
    expect(find({ ...base, groundOnly: true })).toContain('531');
    expect(find({ ...base, groundOnly: true })).not.toContain('51');
    expect(find({ ...base, include: [5], exclude: [1] })).toEqual(['522', '504']);
    // 4413 passes through the cascade's state halfway, so it is 441 then 3.
    expect(find({ props: 3, maxPeriod: 4, minPeriod: 4, primeOnly: true })).not.toContain('4413');
  });
});

describe('Machine', () => {
  it('finds the way into an excited pattern', () => {
    const machine = new Machine({ mode: 'async', props: 3, maxThrow: 7, multiplex: 1, jugglers: 1 });
    const shower = stateOf(parseSiteswap('51'), schedule('51'), machine.depth)!;
    const route = machine.route(machine.ground(), (s) => s.join() === shower.join())!;
    expect(machine.format(route)).toBe('4');
    // Following the route really does lead into the pattern: 3, then 4, then 51 for ever.
    expect(machine.isGround(shower)).toBe(false);
  });
});

describe('randomPattern', () => {
  it('always gives a pattern that works', () => {
    const random = seeded(7);
    const specs = Array.from({ length: 40 }, () => randomPattern({}, random));
    for (const spec of specs) expect(() => new Pattern(spec)).not.toThrow();
    expect(new Set(specs.map((s) => s.siteswap)).size).toBeGreaterThan(20);
  });

  const styles = ['ball', 'bounce', 'club', 'ring'] as const;
  const modes = ['async', 'sync', 'passing'] as const;
  it.each(styles.flatMap((style) => modes.map((mode) => [style, mode] as const)))(
    'keeps to what was asked for: %s, %s',
    (style, mode) => {
      const random = seeded(11);
      for (let props = 3; props <= 8; props++) {
        const spec = randomPattern({ style, mode, props }, random);
        const pattern = new Pattern(spec);
        expect(pattern.props).toHaveLength(props);
        expect(hasCollisions(pattern)).toBe(false);
        expect(spec.props).toEqual([style === 'bounce' ? 'ball' : style]);
        expect(spec.siteswap.includes('B')).toBe(style === 'bounce');
        expect(spec.siteswap).not.toMatch(/B(\{.\})?B/);
        expect(spec.siteswap.startsWith('(')).toBe(mode === 'sync');
        expect(pattern.jugglerCount).toBe(mode === 'passing' ? 2 : 1);
      }
    },
  );
});
