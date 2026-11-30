// The Health tab: the failed model calls by type, Orca host and provider, the retries that
// recovered, the typical and slow reply time, the output cut at the maximum length and the
// thinking tokens by model: the real worker's answer from the history store, which its first
// catch-up filled from omp, Claude Code and opencode session files under a temporary home
// (test/helpers/history.ts), drawn and read through the markup's conventions
// (test/helpers/markup.ts). The Orca host starfish-bs is reached through the stand-in `ssh`.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { workspace, opencodeSession, type OpencodeCall } from '../helpers/agent-cards.ts';
import { tempHome } from '../helpers/files.ts';
import { LINE_FIGURES } from '../../src/core/insights.js';
import { healthTab } from '../../src/live/health.ts';
import { STYLE } from '../../src/live/style.ts';
import type { HealthView, RangeAnswer } from '../../src/protocol.ts';
import { HISTORY_VERSION, openStore, STORE_FILE } from '../../src/history/store.ts';
import { healthView } from '../../src/history/views.ts';
import { caughtUp, rangeOf } from '../helpers/history.ts';
import { claudeSession, ompSession, mountOn, type OmpCall, openLive, openOnFleet } from '../helpers/live.ts';
import { attr, barsOf, figure, parts, text } from '../helpers/markup.ts';
import { hostListOf, environmentListOf, LOCAL_HOST, STARFISH_LISTS } from '../helpers/orca-answers.ts';
import type { HostWorkspace } from '../helpers/orca-host.ts';

// The clock of these tests: 2026-11-28 15:00 UTC.
const CLOCK = Date.parse('2026-11-28T15:00:00.000Z');

// Epoch ms of `time` (HH:MM, or HH:MM:SS) on 2026-11-27, UTC.
const at = (time: string) => Date.parse(`2026-11-27T${time.length === 5 ? `${time}:00` : time}.000Z`);

const COPILOT = { provider: 'github-copilot', model: 'claude-opus-5.5' };
const COPILOT_MODEL = 'github-copilot/claude-opus-5.5';

// An omp model call at `time` that ended without failure, which took 1 s.
const call = (time: string, more: Partial<OmpCall> = {}): OmpCall => ({ at: at(time), uncached: 10, output: 5, cost: 0.1, duration: 1000, ...more });

// A model call of omp that failed with `error` and spent no tokens.
const failed = (time: string, error: string, more: Partial<OmpCall> = {}): OmpCall => ({ at: at(time), stop: 'error', error, ...more });

// The Health tab of Week once its first catch-up has read what `prepare` wrote under the home.
const healthOf = (prepare: (home: string) => void) => rangeOf([], { tab: 'health', range: 'week', now: CLOCK, prepare }).then(({ html }) => html);

// The omp session of the folder `api` that logs `calls`.
const omp = (calls: OmpCall[]) => (home: string) => ompSession(home, join(home, 'api'), { title: 'api', calls });

// The opencode session of the folder `web` through `provider` on `model`.
const opencode = (calls: OpencodeCall[], provider = 'anthropic', model = 'claude-opus-5.5') => (home: string) =>
  opencodeSession(home, join(home, 'web'), { provider, model, cost: 0, calls });

// An opencode model call that failed with `error` and spent no tokens.
const NONE = { uncached: 0, read: 0, write: 0, output: 0, finish: 'error' as string | null };

// The seconds a figure of a reply time reads.
const seconds = (html: string, name: string) => {
  const words = figure(html, name);
  assert.match(words ?? '', /^\d+\.\d+s$/, name);
  return parseFloat(words!);
};

// The rows of the reply times: each model's name and its typical and slow time as drawn.
const replyRows = (html: string) =>
  parts(parts(html, 'data-list', 'replies')[0] ?? '', 'data-name').map((row) => {
    const name = attr(row, 'data-name')!;
    return `${name} ${figure(row, `typical-${name}`)} ${figure(row, `slow-${name}`)}`;
  });

