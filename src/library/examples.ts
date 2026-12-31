import { arrange, DEFAULT_SPEC, FLOURISHES, SURFACE_PRESETS, type PatternSpec } from '../core';
import { SONG_EXAMPLES } from './songs';

export interface Example {
  name: string;
  spec: PatternSpec;
  /** Shown in place of the siteswap, if that is too long to be any use. */
  detail?: string;
}

export interface ExampleGroup {
  name: string;
  examples: Example[];
}

const example = (name: string, siteswap: string, rest: Partial<PatternSpec> = {}): Example => ({
  name,
  spec: { ...DEFAULT_SPEC, siteswap, ...rest },
});

/** Settings that several bounce patterns share. */
const lift = { beat: 0.3, path: '(30)(22)', surfaces: SURFACE_PRESETS.floor };
const force = { beat: 0.26, path: '(30)(15)', surfaces: SURFACE_PRESETS.floor };
const clubs = { props: ['club' as const], beat: 0.28 };

const { chops, tomahawks, 'low swings': lowSwings, fans, wipers } = FLOURISHES;
/** Slow enough to see what the club is doing. */
const flourish = { ...clubs, beat: 0.3 };

/** Four of each trick, in an order where most of them lead straight into the next, with a pair of throws where they don't. */
const medley: [path: string, throws: number, dwell?: number][] = [
  [chops.path, 4, chops.dwell],
  [lowSwings.path, 4, lowSwings.dwell],
  [tomahawks.path, 4, tomahawks.dwell],
  ['(38,16,-12){0,7,-4}(4,8,-6){4,3,-6}', 1],
  ['(38,8,-12){0,7,-4}(16,2,-12){0,7,-4}', 1],
  [wipers.path, 4, wipers.dwell],
  [fans.path, 4, fans.dwell],
  ['(30,0,-6)(-20,8,-6){4,3,-6}', 1],
  ['(34,16){0,7,-4}(10,8,-12){0,7,-4}', 1],
];

