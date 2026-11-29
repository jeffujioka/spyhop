// The crosshair and readout of the live panel's two charts on hover: the burn rate chart on the
// fleet screen, and the session chart on the session screen of the card FIX, opened by a click.
// The page runs in headless Chrome on the stand-in for Orca
// (test/page/helpers/), whose worker answers the fleet and the session a test sets
// (test/page/helpers/answers.ts). A test rests the pointer over a point at the x its chart draws
// it at, and reads what the chart then shows: the crosshairs, the dots and the boxes that are
// visible, each box's lines as its text, and the half of the plot the box is in.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Page } from 'playwright-core';
import { MINUTE_MS } from '../../src/core/series.js';
import type { Point, SessionView } from '../../src/protocol.ts';
import { answersOf, card, FIX } from './helpers/answers.ts';
import { at, burnLayersTo, call, crosshairAt, hoverTime, sessionWith, shownOnce } from './helpers/charts.ts';
import { openPanel } from './helpers/page.ts';

// The burn rate of the last hour to 12:48.
const BURN_END = at('12:48');
const burnLayers = burnLayersTo(BURN_END);

// A session title of 40 characters, longer than a line of the burn rate readout holds at 300 px.
const LONG = 'Refactor the session reader for opencode';

// The fleet screen of one card, with the burn rate chart of `layers` above.
const fleetWithBurn = (layers = burnLayers) => openPanel(answersOf(() => ({ cards: [card(FIX)], burn: { layers, endMs: BURN_END } })));

// Rests the pointer over the middle of the element `selector` of the chart `chart`.
async function hoverOver(page: Page, chart: string, selector: string, nth: number) {
  const element = page.locator(`svg[data-chart="${chart}"] ${selector}`).nth(nth);
  await element.scrollIntoViewIfNeeded();
  const box = (await element.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
}

// The widths of the panel the boxes are checked at: the sidebar's, and a wider one.
const WIDTHS = [300, 420];

test('Crosshair and readout of the burn rate chart', async () => {
  const { page } = await fleetWithBurn();
  await page.locator('svg[data-chart="burn"]').waitFor();

  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 800 });
    const card = page.locator('[data-part="burn"]');
    const rest = (await card.boundingBox())!.height;
    await hoverTime(page, 'burn', at('12:05'));

    const { crosshairs, dots, boxes } = await crosshairAt(page, 'burn', at('12:05'));
    assert.deepEqual(crosshairs, [at('12:05')]);
    assert.equal(dots, 4);
    assert.equal(boxes.length, 1);
    // the minute, all the sessions, and each session with its rate
    assert.deepEqual(boxes[0].lines, ['12:05', 'All sessions $12.30/h', 'By session ORCA $4.00/h BOTO $4.80/h FACT $3.00/h others $0.50/h']);
    // fixed under the chart, wholly in the card, and the card does not move
    assert.ok(boxes[0].top >= boxes[0].plot, `at ${width} px the readout starts ${boxes[0].top} px down a plot ${boxes[0].plot} px high`);
    const [box, area] = await page.evaluate(() => [document.querySelector('[data-box][data-on]')!.getBoundingClientRect().toJSON(), document.querySelector('[data-part="burn"]')!.getBoundingClientRect().toJSON()]);
    assert.ok(box.left >= area.left && box.right <= area.right && box.bottom <= area.bottom, `at ${width} px the readout is out of its card`);
    assert.ok(Math.abs((await card.boundingBox())!.height - rest) < 1, `at ${width} px the card moved when the readout showed`);
    const key = await page.locator('[data-part="burn"] .key').first().textContent();
    for (const rate of ['ORCA $2.00/h', 'BOTO $1.00/h', 'FACT $0.50/h', 'others $0.25/h']) assert.ok(key?.includes(rate), `the key reads ${key}`);
  }

  // ORCA named LONG: its name is whole in the readout and the card does not move
  const { page: long } = await fleetWithBurn(burnLayers.map((layer, k) => (k === 0 ? { ...layer, name: LONG } : layer)));
  await long.locator('svg[data-chart="burn"]').waitFor();
  for (const width of WIDTHS) {
    await long.setViewportSize({ width, height: 800 });
    const card = long.locator('[data-part="burn"]');
    const rest = (await card.boundingBox())!.height;
    await hoverTime(long, 'burn', at('12:05'));

    const { boxes } = await crosshairAt(long, 'burn', at('12:05'));
    assert.match(boxes[0].lines[2] ?? '', new RegExp(`^By session ${LONG} \\$4\\.00/h `));
    const [box, area] = await long.evaluate(() => [document.querySelector('[data-box][data-on]')!.getBoundingClientRect().toJSON(), document.querySelector('[data-part="burn"]')!.getBoundingClientRect().toJSON()]);
    assert.ok(box.left >= area.left && box.right <= area.right && box.bottom <= area.bottom, `at ${width} px the readout of ${LONG} is out of its card`);
    assert.ok(Math.abs((await card.boundingBox())!.height - rest) < 1, `at ${width} px the card moved when the readout showed`);
    const key = await long.locator('[data-part="burn"] .key').first().textContent();
    assert.ok(key?.includes(`${LONG} $2.00/h`), `the key reads ${key}`);
  }
});

