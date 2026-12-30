import { countCollisions } from './collide';
import { PatternError } from './errors';
import { parseHandPaths } from './handPath';
import { Machine, stateOf, type State } from './machine';
import { parseSiteswap } from './notation';
import { DEFAULT_SPEC, Pattern, type PatternSpec } from './pattern';
import type { RandomOptions } from './random';
import { buildSchedule } from './schedule';
import { shuffle } from './search';
import { SURFACE_PRESETS } from './surface';

type Trick = readonly [siteswap: string, path?: string];

const CROSSED = '(20)(-20).(-20)(20)';
const MILLS_MESS = '(3,5)(-30,5).(-3,-10)(30,-10).(0,-10)(-30,-10)';

/** What there is to choose from with each number of props. The first is where routines start. */
const TRICKS: Record<number, readonly Trick[]> = {
  3: [
    ['3'], ['3', '(10)(30)'], ['3', '(30)(10).(10)(30)'], ['3', MILLS_MESS], ['3', CROSSED], ['441'],
    ['531'], ['423', '(34).(34).(30)(10)'], ['51', '(25)(12)'], ['45141'], ['5241'], ['6231'], ['7131'],
  ],
  4: [
    ['4', '(32)(18)'], ['4', '(18)(32)'], ['53'], ['534'], ['5551'], ['7531'], ['633'], ['71'],
    ['7441'], ['6424'], ['5524'],
  ],
  5: [['5', '(30)(10)'], ['5', '(12)(30)'], ['645'], ['744'], ['66661'], ['753'], ['97531'], ['88441'], ['91'], ['7571']],
  6: [['6', '(34)(18)'], ['75'], ['756'], ['77772'], ['b97531'], ['9555'], ['864'], ['774'], ['7773']],
  7: [['7', '(34)(10)'], ['867'], ['966'], ['88883'], ['db97531'], ['8884'], ['975']],
  8: [['8', '(36)(18)'], ['97'], ['978'], ['99994'], ['996'], ['a77'], ['9995']],
};

/** Tried in turn, for tricks that don't come with a hand path of their own. */
const PATHS = ['(30)(10)', '(32)(16)', '(28)(4)', '(36)(8)', '(36)(20)', '(28)(20)', '(24)(36)'];
const LINK_PATH = '(30)(12)';

const TRICK_COUNT = 6;
const TRICK_BEATS = 9;
const ATTEMPTS = 8;

/**
 * One long pattern that runs several tricks together. Nothing stops in between: each trick
 * is joined to the next, and the last to the first, by the fewest throws that get from one's
 * state to the other's. So it is an ordinary siteswap, with spaces to show where tricks begin.
 */
export function randomRoutine(
  { style = 'ball', props = 3 }: Omit<RandomOptions, 'mode'> = {},
  random: () => number = Math.random,
): PatternSpec {
  const tricks = TRICKS[props];
  if (!tricks) throw new PatternError(`There are no routines for ${props} props`);
  const setting: PatternSpec = {
    ...DEFAULT_SPEC,
    props: [style === 'bounce' ? 'ball' : style],
    surfaces: style === 'bounce' ? SURFACE_PRESETS.floor : [],
    beat: style === 'club' || style === 'bounce' ? 0.27 : 0.25,
  };
  const [base, ...others] = tricks.flatMap((trick) => rehearse(trick, setting) ?? []);
  const bounced = style === 'bounce' ? tricks.flatMap((trick) => rehearse(bounceHigh(trick), setting) ?? []) : [];

  let best: PatternSpec | undefined;
  let fewest = Infinity;
  for (let i = 0; i < ATTEMPTS && fewest > 0; i++) {
    const bounces = deal(bounced.filter((t) => t.trick[0].includes('B')), TRICK_COUNT / 2, random);
    const chosen = [base, ...shuffled([...bounces, ...deal(others, TRICK_COUNT - 1 - bounces.length, random)], random)];
    if (style === 'bounce' && bounces.length === 0) break;
    const spec = { ...setting, ...joinTricks(chosen.map((t) => t.trick), props) };
    const collisions = collisionsIn(spec);
    if (collisions !== undefined && collisions < fewest) [best, fewest] = [spec, collisions];
  }
  if (!best) throw new PatternError('Couldn’t put a routine together from those choices.');
  return best;
}

