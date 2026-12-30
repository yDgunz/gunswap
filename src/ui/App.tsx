import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_SPEC, findCollisions, Pattern, PatternError, randomPattern, SURFACE_PRESETS, type Mode, type PatternSpec, type RandomOptions,
} from '../core';
import { EXAMPLES } from '../library/examples';
import { Stage, type Look } from '../render/stage';
import { Adjust } from './Adjust';
import { Caption } from './Caption';
import { describe } from './describe';
import { Discover } from './Discover';
import { Ladder } from './Ladder';
import { Library } from './Library';
import { fromQuery, toQuery } from './link';
import { Score } from './Score';
import { Touching } from './Touching';
import { Transport } from './Transport';
import { useFullscreen } from './useFullscreen';
import { useIdle } from './useIdle';
import { useMusic } from './useMusic';
import { startRoutine, useRoutine, type Performance } from './useRoutine';
import { useShortcuts } from './useShortcuts';
import { useStored } from './useStored';

type Tab = 'patterns' | 'adjust' | 'discover';
const TABS: [Tab, string][] = [['patterns', 'Patterns'], ['adjust', 'Adjust'], ['discover', 'Discover']];

const FIRST = DEFAULT_SPEC;
/** Real juggling is too quick to follow, so start at half speed. */
const DEFAULT_SPEED = 0.5;
const DEFAULT_LOOK: Omit<Look, 'theme'> = { palette: 'mixed', figure: true, trails: true, paths: false, glow: true };

type Compiled = { pattern: Pattern } | { error: PatternError };

function compile(spec: PatternSpec): Compiled {
  try {
    return { pattern: new Pattern(spec) };
  } catch (error) {
    if (error instanceof PatternError) return { error };
    throw error;
  }
}

/** What a long pattern from the library is called, since its siteswap says little. */
function titleOf(spec: PatternSpec): string | undefined {
  const link = toQuery(spec);
  return EXAMPLES.flatMap((g) => g.examples).find((e) => e.detail && toQuery(e.spec) === link)?.name;
}

/** Keeps the pattern in the address bar, or nothing for a routine. Embedded pages may not be allowed to, and can do without. */
function remember(how: 'pushState' | 'replaceState', spec?: PatternSpec): void {
  try {
    history[how](null, '', spec ? toQuery(spec) : location.pathname);
  } catch {
    // The pattern still plays. It just can't be bookmarked.
  }
}

