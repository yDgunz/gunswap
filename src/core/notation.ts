import { PatternError } from './errors';

/**
 * Siteswap text to syntax tree.
 *
 *   pattern  := solo '*'? | passing+
 *   passing  := '<' solo ('|' solo)+ '>'
 *   solo     := beat+
 *   beat     := hand | '(' hand ',' hand ')' '!'?
 *   hand     := throw | '[' throw+ ']'
 *   throw    := [0-9a-o] modifier*
 *   modifier := 'x'                     crossing flipped
 *             | 'A'                     an active (thrown, not held) 2
 *             | 'P'                     pass, when there are two jugglers
 *             | 'P' digit               pass to a numbered juggler, when there are more
 *             | 'B' ('{' style? count? surfaces? style? '}')?   bounce
 *             | 'O'                     out: thrown up and away, for good
 *             | 'I'                     in: the prop thrown here drops in from above
 *             | 'S{' spins (',' x ',' y ',' z)? '}'
 *             | 'D{' dwell ratio '}'
 *             | ('C' | 'T') '{' ('C' | 'P')? '}'                claw or penguin catch / toss
 */

export type Side = 'left' | 'right';
export type Grip = 'standard' | 'claw' | 'penguin';

/**
 * How a bounce leaves and meets the hands:
 *   lift       thrown up,   caught rising
 *   hyperlift  thrown up,   caught falling
 *   force      thrown down, caught falling
 *   hyperforce thrown down, caught rising
 */
export type BounceStyle = 'lift' | 'hyperlift' | 'force' | 'hyperforce';

export interface BounceSpec {
  style?: BounceStyle;
  /** The surface hit by each bounce, in order. */
  surfaces: number[];
}

export interface Throw {
  /** Beats until the prop is due to be thrown again. */
  value: number;
  crossing: boolean;
  /** A plain 2 stays in the hand. */
  held: boolean;
  /** Zero-based juggler, 'other' for an unnumbered pass, or undefined for a self. */
  pass?: number | 'other';
  bounce?: BounceSpec;
  spin?: { turns: number; handle?: [number, number, number] };
  dwell?: number;
  toss: Grip;
  catch: Grip;
  /** The prop leaves the pattern, or has only just joined it. */
  leaves: boolean;
  enters: boolean;
  /** Character range in the source. */
  at: number;
  end: number;
}

/** What one hand does on one beat. Async hands alternate, so their side depends on the beat. */
export interface HandBeat {
  beat: number;
  side: Side | 'alternate';
  throws: Throw[];
}

export interface Notation {
  /** One list of hand beats per juggler. */
  jugglers: HandBeat[][];
  /** Length in beats, before any repetition needed to return to the same hands. */
  length: number;
}

const BOUNCE_STYLES: Record<string, BounceStyle> = {
  L: 'lift',
  HL: 'hyperlift',
  F: 'force',
  HF: 'hyperforce',
};
const GRIPS: Record<string, Grip> = { '': 'standard', C: 'claw', P: 'penguin' };

export function throwValue(char: string): number | undefined {
  if (char >= '0' && char <= '9') return Number(char);
  if (char >= 'a' && char <= 'o') return char.charCodeAt(0) - 87;
  return undefined;
}

export const throwChar = (value: number): string => value.toString(36);

interface Solo {
  hands: HandBeat[];
  length: number;
}

class Parser {
  private pos = 0;
  /** With two jugglers a digit after P is the next throw; with more it says who the pass is to. */
  private readonly numberedPasses: boolean;

  constructor(private readonly text: string) {
    this.numberedPasses = text.split('>')[0].split('|').length > 2;
  }

  parse(): Notation {
    this.skipSpace();
    if (this.pos === this.text.length) throw new PatternError('Type a siteswap, such as 531');
    if (this.peek() === '<') return this.passing();

    const solo = this.solo();
    if (this.accept('*')) mirrorSync(solo, this.pos - 1);
    if (this.pos < this.text.length) this.unexpected();
    return { jugglers: [solo.hands], length: solo.length };
  }

  private passing(): Notation {
    const jugglers: HandBeat[][] = [];
    let length = 0;
    while (this.pos < this.text.length) {
      const start = this.pos;
      this.expect('<');
      const solos = [this.solo()];
      while (this.accept('|')) solos.push(this.solo());
      this.expect('>');

      if (solos.length < 2) throw new PatternError('A passing pattern needs at least two jugglers', start);
      if (length > 0 && solos.length !== jugglers.length)
        throw new PatternError(`Every <…> group needs ${jugglers.length} jugglers`, start);
      if (solos.some((s) => s.length !== solos[0].length))
        throw new PatternError('Every juggler needs the same number of beats', start);

      solos.forEach((solo, j) => {
        jugglers[j] ??= [];
        jugglers[j].push(...solo.hands.map((h) => ({ ...h, beat: h.beat + length })));
      });
      length += solos[0].length;
    }
    return { jugglers, length };
  }

  private solo(): Solo {
    const hands: HandBeat[] = [];
    let beat = 0;
    for (;;) {
      const char = this.peek();
      if (this.accept('(')) {
        const left = this.hand();
        this.expect(',');
        const right = this.hand();
        this.expect(')');
        hands.push({ beat, side: 'left', throws: left }, { beat, side: 'right', throws: right });
        // Both hands need a beat to recover, unless '!' says the next beat comes at once.
        beat += this.accept('!') ? 1 : 2;
      } else if (char === '[' || throwValue(char) !== undefined) {
        hands.push({ beat, side: 'alternate', throws: this.hand() });
        beat++;
      } else if (beat === 0) {
        return this.unexpected();
      } else {
        return { hands, length: beat };
      }
    }
  }

