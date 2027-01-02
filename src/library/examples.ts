import { arrange, CROSSINGS, DEFAULT_SPEC, FLOURISHES, SURFACE_PRESETS, type PatternSpec } from '../core';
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
const rings = { props: ['ring' as const] };
const clubs = { props: ['club' as const], beat: 0.28 };

const { chops, tomahawks, 'low swings': lowSwings, 'side swings': sideSwings, salutes, fans, wipers } = FLOURISHES;
/** Slow enough to see what the club is doing. */
const flourish = { ...clubs, beat: 0.3 };

/** Four of each trick, in an order where most of them lead straight into the next, with a pair of throws where they don't. */
const medley: [path: string, throws: number, dwell?: number][] = [
  [chops.path, 4, chops.dwell],
  [lowSwings.path, 4, lowSwings.dwell],
  [tomahawks.path, 4, tomahawks.dwell],
  ['(38,8)(-4,-4,-18){0,7,-4}', 1],
  ['(34,0,-6)(16,-4,-18){0,7,-4}', 1],
  [wipers.path, 4, wipers.dwell],
  [fans.path, 4, fans.dwell],
  ['(38,-6,-12)(-12,2,-18){0,7,-4}', 1, 1],
  ['(42,0,-6){0,7,-4}(16,-4,-12){4,3,-6}', 1, 1],
];

