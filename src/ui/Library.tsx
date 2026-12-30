import { useState } from 'react';
import type { PatternSpec, RandomOptions } from '../core';
import { EXAMPLES } from '../library/examples';
import { Choice, Section } from './controls';
import { toQuery } from './link';

interface Props {
  spec: PatternSpec;
  random: RandomOptions;
  onLoad: (spec: PatternSpec) => void;
  onRandom: () => void;
  onRoutine: () => void;
  onRandomOptions: (options: RandomOptions) => void;
}

const ANY = 'any';
const STYLES = [[ANY, 'Any'], ['ball', 'Balls'], ['bounce', 'Bounces'], ['club', 'Clubs'], ['ring', 'Rings']] as const;
const MODES = [[ANY, 'Any'], ['async', 'Alternating'], ['sync', 'Both hands'], ['passing', 'Passing']] as const;
const COUNTS = [ANY, '3', '4', '5', '6', '7', '8'].map((n) => [n, n === ANY ? 'Any' : n] as const);

export function Library({ spec, random, onLoad, onRandom, onRoutine, onRandomOptions }: Props) {
  const current = toQuery(spec);
  const [filter, setFilter] = useState('');
  const groups = matching(filter);
  return (
    <>
      <div className="random">
        <button type="button" className="primary wide" onClick={onRandom}>Random pattern</button>
        <Choice
          label="Random props"
          value={random.style ?? ANY}
          options={STYLES}
          onChange={(style) => onRandomOptions({ ...random, style: style === ANY ? undefined : style })}
        />
        <Choice
          label="Random kind of pattern"
          value={random.mode ?? ANY}
          options={MODES}
          onChange={(mode) => onRandomOptions({ ...random, mode: mode === ANY ? undefined : mode })}
        />
        <Choice
          label="Random number of props"
          value={String(random.props ?? ANY)}
          options={COUNTS}
          onChange={(props) => onRandomOptions({ ...random, props: props === ANY ? undefined : Number(props) })}
        />
        <button
          type="button"
          className="wide"
          disabled={random.mode === 'sync' || random.mode === 'passing'}
          onClick={onRoutine}
        >
          Endless routine
        </button>
        <p className="note">
          {random.mode === 'sync' || random.mode === 'passing'
            ? 'Routines need Any or Alternating.'
            : 'Several tricks run together, without ever stopping.'}
        </p>
      </div>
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
                  <code>{example.spec.siteswap}</code>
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
