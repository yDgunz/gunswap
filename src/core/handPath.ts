import { PatternError } from './errors';
import { vec, type Vec3 } from './vec3';

/**
 * Where a hand goes, in metres relative to the juggler: +x is outwards from the
 * centre line, +y is up and +z is back towards (and past) the body.
 */
export interface HandPath {
  /** Waypoints while holding a prop. The first is the catch and the last is the throw. */
  carry: Vec3[];
  /** Optional waypoints on the way to the next catch. */
  empty: Vec3[];
}

/**
 * Parses hand paths such as `(30)(10).(10)(30)`, written in centimetres.
 * Paths separated by `.` are used by successive throws, waypoints after `e` are
 * for the empty hand, `*4` uses a path four times, and `|` separates jugglers. Returns one list per juggler.
 */
export function parseHandPaths(text: string): HandPath[][] {
  return text.split('|').map((juggler) =>
    splitPaths(juggler).flatMap((text) => {
      const [, path, times = '1'] = /^(.*?)(?:\*(\d{1,3}))?$/.exec(text)!;
      const [carry, empty = '', ...extra] = path.split('e');
      if (extra.length) throw new PatternError('A hand path can only have one “e”');
      const result = { carry: parsePoints(carry), empty: parsePoints(empty) };
      if (result.carry.length === 0)
        throw new PatternError('A hand path looks like (30)(10), from catch to throw in cm');
      return new Array<HandPath>(Number(times)).fill(result);
    }),
  );
}

/** Splits on the dots between paths, but not on decimal points inside parentheses. */
const splitPaths = (text: string): string[] => text.replace(/\s/g, '').split(/\.(?![^(]*\))/);

function parsePoints(text: string): Vec3[] {
  const points: Vec3[] = [];
  const rest = text.replace(/\(([^()]*)\)/g, (_, body: string) => {
    const numbers = body.split(',').map((n) => (n === '' ? NaN : Number(n) / 100));
    if (numbers.length > 3 || !numbers.every(Number.isFinite))
      throw new PatternError(`(${body}) is not a hand position. Use (x), (x,y) or (x,y,z) in cm`);
    points.push(vec(...numbers));
    return '';
  });
  if (rest) throw new PatternError(`Unexpected “${rest}” in the hand path`);
  return points;
}