test('Network errors on one Orca host', async () => {
  const remoteHome = tempHome();
  const infra: HostWorkspace = { project: 'infra', name: 'main', agents: ['working'], hostId: 'ssh:starfish-bs', sessionId: 's1', title: 'π - Deploy it' };
  let home = '';
  const opened = await openOnFleet([infra], {
    now: CLOCK,
    homes: { 'starfish-bs': remoteHome },
    orca: STARFISH_LISTS,
    prepare: (made) => {
      home = made;
      // starfish-bs: 3 omp calls through github-copilot that failed on the network
      ompSession(remoteHome, workspace(made, 'infra-main'), {
        title: 'Deploy it',
        calls: ['10:00', '10:01', '10:02'].map((time) => failed(time, "Couldn't reach copilot-api (getaddrinfo ENOTFOUND)", COPILOT)),
      });
      // this computer: a Claude Code call that failed with 401
      claudeSession(made, join(made, 'web'), { calls: [{ at: at('10:00'), apiError: { status: 401 } }] });
    },
  });
  await caughtUp(home);
  await opened.openTab('health', 'week');

  const html = opened.html();
  assert.deepEqual(barsOf(html, 'failed-type'), ['network 3', 'auth 1']);
  assert.deepEqual(barsOf(html, 'failed-host'), ['starfish-bs 3', 'local 1']);
  assert.deepEqual(barsOf(html, 'failed-provider'), ['github-copilot 3', 'n/a 1']);
  assert.equal(figure(html, 'failed'), '4');
});

test('opencode error types', async () => {
  const html = await healthOf(
    opencode([
      { ...NONE, at: at('10:00'), error: { type: 'provider.transport' } },
      { ...NONE, at: at('10:01'), error: { type: 'provider.auth', status: 401 } },
      { ...NONE, at: at('10:02'), error: { type: 'provider.invalid-request', status: 404 } },
    ]),
  );

  assert.deepEqual(barsOf(html, 'failed-type'), ['network 1', 'auth 1', 'not found 1']);
});

test('Interrupted model calls', async () => {
  const html = await healthOf((home) => {
    omp([call('10:00', { stop: 'aborted', error: 'Interrupted by user', uncached: 0, output: 0, cost: undefined })])(home);
    opencode([{ ...NONE, at: at('10:00'), finish: null, error: { type: 'aborted' } }])(home);
  });

  assert.equal(figure(html, 'failed'), '0');
  assert.deepEqual(barsOf(html, 'failed-type'), []);
});

test('Retries of omp and opencode', async () => {
  const html = await healthOf((home) => {
    omp([call('10:00', { recovered: true })])(home);
    opencode([
      { uncached: 10, read: 0, write: 0, output: 5, at: at('10:00'), retry: true },
      { uncached: 10, read: 0, write: 0, output: 5, at: at('10:01'), retry: true },
      { ...NONE, at: at('10:02'), error: { type: 'provider.transport' }, retry: true },
    ])(home);
  });

  assert.equal(figure(html, 'retries'), '3');
});

test('Typical and slow', async () => {
  const replies = (time: string, count: number, duration: number) => Array.from({ length: count }, (_, i) => call(time, { at: at(time) + i * 1000, duration, ...COPILOT }));
  const html = await healthOf(omp([...replies('10:00', 60, 1000), ...replies('11:00', 35, 3000), ...replies('12:00', 5, 20_000)]));

  const typical = seconds(html, `typical-${COPILOT_MODEL}`);
  const slow = seconds(html, `slow-${COPILOT_MODEL}`);
  assert.ok(typical >= 0.9 && typical <= 1.1, String(typical));
  assert.ok(slow >= 2.7 && slow <= 3.3, String(slow));
});

test('Reply times of Claude Code', async () => {
  const html = await healthOf((home) =>
    claudeSession(home, join(home, 'cc'), {
      model: 'claude-opus-5-5',
      calls: [{ at: at('10:00:08'), output: 5, tools: [{ name: 'read', answered: at('10:00:09') }] }, { at: at('10:00:15'), output: 5 }],
    }),
  );

  for (const name of ['typical', 'slow']) {
    const reply = seconds(html, `${name}-claude-opus-5-5`);
    assert.ok(reply >= 5.4 && reply <= 6.6, `${name} ${reply}`);
  }
});

