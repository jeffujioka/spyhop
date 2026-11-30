// The primitives the range tabs draw alike (src/live/html.ts, src/live/charts.ts), as markup: the
// tile and its change chip, the ranked list of bars, the bar of the parts of one total, the
// progress bar, the status row of what could not be read, the empty state and the stacked chart;
// and the Spend tab's tiles, with an n/a cost and with an empty range. Pure: no worker.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { daysChart, usdLabel } from '../../src/live/charts.ts';
import { barList, changeText, deltaChip, emptyState, kindOf, readNotes, segmentedBar, tile } from '../../src/live/html.ts';
import { spendTab } from '../../src/live/spend.ts';
import type { RangeAnswer, SpendView } from '../../src/protocol.ts';
import { attr, parts, text } from '../helpers/markup.ts';

test('a change reads as an arrow and a percent, coloured by what more means', () => {
  assert.deepEqual([0.12, -0.08, 0.001, 'n/a'].map((change) => changeText(change as number | 'n/a')), ['▲ 12%', '▼ 8%', '0%', 'n/a']);
  assert.match(deltaChip(0.12, 'cost'), /tone-hot/);
  assert.match(deltaChip(-0.08, 'cost'), /tone-ok/);
  assert.match(deltaChip(0.12, 'rate'), /tone-ok/);
  assert.match(deltaChip(0.12, 'neutral'), /tone-muted/);
  assert.match(deltaChip(0, 'cost'), /tone-muted/);
  assert.equal(deltaChip('n/a', 'cost'), '');
});

test('a tile keeps its title, value and meaning, and can span its row', () => {
  const html = tile('Tokens', 'what it means', '<b>1</b>', { wide: true });
  assert.equal(text(parts(html, 'data-title')[0]), 'Tokens');
  assert.equal(text(parts(html, 'data-meaning')[0]), 'what it means');
  assert.equal(attr(html, 'data-part'), 'figure');
  assert.match(html, /class="tile wide"/);
});

test('a ranked list draws a swatch, short name, amount, share and bar per row; n/a draws no bar', () => {
  const html = barList('model', [
    { name: 'github-copilot/claude-opus-5.5', short: 'claude-opus-5.5', provider: 'copilot', amount: '$6.00', share: 0.6, bar: 1, kind: 'k-s1' },
    { name: 'm<2>', short: 'm<2>', provider: null, amount: '$0.03', share: 0.003, bar: 0.005, kind: 'k-s2' },
    { name: 'mystery', short: 'mystery', provider: null, amount: 'n/a', share: 'n/a', bar: 'n/a', kind: 'k-s3' },
  ]);

  const rows = parts(html, 'data-name');
  assert.deepEqual(rows.map((row) => attr(row, 'data-name')), ['github-copilot/claude-opus-5.5', 'm<2>', 'mystery']);
  assert.equal(attr(parts(rows[0], 'class', 'grow label')[0], 'title'), 'github-copilot/claude-opus-5.5');
  assert.equal(text(parts(rows[0], 'class', 'chip')[0]), 'copilot');
  assert.deepEqual(rows.map((row) => text(parts(row, 'data-amount')[0])), ['$6.00', '$0.03', 'n/a']);
  assert.deepEqual(rows.map((row) => parts(row, 'class', 'meter').length), [1, 1, 0]);
  assert.match(rows[0], /width:100%/);
  assert.match(text(rows[0]), /60%/);
  assert.match(text(rows[1]), /<1%/);
  assert.match(rows[2], /class="item ranked k-s3 muted"/);
  assert.doesNotMatch(html, /<2>/);
});

test('series take the colours in turn, others its own', () => {
  assert.deepEqual([0, 1, 5, 6].map((i) => kindOf(i)), ['k-s1', 'k-s2', 'k-s6', 'k-s1']);
  assert.equal(kindOf(3, 'others'), 'k-others');
});

