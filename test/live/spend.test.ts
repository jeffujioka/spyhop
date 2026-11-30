// The Spend tab's cost, tokens and model calls over a range, its cost over time, its cost by repo,
// model and harness, the side calls' cost and where the cost comes from: the real worker's answer
// from the history store, which its first catch-up filled from omp session files under a
// temporary home (test/helpers/history.ts), drawn and read through the markup's conventions
// (test/helpers/markup.ts).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { test } from 'node:test';
import { spendTab } from '../../src/live/spend.ts';
import { setEnv } from '../helpers/env.ts';
import { rangeOf } from '../helpers/history.ts';
import { ompSession, spent, type OmpCall } from '../helpers/live.ts';
import { attr, figure, barsOf, exactFigure, parts, text } from '../helpers/markup.ts';
import { withCopilotPrices } from '../helpers/prices.ts';

// The clock of these tests: 2026-11-28 15:00, in UTC unless a test sets another time zone.
const CLOCK = Date.parse('2026-11-28T15:00:00.000Z');

// Writes an omp session under the home that logs one model call of each cost of `costs` at 12:00
// UTC of its day (YYYY-MM-DD).
const spentOn = (costs: Record<string, number>) => (home: string) =>
  ompSession(home, join(home, 'api'), { title: 'api', calls: Object.entries(costs).map(([day, usd]) => spent(usd, Date.parse(`${day}T12:00:00.000Z`))) });

// The cost chart over time of the Spend tab `html`, undefined when it has none.
const costChartOf = (html: string) => parts(html, 'data-chart', 'range-cost')[0];

// Each point of the band `band` (`repo` when not given) of the chart `chart`: its key and its value.
const pointsOf = (chart: string, band = 'repo') =>
  parts(chart, 'data-key')
    .filter((point) => attr(point, 'data-band') === band)
    .map((point) => [attr(point, 'data-key'), Number(attr(point, 'data-v'))]);

// The Cost over time figure of the Spend tab `html`.
const overTimeOf = (html: string) => parts(html, 'data-part', 'figure').filter((titled) => costChartOf(titled) !== undefined)[0];

// The names of the key of each band of the Spend tab `html`'s cost over time, top to bottom.
const keysOf = (html: string) => parts(overTimeOf(html), 'class', 'row key muted').map((row) => parts(row, 'title').map(text));

// The readout's box of the day `day` (YYYY-MM-DD) of the Spend tab `html`, as text.
const boxOf = (html: string, day: string) => {
  const days = pointsOf(costChartOf(html)).map(([key]) => key);
  return text(parts(html, 'data-box')[days.indexOf(day)]);
};

test('Week by day', async () => {
  const { html } = await rangeOf([], {
    tab: 'spend',
    range: 'week',
    now: CLOCK,
    prepare: spentOn({ '2026-11-21': 9, '2026-11-22': 1, '2026-11-27': 2, '2026-11-28': 0.5 }),
  });

  assert.deepEqual(pointsOf(costChartOf(html)), [
    ['2026-11-22', 1],
    ['2026-11-23', 0],
    ['2026-11-24', 0],
    ['2026-11-25', 0],
    ['2026-11-26', 0],
    ['2026-11-27', 2],
    ['2026-11-28', 0.5],
  ]);
  assert.equal(figure(html, 'cost'), '$3.50');
  // every figure and chart under its title and the line of what it means
  const figures = parts(html, 'data-part', 'figure');
  assert.equal(figures.length, 9);
  for (const titled of figures) {
    assert.notEqual(text(parts(titled, 'data-title')[0] ?? ''), '', titled);
    assert.notEqual(text(parts(titled, 'data-meaning')[0] ?? ''), '', titled);
  }
  for (const name of ['cost', 'tokens', 'calls', 'sideCost']) assert.equal(figures.filter((titled) => figure(titled, name) !== undefined).length, 1, name);
  assert.equal(figures.filter((titled) => costChartOf(titled) !== undefined).length, 1);
});