test('opencode calls cut at the maximum length', async () => {
  const html = await healthOf((home) => {
    opencodeSession(home, join(home, 'web'), {
      provider: 'anthropic',
      model: 'claude-fable-5',
      cost: 2,
      callCost: 1,
      calls: [
        { uncached: 10, read: 0, write: 0, output: 5, at: at('10:00'), finish: 'length' },
        { uncached: 10, read: 0, write: 0, output: 5, at: at('10:01'), finish: 'length' },
      ],
    });
    // a model with no cut call draws no row
    omp([call('10:00', COPILOT)])(home);
  });

  assert.equal(figure(html, 'cut-anthropic/claude-fable-5'), '2 · $2.00');
  assert.deepEqual(barsOf(html, 'cut'), ['anthropic/claude-fable-5 2 · $2.00']);
});

test('Claude Code calls cut at the maximum length have no cost', async () => {
  const html = await healthOf((home) => claudeSession(home, join(home, 'cc'), { model: 'claude-opus-5-5', calls: [{ at: at('10:00'), output: 5, stop: 'max_tokens' }] }));

  assert.equal(figure(html, 'cut-claude-opus-5-5'), '1 · n/a');
  assert.match(text(parts(html, 'data-part', 'left-out-cut')[0]), /Claude Code/);
});

test('Thinking tokens by model', async () => {
  const html = await healthOf((home) => {
    claudeSession(home, join(home, 'cc'), { model: 'claude-opus-5-5', calls: [{ at: at('10:00'), output: 5, thinking: 183 }] });
    opencode([{ uncached: 10, read: 0, write: 0, output: 5, at: at('10:00'), reasoning: 1000 }], 'openai', 'gpt-5.4')(home);
    omp([call('10:00', COPILOT)])(home);
  });

  assert.deepEqual(barsOf(html, 'thinking'), ['openai/gpt-5.4 1,000', 'claude-opus-5-5 183', `${COPILOT_MODEL} n/a`]);
  assert.equal(figure(html, 'thinking-claude-opus-5-5'), '183');
  const [note] = parts(html, 'data-part', 'left-out-thinking');
  assert.match(text(note), /omp/);
});

test('Retries without Claude Code', async () => {
  const html = await healthOf((home) => {
    omp([call('10:00', { recovered: true }), call('10:01', { recovered: true }), call('10:02')])(home);
    claudeSession(home, join(home, 'cc'), { model: 'claude-opus-5-5', calls: [{ at: at('10:00'), output: 5 }] });
  });

  assert.equal(figure(html, 'retries'), '2');
  assert.match(text(parts(html, 'data-part', 'left-out-retries')[0]), /Claude Code/);
});

test('an empty range draws zero figures and no rows', async () => {
  const html = await healthOf(() => {});

  assert.equal(figure(html, 'failed'), '0');
  assert.equal(figure(html, 'retries'), '0');
  for (const list of ['failed-type', 'failed-host', 'failed-provider', 'replies', 'cut', 'thinking']) assert.deepEqual(barsOf(html, list), [], list);
  assert.equal(parts(html, 'data-chart').length, 0);
});

test('Every figure has a data-title and a data-meaning', async () => {
  const html = await healthOf((home) => {
    omp([call('10:00', { ...COPILOT, recovered: true }), failed('10:01', 'Connection ECONNRESET', COPILOT)])(home);
  });

  const figures = parts(html, 'data-part', 'figure');
  assert.ok(figures.length >= 6, String(figures.length));
  for (const titled of figures) {
    assert.notEqual(text(parts(titled, 'data-title')[0] ?? ''), '', titled);
    assert.notEqual(text(parts(titled, 'data-meaning')[0] ?? ''), '', titled);
  }
});

test('the range tabs keep their range when the tab changes to Health and back', async () => {
  const opened = await openLive([], { now: CLOCK });
  await opened.openTab('spend', 'month');
  await opened.openTab('health');
  const pressed = (html: string) => parts(parts(html, 'data-part', 'range')[0], 'aria-pressed', 'true').map(text);

  assert.deepEqual(pressed(opened.html()), ['Month']);
  assert.equal(attr(parts(opened.html(), 'aria-selected', 'true')[0], 'data-press'), 'tab:health');
  await opened.openTab('cache');
  assert.deepEqual(pressed(opened.html()), ['Month']);
});

