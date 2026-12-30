import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { swapLandings, throwChar, timedThrows, type Moment, type Pattern, type TimedThrow } from '../core';
import type { Stage } from '../render/stage';
import { colorsOf, type Palette } from '../render/theme';

interface Props {
  stage: Stage;
  /** Which colour each prop has, if not simply the next. */
  tints?: number[];
  pattern: Pattern;
  palette: Palette;
  /** Offers ways to write an edited pattern, best first. */
  onEdit: (siteswaps: string[]) => void;
}

const HEIGHT = 136;
const MARGIN = 18;
const LABEL = 18;
/** How close a pointer has to be to a throw to take hold of it. */
const REACH = 22;

interface Point {
  x: number;
  y: number;
}
/** Control points of a cubic curve. They are evenly spaced in x, so progress along it is steady in time. */
type Curve = [Point, Point, Point, Point];

interface Drag {
  held: TimedThrow;
  /** Every landing it can be swapped to. */
  options: Option[];
  choice?: Option;
}

interface Option {
  other: TimedThrow;
  siteswap: string;
}

/**
 * The pattern as a diagram: a dot for each hand on each beat, and an arc for each throw.
 * Drag an arc to another landing and the two throws swap, so it can't be made invalid.
 */
export function Ladder({ stage, pattern, palette, tints, onEdit }: Props) {
  const svg = useRef<SVGSVGElement>(null);
  const playhead = useRef<SVGLineElement>(null);
  const riders = useRef<SVGGElement>(null);
  const arcs = useRef<SVGGElement>(null);
  const [width, setWidth] = useState(0);
  const [start, setStart] = useState(0);
  const [drag, setDrag] = useState<Drag>();

  const count = Math.max(6, Math.min(24, Math.floor((width - MARGIN * 2) / 28)));
  const view = useMemo(() => new Layout(pattern, width, start, count), [pattern, width, start, count]);
  const { throws } = view;
  const colors = useMemo(() => colorsOf(pattern, palette, tints), [pattern, palette, tints]);
  const colorOf = (t: TimedThrow) => (t.prop === undefined ? 'none' : colors[t.prop]);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(svg.current!);
    return () => observer.disconnect();
  }, []);

  // Playback moves the playhead and the riders directly, without React.
  const dragging = !!drag;
  useEffect(
    () =>
      stage.follow((time) => {
        const beat = time / pattern.spec.beat;
        // The diagram turns over like a page, but not out of someone's hand.
        if (!dragging) setStart(Math.floor(beat / count) * count);
        const x = String(view.x(beat));
        playhead.current?.setAttribute('x1', x);
        playhead.current?.setAttribute('x2', x);
        const dots = riders.current!.children;
        for (const dot of dots) dot.setAttribute('visibility', 'hidden');
        throws.forEach((t, i) => {
          const live = t.prop !== undefined && t.beat <= beat && beat < t.beat + t.spec.value;
          arcs.current?.children[i]?.classList.toggle('live', live);
          if (!live) return;
          const at = pointOn(view.curve(t), (beat - t.beat) / t.spec.value);
          const dot = dots[t.prop!];
          dot?.setAttribute('cx', String(at.x));
          dot?.setAttribute('cy', String(at.y));
          dot?.setAttribute('visibility', 'visible');
        });
      }),
    [stage, pattern, view, throws, count, dragging],
  );

  const pointer = (event: PointerEvent): Point => {
    const box = svg.current!.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };

  const grab = (event: PointerEvent) => {
    const held = view.nearest(pointer(event));
    if (!held || !event.isPrimary) return;
    event.preventDefault();
    svg.current!.setPointerCapture(event.pointerId);
    const options = new Map<string, Option>();
    for (const other of throws) {
      const key = `${view.row(other.to)} ${other.to.beat}`;
      if (options.has(key) || !view.shows(other.to)) continue;
      const siteswap = swapLandings(pattern, held, other);
      if (siteswap && siteswap !== pattern.spec.siteswap) options.set(key, { other, siteswap });
    }
    setDrag({ held, options: [...options.values()] });
  };

  const move = (event: PointerEvent) => {
    if (!drag) return;
    const at = pointer(event);
    const away = (moment: Moment) => distance(at, view.dot(moment));
    let choice: Option | undefined;
    // Letting go near where it was going anyway changes nothing.
    let nearest = away(drag.held.to);
    for (const option of drag.options) {
      const d = away(option.other.to);
      if (d < nearest) [choice, nearest] = [option, d];
    }
    if (choice !== drag.choice) setDrag({ ...drag, choice });
  };

  const drop = () => {
    if (drag?.choice) {
      const plain = swapLandings(pattern, drag.held, drag.choice.other, Infinity);
      onEdit([drag.choice.siteswap, ...(plain ? [plain] : [])]);
    }
    setDrag(undefined);
  };

  /** Where a throw lands, given what is being dragged. */
  const landing = (t: TimedThrow): Moment => {
    if (!drag?.choice) return t.to;
    if (t === drag.held) return drag.choice.other.to;
    return t === drag.choice.other ? drag.held.to : t.to;
  };

  return (
    <div className="ladder">
      <p className="mono" aria-live="polite">
        {drag?.choice ? drag.choice.siteswap : drag ? pattern.spec.siteswap : <span>Drag a throw to another landing to swap them</span>}
      </p>
      <svg
        ref={svg}
        height={HEIGHT}
        role="img"
        aria-label="Diagram of who throws what, and when it lands"
        data-dragging={dragging || undefined}
        onPointerDown={grab}
        onPointerMove={move}
        onPointerUp={drop}
        onPointerCancel={() => setDrag(undefined)}
      >
        <line ref={playhead} className="playhead" y1={0} y2={HEIGHT} />
        <g ref={arcs}>
          {throws.map((t) => (
            <path
              key={`${t.beat} ${t.juggler} ${t.side} ${t.spec.at} ${t.prop}`}
              className={t === drag?.held ? 'arc held' : t === drag?.choice?.other ? 'arc swapped' : 'arc'}
              stroke={colorOf(t)}
              data-loose={t.spec.leaves || undefined}
              d={landing(t).beat > t.beat ? path(view.curve(t, landing(t))) : undefined}
            />
          ))}
        </g>
        {throws.filter((t) => t.spec.enters && view.shows(t)).map((t) => (
          <path key={`in ${t.beat} ${t.juggler}`} className="arc" data-loose stroke={colorOf(t)} d={path(view.entrance(t))} />
        ))}
        {view.dots.map(({ moment, label }) => {
          const { x, y } = view.dot(moment);
          const open = drag?.options.some((o) => o.other.to.beat === moment.beat && view.row(o.other.to) === view.row(moment));
          return (
            <g key={`${moment.beat} ${view.row(moment)}`}>
              <circle className={open ? 'dot open' : 'dot'} cx={x} cy={y} r={open ? 5 : 3} />
              <text x={x} y={y + view.labelOffset(moment)}>{label}</text>
            </g>
          );
        })}
        <g ref={riders}>
          {colors.map((color, i) => (
            <circle key={i} r={5} fill={color} visibility="hidden" />
          ))}
        </g>
      </svg>
    </div>
  );
}