test('Readout away from the pointer', async () => {
  const { page } = await fleetWithBurn();
  await page.locator('svg[data-chart="burn"]').waitFor();
  await hoverTime(page, 'burn', at('12:05'));
  await crosshairAt(page, 'burn', at('12:05'));

  await hoverTime(page, 'burn', at('12:40'));

  const { crosshairs, boxes } = await crosshairAt(page, 'burn', at('12:40'));
  assert.deepEqual(crosshairs, [at('12:40')]);
  assert.equal(boxes.length, 1);
  assert.equal(boxes[0].lines[0], '12:40');
});

test('Pointer leaves the chart', async () => {
  const { page } = await fleetWithBurn();
  await page.locator('svg[data-chart="burn"]').waitFor();
  await hoverTime(page, 'burn', at('12:05'));
  await crosshairAt(page, 'burn', at('12:05'));

  const counts = (await page.locator('[data-part="counts"]').boundingBox())!;
  await page.mouse.move(counts.x + 2, counts.y + counts.height / 2);

  assert.deepEqual(await shownOnce(page, 'burn', ({ crosshairs, boxes }) => crosshairs.length + boxes.length === 0), { crosshairs: [], xs: [], dots: 0, boxes: [] });
});

// A model call of the session chart at `t`, with its tokens, its cost and the context after it.
const callOf = (t: number, read: number, write: number, uncached: number, output: number, cost: number | null, context: number | null): Point => ({ ...call(t, read, write, uncached, output), cost, context });

test('Box of one model call', async () => {
  const points = [
    callOf(at('10:00'), 0, 40_000, 10_000, 300, 0.1, 50_000),
    callOf(at('10:05'), 40_000, 10_000, 0, 500, 0.2, 50_500),
    callOf(at('10:10'), 50_000, 0, 0, 200, 0.3, 50_000),
  ];
  const context: SessionView['context'] = { window: 1_000_000, latest: 50_000, peak: 50_500, tokensLeft: 'n/a', compactions: 0, points: points.map(({ t, context: v }) => ({ t, v: v! })), marks: [] };
  const cost: SessionView['cost'] = {
    harness: 'omp',
    total: 0.6,
    perHour: 'n/a',
    own: [
      { t: at('10:00'), v: 0.1 },
      { t: at('10:05'), v: 0.3 },
      { t: at('10:10'), v: 0.6 },
    ],
    noCall: null,
    sub: [],
  };
  const page = await sessionWith({ context, cost, tokens: { points, hitRate: 'n/a', cold: null } }, 'session');

  await hoverOver(page, 'session', '[data-bar]', 1);

  const { crosshairs, dots, boxes } = await crosshairAt(page, 'session', at('10:05'));
  assert.deepEqual(crosshairs, [at('10:05')]);
  // a dot on each kind of token, on the output, on the cost of the call and on the own turns' line
  assert.equal(dots, 6);
  // the time, then the input tokens with the three kinds of them and the context, the output
  // tokens, and the cost
  assert.deepEqual(
    boxes.map(({ lines }) => lines),
    [
      [
        '10:05',
        'Input tokens 50,000 read from cache 40,000 · 80% written to cache 10,000 · 20% not cached 0 · 0% context 5% · 50,500 tokens',
        'Output tokens 500',
        'Cost this call $0.20 own turns so far $0.30 sub-agents so far $0.00 total so far $0.30',
      ],
    ],
  );
});