test('a segmented bar is as wide in each part as its share, and says each part', () => {
  const html = segmentedBar([
    { name: 'copilot', value: 3, amount: '$3.00', words: 'from tokens', kind: 'k-s1' },
    { name: 'logged', value: 1, amount: '$1.00', words: 'as logged', kind: 'k-s2' },
    { name: 'none', value: 0, amount: '$0.00', words: 'nothing', kind: 'k-s3' },
  ]);

  assert.deepEqual(parts(html, 'style').map((part) => attr(part, 'style')), ['width:75%', 'width:25%']);
  assert.match(text(html), /\$3\.00 from tokens \$1\.00 as logged/);
  assert.doesNotMatch(text(html), /nothing/);
  assert.equal(segmentedBar([]), '');
});

test('the status row is a progress bar and a chip opening the hosts not read', () => {
  const html = readNotes({ notRead: ['a', 'b'], progress: { host: 'starfish-bs', harness: 'omp', share: 0.34 } });

  const [progress] = parts(html, 'data-part', 'progress');
  assert.equal(attr(progress, 'aria-valuenow'), '34');
  assert.equal(text(progress), 'Reading history: starfish-bs, omp, 34%');
  const [unread] = parts(html, 'data-part', 'not-read');
  assert.match(unread, /^<details/);
  assert.equal(text(parts(unread, 'class', 'chip tone-warning')[0]), '2 hosts not read');
  assert.match(text(unread), /Not read this time: a, b\. Their figures are those read before\./);
  assert.match(text(readNotes({ notRead: ['a'], progress: null })), /^1 host not read/);
  assert.equal(readNotes({ notRead: [], progress: null }), '');
  assert.equal(text(emptyState()), 'Nothing in this range yet');
});

test('a stacked chart has a column block per series, the totals as its points, and a key', () => {
  const chart = {
    series: [
      { name: 'github-copilot/a', short: 'a', provider: 'copilot' },
      { name: 'others', short: 'others', provider: null },
    ],
    points: [
      { key: '2026-11-27', total: 3, values: [2, 1] },
      { key: '2026-11-28', total: 'n/a' as const, values: [1, 'n/a' as const] },
      { key: '2026-11-26', total: 0, values: [0, 0] },
    ],
  };

  const html = daysChart('cost', [{ kind: 'stack', name: 'cost', title: 'Cost', chart, format: (v) => `$${v.toFixed(2)}`, label: usdLabel }]);

  assert.equal(attr(parts(html, 'data-chart', 'range-cost')[0], 'data-stacked'), '');
  assert.deepEqual(parts(html, 'data-key').map((point) => [attr(point, 'data-key'), attr(point, 'data-v')]), [['2026-11-27', '3'], ['2026-11-28', 'n/a'], ['2026-11-26', '0']]);
  // a's blocks on the first two days, the others' on the first alone (n/a and 0 have none)
  assert.deepEqual(parts(html, 'data-layer').map((layer) => layer.match(/<rect/g)?.length), [2, 1]);
  assert.match(text(parts(html, 'class', 'row key muted')[0]), /copilot a others/);
  // the boxes are in a readout under the chart, not in its plot, a series' name whole
  assert.equal(parts(parts(html, 'data-part', 'plot')[0], 'data-box').length, 0);
  const boxes = parts(parts(html, 'data-part', 'readout')[0], 'data-box').map((box) => text(box));
  assert.deepEqual(boxes, ['27 November Cost $3.00 a $2.00 others $1.00', '28 November Cost n/a a $1.00 others n/a', '26 November Cost $0.00']);
  assert.equal(daysChart('cost', [{ kind: 'stack', name: 'cost', title: 'Cost', chart: { series: [], points: [] }, format: String, label: usdLabel }]), '');
});

