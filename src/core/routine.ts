import { hasCollisions } from './collide';
import { PatternError } from './errors';
import { fitFlourish, FLOURISHES } from './flourish';
import { splitPaths } from './handPath';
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
  /** For an act that is all the same: beats until it could be handed over again. Otherwise all of it. */
  every?: number;
}

export interface Caption {
  beat: number;
  siteswap: string;
  note: string;
}

type Path = readonly [path: string, note: string, dwell?: number];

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
  ['(30)(25)', 'straight up and down'],
  ['(45)(5)', 'long sweeps'],
];
/** The same for clubs, which are turned on the way as well. */
const CLUB_PATHS: readonly Path[] = Object.entries(FLOURISHES).map(([note, { path, dwell }]) => [path, note, dwell]);
const PLAIN = PATHS[0][0];
/** The ones that leave most room, for getting from one trick to another. */
const ROOMY = ['(45)(5)', '(36)(-2)', '(40)(20)', '(28,24)(10,24)', '(45)(15)', '(30,0,8)(10,0,-14)', '(12,0,-12)(34,0,8)'];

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
/** Enough beats to be treated as a routine. */
const PRELUDE = 60;
/** Beats before the hands do something else, and in each part of an act with a partner. */
const PHRASE = 8;
/** A partner stands here, facing the first juggler. */
const STANCES = [
  { x: 0, z: 0, facing: 0 },
  { x: 0, z: -2.2, facing: 180 },
];
/** Beats for the last act's throws, and the light they left behind, to be gone. */
const CLEAR = 16;
/** Ways to try to get into each trick before giving up on it. */
const TRIES = 24;

/** Composes an act in which props never touch. Any with the same options can follow one another. */
export function composeAct(options?: RandomOptions, random?: () => number): Act {
  const steps = composing(options, random);
  for (;;) {
    const { done, value } = steps.next();
    if (done) return value;
  }
}

/** The same, a step at a time, for doing it in between other things. */
export function* composing(options: RandomOptions = {}, random: () => number = Math.random): Generator<undefined, Act, undefined> {
  for (let i = 0; i < 100; i++) {
    const act = yield* new Composer(options, random).compose();
    if (act) return act;
  }
  throw new PatternError('Couldn’t put a routine together from those choices.');
}

/** Just the beginning of any act with these options, to go round until one has been composed. */
export const prelude = (options: RandomOptions = {}): Act => new Composer(options, Math.random).prelude();

/** One beat of one juggler's part. */
interface Beat {
  text: string;
  spec: Throw;
}

/** Whether a prop lands on each upcoming beat. */
type Landings = readonly boolean[];

