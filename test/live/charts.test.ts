// The session chart of the session screen (src/live/charts.ts `sessionChart`): one plot of four
// bands on one axis of model calls, Context, Output, Cost per call and Cost so far; what each band
// draws, a bar of several calls drawn at its average per call, the values it cannot read left
// undrawn, its headline, key and notes. Drawn from the real worker's session answer over session
// files under a temporary home (test/helpers/live.ts), and read through the markup's conventions
// (test/helpers/markup.ts, test/helpers/session-chart.ts). And the hint of a range tab's chart
// over time (`daysChart`), which says how to read and pin a day.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatCost } from '../../src/core/format.js';
import { daysChart, placeKind, sessionChart, usdLabel } from '../../src/live/charts.ts';
import type { SessionView } from '../../src/protocol.ts';
import { at, ompView, type OmpCall } from '../helpers/live.ts';
import { attr, figure, parts, text, textOutsideFigures } from '../helpers/markup.ts';
import { bandNames, barsOf, boxText, claudeView, keyText, numbers, svgOf } from '../helpers/session-chart.ts';

test('a session without a model call draws no chart', async () => {
  const session: SessionView = await ompView({ calls: [] });

  assert.equal(sessionChart(session), '');
});

test('Four bands on one axis of model calls', async () => {
  const session = await ompView({
    calls: ['10:00', '10:01', '10:02'].map((hhmm, i) => ({ at: at(hhmm), read: 1000 * i, uncached: 100, output: 10, cost: 0.1 })),
  });

  const chart = sessionChart(session);
  assert.deepEqual(bandNames(chart), ['Input tokens (context)', 'Output tokens', 'Cost per call', 'Cost so far']);
  assert.equal(parts(chart, 'data-chart').length, 1);
  const bars = barsOf(chart);
  assert.equal(bars.length, 3);
  // every band draws a bar's value at the bar's place: the slots are equal, in the calls' order
  const places = bars.map((bar) => [...new Set(parts(bar, 'x').map((rect) => attr(rect, 'x')))]);
  for (const place of places) assert.equal(place.length, 1);
  const lefts = places.map(([left]) => Number(left));
  assert.ok(lefts[0] < lefts[1] && lefts[1] < lefts[2]);
  assert.ok(Math.abs(lefts[1] - lefts[0] - (lefts[2] - lefts[1])) < 0.2);
  // the bands' bars have a rect each: the three kinds of prompt tokens, the output and the cost
  assert.deepEqual(
    parts(bars[0], 'class').map((rect) => attr(rect, 'class')),
    ['k-read', 'k-write', 'k-uncached', 'k-output', 'k-cost'],
  );
  // and the own turns' line has a point at each bar
  const [own] = parts(svgOf(chart), 'data-layer', 'own');
  assert.equal(parts(own, 'data-v').length, 3);
});

test('Context band stacks the prompt tokens by cache', async () => {
  const session = await ompView({
    calls: [
      { at: at('10:00'), read: 0, write: 40_000, uncached: 10_000, output: 300 },
      { at: at('10:01'), read: 40_000, write: 10_000, uncached: 0, output: 500 },
      { at: at('10:02'), read: 50_000, write: 0, uncached: 0, output: 200 },
    ],
  });

  const chart = sessionChart(session);
  const bars = barsOf(chart);
  assert.deepEqual(
    bars.map((bar) => ['data-read', 'data-write', 'data-uncached'].map((name) => Number(attr(bar, name)))),
    [
      [0, 40_000, 10_000],
      [40_000, 10_000, 0],
      [50_000, 0, 0],
    ],
  );
  // the stack of each bar: read from the cache at the bottom, then written to it, then not cached
  for (const bar of bars) assert.deepEqual(parts(bar, 'class').map((rect) => attr(rect, 'class')).slice(0, 3), ['k-read', 'k-write', 'k-uncached']);
  // the band draws no line of the context, and no output tokens: the output of each bar is
  // under its prompt tokens, in a band of its own
  assert.doesNotMatch(svgOf(chart), /<polyline/);
  for (const bar of bars) {
    const [read, write, uncached, output] = parts(bar, 'class');
    const promptBottom = Math.max(...[read, write, uncached].map((rect) => Number(attr(rect, 'y')) + Number(attr(rect, 'height'))));
    assert.ok(Number(attr(output, 'y')) > promptBottom, `the output at ${attr(output, 'y')} is not under the prompt tokens, which end at ${promptBottom}`);
  }
});

