// The data engineering of the Spend tab's view (src/history/views.ts) that the page only draws:
// the previous period and the change against it, the short names of repos and models, the shares
// of a list, and the stacks of the cost over time. Over the real store in a temporary home, written
// to directly as the store's own tests do.
import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import { LINE_FIGURES } from '../../src/core/insights.js';
import { HISTORY_VERSION, openStore, type Store } from '../../src/history/store.ts';
import { modelParts, shortRepo, spendView } from '../../src/history/views.ts';
import { tempHome } from '../helpers/files.ts';

let store: Store | undefined;
afterEach(() => {
  store?.close();
  store = undefined;
});

// The clock of these tests: 2026-11-28 15:00 local time.
const NOW = new Date(2026, 10, 28, 15).getTime();

const figuresOf = (some: Record<string, number>) => ({ ...Object.fromEntries(LINE_FIGURES.map((name) => [name, 0])), ...some });

// A line of `model` on `day`: one call of `cost` USD (n/a when `cost` is null) and `tokens`, with
// the other daily line figures `more`.
type Spent = { day: string; model?: string; cost: number | null; tokens?: number; repo?: string; session?: string; more?: Record<string, number> };

// A store holding the lines `spent`, each as a read of its own.
async function storeWith(spent: Spent[]) {
  store = await openStore(tempHome());
  spent.forEach(({ day, model = 'm', cost, tokens = 100, repo = '/work/api', session = 's', more = {} }, i) => {
    const file = { host: 'local', harness: 'omp', path: `/${i}.jsonl`, pos: 1, size: 1, mtimeMs: 1, version: HISTORY_VERSION, state: null };
    const figures = figuresOf({ calls: 1, tokens, cost: cost ?? 0, costNa: cost === null ? 1 : 0, ...more });
    store!.saveRead(file, { session, repo, lines: [{ day, model, figures }], restarted: false });
  });
  return store;
}

describe('short names', () => {
  test('a repo is its origin as owner/name, or its folder as the last segment', () => {
    assert.deepEqual(
      [
        'https://git.swf.i.mercedes-benz.com/pub/level5.git',
        'git@github.com:jeffujioka/spyhop.git',
        'ssh://git@host:2222/team/proj/service.git',
        '/Users/JFUJIOK/projects/jeffujioka',
        '/home/jfujiok/mbition/x/y/mbconfighubservice/',
        '/tmp/scratch',
        'r1',
        '/',
        'n/a',
      ].map(shortRepo),
      ['pub/level5', 'jeffujioka/spyhop', 'proj/service', 'jeffujioka', 'mbconfighubservice', 'scratch', 'r1', '/', 'n/a'],
    );
  });

  test('a model is its id, the provider apart as a short chip name', () => {
    assert.deepEqual(modelParts('github-copilot/claude-opus-5.5'), { short: 'claude-opus-5.5', provider: 'copilot' });
    assert.deepEqual(modelParts('anthropic/claude-opus-5.5'), { short: 'claude-opus-5.5', provider: 'anthropic' });
    assert.deepEqual(modelParts('openrouter/meta/llama-4'), { short: 'meta/llama-4', provider: 'openrouter' });
    assert.deepEqual(modelParts('claude-opus-5-5'), { short: 'claude-opus-5-5', provider: null });
    assert.deepEqual(modelParts('n/a'), { short: 'n/a', provider: null });
  });
});