// Epoch ms of `hhmm` UTC on the tests' day, 2026-11-28.
const today = (hhmm: string) => Date.parse(`2026-11-28T${hhmm}:00.000Z`);

// Writes, for each repo of `days` (day YYYY-MM-DD -> repo -> cost), an omp session in a git folder
// whose origin is that repo, which logs one model call of each of its costs at 12:00 UTC on its
// day.
const reposSpentOn = (days: Record<string, Record<string, number>>) => (home: string) => {
  const repos = [...new Set(Object.values(days).flatMap((costs) => Object.keys(costs)))];
  repos.forEach((repo, i) => {
    const folder = join(home, `repo-${i}`);
    const calls = Object.entries(days).flatMap(([day, costs]) => (repo in costs ? [spent(costs[repo], Date.parse(`${day}T12:00:00.000Z`))] : []));
    ompSession(home, folder, { title: repo, calls });
    execFileSync('git', ['init', '-q'], { cwd: folder });
    execFileSync('git', ['remote', 'add', 'origin', repo], { cwd: folder });
  });
};

// Writes, for each repo of `costs`, an omp session in a git folder whose origin is that repo,
// which logs one model call of its cost at 12:00 UTC on 2026-11-27.
const reposSpent = (costs: Record<string, number>) => reposSpentOn({ '2026-11-27': costs });

test('Eight repos', async () => {
  const costs = { r1: 8, r2: 7, r3: 6, r4: 5, r5: 4, r6: 3, r7: 2, r8: 1 };
  const { html } = await rangeOf([], { tab: 'spend', range: 'week', now: CLOCK, prepare: reposSpent(costs) });

  assert.deepEqual(barsOf(html, 'repo'), ['r1 $8.00', 'r2 $7.00', 'r3 $6.00', 'r4 $5.00', 'r5 $4.00', 'r6 $3.00', 'others $3.00']);
  assert.deepEqual(barsOf(html, 'harness'), ['omp $36.00']);
});

test('Cost by repo stacks the five costliest repos and others', async () => {
  const costs = { r1: 70, r2: 60, r3: 50, r4: 40, r5: 30, r6: 20, r7: 10 };
  const { html } = await rangeOf([], { tab: 'spend', range: 'week', now: CLOCK, prepare: reposSpent(costs) });

  assert.deepEqual(keysOf(html)[0], ['r1', 'r2', 'r3', 'r4', 'r5', 'others']);
  const layers = parts(costChartOf(html), 'data-layer').filter((layer) => attr(layer, 'data-band') === 'repo');
  assert.deepEqual(
    layers.map((layer) => [attr(layer, 'data-layer'), attr(layer, 'class')]),
    [
      ['r1', 'k-s1'],
      ['r2', 'k-s2'],
      ['r3', 'k-s3'],
      ['r4', 'k-s4'],
      ['r5', 'k-s5'],
      ['others', 'k-others'],
    ],
  );
  assert.match(boxOf(html, '2026-11-27'), /^27 November Cost, by repo \$280\.00 r1 \$70\.00 r2 \$60\.00 r3 \$50\.00 r4 \$40\.00 r5 \$30\.00 others \$30\.00 Cost, by cost part \(estimate\)/);
  // a day no repo spent on gives no repo
  assert.match(boxOf(html, '2026-11-26'), /^26 November Cost, by repo \$0\.00 Cost, by cost part \(estimate\) \$0\.00$/);
});

