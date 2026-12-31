import { BODY } from './body';
import { solveLinear, styleOf } from './bounce';
import { PatternError } from './errors';
import { Flight } from './flight';
import type { BounceStyle } from './notation';
import { DEFAULT_SPEC, type PatternSpec } from './pattern';
import { PROP_SHAPES } from './props';
import { toSurface, type SurfaceSpec } from './surface';
import { add, addScaled, clamp, dot, length, mod, normalize, sub, vec, type Vec3 } from './vec3';

/**
 * Turns a tune into a pattern that plays it.
 *
 * Every juggler keeps a cascade going, throwing the same siteswap number on every beat. A throw bounces
 * off the panel for its note, or goes up through the air when there is none to play. How long a ball takes
 * to reach its panel depends on the panel and the hand, so each is held for a little more or less time to
 * have it land right on the beat.
 *
 * Chords are a matter of timing too. Their notes are thrown one after another, the slowest first, so that
 * they all land together.
 *
 * In a pass, a note of the tune bounces across to the other juggler, off a panel in between. A ball comes
 * back through the air to take its place.
 */
export interface Song {
  /** One entry for each beat: a note such as `C4` or `F#4`, or `-` for none. `C4>` is a pass, and so is `->`. Bar lines are ignored. */
  notes: string;
  /** What a second juggler plays along with it: chords such as `C3+E3+G3`. */
  chords?: string;
  /** How many balls the tune is played with. */
  balls: 3 | 5 | 7;
  /** Seconds between beats. */
  beat?: number;
}

/** How a juggler plays their part. */
interface Manner {
  /** How many balls they have, which is also what they throw. An odd number, for a cascade. */
  balls: number;
  /** Where their hands throw and catch, in metres out from the middle. */
  throwAt: number;
  catchAt: number;
  /** How high up their panels are, in metres. Balls hit high ones more softly. */
  height: number;
  /**
   * Beats from when a ball is due in the hand until it hits its panel, for each note of a chord from the lowest up.
   * They differ by whole beats, so that the notes land together. None is whole, or notes would fall right where the loop joins.
   */
  strikes: number[];
}

interface Arrangement {
  beat: number;
  /** How far in front of the hands the panels are, in metres. */
  depth: number;
  tune: Manner;
  chords: Manner;
}

