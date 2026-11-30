// The Cache tab: the hit rate over a range and over time, the cold starts by miss cause with their
// cost, the returns by time away, the compactions by kind and a hint per cause: the real worker's
// answer from the history store, which its first catch-up filled from omp, Claude Code and opencode
// session files under a temporary home (test/helpers/history.ts), drawn and read through the
// markup's conventions (test/helpers/markup.ts).
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { LINE_FIGURES } from '../../src/core/insights.js';
import { HISTORY_VERSION, openStore } from '../../src/history/store.ts';
import { cacheView } from '../../src/history/views.ts';
import { cacheTab } from '../../src/live/cache.ts';
import type { RangeAnswer } from '../../src/protocol.ts';
import { tempHome } from '../helpers/files.ts';
import { rangeOf } from '../helpers/history.ts';
import { opencodeSession } from '../helpers/agent-cards.ts';
import { claudeSession, type Compaction, type OmpCall, ompCompactsAt, ompSession, ompWindow } from '../helpers/live.ts';
import { attr, figure, parts, text } from '../helpers/markup.ts';
import { withCopilotPrices } from '../helpers/prices.ts';

// The clock of these tests: 2026-11-28 15:00 UTC.
const CLOCK = Date.parse('2026-11-28T15:00:00.000Z');

// Epoch ms of `time` (HH:MM, or HH:MM:SS) on `day` (2026-11-27 unless given), UTC.
const at = (time: string, day = '2026-11-27') => Date.parse(`${day}T${time.length === 5 ? `${time}:00` : time}.000Z`);

// A model call of 1,000 tokens written to the prompt cache at `time`, which read none.
const cold = (time: string, more: Partial<OmpCall> = {}): OmpCall => ({ at: at(time), read: 0, write: 1000, uncached: 10, output: 5, cost: 0.1, writeCost: 0.05, ...more });

// The tab of an omp session of the folder `api` that logs `calls` and `compactions`.
const cacheOf = (calls: OmpCall[], compactions: Compaction[] = [], prepare?: (home: string) => void) =>
  rangeOf([], {
    tab: 'cache',
    range: 'week',
    now: CLOCK,
    prepare: (home) => {
      prepare?.(home);
      ompSession(home, join(home, 'api'), { title: 'api', calls, compactions });
    },
  }).then(({ html }) => html);

test('Hit rate by day', async () => {
  const html = await cacheOf([
    { at: at('10:00'), read: 400_000, write: 30_000, uncached: 20_000, output: 5, cost: 0.1 },
    { at: at('11:00'), read: 500_000, write: 30_000, uncached: 20_000, output: 5, cost: 0.1 },
    { at: at('10:00', '2026-11-28'), read: 100_000, write: 100_000, uncached: 0, output: 5, cost: 0.1 },
  ]);

  const [chart] = parts(html, 'data-chart', 'range-cache');
  const points = parts(chart, 'data-key').filter((point) => attr(point, 'data-band') === 'hitRate').map((point) => [attr(point, 'data-key'), attr(point, 'data-v')]);
  assert.deepEqual(points.slice(-2), [
    ['2026-11-27', '0.9'],
    ['2026-11-28', '0.5'],
  ]);
  assert.deepEqual(points.slice(0, 5).map(([, v]) => v), Array(5).fill('n/a'));
  const over = text(parts(html, 'data-name', 'Cache over time')[0]);
  assert.match(over, /90%/);
  assert.match(over, /50%/);
  assert.equal(figure(html, 'hitRate'), '83%');
});

test('omp and Claude Code cold starts', async () => {
  const html = await cacheOf(
    [cold('10:00', { cttl: '5m' }), cold('10:20', { cttl: '5m', write: 200_000, writeCost: 0.5 }), cold('10:40', { cttl: '5m', write: 100_000, writeCost: 0.3 })],
    [],
    (home) =>
      claudeSession(home, join(home, 'cc'), {
        calls: [
          { at: at('10:00'), uncached: 10, output: 5 },
          { at: at('10:10'), uncached: 10, write: 50_000, output: 5 },
        ],
      }),
  );

  assert.equal(figure(html, 'cold-expired'), '2 · 300,000 · $0.80');
  assert.equal(figure(html, 'cold-other'), '1 · 50,000');
  const [note] = parts(html, 'data-part', 'left-out');
  assert.match(text(note), /Claude Code/);
  assert.doesNotMatch(text(note), /omp/);
});