/** Where everything goes, for a page of the diagram. */
class Layout {
  readonly throws: TimedThrow[];
  readonly dots: { moment: Moment; label: string }[] = [];
  private readonly rows: number;
  private readonly sync: boolean;
  private readonly highest: number;
  private readonly step: number;

  constructor(pattern: Pattern, width: number, private readonly start: number, private readonly count: number) {
    const { notation, schedule } = pattern;
    this.sync = notation.jugglers.some((hands) => hands.some((h) => h.side !== 'alternate'));
    this.rows = notation.jugglers.length * (this.sync ? 2 : 1);
    this.highest = Math.max(...schedule.visits.flatMap((v) => v.tosses.map((t) => t.spec.value)));
    this.step = Math.max(1, width - MARGIN * 2) / count;
    // Throws from earlier pages can still be in the air.
    this.throws = timedThrows(pattern, start - this.highest, start + count + 1);

    const labels = new Map<string, { moment: Moment; label: string }>();
    for (const t of this.throws) {
      if (!this.shows(t)) continue;
      const key = `${t.beat} ${this.row(t)}`;
      const known = labels.get(key);
      const text = throwChar(t.spec.value);
      if (known) known.label += text;
      else labels.set(key, { moment: t, label: text });
    }
    this.dots = [...labels.values()];
  }

