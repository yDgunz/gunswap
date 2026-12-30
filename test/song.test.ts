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

describe('songs', () => {
  it.each(SONG_EXAMPLES.map((e) => [e.name, e.spec] as const))('%s is played note for note, in time', (name, spec) => {
    const pattern = new Pattern(spec);
    const { beat } = spec;
    const written = SONGS[name].notes.split(/[\s|]+/).filter(Boolean);
    expect(pattern.period).toBeCloseTo(written.length * beat, 9);
    expect(pattern.props).toHaveLength(SONGS[name].balls);

    const bounces = pattern.bouncesBetween(0, pattern.period).sort((a, b) => a.time - b.time);
    const heard = written.map(() => '-');
    // Every bounce comes the same part of the way through a beat.
    const offset = bounces[0].time - written.findIndex((n) => n !== '-') * beat;
    expect(offset).toBeGreaterThan(0);
    for (const { time, surface } of bounces) {
      const at = Math.round((time - offset) / beat);
      expect(Math.abs(time - offset - at * beat)).toBeLessThan(0.001);
      heard[at] = noteName(spec.surfaces[surface].note!);
    }
    expect(heard).toEqual(written);
  });

  it('says so when a tune can’t be played', () => {
    expect(() => composeSong({ notes: 'C4 X4', balls: 5 })).toThrow('X4 is not a note');
    expect(() => composeSong({ notes: 'C4 D4', balls: 3, beat: 3 })).toThrow(PatternError);
    expect(() => composeSong({ notes: 'C4 C#4 D4 D#4 E4 F4 F#4 G4 G#4 A4 A#4', balls: 5 })).toThrow('10 different notes');
  });
});
