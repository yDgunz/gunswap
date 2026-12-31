import { useState } from 'react';
import {
  arrange, DEFAULT_SPEC, fitFlourish, FLOURISHES, noteName, noteOf, SURFACE_PRESETS, type Formation, type Pattern, type PatternSpec, type PropKind, type Stance, type SurfaceSpec,
} from '../core';
import { DEFAULT_SPACING } from '../core/pattern';
import type { Look } from '../render/stage';
import type { Palette } from '../render/theme';
import { Choice, Labelled, NumberField, Section, Slider, Toggle } from './controls';

interface Props {
  spec: PatternSpec;
  pattern: Pattern;
  look: Look;
  /** Whether it is an act of a routine, which carries on only as long as nobody changes it. */
  isShow: boolean;
  onChange: (change: Partial<PatternSpec>) => void;
  onLook: (change: Partial<Look>) => void;
}

const PATHS: readonly (readonly [path: string, name: string, dwell?: number])[] = [
  ['(30)(10)', 'Inside'],
  ['(10)(30)', 'Outside'],
  ['(30)(10).(10)(30)', 'Half and half'],
  ['(3,5)(-25,5).(-3,-10)(30,-10).(0,-10)(-25,-10)', 'Mills Mess'],
  ['(-20)(20).(20)(-20)', 'Windmill'],
  ['(32)(38,-5,25)(12,0,50)e(36,-5,28)', 'Behind the back'],
];

/** These turn the club too, so they mean little for anything else. */
const clubPaths = (siteswap?: string) => Object.entries(FLOURISHES).map(([name, flourish]) => {
  const { path, dwell } = siteswap ? fitFlourish(flourish, siteswap) : flourish;
  return [path, name[0].toUpperCase() + name.slice(1), dwell] as const;
});

const PROPS: Record<string, PropKind[]> = {
  ball: ['ball'],
  ring: ['ring'],
  club: ['club'],
  mixed: ['ball', 'club', 'ring'],
};

const MAX_SURFACES = 10;
/** The notes on offer, from C3 to C6. */
const NOTES = Array.from({ length: 37 }, (_, i) => 48 + i);

export function Adjust({ spec, pattern, look, isShow, onChange, onLook }: Props) {
  // A path has to suit one juggler's throws to depend on them.
  const flourishes = clubPaths(pattern.jugglerCount === 1 ? pattern.spec.siteswap : undefined);
  /** Whether it is only held for so long because of its path, and not for the next one chosen. */
  const needsLonger = flourishes.some(([path, , dwell]) => path === spec.path && dwell === spec.dwell);
  const seconds = (value: number) => `${value.toFixed(2)} s`;
  return (
    <>
      <Section title="Look">
        <Labelled text="Colours">
          <Choice<Palette>
            label="Colours"
            value={look.palette}
            options={[['mixed', 'Mixed'], ['path', 'By path'], ['red', 'Red'], ['yellow', 'Yellow'], ['blue', 'Blue'], ['white', 'White']]}
            onChange={(palette) => onLook({ palette })}
          />
        </Labelled>
        <div className="toggles">
          <Toggle label="Juggler" value={look.figure} onChange={(figure) => onLook({ figure })} />
          {spec.props.includes('ball') && !look.glow && (
            <Toggle label="Trails" value={look.trails} onChange={(trails) => onLook({ trails })} />
          )}
          {!pattern.isRoutine && <Toggle label="Paths" value={look.paths} onChange={(paths) => onLook({ paths })} />}
          <Toggle label="Light painting" value={look.glow} onChange={(glow) => onLook({ glow })} />
        </div>
      </Section>

      {isShow && <p className="note">Changing anything below stops the routine, and keeps the part that is on now.</p>}

      <Section title="Props">
        <Choice
          label="Props"
          value={Object.keys(PROPS).find((key) => PROPS[key].join() === spec.props.join())}
          options={[['ball', 'Balls'], ['ring', 'Rings'], ['club', 'Clubs'], ['mixed', 'Mixed']]}
          onChange={(key) => onChange({ props: PROPS[key] })}
        />
      </Section>

      <Section title="Timing">
        <Slider label="Beat" value={spec.beat} min={0.12} max={0.6} step={0.01} format={seconds} onChange={(beat) => onChange({ beat })} />
        <Slider
          label="Time in hand"
          value={spec.dwell}
          min={0.1}
          max={1.7}
          step={0.05}
          format={(v) => `${v.toFixed(2)} beats`}
          onChange={(dwell) => onChange({ dwell })}
        />
        <Choice
          label="Starting hand"
          value={spec.startingSide}
          options={[['left', 'Left hand first'], ['right', 'Right hand first']]}
          onChange={(startingSide) => onChange({ startingSide })}
        />
      </Section>

      <Section title="Hands">
        <label className="field">
          <span>Path from catch to throw, in cm</span>
          <input
            type="text"
            className="mono"
            value={spec.path}
            spellCheck={false}
            autoCapitalize="off"
            onChange={(e) => onChange({ path: e.target.value })}
          />
        </label>
        <div className="chips">
          {(spec.props.includes('club') ? [...PATHS, ...flourishes] : PATHS).map(([path, name, dwell]) => (
            <button key={name} type="button" aria-pressed={path === spec.path} onClick={() => onChange({ path, dwell: dwell ?? (needsLonger ? DEFAULT_SPEC.dwell : spec.dwell) })}>
              {name}
            </button>
          ))}
        </div>
      </Section>

      <Surfaces spec={spec} onChange={onChange} />
      {pattern.jugglerCount > 1 && <Jugglers pattern={pattern} onChange={onChange} />}
    </>
  );
}