  shows({ beat }: Moment): boolean {
    return beat >= this.start && beat <= this.start + this.count;
  }

  /** Hands that throw at the same time need a row each. */
  row({ juggler, side }: Moment): number {
    return this.sync ? juggler * 2 + (side === 'left' ? 0 : 1) : juggler;
  }

  x(beat: number): number {
    return MARGIN + (beat - this.start) * this.step;
  }

  dot(moment: Moment): Point {
    const row = this.row(moment);
    const x = this.x(moment.beat);
    if (this.rows === 1) return { x, y: HEIGHT - LABEL - 6 };
    // Leave room outside the first and last rows for their arcs.
    const room = this.rows === 2 ? 0.34 : 0.24;
    return { x, y: HEIGHT * (room + ((1 - 2 * room) * row) / (this.rows - 1)) };
  }

  /** The bottom row's arcs hang down, so its labels go above. */
  labelOffset(moment: Moment): number {
    return this.rows > 1 && this.row(moment) === this.rows - 1 ? -8 : LABEL;
  }

  curve(from: TimedThrow, to = from.to): Curve {
    if (from.spec.leaves) return this.offstage(from, 1);
    const [a, b] = [this.dot(from), this.dot(to)];
    const third = (b.x - a.x) / 3;
    let rise = 0;
    if (this.row(from) === this.row(to)) {
      const down = this.rows > 1 && this.row(from) === this.rows - 1;
      const room = down ? HEIGHT - a.y : a.y;
      // A cubic only gets three quarters of the way to its control points.
      const height = ((room - 8) * Math.min(1, (to.beat - from.beat) / this.highest) * 4) / 3;
      rise = down ? height : -height;
    }
    return [a, { x: a.x + third, y: a.y + rise }, { x: b.x - third, y: b.y + rise }, b];
  }

  /** The way in for a prop that joins the pattern. */
  entrance(at: Moment): Curve {
    return this.offstage(at, -1);
  }

  /** Between a hand and the edge of the diagram, a couple of beats before or after. */
  private offstage(moment: Moment, direction: 1 | -1): Curve {
    const a = this.dot(moment);
    const down = this.rows > 1 && this.row(moment) === this.rows - 1;
    const x = a.x + direction * this.step * 1.6;
    const y = down ? HEIGHT + 8 : -8;
    return [a, { x: a.x + (x - a.x) * 0.5, y: a.y + (y - a.y) * 0.6 }, { x, y }, { x, y }];
  }

  /** The throw to take hold of at a point: one that lands there, or else one that passes by. */
  nearest(point: Point): TimedThrow | undefined {
    let best: TimedThrow | undefined;
    let nearest = REACH;
    for (const t of this.throws) {
      if (t.prop === undefined || t.spec.leaves) continue;
      const curve = this.curve(t);
      for (let u = 0.1; u <= 1.0001; u += 0.05) {
        // Ends are shared by two throws, so lean towards the one arriving.
        const d = distance(point, pointOn(curve, u)) - (u > 0.95 ? 6 : 0);
        if (d < nearest) [best, nearest] = [t, d];
      }
    }
    return best;
  }
}

const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);

const path = ([a, b, c, d]: Curve): string => `M${a.x},${a.y}C${b.x},${b.y} ${c.x},${c.y} ${d.x},${d.y}`;

function pointOn(curve: Curve, u: number): Point {
  const v = 1 - u;
  const weights = [v * v * v, 3 * v * v * u, 3 * v * u * u, u * u * u];
  return {
    x: curve.reduce((sum, p, i) => sum + p.x * weights[i], 0),
    y: curve.reduce((sum, p, i) => sum + p.y * weights[i], 0),
  };
}
