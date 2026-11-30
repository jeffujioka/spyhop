// The charts of the live panel, as markup: on the fleet screen, the burn rate of the last hour
// stacked by session; on a card, the spark line of a session's recent contexts and the bar of its
// context; on the session screen, the session chart (`sessionChart`), the context, output tokens
// and cost of the whole session as four bands on one axis of its model calls, and the bars of its
// sub-agents on one time axis; on the Trace, its lanes on one time axis (`laneChart`); on a
// range tab, its figures by day or month as bands of one chart over days (`daysChart`), and the
// donuts of a pinned point's breakdown (`donut`, `repoDonut`), each a ring a fixed size. A
// chart is an SVG as wide as its box (`width="100%"` over a `viewBox` 360 wide, stretched with
// `preserveAspectRatio="none"`) with no text of its own: its headline, times, labels and notes are
// HTML around it. Its colours come from the stylesheet (src/live/style.ts), by its classes and
// attributes. The burn rate chart, each band of the session chart and each band of a chart over
// days have a round scale (`scaleOf`), its faint lines in the SVG and their values laid over it
// in its plot, and times under it (`clockMarks`, `timesRow`), and a crosshair at each
// of its points and a readout of its values under the chart, hidden until the page shows one
// (`hovers`); its plot is one stop of the Tab key, named by its title (`plot`). The session chart groups neighbouring
// model calls to the room it has (`groupPoints`) and draws a group at its average per call, and
// is not drawn without a point.
// Pure: no DOM.

import {
  formatClock,
  formatCost,
  formatCostPerHour,
  formatCount,
  formatDayMonth,
  formatDayShort,
  formatMonthShort,
  formatMonthYear,
  formatPercent,
  formatTokens,
  orNa,
} from '../core/format.js';
import { groupPoints, MINUTE_MS } from '../core/series.js';
import { BURN_NAMED } from '../fleet.ts';
import type { BurnCard, Num, Point, RangePoint, RepoChart, SessionView, SpendChart, SubAgentView } from '../protocol.ts';
import { esc, kindOf, num } from './html.ts';
import { levelOf } from './levels.ts';

// Width of every chart's viewBox, and the heights of the spark line, the burn rate and range charts and the bars.
const WIDTH = 360;
const SPARK_HEIGHT = 40;
const BURN_HEIGHT = 130;
const RANGE_HEIGHT = 100;
const AGENT_HEIGHT = 10;
const LANE_HEIGHT = 12;
// Room of a session chart, in bars or points, unless its caller gives another.
const ROOM = 120;
// Space kept inside a session chart's edges, so the dots of its first and last points show whole.
const PAD = 4;

type Context = NonNullable<SessionView['context']>;
type Cost = NonNullable<SessionView['cost']>;
type Value = { t: number; v: number };

// A number as an attribute's value, without the noise of floating point: 0.62, not
// 0.6200000000000001.
const valueText = (value: number) => String(+value.toFixed(4));

// A coordinate of a viewBox, to a tenth.
const at = (value: number) => +value.toFixed(1);

// A share 0..1 as a CSS percent, kept within 0% and 100%.
const cssPercent = (share: number) => `${+(Math.min(1, Math.max(0, share)) * 100).toFixed(2)}%`;

// The start tag of the chart `name`, `height` high, with the attributes `attrs` after its name.
const svgOf = (name: string, height: number, attrs = '') =>
  `<svg data-chart="${name}"${attrs} width="100%" viewBox="0 0 ${WIDTH} ${height}" preserveAspectRatio="none">`;

// The x of the time `t` on a chart that spans `times` from the first to the last.
function timeScale(times: number[]) {
  const first = Math.min(...times);
  const span = Math.max(...times) - first;
  return (t: number) => at(span === 0 ? WIDTH / 2 : PAD + ((t - first) / span) * (WIDTH - 2 * PAD));
}

// The y of the value `v` on a chart `height` high, from 0 at the bottom to `top` at the top.
const valueScale = (height: number, top: number) => (v: number) => at(height - PAD - (v / (top || 1)) * (height - 2 * PAD));

// The round scale of a chart `height` high whose highest value is `base` and `top` above it, from
// `base` (0 unless a band says otherwise) at the bottom to two steps above, the step the smallest
// of 1, 2 or 5 × 10ⁿ whose double reaches `top` (of 1 when `top` is 0): `y` the y of a value, `top` the value of the
// highest line, `lines` the SVG's faint lines at the base, one and two steps, and `labels` the
// values of those at one and two steps, as `format` writes them for the step, each laid over the
// chart at its left, under its line. A band of a taller chart (`frame`) is `offset` down from the
// chart's top, the chart `total` high, and marks its lines and labels with its name `band`.
function scaleOf(height: number, top: number, format: (v: number, step: number) => string, frame: { band: string; offset: number; total: number; base?: number } = { band: '', offset: 0, total: height }) {
  const reach = top || 1;
  const power = 10 ** Math.floor(Math.log10(reach / 2));
  const step = [1, 2, 5, 10].map((m) => +(m * power).toPrecision(12)).find((candidate) => 2 * candidate >= reach)!;
  const base = frame.base ?? 0;
  const inside = valueScale(height, 2 * step);
  const y = (v: number) => at(frame.offset + inside(v - base));
  const values = [0, step, 2 * step].map((v) => +(base + v).toPrecision(12));
  const band = frame.band ? ` data-band="${frame.band}"` : '';
  return {
    y,
    top: base + 2 * step,
    lines: values.map((v) => `<line${band} data-scale="${valueText(v)}" x1="0" x2="${WIDTH}" y1="${y(v)}" y2="${y(v)}"/>`).join(''),
    labels: values
      .slice(1)
      .map((v) => `<span${band} data-label="${valueText(v)}" class="num" style="top:${cssPercent(y(v) / frame.total)}">${format(v, step)}</span>`)
      .join(''),
  };
}

// A cost in dollars as a label of a scale of the step `step`, short enough for the scale's
// gutter: under a step of $1, to the cent, as `formatCost` writes it, or to as many decimals as a
// step under a cent needs, so that no line under a cent reads $0.00 or the same as another:
// $0.002, $0.004; from a step of $1, in whole dollars ($500), and from $1,000 in thousands, to
// as many decimals as the step needs ($1k, $1.5k, $10k).
export function usdLabel(v: number, step: number): string {
  if (step < 1) return `$${v.toFixed(Math.max(2, -Math.floor(Math.log10(step))))}`;
  if (v < 1000) return `$${Math.round(v)}`;
  return `$${+(v / 1000).toFixed(Math.max(0, -Math.floor(Math.log10(step / 1000))))}k`;
}