interface Rehearsed {
  trick: Trick;
  collisions: number;
}

/** Picks some tricks, only using ones whose props touch if there aren't enough others. */
function deal(tricks: Rehearsed[], count: number, random: () => number): Rehearsed[] {
  const clean = tricks.filter((t) => t.collisions === 0);
  if (clean.length >= count) return shuffled(clean, random).slice(0, count);
  return [...tricks].sort((a, b) => a.collisions - b.collisions).slice(0, count);
}

function shuffled<T>(items: T[], random: () => number): T[] {
  const result = [...items];
  shuffle(result, random);
  return result;
}

/** Finds the hand path that suits a trick best. Undefined if it can't be done at all. */
function rehearse([siteswap, path]: Trick, setting: PatternSpec): Rehearsed | undefined {
  let best: Rehearsed | undefined;
  for (const option of path ? [path] : PATHS) {
    const collisions = collisionsIn({ ...setting, siteswap, path: option });
    if (collisions === undefined || (best && collisions >= best.collisions)) continue;
    best = { trick: [siteswap, option], collisions };
    if (collisions === 0) break;
  }
  return best;
}

function collisionsIn(spec: PatternSpec): number | undefined {
  try {
    return countCollisions(new Pattern(spec));
  } catch (error) {
    if (error instanceof PatternError) return undefined;
    throw error;
  }
}

/** Lower throws come back up too soon to go by way of the floor. */
const bounceHigh = ([siteswap, path]: Trick): Trick => [siteswap.replace(/[5-9a-f]/g, '$&B'), path];

/** Runs tricks into one another, in a loop. All must be async, with the same number of props. */
export function joinTricks(tricks: readonly Trick[], props: number): { siteswap: string; path: string } {
  const parsed = tricks.map(([siteswap, path]) => {
    const notation = parseSiteswap(siteswap);
    const values = notation.jugglers[0].flatMap((b) => b.throws.map((t) => t.value));
    return { siteswap, path, notation, values };
  });
  const highest = Math.max(props + 2, ...parsed.flatMap((p) => p.values));
  const machine = new Machine({ mode: 'async', props, maxThrow: highest, multiplex: 1, jugglers: 1 });
  const states = parsed.map(({ notation, siteswap }): State => {
    const schedule = buildSchedule(notation, parseHandPaths('(20)'), 'right');
    const state = stateOf(notation, schedule, highest);
    if (!state || schedule.propCount !== props) throw new PatternError(`${siteswap} can’t be part of this routine`);
    return state;
  });

  const parts: string[] = [];
  const paths: string[] = [];
  /** Hand paths are dealt out to throws, but not to empty hands. */
  const perform = (text: string, values: number[], path = LINK_PATH) => {
    parts.push(text);
    const cycle = path.split('.');
    paths.push(...values.filter((v) => v > 0).map((_, i) => cycle[i % cycle.length]));
  };
  parsed.forEach(({ siteswap, values, path }, i) => {
    const times = Math.ceil(TRICK_BEATS / values.length);
    perform(siteswap.repeat(times), Array.from({ length: times }, () => values).flat(), path);
    const next = states[(i + 1) % states.length].join();
    const link = machine.route(states[i], (state) => state.join() === next, highest);
    if (!link) throw new PatternError('Those tricks don’t join up');
    if (link.length) perform(machine.format(link), link.map(([lane]) => lane[0]?.height ?? 0));
  });
  return { siteswap: parts.join(' '), path: paths.join('.') };
}
