// The data engineering of the Health tab's view (src/history/views.ts) that the page only draws:
// the failure rate over the model calls, the change against the previous period, the failures per
// day or month stacked by type, the reply times on one log-scaled axis, and the totals of the cut
// calls and the thinking tokens. Over the real store in a temporary home, written to directly as
// the store's own tests do.
import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import { LINE_FIGURES } from '../../src/core/insights.js';
import { replyBucket } from '../../src/core/reply-times.js';
import { HISTORY_VERSION, openStore, type Store } from '../../src/history/store.ts';
import { healthView } from '../../src/history/views.ts';
import { tempHome } from '../helpers/files.ts';

let store: Store | undefined;
afterEach(() => {
  store?.close();
  store = undefined;
});

// The clock of these tests: 2026-11-28 15:00 local time.
const NOW = new Date(2026, 10, 28, 15).getTime();

const figuresOf = (some: Record<string, number>) => ({ ...Object.fromEntries(LINE_FIGURES.map((name) => [name, 0])), ...some });

// A line of `model` on `day`: its figures, and the replies it holds as reply time in ms -> how many.
type Made = { day: string; model?: string; harness?: string; figures?: Record<string, number>; replies?: Record<number, number> };

// A store holding the lines `made`, each as a read of its own.
async function storeWith(made: Made[]) {
  store = await openStore(tempHome());
  made.forEach(({ day, model = 'p/m', harness = 'omp', figures = {}, replies = {} }, i) => {
    const file = { host: 'local', harness, path: `/${i}.jsonl`, pos: 1, size: 1, mtimeMs: 1, version: HISTORY_VERSION, state: null };
    const buckets = Object.fromEntries(Object.entries(replies).map(([ms, count]) => [replyBucket(Number(ms)), count]));
    store!.saveRead(file, { session: 's', repo: '/work/api', lines: [{ day, model, figures: figuresOf(figures), replies: buckets }], restarted: false });
  });
  return store;
}

describe('the failure rate', () => {
  test('failed calls over every model call that was made, those that failed too', async () => {
    const s = await storeWith([{ day: '2026-11-27', figures: { calls: 97, failNetwork: 2, failAuth: 1 } }]);

    const view = healthView(s, 'week', NOW, null);

    assert.equal(view.failed, 3);
    assert.equal(view.calls, 100);
    assert.equal(view.rate, 0.03);
  });

  test('n/a without a call, and 0 for calls that all succeeded', async () => {
    assert.equal(healthView(await storeWith([]), 'week', NOW, null).rate, 'n/a');
    store!.close();

    const view = healthView(await storeWith([{ day: '2026-11-27', figures: { calls: 5 } }]), 'week', NOW, null);
    assert.equal(view.failed, 0);
    assert.equal(view.rate, 0);
  });
});

describe('the previous period', () => {
  test('Week is the 7 days before; the change is a share of the previous failed calls', async () => {
    const s = await storeWith([
      { day: '2026-11-15', figures: { failServer: 4 } }, // 15 to 21
      { day: '2026-11-22', figures: { failServer: 6 } }, // 22 to 28
    ]);

    const view = healthView(s, 'week', NOW, null);

    assert.equal(view.failed, 6);
    assert.equal(view.previousFailed, 4);
    assert.equal(view.change, 0.5);
  });

  test('Day is yesterday, and a year the twelve months before', async () => {
    const s = await storeWith([
      { day: '2026-11-27', figures: { failOther: 4 } },
      { day: '2026-11-28', figures: { failOther: 1 } },
      { day: '2025-06-01', figures: { failOther: 10 } },
    ]);

    assert.equal(healthView(s, 'day', NOW, null).change, -0.75);
    assert.equal(healthView(s, 'year', NOW, null).previousFailed, 10);
  });

  test('n/a without a previous period, and when nothing failed in it', async () => {
    const none = healthView(await storeWith([{ day: '2026-11-28', figures: { failOther: 2 } }]), 'week', NOW, null);
    assert.equal(none.previousFailed, 'n/a');
    assert.equal(none.change, 'n/a');
    store!.close();

    const clean = healthView(await storeWith([{ day: '2026-11-28', figures: { failOther: 2 } }, { day: '2026-11-20', figures: { calls: 3 } }]), 'week', NOW, null);
    assert.equal(clean.previousFailed, 0);
    assert.equal(clean.change, 'n/a');
  });
});