/** Found by trying thousands of them, for ones where nothing touches. */
const ARRANGEMENTS: Record<Song['balls'], Arrangement> = {
  3: {
    beat: 0.32, depth: 0.6,
    tune: { balls: 3, throwAt: 0.15, catchAt: 0.45, height: 0, strikes: [1.5] },
    chords: { balls: 5, throwAt: 0.15, catchAt: 0.45, height: 0.1, strikes: [1.5, 3.5, 2.5] },
  },
  5: {
    beat: 0.26, depth: 0.4,
    tune: { balls: 5, throwAt: 0.1, catchAt: 0.27, height: 0, strikes: [2.1] },
    chords: { balls: 5, throwAt: 0.18, catchAt: 0.33, height: 0.1, strikes: [3.1, 2.1, 1.1] },
  },
  7: {
    beat: 0.19, depth: 0.55,
    tune: { balls: 7, throwAt: 0.02, catchAt: 0.38, height: 0, strikes: [2.6] },
    chords: { balls: 7, throwAt: 0.05, catchAt: 0.37, height: 0.3, strikes: [2.6, 5.6, 4.6] },
  },
};
const BOUNCINESS = 0.9;
/** Between the middles of neighbouring panels, in metres. */
const SPACING = 0.24;
/** The room a juggler needs, in metres, however few notes they have. */
const MIN_WIDTH = 1;
/** Between one juggler's panels and those for passing, in metres. */
const GAP = 0.15;
/** Beats that a low pass is held for. */
const LOW_PASS = 1.4;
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
  const arrangement = { ...ARRANGEMENTS[song.balls], ...(song.beat && { beat: song.beat }) };
  const { beat } = arrangement;
  const parts = [readPart(song.notes), ...(song.chords === undefined ? [] : [readPart(song.chords)])];
  const manners = [arrangement.tune, arrangement.chords].slice(0, parts.length);
  const length = parts[0].length;
  if (parts.some((part) => part.length !== length))
    throw new PatternError(`The chords have ${parts[1].length} beats, but the tune has ${length}`);

  const plans = parts.map((part, j) => schedule(part, manners[j]));
  /** What each throw has after its number. */
  const written = plans.map((plan) => plan.map(() => ''));
  if (parts.length === 1 && plans[0].some((t) => t.pass)) throw new PatternError('Passing needs a second juggler, with chords to play');
  // Whatever leaves one juggler has to be made up for by the other, in time for when it would have been back.
  if (parts.length > 1)
    plans[0].forEach(({ pass, note }, t) => {
      if (!pass) return;
      const back = mod(t + manners[0].balls - manners[1].balls, length);
      const reply = plans[1][back];
      if (reply.note !== undefined)
        throw new PatternError(`Beat ${mod(t + Math.floor(manners[0].strikes[0]), length) + 1} can’t be a pass, as the other juggler is throwing a chord`);
      reply.pass = true;
      // Two balls going over would meet in the middle, so hold on to this one, for it to fly lower.
      if (note === undefined) written[1][back] = `D{${LOW_PASS}}`;
    });

  // Whoever has the tune is on the left for whoever is watching, which is the juggler's right. So are the low notes.
  const scale = (plan: Toss[], pass: boolean) =>
    [...new Set(plan.filter((t) => t.pass === pass).flatMap((t) => t.note ?? []))].sort((a, b) => a - b);
  const width = (plan: Toss[]) => Math.max(MIN_WIDTH, scale(plan, false).length * SPACING);
  const shared = scale(plans[0], true);
  const between = shared.length * SPACING + 2 * GAP;
  const stands = parts.length > 1 ? [(width(plans[0]) + between) / 2, -(width(plans[1]) + between) / 2] : [0];

  const surfaces: SurfaceSpec[] = [];
  const height = BODY.handHeight + PROP_SHAPES.ball.grip;
  /** Puts up a row of panels, and works out how to play them. */
  const play = (j: number, notes: number[], center: number, pass: boolean) => {
    const { balls, throwAt } = manners[j];
    const target = pass ? 1 - j : j;
    notes.forEach((note, i) => {
      // The same hand with the same timing always throws the same way.
      const routes = new Map<string, Route>();
      const keyOf = (t: number) => `${sideOf(t)} ${plans[j][t].strike}`;
      const tosses = plans[j].flatMap((toss, t) => (toss.note === note && toss.pass === pass ? [t] : []));
      for (const t of tosses)
        routes.set(keyOf(t), {
          from: vec(stands[j] + sideOf(t) * throwAt, height, 0),
          to: vec(stands[target] - sideOf(t) * manners[target].catchAt, height, 0),
          fall: plans[j][t].strike,
          rise: balls - plans[j][t].strike,
        });
      const place = vec(center + ((notes.length - 1) / 2 - i) * SPACING, manners[j].height, -arrangement.depth);
      const { surface, strikes } = tunePanel(note, place, [...routes.values()], beat);
      if (surfaces.push(surface) > MAX_PANELS) throw new PatternError(`A song can have up to ${MAX_PANELS} panels`);
      const name = (surfaces.length - 1).toString(36);
      const keys = [...routes.keys()];
      for (const t of tosses) {
        const { style, dwell } = strikes[keys.indexOf(keyOf(t))];
        written[j][t] = `B{${LETTERS[style]}1${name}}D{${dwell}}`;
      }
    });
  };
  plans.forEach((plan, j) => play(j, scale(plan, false), stands[j], false));
  play(0, shared, 0, true);

  const lines = plans.map((plan, j) => plan.map(({ pass }, t) => `${manners[j].balls}${pass ? 'P' : ''}${written[j][t]}`).join(''));
  const cm = (metres: number) => Math.round(metres * 100);
  return {
    ...DEFAULT_SPEC,
    siteswap: lines.length > 1 ? `<${lines.join('|')}>` : lines[0],
    beat,
    path: manners.map(({ throwAt, catchAt }) => `(${cm(catchAt)})(${cm(throwAt)})`).join('|'),
    startingSide: 'right',
    bounciness: BOUNCINESS,
    jugglers: lines.length > 1 ? stands.map((x) => ({ x: round(x, 3), z: 0, facing: 0 })) : [],
    surfaces,
  };
}

/** What a juggler throws on a beat. */
interface Toss {
  note?: number;
  /** Beats from when the ball is due in the hand until the note sounds. */
  strike: number;
  pass: boolean;
}

