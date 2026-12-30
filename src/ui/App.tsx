import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_SPEC, Pattern, PatternError, SURFACE_PRESETS, type Mode, type PatternSpec,
} from '../core';
import { EXAMPLES } from '../library/examples';
import { Stage, type Look } from '../render/stage';
import { Adjust } from './Adjust';
import { describe } from './describe';
import { Discover } from './Discover';
import { Library } from './Library';
import { fromQuery, toQuery } from './link';
import { Transport } from './Transport';

type Tab = 'patterns' | 'adjust' | 'discover';
const TABS: [Tab, string][] = [['patterns', 'Patterns'], ['adjust', 'Adjust'], ['discover', 'Discover']];

const FIRST = EXAMPLES[0].examples[0].spec;
/** Real juggling is too quick to follow, so start at half speed. */
const DEFAULT_SPEED = 0.5;
const LOOK_KEY = 'gunswap.look';
const DEFAULT_LOOK: Omit<Look, 'theme'> = { palette: 'mixed', figure: true, trails: true, paths: false };

type Compiled = { pattern: Pattern } | { error: PatternError };

function compile(spec: PatternSpec): Compiled {
  try {
    return { pattern: new Pattern(spec) };
  } catch (error) {
    if (error instanceof PatternError) return { error };
    throw error;
  }
}

/** Keeps the pattern in the address bar. Embedded pages may not be allowed to, and can do without. */
function remember(how: 'pushState' | 'replaceState', spec: PatternSpec): void {
  try {
    history[how](null, '', toQuery(spec));
  } catch {
    // The pattern still plays. It just can't be bookmarked.
  }
}