test('Copilot cold start', async () => {
  withCopilotPrices({ 'claude-opus-5.5': { input: 500, cachedInput: 50, cacheWrite: 625, output: 2500, tiers: [] } });
  const copilot = { provider: 'github-copilot', model: 'claude-opus-5.5' };
  const html = await cacheOf([cold('10:00', copilot), cold('10:01', { ...copilot, write: 160_000, writeCost: undefined })]);

  assert.equal(figure(html, 'cold-other'), '1 · 160,000 · $1.00');
});

test('a Copilot cold start the price table cannot price has a cost n/a', async () => {
  withCopilotPrices({});
  const copilot = { provider: 'github-copilot', model: 'claude-opus-5.5' };
  const html = await cacheOf([
    cold('10:00', { ...copilot, cttl: '5m' }),
    cold('10:20', { ...copilot, cttl: '5m', write: 160_000, writeCost: undefined }),
  ]);

  assert.equal(figure(html, 'cold-expired'), '1 · 160,000 · n/a');
  const [hint] = parts(html, 'data-part', 'hint');
  assert.equal(text(hint), '1 cold start after the cache expired');
  assert.equal(parts(hint, 'data-estimate').length, 0);
  assert.equal(parts(html, 'data-part', 'left-out').length, 0);
});

test('a hint of cold starts without a cost names no saving', async () => {
  const { html } = await rangeOf([], {
    tab: 'cache',
    range: 'week',
    now: CLOCK,
    prepare: (home) =>
      claudeSession(home, join(home, 'cc'), {
        calls: [
          { at: at('10:00'), uncached: 10, write: 1000, output: 5, cache: '5m' },
          { at: at('10:20'), uncached: 10, write: 2000, output: 5 },
        ],
      }),
  });

  assert.equal(figure(html, 'cold-expired'), '1 · 2,000');
  assert.equal(text(parts(html, 'data-part', 'hint')[0]), '1 cold start after the cache expired');
});

test('Year charts the hit rate by month', async () => {
  const { html } = await rangeOf([], {
    tab: 'cache',
    range: 'year',
    now: CLOCK,
    prepare: (home) => ompSession(home, join(home, 'api'), { title: 'api', calls: [{ at: at('10:00'), read: 900, write: 100, uncached: 0, output: 5, cost: 0.1 }] }),
  });

  const points = parts(parts(html, 'data-chart', 'range-cache')[0], 'data-key').filter((point) => attr(point, 'data-band') === 'hitRate').map((point) => [attr(point, 'data-key'), attr(point, 'data-v')]);
  assert.equal(points.length, 12);
  assert.deepEqual(points.at(-1), ['2026-11', '0.9']);
  assert.deepEqual(points.at(0), ['2025-12', 'n/a']);
});

test('Returns by time away', async () => {
  const html = await cacheOf([
    cold('10:00', { stop: 'stop' }),
    cold('10:02', { prompted: at('10:01:59'), read: 900, stop: 'stop' }),
    cold('10:22', { prompted: at('10:21:59'), stop: 'stop' }),
    cold('11:02', { prompted: at('11:01:59'), read: 900, stop: 'stop' }),
    cold('14:02', { prompted: at('14:01:59'), stop: 'stop' }),
  ]);

  assert.equal(figure(html, 'away-under5'), '1 return · 0 cold');
  assert.equal(figure(html, 'away-to60'), '2 returns · 1 cold');
  assert.equal(figure(html, 'away-over60'), '1 return · 1 cold');
});

const compactionsOf = (html: string) => text(parts(html, 'data-name', 'Compactions')[0]);