/** Works out when to throw each note for it to be heard on time. The loop begins with throws for the first notes already on their way. */
function schedule(part: SongBeat[], { strikes }: Manner): Toss[] {
  const plan = part.map((): Toss => ({ strike: strikes[0], pass: false }));
  part.forEach(({ notes, pass }, heard) => {
    if (notes.length > strikes.length)
      throw new PatternError(strikes.length === 1 ? 'The tune can only have one note at a time' : `A chord can have up to ${strikes.length} notes`);
    notes.forEach((note, voice) => {
      const toss = plan[mod(heard - Math.floor(strikes[voice]), part.length)];
      if (toss.note !== undefined) throw new PatternError(`The chord on beat ${heard + 1} is too soon after another`);
      Object.assign(toss, { note, strike: strikes[voice] });
    });
    if (pass) plan[mod(heard - Math.floor(strikes[0]), part.length)].pass = true;
  });
  return plan;
}

/** 1 for the right hand and -1 for the left. The right hand starts. */
const sideOf = (beat: number): 1 | -1 => (beat % 2 === 0 ? 1 : -1);

const LETTERS: Record<BounceStyle, string> = { lift: 'L', hyperlift: 'HL', force: 'F', hyperforce: 'HF' };

/** A way for a ball to go, by way of a panel. */
interface Route {
  from: Vec3;
  to: Vec3;
  /** Beats from when it is due in the hand until the bounce, and from there until it is due to be thrown again. */
  fall: number;
  rise: number;
}

interface Strike {
  style: BounceStyle;
  /** Beats that the ball is held for first. */
  dwell: number;
}

/** The two halves of a throw that hits a point on the beat, and the change of velocity there. */
function throwVia(point: Vec3, { from, to, fall, rise }: Route, dwell: number, beat: number) {
  const down = Flight.direct(from, point, (fall - dwell) * beat);
  const up = Flight.direct(point, to, rise * beat);
  const turn = sub(up.tossVelocity, down.catchVelocity);
  /** How much faster it would have to leave a panel that faces this way than it really does. */
  const excess = (normal: Vec3) => dot(up.tossVelocity, normal) + BOUNCINESS * dot(down.catchVelocity, normal);
  return { down, up, turn, excess };
}

const { radius } = PROP_SHAPES.ball;

/** Points a panel so that it works for several routes, and finds how to throw each of them. */
function tunePanel(note: number, place: Vec3, routes: Route[], beat: number): { surface: SurfaceSpec; strikes: Strike[] } {
  // A bounce pushes a ball straight away from the panel, so that is how it would have to face for each route. Go in between.
  const middle = add(place, vec(0, radius, 0));
  const facing = routes.map((route) => {
    let best = { miss: Infinity, dwell: 0, normal: vec() };
    for (let dwell = MIN_DWELL; dwell < Math.min(MAX_DWELL, route.fall - 0.2); dwell += 0.01) {
      const { turn, excess } = throwVia(middle, route, dwell, beat);
      const normal = normalize(turn);
      const miss = Math.abs(excess(normal));
      if (miss < best.miss) best = { miss, dwell, normal };
    }
    return best;
  });
  const normal = normalize(facing.map((f) => f.normal).reduce(add));
  const surface: SurfaceSpec = {
    x: round(place.x, 3),
    y: round(place.y, 3),
    z: round(place.z, 3),
    tilt: round(Math.acos(clamp(normal.y, -1, 1)) / RADIANS, 1),
    heading: round(Math.atan2(normal.x, normal.z) / RADIANS, 1),
    size: round(SPACING * 0.46, 3),
    note,
  };

  // Now that it is fixed, find where each route really hits it and how long to hold the ball, by Newton's method.
  const plane = toSurface(surface);
  const strikes = routes.map((route, i): Strike => {
    let guess = vec(0, 0, facing[i].dwell);
    const at = (g: Vec3) => {
      const point = addScaled(addScaled(addScaled(plane.center, plane.normal, radius), plane.right, g.x), plane.up, g.y);
      return throwVia(point, route, g.z, beat);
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

const unplayable = (note: number) => new PatternError(`There is no way to play ${noteName(note)} at this speed`);

const round = (value: number, places: number): number => Number(value.toFixed(places)) + 0; // Adding 0 turns -0 into 0.

const RADIANS = Math.PI / 180;
const STEP = 1e-6;
/** Beats that a ball can reasonably be held for. */
const MIN_DWELL = 0.3;
const MAX_DWELL = 1.7;
