import { PatternError } from './errors';
import { normalize, vec, type Vec3 } from './vec3';

/**
 * Where a hand goes, in metres relative to the juggler: +x is outwards from the
 * centre line, +y is up and +z is back towards (and past) the body.
 */
export interface HandPath {
  /** Waypoints while holding a prop. The first is the catch and the last is the throw. */
  carry: Vec3[];
  /** Which way a club points at each of those, if it says. The same axes, but only the direction matters. */
  aims: (Vec3 | undefined)[];
  /** Optional waypoints on the way to the next catch. */
  empty: Vec3[];
}

/**
 * Parses hand paths such as `(30)(10).(10)(30)`, written in centimetres.
 * Paths separated by `.` are used by successive throws, waypoints after `e` are
 * for the empty hand, `*4` uses a path four times, `{0,1,0}` after a waypoint points a club that way there, and `|` separates jugglers. Returns one list per juggler.
 */
export function parseHandPaths(text: string): HandPath[][] {
  return text.split('|').map((juggler) =>
    splitPaths(juggler).flatMap((text) => {
      const [, path, times = '1'] = /^(.*?)(?:\*(\d{1,3}))?$/.exec(text)!;
      const [carry, empty = '', ...extra] = path.split('e');
      if (extra.length) throw new PatternError('A hand path can only have one “e”');
      const [held, free] = [parsePoints(carry), parsePoints(empty)];
      if (held.points.length === 0)
        throw new PatternError('A hand path looks like (30)(10), from catch to throw in cm');
      if (held.aims[0] || held.aims.at(-1) || free.aims.some(Boolean))
        throw new PatternError('A club can only be pointed in between its catch and its throw');
      const result = { carry: held.points, aims: held.aims, empty: free.points };
      return new Array<HandPath>(Number(times)).fill(result);
    }),
  );
}

/** Splits on the dots between paths, but not on decimal points inside brackets. */
export const splitPaths = (text: string): string[] => text.replace(/\s/g, '').split(/\.(?![^(]*\)|[^{]*\})/);

function parsePoints(text: string): { points: Vec3[]; aims: (Vec3 | undefined)[] } {
  const points: Vec3[] = [];
  const aims: (Vec3 | undefined)[] = [];
  const rest = text.replace(/\(([^()]*)\)(?:\{([^{}]*)\})?/g, (_, body: string, aim?: string) => {
    const numbers = body.split(',').map((n) => (n === '' ? NaN : Number(n) / 100));
    if (numbers.length > 3 || !numbers.every(Number.isFinite))
      throw new PatternError(`(${body}) is not a hand position. Use (x), (x,y) or (x,y,z) in cm`);
    points.push(vec(...numbers));
    aims.push(aim === undefined ? undefined : parseAim(aim));
    return '';
  });
  if (rest) throw new PatternError(`Unexpected “${rest}” in the hand path`);
  return { points, aims };
}

function parseAim(text: string): Vec3 {
  const numbers = text.split(',').map((n) => (n === '' ? NaN : Number(n)));
  if (numbers.length !== 3 || !numbers.every(Number.isFinite) || !numbers.some(Boolean))
    throw new PatternError(`{${text}} is not a direction. Use {x,y,z}, such as {0,1,0} for up`);
  return normalize(vec(...numbers));
}
