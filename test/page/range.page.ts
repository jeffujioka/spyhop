// The crosshair and box of a range tab's chart over time on hover, and the day or month a click
// or Enter pins on it: the Spend tab's cost chart at the range Week or Year, reached by pressing
// Spend, then the range. The page runs in headless Chrome on the stand-in for Orca
// (test/page/helpers/), whose worker answers the Spend tab a test sets
// (test/page/helpers/answers.ts). The pointer rests over or clicks a point at the x its chart
// draws it at.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Page } from 'playwright-core';
import type { SpendView } from '../../src/protocol.ts';
import { answersOf, card, FIX } from './helpers/answers.ts';
import { clickTime, crosshairAt, hoverTime, type Shown, shown } from './helpers/charts.ts';
import { openPanel } from './helpers/page.ts';

// The local start of the day `day` of November 2026.
const november = (day: number) => new Date(2026, 10, day).getTime();

// The Spend tab of the days or months `keys`, whose cost on `costly` is 2.00 USD over its 3 model
// calls, all of it in the repo `api` on the model `m` and all of it output, and nothing on any
// other.
function spendOver(keys: string[], costly: string): SpendView {
  const costOn = (key: string) => (key === costly ? 2 : 0);
  return {
    cost: 2,
    tokens: 300,
    calls: 3,
    chart: {
      series: [{ name: 'api', short: 'api', provider: null }],
      points: keys.map((key) => ({ key, total: costOn(key), values: [costOn(key)] })),
    },
    parts: {
      series: [
        ['coldRewrites', 'cold-start rewrites'],
        ['cacheWrites', 'other cache writes'],
        ['cacheReads', 'cache reads'],
        ['uncached', 'input not cached'],
        ['output', 'output'],
        ['notSplit', 'not split'],
      ].map(([name, short]) => ({ name, short, provider: null })),
      points: keys.map((key) => ({ key, total: costOn(key), values: [0, 0, 0, 0, costOn(key), 0] })),
    },
    days: keys.map((key) => ({
      key,
      repos: key === costly ? [{ name: 'api', short: 'api', cost: 2, perCall: 2 / 3, contextPerCall: 0, models: [{ name: 'm', short: 'm', cost: 2, parts: [0, 0, 0, 0, 2, 0] }] }] : [],
    })),
    byRepo: [{ name: 'api', short: 'api', provider: null, cost: 2, share: 1 }],
    byModel: [],
    byHarness: [],
    costliest: [],
    sideCost: 0,
    sources: null,
    previousCost: 'n/a',
    deltas: { cost: 'n/a', tokens: 'n/a', calls: 'n/a' },
    costAtLeast: null,
    sideShare: 0,
  };
}