test('Compaction before the first bar at or after it', async () => {
  const session = await ompView({
    now: at('13:00'),
    calls: [
      { at: at('12:30'), uncached: 880_000, output: 10, context: 880_000 },
      { at: at('12:50'), uncached: 221_000, output: 10, context: 221_000 },
    ],
    compactions: [{ at: at('12:40'), before: 880_000, after: 221_000 }],
  });

  const chart = sessionChart(session);
  const marks = parts(chart, 'data-mark');
  assert.equal(marks.length, 1);
  assert.equal(Number(attr(marks[0], 'data-t')), at('12:40'));
  assert.equal(attr(marks[0], 'data-before'), '880000');
  assert.equal(attr(marks[0], 'data-after'), '221000');
  // the line is between the two bars: at the left edge of the second one's slot, 180 of 360
  assert.equal(Number(attr(marks[0], 'x1')), 180);
  assert.match(text(chart), /compacted 12:40 880k → 221k/);
});

test('Compaction after the last bar', async () => {
  const session = await ompView({
    now: at('13:00'),
    calls: [
      { at: at('12:30'), uncached: 880_000, output: 10, context: 880_000 },
      { at: at('12:35'), uncached: 221_000, output: 10, context: 221_000 },
    ],
    compactions: [{ at: at('12:50'), before: 880_000, after: 221_000 }],
  });

  const marks = parts(sessionChart(session), 'data-mark');
  assert.equal(marks.length, 1);
  assert.equal(Number(attr(marks[0], 'x1')), 360);
});

test('Box groups input tokens, output tokens and cost', async () => {
  const session = await ompView({
    calls: [
      { at: at('10:00'), read: 40_000, write: 10_000, uncached: 500, output: 10, cost: 0.2, context: 50_500 },
      { at: at('10:01'), read: 41_000, write: 0, uncached: 500, output: 20, cost: 0.1, context: 41_500 },
    ],
  });

  const chart = sessionChart(session);
  // the input tokens in all, then the three kinds of them with their share of it, then the context
  assert.equal(
    boxText(chart, 0),
    '10:00 Input tokens 50,500 read from cache 40,000 · 79% written to cache 10,000 · 20% not cached 500 · 1% context 5% · 50,500 tokens Output tokens 10 Cost this call $0.20 own turns so far $0.20 sub-agents so far $0.00 total so far $0.20',
  );
  assert.match(boxText(chart, 1), /Input tokens 41,500 read from cache 41,000 · 99% written to cache 0 · 0% not cached 500 · 1% context 4% · 41,500 tokens Output tokens 20 Cost this call \$0\.10/);
});

test('Boxes in a readout under the chart', async () => {
  const session = await ompView({ calls: [0, 1, 2].map((i) => ({ at: at(`10:0${i}`), uncached: 1000, output: 10, cost: 0.1 })) });

  const chart = sessionChart(session);
  const [plot] = parts(chart, 'data-part', 'plot');
  const [readout] = parts(chart, 'data-part', 'readout');
  assert.equal(parts(plot, 'data-box').length, 0);
  assert.equal(parts(readout, 'data-box').length, 3);
  // under the times and what a bar is, over the key
  const places = ['data-part="times"', 'data-part="bar-note"', 'data-part="readout"', 'class="row key muted"'].map((mark) => chart.indexOf(mark));
  assert.deepEqual(places, [...places].sort((a, b) => a - b));
  assert.ok(places.every((place) => place >= 0));
  assert.match(text(parts(readout, 'data-part', 'readout-hint')[0]), /^Point at a bar/);
});

