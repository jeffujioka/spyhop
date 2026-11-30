// The data engineering of the Cache tab's view (src/history/views.ts) that the page only draws:
// the previous period and the changes against it, the cold starts' totals and shares, the cold
// starts by day or month stacked by repo, the parts of the hit rate, and the share of returns
// that found the cache cold. Over the real store in a temporary home, written to directly as the
// store's own tests do.
import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import { LINE_FIGURES } from '../../src/core/insights.js';
import { HISTORY_VERSION, openStore, type Store } from '../../src/history/store.ts';
import { cacheView } from '../../src/history/views.ts';
import { tempHome } from '../helpers/files.ts';

let store: Store | undefined;
afterEach(() => {
  store?.close();
  store = undefined;
});

// The clock of these tests: 2026-11-28 15:00 local time.
const NOW = new Date(2026, 10, 28, 15).getTime();

const figuresOf = (some: Record<string, number>) => ({ ...Object.fromEntries(LINE_FIGURES.map((name) => [name, 0])), ...some });

// A day's line: the figures `figures` of `day` in `repo` (`/work/api` unless given), each line a
// read of its own.
type Day = { day: string; figures: Record<string, number>; harness?: string; repo?: string };

async function storeWith(days: Day[]) {
  store = await openStore(tempHome());
  days.forEach(({ day, figures, harness = 'omp', repo = '/work/api' }, i) => {
    const file = { host: 'local', harness, path: `/${i}.jsonl`, pos: 1, size: 1, mtimeMs: 1, version: HISTORY_VERSION, state: null };
    store!.saveRead(file, { session: `s${i}`, repo, lines: [{ day, model: 'm', figures: figuresOf({ calls: 1, ...figures }) }], restarted: false });
  });
  return store;
}

// `n` cold starts of `cause` writing 1,000 tokens each at 0.1 USD.
const colds = (cause: string, n: number, cost = 0.1) => {
  const name = cause[0].toUpperCase() + cause.slice(1);
  return { [`cold${name}`]: n, [`coldTokens${name}`]: n * 1000, [`coldCost${name}`]: n * cost };
};

describe('the hit rate and its parts', () => {
  test('the tokens read, written and sent not cached, and the hit rate of them', async () => {
    const view = cacheView(await storeWith([{ day: '2026-11-28', figures: { read: 600, write: 300, uncached: 100 } }]), 'week', NOW);

    assert.deepEqual(view.parts, { read: 600, write: 300, uncached: 100 });
    assert.equal(view.hitRate, 0.6);
  });

  test('the parts are n/a without a model call that read, wrote or sent anything', async () => {
    const view = cacheView(await storeWith([]), 'week', NOW);

    assert.deepEqual(view.parts, { read: 'n/a', write: 'n/a', uncached: 'n/a' });
  });
});

describe('the previous period', () => {
  test('the hit rate changes by points, the cold starts and tokens as a share', async () => {
    const s = await storeWith([
      { day: '2026-11-18', figures: { read: 500, write: 500, ...colds('expired', 4) } }, // the 7 days before: 15 to 21
      { day: '2026-11-27', figures: { read: 800, write: 200, ...colds('expired', 5), ...colds('model', 1) } },
    ]);

    const { deltas, previous } = cacheView(s, 'week', NOW);

    assert.equal(previous.hitRate, 0.5);
    assert.ok(Math.abs((deltas.hitRate as number) - 0.3) < 1e-9);
    assert.equal(deltas.cold, 0.5);
    assert.equal(deltas.tokens, 0.5);
    assert.ok(Math.abs((deltas.cost as number) - 0.5) < 1e-9);
  });

  test('n/a without a previous period, and for a cost it cannot be told', async () => {
    const none = cacheView(await storeWith([{ day: '2026-11-28', figures: { read: 1, ...colds('expired', 1) } }]), 'week', NOW);
    assert.deepEqual(none.deltas, { hitRate: 'n/a', cold: 'n/a', tokens: 'n/a', cost: 'n/a' });
    assert.equal(none.previous.hitRate, 'n/a');
    store!.close();

    // no cold start before: a change from 0 is no share; and a harness that logs no cost has none
    const zero = cacheView(await storeWith([{ day: '2026-11-28', figures: { read: 1, ...colds('expired', 1) } }, { day: '2026-11-20', figures: { read: 1 } }]), 'week', NOW);
    assert.equal(zero.deltas.cold, 'n/a');
    assert.equal(zero.deltas.hitRate, 0);
  });
});