test("Spend's lists stay beside the chart by repo", async () => {
  const opus = { provider: 'anthropic', model: 'claude-opus-5.5', output: 100 };
  const sonnet = { provider: 'anthropic', model: 'claude-sonnet-5.5', output: 100 };
  const at = Date.parse('2026-11-27T12:00:00.000Z');
  const prepare = (home: string) =>
    ['https://host/pub/level5.git', 'git@host:jeffujioka/spyhop.git'].forEach((repo, i) => {
      const folder = join(home, `repo-${i}`);
      ompSession(home, folder, { title: `session ${i}`, calls: [{ ...opus, at, cost: 2 - i }, { ...sonnet, at: at + 1, cost: 1 }] });
      execFileSync('git', ['init', '-q'], { cwd: folder });
      execFileSync('git', ['remote', 'add', 'origin', repo], { cwd: folder });
    });
  const { html } = await rangeOf([], { tab: 'spend', range: 'week', now: CLOCK, prepare });

  assert.deepEqual(barsOf(html, 'repo'), ['https://host/pub/level5.git $3.00', 'git@host:jeffujioka/spyhop.git $2.00']);
  assert.deepEqual(barsOf(html, 'model'), ['anthropic/claude-opus-5.5 $3.00', 'anthropic/claude-sonnet-5.5 $2.00']);
  assert.deepEqual(barsOf(html, 'harness'), ['omp $5.00']);
  assert.equal(parts(parts(html, 'data-list', 'costliest')[0] ?? '', 'data-part', 'costly').length, 2);
  // the chart's series are the repos, none a model
  const series = parts(costChartOf(html), 'data-layer').filter((layer) => attr(layer, 'data-band') === 'repo').map((layer) => attr(layer, 'data-layer'));
  assert.deepEqual(series, ['https://host/pub/level5.git', 'git@host:jeffujioka/spyhop.git']);
  assert.deepEqual(keysOf(html)[0], ['pub/level5', 'jeffujioka/spyhop']);
});

// The Copilot price table of the cost part tests: a model whose cache reads, writes, input not
// cached and output each cost.
const PRICES = { 'claude-opus-5.5': { input: 500, cachedInput: 50, cacheWrite: 625, output: 2500, tiers: [] } };
// A Copilot call on the day `day` (YYYY-MM-DD) of the tokens `tokens`.
const copilotOn = (day: string, tokens: Partial<OmpCall>): OmpCall => ({ at: Date.parse(`${day}T12:00:00.000Z`), provider: 'github-copilot', model: 'claude-opus-5.5', cost: 0, ...tokens });

test('Spend chart of cost by repo and cost by cost part', async () => {
  withCopilotPrices(PRICES);
  const calls = [copilotOn('2026-11-26', { read: 100_000, write: 10_000, output: 2_000 }), copilotOn('2026-11-27', { read: 50_000, output: 1_000 })];
  const { html } = await rangeOf([], { tab: 'spend', range: 'week', now: CLOCK, prepare: (home) => ompSession(home, join(home, 'api'), { title: 'api', calls }) });

  const over = overTimeOf(html);
  assert.equal(text(parts(over, 'data-title')[0]), 'Cost over time');
  assert.equal(text(parts(over, 'data-meaning')[0]), 'What each day cost, by repo and by what it paid for');
  assert.deepEqual(parts(html, 'data-band-name').map(text), ['Cost, by repo', 'Cost, by cost part (estimate)']);
  assert.deepEqual(keysOf(html)[1], ['cold-start rewrites', 'other cache writes', 'cache reads', 'output']);
  // each part in its colour
  const classes = parts(costChartOf(html), 'data-layer').filter((layer) => attr(layer, 'data-band') === 'parts').map((layer) => attr(layer, 'class'));
  assert.equal(new Set(classes).size, 4);
  // the parts of a day add up to its cost, which is also the day's cost by repo
  assert.deepEqual(pointsOf(costChartOf(html), 'parts'), pointsOf(costChartOf(html)));
  assert.match(boxOf(html, '2026-11-26'), /Cost, by cost part \(estimate\) \$\d+\.\d\d other cache writes \$\d+\.\d\d cache reads \$\d+\.\d\d output \$\d+\.\d\d$/);
});

