import { countCollisions } from './collide';
import { PatternError } from './errors';
import { parseSiteswap, type Throw } from './notation';
import { createPropPose, DEFAULT_SPEC, Pattern, type PatternSpec } from './pattern';
import type { RandomOptions } from './random';
import { SURFACE_PRESETS } from './surface';
import { distance } from './vec3';

/**
 * Endless routines, one act at a time.
 *
 * An act is an ordinary, if very long, pattern: tricks joined together by the throws that
 * lead from one's state to the next's. On the way props drop in and fly off, balls take to
 * the floor and a partner comes and goes. Every act begins with the same few seconds of
 * cascade, and being a pattern it ends by going back to its beginning. So during those
 * seconds one act can be exchanged for another without anything moving.
 */
export interface Act {
  spec: PatternSpec;
  /** What is being done, from which beat. */
  captions: Caption[];
  /** The beat on which this act looks just like any other with the same options. */
  handover: number;
}

export interface Caption {
  beat: number;
  siteswap: string;
  note: string;
}

type Path = readonly [path: string, note: string];

/** Different ways to move the hands. Which ones suit a trick is found out by trying them. */
const PATHS: readonly Path[] = [
  ['(30)(10)', 'inside throws'],
  ['(10)(30)', 'outside throws'],
  ['(30)(10).(10)(30)', 'half shower'],
  ['(3,5)(-30,5).(-3,-10)(30,-10).(0,-10)(-30,-10)', 'Mills Mess'],
  ['(20)(-20).(-20)(20)', 'windmill'],
  ['(28,24)(10,24)', 'high hands'],
  ['(30)(10).(28,24)(10,24)', 'high and low'],
  ['(40)(20)', 'wide'],
  ['(36)(-2)', 'reaching across'],
  ['(30,0,8)(10,0,-14)', 'scooping forward'],
  ['(12,0,-12)(34,0,8)', 'drawing back'],
  ['(32)(16)', 'close columns'],
  ['(26,-8)(26,14)', 'lifting'],
];
const PLAIN = PATHS[0];

const TRICKS: Record<number, readonly string[]> = {
  3: ['3', '3', '3', '441', '531', '423', '51', '45141', '5241', '6231', '7131', '3C{C}T{C}'],
  4: ['4', '4', '53', '534', '5551', '7531', '633', '71', '7441', '6424', '5524'],
  5: ['5', '5', '645', '744', '66661', '753', '97531', '88441', '7571'],
  6: ['6', '75', '756', '77772', 'b97531', '9555', '864', '774'],
  7: ['7', '867', '966', '88883', 'db97531', '975'],
  8: ['8', '97', '978', '99994', '996'],
};

/** Both jugglers' throws, by how many props they start with between them. */
const PASSING: readonly (readonly [string, string, string])[] = [
  ['3P333', '3P333', 'four count'],
  ['3P3', '3P3', 'two count'],
  ['3P3P3', '3P3P3', 'pass, pass, self'],
  ['3P', '3P', 'ultimates'],
  ['4P3', '34P', 'seven between two'],
];

const SCENES = 7;
/** Beats before the hands do something else, and in each part of an act with a partner. */
const PHRASE = 8;
/** A partner stands here, facing the first juggler. */
const STANCES = [
  { x: 0, z: 0, facing: 0 },
  { x: 0, z: -2.2, facing: 180 },
];
/** Beats for the last act's throws, and the light they left behind, to be gone. */
const CLEAR = 16;

/**
 * Composes an act. Any with the same options can follow one another. More attempts take longer,
 * but leave fewer moments where props touch.
 */
export function composeAct(options: RandomOptions = {}, random: () => number = Math.random, attempts = 4): Act {
  let best: Act | undefined;
  let fewest = Infinity;
  for (let i = 0; (i < attempts || !best) && i < 50 && fewest > 1; i++) {
    const act = new Composer(options, random).compose();
    const collisions = act && collisionsIn(act.spec);
    if (act && collisions !== undefined && collisions < fewest) [best, fewest] = [act, collisions];
  }
  if (!best) throw new PatternError('Couldn’t put a routine together from those choices.');
  return best;
}

/** One beat of one juggler's part. */
interface Beat {
  text: string;
  spec: Throw;
}