describe('the previous period', () => {
  test('Week is the 7 days before, and the change is a share of those', async () => {
    const s = await storeWith([
      { day: '2026-11-15', cost: 4 }, // the week before: 15 to 21
      { day: '2026-11-21', cost: 4 },
      { day: '2026-11-22', cost: 6 }, // this week: 22 to 28
      { day: '2026-11-28', cost: 6 },
    ]);

    const view = spendView(s, 'week', NOW, null);

    assert.equal(view.cost, 12);
    assert.equal(view.previousCost, 8);
    assert.equal(view.deltas.cost, 0.5);
    assert.equal(view.deltas.tokens, 0);
    assert.equal(view.deltas.calls, 0);
  });

  test('Day is yesterday, Month the 30 days before, Year the twelve months before', async () => {
    const s = await storeWith([
      { day: '2026-11-27', cost: 4 },
      { day: '2026-11-28', cost: 1 },
      { day: '2026-10-20', cost: 2 }, // the 30 days to 28 Nov begin on 30 Oct; the 30 before them end on 29 Oct
      { day: '2025-06-01', cost: 10 }, // the year before: Dec 2024 to Nov 2025
      { day: '2026-06-01', cost: 5 },
    ]);

    assert.equal(spendView(s, 'day', NOW, null).deltas.cost, -0.75);
    assert.equal(spendView(s, 'month', NOW, null).previousCost, 2 + 0);
    assert.equal(spendView(s, 'year', NOW, null).previousCost, 10);
    assert.equal(spendView(s, 'year', NOW, null).deltas.cost, (12 - 10) / 10);
  });

  test('n/a without a previous period, and when it cost nothing or cannot be read', async () => {
    const none = spendView(await storeWith([{ day: '2026-11-28', cost: 3 }]), 'week', NOW, null);
    assert.deepEqual(none.deltas, { cost: 'n/a', tokens: 'n/a', calls: 'n/a' });
    assert.equal(none.previousCost, 'n/a');
    store!.close();

    const free = spendView(await storeWith([{ day: '2026-11-28', cost: 3 }, { day: '2026-11-20', cost: 0 }]), 'week', NOW, null);
    assert.equal(free.deltas.cost, 'n/a');
    assert.equal(free.deltas.calls, 0);
    store!.close();

    const unread = spendView(await storeWith([{ day: '2026-11-28', cost: 3 }, { day: '2026-11-20', cost: null }]), 'week', NOW, null);
    assert.equal(unread.previousCost, 'n/a');
    assert.equal(unread.deltas.cost, 'n/a');
    assert.equal(unread.deltas.tokens, 0);
  });

  test('the change is n/a when this period holds a cost that cannot be read', async () => {
    const view = spendView(await storeWith([{ day: '2026-11-28', cost: 3 }, { day: '2026-11-27', cost: null }, { day: '2026-11-20', cost: 2 }]), 'week', NOW, null);

    assert.equal(view.cost, 'n/a');
    assert.equal(view.deltas.cost, 'n/a');
    // what could be read is still known, for the "at least" line
    assert.equal(view.costAtLeast, 3);
  });
});

describe('the lists', () => {
  test('rows carry short names and shares that sum to 1, n/a rows last without a share', async () => {
    const s = await storeWith([
      { day: '2026-11-28', cost: 6, repo: 'https://git.example.com/pub/level5.git', model: 'github-copilot/claude-opus-5.5' },
      { day: '2026-11-28', cost: 3, repo: '/home/j/proj/api', model: 'claude-opus-5-5' },
      { day: '2026-11-28', cost: 1, repo: '/tmp/scratch', model: 'anthropic/claude-opus-5.5' },
      { day: '2026-11-28', cost: null, repo: '/tmp/unknown', model: 'mystery' },
    ]);

    const { byRepo, byModel, sideShare } = spendView(s, 'day', NOW, null);

    assert.deepEqual(
      byRepo.map(({ name, short }) => [name, short]),
      [
        ['https://git.example.com/pub/level5.git', 'pub/level5'],
        ['/home/j/proj/api', 'api'],
        ['/tmp/scratch', 'scratch'],
        ['/tmp/unknown', 'unknown'],
      ],
    );
    assert.deepEqual(byRepo.map(({ share }) => share), [0.6, 0.3, 0.1, 'n/a']);
    assert.deepEqual(byModel.map(({ short, provider }) => [short, provider]), [
      ['claude-opus-5.5', 'copilot'],
      ['claude-opus-5-5', null],
      ['claude-opus-5.5', 'anthropic'],
      ['mystery', null],
    ]);
    const sum = byModel.reduce((total, { share }) => total + (share === 'n/a' ? 0 : share), 0);
    assert.ok(Math.abs(sum - 1) < 1e-9);
    assert.equal(sideShare, 'n/a');
  });
});

