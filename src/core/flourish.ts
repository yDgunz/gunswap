/**
 * Ways to carry a club that turn it as well as moving it, as hand paths. They all leave
 * the usual catch and throw alone, so any of them can take the place of an ordinary path.
 */
export const FLOURISHES = {
  /** Up beside the head, then slashed down across the body. */
  chops: '(30,6)(30,34,-8){0,10,-1}(22,10,-12){-3,6,-8}(-2,-10,-12){-4,-2,-8}(6,0,-6)',
  /** Tipped back over the shoulder. */
  tomahawks: '(36,20)(32,36){4,8,6}(14,8)',
  /** Hanging down from a straight arm. */
  'low swings': '(36)(30,-22,6){0,-6,-9}(8)',
  /** Out to the side. */
  fans: '(32)(46,10){10,4,-3}(6)',
  /** Tipped across the front of the body. */
  wipers: '(40)(24,2){-9,7,-3}(8,0,-4)',
} as const;
