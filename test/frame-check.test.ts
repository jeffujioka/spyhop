// The frame check `scripts/frame-check.sh`, which runs the Live panel in the Orca app on this
// computer: with `--dry-run` it prints each of its `orca` command lines, in order, and runs none.
// The stand-in `orca` (test/helpers/stand-ins.ts) logs every call, so a call would show; it fails
// each command line it has no answer for, so the script stops at the first step it has none for.
// The whole run is played too, its history store made in a home of the test's own and its catch-up
// counted when the worker restarts; it waits on the panel's refresh period, a few seconds.
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { tempHome } from './helpers/files.ts';
import { answer, standIns } from './helpers/stand-ins.ts';

// The steps before the session step, answered as Orca does, with the fleet answer `fleet`.
const answeredUpToFleet = (fleet: unknown) => ({
  'plugin validate . --json': answer({}),
  'plugin check . --json': answer({ panels: [] }),
  'plugin dev watch . --json': JSON.stringify({ type: 'loaded' }),
  'plugin restart local.spyhop --json': answer({}),
  'plugin open local.spyhop --panel spyhop': '',
  'plugin dev request . spyhop.fleet --data {"request":1} --json': answer({ result: fleet }),
});

// A fleet answer with one group, named `name` as Orca names its host, of the cards `ids`.
const fleetListing = (ids: string[], name = 'local') => ({
  request: 1,
  groups: [{ id: 'local', name, count: ids.length, cards: ids.map((id) => ({ id })) }],
  counts: {},
  burn: {},
  attention: [],
});

// Runs the script from a copy in a temporary folder, so that what it records under
// `.orca/shots/` stays out of this one.
function frameCheck() {
  const folder = tempHome();
  mkdirSync(join(folder, 'scripts'));
  copyFileSync(new URL('../scripts/frame-check.sh', import.meta.url), join(folder, 'scripts', 'frame-check.sh'));
  return spawnSync('bash', [join(folder, 'scripts', 'frame-check.sh')], { encoding: 'utf8' });
}

const RESTART = 'plugin restart local.spyhop --json';

// Every step of a whole run answered as Orca does, a fleet with the card `c1`, a shot as the PNG
// `png` and the log lines `lines`; `over` replaces answers, by command line.
const RANGE = (tab: string, range: string) => `plugin dev request . spyhop.range --data {"request":3,"tab":"${tab}","range":"${range}"} --json`;
const SESSION = (data: string) => `plugin dev request . spyhop.session --data ${data} --json`;
const SESSION_C1 = SESSION('{"request":2,"card":"c1"}');
const FLEET_AGAIN = 'plugin dev request . spyhop.fleet --data {"request":3} --json';
const fleetOf = (host: string) => ({ 'plugin dev request . spyhop.fleet --data {"request":1} --json': answer({ result: fleetListing(['c1'], host) }) });
const TRACE_C1 = SESSION('{"request":4,"card":"c1","trace":true}');
const months = (n: number) => Array.from({ length: n }, (_, i) => ({ key: `2026-${i}`, v: 0 }));
// A stacked chart (SpendChart, src/protocol.ts) of `n` points.
const stacked = (n: number) => ({ series: [], points: Array.from({ length: n }, (_, i) => ({ key: `2026-${i}`, total: 0, values: [] })) });
const lane = (lane: string, spans: number) => ({ lane, totalMs: 0, spans: Array.from({ length: spans }, (_, i) => [i, i + 1]) });
const traceAnswer = (spans: number) => answer({ result: { request: 4, session: { trace: { startMs: 0, endMs: 1, lanes: [lane('thinking', spans), lane('tools', 1)], agents: [] } } } });
function wholeRun(png: string, lines: string[], over: Record<string, string | string[]> = {}) {
  const shot = answer({ path: png, errors: [], settled: true, themeApplied: true });
  const answers: Record<string, string | string[]> = {
    ...answeredUpToFleet(fleetListing(['c1'])),
    [SESSION_C1]: answer({ result: { request: 2, session: { card: { reading: null } } } }),
    [TRACE_C1]: traceAnswer(240),
    [RANGE('spend', 'day')]: answer({ result: { spend: { cost: 0 } } }),
    [RANGE('spend', 'year')]: answer({ result: { spend: { cost: 0, chart: stacked(12) } } }),
    [RANGE('cache', 'week')]: answer({ result: { cache: { chart: months(7), stack: stacked(7) }, notRead: [] } }),
    [RANGE('cache', 'year')]: answer({ result: { cache: { chart: months(12), stack: stacked(12) }, notRead: [] } }),
    [RANGE('health', 'week')]: answer({ result: { health: { chart: stacked(7), rates: months(7) }, notRead: [] } }),
    [RANGE('health', 'year')]: answer({ result: { health: { chart: stacked(12), rates: months(12) }, notRead: [] } }),
    'plugin shot local.spyhop --panel spyhop --width 300 --json': answer({ path: png, errors: [], settled: true }),
    'plugin logs local.spyhop --json': answer({ pluginKey: 'local.spyhop', lines: lines.map((line) => ({ ts: 1, level: 'info', line })) }),
    'plugin dev unload . --json': answer({}),
    ...over,
  };
  for (const width of [300, 420]) for (const theme of ['dark', 'light']) answers[`plugin shot local.spyhop --panel spyhop --width ${width} --theme ${theme} --json`] = shot;
  return answers;
}

