import { DEFAULT_SPEC, type PatternSpec, type PropKind, type SurfaceSpec } from '../core';

/**
 * Patterns as readable query strings, such as `?siteswap=531&beat=0.24&props=club`.
 * Anything left at its default is left out.
 */
export function toQuery(spec: PatternSpec): string {
  const parts: [string, string][] = [['siteswap', spec.siteswap]];
  const put = (key: string, value: string, standard: string) => {
    if (value !== standard) parts.push([key, value]);
  };
  put('beat', `${spec.beat}`, `${DEFAULT_SPEC.beat}`);
  put('dwell', `${spec.dwell}`, `${DEFAULT_SPEC.dwell}`);
  put('path', spec.path, DEFAULT_SPEC.path);
  put('start', spec.startingSide, DEFAULT_SPEC.startingSide);
  put('props', spec.props.join(), DEFAULT_SPEC.props.join());
  put('bounciness', `${spec.bounciness}`, `${DEFAULT_SPEC.bounciness}`);
  put('jugglers', rows(spec.jugglers.map((j) => [j.x, j.z, j.facing])), '');
  put('surfaces', rows(spec.surfaces.map((s) => [s.x, s.y, s.z, s.tilt, s.heading, s.size, ...(s.note === undefined ? [] : [s.note])])), '');
  // These are legal in a query string, and far easier to read unescaped.
  const encode = (value: string) =>
    encodeURIComponent(value).replace(/%(28|29|2C|3B|7B|7D|5B|5D)/gi, decodeURIComponent);
  return `?${parts.map(([key, value]) => `${key}=${encode(value)}`).join('&')}`;
}

/** Reads a link, ignoring anything it doesn't recognise. Undefined if there is no pattern in it. */
export function fromQuery(query: string): PatternSpec | undefined {
  const params = new URLSearchParams(query);
  const siteswap = params.get('siteswap');
  if (!siteswap) return undefined;
  const number = (key: 'beat' | 'dwell' | 'bounciness', min: number, max: number) => {
    const value = Number(params.get(key) ?? NaN);
    return value >= min && value <= max ? value : DEFAULT_SPEC[key];
  };
  const props = (params.get('props') ?? '').split(',').filter(isProp);
  return {
    siteswap,
    beat: number('beat', 0.05, 2),
    dwell: number('dwell', 0.05, 1.95),
    path: params.get('path') ?? DEFAULT_SPEC.path,
    startingSide: params.get('start') === 'left' ? 'left' : 'right',
    props: props.length ? props : DEFAULT_SPEC.props,
    bounciness: number('bounciness', 0.05, 1),
    jugglers: parseRows(params.get('jugglers'), 3).map(([x, z, facing]) => ({ x, z, facing })),
    surfaces: parseRows(params.get('surfaces'), 6, 7).map(
      ([x, y, z, tilt, heading, size, note]): SurfaceSpec => ({
        x, y, z, tilt, heading, size, ...(isNote(note) && { note }),
      }),
    ),
  };
}

const isProp = (kind: string): kind is PropKind => ['ball', 'ring', 'club'].includes(kind);

const isNote = (note: number | undefined): boolean => Number.isInteger(note) && note! >= 0 && note! <= 127;

const rows = (values: number[][]): string => values.map((row) => row.join()).join(';');

const parseRows = (text: string | null, width: number, most = width): number[][] =>
  (text ?? '')
    .split(';')
    .map((row) => row.split(',').map((n) => (n.trim() ? Number(n) : NaN)))
    .filter((row) => row.length >= width && row.length <= most && row.every(Number.isFinite));