test('Input not cached and not split only when there', async () => {
  withCopilotPrices(PRICES);
  const calls = [
    copilotOn('2026-11-25', { read: 100_000, output: 1_000 }),
    copilotOn('2026-11-26', { uncached: 100_000, output: 1_000 }),
    { at: Date.parse('2026-11-27T12:00:00.000Z'), provider: 'anthropic', model: 'claude-opus-5-5', output: 100, cost: 0.5 },
  ];
  const { html } = await rangeOf([], { tab: 'spend', range: 'week', now: CLOCK, prepare: (home) => ompSession(home, join(home, 'api'), { title: 'api', calls }) });

  assert.deepEqual(keysOf(html)[1], ['cold-start rewrites', 'other cache writes', 'cache reads', 'input not cached', 'output', 'not split']);
  assert.match(boxOf(html, '2026-11-26'), /input not cached \$/);
  assert.match(boxOf(html, '2026-11-27'), /Cost, by cost part \(estimate\) \$0\.50 not split \$0\.50$/);
  // a day with neither line gives neither part
  assert.doesNotMatch(boxOf(html, '2026-11-25'), /input not cached|not split/);
});

test('a repo with markup is shown as text', async () => {
  const { html } = await rangeOf([], { tab: 'spend', range: 'week', now: CLOCK, prepare: reposSpent({ 'a<b&c': 1 }) });

  assert.deepEqual(barsOf(html, 'repo'), ['a<b&c $1.00']);
  assert.match(parts(html, 'data-list', 'repo')[0], /a&lt;b&amp;c/);
});

test('Side calls on the Spend tab', async () => {
  const opus = { provider: 'anthropic', model: 'claude-opus-5.5', output: 100 };
  const haiku = { provider: 'anthropic', model: 'claude-haiku-5.5', output: 100 };
  const calls: OmpCall[] = [
    { ...opus, at: today('10:00'), cost: 0.5 },
    { ...haiku, at: today('10:00') + 1, side: 'title-fork', cost: 0.04 },
    { ...opus, at: today('11:00'), cost: 0.75 },
    { ...opus, at: today('12:00'), cost: 0.75 },
    { ...haiku, at: today('13:00'), side: 'recap', cost: 0.02 },
  ];
  const { html } = await rangeOf([], { tab: 'spend', range: 'day', now: CLOCK, prepare: (home) => ompSession(home, join(home, 'api'), { title: 'api', calls }) });

  assert.equal(figure(html, 'cost'), '$2.06');
  assert.equal(figure(html, 'sideCost'), '$0.06');
  assert.deepEqual(barsOf(html, 'model'), ['anthropic/claude-opus-5.5 $2.00', 'anthropic/claude-haiku-5.5 $0.06']);
  // no Copilot part: the cost says nothing of where it comes from
  assert.doesNotMatch(text(html), /GitHub prices|logged it/);
});

// A guard of where the Spend tab's cost comes from, no scenario of the spec: with a Copilot call,
// which the table prices at 0.25 USD, and one through `anthropic` that logged 0.40 USD, the cost
// says which part is which.
test('the Spend cost says where a Copilot part comes from', async () => {
  withCopilotPrices({ 'claude-opus-5.5': { input: 500, cachedInput: 50, cacheWrite: 625, output: 2500, tiers: [] } });
  const calls: OmpCall[] = [
    { at: today('10:00'), provider: 'github-copilot', model: 'claude-opus-5.5', uncached: 10_000, read: 100_000, write: 16_000, output: 2_000, cost: 0.9 },
    { at: today('11:00'), provider: 'anthropic', model: 'claude-opus-5.5', uncached: 1_000, output: 100, cost: 0.4 },
  ];
  const { html } = await rangeOf([], { tab: 'spend', range: 'day', now: CLOCK, prepare: (home) => ompSession(home, join(home, 'api'), { title: 'api', calls }) });

  assert.equal(figure(html, 'cost'), '$0.65');
  assert.match(text(html), /\$0\.25 from tokens at GitHub prices/);
  assert.match(text(html), /\$0\.40 as the harness logged it/);
});

