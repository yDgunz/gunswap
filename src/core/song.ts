import { BODY } from './body';
import { solveLinear, styleOf } from './bounce';
import { PatternError } from './errors';
import { Flight } from './flight';
import type { BounceStyle } from './notation';
import { DEFAULT_SPEC, MULTIPLEX_GAP, type PatternSpec } from './pattern';
import { PROP_SHAPES } from './props';
import { toSurface, type SurfaceSpec } from './surface';
import { add, addScaled, clamp, dot, length, mod, normalize, sub, vec, type Vec3 } from './vec3';

/**
 * Turns a tune into a pattern that plays it.
 *
 * Whoever has the tune throws the same siteswap number on every beat, off the panel for its note, or up
 * through the air for a rest. Some notes are passes: they bounce off a panel between the jugglers, and
 * the other one catches them and throws a ball back.
 *
 * That other juggler uses one hand for passing, and one for chords: a handful of balls thrown together,
 * that hit a panel each at the same moment.
 */
export interface Song {
  /** One entry for each beat: a note such as `C4` or `F#4`, or `-` for none. `C4>` is a pass. Bar lines are ignored. */
  notes: string;
  /** What a second juggler plays along with it: chords such as `C3+E3+G3`, on even beats, counting from 0. */
  chords?: string;
  /** How many balls the tune is played with, not counting those for the chords. */
  balls: 3 | 5 | 7;
  /** Seconds between beats. */
  beat?: number;
}

/** Where a juggler's hands throw and catch, in metres out from the middle. */
interface Reach {
  throwAt: number;
  catchAt: number;
}

interface Arrangement {
  beat: number;
  /** Beats from when a ball is due in the hand until it hits a panel. Not a whole number, or notes would fall right where the loop joins. */
  strike: number;
  tune: Reach;
  /** How far in front of the hands the panels are, in metres. */
  depth: number;
  /** The siteswap number of a chord, and how many beats it is held for first. */
  chord: Reach & { value: number; dwell: number };
  /** What the other juggler throws back for a pass, and how many beats after it. */
  reply: { value: number; after: number };
}