// A chart's plot, named `name`, the chart's title: its SVG `svg`, with `over` laid over it: its
// scale's labels and its boxes. It is one stop of the Tab key, whose crosshair the page
// (src/panel.ts) moves by the keyboard while it has the focus.
const plot = (name: string, svg: string, over: string) => `<div data-part="plot" class="plot" tabindex="0" role="group" aria-label="${esc(name)}">${svg}${over}</div>`;

// The readout of a chart under its times, where the boxes of its points are shown one at a time,
// all in one cell so that it is as high as the highest of them (src/live/style.ts), with `hint`
// while none is shown, then `more` under them; of the extra class `cls` when given.
const readout = (boxes: string, hint: string, cls = '', more = '') => `<div data-part="readout" class="readout${cls}">${boxes}<div data-part="readout-hint" class="muted">${hint}</div>${more}</div>`;

// A line of a box: its label ('' for a value alone), its value and, for a layer, the class of
// the layer's colour.
type Row = [label: string, value: string, kind?: string];
// A group of lines of a box: its title, with its total and the class of its colour when it has
// them, then its rows.
type Group = { title: string; total?: string; kind?: string; rows: Row[] };
// A point of a chart as its crosshair and box show it: its time `t` and x, the y of each layer's
// dot there, with the class of the layer's colour (none for a dot in the colour of its line), and
// its box: its first line `head`, then `rows`, or `groups` when it has them, then the line `mark`
// when it has one.
type Hover = { t: number; x: number; dots: { y: number; kind: string }[]; head: string; rows: Row[]; groups?: Group[]; mark?: string };

// The crosshairs and boxes of the points `points` of a chart `height` high, each hidden until
// the page (src/panel.ts) shows the one of the point nearest the pointer: `crosses`, for the
// SVG, a line across the chart at each point's x with its dots (`data-cross`, by the point's
// time and x), and `boxes`, laid over the plot, the box of each (`data-box`, by the same time).
function hovers(height: number, points: Hover[]) {
  return {
    crosses: points
      .map(({ t, x, dots }) => {
        const drawn = dots.map(({ y, kind }) => `<path data-dot${kind ? ` class="${kind}"` : ''} d="M${x} ${y} L${x} ${y}"/>`).join('');
        return `<g data-cross data-t="${t}" data-x="${x}"><line x1="${x}" x2="${x}" y1="0" y2="${height}"/>${drawn}</g>`;
      })
      .join(''),
    boxes: points
      .map(({ t, head, rows, groups, mark }) => {
        const lines = (of: Row[]) => of.map(([label, value, kind]) => `<div>${kind ? `<i class="${kind}"></i>` : ''}${label ? `<span>${esc(label)}</span> ` : ''}<span class="num">${esc(value)}</span></div>`).join('');
        const grouped = (groups ?? [])
          .map(({ title, total, kind, rows: of }) => `<div class="group"><div class="title">${kind ? `<i class="${kind}"></i>` : ''}<b>${esc(title)}</b>${total === undefined ? '' : ` <span class="num">${esc(total)}</span>`}</div>${lines(of)}</div>`)
          .join('');
        const marked = mark ? `<div data-part="pin-mark" class="muted">${esc(mark)}</div>` : '';
        return `<div data-box data-t="${t}"><div class="num">${esc(head)}</div>${groups ? grouped : lines(rows)}${marked}</div>`;
      })
      .join(''),
  };
}

// The steps of the times under a chart, from the smallest, before whole days: 1, 2, 5, 10, 15 and
// 30 minutes, then 1, 2, 3, 6 and 12 hours.
const CLOCK_STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 180, 360, 720].map((minutes) => minutes * MINUTE_MS);
const DAY_MS = 24 * 60 * MINUTE_MS;

// The times of day under a chart that spans `times`, at its x `x`: at most five, at round marks
// of local time, the multiples of the smallest step (CLOCK_STEPS, then whole days) that keeps
// them to five; the first and the last of `times` when the span holds no such mark, the last left
// out when it reads as the first.
function clockMarks(times: number[], x: (t: number) => number) {
  const first = Math.min(...times);
  const last = Math.max(...times);
  // local time is the epoch's time less the time zone's offset
  const offset = new Date(first).getTimezoneOffset() * MINUTE_MS;
  let marks: number[] = [];
  for (let i = 0; ; i += 1) {
    const step = i < CLOCK_STEPS.length ? CLOCK_STEPS[i] : (i - CLOCK_STEPS.length + 1) * DAY_MS;
    const start = Math.ceil((first - offset) / step) * step + offset;
    if (start + 5 * step <= last) continue;
    for (let t = start; t <= last; t += step) marks.push(t);
    break;
  }
  if (marks.length === 0) marks = formatClock(last) === formatClock(first) ? [first] : [first, last];
  return timesRow(marks.map((t) => ({ t, x: x(t) })));
}

// The times `marks` under a chart, each written at its x, as its `label` or else its time of day,
// and kept within the chart: shifted left by as much of its width as its x is of the chart's, so
// one at the left edge begins at its x and one at the right edge ends at it.
function timesRow(marks: { t: number; x: number; label?: string }[]) {
  const spans = marks.map(({ t, x, label }) => {
    const left = cssPercent(x / WIDTH);
    return `<span data-time="${t}" class="num" style="left:${left};transform:translateX(-${left})">${esc(label ?? formatClock(t))}</span>`;
  });
  return `<div data-part="times" class="times muted">${spans.join('')}</div>`;
}

// The times of the first and the last of `times`, under the sub-agent bars; one time once.
function axis(times: number[]) {
  const first = formatClock(Math.min(...times));
  const last = formatClock(Math.max(...times));
  return `<div class="row axis muted"><span class="num">${first}</span><span class="grow"></span>${last === first ? '' : `<span class="num">${last}</span>`}</div>`;
}

// A session chart's card, of the extra class `cls` when given: the title `title`, with `aside` beside it, then `body`.
const card = (title: string, aside: string, body: string, cls = '') => `<div class="chart${cls}"><div class="row"><b class="grow">${title}</b>${aside}</div>${body}</div>`;

// The spark line of `contexts`, oldest first, from 0 at the bottom to the largest at the top; ''
// when there is none. One context is drawn as a level line.
export function sparkLine(contexts: number[]): string {
  if (contexts.length === 0) return '';
  const top = Math.max(...contexts) || 1;
  const y = (context: number) => +(SPARK_HEIGHT - 2 - (context / top) * (SPARK_HEIGHT - 4)).toFixed(1);
  const step = contexts.length > 1 ? WIDTH / (contexts.length - 1) : WIDTH;
  const points = contexts.map((context, i) => `${+(i * step).toFixed(1)} ${y(context)}`);
  if (contexts.length === 1) points.push(`${WIDTH} ${y(contexts[0])}`);
  return (
    `${svgOf('spark', SPARK_HEIGHT, ` data-points="${contexts.length}"`)}` +
    `<path d="M${points.join(' L')}" fill="none" vector-effect="non-scaling-stroke"/></svg>`
  );
}

