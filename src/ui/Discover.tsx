import { useMemo, useState } from 'react';
import { DEFAULT_SEARCH, Machine, throwValue, type Mode, type SearchOptions, type State, type Step } from '../core';
import { Choice, Section, Slider, Toggle } from './controls';
import { useSearch } from './useSearch';

interface Props {
  siteswap: string;
  onJuggle: (siteswap: string, mode: Mode) => void;
}

/** Sensible starting points, so that switching kind always finds something. */
const MODE_DEFAULTS: Record<Mode, Partial<SearchOptions>> = {
  async: { props: 3, maxThrow: 7, minPeriod: 1, maxPeriod: 4 },
  sync: { props: 4, maxThrow: 8, minPeriod: 2, maxPeriod: 4 },
  passing: { props: 6, maxThrow: 4, minPeriod: 1, maxPeriod: 3 },
};

export function Discover({ siteswap, onJuggle }: Props) {
  const [options, setOptions] = useState<SearchOptions>({ ...DEFAULT_SEARCH, ...MODE_DEFAULTS.async });
  const [include, setInclude] = useState('');
  const [exclude, setExclude] = useState('');
  const search = useSearch();
  const set = (change: Partial<SearchOptions>) => setOptions((o) => ({ ...o, ...change }));
  const { mode } = options;
  const [searchedMode, setSearchedMode] = useState<Mode>(mode);

  const run = () => {
    setSearchedMode(mode);
    search.start({ ...options, include: throwsIn(include), exclude: throwsIn(exclude) });
  };

  return (
    <>
      <Section title="Find siteswaps">
        <Choice<Mode>
          label="Kind of pattern"
          value={mode}
          options={[['async', 'Alternating'], ['sync', 'Both hands'], ['passing', 'Passing']]}
          onChange={(next) => set({ mode: next, ...MODE_DEFAULTS[next] })}
        />
        {mode === 'passing' && (
          <Slider label="Jugglers" value={options.jugglers} min={2} max={3} step={1} onChange={(jugglers) => set({ jugglers, props: jugglers * 3 })} />
        )}
        <Slider label="Props" value={options.props} min={1} max={mode === 'passing' ? 12 : 9} step={1} onChange={(props) => set({ props })} />
        <Slider label="Highest throw" value={options.maxThrow} min={2} max={13} step={1} onChange={(maxThrow) => set({ maxThrow })} />
        <Slider
          label="Shortest"
          value={options.minPeriod}
          min={1}
          max={8}
          step={1}
          format={beats}
          onChange={(minPeriod) => set({ minPeriod, maxPeriod: Math.max(minPeriod, options.maxPeriod) })}
        />
        <Slider
          label="Longest"
          value={options.maxPeriod}
          min={1}
          max={8}
          step={1}
          format={beats}
          onChange={(maxPeriod) => set({ maxPeriod, minPeriod: Math.min(maxPeriod, options.minPeriod) })}
        />
        <div className="numbers two">
          <label className="field">
            <span>Must have</span>
            <input type="text" className="mono" placeholder="5 7" value={include} onChange={(e) => setInclude(e.target.value)} />
          </label>
          <label className="field">
            <span>Must not have</span>
            <input type="text" className="mono" placeholder="0 2" value={exclude} onChange={(e) => setExclude(e.target.value)} />
          </label>
        </div>
        <div className="toggles">
          <Toggle label="Multiplex" value={options.multiplex > 1} onChange={(on) => set({ multiplex: on ? 2 : 1 })} />
          <Toggle label="Ground state only" value={options.groundOnly} onChange={(groundOnly) => set({ groundOnly })} />
          <Toggle label="Prime only" value={options.primeOnly} onChange={(primeOnly) => set({ primeOnly })} />
        </div>
        {search.status === 'searching' ? (
          <button type="button" className="wide" onClick={search.stop}>Stop</button>
        ) : (
          <button type="button" className="primary wide" onClick={run}>Search</button>
        )}
        {search.status !== 'idle' && (
          <>
            <p className="note" role="status">{summary(search.status, search.results.length)}</p>
            <div className="chips mono results">
              {search.results.map((r) => (
                <button
                  key={r.siteswap}
                  type="button"
                  aria-pressed={r.siteswap === siteswap}
                  title={r.ground ? 'Ground state' : 'Excited state'}
                  onClick={() => onJuggle(r.siteswap, searchedMode)}
                >
                  {r.siteswap}
                </button>
              ))}
            </div>
          </>
        )}
      </Section>
      <Builder options={options} onJuggle={onJuggle} />
    </>
  );
}