class Composer {
  /** Each juggler's throws, and the hand path for each that isn't empty. */
  private parts: { text: string[]; paths: string[] }[] = [
    { text: [], paths: [] },
    { text: [], paths: [] },
  ];
  private captions: Caption[] = [];
  private readonly setting: PatternSpec;
  private readonly start: number;
  /** The hand path to begin with, and to return to between tricks. */
  private readonly home: string;
  private readonly bounceChance: number;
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
    this.home = (rehearse(String(this.start), this.setting)[0] ?? PATHS[0])[0];
  }

  prelude(): Act {
    const { start, setting, home } = this;
    return {
      spec: { ...setting, siteswap: String(start).repeat(PRELUDE), path: home, jugglers: STANCES.slice(0, 1) },
      captions: [{ beat: 0, siteswap: String(start), note: openingNote(start) }],
      handover: CLEAR,
      every: 2,
    };
  }

  *compose(): Generator<undefined, Act | undefined, undefined> {
    const { start, options, random } = this;
    const opening = [beatsOf(String(start)), REST];
    this.landings = landingsOf(opening);
    this.caption(String(start), openingNote(start));
    // Everything in the air at the handover has to land before the tricks begin.
    this.perform(opening, CLEAR + 4 + Math.max(4, start), [this.home, PLAIN]);

    const partnerChance = { passing: 1, async: 0, sync: 0 }[options.mode ?? 'passing'] && (options.mode ? 1 : 0.6);
    const visit = random() < partnerChance ? 2 + Math.floor(random() * (SCENES - 3)) : -1;
    const [least, most] = options.props ? [Math.max(3, start - 1), Math.min(8, start + 1)] : [3, 5];
    // At least one prop comes and one goes, but when is a surprise.
    const change = 1 + Math.floor(random() * (SCENES - 2));
    let count = start;
    for (let scene = 0; scene < SCENES; scene++) {
      yield;
      if (scene === visit) {
        if (!this.partner()) return undefined;
        count = Math.max(least, 3);
      }
      let next = count;
      if (scene === change || random() < 0.35) next += count <= least || (count < most && random() < 0.6) ? 1 : -1;
      const mustBounce = this.bounceChance > 0 && scene >= SCENES - 2 && !this.captions.some((c) => c.siteswap.includes('B'));
      // If a trick can't be fitted in, the show goes on without it.
      if (this.trick(next, mustBounce || random() < this.bounceChance)) count = next;
      else if (scene === change || (mustBounce && scene === SCENES - 1)) return undefined;
    }
    if (this.captions.length < SCENES) return undefined;
    yield;
    const finish = (attempt: number) => {
      if (!this.join(landingsOf(opening), attempt)) return false;
      // Hands alternate, so an odd act would begin the next one with the wrong hand.
      if (this.beat % 2) this.padOpening(opening[0][0].text);
      return !collides(this.write());
    };
    if (!this.attempt(finish, TRIES)) return undefined;
    return { spec: this.write(), captions: this.captions, handover: CLEAR };
  }

  /** Tries something until it works out, putting everything back in between. */
  private attempt(action: (attempt: number) => boolean, tries: number): boolean {
    const { parts, captions, landings, beat } = this;
    for (let i = 0; i < tries; i++) {
      this.parts = parts.map(({ text, paths }) => ({ text: [...text], paths: [...paths] }));
      this.captions = captions.map((c) => ({ ...c }));
      this.landings = landings;
      this.beat = beat;
      if (action(i)) return true;
    }
    Object.assign(this, { parts, captions, landings, beat });
    return false;
  }

  /** Adds something to the act, in a way that keeps props from touching. */
  private settle(add: (attempt: number) => boolean, tries: number): boolean {
    // Until they land, earlier throws can still be hit by new ones.
    const from = Math.max(0, this.beat - DEPTH);
    return this.attempt((i) => add(i) && !this.collidesSince(from), tries);
  }

  /** Whether anything touches from a beat until now. The way back to the start is still a sketch. */
  private collidesSince(from: number): boolean {
    const { parts, captions, landings, beat, setting } = this;
    this.parts = parts.map(({ text, paths }) => ({ text: [...text], paths: [...paths] }));
    const opening = [beatsOf(String(this.start)), REST];
    const closed = this.join(landingsOf(opening), 0);
    const spec = this.write();
    Object.assign(this, { parts, captions, landings, beat });
    return !closed || collides(spec, { from: from * setting.beat, to: beat * setting.beat });
  }

  private get hasPartner(): boolean {
    return this.parts[1].text.some((t) => t !== '0');
  }

  /** One juggler and one siteswap, with a change of hand path halfway if possible. */
  private trick(count: number, bounce: boolean): boolean {
    const old = new Set(this.captions.map((c) => c.siteswap));
    const choices = TRICKS[count]
      // Lower throws come back up too soon to go by way of the floor.
      .map((plain) => ({ plain, siteswap: bounce ? plain.replace(/(?<!\{)[5-9a-f]/g, '$&B') : plain }))
      .filter(({ plain, siteswap }) => !(bounce && siteswap === plain) && !old.has(nameOf(siteswap)));
    for (const { siteswap } of shuffled(choices, this.random).slice(0, 4)) {
      const paths = this.varied(rehearse(siteswap, this.setting));
      if (paths.length === 0) continue;
      const part = [beatsOf(siteswap), REST];
      const beats = Math.ceil(PHRASE / part[0].length) * part[0].length;
      const phrase = ([path, note, dwell]: Path) => {
        const style = siteswap.includes('B') ? 'off the floor, ' : siteswap.includes('{') ? 'claws, ' : '';
        this.caption(nameOf(siteswap), style + note);
        this.perform(dwell ? [holding(part[0], dwell), REST] : part, beats, [fitFlourish({ path, dwell }, siteswap).path, PLAIN]);
      };
      let first = 0;
      const begin = (attempt: number) => {
        first = attempt % paths.length;
        if (!this.join(landingsOf(part), attempt)) return false;
        phrase(paths[first]);
        return true;
      };
      if (!this.settle(begin, TRIES)) continue;
      const others = paths.filter((_, i) => i !== first);
      this.settle((attempt) => {
        phrase(others[attempt]);
        return true;
      }, others.length);
      return true;
    }
    return false;
  }

  /** In any order, except that flourishes take turns with ordinary hand paths. The one held for longest is tried first until it's been done. */
  private varied(paths: readonly Path[]): Path[] {
    const mixed = shuffled(paths, this.random);
    const flourishes = mixed.filter((p) => CLUB_PATHS.includes(p));
    if (flourishes.length === 0) return mixed;
    const others = mixed.filter((p) => !CLUB_PATHS.includes(p));
    const demanding = flourishes.reduce((a, b) => ((b[2] ?? 0) > (a[2] ?? 0) ? b : a));
    const isDue = !!demanding[2] && !this.captions.some((c) => c.note === demanding[1]);
    if (isDue) flourishes.unshift(...flourishes.splice(flourishes.indexOf(demanding), 1));
    const turns = isDue || this.random() < 0.5 ? [flourishes, others] : [others, flourishes];
    return mixed.flatMap((_, i) => turns.flatMap((t) => t.slice(i, i + 1)));
  }

  /** Someone joins in, juggles, passes for a while and leaves again. */
  private partner(): boolean {
    const section = (a: string, b: string, note: string, beats: number) => {
      const part = [beatsOf(a), beatsOf(b)];
      return this.settle((attempt) => {
        if (!this.join(landingsOf(part), attempt)) return false;
        this.caption(a === b && beats < PHRASE ? a : `<${a}|${b}>`, note);
        this.perform(part, Math.ceil(beats / part[0].length) * part[0].length, [PLAIN, PLAIN]);
        return true;
      }, TRIES);
    };
    if (!section('3', '3', 'a partner joins', PHRASE - 2)) return false;
    const passed = shuffled(PASSING, this.random).filter(([a, b, note], i) => i < 2 && section(a, b, note, 12));
    return passed.length > 0;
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
    const cycle = splitPaths(path);
    part.text.push(...throws);
    // Hand paths are dealt out to throws, but not to empty hands.
    part.paths.push(...throws.filter((t) => t !== '0').map((_, i) => cycle[i % cycle.length]));
  }

  /**
   * Gets everyone from where they are to the start of the next part. The first attempt does so in as
   * few beats as possible, and later ones by any other way that isn't much longer.
   */
  private join(goal: Landings[], attempt: number): boolean {
    let spare = Math.floor(this.random() * Math.min(5, 1 + attempt / 4));
    const path = attempt < 3 ? this.home : this.pick(ROOMY);
    const routes = goal.map((to, j) => routesBetween(this.landings[j], to, attempt ? this.random : undefined));
    for (let beats = 0; beats <= LONGEST_LINK; beats++) {
      const links = routes.map((route) => route(beats));
      if (links.some((l) => !l) || spare-- > 0) continue;
      links.forEach((l, j) => this.add(j, l!, path));
      this.beat += beats;
      this.landings = goal;
      return true;
    }
    return false;
  }

  private padOpening(text: string): void {
    this.parts[0].text.unshift(text);
    this.parts[0].paths.unshift(this.home);
    this.parts[1].text.unshift('0');
    this.beat++;
    for (const caption of this.captions.slice(1)) caption.beat++;
  }

  private write(): PatternSpec {
    const starts = new Set(this.captions.map((c) => c.beat));
    const parts = this.hasPartner ? this.parts : this.parts.slice(0, 1);
    const texts = parts.map(({ text }) => text.map((t, i) => (i > 0 && starts.has(i) ? ` ${t}` : t)).join(''));
    return {
      ...this.setting,
      jugglers: STANCES.slice(0, parts.length),
      siteswap: texts.length > 1 ? `<${texts.join('|')}>` : texts[0],
      path: parts.map(({ paths }) => shorten(paths)).join('|'),
    };
  }

  private pick<T>(items: readonly T[]): T {
    return items[Math.floor(this.random() * items.length)];
  }
}