// Sets the meta `catch-ups` of the history store under `home` to `count`, the store made when
// missing, in WAL mode as the worker keeps it, and closed, as a stopped worker leaves it.
function countCatchUps(home: string, count: number) {
  mkdirSync(join(home, '.local', 'state', 'spyhop'), { recursive: true });
  const db = new DatabaseSync(join(home, '.local', 'state', 'spyhop', 'insights.db'));
  db.exec('PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  db.prepare("INSERT INTO meta VALUES ('catch-ups', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(String(count));
  db.close();
}

// Runs a copy of the script in the home `home`, `orca` answering a whole run (wholeRun) with the
// log lines `lines` and holding the restart: once the script asks for it, the store counts `after`
// catch-ups and the restart is answered. Its exit status and output, and the `orca` calls.
async function wholeCheck(home: string, lines: string[], after: number, over: Record<string, string | string[]> = {}) {
  const orca = standIns({ homes: {}, orca: wholeRun(png(), lines, over), held: [RESTART] });
  const folder = tempHome();
  mkdirSync(join(folder, 'scripts'));
  copyFileSync(new URL('../scripts/frame-check.sh', import.meta.url), join(folder, 'scripts', 'frame-check.sh'));
  const child = spawn('bash', [join(folder, 'scripts', 'frame-check.sh')], { env: { ...process.env, HOME: home } });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (chunk) => (stdout += chunk));
  child.stderr.on('data', (chunk) => (stderr += chunk));
  const { promise: status, resolve } = Promise.withResolvers<number | null>();
  child.on('close', resolve);
  await orca.until(() => orca.orca().includes(RESTART));
  countCatchUps(home, after);
  orca.release(RESTART);
  return { status: await status, stdout, stderr, calls: orca.orca() };
}

// A PNG for the shots to name, under a folder of its own.
function png() {
  const path = join(tempHome(), 'shot.png');
  writeFileSync(path, '');
  return path;
}

test('a missing store waits for the first catch-up, and another host that cannot be asked passes', async () => {
  const home = tempHome();

  const run = await wholeCheck(home, ['spyhop: catch-up cannot ask the place of maria: machine place unknown'], 1);

  assert.equal(run.status, 0, run.stderr);
  assert.ok(run.stdout.includes('frame check: no history store yet; waiting up to 3600 s for the first catch-up, which reads every Orca host'), run.stdout);
  assert.ok(run.stdout.includes('frame check: passed'), run.stdout);
  // a warm-up shot, so that the panel has asked for its screen before the shots that are kept
  const shots = run.calls.filter((line) => line.startsWith('plugin shot'));
  assert.equal(shots[0], 'plugin shot local.spyhop --panel spyhop --width 300 --json');
});

test('a store sqlite3 cannot open read-only is counted from its file, waiting as long as for a missing one', async () => {
  const home = tempHome();
  countCatchUps(home, 2);

  const run = await wholeCheck(home, [], 3);

  assert.equal(run.status, 0, run.stderr);
  // a filled store may be left by a re-read of every host, so it gets the first catch-up's bound
  assert.ok(run.stdout.includes('frame check: the history store counts 2 catch-ups; waiting up to 3600 s for one more'), run.stdout);
});

