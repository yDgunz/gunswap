import { describe, expect, it } from 'vitest';
import { buildSchedule, parseSiteswap } from '../src/core';
import { parseHandPaths } from '../src/core/handPath';

const schedule = (text: string, path = '(30)(10)') =>
  buildSchedule(parseSiteswap(text), parseHandPaths(path), 'right');
const values = (text: string) =>
  parseSiteswap(text).jugglers.map((beats) => beats.map((b) => b.throws.map((t) => t.value)));

describe('parseSiteswap', () => {
  it('reads async, sync and multiplex throws', () => {
    expect(values('a31')).toEqual([[[10], [3], [1]]]);
    expect(values('[54]24')).toEqual([[[5, 4], [2], [4]]]);
    expect(parseSiteswap('(4,2x)(4,4)!').length).toBe(3);
  });

  it('expands * by swapping hands', () => {
    const [beats] = parseSiteswap('(4,2x)*').jugglers;
    expect(beats.map((b) => [b.beat, b.side, b.throws[0].value])).toEqual([
      [0, 'left', 4], [0, 'right', 2], [2, 'left', 2], [2, 'right', 4],
    ]);
  });

  it('reads both ways of writing passing patterns', () => {
    const strip = (text: string) =>
      JSON.stringify(parseSiteswap(text), (key, value) => (key === 'at' || key === 'end' ? undefined : value));
    expect(values('<3P3|3P3>')).toEqual([[[3], [3]], [[3], [3]]]);
    expect(values('<3P2|3P3|3P1>')).toEqual([[[3]], [[3]], [[3]]]);
    expect(strip('<3P33|3P33>')).toBe(strip('<3P|3P><3|3><3|3>'));
  });

  it('reads modifiers in any order', () => {
    const [t] = parseSiteswap('5S{2,.1,.1,1}B{HL201}D{.5}C{C}T{P}').jugglers[0][0].throws;
    expect(t).toMatchObject({
      spin: { turns: 2, handle: [0.1, 0.1, 1] },
      bounce: { style: 'hyperlift', surfaces: [0, 1] },
      dwell: 0.5,
      catch: 'claw',
      toss: 'penguin',
    });
    expect(parseSiteswap('5B{2}').jugglers[0][0].throws[0].bounce).toEqual({ style: undefined, surfaces: [0, 0] });
  });

  it('holds plain 2s only', () => {
    const held = (text: string) => parseSiteswap(text).jugglers[0][0].throws[0].held;
    expect(held('2')).toBe(true);
    expect(held('2A')).toBe(false);
    expect(held('(2x,2x)')).toBe(false);
  });

  it('ignores spaces', () => expect(values(' 5 3 1 ')).toEqual(values('531')));

  it.each(['', '(6x,)*', '<3>', '<3|3><3|3|3>', '<33|3>', '5!', '[3', '3B{Q}', '3S{x}', '3D{9}', '53*'])(
    'rejects %j',
    (text) => expect(() => parseSiteswap(text)).toThrow(expect.objectContaining({ name: 'PatternError' })),
  );
});

describe('buildSchedule', () => {
  it.each(['3', '531', '97531', '(6x,4)*', '[33]33', '<3P3|3P3>', '<4P3|34P>', '24A', '[22]2'])('accepts %s', (text) =>
    expect(() => schedule(text)).not.toThrow(),
  );

  it.each([
    ['543', /lands where another prop/],
    ['52', /average/],
    ['(3,3)', /even/],
    ['3P', /more than one juggler/],
    ['<3P|3P|3P>', /who the pass is to/],
    ['<3P9|3|3>', /no juggler 9/],
    ['0', /nothing to juggle/],
  ])('explains what is wrong with %s', (text, message) => expect(() => schedule(text)).toThrow(message));

  it('splits props into orbits', () => {
    expect(schedule('51').orbits.map((o) => o.props)).toEqual([3]);
    expect(schedule('441').propCount).toBe(3);
    expect(schedule('4').orbits.map((o) => o.props)).toEqual([2, 2]);
  });

  it('repeats until hand paths line up, without spending one on a 0', () => {
    expect(schedule('3', '(1).(2).(3)').period).toBe(6);
    expect(schedule('(4,4)(4,0)', '(1).(2).(3)').period).toBe(4);
  });
});

describe('parseHandPaths', () => {
  it('reads centimetres, decimals, empty-hand waypoints and jugglers', () => {
    const [first, second] = parseHandPaths('(2.5,5)(-30).(10,0,50)e(20,-5)|(1)');
    expect(first).toHaveLength(2);
    expect(first[0].carry[0]).toEqual({ x: 0.025, y: 0.05, z: 0 });
    expect(first[1].empty).toHaveLength(1);
    expect(second).toHaveLength(1);
  });

  it('reads which way to point a club', () => {
    const [[first, second]] = parseHandPaths('(30)(20,5){0,.5,0}(10).(30)(10)');
    expect(first.aims).toEqual([undefined, { x: 0, y: 1, z: 0 }, undefined]);
    expect(second.aims).toEqual([undefined, undefined]);
  });

  it.each(['(1){0,1,0}(2)', '(1)(2){0,1,0}', '(1)(2){0,1}(3)', '(1)(2){0,0,0}(3)', '(1)(2)e(3){0,1,0}', '{0,1,0}(1)', '', '30', '(a)', '(1,2,3,4)', '(10).', '(1,)'])('rejects %j', (text) =>
    expect(() => parseHandPaths(text)).toThrow(expect.objectContaining({ name: 'PatternError' })),
  );
});