// The bar of a context at `percent` of its window, filled to it in the colour of its level, with
// a mark where the harness compacts on its own (`compactAt`, a share of the window), none when
// that is not known.
export function contextBar(percent: number, compactAt: Num): string {
  const mark = typeof compactAt === 'number';
  return (
    `<div data-part="bar" class="bar lvl-${levelOf(percent)}" data-fill="${valueText(percent)}"${mark ? ` data-mark="${valueText(compactAt)}"` : ''}>` +
    `<i style="width:${cssPercent(percent)}"></i>${mark ? `<u style="left:${cssPercent(compactAt)}"></u>` : ''}</div>`
  );
}

// The headline of the session chart's context: with a window, the latest percent in the colour of its
// level, then the peak percent, the compactions and the tokens left before the harness compacts
// on its own; without one, the latest tokens and the peak.
function contextHeadline({ window, latest, peak, compactions, tokensLeft }: Context) {
  if (window === 'n/a') return `${num('latest', orNa(latest, formatTokens), 'hero')}<span class="muted">peak ${num('peak', orNa(peak, formatTokens))}</span>`;
  const share = latest === 'n/a' ? latest : latest / window;
  return (
    num('latest', formatPercent(share), `hero${share === 'n/a' ? '' : ` lvl-${levelOf(share)}`}`) +
    `<span class="muted">peak ${num('peak', formatPercent(peak === 'n/a' ? peak : peak / window))} · ` +
    `${num('compactions', String(compactions))} compaction${compactions === 1 ? '' : 's'} · ${num('tokensLeft', orNa(tokensLeft, formatTokens))} left</span>`
  );
}

// The kinds of tokens of a model call, by their field of the call, whose class is `k-` and the
// field, and their names, in the order the session chart stacks them, the output last.
const TOKEN_KINDS = [
  ['read', 'read from cache'],
  ['write', 'written to cache'],
  ['uncached', 'not cached'],
  ['output', 'output'],
] as const;

// The bands of the session chart, top to bottom, each the height of its plot in the chart's units;
// each has a row of NAME_ROW for its name over it, and BAND_GAP under it.
const BANDS = { context: 150, output: 54, call: 60, total: 84 } as const;
const BAND_NAMES = { context: 'Input tokens (context)', output: 'Output tokens', call: 'Cost per call', total: 'Cost so far' } as const;
const NAME_ROW = 14;
const BAND_GAP = 6;
// The widest a bar is, in the chart's units, however few its calls.
const BAR_MAX = 14;
export const SESSION_TITLE = 'Context, tokens and cost';

// A bar of the session chart: `n` model calls, dated by the last, at their average per call, the
// tokens to a whole token, the cost null when one of them logged none, and the context the last
// of them that logged one gave (null: none did).
type Bar = { t: number; n: number; read: number; write: number; uncached: number; output: number; cost: number | null; context: number | null };
const averaged = ({ t, n, read, write, uncached, output, cost, context }: Point): Bar => ({
  t,
  n,
  read: Math.round(read / n),
  write: Math.round(write / n),
  uncached: Math.round(uncached / n),
  output: Math.round(output / n),
  cost: cost === null ? null : cost / n,
  context,
});

