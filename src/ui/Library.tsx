import type { PatternSpec, RandomOptions } from '../core';
import { EXAMPLES } from '../library/examples';
import { Choice, Section } from './controls';
import { toQuery } from './link';

interface Props {
  spec: PatternSpec;
  random: RandomOptions;
  onLoad: (spec: PatternSpec) => void;
  onRandom: () => void;
  onRandomOptions: (options: RandomOptions) => void;
}

const ANY = 'any';
const STYLES = [[ANY, 'Any'], ['ball', 'Balls'], ['bounce', 'Bounces'], ['club', 'Clubs'], ['ring', 'Rings']] as const;
const MODES = [[ANY, 'Any'], ['async', 'Alternating'], ['sync', 'Both hands'], ['passing', 'Passing']] as const;
const COUNTS = [ANY, '3', '4', '5', '6', '7', '8'].map((n) => [n, n === ANY ? 'Any' : n] as const);

export function Library({ spec, random, onLoad, onRandom, onRandomOptions }: Props) {
  const current = toQuery(spec);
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
      </div>
      {EXAMPLES.map((group) => (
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