// The Week of 23 to 29 November 2026, whose 27th cost 2.00 USD.
const WEEK = spendOver([23, 24, 25, 26, 27, 28, 29].map((day) => `2026-11-${day}`), '2026-11-27');
// The Year of December 2025 to November 2026, whose November cost 2.00 USD.
const YEAR = spendOver(['2025-12', ...Array.from({ length: 11 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}`)], '2026-11');

// The Spend tab over `range`, its cost chart drawn.
async function spendTab(range: 'week' | 'year') {
  const { page } = await openPanel(answersOf(() => ({ cards: [card(FIX)] }), { week: WEEK, year: YEAR }));
  await page.locator('[data-press="tab:spend"]').click();
  await page.locator(`[data-press="range:${range}"]`).click();
  await page.locator('svg[data-chart="range-cost"]').waitFor();
  return page;
}

// The key of the day or month pinned on the cost chart; null when none is.
const pinnedOf = (page: Page) => page.locator('svg[data-chart="range-cost"]').getAttribute('data-pinned');

// The first and the last line of each box the cost chart shows: its day or month, and the pinned
// mark when it is pinned.
const heads = ({ boxes }: Shown) => boxes.map(({ lines }) => [lines[0], lines.at(-1)]);

const PINNED = 'pinned · Esc or click the day again';

test('Readout of the Week cost chart, a repo name whole', async () => {
  const page = await spendTab('week');

  await hoverTime(page, 'range-cost', november(27));

  const { crosshairs, boxes } = await crosshairAt(page, 'range-cost', november(27));
  assert.deepEqual(crosshairs, [november(27)]);
  assert.deepEqual(
    boxes.map(({ lines }) => lines),
    [['27 November', 'Cost, by repo $2.00 api $2.00', 'Cost, by cost part (estimate) $2.00 output $2.00']],
  );
});

// The look of the Spend tab's ranked lists: each row as Live's Tools section draws its rows.
test("A Spend list's rows look like the Tools rows", async () => {
  const { page } = await openPanel(answersOf(() => ({ cards: [card(FIX)] }), { week: WEEK }));
  await page.locator('[data-press="tab:spend"]').click();
  await page.locator('[data-press="range:week"]').click();
  const row = page.locator('[data-list="repo"] .item');
  await row.waitFor();

  const look = await row.evaluate((element) => {
    const style = getComputedStyle(element);
    return { fontSize: style.fontSize, padding: style.padding };
  });
  assert.deepEqual(look, { fontSize: '12px', padding: '2px 0px' });
});

test('A click pins a day', async () => {
  const page = await spendTab('week');

  await clickTime(page, 'range-cost', november(26));
  await hoverTime(page, 'range-cost', november(28));
  await page.locator('[data-press="tab:spend"]').hover();

  assert.equal(await pinnedOf(page), '2026-11-26');
  const now = await shown(page, 'range-cost');
  assert.deepEqual(now.crosshairs, [november(26)]);
  assert.deepEqual(heads(now), [['26 November', PINNED]]);
});

test('A second click lets the pinned day go', async () => {
  const page = await spendTab('week');
  await clickTime(page, 'range-cost', november(26));
  assert.equal(await pinnedOf(page), '2026-11-26');

  await clickTime(page, 'range-cost', november(26));

  assert.equal(await pinnedOf(page), null);
  await hoverTime(page, 'range-cost', november(28));
  const now = await crosshairAt(page, 'range-cost', november(28));
  assert.deepEqual(now.crosshairs, [november(28)]);
  assert.deepEqual(heads(now), [['28 November', 'Cost, by cost part (estimate) $0.00']]);
});

test('A click on another day moves the pin', async () => {
  const page = await spendTab('week');
  await clickTime(page, 'range-cost', november(26));
  assert.equal(await pinnedOf(page), '2026-11-26');

  await clickTime(page, 'range-cost', november(24));

  assert.equal(await pinnedOf(page), '2026-11-24');
  const now = await shown(page, 'range-cost');
  assert.deepEqual(now.crosshairs, [november(24)]);
  assert.deepEqual(heads(now), [['24 November', PINNED]]);
});

test('Escape lets the pinned day go', async () => {
  const page = await spendTab('week');
  await clickTime(page, 'range-cost', november(26));
  assert.equal(await pinnedOf(page), '2026-11-26');

  await page.keyboard.press('Escape');

  assert.equal(await pinnedOf(page), null);
  const now = await shown(page, 'range-cost');
  assert.deepEqual(now.crosshairs, [november(26)]);
  assert.deepEqual(heads(now), [['26 November', 'Cost, by cost part (estimate) $0.00']]);
  await page.keyboard.press('ArrowLeft');
  assert.deepEqual((await shown(page, 'range-cost')).crosshairs, [november(25)]);
});

test('Enter pins the day of a focused chart', async () => {
  const page = await spendTab('week');
  await page.getByRole('group', { name: 'cost', exact: true }).focus();
  assert.deepEqual((await crosshairAt(page, 'range-cost', november(29))).crosshairs, [november(29)]);

  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter');

  assert.equal(await pinnedOf(page), '2026-11-28');
  await page.keyboard.press('ArrowLeft');
  const now = await shown(page, 'range-cost');
  assert.deepEqual(now.crosshairs, [november(28)]);
  assert.deepEqual(heads(now), [['28 November', PINNED]]);
});

test('A click on a Year chart pins a month', async () => {
  const page = await spendTab('year');

  await clickTime(page, 'range-cost', november(1));

  assert.equal(await pinnedOf(page), '2026-11');
  assert.deepEqual(heads(await shown(page, 'range-cost')), [['November 2026', 'pinned · Esc or click the month again']]);
});
