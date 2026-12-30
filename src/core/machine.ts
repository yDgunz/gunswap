import type { Notation } from './notation';
import { throwChar } from './notation';
import type { Schedule } from './schedule';

/**
 * Siteswaps as walks through a graph of states.
 *
 * A state counts the props due to land in each lane on each upcoming beat. Lanes are
 * whatever has to be told apart when props land:
 *
 *   async    one lane, since the hands alternate
 *   sync     a lane per hand, with a "beat" for every two siteswap beats
 *   passing  a lane per juggler, all throwing async at the same time
 *
 * A siteswap is a closed walk. The same few functions therefore search, randomise,
 * step through and connect patterns of all three kinds.
 */
export type Mode = 'async' | 'sync' | 'passing';

export interface MachineOptions {
  mode: Mode;
  props: number;
  /** Highest throw, in siteswap beats. */
  maxThrow: number;
  /** Most props a hand may throw at once. */
  multiplex: number;
  /** Only used for passing. */
  jugglers: number;
}

/** lanes × beats counts, flattened, soonest beat first within each lane. */
export type State = readonly number[];

export interface LaneThrow {
  to: number;
  /** Lane beats until landing. */
  height: number;
}

/** What every lane throws on one beat. */
export type Step = LaneThrow[][];

export class Machine {
  readonly lanes: number;
  /** Beats of lookahead in a state, which is also the highest throw in lane beats. */
  readonly depth: number;

  constructor(readonly options: MachineOptions) {
    const { mode, maxThrow, jugglers } = options;
    this.lanes = mode === 'async' ? 1 : mode === 'sync' ? 2 : jugglers;
    this.depth = Math.max(1, mode === 'sync' ? Math.floor(maxThrow / 2) : maxThrow);
  }

  /** The state with every prop landing as soon as possible, as in a cascade or fountain. */
  ground(): State {
    const state = new Array<number>(this.lanes * this.depth).fill(0);
    for (let i = 0; i < this.options.props; i++) {
      const beat = Math.floor(i / this.lanes) % this.depth;
      state[(i % this.lanes) * this.depth + beat]++;
    }
    return state;
  }

  /** Whether no prop could be landing any sooner. */
  isGround(state: State): boolean {
    return this.excitement(state) === this.excitement(this.ground());
  }

  private excitement(state: State): number {
    return state.reduce((sum, count, i) => sum + count * (i % this.depth), 0);
  }

  /** Every state with the right number of props. */
  *states(): Generator<State> {
    const { props, multiplex } = this.options;
    const state = new Array<number>(this.lanes * this.depth).fill(0);
    function* fill(i: number, left: number): Generator<State> {
      if (left === 0) yield [...state];
      if (left === 0 || i === state.length || left > (state.length - i) * multiplex) return;
      for (let n = Math.min(left, multiplex); n >= 0; n--) {
        state[i] = n;
        yield* fill(i + 1, left - n);
      }
      state[i] = 0;
    }
    yield* fill(0, props);
  }

  /**
   * Every legal next step and the state it leads to. If `goal` and `remaining` are given,
   * leaves out steps from which the goal can't be reached in that many more beats.
   */
  steps(state: State, goal?: State, remaining = 0): { step: Step; state: State }[] {
    const { lanes, depth } = this;
    const { multiplex } = this.options;
    const after = new Array<number>(state.length);
    for (let lane = 0; lane < lanes; lane++) {
      for (let beat = 0; beat < depth; beat++)
        after[lane * depth + beat] = beat + 1 < depth ? state[lane * depth + beat + 1] : 0;
    }
    // The most props each slot can take now if the goal is to stay reachable.
    const room = after.map((count, i) => {
      const later = (i % depth) - remaining;
      const limit = goal && later >= 0 ? goal[i - remaining] : multiplex;
      return limit - count;
    });
    if (room.some((r) => r < 0)) return [];

    const results: { step: Step; state: State }[] = [];
    const step: Step = Array.from({ length: lanes }, () => []);
    const assign = (lane: number, left: number, slot: number): void => {
      if (left === 0) {
        if (lane + 1 < lanes) return assign(lane + 1, state[(lane + 1) * depth], 0);
        results.push({ step: step.map((throws) => [...throws]), state: [...after] });
        return;
      }
      // Props thrown together are interchangeable, so only consider them in slot order.
      for (let i = slot; i < after.length; i++) {
        if (room[i] === 0) continue;
        room[i]--;
        after[i]++;
        step[lane].push({ to: Math.floor(i / depth), height: (i % depth) + 1 });
        assign(lane, left - 1, i);
        step[lane].pop();
        after[i]--;
        room[i]++;
      }
    };
    assign(0, state[0], 0);
    return results;
  }