// The session chart, in the card titled SESSION_TITLE: one plot of up to four bands on one axis
// of the session's model calls, one slot of equal width per bar, in their order, in at most `room`
// bars: Context, the prompt tokens of each bar stacked (read from the cache, written to it, not
// cached), on the round scale of the highest bar, in tokens and, with a window, its share of it,
// with the lines at 75% and 90% of the window only where that scale reaches them; Output, the
// output tokens; Cost per call, drawn only when a bar logged a cost; and Cost so far, the step
// lines of the cost of the session's own turns and of its sub-agents, each drawn only when its
// series can be read and holds a point, from what the session had spent by each bar's time and,
// at the last bar, what it has spent to date. A bar of several calls is drawn at their average
// per call, and its box says so; a bar one of whose calls logged no cost has no cost bar. Each
// compaction is a line across the Context band before the first bar at or after its time. A
// band has a scale of its own and no unit shares one. One crosshair crosses all the bands, and
// the box of each bar gives its context, its tokens, its cost and what the session had spent by
// then, n/a for what cannot be read. Under the title: the cache hit rate, the context headline,
// then `costBlock`, the cost's total and where it comes from, as the session screen writes them;
// under the plot, the times of at most five bars, what a bar is, the key, the notes of the
// compactions and of the cold starts. '' without a model call.
export function sessionChart({ context, tokens, cost }: Pick<SessionView, 'context' | 'tokens' | 'cost'>, room = ROOM, costBlock = ''): string {
  if (!tokens || tokens.points.length === 0) return '';
  const bars = groupPoints(tokens.points, room).map(averaged);
  const count = bars.length;
  const slot = WIDTH / count;
  const width = at(Math.min(slot * 0.7, BAR_MAX));
  // the x of the middle of the bar `i`, and of the left edge of its slot
  const middle = (i: number) => at((i + 0.5) * slot);
  const barX = (i: number) => at(middle(i) - width / 2);
  const window = context?.window;
  const shares = typeof window === 'number';

  // what the session had spent on its own turns or its sub-agents by each bar: n/a when that
  // series cannot be read, and at the last bar the end of the series
  const spentBy = (name: 'own' | 'sub'): Num[] => {
    const series = cost?.[name] ?? 'n/a';
    return bars.map((bar, i) => (series === 'n/a' ? series : i === count - 1 ? (series.at(-1)?.v ?? 0) : costAt(cost!, bar.t)[name]));
  };
  const spentOf = { own: spentBy('own'), sub: spentBy('sub') };
  const layers = (['own', 'sub'] as const).filter((name) => {
    const series = cost?.[name];
    return series !== undefined && series !== 'n/a' && series.length > 0;
  });
  const bands = ['context', 'output', ...(bars.some(({ cost: logged }) => logged !== null) ? ['call'] : []), ...(layers.length > 0 ? ['total'] : [])] as (keyof typeof BANDS)[];
  let used = 0;
  const frames = new Map(
    bands.map((band) => {
      const frame = { top: used + NAME_ROW, h: BANDS[band] };
      used = frame.top + frame.h + BAND_GAP;
      return [band, frame];
    }),
  );
  const height = used - BAND_GAP;
  const frameOf = (band: keyof typeof BANDS) => frames.get(band)!;
  const scaleOfBand = (band: keyof typeof BANDS, highest: number, format: (v: number, step: number) => string) => scaleOf(frameOf(band).h, highest, format, { band, offset: frameOf(band).top, total: height });

  const prompts = bars.map(({ read, write, uncached }) => read + write + uncached);
  const contextScale = scaleOfBand('context', Math.max(...prompts), (v) => (shares ? `${formatTokens(v)}<span class="share"><span class="sep"> · </span>${formatPercent(v / window)}</span>` : formatTokens(v)));
  const outputScale = scaleOfBand('output', Math.max(...bars.map(({ output }) => output)), formatTokens);
  const callScale = bands.includes('call') ? scaleOfBand('call', Math.max(...bars.map(({ cost: logged }) => logged ?? 0)), usdLabel) : null;
  const spentValues = layers.flatMap((name) => spentOf[name] as number[]);
  const totalScale = bands.includes('total') ? scaleOfBand('total', Math.max(...spentValues), usdLabel) : null;
  const scales = [contextScale, outputScale, callScale, totalScale].flatMap((scale) => (scale ? [scale] : []));

  // each bar's marks, at its x: the prompt tokens stacked from the bottom of the Context band, the
  // output tokens and the cost from the bottom of theirs; `tops` the y of each dot
  const base = (band: keyof typeof BANDS) => at(frameOf(band).top + frameOf(band).h - PAD);
  const rect = (kind: string, i: number, top: number, bottom: number) => `<rect class="k-${kind}" x="${barX(i)}" y="${top}" width="${width}" height="${at(Math.max(0, bottom - top))}"/>`;
  const drawn = bars.map((bar, i) => {
    let below = 0;
    const stack = TOKEN_KINDS.slice(0, 3).map(([field]) => {
      const top = contextScale.y(below + bar[field]);
      const marks = { top, rect: rect(field, i, top, contextScale.y(below)) };
      below += bar[field];
      return marks;
    });
    const output = { top: outputScale.y(bar.output), rect: rect('output', i, outputScale.y(bar.output), base('output')) };
    const paid = bar.cost === null || !callScale ? null : { top: callScale.y(bar.cost), rect: rect('cost', i, callScale.y(bar.cost), base('call')) };
    return { stack, output, paid };
  });
  const groups = bars
    .map((bar, i) => {
      const { stack, output, paid } = drawn[i];
      const values = TOKEN_KINDS.map(([field]) => ` data-${field}="${bar[field]}"`).join('');
      return `<g data-bar data-calls="${bar.n}"${values}${bar.cost === null ? '' : ` data-cost="${valueText(bar.cost)}"`}>${stack.map(({ rect: mark }) => mark).join('')}${output.rect}${paid?.rect ?? ''}</g>`;
    })
    .join('');

  // the lines of the window's 75% and 90%, where the Context band's scale reaches them
  const reached = shares ? [0.75, 0.9].map((share) => ({ share, tokens: share * window })).filter(({ tokens }) => tokens <= contextScale.top) : [];
  const refs = reached.map(({ share, tokens }) => `<line data-ref="${share}" x1="0" x2="${WIDTH}" y1="${contextScale.y(tokens)}" y2="${contextScale.y(tokens)}"/>`).join('');
  // each compaction, before the first bar at or after it, else after the last
  const marks = context?.marks ?? [];
  const compactions = marks
    .map(({ t, before, after }) => {
      const first = bars.findIndex((bar) => bar.t >= t);
      const x = first === -1 ? WIDTH : at(first * slot);
      const { top, h } = frameOf('context');
      return `<line data-mark data-t="${t}" data-before="${before}" data-after="${after}" x1="${x}" x2="${x}" y1="${top}" y2="${top + h}"/>`;
    })
    .join('');
  const notes = marks.map(({ t, before, after }) => `<span>compacted <span class="num">${formatClock(t)}</span> <span class="num">${orNa(before, formatTokens)} → ${orNa(after, formatTokens)}</span></span>`).join('');

  // the step line of each cost layer, through the bars' middles, with a dot at each
  const lines = totalScale
    ? layers
        .map((name) => {
          const values = spentOf[name] as number[];
          const points = values.map((v, i): [number, number] => [middle(i), totalScale.y(v)]);
          const steps = points.map(([px, py], i) => (i === 0 ? `M${px} ${py}` : `L${px} ${points[i - 1][1]} L${px} ${py}`)).join(' ');
          const dots = points.map(([px, py], i) => `<path data-t="${bars[i].t}" data-v="${valueText(values[i])}" d="M${px} ${py} L${px} ${py}"/>`).join('');
          return `<g data-layer="${name}" data-last="${valueText(values.at(-1)!)}"><path d="${steps}"/>${dots}</g>`;
        })
        .join('')
    : '';

  // a bar's box: its time, or its span and that it is an average; its context; its tokens; its
  // cost; and what the session had spent by then
  const contextText = (logged: number | null) => (logged === null ? 'n/a' : `${shares ? `${formatPercent(logged / window)} · ` : ''}${formatCount(logged)} tokens`);
  const hover = hovers(
    height,
    bars.map((bar, i) => {
      const own = spentOf.own[i];
      const sub = spentOf.sub[i];
      const { stack, output, paid } = drawn[i];
      const input = bar.read + bar.write + bar.uncached;
      return {
        t: bar.t,
        x: middle(i),
        dots: [
          ...stack.map(({ top }, k) => ({ y: top, kind: `k-${TOKEN_KINDS[k][0]}` })),
          { y: output.top, kind: 'k-output' },
          ...(paid ? [{ y: paid.top, kind: 'k-cost' }] : []),
          ...layers.map((name) => ({ y: totalScale!.y(spentOf[name][i] as number), kind: `k-${name}` })),
        ],
        head: bar.n > 1 ? `${bar.n} calls ${i === 0 ? 'up to' : `between ${formatClock(bars[i - 1].t)} and`} ${formatClock(bar.t)} · average per call` : formatClock(bar.t),
        rows: [],
        groups: [
          {
            title: 'Input tokens',
            total: formatCount(input),
            rows: [
              ...TOKEN_KINDS.slice(0, 3).map(([field, name]): Row => [name, `${formatCount(bar[field])}\u00a0·\u00a0${input > 0 ? formatPercent(bar[field] / input) : 'n/a'}`, `k-${field}`]),
              [bar.n > 1 ? 'context at the last call' : 'context', contextText(bar.context)],
            ],
          },
          { title: 'Output tokens', total: formatCount(bar.output), kind: 'k-output', rows: [] },
          {
            title: 'Cost',
            rows: [
              ['this call', bar.cost === null ? 'n/a' : formatCost(bar.cost), 'k-cost'],
              ['own turns so far', formatCost(own), 'k-own'],
              ['sub-agents so far', formatCost(sub), 'k-sub'],
              ['total so far', own === 'n/a' || sub === 'n/a' ? 'n/a' : formatCost(own + sub)],
            ],
          },
        ],
      };
    }),
  );

  const names = bands.map((band) => `<span data-band-name="${band}" style="top:${cssPercent((frameOf(band).top - NAME_ROW) / height)}">${BAND_NAMES[band]}</span>`).join('');
  const kinds = TOKEN_KINDS.slice(0, 3).map(([field, name]) => `<span><i class="k-${field}"></i>${name}</span>`);
  const spent = layers.map((name) => `<span><i class="k-${name}"></i>${name === 'own' ? 'own turns' : 'sub-agents'} <span class="num">${formatCost(spentOf[name][count - 1])}</span></span>`);
  const refKeys = reached.map(({ share }) => `<span><i class="lvl-${share === 0.75 ? 'hot' : 'critical'}"></i><span class="num">${formatPercent(share)}</span></span>`);
  const { cold } = tokens;
  const coldNote = cold
    ? `<div data-part="cold-note" class="muted"><span class="num">${cold.count}</span> cold start${cold.count === 1 ? '' : 's'} · <span class="num">${formatTokens(cold.tokens)}</span> written again · <span class="num">${formatCost(cold.cost)}</span></div>`
    : '';
  const first = bars[0].n;
  return card(
    SESSION_TITLE,
    `<span class="muted">cache hit ${num('hitRate', formatPercent(tokens.hitRate))}</span>`,
    `${context ? `<div class="row headline">${contextHeadline(context)}</div>` : ''}${costBlock}` +
      // the faint lines over the bars, so that a bar does not hide them
      plot(SESSION_TITLE, `${svgOf('session', height, ` height="${height}"`)}${groups}${scales.map(({ lines: faint }) => faint).join('')}${refs}${compactions}${lines}${hover.crosses}</svg>`, scales.map(({ labels }) => labels).join('') + names) +
      // the first bar and every n-th one after it, at most five, each with the time of its last call
      timesRow(bars.flatMap(({ t }, i) => (i % Math.ceil(count / 5) === 0 ? [{ t, x: middle(i) }] : []))) +
      `<div data-part="bar-note" class="muted">${first > 1 ? `each bar averages ${first} model calls, in order` : 'one bar per model call, in order'}</div>` +
      // the box of the bar the crosshair is on, fixed here under the chart, with a hint while none is
      readout(hover.boxes, 'Point at a bar, or focus the chart and use ← and →, to read its values.') +
      `<div class="row key muted"><b>Input tokens</b>${[...kinds, ...refKeys].join('')}</div>` +
      `<div class="row key muted"><span><i class="k-output"></i><b>Output tokens</b></span></div>` +
      (callScale || spent.length > 0 ? `<div class="row key muted"><b>Cost</b>${[...(callScale ? ['<span><i class="k-cost"></i>per call</span>'] : []), ...spent].join('')}</div>` : '') +
      `${notes ? `<div class="row marks muted">${notes}</div>` : ''}${coldNote}`,
    ' session-chart',
  );
}

