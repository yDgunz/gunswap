import { composeSong, type PatternSpec, type Song } from '../core';

/**
 * Traditional tunes, all long out of copyright. A dash carries on the note before, or is a rest,
 * and an arrow is a pass to the juggler who plays the chords.
 */
export const SONGS: Record<string, Song> = {
  'Mary Had a Little Lamb': {
    balls: 3,
    notes: `
      E4 D4 C4 D4> | E4 E4 E4 -> | D4 D4 D4 -> | E4 G4 G4 -> |
      E4 D4 C4 D4> | E4 E4 E4 E4> | D4 D4 E4 D4> | C4 - - ->`,
    chords: `
      C3+E3+G3 - - - | C3+E3+G3 - - - | B2+D3+G3 - - - | C3+E3+G3 - - - |
      C3+E3+G3 - - - | C3+E3+G3 - - - | B2+D3+G3 - - - | C3+E3+G3 - - -`,
  },
  'Twinkle, Twinkle, Little Star': {
    balls: 5,
    notes: `
      C4 C4 G4> G4 | A4 A4 G4> - | F4 F4 E4> E4 | D4 D4 C4 - |
      G4 G4 F4> F4 | E4 E4 D4 - | G4 G4 F4> F4 | E4 E4 D4 - |
      C4 C4 G4> G4 | A4 A4 G4> - | F4 F4 E4> E4 | D4 D4 C4 -`,
    chords: `
      C3+E3+G3 - - - | C3+F3+A3 - - - | C3+F3+A3 - - - | B2+D3+G3 - - - |
      C3+E3+G3 - - - | C3+E3+G3 - - - | C3+E3+G3 - - - | C3+E3+G3 - - - |
      C3+E3+G3 - - - | C3+F3+A3 - - - | C3+F3+A3 - - - | B2+D3+G3 - - -`,
  },
  'When the Saints Go Marching In': {
    balls: 5,
    notes: `
      - C4 E4> F4 | G4 - -> - | - C4 E4> F4 | G4 - -> - |
      - C4 E4> F4 | G4 - E4> - | C4 - E4> - | D4 - -> - |
      - E4 E4> D4 | C4 - - C4 | E4 - G4> G4 | F4 - -> - |
      - - E4> F4 | G4 - E4> - | C4 - D4 - | C4 - -> -`,
    chords: `
      C3+E3+G3 - - - | C3+E3+G3 - - - | C3+E3+G3 - - - | C3+E3+G3 - - - |
      C3+E3+G3 - - - | C3+E3+G3 - - - | C3+E3+G3 - - - | B2+D3+G3 - - - |
      C3+E3+G3 - - - | C3+E3+G3 - - - | C3+E3+G3 - - - | C3+F3+A3 - - - |
      C3+F3+A3 - - - | C3+E3+G3 - - - | C3+E3+G3 - - - | C3+E3+G3 - - -`,
  },
  'Row, Row, Row Your Boat': {
    balls: 5,
    notes: `
      C4 - - C4 - - | C4 - D4 E4> - - | E4 - D4 E4> - F4 | G4 - - -> - - |
      C5 C5 C5 G4> G4 G4 | E4 E4 E4 C4 C4 C4 | G4 - F4 E4> - D4 | C4 - - -> - -`,
    chords: `
      C3+E3+G3 - - - - - | C3+E3+G3 - - - - - | C3+E3+G3 - - - - - | C3+E3+G3 - - - - - |
      C3+E3+G3 - - - - - | C3+E3+G3 - - - - - | B2+D3+G3 - - - - - | C3+E3+G3 - - - - -`,
  },
  'Frère Jacques': {
    balls: 7,
    notes: `
      C4 - D4 - E4> - C4 - | C4 - D4 - E4> - C4 - |
      E4 - F4 - G4> - - - | E4 - F4 - G4> - - - |
      G4 A4 G4 F4 E4> - C4 - | G4 A4 G4 F4 E4> - C4 - |
      C4 - G3 - C4> - - - | C4 - G3 - C4> - - -`,
    chords: `
      C3+E3+G3 - - - - - - - | C3+E3+G3 - - - - - - - | C3+E3+G3 - - - - - - - | C3+E3+G3 - - - - - - - |
      C3+E3+G3 - - - - - - - | C3+E3+G3 - - - - - - - | C3+E3+G3 - - - - - - - | C3+E3+G3 - - - - - - -`,
  },
  'Ode to Joy': {
    balls: 7,
    notes: `
      E4 - E4 - F4> - G4 - | G4 - F4 - E4> - D4 - | C4 - C4 - D4 - E4 - | E4 - - D4 D4 - - - |
      E4 - E4 - F4> - G4 - | G4 - F4 - E4> - D4 - | C4 - C4 - D4 - E4 - | D4 - - C4 C4 - - - |
      D4 - D4 - E4> - C4 - | D4 - E4 F4 E4> - C4 - | D4 - E4 F4 E4> - D4 - | C4 - D4 - G3 - - - |
      E4 - E4 - F4> - G4 - | G4 - F4 - E4> - D4 - | C4 - C4 - D4 - E4 - | D4 - - C4 C4 - - -`,
    chords: `
      C3+E3+G3 - - - - - - - | B2+D3+G3 - - - - - - - | C3+E3+G3 - - - - - - - | C3+E3+G3 - - - - - - - |
      C3+E3+G3 - - - - - - - | B2+D3+G3 - - - - - - - | C3+E3+G3 - - - - - - - | B2+D3+G3 - - - - - - - |
      B2+D3+G3 - - - - - - - | B2+D3+G3 - - - - - - - | B2+D3+G3 - - - - - - - | C3+E3+G3 - - - - - - - |
      C3+E3+G3 - - - - - - - | B2+D3+G3 - - - - - - - | C3+E3+G3 - - - - - - - | B2+D3+G3 - - - - - - -`,
  },
  'Jingle Bells': {
    balls: 7,
    notes: `
      E4 - E4 - E4> - - - | E4 - E4 - E4> - - - | E4 - G4 - C4 - - D4 | E4 - - - -> - - - |
      F4 - F4 - F4 - - F4 | F4 - E4 - E4> - E4 E4 | E4 - D4 - D4 - E4 - | D4 - - - G4> - - - |
      E4 - E4 - E4> - - - | E4 - E4 - E4> - - - | E4 - G4 - C4 - - D4 | E4 - - - -> - - - |
      F4 - F4 - F4 - - F4 | F4 - E4 - E4> - E4 E4 | G4 - G4 - F4 - D4 - | C4 - - - -> - - -`,
    chords: `
      C3+E3+G3 - - - - - - - | C3+E3+G3 - - - - - - - | C3+E3+G3 - - - - - - - | C3+E3+G3 - - - - - - - |
      C3+F3+A3 - - - - - - - | C3+F3+A3 - - - - - - - | C3+E3+G3 - - - - - - - | B2+D3+G3 - - - - - - - |
      C3+E3+G3 - - - - - - - | C3+E3+G3 - - - - - - - | C3+E3+G3 - - - - - - - | C3+E3+G3 - - - - - - - |
      C3+F3+A3 - - - - - - - | C3+F3+A3 - - - - - - - | B2+D3+G3 - - - - - - - | C3+E3+G3 - - - - - - -`,
  },
};

export const SONG_EXAMPLES: { name: string; spec: PatternSpec; detail: string }[] = Object.entries(SONGS).map(
  ([name, song]) => ({ name, spec: composeSong(song), detail: '2 jugglers' }),
);