test('a catch-up that cannot read a file of this computer fails', async () => {
  const home = tempHome();
  countCatchUps(home, 1);

  const run = await wholeCheck(home, [`spyhop: catch-up cannot read opencode's database ${home}/.local/share/opencode/opencode.db: not a database`], 2);

  assert.equal(run.status, 1);
  assert.ok(run.stderr.includes('frame check: the logs hold a catch-up that cannot read a file of this computer'), run.stderr);
});

test('the steps of every tab are listed', () => {
  const orca = standIns({ homes: {}, orca: {} });

  // throws when the script exits with anything but 0
  const out = execFileSync('bash', ['scripts/frame-check.sh', '--dry-run'], { cwd: new URL('..', import.meta.url), encoding: 'utf8' });

  const step = `+ ${process.env.ORCA_CLI_COMMAND} `;
  const steps = out
    .split('\n')
    .filter((line) => line.startsWith(step))
    .map((line) => line.slice(step.length));
  assert.deepEqual(steps, [
    'plugin validate . --json',
    'plugin check . --json',
    'plugin dev watch . --json',
    'plugin restart local.spyhop --json',
    'plugin open local.spyhop --panel spyhop',
    'plugin dev request . spyhop.fleet --data {"request":1} --json',
    'plugin dev request . spyhop.session --data {"request":2,"card":"<id>"} --json',
    'plugin dev request . spyhop.session --data {"request":4,"card":"<id>","trace":true} --json',
    'plugin dev request . spyhop.range --data {"request":3,"tab":"spend","range":"day"} --json',
    'plugin dev request . spyhop.range --data {"request":3,"tab":"spend","range":"year"} --json',
    'plugin dev request . spyhop.range --data {"request":3,"tab":"cache","range":"week"} --json',
    'plugin dev request . spyhop.range --data {"request":3,"tab":"cache","range":"year"} --json',
    'plugin dev request . spyhop.range --data {"request":3,"tab":"health","range":"week"} --json',
    'plugin dev request . spyhop.range --data {"request":3,"tab":"health","range":"year"} --json',
    'plugin shot local.spyhop --panel spyhop --width 300 --json',
    'plugin shot local.spyhop --panel spyhop --width 300 --theme dark --json',
    'plugin shot local.spyhop --panel spyhop --width 300 --theme light --json',
    'plugin shot local.spyhop --panel spyhop --width 420 --theme dark --json',
    'plugin shot local.spyhop --panel spyhop --width 420 --theme light --json',
    'plugin logs local.spyhop --json',
    'plugin dev unload . --json',
  ]);
  assert.deepEqual(orca.orca(), []);
});

test('the insights steps are listed', () => {
  const orca = standIns({ homes: {}, orca: {} });

  // throws when the script exits with anything but 0
  const out = execFileSync('bash', ['scripts/frame-check.sh', '--dry-run'], { cwd: new URL('..', import.meta.url), encoding: 'utf8' });

  const lines = out.split('\n');
  const step = `+ ${process.env.ORCA_CLI_COMMAND} `;
  for (const line of [
    `${step}plugin dev request . spyhop.range --data {"request":3,"tab":"spend","range":"day"} --json`,
    `${step}plugin dev request . spyhop.range --data {"request":3,"tab":"spend","range":"year"} --json`,
    `+ test -s ${process.env.HOME}/.local/state/spyhop/insights.db`,
  ]) {
    assert.ok(lines.includes(line), `${line}\nnot in\n${out}`);
  }
  // the catch-ups are counted before the dev plugin is loaded, so that only one of its own counts
  const counted = lines.indexOf(`+ sqlite3 -readonly ${process.env.HOME}/.local/state/spyhop/insights.db "SELECT value FROM meta WHERE key = 'catch-ups'"`);
  assert.ok(counted >= 0 && counted < lines.indexOf(`${step}plugin dev watch . --json`), out);
  assert.deepEqual(orca.orca(), []);
});