test('Year by month', async () => {
  const { html } = await rangeOf([], {
    tab: 'spend',
    range: 'year',
    now: CLOCK,
    prepare: spentOn({ '2025-11-20': 5, '2025-12-20': 1, '2026-01-20': 2, '2026-11-20': 3 }),
  });

  const points = pointsOf(costChartOf(html));
  assert.deepEqual(
    points.map(([key]) => key),
    ['2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'],
  );
  assert.deepEqual(points.map(([, v]) => v), [1, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3]);
  assert.equal(figure(html, 'cost'), '$6.00');
});

test('Cost labels under a cent over a range', async () => {
  // $0.004 on the top day: a step of $0.002, labelled as Live's cost chart labels it, on the band by repo
  const { html } = await rangeOf([], { tab: 'spend', range: 'week', now: CLOCK, prepare: spentOn({ '2026-11-27': 0.001, '2026-11-28': 0.004 }) });

  // the tab's one plot, whose labels are laid over its chart
  const [plot] = parts(html, 'data-part', 'plot');
  const labels = parts(plot, 'data-label')
    .filter((label) => attr(label, 'data-band') === 'repo')
    .map((label) => [Number(attr(label, 'data-label')), text(label)]);
  assert.deepEqual(labels, [
    [0.002, '$0.002'],
    [0.004, '$0.004'],
  ]);
});

test('Cost labels of whole dollars and thousands over a range', async () => {
  // $1,000 on the top day: a step of $500, labelled in whole dollars, its double in thousands
  const { html } = await rangeOf([], { tab: 'spend', range: 'week', now: CLOCK, prepare: spentOn({ '2026-11-27': 1000 }) });

  const [plot] = parts(html, 'data-part', 'plot');
  const labels = parts(plot, 'data-label')
    .filter((label) => attr(label, 'data-band') === 'repo')
    .map((label) => [Number(attr(label, 'data-label')), text(label)]);
  assert.deepEqual(labels, [
    [500, '$500'],
    [1000, '$1k'],
  ]);
});

test('Day without a chart over time', async () => {
  const { html } = await rangeOf([], { tab: 'spend', range: 'day', now: CLOCK, prepare: spentOn({ '2026-11-27': 2, '2026-11-28': 0.5 }) });

  assert.equal(figure(html, 'cost'), '$0.50');
  assert.equal(costChartOf(html), undefined);
});

test("Day of this computer's time zone", async () => {
  const { html } = await rangeOf([], {
    tab: 'spend',
    range: 'week',
    // 15:00 in Berlin, an hour ahead of UTC in November
    now: Date.parse('2026-11-28T14:00:00.000Z'),
    prepare: (home) => {
      setEnv('TZ', 'Europe/Berlin');
      ompSession(home, join(home, 'api'), { title: 'api', calls: [spent(1, Date.parse('2026-11-27T23:30:00.000Z'))] });
    },
  });

  const chart = costChartOf(html);
  const points = Object.fromEntries(pointsOf(chart));
  assert.equal(points['2026-11-28'], 1);
  assert.equal(points['2026-11-27'], 0);
  // each point at the start of its day in Berlin
  assert.equal(attr(parts(chart, 'data-key', '2026-11-28')[0], 'data-t'), String(Date.parse('2026-11-27T23:00:00.000Z')));
});

// The breakdown of the day pinned on the Spend tab `html`, under its readout; undefined when it has none.
const breakdownOf = (html: string) => parts(html, 'data-part', 'breakdown')[0];

// The entries of the legend of the pinned day's donut by repo in `html`, each its markup.
const legendOf = (html: string) => parts(parts(breakdownOf(html), 'data-part', 'legend')[0] ?? '', 'data-name');