test('Claude Code and opencode compactions', async () => {
  const html = await cacheOf([cold('10:00')], [], (home) => {
    claudeSession(home, join(home, 'cc'), {
      calls: [
        { at: at('10:00'), uncached: 10, output: 5 },
        { at: at('10:10'), uncached: 10, output: 5 },
      ],
      compactions: [
        { at: at('10:01'), trigger: 'auto', before: 150_000, after: 10_000 },
        { at: at('10:05'), trigger: 'manual', before: 150_000, after: 10_000 },
      ],
    });
    opencodeSession(home, join(home, 'web'), {
      provider: 'anthropic',
      model: 'claude-opus-5.5',
      cost: 0.2,
      calls: [{ uncached: 10, read: 0, write: 1000, output: 5, at: at('10:00') }],
      compactions: [{ at: at('10:30'), reason: 'manual' }],
    });
  });

  assert.equal(figure(html, 'compactions'), '1 context full 0 idle 2 manual');
  assert.doesNotMatch(compactionsOf(html), /inferred/);
  // a chip per kind, those with no compaction muted
  const chips = parts(parts(html, 'data-figure', 'compactions')[0], 'class').filter((chip) => /^<span class="kind[ "]/.test(chip));
  assert.equal(chips.length, 3);
  assert.equal(chips.filter((chip) => attr(chip, 'class') === 'kind muted').length, 1);
});

test('omp compactions inferred', async () => {
  const html = await cacheOf(
    [cold('10:00'), cold('10:18', { read: 100 }), cold('10:30:30', { read: 100 })],
    [
      { at: at('10:00:30'), before: 820_000, after: 20_000 },
      { at: at('10:30'), before: 300_000, after: 20_000 },
      { at: at('10:31'), before: 300_000, after: 20_000 },
    ],
    (home) => {
      ompWindow(home, 1_000_000);
      ompCompactsAt(home, 800_000);
    },
  );

  assert.equal(figure(html, 'compactions'), '1 context full 1 idle 1 manual');
  assert.match(compactionsOf(html), /inferred/);
});

test('Hint for an expired cache', async () => {
  const html = await cacheOf(
    [cold('10:00', { cttl: '5m' }), cold('10:20', { cttl: '5m', writeCost: 0.4 }), cold('10:40', { cttl: '5m', writeCost: 0.4 }), cold('11:00', { cttl: '5m', writeCost: 0.4 })],
    [],
    (home) => ompSession(home, join(home, 'b'), { title: 'b', calls: [cold('10:00'), cold('10:01'), cold('10:02')] }),
  );

  const hints = parts(html, 'data-part', 'hint');
  assert.equal(hints.length, 1);
  assert.match(text(hints[0]), /^3 cold starts after the cache expired/);
  assert.equal(figure(hints[0], 'hint-expired'), '$1.20');
  assert.equal(text(parts(hints[0], 'data-estimate')[0]), 'an estimate');
  assert.equal(figure(html, 'cold-other'), '2 · 2,000 · $0.10');
  assert.equal(attr(hints[0], 'data-cause'), 'expired');
});

test('Titles of the Cache tab', async () => {
  const html = await cacheOf(
    [cold('10:00', { cttl: '5m', stop: 'stop' }), cold('10:20', { cttl: '5m', prompted: at('10:19:59'), stop: 'stop' }), cold('10:40', { cttl: '5m' })],
    [{ at: at('10:30'), before: 300_000, after: 20_000 }],
  );

  const figures = parts(html, 'data-part', 'figure');
  assert.ok(figures.length >= 6, String(figures.length));
  for (const titled of figures) {
    assert.notEqual(text(parts(titled, 'data-title')[0] ?? ''), '', titled);
    assert.notEqual(text(parts(titled, 'data-meaning')[0] ?? ''), '', titled);
  }
  assert.equal(parts(html, 'data-chart', 'range-cache').length, 1);
  const hint = parts(html, 'data-part', 'hint')[0];
  assert.equal(parts(hint, 'data-estimate').length, 1);
});