const big = 'x'.repeat(1048576);
for (const [name, over, message] of [
  ['an answer over 1 MiB', { [RANGE('health', 'week')]: answer({ result: { health: {}, notRead: [], big } }) }, 'the health answer over a week is not under 1048576 bytes'],
  ['a host the fleet reaches not read', { ...fleetOf('devbox'), [RANGE('cache', 'week')]: answer({ result: { cache: {}, notRead: ['devbox'] } }) }, 'the cache answer over a week leaves devbox, a host the fleet reaches, not read'],
  ['a Spend Year chart of 11 points', { [RANGE('spend', 'year')]: answer({ result: { spend: { cost: 0, chart: stacked(11) } } }) }, 'the Spend chart over a year does not hold 12 points'],
  ['a Spend Year chart in the old shape', { [RANGE('spend', 'year')]: answer({ result: { spend: { cost: 0, chart: months(12) } } }) }, 'the Spend chart over a year does not hold 12 points'],
  ['a Health Year chart of 11 points', { [RANGE('health', 'year')]: answer({ result: { health: { chart: stacked(11), rates: months(12) }, notRead: [] } }) }, 'the Health chart over a year does not hold 12 points'],
  ['a Health Year of 11 failure rates', { [RANGE('health', 'year')]: answer({ result: { health: { chart: stacked(12), rates: months(11) }, notRead: [] } }) }, 'the Health failure rates over a year do not hold 12 points'],
  ['a Cache Year chart of 11 points', { [RANGE('cache', 'year')]: answer({ result: { cache: { chart: months(11), stack: stacked(12) }, notRead: [] } }) }, 'the Cache chart over a year does not hold 12 points'],
  ['a Cache Year stack of 11 points', { [RANGE('cache', 'year')]: answer({ result: { cache: { chart: months(12), stack: stacked(11) }, notRead: [] } }) }, 'the Cache stack over a year does not hold 12 points'],
  ['a Trace lane of 241 spans', { [TRACE_C1]: traceAnswer(241) }, 'the Trace answer of "c1" is not under 1048576 bytes with lanes of at most 240 spans'],
  ['a Trace without lanes of a card the fleet lists', { [TRACE_C1]: answer({ result: { request: 4, session: {} } }), [FLEET_AGAIN]: answer({ result: fleetListing(['c1']) }) }, 'the Trace answer of "c1" has no trace while the fleet still lists it'],
  ['a linked card with a null Trace', { [TRACE_C1]: answer({ result: { request: 4, session: { linked: true, trace: null } } }), [FLEET_AGAIN]: answer({ result: fleetListing(['c1']) }) }, 'the Trace answer of "c1" has no trace while the fleet still lists it'],
] as [string, Record<string, string | string[]>, string][]) {
  test(`${name} stops the check`, async () => {
    const home = tempHome();
    countCatchUps(home, 1);

    const run = await wholeCheck(home, [], 2, over);

    assert.equal(run.status, 1);
    assert.ok(run.stderr.includes(`frame check: ${message}`), run.stderr);
  });
}

test('a host not read that the fleet does not reach passes and is printed', async () => {
  const home = tempHome();
  countCatchUps(home, 1);

  const run = await wholeCheck(home, [], 2, { ...fleetOf('devbox'), [RANGE('cache', 'week')]: answer({ result: { cache: {}, notRead: ['maria'] } }) });

  assert.equal(run.status, 0, run.stderr);
  assert.ok(run.stdout.includes('frame check: not read, not reached by the fleet: maria'), run.stdout);
});

const OPEN = 'plugin open local.spyhop --panel spyhop';
const activation = 'local.spyhop is errored: plugin local.spyhop changed or was disabled during activation, so Orca shows none of its panels or editors.';

test('an open that fails after a first activation error is retried once, after a restart', async () => {
  const home = tempHome();
  countCatchUps(home, 1);

  const run = await wholeCheck(home, [], 2, { [OPEN]: [`{"ok":false,"error":"${activation}"}`, ''] });

  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(run.calls.filter((line) => line === OPEN || line === RESTART), [RESTART, OPEN, RESTART, OPEN]);
});