test('Bar without a logged context', async () => {
  const session = await ompView({
    calls: [
      { at: at('10:00'), read: 40_000, write: 10_000, uncached: 500, output: 10, context: 50_500 },
      { at: at('10:05'), read: 40_000, write: 10_000, uncached: 500, output: 10 },
    ],
  });

  const chart = sessionChart(session);
  assert.equal(barsOf(chart).length, 2);
  assert.equal(Number(attr(barsOf(chart)[1], 'data-read')), 40_000);
  assert.match(boxText(chart, 1), /context n\/a/);
  assert.match(boxText(chart, 0), /context 5% · 50,500 tokens/);
});

test('Output band on a scale of its own', async () => {
  const session = await ompView({
    calls: [
      { at: at('10:00'), read: 0, write: 40_000, uncached: 10_000, output: 300 },
      { at: at('10:01'), read: 40_000, write: 10_000, uncached: 0, output: 500 },
      { at: at('10:02'), read: 50_000, write: 0, uncached: 0, output: 200 },
    ],
  });

  const chart = sessionChart(session);
  assert.deepEqual(numbers(barsOf(chart), 'data-output'), [300, 500, 200]);
  // the output tokens are not drawn over the prompt tokens: no line of them, and each bar's output
  // under its prompt tokens
  assert.doesNotMatch(svgOf(chart), /<polyline/);
  assert.equal(parts(svgOf(chart), 'class', 'k-output').filter((element) => element.startsWith('<rect')).length, 3);
});

test('Grouped calls drawn at their average per call', async () => {
  const calls = Array.from({ length: 400 }, (_, i) => ({ at: at('10:00') + i * 1000, read: i % 4 === 3 ? 1001 : 1000, output: 10 }));
  const session = await ompView({ calls });

  const chart = sessionChart(session, 100);
  const bars = barsOf(chart);
  assert.equal(bars.length, 100);
  assert.deepEqual(new Set(numbers(bars, 'data-calls')), new Set([4]));
  assert.deepEqual(new Set(numbers(bars, 'data-read')), new Set([1000]));
  assert.deepEqual(new Set(numbers(bars, 'data-output')), new Set([10]));
  assert.match(text(parts(chart, 'data-part', 'bar-note')[0]), /^each bar averages 4 model calls, in order$/);
});

test('Span of grouped calls from the bar before', async () => {
  const calls = Array.from({ length: 400 }, (_, i) => ({ at: at('10:00') + i * 60_000, read: 1000, output: 10 }));
  const session = await ompView({ calls });

  const chart = sessionChart(session, 100);
  assert.match(boxText(chart, 0), /^4 calls up to 10:03 · average per call /u);
  assert.match(boxText(chart, 1), /^4 calls between 10:03 and 10:07 · average per call /u);
  assert.match(boxText(chart, 1), /Input tokens 1,000 read from cache 1,000 · 100% written to cache 0 · 0% not cached 0 · 0% context at the last call n\/a Output tokens 10 /);
});

test('Cost per call band', async () => {
  const session = await ompView({
    calls: [0.1, 0.2, 0.4].map((cost, i) => ({ at: at(`10:0${i}`), uncached: 1000, output: 10, cost })),
  });

  const chart = sessionChart(session);
  assert.deepEqual(numbers(barsOf(chart), 'data-cost'), [0.1, 0.2, 0.4]);
});

test('Cost so far ends at the totals', async () => {
  const session = await ompView({
    calls: [
      { at: at('10:00'), uncached: 1000, output: 10, cost: 1 },
      { at: at('10:30'), uncached: 1000, output: 10, cost: 2 },
    ],
  });
  // the sub-agent had spent $0.50 by 10:20 and $2.00 by 10:40, after the last bar
  const sub = [
    { t: at('10:20'), v: 0.5 },
    { t: at('10:40'), v: 2 },
  ];

  const chart = sessionChart({ ...session, cost: { ...session.cost!, sub } });
  const [own] = parts(svgOf(chart), 'data-layer', 'own');
  const [subLayer] = parts(svgOf(chart), 'data-layer', 'sub');
  assert.deepEqual(numbers(parts(own, 'data-v'), 'data-v'), [1, 3]);
  assert.deepEqual(numbers(parts(subLayer, 'data-v'), 'data-v'), [0, 2]);
  assert.match(keyText(chart), /own turns \$3\.00 sub-agents \$2\.00/);
});

