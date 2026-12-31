import { parseSiteswap } from './notation';

export interface Flourish {
  path: string;
  /** Beats to hold each club for, if it needs longer than usual. */
  dwell?: number;
}

/**
 * Ways to carry a club that turn it as well as moving it, as hand paths.
 * Any of them can take the place of an ordinary one.
 */
export const FLOURISHES: Record<'chops' | 'tomahawks' | 'low swings' | 'side swings' | 'salutes' | 'fans' | 'wipers', Flourish> = {
  /**
   * Caught pointing out to the side, then slashed down over the club that the other hand has just thrown.
   * That has to be thrown late, while this one is up in the way, and angled so that it lands pointing out too.
   * The hand throws from where the chop ends, without coming back.
   */
  chops: {
    path: '(38,18,-2){10,2,-2}(32,36,-2){10,7,-3}(12,20,-10){-2,6,-6}(-8,-8,-14){-5,1,-7}(-16,-2,-14){-4,2,-7}',
    dwell: 1.5,
  },
  /** Tipped back over the shoulder, then thrown forwards from beside the head. */
  tomahawks: { path: '(34,30,-4){1,9,-2}(24,30,-4){3,7,6}(12,38,-26){1,9,-4}', dwell: 1 },
  /** Caught low and level, to hang from a straight arm and swing on through into the throw. */
  'low swings': { path: '(28,-10,6){1,0,-7}(14,-24,10){1,-7,-6}(6,-8,-10){0,2,-7}', dwell: 1 },
  /** Carried out to the side, to swing down and round at arm's length. */
  'side swings': { path: '(34,4,0){1,6,-5}(50,2,2){7,3,-3}(41,-14,0){4,-3,-7}(14,-8,-9){0,2,-7}', dwell: 1.2 },
  /** Raised upright in front of the shoulder, and thrown from up there. */
  salutes: { path: '(34,4,-2){1,6,-4}(23,16,-15){0,7,-3}(13,32,-18){1,9,1}(8,30,-19){1,8,-3}', dwell: 1.1 },
  /** Opened outwards from the wrist, and thrown while pointing out. */
  fans: { path: '(36,16,-16){-3,8,-1}(34,6,-4){2,5,-2}(32,20,4){5,5,1}' },
  /** The other way: caught pointing out, and wiped inwards across the body. */
  wipers: { path: '(38,10,2){5,2,-5}(32,2,-2){0,9,-1}(14,12,-6){-4,4,0}' },
};

/** Paths with crossed arms, or hands behind the back. They leave room for one arm to go over the other. */
export const CROSSINGS = {
  millsMess: '(5,11)(-25,5).(1,-10)(30,-10).(2,-9)(-20,-2,5)',
  windmill: '(-21,7)(20,6).(20,-6)(-13,-5,3)',
  behindTheBack: '(32,1,2)(28,-20,26)(6,6,52)e(24,-5,22)',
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