// The slices of the donut by repo in `html`: each its name and the class of its colour.
const slicesOf = (html: string) => parts(parts(html, 'data-chart', 'donut-repo')[0] ?? '', 'data-slice').map((slice) => [attr(slice, 'data-slice'), attr(slice, 'class')]);

// The line of the picked repo of the pinned day of `html`, as text.
const pickedLineOf = (html: string) => text(parts(breakdownOf(html), 'data-part', 'picked-line')[0] ?? '');

test("Pinned day's donut by repo, the first picked", async () => {
  const costs = {
    'https://host/pub/level5.git': 1000,
    'https://host/jeffujioka.git': 150,
    'https://host/pub/agentic-sdlc.git': 90,
    'https://host/services/mbconfighubservice.git': 60,
    'https://host/jeffujioka/spyhop.git': 40,
    'https://host/pub/tiny.git': 10,
    'https://host/pub/tinier.git': 5,
  };
  const { answer } = await rangeOf([], { tab: 'spend', range: 'week', now: CLOCK, prepare: reposSpentOn({ '2026-11-26': costs }) });

  const html = spendTab(answer, '2026-11-26');

  const legend = legendOf(html);
  assert.deepEqual(legend.map(text), ['pub/level5 $1000.00', 'jeffujioka $150.00', 'pub/agentic-sdlc $90.00', 'services/mbconfighubservice $60.00', 'jeffujioka/spyhop $40.00', 'others $15.00']);
  // the first is picked, and `others` is no control
  assert.deepEqual(legend.map((entry) => attr(entry, 'aria-pressed')), ['true', 'false', 'false', 'false', 'false', undefined]);
  assert.equal(attr(legend[1], 'data-press'), `pick:${encodeURIComponent('https://host/jeffujioka.git')}`);
  assert.equal(attr(legend[5], 'data-press'), undefined);
  assert.match(pickedLineOf(html), /^pub\/level5 · \$1000\.00 · /);
});

// The table of the models of the picked repo of the pinned day of `html`: its column headers, and
// its rows, each the title, the cost cell's text, and per column the cell's text and the width, in
// percent, of its thin bar (undefined when the cell has none).
function modelTableOf(html: string) {
  const table = parts(breakdownOf(html), 'data-part', 'model-table')[0];
  const columns = parts(table, 'data-part', 'column');
  const rows = parts(table, 'data-part', 'model').map((row) => ({
    name: attr(row, 'title'),
    title: text(parts(row, 'data-part', 'model-title')[0]),
    cost: text(parts(row, 'data-part', 'model-cost')[0]),
    cells: parts(row, 'data-part', 'cell').map((cell) => {
      const fill = parts(cell, 'style')[0];
      const width = fill === undefined ? undefined : Number(/width:([\d.]+)%/.exec(attr(fill, 'style') ?? '')?.[1]);
      return { part: attr(cell, 'data-name'), text: text(cell), width };
    }),
  }));
  return { table, columns, rows };
}

const COPILOT_PRICE = { input: 500, cachedInput: 50, cacheWrite: 625, output: 2500, tiers: [] };

// The Spend tab of a Week whose 26 November is pinned, `jeffujioka` picked, with the calls of the
// spec's fixture: at COPILOT_PRICE, 10,000,000 tokens read from the cache cost $5.00 and
// 1,000,000 output $25.00; `extra` are more calls.
async function modelsFixture(extra: OmpCall[] = []) {
  withCopilotPrices(Object.fromEntries(['claude-opus-5.5', 'claude-sonnet-5.5', 'kimi-k3', 'claude-haiku-5.5', 'claude-haiku-4.5'].map((model) => [model, COPILOT_PRICE])));
  const at = Date.parse('2026-11-26T12:00:00.000Z');
  const copilot = (model: string, read: number, output: number, i: number): OmpCall => ({ at: at + i, provider: 'github-copilot', model, read, output, cost: 0 });
  const calls = [
    copilot('claude-opus-5.5', 10_000_000, 3_000_000, 0), // $80.00
    copilot('claude-sonnet-5.5', 10_000_000, 1_000_000, 1), // $30.00
    { at: at + 2, provider: 'anthropic', model: 'claude-opus-5-5', output: 100, cost: 20 },
    copilot('kimi-k3', 10_000_000, 200_000, 3), // $10.00
    copilot('claude-haiku-5.5', 2_000_000, 200_000, 4), // $6.00
    copilot('claude-haiku-4.5', 2_000_000, 120_000, 5), // $4.00
    ...extra,
  ];
  const { answer } = await rangeOf([], { tab: 'spend', range: 'week', now: CLOCK, prepare: (home) => ompSession(home, join(home, 'jeffujioka'), { title: 'jeffujioka', calls }) });
  return spendTab(answer, '2026-11-26');
}