test('Tiles: the hit rate with its change in points and its parts, the cold starts with theirs', async () => {
  const html = await cacheOf([
    { at: at('10:00', '2026-11-20'), read: 500_000, write: 500_000, uncached: 0, output: 5, cost: 0.1 }, // the 7 days before
    { at: at('10:00'), read: 800_000, write: 150_000, uncached: 50_000, output: 5, cost: 0.1 },
    cold('11:00', { cttl: '5m' }),
    cold('11:30', { cttl: '5m', write: 2000, writeCost: 0.2 }),
  ]);

  const [tile] = parts(html, 'data-name', 'Cache hit rate').filter((part) => /class="tile/.test(part));
  assert.equal(figure(tile, 'hitRate'), '80%');
  const [delta] = parts(tile, 'data-part', 'delta');
  assert.match(text(delta), /^▲ \d+ pts$/);
  assert.match(attr(delta, 'title')!, /^Against 50% the 7 days before$/);
  assert.deepEqual(['partRead', 'partWritten', 'partUncached'].map((name) => figure(tile, name)), ['800k', '153k', '50k']);
  assert.equal(figure(html, 'coldStarts'), '2');
  assert.equal(attr(parts(html, 'data-figure', 'coldTokens')[0], 'title'), '3,000');
});

test('Cold starts by cause stays beside the chart by repo', async () => {
  // cold starts after the cache expired on 26 and 27 November, and one after a switch of model
  const html = await cacheOf([
    cold('10:00', { cttl: '5m' }),
    cold('10:20', { cttl: '5m' }),
    cold('10:22', { model: 'model-b' }),
    cold('10:00', { cttl: '5m', at: at('10:00', '2026-11-26') }),
  ]);

  // the list has a row of each cause, in its colour
  const rows = parts(parts(html, 'data-list', 'cold')[0], 'data-name');
  const kinds = Object.fromEntries(rows.map((row) => [attr(row, 'data-name'), attr(row, 'class')!.split(' ').find((one) => one.startsWith('k-'))]));
  assert.equal(kinds['Back after the cache expired'], 'k-s1');
  assert.equal(kinds['Model switched'], 'k-s2');
  assert.match(figure(html, 'cold-expired'), /^[1-9]/);
  assert.match(figure(html, 'cold-model'), /^1 · /);
  // the chart stacks the cold starts by the one repo, the folder `api`, and none by a cause
  const [chart] = parts(html, 'data-chart', 'range-cache');
  const layers = parts(chart, 'data-layer').map((layer) => attr(layer, 'data-layer')!);
  assert.equal(layers.length, 1);
  assert.match(layers[0], /\/api$/);
  const totals = parts(chart, 'data-key').filter((point) => attr(point, 'data-band') === 'cold').map((point) => Number(attr(point, 'data-v')));
  assert.equal(totals.length, 7);
  assert.equal(
    totals.reduce((sum, v) => sum + v, 0),
    Number(figure(html, 'coldStarts')),
  );
});

test('Time away draws a paired bar per band whose cold part is the cold share', async () => {
  const html = await cacheOf([
    cold('10:00', { stop: 'stop' }),
    cold('10:02', { prompted: at('10:01:59'), read: 900, stop: 'stop' }),
    cold('10:22', { prompted: at('10:21:59'), stop: 'stop' }),
    cold('14:02', { prompted: at('14:01:59'), stop: 'stop' }),
  ]);

  const rows = parts(html, 'class', 'item away');
  assert.equal(rows.length, 3);
  const [under5, , over60] = rows;
  assert.match(text(under5), /0% cold/);
  assert.match(text(over60), /100% cold/);
  assert.match(parts(over60, 'class', 'k-cold')[0], /width:100%/);
});

test('An empty range draws the tiles and says so', async () => {
  const html = await cacheOf([]);

  assert.equal(figure(html, 'coldStarts'), '0');
  assert.equal(figure(html, 'hitRate'), 'n/a');
  assert.equal(text(parts(html, 'data-part', 'empty')[0]), 'Nothing in this range yet');
  assert.deepEqual(parts(html, 'data-chart'), []);
});

test('A hint is a card in its cause colour; with no cost it says no saving', async () => {
  const html = await cacheOf([cold('10:00', { cttl: '5m' }), cold('10:20', { cttl: '5m', writeCost: 0.4 })]);

  const [hint] = parts(html, 'data-part', 'hint');
  assert.match(attr(hint, 'class')!, /\bk-s1\b/);
  assert.match(hint, /<svg/);
});

// The Cache tab, with the day `pinned` pinned and the repo `picked` picked, of a Week over a
// history store written to directly, as the store's own tests do: a daily line of each repo of
// `days`' days with its figures.
async function pinnedOf(days: Record<string, Record<string, Record<string, number>>>, pinned: string, picked: string | null = null) {
  const store = await openStore(tempHome());
  try {
    Object.entries(days).forEach(([day, repos]) =>
      Object.entries(repos).forEach(([repo, figures], i) => {
        const file = { host: 'local', harness: 'omp', path: `/${day}-${i}.jsonl`, pos: 1, size: 1, mtimeMs: 1, version: HISTORY_VERSION, state: null };
        const all = { ...Object.fromEntries(LINE_FIGURES.map((name: string) => [name, 0])), ...figures };
        store.saveRead(file, { session: `${day}-${i}`, repo, lines: [{ day, model: 'm', figures: all }], restarted: false });
      }),
    );
    const answer: RangeAnswer = { request: 1, tab: 'cache', range: 'week', spend: null, cache: cacheView(store, 'week', CLOCK), health: null, notRead: [], progress: null };
    return cacheTab(answer, pinned, picked);
  } finally {
    store.close();
  }
}

// The breakdown of the day pinned on the Cache tab `html`, under its readout.
const breakdownOf = (html: string) => parts(html, 'data-part', 'breakdown')[0];

test("Pinned day's cold starts by repo and the picked repo's causes", async () => {
  const level5 = 'https://host/pub/level5.git';
  const html = await pinnedOf(
    {
      '2026-11-27': {
        // a hit rate of 96%
        [level5]: { calls: 100, cost: 50, read: 96_000, write: 3_000, uncached: 1_000, coldExpired: 12, coldModel: 10, coldOther: 7, coldThinking: 1 },
        'https://host/jeffujioka.git': { calls: 50, cost: 20, read: 10_000, write: 1_000, coldExpired: 18 },
      },
    },
    '2026-11-27',
  );

  const breakdown = breakdownOf(html);
  const legend = parts(parts(breakdown, 'data-part', 'legend')[0], 'data-name');
  assert.deepEqual(legend.map(text), ['pub/level5 30', 'jeffujioka 18']);
  assert.deepEqual(legend.map((entry) => attr(entry, 'aria-pressed')), ['true', 'false']);
  // each repo in its colour of the chart
  const layer = parts(parts(html, 'data-chart', 'range-cache')[0], 'data-layer', level5)[0];
  const slices = parts(parts(breakdown, 'data-chart', 'donut-repo')[0], 'data-slice').map((slice) => [attr(slice, 'data-slice'), attr(slice, 'class')]);
  assert.deepEqual(slices[0], [level5, attr(layer, 'class')]);
  assert.equal(text(parts(breakdown, 'data-part', 'picked-line')[0]), 'Cold starts of pub/level5 by cause · its hit rate 96%');
  // a column per cause it had, most first, in its colour
  const columns = parts(breakdown, 'data-part', 'cause');
  assert.deepEqual(
    columns.map((column) => [figure(column, 'cause-cold'), text(parts(column, 'data-part', 'cause-name')[0])]),
    [
      ['12', 'Back after the cache expired'],
      ['10', 'Model switched'],
      ['7', 'Other'],
      ['1', 'Thinking level changed'],
    ],
  );
  for (const column of columns) assert.equal(attr(parts(column, 'data-part', 'cause-bar')[0], 'class'), attr(layer, 'class'));
});

test('A pinned day without a cold start draws no donut', async () => {
  const html = await pinnedOf(
    {
      '2026-11-27': { 'https://host/pub/level5.git': { calls: 10, cost: 5, write: 1_000, coldExpired: 1 } },
      '2026-11-28': { 'https://host/pub/level5.git': { calls: 10, cost: 5, read: 9_000, write: 1_000 } },
    },
    '2026-11-28',
  );

  assert.equal(text(breakdownOf(html)), 'No cold starts on this day');
  assert.deepEqual(parts(html, 'data-chart').map((chart) => attr(chart, 'data-chart')), ['range-cache']);
});