test('Box of grouped model calls', async () => {
  // 400 calls a minute apart from 10:00, in the session chart's 120 bars of room: 100 bars of 4
  const points = Array.from({ length: 400 }, (_, i) => call(at('10:00') + i * MINUTE_MS, 1000, 0, 0, 10));
  const page = await sessionWith({ tokens: { points, hitRate: 'n/a', cold: null } }, 'session');

  await hoverOver(page, 'session', '[data-bar]', 1);

  const { boxes } = await crosshairAt(page, 'session', at('10:07'));
  assert.deepEqual(
    boxes.map(({ lines }) => lines),
    [
      [
        '4 calls between 10:03 and 10:07 · average per call',
        'Input tokens 1,000 read from cache 1,000 · 100% written to cache 0 · 0% not cached 0 · 0% context at the last call n/a',
        'Output tokens 10',
        'Cost this call n/a own turns so far n/a sub-agents so far n/a total so far n/a',
      ],
    ],
  );
});

test('Session readout under its chart', async () => {
  const points = Array.from({ length: 6 }, (_, i) => callOf(at('10:00') + i * MINUTE_MS * 5, 40_000, 10_000, 1000, 500, 0.2, 51_000));
  const own = points.map(({ t }, i) => ({ t, v: 0.2 * (i + 1) }));
  const cost: SessionView['cost'] = { harness: 'omp', total: 1.2, perHour: 'n/a', own, noCall: null, sub: own.map(({ t, v }) => ({ t, v: v / 2 })) };
  const page = await sessionWith({ cost, tokens: { points, hitRate: 'n/a', cold: null } }, 'session');

  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 800 });
    const card = page.locator('.session-chart');
    const rest = (await card.boundingBox())!.height;
    for (const bar of [0, 5]) {
      await hoverTime(page, 'session', points[bar].t);

      const { boxes } = await crosshairAt(page, 'session', points[bar].t);
      assert.equal(boxes.length, 1);
      // fixed under the plot, wholly in the card, and the card does not move
      assert.ok(boxes[0].top >= boxes[0].plot, `at ${width} px the box starts ${boxes[0].top} px down a plot ${boxes[0].plot} px high`);
      const [box, area] = await page.evaluate(() => [document.querySelector('[data-box][data-on]')!.getBoundingClientRect().toJSON(), document.querySelector('.session-chart')!.getBoundingClientRect().toJSON()]);
      assert.ok(box.left >= area.left && box.right <= area.right && box.bottom <= area.bottom, `at ${width} px the box is out of its card`);
      assert.ok(Math.abs((await card.boundingBox())!.height - rest) < 1, `at ${width} px the card moved when the box showed`);
    }
  }
});

test('Session box within its plot with no cost band', async () => {
  // a Claude Code session logs no cost: two bands, and the box of a bar of several calls, whose
  // head is the longest, still ends in the plot
  const points = Array.from({ length: 400 }, (_, i) => call(at('10:00') + i * MINUTE_MS, 1000, 0, 0, 10));
  const page = await sessionWith({ tokens: { points, hitRate: 'n/a', cold: null } }, 'session');

  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 800 });
    await hoverOver(page, 'session', '[data-bar]', 1);

    const { boxes } = await crosshairAt(page, 'session', at('10:07'));
    assert.equal(boxes.length, 1);
    assert.ok(boxes[0].top >= boxes[0].plot, `at ${width} px the box starts ${boxes[0].top} px down a plot ${boxes[0].plot} px high`);
  }
});
