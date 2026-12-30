import { PatternError } from './errors';
import type { HandPath } from './handPath';
import type { Notation, Side, Throw } from './notation';
import { mod } from './vec3';

/** One hand meeting one or more props: it catches, carries, then throws. */
export interface Visit {
  juggler: number;
  side: Side;
  /** Beat within the period, 0 <= beat < period. */
  beat: number;
  path: HandPath;
  tosses: Toss[];
}

/** One prop leaving a visit and landing in another. */
export interface Toss {
  spec: Throw;
  /** Beats until the same prop is next caught. The throw's value, unless the prop goes away in between. */
  beats: number;
  from: Visit;
  /** Position among the props thrown together from this hand. */
  slot: number;
  /** What the same prop does next. Its `from` is the visit that catches this toss. */
  next: Toss;
}

export interface Schedule {
  /** Beats until every hand is doing the same thing again. */
  period: number;
  /** In order of beat, then juggler, then left before right. */
  visits: Visit[];
  /** Closed loops of tosses. Each is followed by one or more props, a period apart. */
  orbits: { tosses: Toss[]; props: number }[];
  propCount: number;
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
export const lcm = (a: number, b: number): number => (a / gcd(a, b)) * b;

const MAX_PERIOD = 2000;

/**
 * Works out who throws what to whom and when, and checks that it is jugglable:
 * the props arriving at a hand on each beat must match the props it throws.
 */
export function buildSchedule(notation: Notation, paths: HandPath[][], startingSide: Side): Schedule {
  const visits = layOutVisits(notation, paths, startingSide);
  const key = (juggler: number, side: Side, beat: number) => `${juggler} ${side} ${beat}`;
  const visitAt = new Map(visits.list.map((v) => [key(v.juggler, v.side, v.beat), v]));

  checkComingAndGoing(visits.list);
  const arrivals = new Map<Visit, Toss[]>();
  for (const visit of visits.list) {
    for (const toss of visit.tosses) {
      const { spec } = toss;
      if (spec.leaves) continue;
      const juggler = targetOf(spec, visit.juggler, notation.jugglers.length);
      const side = spec.crossing ? opposite(visit.side) : visit.side;
      const target = visitAt.get(key(juggler, side, mod(visit.beat + spec.value, visits.period)));
      const landed = target ? (arrivals.get(target) ?? []) : [];
      if (!target || landed.length === expected(target).length) throw collision(spec, visit, notation);
      landed.push(toss);
      arrivals.set(target, landed);
    }
  }
  // With no toss left over and no hand overfull, a hand can still be left waiting.
  for (const visit of visits.list) {
    const landed = arrivals.get(visit) ?? [];
    const due = expected(visit);
    if (landed.length < due.length)
      throw new PatternError('Not a valid siteswap: a hand has nothing to throw', visit.tosses[0].spec.at);
    landed.forEach((toss, i) => (toss.next = due[i]));
  }
  recycle(visits.list, visits.period);

  const orbits = traceOrbits(visits.list, visits.period);
  return {
    period: visits.period,
    visits: visits.list,
    orbits,
    propCount: orbits.reduce((n, o) => n + o.props, 0),
  };
}

/** The tosses of props that have to land in a visit first. The rest come from outside. */
const expected = (visit: Visit): Toss[] => visit.tosses.filter((t) => !t.spec.enters);

/** Beats that a prop has to stay away for, so that it can't be on its way out and in at once. */
const MIN_AWAY = 10;

function checkComingAndGoing(visits: Visit[]): void {
  const tosses = visits.flatMap((v) => v.tosses);
  const leaving = tosses.filter((t) => t.spec.leaves);
  const entering = tosses.filter((t) => t.spec.enters);
  if (leaving.length !== entering.length)
    throw new PatternError(
      `The number of props that leave (O) and enter (I) have to match, but there are ${leaving.length} and ${entering.length}`,
      (leaving[0] ?? entering[0]).spec.at,
    );
}

/**
 * Props that leave come back as the ones that enter. Nobody can tell, since they are out of
 * sight in between, and it keeps every prop on a closed loop like any other.
 */
function recycle(visits: Visit[], period: number): void {
  const tosses = visits.flatMap((v) => v.tosses);
  const leaving = tosses.filter((t) => t.spec.leaves);
  const entering = tosses.filter((t) => t.spec.enters);
  const count = leaving.length;
  if (count === 0) return;
  // First to leave is first to come back, after sitting out as few entrances as possible.
  for (let skip = -count; ; skip++) {
    const beats = leaving.map((toss, i) => {
      const n = i + skip;
      return entering[mod(n, count)].from.beat + Math.floor(n / count) * period - toss.from.beat;
    });
    if (beats.some((b) => b < MIN_AWAY)) continue;
    leaving.forEach((toss, i) => {
      toss.next = entering[mod(i + skip, count)];
      toss.beats = beats[i];
    });
    return;
  }
}

function layOutVisits(notation: Notation, paths: HandPath[][], startingSide: Side) {
  const { jugglers, length } = notation;
  const throwing = jugglers.map((beats) => beats.filter((b) => b.throws.some((t) => t.value > 0)));
  if (throwing.every((beats) => beats.length === 0)) throw new PatternError('There is nothing to juggle');

  // Repeat until alternating hands are back where they started and hand paths have been dealt out evenly.
  const alternates = jugglers.some((beats) => beats.some((b) => b.side === 'alternate'));
  let period = alternates ? lcm(length, 2) : length;
  throwing.forEach((beats, j) => {
    const cycle = paths[j % paths.length].length;
    period = lcm(period, length * (cycle / gcd(cycle, beats.length || cycle)));
  });
  if (period > MAX_PERIOD) throw new PatternError('This pattern takes too long to repeat');

  const list: Visit[] = [];
  throwing.forEach((beats, juggler) => {
    const cycle = paths[juggler % paths.length];
    let dealt = 0;
    for (let start = 0; start < period; start += length) {
      for (const hand of beats) {
        const beat = start + hand.beat;
        const side =
          hand.side !== 'alternate' ? hand.side : beat % 2 === 0 ? startingSide : opposite(startingSide);
        const visit: Visit = { juggler, side, beat, path: cycle[dealt++ % cycle.length], tosses: [] };
        visit.tosses = hand.throws
          .filter((t) => t.value > 0)
          .map((spec, slot) => ({ spec, beats: spec.value, from: visit, slot, next: undefined! }));
        list.push(visit);
      }
    }
  });
  list.sort((a, b) => a.beat - b.beat || a.juggler - b.juggler || (a.side === 'left' ? -1 : 1));
  return { list, period };
}

function traceOrbits(visits: Visit[], period: number): Schedule['orbits'] {
  const seen = new Set<Toss>();
  const orbits: Schedule['orbits'] = [];
  for (const first of visits.flatMap((v) => v.tosses)) {
    if (seen.has(first)) continue;
    const tosses: Toss[] = [];
    let beats = 0;
    for (let toss = first; !seen.has(toss); toss = toss.next) {
      seen.add(toss);
      tosses.push(toss);
      beats += toss.beats;
    }
    orbits.push({ tosses, props: beats / period });
  }
  return orbits;
}

export const opposite = (side: Side): Side => (side === 'left' ? 'right' : 'left');

function targetOf(spec: Throw, juggler: number, jugglers: number): number {
  if (spec.pass === undefined) return juggler;
  if (jugglers === 1) throw new PatternError('Passing needs more than one juggler, like <3P|3P>', spec.at);
  if (spec.pass === 'other') {
    if (jugglers > 2) throw new PatternError('Say who the pass is to, like 3P2', spec.at);
    return 1 - juggler;
  }
  if (spec.pass >= jugglers) throw new PatternError(`There is no juggler ${spec.pass + 1}`, spec.at);
  return spec.pass;
}

function collision(spec: Throw, from: Visit, notation: Notation): PatternError {
  const sync = notation.jugglers.every((beats) => beats.every((b) => b.side !== 'alternate'));
  if (sync && spec.value % 2 === 1)
    return new PatternError('Synchronous throws must be even, like (4,2x)', spec.at);
  const total = notation.jugglers.flat().reduce((n, b) => n + b.throws.reduce((m, t) => m + t.value, 0), 0);
  if (total % notation.length !== 0)
    return new PatternError('Not a valid siteswap: the throws do not average to a whole number', spec.at);
  return new PatternError(
    `Not a valid siteswap: the ${spec.value} on beat ${(from.beat % notation.length) + 1} lands where another prop is due`,
    spec.at,
  );
}