export const EXAMPLES: ExampleGroup[] = [
  {
    name: 'Three',
    examples: [
      example('Cascade', '3'),
      example('Reverse cascade', '3', { path: '(10)(30)' }),
      example('Half shower', '3', { path: '(30)(10).(10)(30)' }),
      example('Tennis', '3', { path: '(35,15)(20)(7).(20)(7).(20)(7)' }),
      example('Mills Mess', '3', { path: '(3,5)(-30,5).(-3,-10)(30,-10).(0,-10)(-30,-10)', beat: 0.28 }),
      example('Windmill', '3', { path: '(-20)(20).(20)(-20)', dwell: 0.7 }),
      example('Box', '(4,2x)*', { path: '(20)', beat: 0.24 }),
      example('Shower', '51', { path: '(25)(12)', beat: 0.24 }),
      example('423', '423', { path: '(34).(34).(30)(10)' }),
      example('441', '441', { path: '(28)(12)' }),
      example('531', '531', { path: '(28)(10)' }),
    ],
  },
  {
    name: 'Tricks',
    examples: [
      example('Factory', '(2,4)(2,4x)(2x,4)', {
        path: '(20).(20).(30,40).(0).(-24,40).(30)(0)', beat: 0.24, dwell: 1.2,
      }),
      example('Yo-yo', '(4,2)', { path: '(20).(0,60,-8).(0).(0,25,-8)', beat: 0.24, dwell: 1.1 }),
      example('Columns', '(4,4)(4,0)', { path: '(20).(20).(0)' }),
      example('Claws', '3C{C}T{C}', { path: '(28)(12)' }),
      example('Penguins', '3C{P}', { path: '(38,-8)(12)' }),
      example('Backcrosses', '3', { path: '(32)(38,-5,25)(12,0,50)e(36,-5,28)', dwell: 1.2, beat: 0.32 }),
    ],
  },
  {
    name: 'Four and up',
    examples: [
      example('Fountain', '4', { path: '(32)(18)' }),
      example('Sync fountain', '(4,4)', { path: '(32)(18)' }),
      example('Wimpy', '(4x,4x)', { path: '(28,0,5)(12,0,-5).(28,0,-5)(12,0,5)' }),
      example('Four ball tower', '7531', { beat: 0.23, path: '(28)(10)' }),
      example('Gattoplex', '[54]24', { path: '(32)(10)' }),
      example('Five ball cascade', '5', { beat: 0.24 }),
      example('Martin', '[62]25', { path: '(30)(16)', dwell: 0.7 }),
      example('Five ball splits', '[54][22]2', { path: '(30)(10)' }),
      example('Six ring fountain', '6', { props: ['ring'], beat: 0.23, path: '(34)(18)' }),
      example('Seven ring cascade', '7', { props: ['ring'], beat: 0.22, path: '(34)(10)' }),
      example('Nine ball cascade', '9', { beat: 0.2, path: '(34)(8)' }),
    ],
  },
  {
    name: 'Clubs',
    examples: [
      example('Three club cascade', '3', clubs),
      example('Flats and doubles', '3S{0}3S{2}', { ...clubs, beat: 0.3 }),
      example('Four club fountain', '4', { ...clubs, path: '(34)(18)' }),
      example('Five club cascade', '5', { ...clubs, beat: 0.26, path: '(34)(10)' }),
      example('One of each', '441', { props: ['ball', 'club', 'ring'], beat: 0.28 }),
    ],
  },
  {
    name: 'Club tricks',
    examples: [
      example('Chops', '3', { ...flourish, ...chops }),
      example('Chop on one side', '3', { ...flourish, ...chops, path: `${chops.path}.(38,8,6){4,3,-6}(-12,-10,-12)` }),
      example('Tomahawks', '3', { ...flourish, ...tomahawks }),
      example('Low swings', '3', { ...flourish, ...lowSwings }),
      example('Fans', '3', { ...flourish, ...fans }),
      example('Wipers', '3', { ...flourish, ...wipers }),
      {
        ...example('Medley', medley.map(([, throws, dwell]) => `3${dwell ? `D{${dwell}}` : ''}`.repeat(throws)).join(''), {
          ...flourish,
          path: medley.map(([path, throws]) => `${path}*${throws}`).join('.'),
        }),
        detail: '3',
      },
      example('Four club chops', '4', { ...flourish, ...chops }),
      example('Five club chops', '5', { ...flourish, ...chops }),
    ],
  },
  {
    name: 'Bouncing',
    examples: [
      example('Lift', '5B{L}', { ...lift, path: '(30)(25)' }),
      example('Force', '5B{F}', force),
      example('Hyperlift', '5B{HL}', { ...lift, beat: 0.36 }),
      example('Hyperforce', '5B{HF}', { ...force, beat: 0.17, path: '(22)(24,-5)' }),
      example('Seven ball lift', '7B{L}', { ...lift, beat: 0.24, path: '(30)(10)' }),
      example('Shower off the floor', '7B{L}1', { ...lift, beat: 0.22, path: '(28)(22)' }),
      example('Double bounce', '5B{L2}', { ...lift, beat: 0.5, bounciness: 0.95, path: '(30)(25)' }),
      example('Against the wall', '5B', {
        surfaces: SURFACE_PRESETS.wall, beat: 0.24, bounciness: 0.85, path: '(30)(14)',
      }),
      example('Floor then wall', '7B{201}', {
        surfaces: SURFACE_PRESETS.floorAndWall, beat: 0.17, path: '(32)(14)',
      }),
      example('Wall then floor', '5B{210}', {
        surfaces: SURFACE_PRESETS.floorAndWall, beat: 0.3, path: '(32)(14)',
      }),
      example('Valley', '(6xB{10},6xB{11})', {
        surfaces: SURFACE_PRESETS.valley, beat: 0.22, path: '(30,0,4)(26,0,-4).(30,0,-4)(26,0,4)',
      }),
    ],
  },
  {
    name: 'Passing',
    examples: [
      example('Four count', '<3P333|3P333>', clubs),
      example('Two count', '<3P3|3P3>', clubs),
      example('Pass, pass, self', '<3P3P3|3P3P3>', clubs),
      example('Ultimates', '<3P|3P>', clubs),
      example('Seven club two count', '<4P3|34P>', { ...clubs, beat: 0.27 }),
      example('Side by side', '<4P3|34P>', { jugglers: arrange(2, 'side', 1.2) }),
      example('Feeding', '<3P23P3|3P13|33P1>', clubs),
      example('Three in a ring', '<3P23|3P33|3P13>', clubs),
      example('Bounce passing', '<5PB{F}3|5PB{F}3>', {
        beat: 0.26, surfaces: SURFACE_PRESETS.floor.map((s) => ({ ...s, size: 1.2 })),
      }),
    ],
  },
  { name: 'Songs', examples: SONG_EXAMPLES },
];