test('Names are data: none draws markup', async () => {
  const remoteHome = tempHome();
  const evil = 'st"<u>x';
  const infra: HostWorkspace = { project: 'infra', name: 'main', agents: ['working'], hostId: 'ssh:starfish-bs', sessionId: 's1', title: 'π - Deploy it' };
  let home = '';
  const opened = await openOnFleet([infra], {
    now: CLOCK,
    homes: { [evil]: remoteHome },
    orca: { 'host list --json': hostListOf(LOCAL_HOST, { kind: 'ssh', id: 'starfish-bs', name: evil, selector: '--host ssh:starfish-bs', connected: true }), 'environment list --json': environmentListOf() },
    prepare: (made) => {
      home = made;
      ompSession(remoteHome, workspace(made, 'infra-main'), {
        title: 'Deploy it',
        calls: [failed('10:00', 'ENOTFOUND', { provider: 'pr"<i>v', model: 'mo"<b>d' }), call('10:01', { provider: 'pr"<i>v', model: 'mo"<b>d', stop: 'length', recovered: true })],
      });
    },
  });
  await caughtUp(home);
  await opened.openTab('health', 'week');

  const html = opened.html();
  for (const injected of ['<u>', '<i>v', '<b>d']) assert.ok(!html.includes(injected), injected);
  assert.deepEqual(barsOf(html, 'failed-host'), [`${evil} 1`]);
  assert.deepEqual(barsOf(html, 'failed-provider'), ['pr"<i>v 1']);
  for (const name of [`failed-host-${evil}`, 'failed-provider-pr"<i>v', 'typical-pr"<i>v/mo"<b>d', 'slow-pr"<i>v/mo"<b>d', 'cut-pr"<i>v/mo"<b>d', 'thinking-pr"<i>v/mo"<b>d']) {
    assert.equal(parts(html, 'data-figure', name).length, 1, name);
  }
});

test('Rows keep their order', async () => {
  const html = await healthOf((home) => {
    omp([
      failed('10:00', 'ENOTFOUND', { provider: 'b', model: 'm' }),
      failed('10:01', 'ENOTFOUND', { provider: 'a', model: 'm' }),
      failed('10:02', 'ENOTFOUND', { provider: 'c', model: 'm' }),
      failed('10:03', 'ENOTFOUND', { provider: 'c', model: 'm' }),
      call('10:04', { provider: 'z', model: 'm', stop: 'length', duration: 1000 }),
      call('10:05', { provider: 'a', model: 'm', stop: 'length', duration: 1000 }),
      call('10:06', { provider: 'm1', model: 'm', stop: 'length', duration: 1000 }),
      call('10:07', { provider: 'm1', model: 'm', stop: 'length', duration: 1000 }),
    ])(home);
  });

  // most first, equal counts by name
  assert.deepEqual(barsOf(html, 'failed-provider'), ['c 2', 'a 1', 'b 1']);
  assert.deepEqual(barsOf(html, 'failed-host'), ['local 4']);
  assert.deepEqual(barsOf(html, 'cut').map((row) => row.split(' ')[0]), ['m1/m', 'a/m', 'z/m']);
  // by model name
  assert.deepEqual(replyRows(html).map((row) => row.split(' ')[0]), ['a/m', 'm1/m', 'z/m']);
});

test('Reply times draw the typical and the slow time of a model, named once in a legend', async () => {
  const html = await healthOf(omp([call('10:00', { ...COPILOT, duration: 1000 })]));

  assert.deepEqual(replyRows(html).map((row) => row.replace(/\d+\.\d+s/g, 'T')), [`${COPILOT_MODEL} T T`]);
  const [ranges] = parts(html, 'data-name', 'Reply times');
  assert.deepEqual(parts(ranges, 'class', 'row key muted').map(text), ['typical slow']);
  assert.equal(parts(html, 'role', 'img').filter((row) => /^typical /.test(attr(row, 'aria-label') ?? '')).length, 1);
});

