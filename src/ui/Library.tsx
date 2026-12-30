import { randomPattern, type PatternSpec } from '../core';
import { EXAMPLES } from '../library/examples';
import { Section } from './controls';
import { toQuery } from './link';

interface Props {
  spec: PatternSpec;
  onLoad: (spec: PatternSpec) => void;
}

export function Library({ spec, onLoad }: Props) {
  const current = toQuery(spec);
  return (
    <>
      <button type="button" className="primary wide" onClick={() => onLoad(randomPattern())}>
        Random pattern
      </button>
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