test('a chart of two bands has a scale of its own for each, one crosshair and one readout', () => {
  const keys = ['2026-11-26', '2026-11-27', '2026-11-28'];
  const rates = [0.96, 'n/a' as const, 1];
  const html = daysChart('cache', [
    { kind: 'share', name: 'hitRate', title: 'Cache hit rate', points: keys.map((key, i) => ({ key, v: rates[i] })), floor: true },
    { kind: 'stack', name: 'cold', title: 'Cold starts', chart: { series: [{ name: 'expired', short: 'expired', provider: null }], points: keys.map((key, i) => ({ key, total: i, values: [i] })) }, format: String, label: String },
  ]);

  // the share never falls under 90%, so its scale runs from 90% to 100%; the other band's from 0
  const labels = (band: string) => parts(html, 'data-label').filter((label) => attr(label, 'data-band') === band).map((label) => text(label));
  assert.deepEqual(labels('hitRate'), ['95%', '100%']);
  assert.deepEqual(labels('cold'), ['1', '2']);
  // each band's points are named by it; the share's n/a day has no dot
  assert.deepEqual(parts(html, 'data-key').filter((point) => attr(point, 'data-band') === 'hitRate').map((point) => attr(point, 'data-v')), ['0.96', 'n/a', '1']);
  assert.equal(parts(html, 'data-cross').length, 3);
  // one readout, a group per band
  const readout = parts(html, 'data-part', 'readout');
  assert.equal(readout.length, 1);
  assert.deepEqual(parts(readout[0], 'data-box').map((box) => text(box)), ['26 November Cache hit rate 96% Cold starts 0', '27 November Cache hit rate n/a Cold starts 1 expired 1', '28 November Cache hit rate 100% Cold starts 2 expired 2']);
});

// A Spend answer of the cost `cost` and nothing else.
const spendOf = (some: Partial<SpendView>): RangeAnswer => ({
  request: 1,
  tab: 'spend',
  range: 'week',
  notRead: [],
  progress: null,
  cache: null,
  health: null,
  spend: { cost: 1, tokens: 1_234_567, calls: 9, chart: null, parts: null, byRepo: [], byModel: [], byHarness: [], costliest: [], sideCost: 0.5, sources: null, previousCost: 0.5, deltas: { cost: 1, tokens: 'n/a', calls: 0 }, costAtLeast: null, sideShare: 0.5, ...some },
});

test('the Spend tiles: compact tokens with the exact count, the change, the side calls share', () => {
  const html = spendTab(spendOf({}));

  assert.equal(parts(html, 'data-part', 'figure').length, 4);
  const [tokens] = parts(html, 'data-figure', 'tokens');
  assert.equal(text(tokens), '1.23M');
  assert.equal(attr(tokens, 'title'), '1,234,567');
  assert.equal(text(parts(html, 'data-part', 'delta')[0]), '▲ 100%');
  assert.equal(parts(html, 'data-part', 'delta').length, 2, 'the n/a change of the tokens draws none');
  assert.equal(text(parts(html, 'data-part', 'side-share')[0]), '50% of the cost');
});

test('a cost that is n/a says what could be read; an empty range says so and draws no chart', () => {
  const unread = spendTab(spendOf({ cost: 'n/a', costAtLeast: 3, deltas: { cost: 'n/a', tokens: 0, calls: 0 } }));
  assert.equal(text(parts(unread, 'data-figure', 'cost')[0]), 'n/a');
  assert.equal(text(parts(unread, 'data-part', 'at-least')[0]), 'at least $3.00, the rest n/a');

  const empty = spendTab(spendOf({ cost: 0, tokens: 0, calls: 0, sideCost: 0, sideShare: 'n/a', previousCost: 'n/a', deltas: { cost: 'n/a', tokens: 'n/a', calls: 'n/a' } }));
  assert.equal(text(parts(empty, 'data-part', 'empty')[0]), 'Nothing in this range yet');
  assert.equal(text(parts(empty, 'data-figure', 'cost')[0]), '$0.00');
  assert.equal(parts(empty, 'data-chart').length, 0);
});