test('a store that cannot be opened draws n/a figures and no rows', async () => {
  // a folder where the store's file should be
  const { mounted } = await mountOn([], { now: CLOCK, prepare: (home) => mkdirSync(join(home, STORE_FILE), { recursive: true }) });
  const answer = (await mounted.request('spyhop.range', { request: 1, tab: 'health', range: 'week' })) as RangeAnswer;

  const html = healthTab(answer);
  assert.equal(figure(html, 'failed'), 'n/a');
  assert.equal(figure(html, 'retries'), 'n/a');
  assert.deepEqual(barsOf(html, 'failed-type'), []);
});

// A Health view as the worker would answer it for a range with 4 failed calls in 1,000 model calls,
// 2 of them over the network and 2 of the server, which `more` changes.
const VIEW: HealthView = {
  failed: 4,
  calls: 1000,
  rate: 0.004,
  previousFailed: 2,
  change: 1,
  chart: {
    series: [
      { name: 'https://host/pub/level5.git', short: 'pub/level5', provider: null, place: 0 },
      { name: 'others', short: 'others', provider: null, place: null },
    ],
    points: [
      { key: '2026-11-26', total: 3, values: [2, 1] },
      { key: '2026-11-27', total: 1, values: [0, 1] },
    ],
  },
  rates: [
    { key: '2026-11-26', v: 0.003 },
    { key: '2026-11-27', v: 0.001 },
  ],
  days: [
    {
      key: '2026-11-26',
      repos: [
        { name: 'https://host/pub/level5.git', short: 'pub/level5', failed: 2, rate: 0.004, types: [{ type: 'network', failed: 2 }] },
        { name: 'others', short: 'others', failed: 1, rate: 0.002, types: [{ type: 'server', failed: 1 }] },
      ],
    },
    { key: '2026-11-27', repos: [{ name: 'others', short: 'others', failed: 1, rate: 0.001, types: [{ type: 'server', failed: 1 }] }] },
  ],
  byType: [
    { name: 'network', count: 2 },
    { name: 'server', count: 2 },
  ],
  byHost: [{ name: 'local', count: 4 }],
  byProvider: [{ name: 'n/a', count: 4 }],
  retries: 1,
  retriesLeftOut: [],
  replies: [],
  axis: null,
  replyTimes: [
    { key: '2026-11-26', typical: 'n/a', slow: 'n/a' },
    { key: '2026-11-27', typical: 'n/a', slow: 'n/a' },
  ],
  cut: [],
  cutTotal: { calls: 0, cost: 0 },
  cutLeftOut: [],
  thinking: [],
  thinkingTotal: 'n/a',
  thinkingLeftOut: [],
};

const drawn = (more: Partial<HealthView> = {}, range: RangeAnswer['range'] = 'week') =>
  healthTab({ request: 1, tab: 'health', range, spend: null, cache: null, health: { ...VIEW, ...more }, notRead: [], progress: null });

test('The failed calls tile reads the rate over the model calls and the change against the previous period', () => {
  const html = drawn();

  assert.equal(figure(html, 'failed'), '4');
  assert.equal(text(parts(html, 'data-part', 'failure-rate')[0]), '0.4% of 1,000 calls');
  const [chip] = parts(parts(html, 'data-name', 'Failed model calls')[0], 'data-part', 'delta');
  assert.match(attr(chip, 'class')!, /tone-hot/);
  assert.equal(text(chip), '▲ 100%');
  assert.equal(attr(chip, 'title'), 'Against 2 the 7 days before');
  assert.equal(text(parts(drawn({ rate: 'n/a', calls: 'n/a' }), 'data-part', 'failure-rate')[0]), 'n/a');
});

test('Failed by type stays beside the chart by repo', () => {
  const html = drawn();

  // each type's row in its type's colour
  const bar = (name: string) => attr(parts(parts(html, 'data-list', 'failed-type')[0], 'data-name', name)[0], 'class')!.match(/k-\w+/)![0];
  assert.deepEqual([bar('network'), bar('server')], ['k-s1', 'k-s5']);
  // the chart's series are its repos, each in the colour of its place, none a failure type
  const [chart] = parts(html, 'data-name', 'Failures over time');
  assert.deepEqual(parts(chart, 'data-layer').map((layer) => [attr(layer, 'data-layer'), attr(layer, 'class')]), [['https://host/pub/level5.git', 'k-s1'], ['others', 'k-others']]);
  // Day has no chart
  assert.equal(parts(drawn({ chart: null, rates: null, replyTimes: null }, 'day'), 'data-name', 'Failures over time').length, 0);
});

