import { countCollisions, Machine, stateOf, type Pattern } from '../core';

const MAX_DEPTH = 12;

/** A line about the pattern: its props, its length, and how to get into it from the base pattern. */
export function describe(pattern: Pattern): string {
  const { notation, schedule, props, jugglerCount } = pattern;
  const facts = [
    `${props.length} prop${props.length === 1 ? '' : 's'}`,
    ...(jugglerCount > 1 ? [`${jugglerCount} jugglers`] : []),
    `${notation.length} beat${notation.length === 1 ? '' : 's'}`,
  ];

  const collisions = countCollisions(pattern);
  facts.push(collisions ? `props touch ${collisions === 1 ? 'once' : `${collisions} times`}` : 'no collisions');

  const highest = Math.max(...schedule.visits.flatMap((v) => v.tosses.map((t) => t.spec.value)));
  const depth = Math.max(highest, props.length + 1);
  const state = depth <= MAX_DEPTH ? stateOf(notation, schedule, depth) : undefined;
  if (state && state.every((n) => n <= 1)) {
    const machine = new Machine({ mode: 'async', props: props.length, maxThrow: depth, multiplex: 1, jugglers: 1 });
    if (machine.isGround(state)) facts.push('ground state');
    else {
      const target = state.join();
      const entry = machine.route(machine.ground(), (s) => s.join() === target);
      const exit = machine.route(state, (s) => machine.isGround(s));
      facts.push('excited state');
      if (entry && exit) facts.push(`enter with ${machine.format(entry)}, leave with ${machine.format(exit)}`);
    }
  }
  return facts.join(', ');
}