// What the session had spent at the time `t` (epoch ms), USD: on its own model calls and on its
// sub-agents, each the last value of its series at or before `t`, 0 before the first, n/a when
// the series cannot be read.
export function costAt(cost: Cost, t: number): { own: Num; sub: Num } {
  const spent = (series: Value[] | 'n/a'): Num => (series === 'n/a' ? series : series.reduce((last, point) => (point.t <= t ? point.v : last), 0));
  return { own: spent(cost.own), sub: spent(cost.sub) };
}


// The title of the burn rate chart, which the fleet screen's burn rate card writes over it.
export const BURN_TITLE = 'Burn rate';

// The burn rate of each minute of `layers`, oldest first, the newest at `endMs`, stacked: each
// layer an area over those before it, a named session's in the colour of its place and the
// others' in their own, with the minutes' times under it, a readout of the minute the crosshair
// is on (its time, then the total rate and each layer's, a name whole) and a key of each layer's
// name and its newest rate. '' without a layer, or when they cannot be read.
export function burnChart(layers: BurnCard['layers'], endMs: number): string {
  if (layers === 'n/a' || layers.length === 0) return '';
  const count = layers[0].values.length;
  const times = Array.from({ length: count }, (_, i) => endMs - (count - 1 - i) * MINUTE_MS);
  const x = timeScale(times);
  const below = Array.from({ length: count }, () => 0);
  const scale = scaleOf(BURN_HEIGHT, Math.max(...below.map((_, i) => layers.reduce((sum, { values }) => sum + values[i], 0))), (v, step) => `${usdLabel(v, step)}/h`);
  const edge = () => below.map((v, i) => `${x(times[i])} ${scale.y(v)}`);
  const kinds = layers.map((_, k) => (k < BURN_NAMED ? `k-s${k + 1}` : 'k-others'));
  const drawn = layers.map(({ name, values }, k) => {
    const lower = edge().reverse();
    values.forEach((v, i) => (below[i] += v));
    return `<g data-layer="${esc(name)}" data-last="${valueText(values.at(-1)!)}" class="${kinds[k]}"><path d="M${edge().join(' L')} L${lower.join(' L')} Z"/></g>`;
  });
  const hover = hovers(
    BURN_HEIGHT,
    times.map((t, i) => {
      // each layer's dot on its top edge, over the layers before it
      let total = 0;
      const dots = layers.map(({ values }, k) => ({ y: scale.y((total += values[i])), kind: kinds[k] }));
      return {
        t,
        x: x(t),
        dots,
        head: formatClock(t),
        rows: [],
        groups: [
          { title: 'All sessions', total: formatCostPerHour(total), rows: [] },
          { title: 'By session', rows: layers.map(({ name, values }, k): Row => [name, formatCostPerHour(values[i]), kinds[k]]) },
        ],
      };
    }),
  );
  const keys = layers
    .map(({ name, values }, k) => `<span><i class="${kinds[k]}"></i>${esc(name)} ${num('layerPerHour', formatCostPerHour(values.at(-1)!))}</span>`)
    .join('');
  // the faint lines over the areas, so that an area does not hide them
  return `${plot(BURN_TITLE, `${svgOf('burn', BURN_HEIGHT)}${drawn.join('')}${scale.lines}${hover.crosses}</svg>`, scale.labels)}${clockMarks(times, x)}${readout(hover.boxes, 'Point at the chart, or focus it and use ← and →, to read a minute.', ' single')}<div class="row key muted">${keys}</div>`;
}

// The widest a column of a stacked band is, in the chart's units, however few its points.
const COLUMN_MAX = 26;

// The height of a chart of one band, and of a band of a chart of several, by its kind.
const SINGLE_HEIGHT = 130;
const BAND_HEIGHTS = { share: 64, stack: 100, lines: 64 } as const;

// The values a share band's scale may start from when it is `floor`ed, highest first: a share that
// never falls under 90% or 80% is drawn on the scale of the top tenth or fifth, else on one from
// 0, so that a rate that hardly moves is not a flat line at the top. Its step is then 5 or 10
// points. A share band that is not floored is drawn from 0 up to a round value that reaches its
// highest point, as a rate of failures of a tenth of a percent needs.
const SHARE_BASES = [0.9, 0.8, 0];

