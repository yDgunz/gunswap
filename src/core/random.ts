import { countCollisions } from './collide';
import { PatternError } from './errors';
import type { Mode } from './machine';
import { DEFAULT_SPEC, Pattern, type PatternSpec } from './pattern';
import { DEFAULT_SEARCH, searchSiteswaps } from './search';

/** Hand paths worth meeting at random, from everyday to showy. */
const PATHS = [
  '(30)(10)',
  '(10)(30)',
  '(30)(10).(10)(30)',
  '(22)',
  '(30)(10).(35,15)(5,10)',
  '(25)(-10).(25)(10)',
  '(20)(-20).(-20)(20)',
  '(0,10)(-20,10).(0)(20).(0)(-20)',
];

const ATTEMPTS = 60;

/** A random pattern that is safe to show: valid, varied, and without props colliding. */
export function randomPattern(random: () => number = Math.random): PatternSpec {
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)];
  let best = DEFAULT_SPEC;
  let fewest = Infinity;
  for (let i = 0; i < ATTEMPTS && fewest > 0; i++) {
    const mode: Mode = pick(['async', 'async', 'async', 'sync', 'passing']);
    const props = mode === 'passing' ? pick([6, 6, 7]) : pick([3, 3, 4, 4, 5]);
    const siteswap = randomSiteswap(mode, props, random);
    if (!siteswap) continue;
    const spec: PatternSpec = {
      ...DEFAULT_SPEC,
      siteswap,
      path: mode === 'passing' ? PATHS[0] : pick(PATHS),
      props: [mode === 'passing' ? 'club' : pick(['ball', 'ball', 'ball', 'ring', 'club'] as const)],
      beat: 0.25,
    };
    try {
      const collisions = countCollisions(new Pattern(spec));
      if (collisions < fewest) [best, fewest] = [spec, collisions];
    } catch (error) {
      if (!(error instanceof PatternError)) throw error;
    }
  }
  return best;
}

function randomSiteswap(mode: Mode, props: number, random: () => number): string | undefined {
  // A single repeated throw is not much of a surprise.
  const throws = 2 + Math.floor(random() * (mode === 'async' ? 5 : 2));
  const period = mode === 'sync' ? throws * 2 : throws;
  const search = searchSiteswaps({
    ...DEFAULT_SEARCH,
    mode,
    props,
    maxThrow: mode === 'passing' ? 4 : mode === 'sync' ? 8 : props + 4,
    minPeriod: period,
    maxPeriod: period,
    random,
  });
  return search.next().value?.siteswap;
}
