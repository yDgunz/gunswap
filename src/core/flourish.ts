import { parseSiteswap } from './notation';

export interface Flourish {
  path: string;
  /** Beats to hold each club for, if it needs longer than usual. */
  dwell?: number;
}

/**
 * Ways to carry a club that turn it as well as moving it, as hand paths. They all leave
 * the usual catch and throw alone, so any of them can take the place of an ordinary path.
 */
export const FLOURISHES: Record<'chops' | 'tomahawks' | 'low swings' | 'fans' | 'wipers', Flourish> = {
  /**
   * Held out to the side, then slashed down over the club that the other hand has just thrown.
   * That has to be thrown late, while this one is up in the way.
   */
  chops: { path: '(30,8)(40,26,-2){10,4,-3}(0,28,-4){-3,7,-6}(-4,-10,-10){-4,-1,-7}(-6,-4,-10)', dwell: 1.5 },
  /** Tipped back over the shoulder. */
  tomahawks: { path: '(36,20)(32,36){4,8,6}(14,8)' },
  /** Hanging down from a straight arm. */
  'low swings': { path: '(36)(30,-22,6){0,-6,-9}(8)' },
  /** Out to the side. */
  fans: { path: '(32)(46,10){10,4,-3}(6)' },
  /** Tipped across the front of the body. */
  wipers: { path: '(40)(24,2){-9,7,-3}(8,0,-4)' },
};

/** What is done with throws that are too low for a flourish that takes a while. */
const PLAIN = '(30)(10)';
const LOWEST = 3;

/** How to do a flourish with one juggler's siteswap. */
export function fitFlourish({ path, dwell }: Flourish, siteswap: string): Flourish {
  if (!dwell) return { path };
  const hands = parseSiteswap(siteswap).jugglers[0].map(({ throws }) => throws.map((t) => t.value));
  const paths = hands.filter((values) => Math.max(...values) > 0).map((values) => (Math.min(...values) < LOWEST ? PLAIN : path));
  return { path: paths.every((p) => p === path) ? path : paths.join('.'), dwell };
}