for (const [name, opens] of [
  ['an open that fails twice with the activation error', [activation, activation]],
  ['an open that fails for another reason', ['local.spyhop is not running']],
] as [string, string[]][]) {
  test(`${name} fails with its output`, () => {
    const orca = standIns({ homes: {}, orca: { ...answeredUpToFleet(fleetListing(['c1'])), [OPEN]: opens.map((text) => `{"ok":false,"error":"${text}"}`) } });

    const run = frameCheck();

    assert.equal(run.status, 1);
    assert.ok(run.stderr.includes(opens[opens.length - 1]), run.stderr);
    assert.equal(orca.orca().filter((line) => line === OPEN).length, opens.length);
  });
}

test('a card that is not linked has no Trace to check, and a linked one still does', async () => {
  const home = tempHome();
  countCatchUps(home, 1);
  const over = {
    'plugin dev request . spyhop.fleet --data {"request":1} --json': answer({ result: fleetListing(['c1', 'c2']) }),
    [SESSION('{"request":2,"card":"c2"}')]: answer({ result: { request: 2, session: { card: { reading: null } } } }),
    [SESSION('{"request":4,"card":"c2","trace":true}')]: answer({ result: { request: 4, session: { linked: false, trace: null } } }),
  };

  const run = await wholeCheck(home, [], 2, over);

  assert.equal(run.status, 0, run.stderr);
  assert.ok(run.stdout.includes('frame check: "c2" is not linked; its Trace is not checked'), run.stdout);
});

test('a computer without sqlite3 fails before any step', () => {
  const orca = standIns({ homes: {}, orca: {} });
  // a PATH of `dirname` alone, which the script runs before it looks for `sqlite3`
  const bin = tempHome();
  symlinkSync(execFileSync('/bin/sh', ['-c', 'command -v dirname'], { encoding: 'utf8' }).trim(), join(bin, 'dirname'));

  const run = spawnSync('/bin/bash', ['scripts/frame-check.sh'], { cwd: new URL('..', import.meta.url), encoding: 'utf8', env: { ...process.env, PATH: bin } });

  assert.equal(run.status, 1);
  assert.ok(run.stderr.includes('frame check: sqlite3 is not installed'), run.stderr);
  assert.deepEqual(orca.orca(), []);
});

test('a failing step prints its answer', () => {
  // the stand-in answers no command line: each fails with its error envelope, as Orca's `orca` does
  standIns({ homes: {}, orca: {} });

  const run = spawnSync('bash', ['scripts/frame-check.sh'], { cwd: new URL('..', import.meta.url), encoding: 'utf8' });

  assert.equal(run.status, 1);
  assert.ok(run.stderr.includes('{"ok":false,"error":{"code":"not_found"}}'), run.stderr);
});

test('a card that left Orca is passed over', () => {
  const orca = standIns({
    homes: {},
    orca: {
      ...answeredUpToFleet(fleetListing(['gone', 'next'])),
      'plugin dev request . spyhop.session --data {"request":2,"card":"gone"} --json': answer({ result: { request: 2, session: null } }),
      'plugin dev request . spyhop.fleet --data {"request":3} --json': answer({ result: fleetListing(['next']) }),
    },
  });

  const run = frameCheck();

  assert.ok(run.stdout.includes('frame check: "gone" left Orca during the check'), run.stdout);
  // the next card is asked for, and the stand-in has no answer for it
  assert.ok(orca.orca().includes('plugin dev request . spyhop.session --data {"request":2,"card":"next"} --json'));
  assert.equal(run.status, 1);
});

// A card's id joins its parts with NUL characters, as the worker makes it (src/agent-cards.ts).
test('a null session of a card still listed fails', () => {
  const orca = standIns({
    homes: {},
    orca: {
      ...answeredUpToFleet(fleetListing(['kept\0/home/a.jsonl', 'next'])),
      'plugin dev request . spyhop.session --data {"request":2,"card":"kept\\u0000/home/a.jsonl"} --json': answer({ result: { request: 2, session: null } }),
      'plugin dev request . spyhop.fleet --data {"request":3} --json': answer({ result: fleetListing(['kept\0/home/a.jsonl', 'next']) }),
    },
  });

  const run = frameCheck();

  assert.equal(run.status, 1);
  assert.ok(run.stderr.includes('frame check: the session answer of "kept\\u0000/home/a.jsonl" is null while the fleet still lists it'), run.stderr);
  assert.ok(!orca.orca().some((line) => line.includes('"card":"next"')));
});
