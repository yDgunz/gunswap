import { describe, expect, it } from 'vitest';
import { DEFAULT_SPEC } from '../src/core';
import { EXAMPLES } from '../src/library/examples';
import { fromQuery, toQuery } from '../src/ui/link';

describe('links', () => {
  it.each(EXAMPLES.flatMap((g) => g.examples).map((e) => [e.name, e.spec] as const))('%s survives', (_, spec) =>
    expect(fromQuery(toQuery(spec))).toEqual(spec),
  );

  it('stays short and readable', () => {
    expect(toQuery({ ...DEFAULT_SPEC, siteswap: '(6x,4)*' })).toBe('?siteswap=(6x,4)*');
  });

  it('ignores nonsense', () => {
    expect(fromQuery('')).toBeUndefined();
    expect(fromQuery('?siteswap=3&beat=x&dwell=99&props=cat&surfaces=1,2')).toEqual(DEFAULT_SPEC);
  });
});
