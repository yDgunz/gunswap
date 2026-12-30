import { Pattern, type PatternSpec } from '../core';

const known = new WeakMap<PatternSpec, Pattern>();

/** Compiles a pattern, or finds it if that has been done already. An act of a routine is compiled before it is needed. */
export function patternOf(spec: PatternSpec): Pattern {
  const pattern = known.get(spec) ?? new Pattern(spec);
  known.set(spec, pattern);
  return pattern;
}