test("The chart over time has a band of the failed share of the model calls on a scale of its own", () => {
  const [chart] = parts(drawn(), 'data-name', 'Failures over time');

  // a share of a few tenths of a percent is not drawn on a scale of 0 to 100%
  const labels = parts(chart, 'data-label').filter((label) => attr(label, 'data-band') === 'rate').map((label) => text(label));
  assert.deepEqual(labels, ['0.2%', '0.4%']);
  assert.deepEqual(parts(chart, 'data-key').filter((point) => attr(point, 'data-band') === 'rate').map((point) => attr(point, 'data-v')), ['0.003', '0.001']);
  assert.match(text(parts(chart, 'data-part', 'readout')[0]), /26 November Failed calls 3 pub\/level5 2 others 1 Share of calls 0\.3%/);
  // without a share to draw the chart is the failed calls' alone
  const [alone] = parts(drawn({ rates: null }), 'data-name', 'Failures over time');
  assert.equal(parts(alone, 'data-band-name').length, 0);
});

// A Health range with reply times and no failed call.
const REPLY_ONLY: Partial<HealthView> = {
  failed: 0,
  rate: 0,
  change: 'n/a',
  previousFailed: 'n/a',
  byType: [],
  byHost: [],
  byProvider: [],
  chart: { series: [], points: ['2026-11-26', '2026-11-27'].map((key) => ({ key, total: 0, values: [] })) },
  rates: ['2026-11-26', '2026-11-27'].map((key) => ({ key, v: 0 })),
  days: ['2026-11-26', '2026-11-27'].map((key) => ({ key, repos: [] })),
  replyTimes: [
    { key: '2026-11-26', typical: 2000, slow: 30_000 },
    { key: '2026-11-27', typical: 3000, slow: 45_000 },
  ],
};

test('Reply time band without a failed call', () => {
  const html = drawn(REPLY_ONLY);

  const [chart] = parts(html, 'data-name', 'Failures over time');
  assert.deepEqual([...new Set(parts(chart, 'data-band').map((part) => attr(part, 'data-band')))], ['reply']);
  assert.equal(parts(chart, 'data-band-name').length, 0);
  // its scale in times
  assert.ok(parts(chart, 'data-label').length > 0 && parts(chart, 'data-label').every((label) => /^\d+(\.\d+)?(ms|s|m)$/.test(text(label))), chart);
  assert.match(text(parts(chart, 'data-box')[0]), /^26 November Reply time typical 2\.0s slow 30\.0s$/);
});

test('A pinned day of a range with reply times and no failed call', () => {
  const html = healthTab({ request: 1, tab: 'health', range: 'week', spend: null, cache: null, health: { ...VIEW, ...REPLY_ONLY }, notRead: [], progress: null }, '2026-11-26');

  const [chart] = parts(html, 'data-name', 'Failures over time');
  assert.deepEqual([...new Set(parts(chart, 'data-band').map((part) => attr(part, 'data-band')))], ['reply']);
  assert.match(text(parts(chart, 'data-box')[0]), /^26 November Reply time typical 2\.0s slow 30\.0s pinned/);
  assert.equal(text(breakdownOf(html)), 'No failed model calls on this day');
});

test('Reply time lines have colours of their own, none a repo has', () => {
  const [chart] = parts(drawn({ replyTimes: REPLY_ONLY.replyTimes }), 'data-name', 'Failures over time');

  const classes = Object.fromEntries(parts(chart, 'data-layer').map((layer) => [attr(layer, 'data-layer'), attr(layer, 'class')]));
  assert.equal(classes['https://host/pub/level5.git'], 'k-s1');
  assert.deepEqual([classes.typical, classes.slow], ['k-typical', 'k-slow']);
  assert.match(STYLE, /\.k-typical \{ --k: var\(--spy-typical\); \}/);
  assert.match(STYLE, /\.k-slow \{ --k: var\(--spy-slow\); \}/);
  // in each theme a colour that no repo's place, nor others, is drawn in
  for (const theme of ['dark', 'light']) {
    const block = new RegExp(`html\\.${theme} \\{([^}]*)\\}`).exec(STYLE)![1];
    const colour = (name: string) => new RegExp(`--spy-${name}: (#[0-9a-f]{6});`).exec(block)?.[1];
    const repos = ['s1', 's2', 's3', 's4', 's5', 's6', 'others'].map(colour);
    for (const line of ['typical', 'slow']) assert.ok(colour(line) && !repos.includes(colour(line)), `${theme} ${line}: ${colour(line)}`);
  }
});

