import { parseSiteswap, throwChar, type HandBeat, type Notation, type Side, type Throw } from './notation';
import type { Pattern } from './pattern';
import { opposite } from './schedule';
import { mod } from './vec3';

/** A hand, on a beat. */
export interface Moment {
  juggler: number;
  side: Side;
  beat: number;
}

/** A throw at one particular time, as opposed to every time the pattern comes round. */
export interface TimedThrow extends Moment {
  spec: Throw;
  to: Moment;
  /** Missing for a 0, which is an empty hand. */
  prop?: number;
}

/** Everything thrown on the beats from `start` up to `end`, in order. */
export function timedThrows(pattern: Pattern, start: number, end: number): TimedThrow[] {
  const { schedule, notation, spec } = pattern;
  const result: TimedThrow[] = [];
  const repeat = (first: number, every: number, add: (beat: number) => void) => {
    for (let beat = start + mod(first - start, every); beat < end; beat += every) add(beat);
  };

  let prop = 0;
  for (const { tosses, props } of schedule.orbits) {
    // The props in an orbit follow one another, each a whole period ahead of the last.
    for (let i = 0; i < props; i++, prop++) {
      let along = tosses[0].from.beat - i * schedule.period;
      for (const { spec, beats, from, next } of tosses) {
        const thrower = prop;
        repeat(along, props * schedule.period, (beat) =>
          result.push({
            spec,
            prop: thrower,
            juggler: from.juggler,
            side: from.side,
            beat,
            to: { juggler: next.from.juggler, side: next.from.side, beat: beat + beats },
          }),
        );
        along += beats;
      }
    }
  }
  notation.jugglers.forEach((hands, juggler) => {
    for (const hand of hands) {
      for (const empty of hand.throws.filter((t) => t.value === 0)) {
        repeat(hand.beat, notation.length, (beat) => {
          const alternate = mod(beat, 2) === 0 ? spec.startingSide : opposite(spec.startingSide);
          const here = { juggler, side: hand.side === 'alternate' ? alternate : hand.side, beat };
          result.push({ ...here, spec: empty, to: here });
        });
      }
    }
  });
  return result.sort((a, b) => a.beat - b.beat || a.juggler - b.juggler);
}

const HIGHEST = 24;

/**
 * Makes two throws land where the other would have, and rewrites the siteswap to match.
 * This is the swap that siteswaps are named after: whatever is swapped, every hand still
 * gets as many props as it throws. Undefined if a prop would have to land before it is thrown.
 * Throws that end up lower than `bounceFrom` stop bouncing, as there is no time for it.
 */
export function swapLandings(pattern: Pattern, a: TimedThrow, b: TimedThrow, bounceFrom = 4): string | undefined {
  // Props on their way out don't land anywhere.
  if (a.spec.leaves || b.spec.leaves) return undefined;
  const swapped = [
    { from: a, to: b.to },
    { from: b, to: a.to },
  ];
  for (const { from, to } of swapped) {
    const value = to.beat - from.beat;
    if (value < 0 || value > HIGHEST) return undefined;
    if (value === 0 && from.spec.enters) return undefined;
    if (value === 0 && (to.juggler !== from.juggler || to.side !== from.side)) return undefined;
  }
  const written = tellApart(pattern, a, b);
  if (!written) return undefined;
  const edits = swapped.map((s, i) => ({ ...s, spec: written.throws[i] }));
  // Rewrite the later one first, so that the earlier one's position stays right.
  return edits
    .sort((x, y) => y.spec.at - x.spec.at)
    .reduce(
      (text, { from, to, spec: { at, end } }) =>
        text.slice(0, at) + rewrite(text.slice(at, end), from, to, pattern.jugglerCount, bounceFrom) + text.slice(end),
      written.siteswap,
    );
}

/** Below this, `3` with a swap would be 42 instead of the more useful 423. */
const SHORTEST = 3;

/**
 * Finds where two throws are written. If one piece of text stands for both, as in the 3 of a
 * cascade, the pattern is first written out until each has its own.
 */
function tellApart(pattern: Pattern, a: TimedThrow, b: TimedThrow): { siteswap: string; throws: Throw[] } | undefined {
  const { siteswap } = pattern.spec;
  if (a.spec.at !== b.spec.at) return { siteswap, throws: [a.spec, b.spec] };
  const slot = (t: TimedThrow) => handAt(pattern.notation, t)?.throws.indexOf(t.spec) ?? -1;
  const once = siteswap.trim().endsWith('*') ? writeOutMirror(siteswap) : siteswap;
  for (let copies = 1; copies <= 8; copies++) {
    if (pattern.notation.length * copies < SHORTEST) continue;
    const longer = once.repeat(copies);
    const notation = parseSiteswap(longer);
    const throws = [a, b].map((t) => handAt(notation, t)?.throws[slot(t)]);
    if (throws[0] && throws[1] && throws[0].at !== throws[1].at)
      return { siteswap: longer, throws: throws as Throw[] };
  }
  return undefined;
}

const handAt = (notation: Notation, { juggler, side, beat }: Moment): HandBeat | undefined =>
  notation.jugglers[juggler].find(
    (hand) => hand.beat === mod(beat, notation.length) && (hand.side === 'alternate' || hand.side === side),
  );

/** (a,b)* in full: (a,b)(b,a). Commas and parentheses never appear within a hand, except in braces. */
function writeOutMirror(siteswap: string): string {
  const half = siteswap.trim().slice(0, -1);
  return half + half.replace(/\(((?:\{[^}]*\}|[^,{])*),((?:\{[^}]*\}|[^){])*)\)/g, '($2,$1)');
}

/** A throw's text with a new destination, and whatever else was asked of it left alone. */
function rewrite(text: string, from: Moment, to: Moment, jugglers: number, bounceFrom: number): string {
  const value = to.beat - from.beat;
  if (value === 0) return '0';
  const crossing = from.side !== to.side;
  const extras = (text.slice(1).match(/x|A|[Pp]\d?|[BSDCT](?:\{[^}]*\})?|I/g) ?? []).filter(
    (m) => /^[SDCTI]/.test(m) || (m[0] === 'B' && value >= bounceFrom) || (m === 'A' && value === 2),
  );
  const pass = to.juggler === from.juggler ? '' : jugglers > 2 ? `P${to.juggler + 1}` : 'P';
  // An odd throw crosses unless told otherwise.
  return throwChar(value) + (crossing === (value % 2 === 1) ? '' : 'x') + pass + extras.join('');
}