  private hand(): Throw[] {
    if (!this.accept('[')) return [this.throw()];
    const throws = [this.throw()];
    while (!this.accept(']')) throws.push(this.throw());
    return throws;
  }

  private throw(): Throw {
    const at = this.pos;
    const value = throwValue(this.peek());
    if (value === undefined) return this.unexpected();
    this.accept(this.peek());

    const result: Throw = {
      value,
      crossing: value % 2 === 1,
      held: false,
      toss: 'standard',
      catch: 'standard',
      leaves: false,
      enters: false,
      at,
      end: at + 1,
    };
    let active = false;
    for (;;) {
      if (this.accept('x')) result.crossing = !result.crossing;
      else if (this.accept('A')) active = true;
      else if (this.accept('P') || this.accept('p')) {
        const target = this.numberedPasses ? this.take(/^\d/) : undefined;
        if (target === '0') throw new PatternError('Jugglers are numbered from 1', this.pos - 1);
        result.pass = target ? Number(target) - 1 : 'other';
      } else if (this.accept('B')) result.bounce = this.bounce();
      else if (this.accept('O')) result.leaves = true;
      else if (this.accept('I')) result.enters = true;
      else if (this.accept('S')) result.spin = this.spin();
      else if (this.accept('D')) result.dwell = this.dwell();
      else if (this.accept('C')) result.catch = this.grip();
      else if (this.accept('T')) result.toss = this.grip();
      else break;
    }
    result.end = this.pos;
    if (value === 0 && (result.leaves || result.enters))
      throw new PatternError('An empty hand can’t bring a prop in or send one out', at);
    result.held =
      value === 2 && !result.crossing && !active && result.pass === undefined && !result.bounce && !result.leaves;
    return result;
  }

  private bounce(): BounceSpec {
    if (this.peek() !== '{') return { surfaces: [0] };
    const at = this.pos;
    const match = /^([HLF]*)((?:\d[\da-z]*)?)([HLF]*)$/.exec(this.braces());
    const name = match ? match[1] + match[3] : '';
    if (!match || (name && !BOUNCE_STYLES[name]))
      throw new PatternError('A bounce looks like B, B{L}, B{HF} or B{L2}', at);

    // The first digit counts bounces, the rest name surfaces: 0 to 9, then a to z. Missing surfaces default to the first.
    const [count = 1, ...surfaces] = [...match[2]].map((c) => parseInt(c, 36));
    if (count === 0) throw new PatternError('A bounce needs at least one bounce', at);
    while (surfaces.length < count) surfaces.push(0);
    return { style: BOUNCE_STYLES[name], surfaces: surfaces.slice(0, count) };
  }

  private spin(): Throw['spin'] {
    const at = this.pos;
    const [turns, ...handle] = this.braces().split(',').map(toNumber);
    if (!Number.isInteger(turns) || (handle.length !== 0 && handle.length !== 3) || handle.some(Number.isNaN))
      throw new PatternError('A spin looks like S{2}, with a whole number of turns', at);
    return { turns, handle: handle.length ? (handle as [number, number, number]) : undefined };
  }

  private dwell(): number {
    const at = this.pos;
    const ratio = toNumber(this.braces());
    if (!(ratio > 0 && ratio < 2)) throw new PatternError('A dwell looks like D{0.5}, between 0 and 2', at);
    return ratio;
  }

  private grip(): Grip {
    const at = this.pos;
    const grip = GRIPS[this.braces()];
    if (!grip) throw new PatternError('Catches and tosses can be {C} for claw or {P} for penguin', at);
    return grip;
  }

  private braces(): string {
    const at = this.pos;
    const body = this.take(/^\{[^}]*\}/);
    if (!body) throw new PatternError('Expected {…}', at);
    return body.slice(1, -1).replace(/\s/g, '');
  }

  private peek(): string {
    return this.text.charAt(this.pos);
  }

  private take(pattern: RegExp): string | undefined {
    const match = pattern.exec(this.text.slice(this.pos))?.[0];
    if (match) {
      this.pos += match.length;
      this.skipSpace();
    }
    return match;
  }

  private accept(char: string): boolean {
    if (this.peek() !== char) return false;
    this.pos++;
    this.skipSpace();
    return true;
  }

  private expect(char: string): void {
    if (!this.accept(char)) this.unexpected(char);
  }

  private skipSpace(): void {
    while (this.pos < this.text.length && this.text.charAt(this.pos).trim() === '') this.pos++;
  }

  private unexpected(wanted?: string): never {
    const found = this.peek();
    const problem = found ? `Unexpected “${found}”` : 'The pattern ends too early';
    throw new PatternError(wanted ? `${problem}, expected “${wanted}”` : problem, this.pos);
  }
}

const toNumber = (text: string): number => (text.trim() === '' ? NaN : Number(text));

/** (a,b)* is short for (a,b)(b,a). */
function mirrorSync(solo: Solo, at: number): void {
  if (solo.hands.some((h) => h.side === 'alternate'))
    throw new PatternError('* only works after synchronous beats', at);
  const mirrored = solo.hands.map(
    (h): HandBeat => ({ ...h, beat: h.beat + solo.length, side: h.side === 'left' ? 'right' : 'left' }),
  );
  // Keep the left hand first, which is the order hand paths are dealt out in.
  mirrored.sort((a, b) => a.beat - b.beat || (a.side === 'left' ? -1 : 1));
  solo.hands.push(...mirrored);
  solo.length *= 2;
}

export const parseSiteswap = (text: string): Notation => new Parser(text).parse();