test('A table of the models of the picked repo by cost part', async () => {
  const html = await modelsFixture();

  assert.match(pickedLineOf(html), /^jeffujioka · \$150\.00 · /);
  const { table, columns, rows } = modelTableOf(html);
  assert.equal(parts(breakdownOf(html), 'class', 'donuts').length + parts(breakdownOf(html), 'data-chart', 'donut-model').length, 0);
  // a row per model, titled by its short id with its full name on the row, its cost and its share of the repo's cost
  assert.deepEqual(rows.map(({ title }) => title), ['claude-opus-5.5', 'claude-sonnet-5.5', 'claude-opus-5-5', 'kimi-k3', 'others']);
  assert.equal(rows[0].name, 'github-copilot/claude-opus-5.5');
  assert.deepEqual(rows.map(({ cost }) => cost), ['$80.00 53%', '$30.00 20%', '$20.00 13%', '$10.00 7%', '$10.00 7%']);
  // a column per cost part of at least 1% of the repo's cost, in the parts' order, under its colour mark
  assert.deepEqual(columns.map(text), ['cache reads', 'output', 'not split']);
  assert.deepEqual(columns.map((column) => attr(parts(column, 'class')[0], 'class')), ['k-read', 'k-output', 'k-not-split']);
  // each cell the model's amount of the part, `-` for none
  assert.deepEqual(rows.map(({ cells }) => cells.map(({ text }) => text)), [
    ['$5.00', '$75.00', '-'],
    ['$5.00', '$25.00', '-'],
    ['-', '-', '$20.00'],
    ['$5.00', '$5.00', '-'],
    ['$2.00', '$8.00', '-'],
  ]);
  // under each, a thin bar of its share of the model's cost, in the part's colour
  assert.deepEqual(rows[0].cells.map(({ width }) => width), [6.3, 93.8, 0]);
  assert.deepEqual(rows[2].cells.map(({ width }) => width), [0, 0, 100]);
  assert.deepEqual(parts(parts(table, 'data-part', 'model')[0], 'data-part', 'cell').map((cell) => attr(parts(cell, 'style')[0] ?? '', 'class')), ['k-read', 'k-output', 'k-not-split']);
  // the parts are an estimate, and none is left out
  assert.equal(text(parts(breakdownOf(html), 'data-part', 'parts-note')[0]), 'By cost part (estimate).');
});

test('A part under 1% of the repo cost is left out of the table and named in its note', async () => {
  // 20,000 tokens sent uncached at $5.00 per million: $0.10 of the repo's $150.10
  const html = await modelsFixture([{ at: Date.parse('2026-11-26T12:00:00.000Z') + 6, provider: 'github-copilot', model: 'kimi-k3', uncached: 20_000, cost: 0 }]);

  const { columns } = modelTableOf(html);
  assert.deepEqual(columns.map(text), ['cache reads', 'output', 'not split']);
  assert.equal(text(parts(breakdownOf(html), 'data-part', 'parts-note')[0]), "By cost part (estimate). Under 1% of the repo's cost, left out: input not cached $0.10.");
});