describe('the cold starts', () => {
  test('their totals, and each cause with its share of the cold starts, 1 over all', async () => {
    const view = cacheView(
      await storeWith([{ day: '2026-11-28', figures: { ...colds('expired', 6), ...colds('model', 3), ...colds('other', 1) } }]),
      'week',
      NOW,
    );

    assert.equal(view.cold.count, 10);
    assert.equal(view.cold.tokens, 10_000);
    assert.ok(Math.abs((view.cold.cost as number) - 1) < 1e-9);
    assert.deepEqual(
      view.causes.map(({ cause, share }) => [cause, share]),
      [['expired', 0.6], ['model', 0.3], ['thinking', 0], ['compaction', 0], ['other', 0.1]],
    );
  });

  test('the cost total is n/a when a cause cost is, none when no cold start has one, and sums those that do', async () => {
    const na = cacheView(await storeWith([{ day: '2026-11-28', figures: { ...colds('expired', 2), coldCostNaExpired: 1, ...colds('model', 1) } }]), 'week', NOW);
    assert.equal(na.cold.cost, 'n/a');
    store!.close();

    const unlogged = cacheView(await storeWith([{ day: '2026-11-28', figures: { coldExpired: 2, coldTokensExpired: 2000, coldUnpricedExpired: 2 } }]), 'week', NOW);
    assert.equal(unlogged.cold.cost, null);
    assert.equal(unlogged.cold.count, 2);
    store!.close();

    const some = cacheView(await storeWith([{ day: '2026-11-28', figures: { ...colds('expired', 2), coldExpired: 2, coldUnpricedModel: 1, coldModel: 1 } }]), 'week', NOW);
    assert.ok(Math.abs((some.cold.cost as number) - 0.2) < 1e-9);
  });

  test('the cold starts by day stacked by the costliest repos that had one, each at its place among them, and others', async () => {
    // seven repos, /r1 the costliest; /r1, /r3 and /r7, the cheapest, have cold starts
    const costs = [7, 6, 5, 4, 3, 2, 1].map((cost, i): Day => ({ day: '2026-11-25', repo: `/r${i + 1}`, figures: { cost } }));
    const view = cacheView(
      await storeWith([
        ...costs,
        { day: '2026-11-26', repo: '/r1', figures: colds('expired', 2) },
        { day: '2026-11-27', repo: '/r3', figures: { ...colds('expired', 1), ...colds('compaction', 3) } },
        { day: '2026-11-27', repo: '/r7', figures: colds('model', 1) },
      ]),
      'week',
      NOW,
    );

    const stack = view.stack!;
    assert.deepEqual(stack.series, [
      { name: '/r1', short: 'r1', provider: null, place: 0 },
      { name: '/r3', short: 'r3', provider: null, place: 2 },
      { name: 'others', short: 'others', provider: null, place: null },
    ]);
    assert.equal(stack.points.length, 7);
    assert.deepEqual(stack.points.find(({ key }) => key === '2026-11-27'), { key: '2026-11-27', total: 5, values: [0, 4, 1] });
    assert.deepEqual(stack.points.find(({ key }) => key === '2026-11-28'), { key: '2026-11-28', total: 0, values: [0, 0, 0] });
    assert.equal(
      stack.points.reduce((sum, { total }) => sum + (total as number), 0),
      view.cold.count,
    );
    assert.equal(
      view.causes.reduce((sum, { cold }) => sum + (cold as number), 0),
      view.cold.count,
    );
  });

  test('a Year stacks by month, a Day not at all, and a range without a cold start has no series', async () => {
    const s = await storeWith([{ day: '2026-10-05', figures: colds('model', 2) }, { day: '2026-11-05', figures: colds('model', 1) }]);

    const year = cacheView(s, 'year', NOW).stack!;
    assert.equal(year.points.find(({ key }) => key === '2026-10')!.total, 2);
    assert.equal(year.points.find(({ key }) => key === '2026-11')!.total, 1);
    assert.equal(cacheView(s, 'day', NOW).stack, null);
    store!.close();

    assert.deepEqual(cacheView(await storeWith([]), 'week', NOW).stack!.series, []);
  });
});

describe('the breakdown of each day', () => {
  test("A heavy Cache month stays under Orca's limit", async () => {
    const LIMIT = 1_048_576;
    store = await openStore(tempHome());
    // the 30 days of the Month that ends on 28 November, each with 40 repos with cold starts of every miss cause
    const days = Array.from({ length: 30 }, (_, i) => {
      const at = new Date(2026, 9, 30 + i);
      return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;
    });
    const every = ['expired', 'model', 'thinking', 'compaction', 'other'].reduce((sum, cause, k) => ({ ...sum, ...colds(cause, k + 1) }), {});
    for (let r = 0; r < 40; r++) {
      const file = { host: 'local', harness: 'omp', path: `/${r}.jsonl`, pos: 1, size: 1, mtimeMs: 1, version: HISTORY_VERSION, state: null };
      const lines = days.map((day) => ({ day, model: 'm', figures: figuresOf({ calls: 3, cost: 1 + r, read: 20_000, write: 5_000, uncached: 4_000, ...every }) }));
      store.saveRead(file, { session: `s${r}`, repo: `https://git.example.com/a-team-of-${r}/a-service-with-a-long-name-${r}.git`, lines, restarted: false });
    }

    const view = cacheView(store, 'month', NOW);

    assert.equal(view.days!.length, 30);
    for (const { repos } of view.days!) assert.deepEqual(repos.map(({ name }) => name).slice(5), ['others']);
    assert.ok(Buffer.byteLength(JSON.stringify(view)) < LIMIT, String(Buffer.byteLength(JSON.stringify(view))));
  });
});

describe('the returns by time away', () => {
  test('each band says the share of its returns that found the cache cold, n/a without a return', async () => {
    const view = cacheView(
      await storeWith([{ day: '2026-11-28', figures: { returnsUnder5: 10, returnsColdUnder5: 1, returnsOver60: 4, returnsColdOver60: 4 } }]),
      'week',
      NOW,
    );

    assert.deepEqual(
      view.away.map(({ band, coldShare }) => [band, coldShare]),
      [['under5', 0.1], ['to60', 'n/a'], ['over60', 1]],
    );
  });
});