export function App() {
  const [spec, setSpec] = useState(() => fromQuery(location.search) ?? FIRST);
  // Counts the patterns that have been opened, as opposed to adjusted. Each one gets a fresh start.
  const [opened, setOpened] = useState(0);
  const [tab, setTab] = useState<Tab>('patterns');
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(DEFAULT_SPEED);
  const [look, setLook] = useLook();
  const [copied, setCopied] = useState(false);

  const compiled = useMemo(() => compile(spec), [spec]);
  const error = 'error' in compiled ? compiled.error : undefined;
  // While what's typed doesn't make sense, keep juggling the last thing that did.
  const last = useRef<Pattern>(undefined);
  if ('pattern' in compiled) last.current = compiled.pattern;
  const pattern = (last.current ??= new Pattern(FIRST));

  const canvas = useRef<HTMLCanvasElement>(null);
  const [stage, setStage] = useState<Stage>();
  const [failure, setFailure] = useState(false);

  useEffect(() => {
    let created: Stage;
    try {
      created = new Stage(canvas.current!, look);
    } catch {
      setFailure(true);
      return;
    }
    setStage(created);
    return () => created.dispose();
    // The stage lives as long as the canvas. Later looks are passed on below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => stage?.show(pattern, opened), [stage, pattern, opened]);
  useEffect(() => stage?.setLook(look), [stage, look]);
  useEffect(() => stage?.setPlaying(playing), [stage, playing]);
  useEffect(() => stage?.setSpeed(speed), [stage, speed]);

  /** Opens a pattern, so that the back button returns to the one before. */
  const load = useCallback((next: PatternSpec) => {
    remember('pushState', next);
    setSpec(next);
    setOpened((n) => n + 1);
    setPlaying(true);
  }, []);

  const adjust = useCallback((change: Partial<PatternSpec>) => setSpec((s) => ({ ...s, ...change })), []);

  useEffect(() => {
    // Sliders change the pattern many times a second, and browsers limit how often the address can.
    if (error) return;
    const timer = setTimeout(() => remember('replaceState', spec), 250);
    return () => clearTimeout(timer);
  }, [spec, error]);

  useEffect(() => {
    const back = () => {
      setSpec(fromQuery(location.search) ?? FIRST);
      setOpened((n) => n + 1);
    };
    addEventListener('popstate', back);
    return () => removeEventListener('popstate', back);
  }, []);

  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (event.key !== ' ' || target.closest('input, select, textarea, button, summary')) return;
      event.preventDefault();
      setPlaying((p) => !p);
    };
    addEventListener('keydown', press);
    return () => removeEventListener('keydown', press);
  }, []);

  const type = (siteswap: string) => {
    const change: Partial<PatternSpec> = { siteswap };
    // Give bounces something to bounce off, and don't seat new jugglers in old places.
    if (siteswap.includes('B') && spec.surfaces.length === 0) change.surfaces = SURFACE_PRESETS.floor;
    const next = compile({ ...spec, ...change, jugglers: [] });
    if ('pattern' in next && next.pattern.jugglerCount !== pattern.jugglerCount) change.jugglers = [];
    adjust(change);
  };

  const juggle = (siteswap: string, mode: Mode) =>
    load({ ...DEFAULT_SPEC, siteswap, props: mode === 'passing' ? ['club'] : spec.props });

  const share = async () => {
    const link = new URL(toQuery(spec), location.href).href;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      prompt('Copy this link', link);
    }
  };

  const summary = useMemo(() => describe(pattern), [pattern]);

  return (
    <div className="app">
      <main>
        <div className="canvas">
          <canvas ref={canvas} aria-label={`Animation of ${pattern.spec.siteswap}`} />
          {failure && <p className="failure">This browser can’t show 3D graphics. Check that WebGL is turned on.</p>}
        </div>
        {stage && <Transport {...{ stage, pattern, playing, speed }} onPlaying={setPlaying} onSpeed={setSpeed} />}
      </main>

      <aside>
        <header className="top">
          <div className="brand">
            <h1>Gunswap</h1>
            <button type="button" className="quiet" onClick={share} disabled={!!error}>
              {copied ? 'Copied' : 'Copy link'}
            </button>
          </div>
          <label className="siteswap">
            <span>Siteswap</span>
            <input
              type="text"
              className="mono"
              value={spec.siteswap}
              spellCheck={false}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              aria-invalid={!!error}
              aria-describedby="siteswap-note"
              onChange={(e) => type(e.target.value)}
            />
          </label>
          <p id="siteswap-note" className={error ? 'note error' : 'note'} role="status">
            {error ? error.message : summary}
          </p>
          <nav className="choice tabs" aria-label="Panels">
            {TABS.map(([key, name]) => (
              <button key={key} type="button" aria-pressed={key === tab} onClick={() => setTab(key)}>
                {name}
              </button>
            ))}
          </nav>
        </header>
        {/* Every panel stays mounted, so searches survive a change of tab. */}
        <div className="panel" hidden={tab !== 'patterns'}>
          <Library spec={spec} onLoad={load} />
        </div>
        <div className="panel" hidden={tab !== 'adjust'}>
          <Adjust {...{ spec, pattern, look }} onChange={adjust} onLook={setLook} />
        </div>
        <div className="panel" hidden={tab !== 'discover'}>
          <Discover siteswap={spec.siteswap} onJuggle={juggle} />
        </div>
      </aside>
    </div>
  );
}

/** How the scene looks: remembered between visits, and following the system's light or dark theme. */
function useLook(): [Look, (change: Partial<Look>) => void] {
  const [choices, setChoices] = useState(() => {
    try {
      return { ...DEFAULT_LOOK, ...JSON.parse(localStorage.getItem(LOOK_KEY) ?? '{}') };
    } catch {
      return DEFAULT_LOOK;
    }
  });
  const [dark, setDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches);
  useEffect(() => {
    const query = matchMedia('(prefers-color-scheme: dark)');
    const update = () => setDark(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem(LOOK_KEY, JSON.stringify(choices));
    } catch {
      // Private browsing. The look just won't be remembered.
    }
  }, [choices]);
  const look = useMemo<Look>(() => ({ ...choices, theme: dark ? 'dark' : 'light' }), [choices, dark]);
  const change = useCallback((c: Partial<Look>) => setChoices((old: typeof DEFAULT_LOOK) => ({ ...old, ...c })), []);
  return [look, change];
}
