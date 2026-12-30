import { useState } from 'react';
import type { PatternSpec, RandomOptions } from '../core';
import { EXAMPLES } from '../library/examples';
import { Choice, Labelled, Section } from './controls';
import { toQuery } from './link';

interface Props {
  spec: PatternSpec;
  random: RandomOptions;
  /** Which of the two that the choices are for is on, if either. */
  playing?: 'routine' | 'random';
  onLoad: (spec: PatternSpec) => void;
  onRandomOptions: (options: RandomOptions) => void;
}

const ANY = 'any';
const STYLES = [[ANY, 'Any'], ['ball', 'Balls'], ['bounce', 'Bounces'], ['club', 'Clubs'], ['ring', 'Rings']] as const;
const MODES = [[ANY, 'Any'], ['async', 'Alternating'], ['sync', 'Both hands'], ['passing', 'Passing']] as const;
const COUNTS = [ANY, '3', '4', '5', '6', '7', '8'].map((n) => [n, n === ANY ? 'Any' : n] as const);

export function Library({ spec, random, playing, onLoad, onRandomOptions }: Props) {
  const current = toQuery(spec);
  const [filter, setFilter] = useState('');
  const groups = matching(filter);
  const [roomy] = useState(() => matchMedia('(min-width: 821px)').matches);
  return (
    <>
      {/* Folded away on small screens, where it would push the examples out of sight. */}
      <details className="choices" open={roomy}>
        <summary>Routine and random choices</summary>
        <Labelled text="Props">
          <Choice
            label="Props"
            value={random.style ?? ANY}
            options={STYLES}
            onChange={(style) => onRandomOptions({ ...random, style: style === ANY ? undefined : style })}
          />
        </Labelled>
        <Labelled text="Number of props">
          <Choice
            label="Number of props"
            value={String(random.props ?? ANY)}
            options={COUNTS}
            onChange={(props) => onRandomOptions({ ...random, props: props === ANY ? undefined : Number(props) })}
          />
        </Labelled>
        <Labelled text="Kind of pattern">
          <Choice
            label="Kind of pattern"
            value={random.mode ?? ANY}
            options={MODES}
            onChange={(mode) => onRandomOptions({ ...random, mode: mode === ANY ? undefined : mode })}
          />
        </Labelled>
        <p className="note">
          {playing === 'routine'
            ? random.mode === 'sync'
              ? 'Routines only have alternating hands so far.'
              : 'The routine starts from these choices, then props and people come and go.'
            : playing === 'random'
              ? 'Each choice brings up another pattern that fits.'
              : 'For the next endless routine or random pattern.'}
        </p>
      </details>
      <input
        type="text"
        aria-label="Filter examples"
        placeholder="Filter examples"
        value={filter}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => setFilter(e.target.value)}
      />
      {groups.length === 0 && <p className="note">No examples match.</p>}
      {groups.map((group) => (
        <Section key={group.name} title={group.name}>
          <ul className="list">
            {group.examples.map((example) => (
              <li key={example.name}>
                <button
                  type="button"
                  aria-current={toQuery(example.spec) === current || undefined}
                  onClick={() => onLoad(example.spec)}
                >
                  <span>{example.name}</span>
                  <code>{example.detail ?? example.spec.siteswap}</code>
                </button>
              </li>
            ))}
          </ul>
        </Section>
      ))}
    </>
  );
}

/** Examples whose name or siteswap has the text in it, or whole groups whose name does. */
function matching(filter: string): typeof EXAMPLES {
  const text = filter.trim().toLowerCase();
  if (!text) return EXAMPLES;
  return EXAMPLES.map((group) =>
    group.name.toLowerCase().includes(text)
      ? group
      : {
          ...group,
          examples: group.examples.filter(({ name, spec }) =>
            `${name}\n${spec.siteswap}`.toLowerCase().includes(text),
          ),
        },
  ).filter((group) => group.examples.length > 0);
}