export const EXAMPLES: ExampleGroup[] = [
  {
    name: 'Three balls',
    examples: [
      example('Cascade', '3'),
      example('Reverse cascade', '3', { path: '(10)(30)' }),
      example('Half shower', '3', { path: '(30)(10).(10)(30)' }),
      example('Tennis', '3', { path: '(35,15)(20)(7).(20)(7).(20)(7)' }),
      example('Shower', '51', { path: '(25)(12)', beat: 0.24 }),
      example('Sync shower', '(4x,2x)', { path: '(25)(14)' }),
      example('Box', '(4,2x)*', { path: '(20)', beat: 0.24 }),
      example('Extended box', '(8,2x)(4,2x)(2x,8)(2x,4)', { path: '(20)', beat: 0.22 }),
      example('423', '423', { path: '(34).(34).(30)(10)' }),
      example('441', '441', { path: '(28)(12)' }),
      example('531', '531', { path: '(28)(10)' }),
      example('45141', '45141', { path: '(28)(12)' }),
      example('Snake', '50505'),
      example('Flash', '55500'),
    ],
  },
  {
    name: 'Three ball tricks',
    examples: [
      example('Mills Mess', '3', { path: CROSSINGS.millsMess, beat: 0.28 }),
      example('Windmill', '3', { path: CROSSINGS.windmill, dwell: 0.7, beat: 0.28 }),
      example('Boston Mess', '3', { path: '(-8,1,-11).(5,5,6).(18,1).(17,-1,-1).(4,2,2).(-12,12,-21)', beat: 0.28 }),
      example('Burke’s Barrage', '423', {
        path: '(26)(22).(23,2,-2)(12,17,-11)(-13,14,-14)(-6,-9,-9)(11,-6).(13)(15)', beat: 0.3,
      }),
      example('Over and under', '3', { path: '(-11,4,-19)(20,4,-6).(20,-8)(-11,-3,-3)', beat: 0.3 }),
      example('Crossed arms', '3', { path: '(-6,-5,-9)(-18,2,-2).(-5,8,-23)(-18,12,-17)', beat: 0.28 }),
      example('Factory', '(2,4)(2,4x)(2x,4)', {
        path: '(20).(20).(30,40).(0,0,-11).(-24,37).(30)(0,0,-10)', beat: 0.24, dwell: 1.2,
      }),
      example('Columns', '(4,4)(4,0)', { path: '(20).(20).(0)' }),
      example('Fake', '(4,2)', { path: '(25).(-3,0,-10).(5).(18,0,-10)', beat: 0.26, dwell: 1.1 }),
      example('Yo-yo', '(4,2)', { path: '(20).(0,60,-8).(0).(0,25,-8)', beat: 0.24, dwell: 1.1 }),
      example('Oy-oy', '(4,2)', { path: '(22).(2,-13,-8).(4).(0,1,-12)', beat: 0.26, dwell: 1.1 }),
      example('Claws', '3C{C}T{C}', { path: '(30,12,-6)(22,-6,-6)(13,12,-6)', beat: 0.3, dwell: 1.2 }),
      example('Reverse claws', '3C{C}T{C}', { path: '(14,12,-6)(22,-6,-6)(30,12,-6)', beat: 0.3, dwell: 1.2 }),
      example('Penguins', '3C{P}', { path: '(38,-8)(12)' }),
      example('Overhead', '3', { path: '(24,60,-6)(10,64,-6)', beat: 0.28 }),
      example('Statue of Liberty', '51', { path: '(7,-6,-10)(4,-4,-6).(12,47,-10)(4,42,-12)', beat: 0.3 }),
      example('Backcrosses', '3', { path: CROSSINGS.behindTheBack, dwell: 1.1, beat: 0.32 }),
    ],
  },
  {
    name: 'Four balls',
    examples: [
      example('Fountain', '4', { path: '(32)(18)' }),
      example('Reverse fountain', '4', { path: '(16)(32)' }),
      example('Sync fountain', '(4,4)', { path: '(32)(18)' }),
      example('Four ball columns', '(4,4)', { path: '(32).(32).(12).(12)' }),
      example('Wimpy', '(4x,4x)', { path: '(28,0,5)(12,0,-5).(28,0,-5)(12,0,5)' }),
      example('Four ball half shower', '53', { path: '(31,1,2)(12,-1,-3).(12,-1,-5)(33,0,3)' }),
      example('Four ball shower', '71', { path: '(26)(12)', beat: 0.23 }),
      example('Four ball sync shower', '(6x,2x)', { path: '(26)(13)', beat: 0.23 }),
      example('534', '534', { path: '(33,0,2)(7,0,-2)' }),
      example('552', '552', { path: '(30)(12)' }),
      example('5551', '5551', { path: '(30)(12)' }),
      example('Four ball tower', '7531', { beat: 0.23, path: '(28)(10)' }),
      example('Multiplex cascade', '[33]33'),
    ],
  },
  {
    name: 'Five and up',
    examples: [
      example('Five ball cascade', '5', { beat: 0.24 }),
      example('Five ball reverse', '5', { beat: 0.25, path: '(10)(32)' }),
      example('Five ball half shower', '5', { beat: 0.25, path: '(35,1,-3)(9,-1,3).(10,3,1)(36,9,-1)' }),
      example('Five ball sync', '(6x,4)*', { beat: 0.24, path: '(30)(14)' }),
      example('645', '645', { beat: 0.24, path: '(32)(14)' }),
      example('744', '744', { beat: 0.24 }),
      example('66661', '66661', { beat: 0.23 }),
      example('Five ball tower', '97531', { beat: 0.22 }),
      example('Gattoplex', '[54]24', { path: '(32)(10)' }),
      example('Martin', '[62]25', { path: '(30)(16)', dwell: 0.7 }),
      example('Five ball splits', '[54][22]2', { path: '(30)(10)' }),
      example('Six ball half shower', '75', { beat: 0.23, path: '(34)(10,-1).(14)(34)' }),
      example('Six ball wimpy', '(6x,6x)', { beat: 0.24, path: '(30,0,6)(12,0,-6).(30,0,-6)(12,0,6)' }),
      example('Seven ball cascade', '7', { beat: 0.21, path: '(34)(9)' }),
      example('Nine ball cascade', '9', { beat: 0.2, path: '(34)(8)' }),
    ],
  },
  {
    name: 'Rings',
    examples: [
      example('Three ring cascade', '3', { ...rings, beat: 0.28, path: '(34,1,-1)(8)' }),
      example('Ring half shower', '3', { ...rings, beat: 0.28, path: '(34,3)(8,-4).(9,-1)(35,14)' }),
      example('Overhead rings', '3', { ...rings, beat: 0.28, path: '(32,46,-8)(10,50,-8)' }),
      example('Four ring fountain', '4', { ...rings, beat: 0.25, path: '(34)(18)' }),
      example('Five ring cascade', '5', { ...rings, beat: 0.24, path: '(34)(12)' }),
      example('Six ring fountain', '6', { ...rings, beat: 0.23, path: '(34)(18)' }),
      example('Seven ring cascade', '7', { ...rings, beat: 0.22, path: '(34)(10)' }),
      example('Eight ring fountain', '8', { ...rings, beat: 0.21, path: '(36)(18)' }),
    ],
  },
  {
    name: 'Clubs',
    examples: [
      example('Three club cascade', '3', clubs),
      example('Club half shower', '3', { ...clubs, beat: 0.3, path: '(37,0,2)(8,0,-3).(13)(36,5,1)' }),
      example('Club tennis', '3', { ...clubs, beat: 0.3, path: '(38,15,1)(15,4,-3).(22)(6,0,1).(25,-1)(8).(23)(5,-1,1)' }),
      example('Club shower', '51', { ...clubs, beat: 0.26, path: '(30)(12)' }),
      example('Ball, club and ring columns', '(4,4)(4,0)', { props: ['ball', 'club', 'ring'], beat: 0.28, path: '(30).(30).(0)' }),
      example('Club columns', '(4,4)(4,0)', { ...clubs, path: '(30).(30).(0)' }),
      example('Club 441', '441', { ...clubs, path: '(30)(12)' }),
      example('Club 531', '531', { ...clubs, path: '(32)(10)' }),
      example('Flats and doubles', '3S{0}3S{2}', { ...clubs, beat: 0.3 }),
      example('Reverse spins', '3S{-1}', clubs),
      example('Four club fountain', '4', { ...clubs, path: '(34)(18)' }),
      example('Four club singles', '4S{1}', { ...clubs, beat: 0.23, path: '(34)(18)' }),
      example('Four club half shower', '53', { ...clubs, path: '(35,0,2)(9,-1,-2).(13)(34,0,1)' }),
      example('Club 534', '534', { ...clubs, path: '(36)(8)' }),
      example('Five club cascade', '5', { ...clubs, beat: 0.26, path: '(34)(10)' }),
      example('Five club triples', '5S{3}', { ...clubs, path: '(36)(10)' }),
      example('Six club fountain', '6', { ...clubs, beat: 0.24, path: '(38)(18)' }),
      example('One of each', '333', { props: ['ball', 'club', 'ring'], beat: 0.28, path: '(34)(8)' }),
    ],
  },
  {
    name: 'Club tricks',
    examples: [
      example('Chops', '3', { ...flourish, ...chops }),
      example('Chop on one side', '3', { ...flourish, ...chops, path: `${chops.path}.(38,8,6){4,3,-6}(-12,-10,-12)` }),
      example('Tomahawks', '3', { ...flourish, ...tomahawks }),
      example('Salutes', '3', { ...flourish, ...salutes }),
      example('Low swings', '3', { ...flourish, ...lowSwings }),
      example('Side swings', '3', { ...flourish, ...sideSwings }),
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
      example('Four club swings', '4', { ...flourish, ...sideSwings }),
      example('Club Mills Mess', '3', { ...clubs, beat: 0.34, path: '(2,12,-1)(-19,12,-2).(-12,-10,-1)(32,-8,1).(-1,-7)(-15,-10)' }),
      example('Club backcrosses', '3', { ...clubs, beat: 0.36, dwell: 1.1, path: '(44,20,-7)(36,-17,26)(23,3,37)e(28,-5,22)' }),
    ],
  },
  {
    name: 'Bouncing',
    examples: [
      example('Three ball lift', '3B{L}', { ...lift, beat: 0.5, path: '(28,-3)(16,1)' }),
      example('Three ball force', '3B{F}', { ...force, beat: 0.34, path: '(32)(12)' }),
      example('Force shower', '5B{F}1', { ...force, path: '(28)(18)' }),
      example('Bounce columns', '(4B{L},4B{L})(4B{L},0)', { ...lift, beat: 0.38, path: '(26).(26).(0)' }),
      example('Four ball lift', '4B{L}', { ...lift, beat: 0.38, path: '(32)(19)' }),
      example('Lift', '5B{L}', { ...lift, path: '(30)(25)' }),
      example('Force', '5B{F}', force),
      example('Reverse lift', '5B{L}', { ...lift, path: '(16)(30)' }),
      example('Up and down', '7B{L}3', { ...lift, beat: 0.24, path: '(32)(24)' }),
      example('Hyperlift', '5B{HL}', { ...lift, beat: 0.36 }),
      example('Hyperforce', '5B{HF}', { ...force, beat: 0.17, path: '(22)(24,-5)' }),
      example('Six ball columns', '(6B{L},6B{L})', { ...lift, beat: 0.28, path: '(36,1,7).(36,1,7).(9,0,-9).(9,0,-9)' }),
      example('Seven ball lift', '7B{L}', { ...lift, beat: 0.24, path: '(30)(10)' }),
      example('Nine ball lift', '9B{L}', { ...lift, beat: 0.2, path: '(34)(10)' }),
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
      example('Three count', '<3P33|3P33>', clubs),
      example('Two count', '<3P3|3P3>', clubs),
      example('Pass, pass, self', '<3P3P3|3P3P3>', clubs),
      example('Ultimates', '<3P|3P>', clubs),
      example('Seven club two count', '<4P3|34P>', { ...clubs, beat: 0.27 }),
      example('Eight club two count', '<5P3|5P3>', { ...clubs, beat: 0.26 }),
      example('Eight ball ultimates', '<4P|4P>', { beat: 0.27, path: '(34)(16)' }),
      example('Ring four count', '<3P333|3P333>', { ...rings, beat: 0.27, path: '(34)(8)' }),
      example('Eight ring two count', '<5P3|5P3>', { ...rings, beat: 0.27, path: '(38,1)(10)' }),
      example('Side by side', '<4P3|34P>', { jugglers: arrange(2, 'side', 1.2) }),
      example('Feeding', '<3P23P3|3P13|33P1>', clubs),
      example('Three in a ring', '<3P23|3P33|3P13>', clubs),
      example('Four in a square', '<3P3333|333P43|3P1333|333P23>', clubs),
      example('Star', '<3P333|3P433|3P533|3P133|3P233>', { ...clubs, beat: 0.31 }),
      example('Bounce passing', '<5PB{F}3|5PB{F}3>', {
        beat: 0.26, surfaces: SURFACE_PRESETS.floor.map((s) => ({ ...s, size: 1.2 })),
      }),
    ],
  },
  { name: 'Songs', examples: SONG_EXAMPLES },
];
