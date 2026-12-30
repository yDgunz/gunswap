const ROWS: [string, string][] = [
  ['531', 'Throws, one per beat. a is 10, b is 11 and so on.'],
  ['[54]24', 'Throws in brackets leave the hand together.'],
  ['(6x,4)', 'Both hands throw at once. x crosses to the other hand.'],
  ['(6x,4)*', 'The same again with hands swapped.'],
  ['2A', 'Throw a 2 instead of holding it.'],
  ['<3P3|3P3>', 'Two jugglers. P is a pass.'],
  ['<3P2|3P3|3P1>', 'With more jugglers, say who the pass is to.'],
  ['5B', 'Bounce off surface 0, by the gentlest throw that fits.'],
  ['5B{HL}', 'L lift, F force, HL hyperlift or HF hyperforce.'],
  ['7B{201}', '2 bounces: surface 0, then surface 1. After 9 come a to z.'],
  ['5O', 'Thrown up and out of the pattern.'],
  ['4I', 'A new prop drops in, and is thrown as a 4. As many have to come in as go out.'],
  ['3S{2}', 'Turns in the air, for clubs.'],
  ['3D{.5}', 'Beats in the hand before this throw.'],
  ['3C{C}T{P}', 'Catch and throw as a claw (C) or penguin (P).'],
];

const PATHS: [string, string][] = [
  ['(30)(10)', 'Catch 30 cm out from the middle, throw from 10.'],
  ['(30,5,-10)', 'Out, up and back, in cm.'],
  ['(30)(10).(10)(30)', 'Take turns between two paths.'],
  ['(30)(10)*8', 'The same path for 8 throws.'],
  ['(30)(10)e(20,-10)', 'After e, where the empty hand goes.'],
  ['(30)(10)|(10)(30)', 'A path for each juggler.'],
];

const KEYS: [string, string][] = [
  ['Space', 'Play or pause.'],
  ['← →', 'Go back or forward one beat.'],
  ['E', 'Endless routine.'],
  ['R', 'Random pattern.'],
  ['M', 'Open or close the menu.'],
  ['D', 'Throw diagram.'],
  ['L', 'Light painting.'],
  ['S', 'Sound of bounces.'],
  ['F', 'Full screen.'],
];

export function Shortcuts() {
  return (
    <details className="notation">
      <summary>Keyboard shortcuts</summary>
      <Table rows={KEYS} />
    </details>
  );
}

export function Notation() {
  return (
    <details className="notation">
      <summary>Notation</summary>
      <h3>Siteswaps</h3>
      <Table rows={ROWS} />
      <h3>Hand paths</h3>
      <Table rows={PATHS} />
    </details>
  );
}

const Table = ({ rows }: { rows: [string, string][] }) => (
  <dl>
    {rows.map(([code, meaning]) => (
      <div key={code}>
        <dt>{code}</dt>
        <dd>{meaning}</dd>
      </div>
    ))}
  </dl>
);