test('Cost per call averaged, cost so far not', async () => {
  const calls = Array.from({ length: 400 }, (_, i) => ({ at: at('10:00') + i * 1000, uncached: 100, output: 10, cost: 0.01 }));
  const session = await ompView({ calls });

  const chart = sessionChart(session, 100);
  const bars = barsOf(chart);
  assert.equal(bars.length, 100);
  assert.deepEqual(new Set(numbers(bars, 'data-cost')), new Set([0.01]));
  const [own] = parts(svgOf(chart), 'data-layer', 'own');
  const spent = numbers(parts(own, 'data-v'), 'data-v');
  assert.equal(spent[0], 0.04);
  assert.equal(spent.at(-1), 4);
});

test('Claude Code session draws no cost band', async () => {
  const session = await claudeView([0, 1, 2].map((i) => ({ at: at(`10:0${i}`), read: 1000, uncached: 100, output: 10 })));

  const chart = sessionChart(session);
  assert.deepEqual(bandNames(chart), ['Input tokens (context)', 'Output tokens']);
  assert.equal(parts(svgOf(chart), 'data-layer').length, 0);
  assert.equal(parts(chart, 'data-box').length, 3);
  for (let i = 0; i < 3; i++) assert.match(boxText(chart, i), /this call n\/a/);
});

test('Bar without a logged cost', async () => {
  const session = await ompView({ calls: [0, 1, 2].map((i) => ({ at: at(`10:0${i}`), uncached: 1000, output: 10, cost: 0.1 })) });
  const points = session.tokens!.points.map((point, i) => (i === 1 ? { ...point, cost: null } : point));

  const chart = sessionChart({ ...session, tokens: { ...session.tokens!, points } });
  const bars = barsOf(chart);
  assert.deepEqual(
    bars.map((bar) => attr(bar, 'data-cost')),
    ['0.1', undefined, '0.1'],
  );
  assert.deepEqual(
    bars.map((bar) => parts(bar, 'class').some((rect) => attr(rect, 'class') === 'k-cost')),
    [true, false, true],
  );
  assert.match(boxText(chart, 1), /this call n\/a/);
});

test("Cost so far without the sub-agents' series", async () => {
  const session = await ompView({ calls: [0, 1].map((i) => ({ at: at(`10:0${i}`), uncached: 1000, output: 10, cost: 0.1 })) });

  const chart = sessionChart({ ...session, cost: { ...session.cost!, sub: 'n/a' } });
  assert.equal(parts(svgOf(chart), 'data-layer', 'own').length, 1);
  assert.equal(parts(svgOf(chart), 'data-layer', 'sub').length, 0);
  assert.match(keyText(chart), /own turns/);
  assert.doesNotMatch(keyText(chart), /sub-agents/);
  assert.match(boxText(chart, 0), /sub-agents so far n\/a total so far n\/a$/);
});

test('Headline of the session chart', async () => {
  // compacted twice, once from 880,000 tokens, the highest the context was
  const contexts = [500_000, 400_000, 620_000];
  const session = await ompView({
    autocompacts: true,
    calls: contexts.map((context, i) => ({ at: at(`10:${i}0`), uncached: context, output: 10, context })),
    compactions: [
      { at: at('10:05'), before: 880_000, after: 200_000 },
      { at: at('10:15'), before: 700_000, after: 150_000 },
    ],
  });

  const chart = sessionChart(session);
  assert.equal(figure(chart, 'latest'), '62%');
  assert.match(text(chart), /62% peak 88% · 2 compactions · 230k left/);
  // 62% is in the colour of its level
  assert.match(attr(parts(chart, 'data-figure', 'latest')[0], 'class') ?? '', /\blvl-(ok|warning|hot|critical)\b/);
});

