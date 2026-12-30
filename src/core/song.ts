import { BODY } from './body';
import { solveLinear, styleOf } from './bounce';
import { PatternError } from './errors';
import { Flight } from './flight';
import type { BounceStyle } from './notation';
import { DEFAULT_SPEC, type PatternSpec } from './pattern';
import { PROP_SHAPES } from './props';
import { toSurface, type SurfaceSpec } from './surface';
import { add, addScaled, clamp, dot, length, normalize, sub, vec, type Vec3 } from './vec3';

/**
 * Turns a tune into a pattern that plays it.
 *
 * Every throw is the same siteswap number, and bounces off the panel for its note, or goes up through
 * the air for a rest. The panels stand in a row, each tilted so that a ball thrown at it from either
 * hand comes back up to the other. How long a ball takes to get there depends on the panel and the
 * hand, so each throw is held for a little more or less time to have every bounce land on the beat.
 */
export interface Song {
  /** One entry for each beat: a note such as `C4` or `F#4`, or `-` for none. Bar lines are ignored. */
  notes: string;
  /** What a second juggler plays along with it, written the same way and just as long. */
  harmony?: string;
  balls: 3 | 5 | 7;
  /** Seconds between beats. */
  beat?: number;
}

interface Arrangement {
  beat: number;
  /** Beats from when a ball is due in the hand until it hits a panel. Not a whole number, or notes would fall right where the loop joins. */
  strike: number;
  /** Where the hands throw and catch, in metres out from the middle. */
  throwAt: number;
  catchAt: number;
  /** Between the middles of neighbouring panels, and how far in front of the hands they are. */
  spacing: number;
  reach: number;
}

/** Harmonies are played on panels this high up, in metres. Balls don't fall as far, so they are quieter. */
const HARMONY_HEIGHT = 0.4;
/** Between the nearest panels of two jugglers, in metres. */
const GAP = 0.35;

const ARRANGEMENTS: Record<Song['balls'], Arrangement> = {
  3: { beat: 0.39, strike: 1.6, throwAt: 0.15, catchAt: 0.3, spacing: 0.24, reach: 0.4 },
  5: { beat: 0.24, strike: 2.2, throwAt: 0.05, catchAt: 0.35, spacing: 0.24, reach: 0.3 },
  7: { beat: 0.16, strike: 2.6, throwAt: 0.15, catchAt: 0.35, spacing: 0.24, reach: 0.4 },
};
const BOUNCINESS = 0.9;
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

export function composeSong({ notes, harmony, balls, beat = ARRANGEMENTS[balls].beat }: Song): PatternSpec {
  const parts = [notes, ...(harmony === undefined ? [] : [harmony])].map(parseNotes);
  if (parts.some((part) => part.length !== parts[0].length))
    throw new PatternError(`The harmony has ${parts[1].length} beats, but the tune has ${parts[0].length}`);
  const arrangement = { ...ARRANGEMENTS[balls], beat };
  const { spacing, strike, throwAt, catchAt } = arrangement;

  const scales = parts.map((part) => [...new Set(part)].filter((n) => n !== undefined).sort((a, b) => a - b));
  if (scales.flat().length > MAX_PANELS) throw new PatternError(`A song can have up to ${MAX_PANELS} panels`);
  // Whoever has the tune is on the left for whoever is watching, which is the juggler's right. So are the low notes.
  const widths = scales.map((scale) => Math.max(MIN_WIDTH, scale.length * spacing));
  const apart = widths.length > 1 ? (widths[0] + widths[1]) / 2 + GAP : 0;
  const stances = parts.map((_, j) => ({ x: round(apart * (0.5 - j), 3), z: 0, facing: 0 }));

  // A ball is thrown a beat or two before it is heard. Begin with the end of the loop, so that the tune starts at the start.
  const lead = Math.ceil(strike) - 1;
  const surfaces: SurfaceSpec[] = [];
  const throws = parts.map((part, j) => {
    const first = surfaces.length;
    const panels = scales[j].map((note, i) =>
      tunePanel(note, ((scales[j].length - 1) / 2 - i) * spacing, j * HARMONY_HEIGHT, balls, arrangement),
    );
    surfaces.push(...panels.map(({ surface }) => ({ ...surface, x: round(surface.x + (parts.length > 1 ? stances[j].x : 0), 3) })));
    return part.map((_, i) => {
      const note = part[(i + lead) % part.length];
      if (note === undefined) return `${balls}`;
      const panel = scales[j].indexOf(note);
      const { style, dwell } = panels[panel][i % 2 === 0 ? 'right' : 'left'];
      return `${balls}B{${LETTERS[style]}1${(first + panel).toString(36)}}D{${dwell}}`;
    }).join('');
  });
  const cm = (metres: number) => Math.round(metres * 100);
  return {
    ...DEFAULT_SPEC,
    siteswap: throws.length > 1 ? `<${throws.join('|')}>` : throws[0],
    beat,
    path: `(${cm(catchAt)})(${cm(throwAt)})`,
    startingSide: 'right',
    bounciness: BOUNCINESS,
    jugglers: throws.length > 1 ? stances : [],
    surfaces,
  };
}