// A share as a scale's label of the step `step` and as a box gives it: in percent, to as many
// decimals as the step needs (50%, 0.1%); a box gives a share to a tenth of a percent, `<0.1%`
// for one that rounds to none.
const shareLabel = (v: number, step: number) => `${(v * 100).toFixed(Math.max(0, -Math.floor(Math.log10(step * 100))))}%`;
const shareText = (v: number) => (v > 0 && v < 0.0005 ? '<0.1%' : `${Number((v * 100).toFixed(1))}%`);

// A band of a chart over days (`daysChart`), named `name` (its crosshair's group is `title`):
// `share`, a line of shares from 0 to 1 filled down to its scale, one point per day or month of
// `points`; `stack`, columns of `chart` stacked by series, as `format` writes a value in a box and
// `label` on the scale, with the classes `colours` of the series' colours in place of those of
// their order, so that a series keeps its colour when another has none; `lines`, a line of each
// of `lines` (`name` its name), each in the colour of its class `kind`, one point per day or month
// of its `points`, on one scale from 0, as `format` writes a value in a box and `label` on the scale.
export type DayBand =
  | { kind: 'share'; name: string; title: string; points: RangePoint[]; floor?: boolean }
  | { kind: 'stack'; name: string; title: string; chart: SpendChart; format: (v: number) => string; label: (v: number, step: number) => string; colours?: string[] }
  | { kind: 'lines'; name: string; title: string; lines: { name: string; kind: string; points: RangePoint[] }[]; format: (v: number) => string; label: (v: number, step: number) => string };

// The chart over time of a range tab (`range-<name>`): a point per day (`YYYY-MM-DD`) or month
// (`YYYY-MM`), oldest first, in each of its `bands`, one over another on one axis of time, as the
// session chart's bands are on one of model calls. A band has a round scale of its own and, with
// several, its title at the top left of it; a point of a share or a lines band is a dot on its
// line, and one whose value is n/a has no dot and breaks the line; a point of a stack band is a column, its
// series each a block in the colour of its place (`k-s1`.., `k-others`), the first at the bottom
// (n/a drawn no block). At most five of the points are marked under it (`22 Nov`, `Dec`). One
// crosshair crosses all the bands, and the readout under the chart gives, for the point it is on,
// its day or month and a group per band: the share, the total and each series' value, a name
// whole, or each line's value. A point carries its key, its value and the local start of its day
// or month (`data-key`, `data-v` and `data-t`), under its band's name (`data-band`). A stack or a
// lines band has a key of each series' or line's name with its colour under the chart. The point of the key
// `pinned`, when the chart has it, is the pinned day or month: the chart carries its key
// (`data-pinned`), for the page to keep the crosshair on it, its box ends with the mark that says
// how to let it go, and the readout gives `breakdown` under the box (`data-part="breakdown"`, by
// the key, `data-day`). '' without a point.
export function daysChart(name: string, bands: DayBand[], pinned: string | null = null, breakdown = ''): string {
  const first = bands[0];
  const keys = (!first ? [] : first.kind === 'share' ? first.points : first.kind === 'lines' ? first.lines[0].points : first.chart.points).map(({ key }) => key);
  if (keys.length === 0) return '';
  const days = keys[0].length === 10;
  const times = keys.map((key) => {
    const [year, month, day = 1] = key.split('-').map(Number);
    return new Date(year, month - 1, day).getTime();
  });
  const slot = WIDTH / keys.length;
  const centre = (i: number) => at(slot * (i + 0.5));
  const known = (v: Num) => (v === 'n/a' ? 0 : v);
  // the line through `points` at the y `y` gives each value, at the x of its slot: `xy` each
  // point's place (null for one n/a), `line` the path, broken at a point n/a, and `dots` each
  // point's dot, of the attribute `mark` (none drawn for one n/a)
  const lineOf = (points: RangePoint[], y: (v: number) => number, mark: string) => {
    const xy = points.map(({ v }, i) => (v === 'n/a' ? null : `${centre(i)} ${y(v)}`));
    return {
      xy,
      line: xy.flatMap((point, i) => (point === null ? [] : [`${xy[i - 1] ? 'L' : 'M'}${point}`])).join(' '),
      dots: points.map(({ key, v }, i) => `<path${mark} data-key="${key}" data-t="${times[i]}" data-v="${v === 'n/a' ? v : valueText(v)}"${xy[i] ? ` d="M${xy[i]} L${xy[i]}"` : ''}/>`).join(''),
    };
  };
  const multi = bands.length > 1;
  let used = 0;
  const frames = bands.map(({ kind }) => {
    const top = used + (multi ? NAME_ROW : 0);
    const h = multi ? BAND_HEIGHTS[kind] : SINGLE_HEIGHT;
    used = top + h + BAND_GAP;
    return { top, h };
  });
  const height = used - BAND_GAP;

  const drawn = bands.map((band, b) => {
    const { top, h } = frames[b];
    const frame = { band: multi ? band.name : '', offset: top, total: height };
    const mark = ` data-band="${esc(band.name)}"`;
    if (band.kind === 'share') {
      const { points } = band;
      const found = points.flatMap(({ v }) => (v === 'n/a' ? [] : [v]));
      const base = band.floor ? (SHARE_BASES.find((from) => Math.min(...found) >= from) ?? 0) : 0;
      const scale = scaleOf(h, band.floor ? 1 - base : Math.max(0, ...found), shareLabel, { ...frame, base });
      const { xy, line, dots } = lineOf(points, scale.y, mark);
      // each run of points without a gap, drawn as a closed path down to the scale's lowest line when it has two or more
      const runs: number[][] = [];
      points.forEach(({ v }, i) => {
        if (v === 'n/a') runs.push([]);
        else {
          if (runs.length === 0) runs.push([]);
          runs.at(-1)!.push(i);
        }
      });
      const floor = scale.y(base);
      const area = `<g data-area>${runs
        .filter((run) => run.length > 1)
        .map((run) => `<path d="M${centre(run[0])} ${floor} ${run.map((i) => `L${xy[i]}`).join(' ')} L${centre(run.at(-1)!)} ${floor} Z"/>`)
        .join('')}</g>`;
      return {
        scale,
        svg: `${scale.lines}${area}<path d="${line}"/>${dots}`,
        dots: (i: number) => { const v = points[i].v; return v === 'n/a' ? [] : [{ y: scale.y(v), kind: '' }]; },
        group: (i: number): Group => ({ title: band.title, total: points[i].v === 'n/a' ? 'n/a' : shareText(points[i].v), rows: [] }),
        key: '',
      };
    }
    if (band.kind === 'lines') {
      const scale = scaleOf(h, Math.max(0, ...band.lines.flatMap(({ points }) => points.map(({ v }) => known(v)))), band.label, frame);
      const kinds = band.lines.map(({ kind }) => kind);
      const svg = band.lines
        .map(({ name: own, points }, k) => {
          const { line, dots } = lineOf(points, scale.y, mark);
          return `<g data-layer="${esc(own)}"${mark} class="${kinds[k]}"><path data-line d="${line}"/>${dots}</g>`;
        })
        .join('');
      return {
        scale,
        svg: `${scale.lines}${svg}`,
        dots: (i: number) => band.lines.flatMap(({ points }, k) => { const v = points[i].v; return v === 'n/a' ? [] : [{ y: scale.y(v), kind: kinds[k] }]; }),
        group: (i: number): Group => ({ title: band.title, rows: band.lines.map(({ name: own, points }, k): Row => [own, orNa(points[i].v, band.format), kinds[k]]) }),
        key: band.lines.map(({ name: own }, k) => `<span><i class="${kinds[k]}"></i>${esc(own)}</span>`).join(''),
      };
    }
    const { series, points } = band.chart;
    const width = Math.min(slot * 0.7, COLUMN_MAX);
    const stacked = points.map(({ values }) => values.reduce<number>((sum, v) => sum + known(v), 0));
    const scale = scaleOf(h, Math.max(0, ...stacked), band.label, frame);
    const kinds = series.map(({ name: own }, k) => band.colours?.[k] ?? kindOf(k, own));
    const layers = series
      .map(({ name: own }, k) => {
        const blocks = points.flatMap(({ values }, i) => {
          const v = values[k];
          if (v === 'n/a' || v <= 0) return [];
          const below = values.slice(0, k).reduce<number>((sum, lower) => sum + known(lower), 0);
          const [high, low] = [scale.y(below + v), scale.y(below)];
          return [`<rect x="${at(centre(i) - width / 2)}" y="${high}" width="${at(width)}" height="${at(low - high)}"/>`];
        });
        return `<g data-layer="${esc(own)}"${mark} class="${kinds[k]}">${blocks.join('')}</g>`;
      })
      .join('');
    const markers = points
      .map(({ key, total }, i) => `<path data-column${mark} data-key="${key}" data-t="${times[i]}" data-v="${total === 'n/a' ? total : valueText(total)}" d="M${centre(i)} ${scale.y(stacked[i])} L${centre(i)} ${scale.y(stacked[i])}"/>`)
      .join('');
    return {
      scale,
      svg: `${scale.lines}${layers}${markers}`,
      dots: () => [],
      group: (i: number): Group => ({
        title: band.title,
        total: orNa(points[i].total, band.format),
        rows: series.flatMap(({ short }, k): Row[] => (points[i].values[k] === 'n/a' || (points[i].values[k] as number) > 0 ? [[short, orNa(points[i].values[k], band.format), kinds[k]]] : [])),
      }),
      key: series.map(({ name: own, short, provider }, k) => `<span title="${esc(own)}"><i class="${kinds[k]}"></i>${esc(provider ? `${provider} ${short}` : short)}</span>`).join(''),
    };
  });

  const unit = days ? 'day' : 'month';
  const pin = pinned !== null && keys.includes(pinned) ? pinned : null;
  const hover = hovers(
    height,
    keys.map((key, i) => ({
      t: times[i],
      x: centre(i),
      dots: drawn.flatMap((band) => band.dots(i)),
      head: days ? formatDayMonth(key) : formatMonthYear(key),
      rows: [],
      groups: drawn.map((band) => band.group(i)),
      mark: key === pin ? `pinned · Esc or click the ${unit} again` : undefined,
    })),
  );
  const every = Math.ceil(keys.length / 5);
  const marks = keys.flatMap((key, i) => (i % every === 0 ? [{ t: times[i], x: centre(i), label: days ? formatDayShort(key) : formatMonthShort(key) }] : []));
  const names = multi ? bands.map(({ title }, b) => `<span data-band-name="${esc(bands[b].name)}" style="top:${cssPercent((frames[b].top - NAME_ROW) / height)}">${esc(title)}</span>`).join('') : '';
  const stacks = bands.some(({ kind }) => kind === 'stack');
  const keyRows = drawn.map(({ key }) => key).filter(Boolean).map((key) => `<div class="row key muted">${key}</div>`).join('');
  const body =
    plot(name, `${svgOf(`range-${name}`, height, ` height="${height}"${stacks ? ' data-stacked' : ''}${pin === null ? '' : ` data-pinned="${pin}"`}`)}${drawn.map(({ svg }) => svg).join('')}${hover.crosses}</svg>`, drawn.map(({ scale }) => scale.labels).join('') + names) +
    timesRow(marks) +
    readout(
      hover.boxes,
      `Point at the chart, or focus it and use ← and →, to read a ${unit}; click it or press Enter to pin it.`,
      multi ? '' : ' single',
      pin === null || !breakdown ? '' : `<div data-part="breakdown" data-day="${pin}">${breakdown}</div>`,
    ) +
    keyRows;
  return multi ? `<div class="bands">${body}</div>` : body;
}