test("A repo outside the range's five is grey on the donut", async () => {
  const five = { r1: 100, r2: 100, r3: 100, r4: 100, r5: 100 };
  const { answer } = await rangeOf([], { tab: 'spend', range: 'week', now: CLOCK, prepare: reposSpentOn({ '2026-11-26': { 'https://host/pub/sandbox.git': 5, r1: 3 }, '2026-11-27': five }) });

  const html = spendTab(answer, '2026-11-26');

  assert.deepEqual(answer.spend!.chart!.series.map(({ name }) => name), ['r1', 'r2', 'r3', 'r4', 'r5', 'others']);
  // pub/sandbox in the grey of `others`, r1 in its colour of the chart
  const layer = parts(parts(html, 'data-chart', 'range-cost')[0], 'data-layer', 'r1').filter((found) => attr(found, 'data-band') === 'repo')[0];
  assert.deepEqual(slicesOf(html), [['https://host/pub/sandbox.git', 'k-others'], ['r1', attr(layer, 'class')]]);
  assert.deepEqual(legendOf(html).map((entry) => attr(parts(entry, 'data-mark')[0], 'class')), ['k-others', 'k-s1']);
});

test('A pinned repo whose cost is n/a', async () => {
  const at = Date.parse('2026-11-26T12:00:00.000Z');
  let unlogged = '';
  const prepare = (home: string) => {
    reposSpentOn({ '2026-11-26': { 'https://host/pub/level5.git': 2 } })(home);
    unlogged = join(home, 'jeffujioka');
    // a call that logs no cost
    ompSession(home, unlogged, { title: 'jeffujioka', calls: [{ at, output: 100 }] });
  };
  const { answer } = await rangeOf([], { tab: 'spend', range: 'week', now: CLOCK, prepare });

  const html = spendTab(answer, '2026-11-26', unlogged);

  assert.deepEqual(legendOf(html).map(text), ['pub/level5 $2.00', 'jeffujioka n/a']);
  assert.deepEqual(slicesOf(html).map(([name]) => name), ['https://host/pub/level5.git']);
  assert.match(pickedLineOf(html), /^jeffujioka · n\/a · n\/a per call · /);
});

test('A model whose cost is n/a reads n/a in its row', async () => {
  const at = Date.parse('2026-11-26T12:00:00.000Z');
  // a model that logged its cost, and one whose call logged none
  const calls: OmpCall[] = [
    { at, provider: 'anthropic', model: 'claude-opus-5-5', output: 100, cost: 20 },
    { at: at + 1, provider: 'anthropic', model: 'claude-sonnet-5-5', output: 100 },
  ];
  const { answer } = await rangeOf([], { tab: 'spend', range: 'week', now: CLOCK, prepare: (home) => ompSession(home, join(home, 'jeffujioka'), { title: 'jeffujioka', calls }) });

  const html = spendTab(answer, '2026-11-26');

  const { rows } = modelTableOf(html);
  assert.deepEqual(rows.map(({ title }) => title), ['claude-opus-5-5', 'claude-sonnet-5-5']);
  // the second has no share, its part cells read `-` and have no bar
  assert.deepEqual(rows.map(({ cost }) => cost), ['$20.00', 'n/a']);
  assert.deepEqual(rows[1].cells.map(({ text }) => text), ['-']);
  assert.deepEqual(rows[1].cells.map(({ width }) => width), [undefined]);
  assert.deepEqual(rows[0].cells.map(({ width }) => width), [100]);
});

test('A pinned day with no cost draws no donut', async () => {
  const { answer } = await rangeOf([], { tab: 'spend', range: 'week', now: CLOCK, prepare: spentOn({ '2026-11-26': 1 }) });

  const html = spendTab(answer, '2026-11-27');

  assert.equal(text(breakdownOf(html)), 'Nothing on this day');
  assert.deepEqual(parts(html, 'data-chart').map((chart) => attr(chart, 'data-chart')), ['range-cost']);
});
