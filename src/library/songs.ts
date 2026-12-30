import { composeSong, roundOf, type PatternSpec, type Song } from '../core';

/** A song that may be a round: someone else joins in after so many beats, an octave down. */
type Entry = Song & { round?: number };

/** Traditional tunes, all long out of copyright. A dash carries on the note before, or is a rest. */
const ENTRIES: Record<string, Entry> = {
  'Mary Had a Little Lamb': {
    balls: 3,
    notes: `
      E4 D4 C4 D4 | E4 E4 E4 - | D4 D4 D4 - | E4 G4 G4 - |
      E4 D4 C4 D4 | E4 E4 E4 E4 | D4 D4 E4 D4 | C4 - - -`,
    harmony: `
      C4 B3 A3 B3 | C4 C4 C4 - | B3 B3 B3 - | C4 E4 E4 - |
      C4 B3 A3 B3 | C4 C4 C4 C4 | B3 B3 C4 B3 | E3 - - -`,
  },
  'Twinkle, Twinkle, Little Star': {
    balls: 5,
    notes: `
      C4 C4 G4 G4 | A4 A4 G4 - | F4 F4 E4 E4 | D4 D4 C4 - |
      G4 G4 F4 F4 | E4 E4 D4 - | G4 G4 F4 F4 | E4 E4 D4 - |
      C4 C4 G4 G4 | A4 A4 G4 - | F4 F4 E4 E4 | D4 D4 C4 -`,
    harmony: `
      C3 G3 E3 G3 | F3 A3 E3 G3 | F3 A3 E3 G3 | G3 B3 C3 - |
      E3 G3 F3 A3 | E3 G3 B3 G3 | E3 G3 F3 A3 | E3 G3 B3 G3 |
      C3 G3 E3 G3 | F3 A3 E3 G3 | F3 A3 E3 G3 | G3 B3 C3 -`,
  },
  'When the Saints Go Marching In': {
    balls: 5,
    notes: `
      - C4 E4 F4 | G4 - - - | - C4 E4 F4 | G4 - - - |
      - C4 E4 F4 | G4 - E4 - | C4 - E4 - | D4 - - - |
      - E4 E4 D4 | C4 - - C4 | E4 - G4 G4 | F4 - - - |
      - - E4 F4 | G4 - E4 - | C4 - D4 - | C4 - - -`,
    harmony: `
      G3 - - - | C3 C3 E3 F3 | G3 - - - | C3 C3 E3 F3 |
      G3 - - - | C3 - G3 - | A3 - G3 - | G3 - B3 G3 |
      C3 - G3 - | E3 - G3 E3 | C3 - E3 - | F3 - A3 - |
      F3 - G3 - | C3 - G3 - | E3 - G3 - | C3 - - -`,
  },
  'Row, Row, Row Your Boat': {
    balls: 5,
    notes: `
      C4 - - C4 - - | C4 - D4 E4 - - | E4 - D4 E4 - F4 | G4 - - - - - |
      C5 C5 C5 G4 G4 G4 | E4 E4 E4 C4 C4 C4 | G4 - F4 E4 - D4 | C4 - - - - -`,
    round: 12,
  },
  'Frère Jacques': {
    balls: 7,
    notes: `
      C4 - D4 - E4 - C4 - | C4 - D4 - E4 - C4 - |
      E4 - F4 - G4 - - - | E4 - F4 - G4 - - - |
      G4 A4 G4 F4 E4 - C4 - | G4 A4 G4 F4 E4 - C4 - |
      C4 - G3 - C4 - - - | C4 - G3 - C4 - - -`,
    round: 16,
  },
  'Ode to Joy': {
    balls: 7,
    notes: `
      E4 - E4 - F4 - G4 - | G4 - F4 - E4 - D4 - | C4 - C4 - D4 - E4 - | E4 - - D4 D4 - - - |
      E4 - E4 - F4 - G4 - | G4 - F4 - E4 - D4 - | C4 - C4 - D4 - E4 - | D4 - - C4 C4 - - - |
      D4 - D4 - E4 - C4 - | D4 - E4 F4 E4 - C4 - | D4 - E4 F4 E4 - D4 - | C4 - D4 - G3 - - - |
      E4 - E4 - F4 - G4 - | G4 - F4 - E4 - D4 - | C4 - C4 - D4 - E4 - | D4 - - C4 C4 - - -`,
    harmony: `
      C4 - C4 - D4 - E4 - | E4 - D4 - C4 - B3 - | E3 - E3 - G3 - C4 - | C4 - - B3 B3 - - - |
      C4 - C4 - D4 - E4 - | E4 - D4 - C4 - B3 - | E3 - E3 - G3 - C4 - | G3 - - E3 E3 - - - |
      B3 - B3 - C4 - E3 - | B3 - C4 D4 C4 - E3 - | B3 - C4 D4 C4 - B3 - | E3 - G3 - B3 - - - |
      C4 - C4 - D4 - E4 - | E4 - D4 - C4 - B3 - | E3 - E3 - G3 - C4 - | G3 - - E3 E3 - - -`,
  },
  'Jingle Bells': {
    balls: 7,
    notes: `
      E4 - E4 - E4 - - - | E4 - E4 - E4 - - - | E4 - G4 - C4 - - D4 | E4 - - - - - - - |
      F4 - F4 - F4 - - F4 | F4 - E4 - E4 - E4 E4 | E4 - D4 - D4 - E4 - | D4 - - - G4 - - - |
      E4 - E4 - E4 - - - | E4 - E4 - E4 - - - | E4 - G4 - C4 - - D4 | E4 - - - - - - - |
      F4 - F4 - F4 - - F4 | F4 - E4 - E4 - E4 E4 | G4 - G4 - F4 - D4 - | C4 - - - - - - -`,
    harmony: `
      C4 - C4 - C4 - - - | C4 - C4 - C4 - - - | C4 - E4 - E3 - - G3 | C4 - G3 - C4 - G3 - |
      A3 - A3 - A3 - - A3 | A3 - C4 - C4 - C4 C4 | C4 - B3 - B3 - C4 - | B3 - - - D4 - - - |
      C4 - C4 - C4 - - - | C4 - C4 - C4 - - - | C4 - E4 - E3 - - G3 | C4 - G3 - C4 - G3 - |
      A3 - A3 - A3 - - A3 | A3 - C4 - C4 - C4 C4 | E4 - E4 - D4 - B3 - | E3 - - - - - - -`,
  },
};

export const SONGS: Record<string, Song> = Object.fromEntries(
  Object.entries(ENTRIES).map(([name, { round, ...song }]) => [
    name,
    round ? { ...song, harmony: roundOf(song.notes, { beats: round, semitones: -12 }) } : song,
  ]),
);

export const SONG_EXAMPLES: { name: string; spec: PatternSpec; detail: string }[] = Object.entries(SONGS).map(
  ([name, song]) => ({ name, spec: composeSong(song), detail: `2 × ${song.balls} balls` }),
);
