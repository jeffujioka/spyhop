// The live panel's charts from the keyboard, and their crosshair and box through a redraw: the
// session chart one stop of the Tab key, named by its title, whose crosshair Left, Right, Home and
// End move and Escape hides; and the crosshair of a hovered or a focused chart kept on its time
// when the panel redraws the screen. The page runs in headless Chrome on the stand-in for Orca
// (test/page/helpers/), whose worker answers the fleet and the session a test sets and changes
// between two refreshes; a test waits for the answer it needs to be drawn rather than for a time.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Page } from 'playwright-core';
import type { SessionView } from '../../src/protocol.ts';
import { answersOf, card, FIX } from './helpers/answers.ts';
import { at, burnLayersTo, call, crosshairAt, hoverTime, sessionWith, shownOnce } from './helpers/charts.ts';
import { isFocused, openPanel } from './helpers/page.ts';

// The session chart, as the keyboard reaches it.
const chartNamed = (page: Page) => page.getByRole('group', { name: 'Context, tokens and cost', exact: true });

// The tokens of an omp session with model calls at `clocks`.
const tokensAt = (...clocks: string[]): SessionView['tokens'] => ({ points: clocks.map((clock) => call(at(clock), 1000, 0, 0, 10)), hitRate: 'n/a', cold: null });

const FOUR = ['10:00', '10:10', '10:20', '10:30'];

// Waits until the chart `chart` has a point at `t`, as the page draws a new answer.
const pointDrawn = (page: Page, chart: string, t: number) => page.locator(`svg[data-chart="${chart}"] [data-cross][data-t="${t}"]`).waitFor({ state: 'attached' });

test('The session chart one Tab stop', async () => {
  const page = await sessionWith({ tokens: tokensAt(...FOUR) }, 'session', true);
  // the last Tab stop before the chart: the switch's Trace, under the header
  await page.locator('[data-press="view:trace"]').focus();

  await page.keyboard.press('Tab');

  assert.ok(await isFocused(chartNamed(page)));
  const { crosshairs, boxes } = await crosshairAt(page, 'session', at('10:30'));
  assert.deepEqual(crosshairs, [at('10:30')]);
  assert.equal(boxes.length, 1);
  await page.keyboard.press('Tab');
  assert.ok(!(await isFocused(chartNamed(page))));
});

test('Arrow keys move the crosshair', async () => {
  const page = await sessionWith({ tokens: tokensAt('10:00', '10:01', '10:02', '10:03', '10:04') }, 'session');
  await chartNamed(page).focus();
  await crosshairAt(page, 'session', at('10:04'));

  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');

  const { crosshairs, boxes } = await crosshairAt(page, 'session', at('10:02'));
  assert.deepEqual(crosshairs, [at('10:02')]);
  assert.deepEqual(
    boxes.map(({ lines }) => lines[0]),
    ['10:02'],
  );
  await page.keyboard.press('Home');
  assert.deepEqual((await crosshairAt(page, 'session', at('10:00'))).crosshairs, [at('10:00')]);
  await page.keyboard.press('End');
  assert.deepEqual((await crosshairAt(page, 'session', at('10:04'))).crosshairs, [at('10:04')]);
});

test('Escape hides the box', async () => {
  const page = await sessionWith({ tokens: tokensAt(...FOUR) }, 'session');
  const chart = chartNamed(page);
  await chart.focus();
  await crosshairAt(page, 'session', at('10:30'));

  await page.keyboard.press('Escape');

  assert.deepEqual(await shownOnce(page, 'session', ({ crosshairs, boxes }) => crosshairs.length + boxes.length === 0), { crosshairs: [], xs: [], dots: 0, boxes: [] });
  assert.ok(await isFocused(chart));
  await page.keyboard.press('ArrowLeft');
  const { crosshairs, boxes } = await crosshairAt(page, 'session', at('10:20'));
  assert.deepEqual(crosshairs, [at('10:20')]);
  assert.equal(boxes.length, 1);
});