// A slice of a donut: its full name, its value (no slice when it is n/a or 0) and the class of its
// colour.
export type Slice = { name: string; value: Num; kind: string };

// The radius of a donut's ring in its viewBox, 36 wide: the ring is then 100 long, so that a
// slice's share in percent is the length of its arc.
const DONUT_RADIUS = 15.9155;

// A donut (`donut-<name>`, named `label`) of `slices`: each with a value an arc of its share of
// their sum, in their order clockwise from the top, in the colour of its class (`data-slice`, by
// its name). '' when none has a value.
export function donut(name: string, label: string, slices: Slice[]): string {
  const values = slices.map(({ value }) => (value === 'n/a' || value <= 0 ? 0 : value));
  const total = values.reduce((sum, v) => sum + v, 0);
  if (total === 0) return '';
  let start = 0;
  const arcs = slices.flatMap(({ name: own, kind }, i) => {
    if (values[i] === 0) return [];
    const share = (values[i] / total) * 100;
    // a circle's stroke starts at the right, so the arc is set back a quarter to start at the top
    const arc = `<circle data-slice="${esc(own)}" class="${kind}" cx="18" cy="18" r="${DONUT_RADIUS}" stroke-dasharray="${valueText(share)} ${valueText(100 - share)}" stroke-dashoffset="${valueText(25 - start)}"/>`;
    start += share;
    return [arc];
  });
  return `<svg data-chart="donut-${name}" class="donut" viewBox="0 0 36 36" role="img" aria-label="${esc(label)}">${arcs.join('')}</svg>`;
}

// The class of the colour of a repo series at `place` on a range tab's chart (RepoChart's
// `place`), the grey of `others` for null, a repo with no place of its own.
export const placeKind = (place: number | null) => (place === null ? 'k-others' : kindOf(place));