/** Found by trying thousands of them, for ones where nothing touches and chords land within a millisecond or so. */
const ARRANGEMENTS: Record<Song['balls'], Arrangement> = {
  3: {
    beat: 0.36, strike: 1.6, tune: { throwAt: 0.05, catchAt: 0.3 }, depth: 0.4,
    chord: { value: 4, dwell: 1, throwAt: 0.15, catchAt: 0.2 }, reply: { value: 4, after: -1 },
  },
  5: {
    beat: 0.24, strike: 2.2, tune: { throwAt: 0.15, catchAt: 0.3 }, depth: 0.4,
    chord: { value: 4, dwell: 1, throwAt: 0.15, catchAt: 0.3 }, reply: { value: 4, after: 1 },
  },
  7: {
    beat: 0.17, strike: 3.1, tune: { throwAt: 0.05, catchAt: 0.45 }, depth: 0.6,
    chord: { value: 6, dwell: 1.3, throwAt: 0.2, catchAt: 0.4 }, reply: { value: 4, after: 3 },
  },
};
const BOUNCINESS = 0.9;
/** Between the middles of neighbouring panels, in metres. */
const SPACING = 0.24;
/** The room a juggler needs, in metres, however few notes they have. */
const MIN_WIDTH = 1;
/** Between one juggler's panels and those for passing, in metres. */
const GAP = 0.15;
/** Surfaces are named by a single digit or letter. */
const MAX_PANELS = 36;

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/** The MIDI number of a note such as `C4`, which is 60. */
export function noteNumber(name: string): number {
  const match = /^([A-G]#?)(\d)$/.exec(name);
  if (!match || !NAMES.includes(match[1])) throw new PatternError(`${name} is not a note. Notes look like C4 or F#4`);
  return NAMES.indexOf(match[1]) + 12 * (Number(match[2]) + 1);
}

/** Without a note of their own, surfaces go up the major pentatonic scale, where nothing clashes. */
const PENTATONIC = [60, 62, 64, 67, 69, 72, 74, 76, 79, 81];
export const noteOf = (surfaces: { note?: number }[], index: number): number =>
  surfaces[index].note ?? PENTATONIC[index % PENTATONIC.length];

export const noteName = (note: number): string => `${NAMES[note % 12]}${Math.floor(note / 12) - 1}`;

export interface SongBeat {
  /** From low to high. */
  notes: number[];
  pass: boolean;
}

/** Reads a line of a song, a beat at a time. */
export const readPart = (text: string): SongBeat[] =>
  text.split(/[\s|]+/).filter(Boolean).map((entry) => {
    const pass = entry.endsWith('>');
    const names = pass ? entry.slice(0, -1) : entry;
    return { pass, notes: names === '-' ? [] : names.split('+').map(noteNumber).sort((a, b) => a - b) };
  });

export function composeSong(song: Song): PatternSpec {
  const { balls } = song;
  const arrangement = { ...ARRANGEMENTS[balls], ...(song.beat && { beat: song.beat }) };
  const { beat, strike, tune: hands, chord, depth } = arrangement;
  const tune = readPart(song.notes);
  const chords = song.chords === undefined ? undefined : readPart(song.chords);
  check(tune, chords);

  // A ball is thrown a beat or two before it is heard. Begin with the end of the loop, so that the tune starts at the start.
  const lead = Math.ceil(strike) - 1;
  const thrown = (part: SongBeat[]) => part.map((_, i) => part[(i + lead) % part.length]);
  const melody = thrown(tune);
  const harmony = chords && thrown(chords);

  // Whoever has the tune is on the left for whoever is watching, which is the juggler's right. So are the low notes.
  const own = scaleOf(melody.filter((b) => !b.pass));
  const shared = scaleOf(melody.filter((b) => b.pass));
  const low = scaleOf(harmony ?? []);
  if (own.length + shared.length + low.length > MAX_PANELS)
    throw new PatternError(`A song can have up to ${MAX_PANELS} panels`);
  const width = (scale: number[]) => Math.max(MIN_WIDTH, scale.length * SPACING);
  const between = shared.length * SPACING + 2 * GAP;
  const middle = harmony ? { tune: (width(own) + between) / 2, chords: -(width(low) + between) / 2 } : { tune: 0, chords: 0 };
  const row = (scale: number[], center: number) =>
    new Map(scale.map((note, i) => [note, center + ((scale.length - 1) / 2 - i) * SPACING]));

  const height = BODY.handHeight + PROP_SHAPES.ball.grip;
  const surfaces: SurfaceSpec[] = [];
  const addPanel = (surface: SurfaceSpec) => (surfaces.push(surface) - 1).toString(36);

  // The tune. Every throw crosses, and is held for as long as it takes to have it land on the beat.
  const play = (scale: number[], pass: boolean) => {
    const panels = new Map<number, { name: string; strikes: Map<Side, Strike> }>();
    for (const [note, x] of row(scale, pass ? 0 : middle.tune)) {
      const sides = SIDES.filter((side) => melody.some((b, i) => b.pass === pass && b.notes[0] === note && sideOf(i) === side));
      const routes = sides.map((side) => ({
        from: vec(middle.tune + side * hands.throwAt, height, 0),
        to: vec(pass ? middle.chords - side * chord.catchAt : middle.tune - side * hands.catchAt, height, 0),
      }));
      const { surface, strikes } = tunePanel(note, vec(x, 0, -depth), routes, balls, arrangement);
      panels.set(note, { name: addPanel(surface), strikes: new Map(sides.map((side, i) => [side, strikes[i]])) });
    }
    return panels;
  };
  const panels = { own: play(own, false), shared: play(shared, true) };
  const tuneThrows = melody.map(({ notes: [note], pass }, i) => {
    const to = pass ? 'P' : '';
    if (note === undefined) return `${balls}${to}`;
    const { name, strikes } = (pass ? panels.shared : panels.own).get(note)!;
    const { style, dwell } = strikes.get(sideOf(i))!;
    return `${balls}${to}B{${LETTERS[style]}1${name}}D{${dwell}}`;
  });

  const cm = (metres: number) => Math.round(metres * 100);
  const path = ({ throwAt, catchAt }: Reach) => `(${cm(catchAt)})(${cm(throwAt)})`;
  const spec = { ...DEFAULT_SPEC, beat, startingSide: 'right' as const, bounciness: BOUNCINESS, surfaces };
  if (!harmony) return { ...spec, siteswap: tuneThrows.join(''), path: path(hands) };

  // The chords. They all come from one hand and go back to it, held for just as long, so each panel has its own height instead.
  const side = sideOf(lead);
  const names = new Map<number, string>();
  for (const [note, x] of row(low, middle.chords)) {
    const slots = harmony.filter((b) => b.notes.includes(note)).map((b) => slotOf(b.notes, note));
    const shift = (slots.reduce((sum, s) => sum + s, 0) / slots.length) * PROP_SHAPES.ball.radius * MULTIPLEX_GAP;
    const route = {
      from: vec(middle.chords + side * chord.throwAt + shift, height, 0),
      to: vec(middle.chords + side * chord.catchAt + shift, height, 0),
    };
    names.set(note, addPanel(raisePanel(note, vec(x, 0, -depth), route, arrangement)));
  }
  const chordThrows = accompany(melody, harmony, arrangement, balls, (note) => names.get(note)!);
  return {
    ...spec,
    siteswap: `<${tuneThrows.join('')}|${chordThrows}>`,
    path: `${path(hands)}|${path(chord)}`,
    jugglers: [middle.tune, middle.chords].map((x) => ({ x: round(x, 3), z: 0, facing: 0 })),
  };
}

function check(tune: SongBeat[], chords?: SongBeat[]): void {
  if (tune.some((b) => b.notes.length > 1)) throw new PatternError('The tune can only have one note at a time');
  const passes = tune.some((b) => b.pass);
  if (!chords) {
    if (passes) throw new PatternError('Passing needs a second juggler, with chords to play');
    return;
  }
  if (chords.length !== tune.length)
    throw new PatternError(`The chords have ${chords.length} beats, but the tune has ${tune.length}`);
  // Alternate beats belong to alternate hands, and one hand is for passing.
  if (tune.length % 2) throw new PatternError('A song with chords needs an even number of beats');
  if (chords.some((b, i) => i % 2 && b.notes.length)) throw new PatternError('Chords have to be on even beats');
  if (tune.some((b, i) => i % 2 && b.pass)) throw new PatternError('Passes have to be on even beats');
}

const scaleOf = (part: SongBeat[]): number[] => [...new Set(part.flatMap((b) => b.notes))].sort((a, b) => a - b);

/** Where a note's ball is in the hand, in places from the middle. The low notes are on the right, like their panels. */
const slotOf = (notes: number[], note: number): number => (notes.length - 1) / 2 - notes.indexOf(note);

/** 1 for the right hand and -1 for the left. The right hand starts. */
type Side = 1 | -1;
const SIDES: Side[] = [1, -1];
const sideOf = (beat: number): Side => (beat % 2 === 0 ? 1 : -1);

/** Writes out what the second juggler throws: chords with one hand, and answers to passes with the other. */
function accompany(melody: SongBeat[], harmony: SongBeat[], { chord, reply }: Arrangement, balls: number, nameOf: (note: number) => string): string {
  const count = melody.length;
  const hands = melody.map((): string[] => []);
  /** Balls arrive, and wait their turn to be thrown. Each is due at the first of `needs` that nobody before it has taken. */
  const wait = (arrivals: number[], needs: number[], toss: number) => {
    if (!needs.length) return;
    const need = (i: number) => needs[mod(i, needs.length)] + Math.floor(i / needs.length) * count;
    // As few balls as there can be, without any being needed before it gets there.
    let ahead = -needs.length;
    while (arrivals.some((at, i) => need(i + ahead) < at)) ahead++;
    arrivals.forEach((at, i) => {
      for (let t = at; t < need(i + ahead); ) {
        const value = need(i + ahead) - t >= toss ? toss : 2;
        hands[mod(t, count)].push(`${value}`);
        t += value;
      }
    });
  };

  const strums = harmony.flatMap(({ notes }, t) => notes.map((note) => ({ t, note })));
  // From high to low, which is from left to right in the hand.
  for (const { t, note } of [...strums].reverse()) hands[t].push(`${chord.value}B{1${nameOf(note)}}D{${chord.dwell}}`);
  wait(strums.map(({ t }) => t + chord.value), strums.map(({ t }) => t), Infinity);

  const passes = melody.flatMap((b, t) => (b.pass ? [t] : []));
  const replies = passes.map((t) => t + reply.after);
  for (const t of replies) hands[mod(t, count)].push(`${reply.value}P`);
  wait(passes.map((t) => t + balls), replies, reply.value);

  return hands.map((hand) => (hand.length > 1 ? `[${hand.join('')}]` : (hand[0] ?? '0'))).join('');
}

const LETTERS: Record<BounceStyle, string> = { lift: 'L', hyperlift: 'HL', force: 'F', hyperforce: 'HF' };

interface Route {
  from: Vec3;
  to: Vec3;
}

interface Strike {
  style: BounceStyle;
  /** Beats that the ball is held for first. */
  dwell: number;
}

/** The two halves of a throw that hits a point on the beat, and the change of velocity there. */
function throwVia(point: Vec3, { from, to }: Route, value: number, dwell: number, { beat, strike }: Arrangement) {
  const down = Flight.direct(from, point, (strike - dwell) * beat);
  const up = Flight.direct(point, to, (value - strike) * beat);
  const turn = sub(up.tossVelocity, down.catchVelocity);
  /** How much faster it would have to leave a panel that faces this way than it really does. */
  const excess = (normal: Vec3) => dot(up.tossVelocity, normal) + BOUNCINESS * dot(down.catchVelocity, normal);
  return { down, up, turn, excess };
}

const { radius } = PROP_SHAPES.ball;

function surfaceAt(note: number, { x, y, z }: Vec3, normal: Vec3): SurfaceSpec {
  return {
    x: round(x, 3),
    y: round(y, 3),
    z: round(z, 3),
    tilt: round(Math.acos(clamp(normal.y, -1, 1)) / RADIANS, 1),
    heading: round(Math.atan2(normal.x, normal.z) / RADIANS, 1),
    size: round(SPACING * 0.46, 3),
    note,
  };
}

/** Points a panel so that it works for several routes, and finds how to throw each of them. */
function tunePanel(note: number, place: Vec3, routes: Route[], value: number, arrangement: Arrangement): { surface: SurfaceSpec; strikes: Strike[] } {
  // A bounce pushes a ball straight away from the panel, so that is how it would have to face for each route. Go in between.
  const middle = add(place, vec(0, radius, 0));
  const facing = routes.map((route) => {
    let best = { miss: Infinity, dwell: 0, normal: vec() };
    for (let dwell = MIN_DWELL; dwell < Math.min(MAX_DWELL, arrangement.strike - 0.2); dwell += 0.01) {
      const { turn, excess } = throwVia(middle, route, value, dwell, arrangement);
      const normal = normalize(turn);
      const miss = Math.abs(excess(normal));
      if (miss < best.miss) best = { miss, dwell, normal };
    }
    return best;
  });
  const surface = surfaceAt(note, place, normalize(facing.map((f) => f.normal).reduce(add)));

  // Now that it is fixed, find where each route really hits it and how long to hold the ball, by Newton's method.
  const plane = toSurface(surface);
  const strikes = routes.map((route, i): Strike => {
    let guess = vec(0, 0, facing[i].dwell);
    const at = (g: Vec3) => {
      const point = addScaled(addScaled(addScaled(plane.center, plane.normal, radius), plane.right, g.x), plane.up, g.y);
      return throwVia(point, route, value, g.z, arrangement);
    };
    const miss = (g: Vec3) => {
      const { turn, excess } = at(g);
      return vec(dot(turn, plane.right), dot(turn, plane.up), excess(plane.normal));
    };
    for (let i = 0; i < 40; i++) {
      const error = miss(guess);
      if (length(error) < 1e-9) break;
      const slope = (step: Vec3) => {
        const d = sub(miss(add(guess, step)), error);
        return vec(d.x / STEP, d.y / STEP, d.z / STEP);
      };
      const step = solveLinear(slope(vec(STEP, 0, 0)), slope(vec(0, STEP, 0)), slope(vec(0, 0, STEP)), error);
      if (!step) break;
      guess = addScaled(guess, step, -0.7);
    }
    const isOn = Math.max(Math.abs(guess.x), Math.abs(guess.y)) < surface.size;
    if (!(length(miss(guess)) < 1e-6 && isOn && guess.z >= MIN_DWELL && guess.z <= MAX_DWELL)) throw unplayable(note);
    const { down, up } = at(guess);
    return { style: styleOf({ tossVelocity: down.tossVelocity, catchVelocity: up.catchVelocity }), dwell: round(guess.z, 3) };
  });
  return { surface, strikes };
}

/** Finds the height at which a panel is hit on the beat by a ball that has been held for a given time. */
function raisePanel(note: number, place: Vec3, route: Route, arrangement: Arrangement): SurfaceSpec {
  const { value, dwell } = arrangement.chord;
  const at = (y: number) => {
    const { turn, excess } = throwVia(add(place, vec(0, y + radius, 0)), route, value, dwell, arrangement);
    const normal = normalize(turn);
    return { normal, excess: excess(normal) };
  };
  let [low, high] = [0, MAX_HEIGHT];
  const sign = Math.sign(at(low).excess);
  if (sign === Math.sign(at(high).excess)) throw unplayable(note);
  for (let i = 0; i < 40; i++) {
    const y = (low + high) / 2;
    if (Math.sign(at(y).excess) === sign) low = y;
    else high = y;
  }
  return surfaceAt(note, add(place, vec(0, low, 0)), at(low).normal);
}

const unplayable = (note: number) => new PatternError(`There is no way to play ${noteName(note)} at this speed`);

const round = (value: number, places: number): number => Number(value.toFixed(places));

const RADIANS = Math.PI / 180;
const STEP = 1e-6;
/** Beats that a ball can reasonably be held for. */
const MIN_DWELL = 0.3;
const MAX_DWELL = 1.7;
/** Any higher, and panels would be in the way of the hands. In metres. */
const MAX_HEIGHT = 0.75;
