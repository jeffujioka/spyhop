// The values on the axes of the live panel's charts (src/live/charts.ts): faint lines at zero, one
// and two round steps of the burn rate chart's scale and of each band of the session chart's, those
// at one and two steps labelled inside the chart at its left, and the times of day under the burn
// rate chart at round marks, or under every n-th bar of the session chart. Drawn from the real
// worker's fleet and session answers over omp session files under a temporary home
// (test/helpers/live.ts), and read through the markup's conventions (test/helpers/markup.ts,
// test/helpers/session-chart.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatCostPerHour } from '../../src/core/format.js';
import { sessionChart } from '../../src/live/charts.ts';
import { MINUTE } from '../core/helpers/entries.ts';
import { NOW } from '../helpers/agent-cards.ts';
import { at, burnOf, ompView, spent } from '../helpers/live.ts';
import { attr, parts, text } from '../helpers/markup.ts';
import { bandLabels, bandLines, barsOf, claudeView, keyText } from '../helpers/session-chart.ts';

// The values of a chart's faint lines, the texts of its labels, which sit in its plot, laid over
// it, and the texts of its times with each time's epoch ms and its place from the left, a percent.
function axesOf(chart: string) {
  const [plot] = parts(chart, 'data-part', 'plot');
  const [svg] = parts(plot, 'data-chart');
  const [times] = parts(chart, 'data-part', 'times');
  return {
    lines: parts(svg, 'data-scale').map((line) => Number(attr(line, 'data-scale'))),
    labels: parts(plot, 'data-label').map((label) => [Number(attr(label, 'data-label')), text(label)]),
    times: parts(times, 'data-time').map((time) => ({ text: text(time), t: Number(attr(time, 'data-time')), left: Number(/left:([\d.]+)%/.exec(attr(time, 'style')!)![1]) })),
  };
}

test('Round scale of the burn rate chart', async () => {
  // 7.30 USD per hour over the last 10 minutes
  const { answer, burn } = await burnOf([{ title: 'a', calls: [spent(7.3 / 6, NOW - 5 * MINUTE)] }]);

  const { layers } = answer.burn;
  assert.notEqual(layers, 'n/a');
  if (layers === 'n/a') return;
  const highest = Math.max(...layers[0].values.map((_, i) => layers.reduce((sum, { values }) => sum + values[i], 0)));
  assert.equal(formatCostPerHour(highest), '$7.30/h');
  const { lines, labels } = axesOf(burn);
  assert.deepEqual(lines, [0, 5, 10]);
  assert.deepEqual(labels, [
    [5, '$5.00/h'],
    [10, '$10.00/h'],
  ]);
});

test("Context band's scale fits its highest bar", async () => {
  // 110,000 prompt tokens in the highest bar, on a window of 1,000,000: 11%
  const session = await ompView({
    calls: [
      { at: at('10:00'), read: 20_000, write: 10_000, uncached: 1000, output: 10, context: 31_000 },
      { at: at('10:01'), read: 100_000, write: 9000, uncached: 1000, output: 10, context: 110_000 },
    ],
  });

  const chart = sessionChart(session);
  assert.deepEqual(bandLines(chart, 'context'), [0, 100_000, 200_000]);
  assert.deepEqual(bandLabels(chart, 'context'), [
    [100_000, '100k · 10%'],
    [200_000, '200k · 20%'],
  ]);
  assert.equal(parts(chart, 'data-ref').length, 0);
  assert.doesNotMatch(keyText(chart), /75%|90%/);
});

test("Context band draws the window's lines it reaches", async () => {
  const session = await ompView({
    calls: [
      { at: at('10:00'), read: 700_000, write: 90_000, uncached: 10_000, output: 10, context: 800_000 },
      { at: at('10:01'), read: 700_000, write: 90_000, uncached: 10_000, output: 10, context: 800_000 },
    ],
  });

  const chart = sessionChart(session);
  assert.deepEqual(bandLines(chart, 'context'), [0, 500_000, 1_000_000]);
  assert.deepEqual(bandLabels(chart, 'context'), [
    [500_000, '500k · 50%'],
    [1_000_000, '1M · 100%'],
  ]);
  assert.equal(parts(chart, 'data-ref', '0.75').length, 1);
  assert.equal(parts(chart, 'data-ref', '0.9').length, 1);
  assert.match(keyText(chart), /75% 90%$/);
});

