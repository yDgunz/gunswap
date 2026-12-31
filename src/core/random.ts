import { hasCollisions } from './collide';
import { PatternError } from './errors';
import { fitFlourish, FLOURISHES } from './flourish';
import type { Mode } from './machine';
import { parseSiteswap } from './notation';
import { DEFAULT_SPEC, Pattern, type PatternSpec } from './pattern';
import type { PropKind } from './props';
import { DEFAULT_SEARCH, searchSiteswaps } from './search';
import { SURFACE_PRESETS } from './surface';

/** What a random pattern has to be. Anything left out is a surprise. */
export interface RandomOptions {
  /** `ball`, `ring` and `club` patterns stay in the air. `bounce` is balls off the floor. */
  style?: PropKind | 'bounce';
  mode?: Mode;
  /** How many props, from 3 to 8. */
  props?: number;
}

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
/** Bounces need the hands apart, to keep what goes down away from what comes up. */
const BOUNCE_PATHS = ['(30)(25)', '(30)(10)', '(28)(22)', '(10)(30)'];

/** Most are lucky within a few. Eight balls off the floor can take a hundred or so. */
const ATTEMPTS = 3000;

type Pick = <T>(items: readonly T[]) => T;

/** A random pattern that is safe to show: valid, varied, and without any collisions. */
export function randomPattern(options: RandomOptions = {}, random: () => number = Math.random): PatternSpec {
  const pick: Pick = (items) => items[Math.floor(random() * items.length)];
  for (let i = 0; i < ATTEMPTS; i++) {
    const spec = propose(options, pick, random);
    if (!spec) continue;
    try {
      if (!hasCollisions(new Pattern(spec))) return spec;
    } catch (error) {
      if (!(error instanceof PatternError)) throw error;
    }
  }
  throw new PatternError('Nothing fits those choices.');
}

function propose(options: RandomOptions, pick: Pick, random: () => number): PatternSpec | undefined {
  const mode = options.mode ?? pick(['async', 'async', 'async', 'sync', 'passing'] as const);
  const passing = mode === 'passing';
  const style =
    options.style ?? (passing ? 'club' : pick(['ball', 'ball', 'ball', 'ring', 'club', 'bounce'] as const));
  const props = options.props ?? pick(passing ? [6, 6, 7] : [3, 3, 4, 4, 5]);
  const siteswap = randomSiteswap(mode, props, random);
  if (!siteswap) return;
  if (style === 'bounce') {
    return {
      ...DEFAULT_SPEC,
      siteswap: addBounces(siteswap, pick, random),
      path: pick(BOUNCE_PATHS),
      surfaces: SURFACE_PRESETS.floor.map((s) => ({ ...s, size: passing ? 1.2 : s.size })),
      beat: pick([0.24, 0.27, 0.3]),
    };
  }
  const spec = { ...DEFAULT_SPEC, siteswap, props: [style], beat: 0.25 };
  if (passing) return { ...spec, path: PATHS[0] };
  if (style === 'club' && random() < 0.5) return { ...spec, ...fitFlourish(pick(Object.values(FLOURISHES)), siteswap) };
  return { ...spec, path: pick(PATHS) };
}

/** Sends the highest throw by way of the floor, and perhaps some of the others. */
function addBounces(siteswap: string, pick: Pick, random: () => number): string {
  const parsed = parseSiteswap(siteswap).jugglers.flat().flatMap((beat) => beat.throws);
  // A `*` repeats throws that are only written once.
  const throws = [...new Map(parsed.map((t) => [t.at, t])).values()];
  const highest = Math.max(...throws.map((t) => t.value));
  const bounce = pick(['B', 'B{L}', 'B{F}']);
  const share = pick([0, 0.5, 1]);
  // Work backwards, so that earlier positions stay right.
  return throws
    .filter((t) => t.value === highest || (t.value > 2 && random() < share))
    .sort((a, b) => b.end - a.end)
    .reduce((text, { end }) => text.slice(0, end) + bounce + text.slice(end), siteswap);
}

function randomSiteswap(mode: Mode, props: number, random: () => number): string | undefined {
  // A single repeated throw is not much of a surprise.
  const throws = 2 + Math.floor(random() * (mode === 'async' ? 5 : 2));
  const period = mode === 'sync' ? throws * 2 : throws;
  const search = searchSiteswaps({
    ...DEFAULT_SEARCH,
    mode,
    props,
    maxThrow: { async: props + 4, sync: Math.max(8, props + 2), passing: Math.max(4, Math.ceil(props / 2) + 1) }[mode],
    minPeriod: period,
    maxPeriod: period,
    random,
  });
  return search.next().value?.siteswap;
}