/** The room a juggler needs, in metres, however few notes they have. */
const MIN_WIDTH = 1;

const parseNotes = (text: string): (number | undefined)[] =>
  text.split(/[\s|]+/).filter(Boolean).map((n) => (n === '-' ? undefined : noteNumber(n)));

const round = (value: number, places: number): number => Number(value.toFixed(places));

/** The same tune for someone who comes in later, and lower. As it goes round and round, it never ends. */
export function roundOf(notes: string, { beats, semitones }: { beats: number; semitones: number }): string {
  const part = parseNotes(notes).map((n) => (n === undefined ? '-' : noteName(n + semitones)));
  return [...part.slice(-beats), ...part.slice(0, -beats)].join(' ');
}

const LETTERS: Record<BounceStyle, string> = { lift: 'L', hyperlift: 'HL', force: 'F', hyperforce: 'HF' };

interface Strike {
  style: BounceStyle;
  /** Beats that the ball is held for first. */
  dwell: number;
}

interface Panel {
  surface: SurfaceSpec;
  /** How to play it with each hand. */
  right: Strike;
  left: Strike;
}

const { radius, grip } = PROP_SHAPES.ball;

function tunePanel(note: number, x: number, y: number, balls: number, arrangement: Arrangement): Panel {
  const { beat, strike, throwAt, catchAt, spacing, reach } = arrangement;
  /** The two halves of a throw by the right (1) or left (-1) hand that hits a point after being held for so many beats. */
  const throwBy = (side: 1 | -1) => (point: Vec3, dwell: number) => {
    const height = BODY.handHeight + grip;
    const down = Flight.direct(vec(side * throwAt, height, 0), point, (strike - dwell) * beat);
    const up = Flight.direct(point, vec(-side * catchAt, height, 0), (balls - strike) * beat);
    return { down, up, turn: sub(up.tossVelocity, down.catchVelocity) };
  };
  const hands = [throwBy(1), throwBy(-1)];

  // A bounce pushes a ball straight away from the panel, so that is how it would have to face for each hand. Go in between.
  const middle = vec(x, y + radius, -reach);
  const facing = hands.map((hand) => {
    let best = { miss: Infinity, dwell: 0, normal: vec() };
    for (let dwell = MIN_DWELL; dwell < Math.min(MAX_DWELL, strike - 0.2); dwell += 0.01) {
      const { down, up, turn } = hand(middle, dwell);
      const normal = normalize(turn);
      const miss = Math.abs(dot(up.tossVelocity, normal) + BOUNCINESS * dot(down.catchVelocity, normal));
      if (miss < best.miss) best = { miss, dwell, normal };
    }
    return best;
  });
  const normal = normalize(add(facing[0].normal, facing[1].normal));
  const surface: SurfaceSpec = {
    x: round(x, 3),
    y,
    z: -reach,
    tilt: round(Math.acos(clamp(normal.y, -1, 1)) / RADIANS, 1),
    heading: round(Math.atan2(normal.x, normal.z) / RADIANS, 1),
    size: round(spacing * 0.46, 3),
    note,
  };

  // Now that it is fixed, find where each hand really hits it and how long to hold the ball, by Newton's method.
  const plane = toSurface(surface);
  const [right, left] = hands.map((hand, i): Strike => {
    let guess = vec(0, 0, facing[i].dwell);
    const at = (g: Vec3) => hand(addScaled(addScaled(addScaled(plane.center, plane.normal, radius), plane.right, g.x), plane.up, g.y), g.z);
    const miss = (g: Vec3) => {
      const { down, up, turn } = at(g);
      return vec(
        dot(turn, plane.right),
        dot(turn, plane.up),
        dot(up.tossVelocity, plane.normal) + BOUNCINESS * dot(down.catchVelocity, plane.normal),
      );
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
    if (!(length(miss(guess)) < 1e-6 && isOn && guess.z >= MIN_DWELL && guess.z <= MAX_DWELL))
      throw new PatternError(`There is no way to play ${noteName(note)} at this speed`);
    const { down, up } = at(guess);
    return { style: styleOf({ tossVelocity: down.tossVelocity, catchVelocity: up.catchVelocity }), dwell: round(guess.z, 3) };
  });
  return { surface, right, left };
}

const RADIANS = Math.PI / 180;
const STEP = 1e-6;
/** Beats that a ball can reasonably be held for. */
const MIN_DWELL = 0.3;
const MAX_DWELL = 1.7;