// Out to the switch's Trace button under the header, not to another control whose focus would
// show another crosshair in its place.
test('Tab out of a chart takes its crosshair away', async () => {
  const page = await sessionWith({ tokens: tokensAt(...FOUR) }, 'session', true);
  await chartNamed(page).focus();
  await crosshairAt(page, 'session', at('10:30'));

  await page.keyboard.press('Shift+Tab');

  assert.ok(await isFocused(page.locator('[data-press="view:trace"]')));
  assert.deepEqual(await shownOnce(page, 'session', ({ crosshairs, boxes }) => crosshairs.length + boxes.length === 0), { crosshairs: [], xs: [], dots: 0, boxes: [] });
});

test('Hovered minute through a redraw', async () => {
  // the newest minute of the burn rate the worker answers: 12:48 while the clock reads 12:48:50,
  // 12:49 once it reads 12:49:01
  let end = at('12:48');
  const { page } = await openPanel(answersOf(() => ({ cards: [card(FIX)], burn: { layers: burnLayersTo(end), endMs: end } })));
  await page.locator('svg[data-chart="burn"]').waitFor();
  await hoverTime(page, 'burn', at('12:05'));
  const before = await crosshairAt(page, 'burn', at('12:05'));

  end = at('12:49');
  await pointDrawn(page, 'burn', at('12:49'));

  const { crosshairs, xs, boxes } = await crosshairAt(page, 'burn', at('12:05'));
  assert.deepEqual(crosshairs, [at('12:05')]);
  assert.ok(xs[0] < before.xs[0], `the crosshair moved from ${before.xs[0]} to ${xs[0]}`);
  assert.deepEqual(
    boxes.map(({ lines }) => lines.slice(0, 2)),
    [['12:05', 'All sessions $12.30/h']],
  );
});

test('Focused chart through a redraw', async () => {
  let clocks = FOUR;
  const page = await sessionWith(() => ({ tokens: tokensAt(...clocks) }), 'session');
  const chart = chartNamed(page);
  await chart.focus();
  await crosshairAt(page, 'session', at('10:30'));
  await page.keyboard.press('ArrowLeft');
  await crosshairAt(page, 'session', at('10:20'));

  clocks = [...FOUR, '10:40'];
  await pointDrawn(page, 'session', at('10:40'));

  assert.ok(await isFocused(chart));
  const { crosshairs, boxes } = await crosshairAt(page, 'session', at('10:20'));
  assert.deepEqual(crosshairs, [at('10:20')]);
  assert.deepEqual(
    boxes.map(({ lines }) => lines[0]),
    ['10:20'],
  );
});

test('Crosshair on the first point after its time', async () => {
  // the point of 10:20 gone from the next answer, as when the chart groups its points anew
  let clocks = FOUR;
  const page = await sessionWith(() => ({ tokens: tokensAt(...clocks) }), 'session');
  await hoverTime(page, 'session', at('10:20'));
  await crosshairAt(page, 'session', at('10:20'));

  clocks = ['10:00', '10:10', '10:25', '10:30', '10:40'];
  await pointDrawn(page, 'session', at('10:40'));

  const { crosshairs, boxes } = await crosshairAt(page, 'session', at('10:25'));
  assert.deepEqual(crosshairs, [at('10:25')]);
  assert.deepEqual(
    boxes.map(({ lines }) => lines[0]),
    ['10:25'],
  );
});

test('Focused chart the pointer left through a redraw', async () => {
  let clocks = FOUR;
  const page = await sessionWith(() => ({ tokens: tokensAt(...clocks) }), 'session');
  const chart = chartNamed(page);
  await chart.focus();
  await hoverTime(page, 'session', at('10:10'));
  await crosshairAt(page, 'session', at('10:10'));
  const header = (await page.locator('header[data-part="header"]').boundingBox())!;
  await page.mouse.move(header.x + 2, header.y + header.height / 2);
  await shownOnce(page, 'session', ({ crosshairs }) => crosshairs.length === 0);

  clocks = [...FOUR, '10:40'];
  await pointDrawn(page, 'session', at('10:40'));

  assert.ok(await isFocused(chart));
  assert.deepEqual(await shownOnce(page, 'session', ({ crosshairs }) => crosshairs.length === 0), { crosshairs: [], xs: [], dots: 0, boxes: [] });
});