/** Whether a prop lands on each upcoming beat. */
type Landings = readonly boolean[];

class Composer {
  /** Each juggler's throws, and the hand path for each that isn't empty. */
  private readonly parts: { text: string[]; paths: string[] }[] = [
    { text: [], paths: [] },
    { text: [], paths: [] },
  ];
  private readonly captions: Caption[] = [];
  private readonly setting: PatternSpec;
  private readonly start: number;
  private readonly bounceChance: number;
  /** Tricks that have had their turn. */
  private readonly done = new Set<string>();
  private landings: Landings[] = [];
  private beat = 0;

  constructor(private readonly options: RandomOptions, private readonly random: () => number) {
    const { style, props } = options;
    this.start = Math.min(8, Math.max(3, props ?? 3));
    this.bounceChance = style === 'bounce' ? 0.75 : style === undefined ? 0.3 : 0;
    this.setting = {
      ...DEFAULT_SPEC,
      props: [style === undefined || style === 'bounce' ? 'ball' : style],
      surfaces: this.bounceChance ? SURFACE_PRESETS.floor : [],
      beat: style === 'club' ? 0.28 : 0.26,
    };
  }

  compose(): Act | undefined {
    const { start, options, random } = this;
    const opening = [beatsOf(String(start)), REST];
    this.landings = landingsOf(opening);
    this.caption(String(start), start % 2 ? 'cascade' : 'fountain');
    // Everything in the air at the handover has to land before the tricks begin.
    this.perform(opening, CLEAR + 4 + Math.max(4, start), [PLAIN[0], PLAIN[0]]);

    const partnerChance = { passing: 1, async: 0, sync: 0 }[options.mode ?? 'passing'] && (options.mode ? 1 : 0.6);
    const visit = random() < partnerChance ? 2 + Math.floor(random() * (SCENES - 3)) : -1;
    const [least, most] = options.props ? [Math.max(3, start - 1), Math.min(8, start + 1)] : [3, 5];
    // At least one prop comes and one goes, but when is a surprise.
    const change = 1 + Math.floor(random() * (SCENES - 2));
    let count = start;
    for (let scene = 0; scene < SCENES; scene++) {
      if (scene === visit) {
        if (!this.partner()) return undefined;
        count = Math.max(least, 3);
      }
      if (scene === change || random() < 0.35) {
        const up = count <= least || (count < most && random() < 0.6);
        count += up ? 1 : -1;
      }
      if (!this.trick(count, scene === SCENES - 2 && !this.captions.some((c) => c.siteswap.includes('B')))) return undefined;
    }
    if (!this.join(landingsOf(opening))) return undefined;
    // Hands alternate, so an odd act would begin the next one with the wrong hand.
    if (this.beat % 2) this.padOpening(opening[0][0].text);
    return {
      spec: { ...this.setting, ...this.write(), jugglers: this.hasPartner ? STANCES : STANCES.slice(0, 1) },
      captions: this.captions,
      handover: CLEAR,
    };
  }

  private get hasPartner(): boolean {
    return this.parts[1].text.some((t) => t !== '0');
  }

