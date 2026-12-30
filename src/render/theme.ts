export interface SceneTheme {
  background: string;
  figure: string;
  surface: string;
  line: string;
  handle: string;
}

export const SCENE_THEMES: Record<'light' | 'dark' | 'glow', SceneTheme> = {
  light: {
    background: '#f3f4f6',
    figure: '#c9cfda',
    surface: '#c3c9d3',
    line: '#6b7280',
    handle: '#7d8696',
  },
  dark: {
    background: '#14161a',
    figure: '#4d5461',
    surface: '#3a404b',
    line: '#9aa3b2',
    handle: '#e8eaee',
  },
  glow: {
    background: '#050609',
    figure: '#1c2029',
    surface: '#12151c',
    line: '#4a5262',
    handle: '#3a404c',
  },
};

const MIXED = ['#e5484d', '#ffb224', '#2f7df6', '#12a594', '#8e4ec6', '#f76b15', '#e93d82', '#0ea5e9', '#65a30d'];

/** Ways to colour the props. "Path" gives props that follow one another the same colour. */
export const PALETTES = {
  mixed: (prop: number, _path: number) => MIXED[prop % MIXED.length],
  path: (_prop: number, path: number) => MIXED[path % MIXED.length],
  red: () => '#e5484d',
  yellow: () => '#ffb224',
  blue: () => '#2f7df6',
  white: () => '#f4f4f5',
};

export type Palette = keyof typeof PALETTES;
