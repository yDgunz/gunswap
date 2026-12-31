import { Section } from './controls';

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
  ['(30)(28,32){0,1,0}(10)', 'Point a club on the way: out, up and back. Here it’s straight up. On the first point, it’s how the club lands.'],
  ['(30)(10)|(10)(30)', 'A path for each juggler.'],
];

const KEYS: [string, string][] = [
  ['Space', 'Play or pause.'],
  ['← →', 'Go back or forward one beat.'],
  ['E', 'Endless routine.'],
  ['R', 'Random pattern.'],
  ['M', 'Open or close the menu. Escape closes it too.'],
  ['D', 'Throw diagram.'],
  ['L', 'Light painting.'],
  ['S', 'Sound of bounces.'],
  ['F', 'Full screen.'],
];

/** What to press and what to type. */
export function Help() {
  return (
    <>
      <Section title="Keyboard shortcuts"><Table rows={KEYS} brief /></Section>
      <Section title="Siteswaps">
        <p className="note">Each number is a throw. The higher the number, the longer until that prop is thrown again.</p>
        <Table rows={ROWS} />
      </Section>
      <Section title="Hand paths"><Table rows={PATHS} /></Section>
    </>
  );
}

/** Brief entries have their meanings beside them, and the rest have them underneath. */
const Table = ({ rows, brief }: { rows: [string, string][]; brief?: boolean }) => (
  <dl className={brief ? 'help brief' : 'help'}>
    {rows.map(([code, meaning]) => (
      <div key={code}>
        <dt>{code}</dt>
        <dd>{meaning}</dd>
      </div>
    ))}
  </dl>
);