  /** One juggler and one siteswap, with a change of hand path halfway. */
  private trick(count: number, mustBounce: boolean): boolean {
    const bounce = this.bounceChance > 0 && (mustBounce || this.random() < this.bounceChance);
    let chosen: { siteswap: string; paths: readonly Path[] } | undefined;
    for (let i = 0; i < 8 && !chosen; i++) {
      const plain = this.pick(TRICKS[count]);
      // Lower throws come back up too soon to go by way of the floor.
      const siteswap = bounce ? plain.replace(/(?<!\{)[5-9a-f]/g, '$&B') : plain;
      if ((bounce && siteswap === plain) || this.done.has(siteswap)) continue;
      const clean = rehearse(siteswap, this.setting);
      if (clean.length) chosen = { siteswap, paths: shuffled(clean, this.random).slice(0, 2) };
    }
    chosen ??= { siteswap: TRICKS[count][0], paths: [PLAIN] };

    this.done.add(chosen.siteswap);

    const part = [beatsOf(chosen.siteswap), REST];
    if (!this.join(landingsOf(part))) return false;
    for (const [path, note] of chosen.paths) {
      const label = chosen.siteswap.includes('B') ? `off the floor, ${note}` : note;
      this.caption(chosen.siteswap.replace(/[CT]\{C\}/g, ''), chosen.siteswap.includes('{') ? `claws, ${note}` : label);
      this.perform(part, Math.ceil(PHRASE / part[0].length) * part[0].length, [path, PLAIN[0]]);
    }
    return true;
  }

  /** Someone joins in, juggles, passes for a while and leaves again. */
  private partner(): boolean {
    const together = [beatsOf('3'), beatsOf('3')];
    if (!this.join(landingsOf(together))) return false;
    this.caption('3', 'a partner joins');
    this.perform(together, PHRASE - 2, [PLAIN[0], PLAIN[0]]);
    for (const [a, b, note] of shuffled(PASSING, this.random).slice(0, 2)) {
      const part = [beatsOf(a), beatsOf(b)];
      if (!this.join(landingsOf(part))) return false;
      this.caption(`<${a}|${b}>`, note);
      this.perform(part, Math.ceil(12 / part[0].length) * part[0].length, [PLAIN[0], PLAIN[0]]);
    }
    return true;
  }

  private caption(siteswap: string, note: string): void {
    this.captions.push({ beat: this.beat, siteswap, note });
  }

  /** Repeats a part for some beats. */
  private perform(part: Beat[][], beats: number, paths: string[]): void {
    part.forEach((hand, j) =>
      this.add(j, Array.from({ length: beats }, (_, i) => hand[i % hand.length].text), paths[j]),
    );
    this.beat += beats;
  }

  private add(juggler: number, throws: string[], path: string): void {
    const part = this.parts[juggler];
    const cycle = path.split('.');
    part.text.push(...throws);
    // Hand paths are dealt out to throws, but not to empty hands.
    part.paths.push(...throws.filter((t) => t !== '0').map((_, i) => cycle[i % cycle.length]));
  }

  /** Gets everyone from where they are to the start of the next part, in as few beats as possible. */
  private join(goal: Landings[]): boolean {
    for (let beats = 0; beats <= 14; beats++) {
      const links = goal.map((to, j) => link(this.landings[j], to, beats));
      if (links.some((l) => !l)) continue;
      links.forEach((l, j) => this.add(j, l!, PLAIN[0]));
      this.beat += beats;
      this.landings = goal;
      return true;
    }
    return false;
  }

  private padOpening(text: string): void {
    this.parts[0].text.unshift(text);
    this.parts[0].paths.unshift(PLAIN[0]);
    this.parts[1].text.unshift('0');
    this.beat++;
    for (const caption of this.captions.slice(1)) caption.beat++;
  }

  private write(): { siteswap: string; path: string } {
    const starts = new Set(this.captions.map((c) => c.beat));
    const parts = this.hasPartner ? this.parts : this.parts.slice(0, 1);
    const texts = parts.map(({ text }) => text.map((t, i) => (i > 0 && starts.has(i) ? ` ${t}` : t)).join(''));
    return {
      siteswap: texts.length > 1 ? `<${texts.join('|')}>` : texts[0],
      path: parts.map(({ paths }) => shorten(paths)).join('|'),
    };
  }

  private pick<T>(items: readonly T[]): T {
    return items[Math.floor(this.random() * items.length)];
  }
}

/** A juggler's part, a beat at a time. Everything here is async, with one prop to a throw. */
const beatsOf = (siteswap: string): Beat[] =>
  parseSiteswap(siteswap).jugglers[0].map(({ throws: [spec] }) => ({ spec, text: siteswap.slice(spec.at, spec.end) }));

const REST = beatsOf('0');
/** Beats of lookahead, which is more than the highest throw. */
const DEPTH = 15;

/** Where props are due when a part that repeats for ever comes round to its start. */
function landingsOf(part: Beat[][]): Landings[] {
  const landings = part.map(() => new Array<boolean>(DEPTH).fill(false));
  part.forEach((beats, j) => {
    for (let beat = -DEPTH; beat < 0; beat++) {
      const { value, pass } = beats[(beat + beats.length * DEPTH) % beats.length].spec;
      if (value > 0 && beat + value >= 0) landings[pass === undefined ? j : 1 - j][beat + value] = true;
    }
  });
  return landings;
}

/**
 * Throws that lead from one state to another in exactly so many beats, bringing in or sending
 * off however many props make up the difference. A prop can only drop into an empty hand.
 */
function link(from: Landings, to: Landings, beats: number): string[] | undefined {
  const total = (s: Landings) => s.filter(Boolean).length;
  const spare = total(to) - total(from);
  interface Place {
    state: Landings;
    /** Props still to come in, or if negative to go out. */
    spare: number;
    throws: string[];
  }
  let places: Place[] = [{ state: from, spare, throws: [] }];
  for (let n = 0; n < beats; n++) {
    const next = new Map<string, Place>();
    for (const { state, spare, throws } of places) {
      const after = [...state.slice(1), false];
      const go = (text: string, spare: number, landing?: number) => {
        const result = landing === undefined ? after : after.map((s, i) => s || i === landing - 1);
        const key = `${result.map(Number).join('')} ${spare}`;
        if (!next.has(key)) next.set(key, { state: result, spare, throws: [...throws, text] });
      };
      const heights = range(1, 9).filter((h) => !after[h - 1]);
      if (state[0]) {
        for (const h of heights) go(String(h), spare, h);
        if (spare < 0) go('5O', spare + 1);
      } else {
        if (spare > 0) for (const h of heights.filter((h) => h > 2)) go(`${h}I`, spare - 1, h);
        go('0', spare);
      }
    }
    places = [...next.values()];
  }
  return places.find((p) => p.spare === 0 && p.state.every((s, i) => s === to[i]))?.throws;
}

const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i);