const beats = (n: number) => `${n} beat${n === 1 ? '' : 's'}`;

function summary(status: string, count: number): string {
  if (status === 'searching') return `Searching… ${count} so far`;
  if (status === 'failed') return 'The search couldn’t run in this browser.';
  if (count === 0) return 'Nothing matches. Try a higher throw or a longer pattern.';
  const found = `${count} pattern${count === 1 ? '' : 's'}`;
  return status === 'partial' ? `First ${found}. Narrow the search to see others.` : found;
}

const throwsIn = (text: string): number[] =>
  [...text.toLowerCase()].map(throwValue).filter((v) => v !== undefined);

/** Builds a siteswap one throw at a time, by walking the state graph. */
function Builder({ options, onJuggle }: { options: SearchOptions; onJuggle: Props['onJuggle'] }) {
  const { mode, props, maxThrow, multiplex, jugglers } = options;
  const machine = useMemo(
    () => new Machine({ mode, props, maxThrow, multiplex, jugglers }),
    [mode, props, maxThrow, multiplex, jugglers],
  );
  // The walk belongs to the machine it was made with, so changing the options starts again.
  const [walk, setWalk] = useState<{ machine: Machine; steps: Step[]; states: State[] }>();
  const { steps, states } = walk?.machine === machine ? walk : { steps: [], states: [machine.ground()] };
  const state = states[states.length - 1];
  const choices = useMemo(() => machine.steps(state), [machine, state]);

  // Coming back to any earlier state closes a loop, which is a siteswap.
  const loopStart = states.findIndex((s, i) => i < states.length - 1 && s.join() === state.join());
  const loop = loopStart >= 0 ? machine.format(steps.slice(loopStart)) : undefined;

  return (
    <Section
      title="Build one throw by throw"
      action={
        <button type="button" className="quiet" disabled={steps.length === 0} onClick={() => setWalk({ machine, steps: steps.slice(0, -1), states: states.slice(0, -1) })}>
          Undo
        </button>
      }
    >
      <p className="note">Return to a state you have already been in to complete a pattern.</p>
      <div className="lanes" role="img" aria-label="Beats on which props will land">
        {Array.from({ length: machine.lanes }, (_, lane) => (
          <div key={lane}>
            {Array.from({ length: machine.depth }, (_, beat) => {
              const count = state[lane * machine.depth + beat];
              return <i key={beat} className={count ? 'full' : ''}>{count > 1 ? count : ''}</i>;
            })}
          </div>
        ))}
      </div>
      <output className="mono built">{steps.length ? machine.format(steps) : 'Choose a throw'}</output>
      <div className="chips mono">
        {choices.slice(0, 120).map(({ step, state: next }) => (
          <button
            key={machine.formatBeat(step)}
            type="button"
            className={states.some((s) => s.join() === next.join()) ? 'closes' : ''}
            onClick={() => setWalk({ machine, steps: [...steps, step], states: [...states, next] })}
          >
            {machine.formatBeat(step)}
          </button>
        ))}
      </div>
      {loop && (
        <button type="button" className="primary wide" onClick={() => onJuggle(loop, mode)}>
          Juggle {loop}
        </button>
      )}
    </Section>
  );
}
