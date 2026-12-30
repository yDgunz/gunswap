import { composeSong, type PatternSpec, type Song } from '../core';

/** Traditional tunes, all long out of copyright. A dash carries on the note before, or is a rest. */
export const SONGS: Record<string, Song> = {
  'Mary Had a Little Lamb': {
    balls: 3,
    notes: `
      E4 D4 C4 D4 | E4 E4 E4 - | D4 D4 D4 - | E4 G4 G4 - |
      E4 D4 C4 D4 | E4 E4 E4 E4 | D4 D4 E4 D4 | C4 - - -`,
  },
  'Twinkle, Twinkle, Little Star': {
    balls: 5,
    notes: `
      C4 C4 G4 G4 | A4 A4 G4 - | F4 F4 E4 E4 | D4 D4 C4 - |
      G4 G4 F4 F4 | E4 E4 D4 - | G4 G4 F4 F4 | E4 E4 D4 - |
      C4 C4 G4 G4 | A4 A4 G4 - | F4 F4 E4 E4 | D4 D4 C4 -`,
  },
  'When the Saints Go Marching In': {
    balls: 5,
    notes: `
      - C4 E4 F4 | G4 - - - | - C4 E4 F4 | G4 - - - |
      - C4 E4 F4 | G4 - E4 - | C4 - E4 - | D4 - - - |
      - E4 E4 D4 | C4 - - C4 | E4 - G4 G4 | F4 - - - |
      - - E4 F4 | G4 - E4 - | C4 - D4 - | C4 - - -`,
  },
  'Row, Row, Row Your Boat': {
    balls: 5,
    notes: `
      C4 - - C4 - - | C4 - D4 E4 - - | E4 - D4 E4 - F4 | G4 - - - - - |
      C5 C5 C5 G4 G4 G4 | E4 E4 E4 C4 C4 C4 | G4 - F4 E4 - D4 | C4 - - - - -`,
  },
  'Frère Jacques': {
    balls: 7,
    notes: `
      C4 - D4 - E4 - C4 - | C4 - D4 - E4 - C4 - |
      E4 - F4 - G4 - - - | E4 - F4 - G4 - - - |
      G4 A4 G4 F4 E4 - C4 - | G4 A4 G4 F4 E4 - C4 - |
      C4 - G3 - C4 - - - | C4 - G3 - C4 - - -`,
  },
  'Ode to Joy': {
    balls: 7,
    notes: `
      E4 - E4 - F4 - G4 - | G4 - F4 - E4 - D4 - | C4 - C4 - D4 - E4 - | E4 - - D4 D4 - - - |
      E4 - E4 - F4 - G4 - | G4 - F4 - E4 - D4 - | C4 - C4 - D4 - E4 - | D4 - - C4 C4 - - - |
      D4 - D4 - E4 - C4 - | D4 - E4 F4 E4 - C4 - | D4 - E4 F4 E4 - D4 - | C4 - D4 - G3 - - - |
      E4 - E4 - F4 - G4 - | G4 - F4 - E4 - D4 - | C4 - C4 - D4 - E4 - | D4 - - C4 C4 - - -`,
  },
  'Jingle Bells': {
    balls: 7,
    notes: `
      E4 - E4 - E4 - - - | E4 - E4 - E4 - - - | E4 - G4 - C4 - - D4 | E4 - - - - - - - |
      F4 - F4 - F4 - - F4 | F4 - E4 - E4 - E4 E4 | E4 - D4 - D4 - E4 - | D4 - - - G4 - - - |
      E4 - E4 - E4 - - - | E4 - E4 - E4 - - - | E4 - G4 - C4 - - D4 | E4 - - - - - - - |
      F4 - F4 - F4 - - F4 | F4 - E4 - E4 - E4 E4 | G4 - G4 - F4 - D4 - | C4 - - - - - - -`,
  },
};

export const SONG_EXAMPLES: { name: string; spec: PatternSpec; detail: string }[] = Object.entries(SONGS).map(
  ([name, song]) => ({ name, spec: composeSong(song), detail: `${song.balls} balls` }),
);