export function App() {
  const [random, setRandom] = useStored<RandomOptions>('random', {});
  // Without a pattern in the address, put on a show. This is its current act, until a pattern is opened.
  const [act, setAct] = useState(() => (fromQuery(location.search) ? undefined : startRoutine(random)));
  const [spec, setSpec] = useState(() => act?.spec ?? fromQuery(location.search)!);
  // Counts the patterns that have been opened, as opposed to adjusted. Each one gets a fresh start.
  const [opened, setOpened] = useState(0);
  // The pattern has the whole window to itself until the menu is asked for.
  const [menu, setMenu] = useState(false);
  const [tab, setTab] = useState<Tab>('patterns');
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useStored('speed', DEFAULT_SPEED);
  const [look, setLook] = useLook();
  const [diagram, setDiagram] = useState(false);
  const [sound, setSound] = useState(false);
  const [copied, setCopied] = useState(false);

  const compiled = useMemo(() => compile(spec), [spec]);
  const error = 'error' in compiled ? compiled.error : undefined;
  // While what's typed doesn't make sense, keep juggling the last thing that did.
  const last = useRef<Pattern>(undefined);
  if ('pattern' in compiled) last.current = compiled.pattern;
  const pattern = (last.current ??= new Pattern(FIRST));

  const latestRandom = useRef(random);
  latestRandom.current = random;

  const fullscreen = useFullscreen();
  const idle = useIdle(playing && !menu);

  const canvas = useRef<HTMLCanvasElement>(null);
  const clearArea = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<Stage>();
  const [failure, setFailure] = useState(false);

  useEffect(() => {
    let created: Stage;
    try {
      created = new Stage(canvas.current!, clearArea.current!, look);
    } catch {
      setFailure(true);
      return;
    }
    setStage(created);
    return () => created.dispose();
    // The stage lives as long as the canvas. Later looks are passed on below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { turn, tints, lap, handover = 0 } = act ?? {};
  const start = handover * pattern.spec.beat;
  useEffect(
    () => stage?.show(pattern, { id: opened, turn, tints, lap, start }),
    // The rest of these change along with the turn or the pattern, so there is no need to watch them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [stage, pattern, opened, turn, tints],
  );
  const perform = useCallback((next: Performance) => {
    setAct(next);
    setSpec(next.spec);
  }, []);
  useRoutine(stage, pattern, act, perform);
  useEffect(() => stage?.setLook(look), [stage, look]);
  useEffect(() => stage?.setPlaying(playing), [stage, playing]);
  useEffect(() => stage?.setSpeed(speed), [stage, speed]);
  useMusic(sound, stage, pattern, speed, playing);
  // The controls go dark along with the scene.
  useEffect(() => {
    document.documentElement.toggleAttribute('data-glow', look.glow);
  }, [look.glow]);

  const song = pattern.isSong;
  const title = useMemo(() => (song ? (titleOf(pattern.spec) ?? 'A tune') : undefined), [pattern, song]);
  useEffect(() => {
    document.title = `${act ? 'Endless routine' : (title ?? pattern.spec.siteswap)} · Gunswap`;
  }, [pattern, act, title]);

  /** Opens a pattern, so that the back button returns to the one before. */
  const load = useCallback((next: PatternSpec) => {
    remember('pushState', next);
    setAct(undefined);
    setSpec(next);
    setOpened((n) => n + 1);
    setPlaying(true);
    // A song is nothing without its sound.
    if (next.surfaces.some((s) => s.note !== undefined)) setSound(true);
  }, []);

  const routine = () => {
    remember('pushState');
    perform(startRoutine(random));
    setOpened((n) => n + 1);
    setPlaying(true);
  };

  /** Changes the pattern in place. An act of a routine becomes a pattern like any other. */
  const adjust = useCallback((change: Partial<PatternSpec>) => {
    setAct(undefined);
    setSpec((s) => ({ ...s, ...change }));
  }, []);

  useEffect(() => {
    // Sliders change the pattern many times a second, and browsers limit how often the address can.
    if (error || act) return;
    const timer = setTimeout(() => remember('replaceState', spec), 250);
    return () => clearTimeout(timer);
  }, [spec, error, act]);

  useEffect(() => {
    const back = () => {
      const next = fromQuery(location.search);
      if (next) {
        setAct(undefined);
        setSpec(next);
      } else perform(startRoutine(latestRandom.current));
      setOpened((n) => n + 1);
    };
    addEventListener('popstate', back);
    return () => removeEventListener('popstate', back);
  }, [perform]);

  const type = (siteswap: string) => {
    const change: Partial<PatternSpec> = { siteswap };
    // Give bounces something to bounce off, and don't seat new jugglers in old places.
    if (siteswap.includes('B') && spec.surfaces.length === 0) change.surfaces = SURFACE_PRESETS.floor;
    const next = compile({ ...spec, ...change, jugglers: [] });
    if ('pattern' in next && next.pattern.jugglerCount !== pattern.jugglerCount) change.jugglers = [];
    adjust(change);
  };

  /** Changes the pattern without a pause, using the first of the siteswaps that works. */
  const edit = (siteswaps: string[]) => {
    const next = siteswaps.map((siteswap) => ({ ...spec, siteswap })).find((s) => 'pattern' in compile(s));
    if (!next) return;
    remember('pushState', next);
    setAct(undefined);
    setSpec(next);
  };

  const surprise = () => load(randomPattern(random));

  const juggle = (siteswap: string, mode: Mode) =>
    load({ ...DEFAULT_SPEC, siteswap, props: mode === 'passing' ? ['club'] : spec.props });

  const step = (beats: 1 | -1) => {
    setPlaying(false);
    stage?.step(beats);
  };

  useShortcuts({
    ' ': () => setPlaying(!playing),
    arrowleft: () => step(-1),
    arrowright: () => step(1),
    r: surprise,
    e: routine,
    m: () => setMenu(!menu),
    d: () => setDiagram(!diagram),
    l: () => setLook({ glow: !look.glow }),
    s: () => setSound(!sound),
    f: () => fullscreen.available && fullscreen.toggle(),
  });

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

  const collisions = useMemo(() => findCollisions(pattern), [pattern]);
  const summary = useMemo(() => describe(pattern, collisions.length), [pattern, collisions]);

  return (
    <div className="app" data-menu={menu || undefined} data-idle={idle || undefined}>
      <main>
        <canvas ref={canvas} aria-label={`Animation of ${title ?? pattern.spec.siteswap}`} />
        <div className="corner controls">
          <div>
            <button type="button" aria-pressed={!!act} onClick={routine}>Endless routine</button>
            <button type="button" onClick={surprise}>Random pattern</button>
          </div>
          <div>
            <IconButton icon="diagram" label="Throw diagram" on={diagram} onClick={() => setDiagram(!diagram)} />
            <IconButton icon="glow" label="Light painting" on={look.glow} onClick={() => setLook({ glow: !look.glow })} />
            <IconButton icon="sound" label="Sound of bounces" on={sound} onClick={() => setSound(!sound)} />
            {fullscreen.available && (
              <IconButton
                icon={fullscreen.on ? 'leave' : 'fullscreen'}
                label={fullscreen.on ? 'Leave full screen' : 'Full screen'}
                onClick={fullscreen.toggle}
              />
            )}
            <button type="button" aria-expanded={menu} aria-controls="menu" aria-label={menu ? 'Close menu' : 'Menu'} onClick={() => setMenu(!menu)}>
              {menu ? 'Close' : 'Menu'}
            </button>
          </div>
        </div>
        <div className="clear" ref={clearArea}>
          {failure && <p className="failure">This browser can’t show 3D graphics. Check that WebGL is turned on.</p>}
          <div className="remarks">
            {stage && collisions.length > 0 && (
              <Touching
                {...{ stage, pattern, collisions }}
                onShow={(time) => {
                  setPlaying(false);
                  stage.seek(time);
                }}
              />
            )}
            {song && !sound && (
              <button type="button" className="hint" onClick={() => setSound(true)}>Turn on the sound to hear it</button>
            )}
            {sound && !pattern.hasBounces && (
              <p>{act ? 'Listen out for the bounces' : 'Sound comes from bounces, and there are none here'}</p>
            )}
          </div>
        </div>
        {stage && (
          <Transport
            {...{ stage, pattern, playing, speed }}
            diagram={diagram ? <Ladder {...{ stage, pattern }} palette={look.palette} tints={tints} onEdit={edit} /> : undefined}
            caption={act ? <Caption {...{ stage, pattern, act }} /> : song && <Score {...{ stage, pattern, title }} />}
            onPlaying={setPlaying}
            onSpeed={setSpeed}
          />
        )}
      </main>

      <aside id="menu" hidden={!menu}>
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
          <Library
            {...{ spec, random }}
            onLoad={load}
            onRandom={surprise}
            onRoutine={routine}
            onRandomOptions={setRandom}
          />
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

const ICONS = {
  diagram: 'M3 18c0-9 9-9 9 0M9 18c0-15 12-15 12 0M3 21h18',
  glow: 'M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.2 2.2M16.2 16.2l2.2 2.2M5.6 18.4l2.2-2.2M16.2 7.8l2.2-2.2M12 9.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5',
  sound: 'M9 18V6l10-2v12M9 18a2.5 2.5 0 1 1-5 0a2.5 2.5 0 1 1 5 0M19 16a2.5 2.5 0 1 1-5 0a2.5 2.5 0 1 1 5 0',
  fullscreen: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  leave: 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5',
};

function IconButton({ icon, label, on, onClick }: { icon: keyof typeof ICONS; label: string; on?: boolean; onClick: () => void }) {
  return (
    <button type="button" className="icon" aria-label={label} title={label} aria-pressed={on} onClick={onClick}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS[icon]} /></svg>
    </button>
  );
}

/** How the scene looks: remembered between visits, and following the system's light or dark theme. */
function useLook(): [Look, (change: Partial<Look>) => void] {
  const [choices, setChoices] = useStored<Partial<typeof DEFAULT_LOOK>>('scene', {});
  const [dark, setDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches);
  useEffect(() => {
    const query = matchMedia('(prefers-color-scheme: dark)');
    const update = () => setDark(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  const look = useMemo<Look>(() => ({ ...DEFAULT_LOOK, ...choices, theme: dark ? 'dark' : 'light' }), [choices, dark]);
  const change = useCallback((c: Partial<Look>) => setChoices((old) => ({ ...old, ...c })), [setChoices]);
  return [look, change];
}