const rehearsals = new Map<string, readonly Path[]>();

/** The hand paths that a trick can be done with, without props touching. */
function rehearse(siteswap: string, setting: PatternSpec): readonly Path[] {
  const key = `${siteswap} ${setting.props} ${setting.beat}`;
  let clean = rehearsals.get(key);
  if (!clean) {
    clean = PATHS.filter(([path]) => collisionsIn({ ...setting, siteswap, path }) === 0);
    rehearsals.set(key, clean);
  }
  return clean;
}

function collisionsIn(spec: PatternSpec): number | undefined {
  try {
    return countCollisions(new Pattern(spec), 8);
  } catch (error) {
    if (error instanceof PatternError) return undefined;
    throw error;
  }
}

/** Writes runs of the same path as `(30)(10)*12`. */
function shorten(paths: string[]): string {
  const runs: { path: string; times: number }[] = [];
  for (const path of paths) {
    const last = runs.at(-1);
    if (last?.path === path) last.times++;
    else runs.push({ path, times: 1 });
  }
  return runs.map(({ path, times }) => (times > 1 ? `${path}*${times}` : path)).join('.');
}

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  return items
    .map((item) => ({ item, order: random() }))
    .sort((a, b) => a.order - b.order)
    .map(({ item }) => item);
}

/** A pattern at a moment, and what each of its props is known by, if not its number. */
export interface Tableau {
  pattern: Pattern;
  time: number;
  labels?: number[];
}

/**
 * Decides what each prop of a pattern is known by. Props that take over from those of another
 * pattern, at a moment when they look alike, keep their labels. After them, the lowest numbers
 * go to the props in view.
 */
export function labelProps(to: Tableau, from?: Tableau): number[] {
  const pose = createPropPose();
  const inView = ({ pattern, time }: Tableau) =>
    pattern.props.flatMap((_, i) => {
      pattern.sampleProp(pose, i, time);
      return pose.presence === 1 ? [{ i, position: { ...pose.position } }] : [];
    });
  const labels = new Map<number, number>();
  const before = from ? inView(from) : [];
  const now = inView(to);
  for (const { i, position } of now) {
    if (before.length === 0) break;
    const away = before.map((b) => distance(b.position, position));
    const [match] = before.splice(away.indexOf(Math.min(...away)), 1);
    labels.set(i, from!.labels?.[match.i] ?? match.i);
  }
  const taken = new Set(labels.values());
  const free = to.pattern.props.map((_, i) => i).filter((i) => !taken.has(i));
  for (const i of [...now.map((p) => p.i), ...to.pattern.props.keys()])
    if (!labels.has(i)) labels.set(i, free.shift()!);
  return to.pattern.props.map((_, i) => labels.get(i)!);
}