describe('the stacks of the cost over time', () => {
  test('the five costliest repos and the rest as others, each bucket summing to its cost line', async () => {
    const costs = { r1: 7, r2: 6, r3: 5, r4: 4, r5: 3, r6: 2, r7: 1 };
    const s = await storeWith([
      ...Object.entries(costs).map(([repo, cost]) => ({ day: '2026-11-27', repo, cost })),
      { day: '2026-11-28', repo: 'r7', cost: 0.5 },
      { day: '2026-11-28', repo: 'r1', cost: 0.25 },
    ]);

    const { chart } = spendView(s, 'week', NOW, null);

    assert.deepEqual(chart!.series.map(({ name }) => name), ['r1', 'r2', 'r3', 'r4', 'r5', 'others']);
    assert.equal(chart!.points.length, 7);
    const day27 = chart!.points.find(({ key }) => key === '2026-11-27')!;
    assert.deepEqual(day27.values, [7, 6, 5, 4, 3, 3]);
    for (const { total, values } of chart!.points) {
      assert.ok(Math.abs((total as number) - values.reduce<number>((sum, v) => sum + (v as number), 0)) < 1e-9);
    }
    const day28 = chart!.points.at(-1)!;
    assert.deepEqual([day28.total, day28.values], [0.75, [0.25, 0, 0, 0, 0, 0.5]]);
    assert.equal(chart!.points[0].total, 0);
  });

  test('five repos or fewer have no others, and a bucket with a cost n/a is n/a in its series and total', async () => {
    const s = await storeWith([
      { day: '2026-11-27', repo: 'a', cost: 2 },
      { day: '2026-11-27', repo: 'b', cost: null },
      { day: '2026-11-28', repo: 'a', cost: 1 },
    ]);

    const { chart } = spendView(s, 'week', NOW, null);

    assert.deepEqual(chart!.series.map(({ name }) => name), ['a', 'b']);
    const day27 = chart!.points.find(({ key }) => key === '2026-11-27')!;
    assert.deepEqual([day27.total, day27.values], ['n/a', [2, 'n/a']]);
    assert.deepEqual(chart!.points.at(-1)!.values, [1, 0]);
  });

  test('Day has no stack, Year has twelve buckets by month', async () => {
    const s = await storeWith([{ day: '2026-11-28', cost: 1 }, { day: '2026-03-10', cost: 2 }]);

    assert.equal(spendView(s, 'day', NOW, null).chart, null);
    const year = spendView(s, 'year', NOW, null).chart!;
    assert.equal(year.points.length, 12);
    assert.equal(year.points.find(({ key }) => key === '2026-03')!.total, 2);
  });
});

