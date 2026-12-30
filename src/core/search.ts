import { Machine, type MachineOptions, type State, type Step } from './machine';

export interface SearchOptions extends MachineOptions {
  minPeriod: number;
  maxPeriod: number;
  /** Only patterns that can be entered straight from the base pattern. */
  groundOnly: boolean;
  /** Only patterns that can't be split into shorter ones. */
  primeOnly: boolean;
  /** Throw values that must, or must not, appear. */
  include: number[];
  exclude: number[];
  /** Visits the options in random order, instead of highest throws first. */
  random?: () => number;
}

export interface SearchResult {
  siteswap: string;
  period: number;
  ground: boolean;
}

export const DEFAULT_SEARCH: SearchOptions = {
  mode: 'async',
  props: 3,
  maxThrow: 7,
  multiplex: 1,
  jugglers: 2,
  minPeriod: 1,
  maxPeriod: 4,
  groundOnly: false,
  primeOnly: false,
  include: [],
  exclude: [],
};

/**
 * Lazily finds siteswaps, shortest first.
 *
 * It walks out from every state, only taking steps from which it can still get back
 * in time, so almost every branch ends in a pattern. Each pattern is reached once for
 * every beat it could start on, and only the first in sort order is reported.
 */
export function* searchSiteswaps(options: SearchOptions): Generator<SearchResult> {
  const machine = new Machine(options);
  const { minPeriod, maxPeriod, random } = options;
  // Sync patterns are measured in siteswap beats, two to each step.
  const beats = options.mode === 'sync' ? 2 : 1;
  const states = [...machine.states()];

  for (let length = 1; length * beats <= maxPeriod; length++) {
    if (length * beats < minPeriod) continue;
    if (random) shuffle(states, random);
    for (const start of states) {
      for (const { steps, visited } of cycles(machine, start, length, options)) {
        if (!isRepresentative(machine, steps) || !passes(machine, steps, visited, options)) continue;
        yield {
          siteswap: machine.format(steps),
          period: length * beats,
          ground: visited.some((s) => machine.isGround(s)),
        };
      }
    }
  }
}

function* cycles(
  machine: Machine,
  start: State,
  length: number,
  { exclude, random, mode }: SearchOptions,
): Generator<{ steps: Step[]; visited: State[] }> {
  const steps: Step[] = [];
  const visited: State[] = [];
  const beats = mode === 'sync' ? 2 : 1;
  const banned = (step: Step) =>
    step.some((throws) =>
      throws.length ? throws.some((t) => exclude.includes(t.height * beats)) : exclude.includes(0),
    );

  function* walk(state: State): Generator<{ steps: Step[]; visited: State[] }> {
    if (steps.length === length) {
      if (state.every((n, i) => n === start[i])) yield { steps, visited };
      return;
    }
    visited.push(state);
    const options = machine.steps(state, start, length - steps.length - 1);
    if (random) shuffle(options, random);
    else options.reverse();
    for (const option of options) {
      if (exclude.length && banned(option.step)) continue;
      steps.push(option.step);
      yield* walk(option.state);
      steps.pop();
    }
    visited.pop();
  }
  yield* walk(start);
}

/** Picks one of the many ways to write a cycle, and rejects repeats of a shorter one. */
function isRepresentative(machine: Machine, steps: Step[]): boolean {
  const key = (sequence: Step[]) => sequence.map((s) => machine.formatBeat(s)).join(' ');
  const own = key(steps);
  for (let shift = 0; shift < machine.lanes; shift++) {
    const view = shift ? steps.map((s) => machine.mirror(s, shift)) : steps;
    for (let i = 0; i < steps.length; i++) {
      if (shift === 0 && i === 0) continue;
      const other = key([...view.slice(i), ...view.slice(0, i)]);
      if (other > own || (other === own && shift === 0)) return false;
    }
  }
  return true;
}

function passes(machine: Machine, steps: Step[], visited: State[], options: SearchOptions): boolean {
  const { include, groundOnly, primeOnly, mode } = options;
  const beats = mode === 'sync' ? 2 : 1;
  if (groundOnly && !visited.some((s) => machine.isGround(s))) return false;
  if (primeOnly && new Set(visited.map((s) => s.join())).size < visited.length) return false;
  if (mode === 'passing' && !steps.some((step) => step.some((t, lane) => t.some((x) => x.to !== lane))))
    return false;
  return include.every((value) =>
    steps.some((step) =>
      step.some((t) => (t.length ? t.some((x) => x.height * beats === value) : value === 0)),
    ),
  );
}

export function shuffle<T>(items: T[], random: () => number): void {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
}