test('Key names only the window lines the scale reaches', async () => {
  // a window of 128,000 tokens and a highest bar of 90,000: the scale tops at 100,000, which
  // reaches the 75% line (96,000) and not the 90% one (115,200)
  const session = await ompView({
    calls: [
      { at: at('10:00'), read: 80_000, write: 9000, uncached: 1000, output: 10, context: 90_000 },
      { at: at('10:01'), read: 80_000, write: 9000, uncached: 1000, output: 10, context: 90_000 },
    ],
  });

  const chart = sessionChart({ ...session, context: { ...session.context!, window: 128_000 } });
  assert.deepEqual(
    parts(chart, 'data-ref').map((line) => attr(line, 'data-ref')),
    ['0.75'],
  );
  assert.match(keyText(chart), /75%$/);
  assert.doesNotMatch(keyText(chart), /90%/);
});

test("Context band's scale without a window", async () => {
  const session = await claudeView([
    { at: at('10:00'), uncached: 100_000, output: 10 },
    { at: at('10:10'), uncached: 181_586, output: 10 },
  ]);

  const chart = sessionChart(session);
  assert.deepEqual(bandLines(chart, 'context'), [0, 100_000, 200_000]);
  assert.deepEqual(bandLabels(chart, 'context'), [
    [100_000, '100k'],
    [200_000, '200k'],
  ]);
  assert.equal(parts(chart, 'data-ref').length, 0);
});

test('Times under the session chart', async () => {
  // 12 calls a minute apart: the times are under the 1st, 4th, 7th and 10th bars, at most five
  const session = await ompView({ calls: Array.from({ length: 12 }, (_, i) => ({ at: at('10:00') + i * MINUTE, uncached: 1000, output: 10 })) });

  const chart = sessionChart(session);
  const { times } = axesOf(chart);
  assert.deepEqual(
    times.map(({ text }) => text),
    ['10:00', '10:03', '10:06', '10:09'],
  );
  assert.equal(text(parts(chart, 'data-part', 'bar-note')[0]), 'one bar per model call, in order');
  // each under its bar's middle
  const bars = barsOf(chart);
  times.forEach(({ left }, i) => {
    const [rect] = parts(bars[i * 3], 'x');
    const centre = Number(attr(rect, 'x')) + Number(attr(rect, 'width')) / 2;
    assert.ok(Math.abs(left - (centre / 360) * 100) < 0.01, `${left}% under its bar`);
  });
});

test('Cost labels under a cent', async () => {
  // $0.004 spent in all, $0.003 by the dearer call: a step of $0.002
  const session = await ompView({
    calls: [
      { at: at('10:00'), uncached: 1000, output: 10, cost: 0.001 },
      { at: at('10:01'), uncached: 1000, output: 10, cost: 0.003 },
    ],
  });

  const chart = sessionChart(session);
  for (const band of ['call', 'total']) {
    assert.deepEqual(bandLines(chart, band), [0, 0.002, 0.004]);
    assert.deepEqual(bandLabels(chart, band), [
      [0.002, '$0.002'],
      [0.004, '$0.004'],
    ]);
  }
});

test('Output and cost scales are rounded on their own', async () => {
  const session = await ompView({
    calls: [300, 500, 200].map((output, i) => ({ at: at(`10:0${i}`), uncached: 1000, output, cost: [0.1, 0.2, 0.4][i] })),
  });

  const chart = sessionChart(session);
  assert.deepEqual(bandLines(chart, 'output'), [0, 500, 1000]);
  assert.deepEqual(bandLabels(chart, 'output'), [
    [500, '500'],
    [1000, '1k'],
  ]);
  assert.deepEqual(bandLines(chart, 'call'), [0, 0.2, 0.4]);
  assert.deepEqual(bandLabels(chart, 'call'), [
    [0.2, '$0.20'],
    [0.4, '$0.40'],
  ]);
});

test('Times at round marks', async () => {
  // the clock reads 12:48: the chart spans the minutes 11:49 to 12:48
  const now = at('12:48') + 30_000;
  const { answer, burn } = await burnOf([{ title: 'a', calls: [spent(1, now - 5 * MINUTE)] }], { now });

  // the worker's answer gives the newest minute's time
  assert.equal(answer.burn.endMs, at('12:48'));
  const { times } = axesOf(burn);
  assert.deepEqual(
    times.map(({ text }) => text),
    ['12:00', '12:15', '12:30', '12:45'],
  );
  // each under its minute: the minute's x on the chart, the first of its 60 at 11:49
  const [layer] = parts(burn, 'data-layer');
  const minuteXs = [...attr(parts(layer, 'd')[0], 'd')!.matchAll(/[ML]([\d.]+) /g)].map(([, x]) => Number(x)).slice(0, 60);
  for (const { t, left } of times) {
    assert.equal(new Date(t).getUTCSeconds(), 0);
    assert.ok(Math.abs(left - (minuteXs[(t - at('11:49')) / MINUTE] / 360) * 100) < 0.01, `${left}% under its minute`);
  }
});