  /** The fewest steps from one state to any that passes the test. */
  route(from: State, isGoal: (state: State) => boolean, maxSteps = 12): Step[] | undefined {
    let frontier: { state: State; steps: Step[] }[] = [{ state: from, steps: [] }];
    const seen = new Set([from.join()]);
    for (let n = 0; n <= maxSteps; n++) {
      const done = frontier.find((f) => isGoal(f.state));
      if (done) return done.steps;
      const next: typeof frontier = [];
      for (const { state, steps } of frontier) {
        for (const option of this.steps(state)) {
          const key = option.state.join();
          if (seen.has(key)) continue;
          seen.add(key);
          next.push({ state: option.state, steps: [...steps, option.step] });
        }
      }
      frontier = next;
    }
    return undefined;
  }

  /** Writes steps in siteswap notation. */
  format(steps: Step[]): string {
    switch (this.options.mode) {
      case 'async':
        return steps.map((step) => this.formatLane(step, 0)).join('');
      case 'sync': {
        const beats = steps.map((step) => `(${this.formatLane(step, 0)},${this.formatLane(step, 1)})`);
        // When the second half swaps hands, "*" says so.
        const half = beats.length / 2;
        const mirrors =
          Number.isInteger(half) &&
          half > 0 &&
          steps.slice(half).every((step, i) => this.formatBeat(this.mirror(step)) === this.formatBeat(steps[i]));
        return mirrors ? `${beats.slice(0, half).join('')}*` : beats.join('');
      }
      case 'passing': {
        const jugglers = Array.from({ length: this.lanes }, (_, lane) =>
          steps.map((step) => this.formatLane(step, lane)).join(''),
        );
        return `<${jugglers.join('|')}>`;
      }
    }
  }

  formatBeat(step: Step): string {
    return step.map((_, lane) => this.formatLane(step, lane)).join(',');
  }

  private formatLane(step: Step, lane: number): string {
    const throws = step[lane].map(({ to, height }) => {
      if (this.options.mode === 'async') return throwChar(height);
      if (this.options.mode === 'sync') return throwChar(height * 2) + (to === lane ? '' : 'x');
      return throwChar(height) + (to === lane ? '' : this.lanes > 2 ? `P${to + 1}` : 'P');
    });
    if (throws.length === 0) return '0';
    return throws.length === 1 ? throws[0] : `[${throws.join('')}]`;
  }

  /** The same step with lanes shifted round: hands swapped, or jugglers renumbered. */
  mirror(step: Step, shift = 1): Step {
    const { lanes } = this;
    return step.map((_, lane) =>
      step[(lane + shift) % lanes]
        .map(({ to, height }) => ({ to: (to - shift + lanes) % lanes, height }))
        .sort((a, b) => a.to - b.to || a.height - b.height),
    );
  }
}

/** What a jugglers' state is just before the first beat, for plain async siteswaps. */
export function stateOf(notation: Notation, schedule: Schedule, depth: number): State | undefined {
  const plain =
    notation.jugglers.length === 1 && notation.jugglers[0].every((b) => b.side === 'alternate');
  if (!plain) return undefined;
  const state = new Array<number>(depth).fill(0);
  for (const { from, spec } of schedule.visits.flatMap((v) => v.tosses)) {
    // Earlier repeats of the pattern have thrown the props that are in the air at beat zero.
    for (let beat = from.beat - schedule.period; beat + spec.value >= 0; beat -= schedule.period)
      if (beat + spec.value < depth) state[beat + spec.value]++;
  }
  return state;
}
