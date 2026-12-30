import { describe, expect, it } from 'vitest';
import { composeSong, noteName, noteNumber, Pattern, PatternError, readPart } from '../src/core';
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

describe('songs', () => {
  it.each(SONG_EXAMPLES.map((e) => [e.name, e.spec] as const))('%s is played note for note, in time', (name, spec) => {
    const pattern = new Pattern(spec);
    const { beat } = spec;
    const parts = [SONGS[name].notes, SONGS[name].chords!].map((part) => readPart(part).map((b) => b.notes));
    expect(pattern.period).toBeCloseTo(parts[0].length * beat, 9);

    const bounces = pattern.bouncesBetween(0, pattern.period).sort((a, b) => a.time - b.time);
    const heard = parts.map((part) => part.map((): number[] => []));
    // Every bounce of the tune comes the same part of the way through a beat.
    const offset = bounces.find((b) => b.juggler === 0)!.time - parts[0].findIndex((n) => n.length) * beat;
    expect(offset).toBeGreaterThan(0);
    for (const { time, surface, juggler } of bounces) {
      const at = Math.round((time - offset) / beat);
      expect(Math.abs(time - offset - at * beat)).toBeLessThan(0.0015);
      heard[juggler][at].push(spec.surfaces[surface].note!);
    }
    for (const chord of heard.flat()) chord.sort((a, b) => a - b);
    expect(heard).toEqual(parts);
  });

  it.each(Object.entries(SONGS))('%s has passing, chords, and no notes that clash', (_, { notes, chords }) => {
    const [tune, under] = [readPart(notes), readPart(chords!)];
    expect(tune.filter((b) => b.pass).length).toBeGreaterThan(3);
    expect(under.filter((b) => b.notes.length === 3).length).toBeGreaterThan(3);
    const clashes = tune.flatMap((b, i) =>
      b.notes.flatMap((n) => under[i].notes.filter((m) => [1, 2, 6, 10, 11].includes((n - m) % 12)).map((m) => `${i}: ${noteName(n)} ${noteName(m)}`)),
    );
    expect(clashes).toEqual([]);
  });

  it('swap a ball for a ball in every pass, and throw chords from one hand', () => {
    for (const { spec } of SONG_EXAMPLES) {
      const { visits } = new Pattern(spec).schedule;
      const passes = [0, 1].map((j) => visits.filter((v) => v.juggler === j).flatMap((v) => v.tosses.filter((t) => t.spec.pass !== undefined)));
      expect(passes[0].length).toBe(passes[1].length);
      const strums = visits.filter((v) => v.juggler === 1 && v.tosses.some((t) => t.spec.bounce));
      expect(new Set(strums.map((v) => v.side)).size).toBe(1);
      for (const v of strums) expect(v.tosses.filter((t) => t.spec.bounce)).toHaveLength(3);
    }
  });

  it('can be a solo', () => {
    const pattern = new Pattern(composeSong({ notes: 'C4 D4 E4 -', balls: 3 }));
    expect(pattern.jugglerCount).toBe(1);
    expect(pattern.bouncesBetween(0, pattern.period)).toHaveLength(3);
  });

  it.each([
    ['X4 is not a note', { notes: 'C4 X4' }],
    ['The chords have 1 beats', { notes: 'C4 D4', chords: 'C4' }],
    ['Chords have to be on even beats', { notes: 'C4 D4', chords: '- C3+E3' }],
    ['Passes have to be on even beats', { notes: 'C4 D4>', chords: 'C3+E3 -' }],
    ['Passing needs a second juggler', { notes: 'C4> D4' }],
    ['no way to play', { notes: 'C4 D4', beat: 3 }],
  ])('says so when a song can’t be played: %s', (message, song) => {
    expect(() => composeSong({ ...song, balls: 3 })).toThrow(message);
  });
});