describe('failures over time', () => {
  test('stacked by type per day, each bucket total equal to its failed calls, whose sum is the failed figure', async () => {
    const s = await storeWith([
      { day: '2026-11-24', figures: { failNetwork: 2, failServer: 1 } },
      { day: '2026-11-24', model: 'q/n', figures: { failNetwork: 1 } },
      { day: '2026-11-26', figures: { failAuth: 5 } },
    ]);

    const { chart, failed } = healthView(s, 'week', NOW, null);

    assert.deepEqual(chart!.series.map(({ name }) => name), ['network', 'auth', 'server']);
    assert.equal(chart!.points.length, 7);
    const bucket = (key: string) => chart!.points.find((point) => point.key === key)!;
    assert.deepEqual(bucket('2026-11-24').values, [3, 0, 1]);
    assert.deepEqual(bucket('2026-11-26').values, [0, 5, 0]);
    assert.equal(bucket('2026-11-25').total, 0);
    for (const { total, values } of chart!.points) assert.equal(total, values.reduce((sum: number, v) => sum + (v as number), 0));
    assert.equal(chart!.points.reduce((sum, { total }) => sum + (total as number), 0), failed);
  });

  test('a Year stacks by month; Day has no chart; no failure, no series', async () => {
    const s = await storeWith([{ day: '2026-10-03', figures: { failRateLimit: 2 } }, { day: '2026-11-03', figures: { failRateLimit: 1, failNotFound: 1 } }]);

    const year = healthView(s, 'year', NOW, null).chart!;
    assert.equal(year.points.length, 12);
    assert.deepEqual(year.series.map(({ name }) => name), ['not found', 'rate limit']);
    assert.deepEqual(year.points.find(({ key }) => key === '2026-11')!.values, [1, 1]);
    assert.equal(healthView(s, 'day', NOW, null).chart, null);

    const calm = healthView(await storeWith([{ day: '2026-11-27', figures: { calls: 3 } }]), 'week', NOW, null);
    assert.deepEqual(calm.chart!.series, []);
  });

  test('the failure rate per bucket: failed over the calls made, 0 for calls without failure, n/a without a line; null for Day', async () => {
    const s = await storeWith([
      { day: '2026-11-24', figures: { calls: 6, failNetwork: 1, failServer: 1 } },
      { day: '2026-11-24', model: 'q/n', figures: { calls: 2 } },
      { day: '2026-11-26', figures: { failAuth: 5 } },
      { day: '2026-11-27', figures: { calls: 4 } },
    ]);

    const { rates, chart } = healthView(s, 'week', NOW, null);

    assert.deepEqual(rates!.map(({ key }) => key), chart!.points.map(({ key }) => key));
    const rate = (key: string) => rates!.find((point) => point.key === key)!.v;
    assert.equal(rate('2026-11-24'), 0.2);
    assert.equal(rate('2026-11-26'), 1);
    assert.equal(rate('2026-11-27'), 0);
    assert.equal(rate('2026-11-25'), 'n/a');
    assert.equal(healthView(s, 'day', NOW, null).rates, null);
  });
});

describe('reply times', () => {
  const ms = (seconds: number) => seconds * 1000;

  test('slowest first, ties by name, with names and positions on one log axis', async () => {
    const s = await storeWith([
      { day: '2026-11-27', model: 'github-copilot/fast', replies: { [ms(1)]: 20 } },
      { day: '2026-11-27', model: 'anthropic/slow', replies: { [ms(10)]: 90, [ms(100)]: 10 } },
      { day: '2026-11-27', model: 'plain', replies: { [ms(1)]: 20 } },
    ]);

    const { replies, axis } = healthView(s, 'week', NOW, null);

    assert.deepEqual(replies.map(({ model }) => model), ['anthropic/slow', 'github-copilot/fast', 'plain']);
    assert.deepEqual([replies[1].short, replies[1].provider, replies[2].short, replies[2].provider], ['fast', 'copilot', 'plain', null]);
    // every position is on the axis, the dot before the bar's end
    for (const { from, to } of replies) {
      assert.ok(from >= 0 && to <= 1 && from <= to, `${from} ${to}`);
    }
    // log scale: 1 s -> 10 s is as far as 10 s -> 100 s
    const [slow, fast] = [replies[0], replies[1]];
    assert.ok(Math.abs(slow.from - fast.from - (slow.to - slow.from)) < 0.1);
    assert.ok(axis!.ticks.length >= 2 && axis!.ticks.length <= 7);
    assert.equal(axis!.ticks[0].at, 0);
    assert.equal(axis!.ticks.at(-1)!.at, 1);
    assert.ok(axis!.ticks[0].ms <= Math.min(...replies.map(({ typical }) => typical as number)));
    assert.ok(axis!.ticks.at(-1)!.ms >= Math.max(...replies.map(({ slow: v }) => v as number)));
  });

  test('a single reply time still gets an axis; none gets none', async () => {
    const one = healthView(await storeWith([{ day: '2026-11-27', model: 'p/m', replies: { [ms(2)]: 5 } }]), 'week', NOW, null);
    assert.ok(one.axis!.ticks.length >= 2);
    assert.ok(one.replies[0].from >= 0 && one.replies[0].to <= 1);
    store!.close();

    const none = healthView(await storeWith([]), 'week', NOW, null);
    assert.equal(none.axis, null);
    assert.deepEqual(none.replies, []);
  });
});

describe('cut calls and thinking tokens in all', () => {
  test('the cut calls with their cost, n/a when one logged none; thinking tokens n/a without a model that logs them', async () => {
    const s = await storeWith([
      { day: '2026-11-27', model: 'a/x', figures: { calls: 3, cutCalls: 2, cutCost: 1.5, thinkingCalls: 3, thinkingTokens: 1200 } },
      { day: '2026-11-27', model: 'b/y', figures: { calls: 1, cutCalls: 1, cutCost: 0.5, thinkingCalls: 0 } },
    ]);

    const view = healthView(s, 'week', NOW, null);
    assert.deepEqual(view.cutTotal, { calls: 3, cost: 2 });
    assert.equal(view.thinkingTotal, 1200);
    store!.close();

    const unread = healthView(await storeWith([{ day: '2026-11-27', harness: 'claude', figures: { calls: 1, cutCalls: 1, cutCostNa: 1 } }]), 'week', NOW, null);
    assert.deepEqual(unread.cutTotal, { calls: 1, cost: 'n/a' });
    assert.equal(unread.thinkingTotal, 'n/a');
  });
});