// The donut by repo of a pinned day or month (`donut-repo`, named `label`) and its legend
// (`data-part="legend"`), of `repos`, most first, `others` last: each in the colour of its place
// on the tab's chart, whose repo series are `series`, a repo none of them is in, or `others`, in
// the grey of `others`; each a slice of its `value` and an entry of the legend (`data-name`) with
// its mark (`data-mark`), short name and `amount`. Each entry but `others` presses `pick:<name>`
// to pick its repo; the picked one is `picked` when it is a repo of the donut, else the first,
// and is pressed. In the answer, `picked`: the repo picked, null when the donut has none but
// `others`, and `kind`: the class of its colour.
export function repoDonut(label: string, repos: { name: string; short: string; value: Num; amount: string }[], series: RepoChart['series'], picked: string | null) {
  const kinds = repos.map(({ name }) => placeKind(series.find((one) => one.name === name)?.place ?? null));
  const named = repos.filter(({ name }) => name !== 'others').map(({ name }) => name);
  const chosen = picked !== null && named.includes(picked) ? picked : (named[0] ?? null);
  const entries = repos.map(({ name, short, amount }, i) => {
    const inner = `<i data-mark class="${kinds[i]}"></i><span>${esc(short)}</span> <span class="num">${esc(amount)}</span>`;
    return name === 'others'
      ? `<span data-name="others" class="entry">${inner}</span>`
      : `<button data-name="${esc(name)}" data-press="${esc(`pick:${encodeURIComponent(name)}`)}" aria-pressed="${name === chosen}" class="entry" title="${esc(name)}">${inner}</button>`;
  });
  const ring = donut('repo', label, repos.map(({ name, value }, i) => ({ name, value, kind: kinds[i] })));
  const kind = kinds[repos.findIndex(({ name }) => name === chosen)] ?? 'k-others';
  return { html: `<div class="donut-row">${ring}<div data-part="legend" class="legend">${entries.join('')}</div></div>`, picked: chosen, kind };
}

// The breakdown by repo of a pinned day or month of a count, `repos` most first, `others` last:
// the paragraph `nothing` (`data-part="nothing"`) when it has no repo; else their donut by their
// `value` (repoDonut, named `label`, its legend writing each value as a count), `picked` the repo
// picked in it, then the picked repo's `line` (`data-part="picked-line"`, markup) over a column
// (`data-part=<part>`) per one of its `columns`, most first (equal ones in their order), each with
// its count (`data-figure=<part>-<figure>`), a bar (`<part>-bar`) as tall as its count is of the
// most, in the repo's colour, and its name (`<part>-name`).
export function repoColumns<Repo extends { name: string; short: string }>(
  repos: Repo[],
  { label, nothing, part, figure, value, line, columns }: { label: string; nothing: string; part: string; figure: string; value: (repo: Repo) => number; line: (repo: Repo) => string; columns: (repo: Repo) => { name: string; count: number }[] },
  series: RepoChart['series'],
  picked: string | null,
): string {
  if (repos.length === 0) return `<p data-part="nothing" class="muted">${esc(nothing)}</p>`;
  const ring = repoDonut(
    label,
    repos.map((repo) => ({ name: repo.name, short: repo.short, value: value(repo), amount: formatCount(value(repo)) })),
    series,
    picked,
  );
  const repo = repos.find(({ name }) => name === ring.picked);
  if (!repo) return ring.html;
  const ranked = [...columns(repo)].sort((a, b) => b.count - a.count);
  const most = ranked[0]?.count ?? 0;
  const drawn = ranked.map(
    ({ name, count }) =>
      `<div data-part="${part}" class="column" title="${esc(name)}">${num(`${part}-${figure}`, formatCount(count))}` +
      `<span class="track"><i data-part="${part}-bar" class="${ring.kind}" style="height:${+((count / most) * 100).toFixed(1)}%"></i></span>` +
      `<span data-part="${part}-name" class="muted">${esc(name)}</span></div>`,
  );
  return `${ring.html}<div data-part="picked-line" title="${esc(repo.name)}">${line(repo)}</div><div data-part="${part}s" class="columns">${drawn.join('')}</div>`;
}

// The bars of the sub-agents `agents`, in their order, each on its own line of one time axis that
// spans them all: from its start to its end, in the colour of its kind (`kind-<k>`, k from
// `kinds`), under its label: its name, kind, model and cost; with `status`, its name, status and
// cost; with `depth`, set in by its depth under the main agent (`data-depth`). One whose start or
// end is not known has its label and no bar.
export function agentBars(agents: (SubAgentView & { status?: string; depth?: number })[], kinds: Map<string, number>, opts: { status?: boolean; depth?: boolean } = {}): string {
  const times = agents.flatMap(({ startMs, endMs }) => (startMs === 'n/a' || endMs === 'n/a' ? [] : [startMs, endMs]));
  const x = timeScale(times);
  const drawn = agents.map(({ name, kind, model, startMs, endMs, cost, status, depth }) => {
    const bar = startMs === 'n/a' || endMs === 'n/a' ? '' : `<rect x="${x(startMs)}" y="1" width="${Math.max(1, at(x(endMs) - x(startMs)))}" height="${AGENT_HEIGHT - 2}" rx="2"/>`;
    const label = opts.status ? [name, status ?? 'n/a'] : [name, kind, model];
    const nested = opts.depth ? ` data-depth="${depth}" style="--depth:${depth}"` : '';
    return (
      `<div data-agent data-kind="${esc(kind)}" data-start="${startMs}" data-end="${endMs}" data-cost="${cost === 'n/a' ? cost : valueText(cost)}"${nested} class="agent kind-${kinds.get(kind)}">` +
      `<div class="row label"><i></i><span class="grow">${label.map(esc).join(' · ')}</span> · <span class="num">${formatCost(cost)}</span></div>` +
      `${svgOf('subagents', AGENT_HEIGHT)}${bar}</svg></div>`
    );
  });
  return `${drawn.join('')}${times.length > 0 ? axis(times) : ''}`;
}

// A Trace lane (`lane-<lane>`) on the time axis from `startMs` to `endMs`: a bar of each of its
// spans (`data-span`, with its start and end).
export function laneChart(lane: string, spans: [number, number][], startMs: number, endMs: number): string {
  const x = timeScale([startMs, endMs]);
  const bars = spans.map(([start, end]) => `<rect data-span data-start="${start}" data-end="${end}" x="${x(start)}" y="1" width="${Math.max(1, at(x(end) - x(start)))}" height="${LANE_HEIGHT - 2}" rx="2"/>`);
  return `${svgOf(`lane-${lane}`, LANE_HEIGHT)}${bars.join('')}</svg>`;
}

// The times of day under the Trace lanes, on their axis from `startMs` to `endMs`.
export const laneTimes = (startMs: number, endMs: number) => clockMarks([startMs, endMs], timeScale([startMs, endMs]));