function Surfaces({ spec, onChange }: Pick<Props, 'spec' | 'onChange'>) {
  const { surfaces } = spec;
  const set = (index: number, change: Partial<SurfaceSpec>) =>
    onChange({ surfaces: surfaces.map((s, i) => (i === index ? { ...s, ...change } : s)) });
  const add = (
    <button
      type="button"
      className="quiet"
      disabled={surfaces.length >= MAX_SURFACES}
      onClick={() => onChange({ surfaces: [...surfaces, SURFACE_PRESETS.floor[0]] })}
    >
      Add
    </button>
  );
  const presets = { none: [], ...SURFACE_PRESETS };
  const current = JSON.stringify(surfaces);
  const preset = (Object.keys(presets) as (keyof typeof presets)[]).find((k) => JSON.stringify(presets[k]) === current);

  return (
    <Section title="Bounce surfaces" action={add}>
      <Choice
        label="Surfaces"
        value={preset}
        options={[['none', 'None'], ['floor', 'Floor'], ['slope', 'Slope'], ['wall', 'Wall'], ['floorAndWall', 'Floor + wall'], ['valley', 'Valley']]}
        onChange={(key) => onChange({ surfaces: presets[key] })}
      />
      {surfaces.length > 0 && (
        <Slider
          label="Bounciness"
          value={spec.bounciness}
          min={0.5}
          max={1}
          step={0.01}
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(bounciness) => onChange({ bounciness })}
        />
      )}
      {surfaces.map((surface, i) => (
        <details key={i} className="item">
          <summary>
            Surface {i.toString(36)}
            <button
              type="button"
              className="quiet"
              onClick={(e) => {
                e.preventDefault();
                onChange({ surfaces: surfaces.filter((_, k) => k !== i) });
              }}
            >
              Remove
            </button>
          </summary>
          <Slider label="Tilt" value={surface.tilt} min={0} max={180} step={1} format={(v) => `${v}°`} onChange={(tilt) => set(i, { tilt })} />
          <Slider label="Facing" value={surface.heading} min={-180} max={180} step={5} format={(v) => `${v}°`} onChange={(heading) => set(i, { heading })} />
          <div className="numbers">
            <NumberField label="Across" value={surface.x} onChange={(x) => set(i, { x })} />
            <NumberField label="Height" value={surface.y} onChange={(y) => set(i, { y })} />
            <NumberField label="Depth" value={surface.z} onChange={(z) => set(i, { z })} />
            <NumberField label="Size" value={surface.size} min={0.1} max={10} onChange={(size) => set(i, { size })} />
            <label className="number">
              <span>Note</span>
              <select
                value={surface.note ?? ''}
                onChange={(e) => set(i, { note: e.target.value ? Number(e.target.value) : undefined })}
              >
                <option value="">Auto ({noteName(noteOf([...surfaces.slice(0, i), {}], i))})</option>
                {NOTES.map((n) => <option key={n} value={n}>{noteName(n)}</option>)}
              </select>
            </label>
          </div>
        </details>
      ))}
    </Section>
  );
}

function Jugglers({ pattern, onChange }: Pick<Props, 'pattern' | 'onChange'>) {
  const count = pattern.jugglerCount;
  const [spacing, setSpacing] = useState(DEFAULT_SPACING);
  const stances = pattern.frames.map((f) => f.stance);
  const formations: Formation[] = ['facing', 'line', 'side', 'back'];
  const formation = formations.find((f) => JSON.stringify(arrange(count, f, spacing)) === JSON.stringify(stances));
  const set = (index: number, change: Partial<Stance>) =>
    onChange({ jugglers: stances.map((s, i) => (i === index ? { ...s, ...change } : s)) });

  return (
    <Section title="Jugglers">
      <Choice<Formation>
        label="Formation"
        value={formation}
        options={[['facing', 'Facing in'], ['line', 'In a line'], ['side', 'Side by side'], ['back', 'Facing out']]}
        onChange={(f) => onChange({ jugglers: arrange(count, f, spacing) })}
      />
      <Slider
        label="Distance apart"
        value={spacing}
        min={0.8}
        max={5}
        step={0.1}
        format={(v) => `${v.toFixed(1)} m`}
        onChange={(next) => {
          setSpacing(next);
          onChange({ jugglers: arrange(count, formation ?? 'facing', next) });
        }}
      />
      {stances.map((stance, i) => (
        <details key={i} className="item">
          <summary>Juggler {i + 1}</summary>
          <div className="numbers">
            <NumberField label="Across" value={stance.x} onChange={(x) => set(i, { x })} />
            <NumberField label="Depth" value={stance.z} onChange={(z) => set(i, { z })} />
            <NumberField label="Turned °" value={stance.facing} step={15} onChange={(facing) => set(i, { facing })} />
          </div>
        </details>
      ))}
    </Section>
  );
}
