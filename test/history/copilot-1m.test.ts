// A Copilot call on a `-1m` model that the price table has no key of its own for costs what the
// model without the suffix does, in the history store's Spend and on the Live card, from omp's
// and opencode's session files.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { opencodeSession } from '../helpers/agent-cards.ts';
import { rangeOf } from '../helpers/history.ts';
import { fleetOf, FIX, folderOf, ompSession } from '../helpers/live.ts';
import { figure, parts } from '../helpers/markup.ts';

const CLOCK = Date.parse('2026-11-28T15:00:00.000Z');
const AT = Date.parse('2026-11-27T10:00:00.000Z');
// 100,000 tokens sent and 100,000 output at claude-sonnet-5's 200 and 1,000 credits per million: 1.20 USD
const CALL = { at: AT, provider: 'github-copilot', model: 'claude-sonnet-5-1m', uncached: 100_000, output: 100_000 };

test('omp and opencode calls on claude-sonnet-5-1m cost the claude-sonnet-5 price', async () => {
  const { html } = await rangeOf([], {
    tab: 'spend',
    range: 'week',
    now: CLOCK,
    prepare: (home) => {
      ompSession(home, join(home, 'api'), { title: 'api', calls: [CALL] });
      opencodeSession(home, join(home, 'web'), {
        provider: 'github-copilot',
        model: 'claude-sonnet-5-1m',
        cost: 0,
        calls: [{ uncached: 100_000, read: 0, write: 0, output: 100_000, at: AT }],
        last: AT,
      });
    },
  });

  assert.equal(figure(html, 'cost'), '$2.40');
});

test('the Live card prices a claude-sonnet-5-1m call too', async () => {
  const { html } = await fleetOf([FIX], { prepare: (home) => ompSession(home, folderOf(home, FIX), { title: 'Fix the login bug', calls: [{ ...CALL, at: Date.now() - 60_000 }] }) });

  assert.equal(figure(parts(html, 'data-part', 'card')[0], 'cost'), '$1.20');
});
