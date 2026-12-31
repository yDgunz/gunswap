import type { Pattern } from '../core';

export interface SceneTheme {
  background: string;
  figure: string;
  surface: string;
  line: string;
  handle: string;
  /** How solid surfaces look. */
  surfaceOpacity: number;
  /** How bright the light that comes from everywhere is, as opposed to that of the props. */
  daylight: number;
  /** How bright edges are against the dark. */
  rim: string;
  /** How much the floor reflects the props, how brightly props light it up, and how dark shadows on it are. */
  mirror: number;
  pool: number;
  shadow: number;
}

export const SCENE_THEMES: Record<'light' | 'dark' | 'glow', SceneTheme> = {
  light: {
    background: '#f3f4f6',
    figure: '#c9cfda',
    surface: '#c3c9d3',
    line: '#6b7280',
    handle: '#7d8696',
    surfaceOpacity: 0.55,
    daylight: 1,
    rim: '#000000',
    mirror: 0,
    pool: 0,
    shadow: 0.13,
  },
  dark: {
    background: '#14161a',
    figure: '#596172',
    surface: '#3a404b',
    line: '#9aa3b2',
    handle: '#e8eaee',
    surfaceOpacity: 0.55,
    daylight: 1,
    rim: '#101319',
    mirror: 0,
    pool: 0,
    shadow: 0.3,
  },
  glow: {
    background: '#04050a',
    figure: '#171b26',
    surface: '#12151c',
    line: '#4a5262',
    handle: '#3a404c',
    surfaceOpacity: 0.16,
    daylight: 0.3,
    rim: '#2c3550',
    mirror: 0.8,
    pool: 0.011,
    shadow: 0,
  },
};

const MIXED = ['#e5484d', '#ffb224', '#2f7df6', '#12a594', '#8e4ec6', '#f76b15', '#e93d82', '#0ea5e9', '#65a30d'];

/** A colour for a note, the same in every octave. */
export const noteColor = (note: number): string => `hsl(${(note % 12) * 30}, 78%, 56%)`;

/** Ways to colour the props. "Path" gives props that follow one another the same colour. */
const PALETTES = {
  mixed: (prop: number, _path: number) => MIXED[prop % MIXED.length],
  path: (_prop: number, path: number) => MIXED[path % MIXED.length],
  red: () => '#e5484d',
  yellow: () => '#ffb224',
  blue: () => '#2f7df6',
  white: () => '#f4f4f5',
};

export type Palette = keyof typeof PALETTES;

/** A colour for each prop. In a routine they are chosen by `tints`, since paths change all the time. */
export const colorsOf = (pattern: Pattern, palette: Palette, tints?: number[]): string[] =>
  pattern.props.map(({ orbit }, i) => PALETTES[palette](tints?.[i] ?? i, tints?.[i] ?? orbit));

/** A colour for a whole path, which has to be neutral if props of several colours share it. */
export const pathColor = (palette: Palette, path: number): string | undefined =>
  palette === 'mixed' ? undefined : PALETTES[palette](path, path);