test('A range with no failed call says so and draws the tiles at 0', () => {
  const html = drawn({ failed: 0, rate: 0, change: 'n/a', previousFailed: 'n/a', byType: [], byHost: [], byProvider: [], retries: 0 });

  assert.equal(text(parts(html, 'data-part', 'empty')[0]), 'No failed model calls in this range');
  assert.equal(figure(html, 'failed'), '0');
  assert.equal(parts(html, 'data-name', 'Failures over time').length, 0);
  assert.equal(parts(html, 'data-part', 'delta').length, 0);
});

test('Reply times: the slowest 12 are named and the rest open under show all', () => {
  const replies = Array.from({ length: 14 }, (_, i) => ({ model: `p/m${i}`, short: `m${i}`, provider: 'p', typical: 1000, slow: 20_000 - i * 1000, from: 0.2, to: 0.8 }));
  const html = drawn({ replies, axis: { ticks: [{ ms: 1000, at: 0 }, { ms: 100_000, at: 1 }] } });

  const [list] = parts(html, 'data-list', 'replies');
  const [more] = parts(list, 'class', 'more-rows');
  assert.match(text(more), /^show all 14/);
  assert.equal(parts(more, 'data-name').length, 2);
  assert.equal(parts(list, 'data-name').length, 14);
  // each list mark, legend included, in the colour of its line in the chart
  assert.equal(parts(list, 'class', 'rdot k-typical').length, 14);
  assert.equal(parts(list, 'class', 'rbar k-slow').length, 14);
  const legend = parts(html, 'class', 'row key muted').find((row) => row.includes('typical'))!;
  assert.deepEqual([parts(legend, 'class', 'rdot k-typical').length, parts(legend, 'class', 'rbar k-slow').length], [1, 1]);
  assert.match(STYLE, /\.rbar \{[^}]*background: var\(--k\);/);
  assert.match(STYLE, /\.rdot \{[^}]*background: var\(--k\);/);
  assert.doesNotMatch(html, /<script/);
  // the axis names its round times once
  assert.deepEqual(parts(html, 'class', 'raxis muted').map((axis) => parts(axis, 'class', 'num').map(text)), [['1s', '100s']]);
});

test('Thinking tokens that cannot be read draw a muted n/a row with no bar', () => {
  const html = drawn({
    thinking: [
      { model: 'a/x', short: 'x', provider: 'a', tokens: 1000 },
      { model: 'b/y', short: 'y', provider: 'b', tokens: 'n/a' },
    ],
    thinkingLeftOut: ['omp'],
  });

  const [row] = parts(parts(html, 'data-list', 'thinking')[0], 'data-name', 'b/y');
  assert.match(attr(row, 'class')!, /muted/);
  assert.equal(parts(row, 'class', 'meter').length, 0);
  assert.deepEqual(barsOf(html, 'thinking'), ['a/x 1,000', 'b/y n/a']);
});

test('Long lists of models name the first 12 and open the rest under show all', () => {
  const thinking = Array.from({ length: 15 }, (_, i) => ({ model: `p/m${i}`, short: `m${i}`, provider: 'p', tokens: 1000 - i }));
  const html = drawn({ thinking });

  const [list] = parts(html, 'data-list', 'thinking');
  assert.equal(parts(list, 'data-name').length, 15);
  assert.equal(parts(parts(list, 'class', 'more-rows')[0], 'data-name').length, 3);
});

