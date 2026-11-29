// The burn rate of an omp session file larger than the window a refresh reads from its end, which
// grows between the worker's answers: the session's totals are then a kept scan (src/core/refresh.js)
// and the burn rate's per-minute sums come from it, not from the text of the refresh. The real
// worker's fleet answers over a session file under a temporary home, appended to between them,
// with Node's mock clock of `Date`.
import assert from 'node:assert/strict';
import { appendFileSync, statSync } from 'node:fs';
import { afterEach, mock, test } from 'node:test';
import { mountWorker, type MockHostOptions, type TestWorker } from 'orca/testing';
import { fleetScreen } from '../../src/live/fleet.ts';
import type { FleetAnswer } from '../../src/protocol.ts';
import { TAIL_BYTES } from '../../src/core/refresh.js';
import * as workerModule from '../../src/worker.ts';
import { MINUTE } from '../core/helpers/entries.ts';
import { NOW, PADDING } from '../helpers/agent-cards.ts';
import { setEnv, useTempHome } from '../helpers/env.ts';
import { folderOf, MODEL, ompEntries, ompSession, spent } from '../helpers/live.ts';
import { figure, parts } from '../helpers/markup.ts';
import { orcaHost, type HostWorkspace } from '../helpers/orca-host.ts';
import { standIns } from '../helpers/stand-ins.ts';

const WS: HostWorkspace = { project: 'big', name: 'main', agents: ['working'], title: 'π - big' };

let worker: TestWorker | undefined;
afterEach(async () => {
  await worker?.deactivate();
  worker = undefined;
  mock.timers.reset();
});

// A session of one call 30 minutes before NOW, with lines after it that no figure reads, so that
// the file is larger than the window: its file, and `start`, which mounts a worker on an Orca host
// that holds `storage`.
function bigSession() {
  setEnv('TZ', 'UTC');
  mock.timers.enable({ apis: ['Date'], now: NOW });
  const home = useTempHome();
  const file = ompSession(home, folderOf(home, WS), { title: 'big', calls: [spent(2, NOW - 30 * MINUTE)] });
  appendFileSync(file, PADDING);
  assert.ok(statSync(file).size > TAIL_BYTES);
  standIns({ homes: {}, orca: {} });
  return {
    file,
    async start(storage?: MockHostOptions['storage']) {
      await worker?.deactivate();
      const host = orcaHost(home, { workspaces: [WS], storage });
      worker = await mountWorker(workerModule, { host });
      return host;
    },
  };
}

// A call of `usd` made now, appended to the session file.
const spend = (file: string, usd: number) => appendFileSync(file, ompEntries([spent(usd, Date.now())], [], MODEL).map((line) => `${JSON.stringify(line)}\n`).join(''));

// The burn rate card of the fleet the worker answers, and the burn rate of the session's card.
async function burn(request = 1) {
  const answer = (await worker!.request('spyhop.fleet', { request })) as FleetAnswer;
  const html = fleetScreen({ groups: answer.groups, whole: answer });
  const [card] = parts(html, 'data-part', 'card');
  return { card: figure(card, 'burnPerHour'), burn: figure(parts(html, 'data-part', 'burn')[0], 'perHour') };
}

test('A large session that grows shows a burn rate within a refresh of a new call, and none once it idles', async () => {
  const { file, start } = bigSession();
  await start();
  assert.deepEqual(await burn().then(({ burn: perHour, card }) => [perHour, card]), ['$0.00/h', '$0.00/h']);

  // a call of 0.5 USD each refresh, 2 seconds apart: all in the last 10 minutes
  for (let calls = 1; calls <= 3; calls++) {
    mock.timers.tick(2000);
    spend(file, 0.5);
    const expected = `$${(0.5 * calls * 6).toFixed(2)}/h`;
    assert.deepEqual(await burn(calls + 1).then(({ burn: perHour, card }) => [perHour, card]), [expected, expected]);
  }

  // an idle session shows none, a call after it shows again
  mock.timers.tick(11 * MINUTE);
  assert.deepEqual(await burn(5).then(({ burn: perHour, card }) => [perHour, card]), ['$0.00/h', '$0.00/h']);
  spend(file, 0.25);
  assert.deepEqual(await burn(6).then(({ burn: perHour, card }) => [perHour, card]), ['$1.50/h', '$1.50/h']);
});

test('A large session that grows while the worker restarts shows a burn rate within a refresh of a new call', async () => {
  const { file, start } = bigSession();
  const first = await start();
  mock.timers.tick(2000);
  spend(file, 0.5);
  assert.equal((await burn()).burn, '$3.00/h');

  // the worker ends and a new one starts from the totals the first kept
  mock.timers.tick(2000);
  spend(file, 0.5);
  await start(first.data().storage as MockHostOptions['storage']);
  assert.equal((await burn()).burn, '$6.00/h');
  mock.timers.tick(2000);
  spend(file, 0.5);
  assert.equal((await burn(2)).burn, '$9.00/h');
});