test('Title and key of the session chart', async () => {
  const session = await ompView({
    calls: [
      { at: at('10:00'), read: 0, write: 40_000, uncached: 10_000, output: 300, cost: 0.1 },
      { at: at('10:01'), read: 40_000, write: 10_000, uncached: 0, output: 500, cost: 0.2 },
      { at: at('10:02'), read: 50_000, write: 0, uncached: 0, output: 200, cost: 0.4 },
    ],
  });

  const chart = sessionChart(session);
  assert.match(text(parts(chart, 'class', 'row')[0]), /^Context, tokens and cost cache hit 60%$/);
  assert.equal(attr(parts(chart, 'data-part', 'plot')[0], 'aria-label'), 'Context, tokens and cost');
  assert.equal(keyText(chart), 'Input tokens read from cache written to cache not cached Output tokens Cost per call own turns $0.70');
});

// Five omp model calls at 10:00 to 10:04, which read `reads[i]` tokens from the prompt cache and
// wrote `writes[i]`, at the cost `writeCosts[i]` of that write.
const fiveOmpCalls = (reads: number[], writes: number[], writeCosts: number[]): OmpCall[] =>
  reads.map((read, i) => ({ at: at(`10:0${i}`), read, write: writes[i], uncached: 100, output: 10, cost: writeCosts[i] + 0.01, writeCost: writeCosts[i] }));

test('Cold start of an omp session', async () => {
  const session = await ompView({ calls: fiveOmpCalls([0, 1000, 1000, 0, 1000], [1000, 0, 0, 600_000, 0], [0.01, 0, 0, 2.25, 0]) });

  const [note] = parts(sessionChart(session), 'data-part', 'cold-note');
  assert.equal(text(note), '1 cold start · 600k written again · $2.25');
  // its numbers are figures, in the figures' font
  assert.equal(textOutsideFigures(note), 'cold start · written again ·');
});

test('Session without a cold start', async () => {
  const session = await ompView({ calls: fiveOmpCalls([0, 1000, 1000, 1000, 1000], [1000, 0, 0, 0, 0], [0.01, 0, 0, 0, 0]) });

  const chart = sessionChart(session);
  assert.equal(barsOf(chart).length, 5);
  assert.equal(parts(chart, 'data-part', 'cold-note').length, 0);
});

test('Cold starts of a Claude Code session', async () => {
  const reads = [1000, 1000, 0, 1000, 0];
  const writes = [0, 0, 200_000, 0, 300_000];
  const session = await claudeView(reads.map((read, i) => ({ at: at(`10:0${i}`), read, write: writes[i], uncached: 100, output: 10 })));

  const [note] = parts(sessionChart(session), 'data-part', 'cold-note');
  assert.equal(text(note), '2 cold starts · 500k written again · n/a');
});

// A range tab's chart over a Week, which none of its points shown: its readout says how to read a
// day and how to pin one.
test("The readout's hint says how to pin a day", () => {
  const keys = ['23', '24', '25', '26', '27', '28', '29'].map((day) => `2026-11-${day}`);
  const chart = { series: [{ name: 'api', short: 'api', provider: null }], points: keys.map((key) => ({ key, total: 1, values: [1] })) };

  const html = daysChart('cost', [{ kind: 'stack', name: 'cost', title: 'Cost', chart, format: formatCost, label: usdLabel }]);

  const [readout] = parts(html, 'data-part', 'readout');
  assert.equal(text(parts(readout, 'data-part', 'readout-hint')[0]), 'Point at the chart, or focus it and use ← and →, to read a day; click it or press Enter to pin it.');
});

test("A repo's colour is that of its place on the tab's chart, the others' grey", () => {
  assert.deepEqual([0, 1, 5].map((place) => placeKind(place)), ['k-s1', 'k-s2', 'k-s6']);
  assert.equal(placeKind(null), 'k-others');
});