// The Health tab, with the day `pinned` pinned and the repo `picked` picked, of a Week over a
// history store written to directly, as the store's own tests do: a daily line of each repo of
// `days`' days with its figures.
async function pinnedOf(days: Record<string, Record<string, Record<string, number>>>, pinned: string, picked: string | null = null) {
  const store = await openStore(tempHome());
  try {
    Object.entries(days).forEach(([day, repos]) =>
      Object.entries(repos).forEach(([repo, figures], i) => {
        const file = { host: 'local', harness: 'omp', path: `/${day}-${i}.jsonl`, pos: 1, size: 1, mtimeMs: 1, version: HISTORY_VERSION, state: null };
        const all = { ...Object.fromEntries(LINE_FIGURES.map((name: string) => [name, 0])), ...figures };
        store.saveRead(file, { session: `${day}-${i}`, repo, lines: [{ day, model: 'p/m', figures: all }], restarted: false });
      }),
    );
    const answer: RangeAnswer = { request: 1, tab: 'health', range: 'week', spend: null, cache: null, health: healthView(store, 'week', CLOCK, null), notRead: [], progress: null };
    return healthTab(answer, pinned, picked);
  } finally {
    store.close();
  }
}

// The breakdown of the day pinned on the Health tab `html`, under its readout.
const breakdownOf = (html: string) => parts(html, 'data-part', 'breakdown')[0];

test("Pinned day's failed calls by repo and the picked repo's types", async () => {
  const level5 = 'https://host/pub/level5.git';
  const html = await pinnedOf(
    {
      '2026-11-26': {
        // 10 failed of its 5,000 calls, the failed ones too
        [level5]: { calls: 4_990, cost: 50, failNetwork: 9, failServer: 1 },
        'https://host/jeffujioka.git': { calls: 100, cost: 20, failAuth: 2 },
      },
    },
    '2026-11-26',
  );

  const breakdown = breakdownOf(html);
  const legend = parts(parts(breakdown, 'data-part', 'legend')[0], 'data-name');
  assert.deepEqual(legend.map(text), ['pub/level5 10', 'jeffujioka 2']);
  assert.deepEqual(legend.map((entry) => attr(entry, 'aria-pressed')), ['true', 'false']);
  // each repo in its colour of the chart
  const layer = parts(parts(html, 'data-chart', 'range-failed')[0], 'data-layer', level5)[0];
  const slices = parts(parts(breakdown, 'data-chart', 'donut-repo')[0], 'data-slice').map((slice) => [attr(slice, 'data-slice'), attr(slice, 'class')]);
  assert.deepEqual(slices[0], [level5, attr(layer, 'class')]);
  assert.equal(text(parts(breakdown, 'data-part', 'picked-line')[0]), 'Failed calls of pub/level5 by type · its failure rate 0.2%');
  // a column per type it had, most first, in its colour
  const columns = parts(breakdown, 'data-part', 'type');
  assert.deepEqual(
    columns.map((column) => [figure(column, 'type-failed'), text(parts(column, 'data-part', 'type-name')[0])]),
    [
      ['9', 'network'],
      ['1', 'server'],
    ],
  );
  for (const column of columns) assert.equal(attr(parts(column, 'data-part', 'type-bar')[0], 'class'), attr(layer, 'class'));
  // the other repo picked reads its own types
  const other = breakdownOf(await pinnedOf({ '2026-11-26': { [level5]: { calls: 4_990, cost: 50, failNetwork: 9, failServer: 1 }, 'https://host/jeffujioka.git': { calls: 98, cost: 20, failAuth: 2 } } }, '2026-11-26', 'https://host/jeffujioka.git'));
  assert.equal(text(parts(other, 'data-part', 'picked-line')[0]), 'Failed calls of jeffujioka by type · its failure rate 2%');
  assert.deepEqual(parts(other, 'data-part', 'type-name').map(text), ['auth']);
});

test('A pinned day without a failed call draws no donut', async () => {
  const html = await pinnedOf(
    {
      '2026-11-26': { 'https://host/pub/level5.git': { calls: 10, cost: 5, failNetwork: 1 } },
      '2026-11-27': { 'https://host/pub/level5.git': { calls: 10, cost: 5 } },
    },
    '2026-11-27',
  );

  assert.equal(text(breakdownOf(html)), 'No failed model calls on this day');
  assert.deepEqual(parts(html, 'data-chart').map((chart) => attr(chart, 'data-chart')), ['range-failed']);
});