describe('the cost parts, an estimate', () => {
  // A Copilot line costing $2.60 that read 1,000,000 tokens from the cache, wrote 300,000 to it, of
  // which its cold starts wrote 100,000 again at a stored $0.50, sent none not cached and output 10,000.
  const copilotLine: Spent = {
    day: '2026-11-28',
    model: 'github-copilot/claude-opus-5.5',
    cost: 2.6,
    more: { read: 1_000_000, write: 300_000, uncached: 0, output: 10_000, coldExpired: 1, coldTokensExpired: 100_000, coldCostExpired: 0.5 },
  };
  const close = (actual: unknown[], expected: number[]) => {
    assert.equal(actual.length, expected.length);
    actual.forEach((v, i) => assert.ok(typeof v === 'number' && Math.abs(v - expected[i]) < 1e-9, `part ${i}: ${String(v)} is not ${expected[i]}`));
  };

  test('Cost parts add up to the logged cost', async () => {
    const { parts } = spendView(await storeWith([copilotLine]), 'week', NOW, null);

    assert.deepEqual(parts!.series.map(({ short }) => short), ['cold-start rewrites', 'other cache writes', 'cache reads', 'input not cached', 'output', 'not split']);
    assert.equal(parts!.points.length, 7);
    const day = parts!.points.at(-1)!;
    assert.equal(day.key, '2026-11-28');
    close(day.values, [0.5, 1.5, 0.3, 0, 0.3, 0]);
    assert.ok(Math.abs((day.total as number) - 2.6) < 1e-9);
  });

  test('A model the table does not price is not split', async () => {
    const claude: Spent = { day: '2026-11-28', model: 'claude-opus-5-5', cost: 3, more: { read: 1_000_000, write: 300_000, output: 10_000 } };
    const { parts } = spendView(await storeWith([claude]), 'week', NOW, null);

    close(parts!.points.at(-1)!.values, [0, 0, 0, 0, 0, 3]);
  });

  test('A line without a logged cost is split into no part', async () => {
    // a daily line of its own, of another repo, as a line of the same repo and model would sum into the first
    const unlogged: Spent = { ...copilotLine, cost: null, repo: '/work/web', session: 't' };
    const { parts } = spendView(await storeWith([copilotLine, unlogged]), 'week', NOW, null);

    const day = parts!.points.at(-1)!;
    close(day.values, [0.5, 1.5, 0.3, 0, 0.3, 0]);
    assert.equal(day.total, 'n/a');
  });

  test('A line the table puts at 0 but for its cold starts is not split', async () => {
    // Kimi K3 writes to the cache at 0, and this line did nothing but write to it
    const kimi: Spent = { day: '2026-11-28', model: 'github-copilot/kimi-k3', cost: 0.4, more: { write: 300_000, coldExpired: 1, coldTokensExpired: 100_000, coldCostExpired: 0.1 } };
    const { parts } = spendView(await storeWith([kimi]), 'week', NOW, null);

    close(parts!.points.at(-1)!.values, [0, 0, 0, 0, 0, 0.4]);
  });

  test('A line costing less than its cold-start rewrites is not split', async () => {
    const under: Spent = { ...copilotLine, cost: 0.3 };
    const { parts } = spendView(await storeWith([under]), 'week', NOW, null);

    close(parts!.points.at(-1)!.values, [0, 0, 0, 0, 0, 0.3]);
  });

  test('A line writing fewer tokens to the cache than its cold starts is not split', async () => {
    const odd: Spent = { ...copilotLine, more: { ...copilotLine.more, write: 50_000 } };
    const { parts } = spendView(await storeWith([odd]), 'week', NOW, null);

    close(parts!.points.at(-1)!.values, [0, 0, 0, 0, 0, 2.6]);
  });

  test('Year has the cost parts of each month, Day none', async () => {
    const march: Spent = { ...copilotLine, day: '2026-03-10', session: 't' };
    const s = await storeWith([copilotLine, march]);
    const { parts } = spendView(s, 'year', NOW, null);

    assert.equal(parts!.points.length, 12);
    for (const month of ['2026-03', '2026-11']) close(parts!.points.find(({ key }) => key === month)!.values, [0.5, 1.5, 0.3, 0, 0.3, 0]);
    close(parts!.points.find(({ key }) => key === '2026-04')!.values, [0, 0, 0, 0, 0, 0]);
    assert.equal(spendView(s, 'day', NOW, null).parts, null);
  });
});

describe("range answers under Orca's limit", () => {
  // Orca's limit on a request's answer (MAX_ANSWER_BYTES of scripts/frame-check.sh).
  const LIMIT = 1_048_576;

  test("A heavy Spend month stays under Orca's limit", async () => {
    store = await openStore(tempHome());
    // the 30 days of the Month that ends on 28 November, each with 40 repos of 12 models each
    const days = Array.from({ length: 30 }, (_, i) => {
      const at = new Date(2026, 9, 30 + i);
      return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;
    });
    for (let r = 0; r < 40; r++) {
      const file = { host: 'local', harness: 'omp', path: `/${r}.jsonl`, pos: 1, size: 1, mtimeMs: 1, version: HISTORY_VERSION, state: null };
      const lines = days.flatMap((day) =>
        Array.from({ length: 12 }, (_, m) => ({
          day,
          model: `github-copilot/a-model-with-a-long-name-${m}`,
          figures: figuresOf({ calls: 3, tokens: 30_000, cost: 1 + r + m / 100, read: 20_000, write: 5_000, uncached: 4_000, output: 1_000 }),
        })),
      );
      store.saveRead(file, { session: `s${r}`, repo: `https://git.example.com/a-team-of-${r}/a-service-with-a-long-name-${r}.git`, lines, restarted: false });
    }

    const view = spendView(store, 'month', NOW, null);

    assert.equal(view.days!.length, 30);
    for (const { repos } of view.days!) {
      assert.deepEqual(repos.map(({ name }) => name).slice(5), ['others']);
      for (const { models } of repos) assert.deepEqual(models.map(({ name }) => name).slice(4), ['others']);
    }
    assert.ok(Buffer.byteLength(JSON.stringify(view)) < LIMIT, String(Buffer.byteLength(JSON.stringify(view))));
  });
});