const openingNote = (props: number): string => (props % 2 ? 'cascade' : 'fountain');

/** A juggler's part, a beat at a time. Everything here is async, with one prop to a throw. */
const beatsOf = (siteswap: string): Beat[] =>
  parseSiteswap(siteswap).jugglers[0].map(({ throws: [spec] }) => ({ spec, text: siteswap.slice(spec.at, spec.end) }));

/** The same throws after holding on for longer. */
const holding = (part: Beat[], dwell: number): Beat[] =>
  part.map((beat) => (beat.spec.value ? { ...beat, text: `${beat.text}D{${dwell}}` } : beat));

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

const LONGEST_LINK = 16;
const HIGHEST_LINK = 9;

/** A state of the hands on the way from one part to another. */
interface Place {
  /** Bit n is set if a prop lands n beats from now. */
  state: number;
  /** Props still to come in, or if negative to go out. */
  spare: number;
  throws: { text: string; before: Place['throws'] } | undefined;
}

/**
 * Finds throws that lead from one state to another in a given number of beats, bringing in or sending
 * off however many props make up the difference. A prop can only drop into an empty hand. With `random`
 * they are any such throws, instead of always the same.
 */
function routesBetween(from: Landings, to: Landings, random?: () => number): (beats: number) => string[] | undefined {
  const bits = (landings: Landings) => landings.reduce((sum, lands, i) => sum + (lands ? 1 << i : 0), 0);
  const total = (landings: Landings) => landings.filter(Boolean).length;
  const [start, goal] = [bits(from), bits(to)];
  const upwards = Array.from({ length: HIGHEST_LINK }, (_, i) => i + 1);
  const heights = random ? shuffled(upwards, random) : upwards;
  const key = (state: number, spare: number) => (state << 5) + spare + 16;
  const first: Place = { state: start, spare: total(to) - total(from), throws: undefined };
  // Every place that can be reached in 0 beats, 1 beat, 2 beats...
  const reached = [new Map([[key(first.state, first.spare), first]])];
  const step = (places: Map<number, Place>) => {
    const next = new Map<number, Place>();
    for (const { state, spare, throws } of places.values()) {
      const after = state >> 1;
      const go = (text: string, state: number, spare: number) => {
        const k = key(state, spare);
        if (!next.has(k) || (random && random() < 0.3)) next.set(k, { state, spare, throws: { text, before: throws } });
      };
      const landing = (h: number) => 1 << (h - 1);
      if (state & 1) {
        for (const h of heights) if (!(after & landing(h))) go(String(h), after | landing(h), spare);
        if (spare < 0) go('5O', after, spare + 1);
      } else {
        if (spare > 0) for (const h of heights) if (h > 2 && !(after & landing(h))) go(`${h}I`, after | landing(h), spare - 1);
        go('0', after, spare);
      }
    }
    return next;
  };
  return (beats) => {
    while (reached.length <= beats) reached.push(step(reached.at(-1)!));
    const end = reached[beats].get(key(goal, 0));
    if (!end) return undefined;
    const result: string[] = [];
    for (let t = end.throws; t; t = t.before) result.unshift(t.text);
    return result;
  };
}

/** A trick as it is usually written, without how it is caught. */
const nameOf = (siteswap: string): string => siteswap.replace(/[CT]\{C\}/g, '');

const rehearsals = new Map<string, readonly Path[]>();

/** The hand paths that a trick can be done with, without props touching. */
function rehearse(siteswap: string, setting: PatternSpec): readonly Path[] {
  const key = `${siteswap} ${setting.props} ${setting.beat}`;
  let clean = rehearsals.get(key);
  if (!clean) {
    const paths = setting.props.includes('club') ? [...PATHS, ...CLUB_PATHS] : PATHS;
    clean = paths.filter(([path, , dwell]) => !collides({ ...setting, siteswap, ...fitFlourish({ path, dwell }, siteswap) }));
    rehearsals.set(key, clean);
  }
  return clean;
}

/** Whether props touch. So do any that can't be juggled at all. */
function collides(spec: PatternSpec, during?: { from: number; to: number }): boolean {
  try {
    return hasCollisions(new Pattern(spec), during);
  } catch (error) {
    if (error instanceof PatternError) return true;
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
