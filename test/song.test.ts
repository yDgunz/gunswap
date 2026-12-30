import { describe, expect, it } from 'vitest';
import { composeSong, noteName, noteNumber, Pattern, PatternError } from '../src/core';
import { SONG_EXAMPLES, SONGS } from '../src/library/songs';

describe('notes', () => {
  it('have names and numbers', () => {
    expect(noteNumber('C4')).toBe(60);
    expect(noteNumber('A4')).toBe(69);
    expect(noteNumber('F#3')).toBe(54);
    for (let n = 21; n < 109; n++) expect(noteNumber(noteName(n))).toBe(n);
    for (const name of ['H4', 'E#4', 'C', '4']) expect(() => noteNumber(name)).toThrow(PatternError);
  });
});

const ROUNDS = ['Row, Row, Row Your Boat', 'Frère Jacques'];

describe('songs', () => {
  it.each(SONG_EXAMPLES.map((e) => [e.name, e.spec] as const))('%s is played note for note, in time', (name, spec) => {
    const pattern = new Pattern(spec);
    const { beat } = spec;
    const { notes, harmony, balls } = SONGS[name];
    const parts = [notes, harmony!].map((part) => part.split(/[\s|]+/).filter(Boolean));
    expect(pattern.period).toBeCloseTo(parts[0].length * beat, 9);
    expect(pattern.props).toHaveLength(2 * balls);

    const bounces = pattern.bouncesBetween(0, pattern.period).sort((a, b) => a.time - b.time);
    const heard = parts.map((part) => part.map(() => '-'));
    // Every bounce comes the same part of the way through a beat, whoever it is for.
    const offset = bounces[0].time - parts[0].findIndex((_, i) => parts.some((p) => p[i] !== '-')) * beat;
    expect(offset).toBeGreaterThan(0);
    for (const { time, surface, juggler } of bounces) {
      const at = Math.round((time - offset) / beat);
      expect(Math.abs(time - offset - at * beat)).toBeLessThan(0.001);
      heard[juggler][at] = noteName(spec.surfaces[surface].note!);
    }
    expect(heard).toEqual(parts);

    // The harmony is on higher panels, so it is softer.
    const speeds = [0, 1].map((j) => bounces.filter((b) => b.juggler === j).map((b) => b.speed));
    expect(Math.max(...speeds[1])).toBeLessThan(Math.min(...speeds[0]));
  });

  it.each(Object.entries(SONGS))('%s has no notes that clash', (name, { notes, harmony }) => {
    const [tune, under] = [notes, harmony!].map((part) => part.split(/[\s|]+/).filter(Boolean));
    const clashes = tune.flatMap((n, i) => {
      if (n === '-' || under[i] === '-') return [];
      const interval = Math.abs(noteNumber(n) - noteNumber(under[i])) % 12;
      return [1, 2, 6, 10, 11].includes(interval) ? [`${i}: ${n} ${under[i]}`] : [];
    });
    // The parts of a round do brush past each other now and then, on the way from one note to the next.
    if (ROUNDS.includes(name)) expect(clashes.length).toBeLessThan(3);
    else expect(clashes).toEqual([]);
  });

  it('can be a solo', () => {
    const pattern = new Pattern(composeSong({ notes: 'C4 D4 E4 -', balls: 3 }));
    expect(pattern.jugglerCount).toBe(1);
    expect(pattern.bouncesBetween(0, pattern.period)).toHaveLength(3);
  });

  it('says so when a tune can’t be played', () => {
    expect(() => composeSong({ notes: 'C4 X4', balls: 5 })).toThrow('X4 is not a note');
    expect(() => composeSong({ notes: 'C4 D4', balls: 3, beat: 3 })).toThrow(PatternError);
    expect(() => composeSong({ notes: 'C4 D4', harmony: 'C4', balls: 5 })).toThrow('The harmony has 1 beats');
  });
});
