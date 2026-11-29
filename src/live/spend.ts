// The Spend tab of the live panel, as markup: what the running catch-up is reading, of a host and
// harness never read through, and the Orca hosts the last catch-up could not read, when there are
// any; then tiles: the range's cost, with its change against the previous period and, when part
// of it is from GitHub prices, where it comes from, its tokens, model calls and side calls' cost;
// for Week, Month and Year its cost over time, stacked by model; its cost by repo, model and
// harness as ranked bars, each under its title and the line of what it means; then its costliest
// sessions, each a card that opens its session's screen. An empty range draws the tiles and says
// so.
// Pure: an answer in, a markup string out.

import { formatCompact, formatCost, formatCount, formatPercent, orNa } from '../core/format.js';
import { NA } from '../core/providers/index.js';
import type { CostlySession, Num, Range, RangeAnswer, SpendRow, SpendView } from '../protocol.ts';
import { daysChart, usdLabel } from './charts.ts';
import { type BarRow, barList, deltaChip, emptyState, esc, kindOf, NAMED_ROWS, num, pressable, readNotes, type Segment, segmentedBar, tile, titled } from './html.ts';

// What the previous period is called in the title of a change's chip.
const BEFORE: Record<Range, string> = { day: 'yesterday', week: 'the 7 days before', month: 'the 30 days before', year: 'the 12 months before' };

// Where the cost comes from, as a bar of its parts, only when part of it is from GitHub prices:
// that part, then the rest as the harnesses logged it.
function sourcesOf(sources: SpendView['sources']) {
  if (!sources || sources.copilot === NA || sources.logged === NA || sources.copilot < 0.005) return '';
  const part = (name: string, usd: number, words: string, kind: string): Segment => ({ name, value: usd < 0.005 ? 0 : usd, amount: formatCost(usd), words, kind });
  return segmentedBar([part('copilot', sources.copilot, 'from tokens at GitHub prices', 'k-s1'), part('logged', sources.logged, 'as the harness logged it', 'k-s2')]);
}

// The rows of `rows` as bars: the NAMED_ROWS costliest by name and the rest summed as `others`
// (n/a when a cost it sums is, its share that of those readable), each bar as wide as its row's
// share of the largest.
function barsOf(rows: SpendRow[]): BarRow[] {
  const rest = rows.slice(NAMED_ROWS);
  const others: SpendRow[] =
    rest.length === 0
      ? []
      : [
          {
            name: 'others',
            short: 'others',
            provider: null,
            cost: rest.some(({ cost }) => cost === NA) ? NA : rest.reduce((sum, { cost }) => sum + (cost as number), 0),
            share: rest.reduce((sum, { share }) => sum + (share === NA ? 0 : share), 0),
          },
        ];
  const shown = [...rows.slice(0, NAMED_ROWS), ...others].map((row) => (row.cost === NA ? { ...row, share: NA as Num } : row));
  const top = Math.max(0, ...shown.map(({ share }) => (share === NA ? 0 : share)));
  return shown.map(({ name, short, provider, cost, share }, i) => ({
    name,
    short,
    provider,
    amount: formatCost(cost),
    share,
    bar: share === NA ? NA : top === 0 ? 0 : share / top,
    kind: kindOf(i, name),
  }));
}

// The list `key` (`data-list`) of `rows` under its title and meaning; '' without a row.
function list(key: string, title: string, meaning: string, rows: SpendRow[]) {
  return rows.length === 0 ? '' : titled(title, meaning, barList(key, barsOf(rows)));
}

// The costliest sessions: a card each, which opens its Live card's session screen, or else the
// screen of the past session, with its title (two lines at most), repo, harness and host, its
// cost and a bar as wide as its share of the costliest's; '' without a row.
function costliestList(sessions: CostlySession[]) {
  if (sessions.length === 0) return '';
  const top = Math.max(0, ...sessions.map(({ cost }) => (cost === NA ? 0 : cost)));
  const words = (name: string, value: string, title = '') => `<span class="chip" data-figure="${name}"${title ? ` title="${esc(title)}"` : ''}>${esc(value)}</span>`;
  const cards = sessions.map(({ id, title, repo, repoShort, harness, host, cost, card }) => {
    const bar = cost === NA || top === 0 ? '' : `<span class="meter"><i style="width:${+((cost / top) * 100).toFixed(1)}%"></i></span>`;
    return (
      `<div data-part="costly" ${card === null ? pressable('past', id) : pressable('open', card)} class="item costly">` +
      `<div class="row"><b class="title grow" data-clamp title="${esc(title)}">${esc(title)}</b>${num('sessionCost', formatCost(cost))}</div>` +
      `<div class="row meta">${words('repo', repoShort, repo)}${words('harness', harness)}${words('host', host)}</div>${bar}</div>`
    );
  });
  return titled('Costliest sessions', 'The sessions that logged a model call in the range, by what they cost with their sub-agents', `<div data-list="costliest">${cards.join('')}</div>`);
}

// The tiles of the tab: the cost, tokens, model calls and side calls' cost.
function tiles(range: Range, spend: SpendView) {
  const { cost, tokens, calls, sideCost, sideShare, sources, deltas, previousCost, costAtLeast } = spend;
  const before = BEFORE[range];
  const costTitle = previousCost === NA ? '' : `Against ${formatCost(previousCost)} ${before}`;
  const atLeast = costAtLeast !== null ? `<p data-part="at-least" class="muted">at least ${formatCost(costAtLeast)}, the rest n/a</p>` : '';
  const hero = tile('What the range cost', 'Every harness session on every Orca host, sub-agents included', `${num('cost', formatCost(cost), 'hero')} ${deltaChip(deltas.cost, 'cost', costTitle)}`, {
    more: atLeast + sourcesOf(sources),
    wide: true,
  });
  const against = `Against ${before}`;
  const exact = tokens === NA ? '' : formatCount(tokens);
  return (
    `<div class="tiles">${hero}` +
    tile('Tokens', 'Prompt and output, cached too', `${num('tokens', orNa(tokens, formatCompact), 'hero', exact)} ${deltaChip(deltas.tokens, 'neutral', against)}`) +
    tile('Model calls', 'Every call, sub-agents too', `${num('calls', orNa(calls, formatCount), 'hero')} ${deltaChip(deltas.calls, 'neutral', against)}`) +
    tile('Side calls', "omp's titles and recaps, and their share", num('sideCost', formatCost(sideCost), 'hero'), {
      more: sideShare === NA ? '' : `<p class="muted" data-part="side-share">${num('sideShare', formatPercent(sideShare))} of the cost</p>`,
    }) +
    `</div>`
  );
}

// The Spend tab of `answer`; '' when it holds no Spend tab.
export function spendTab({ range, spend, notRead, progress }: RangeAnswer): string {
  if (!spend) return '';
  const { cost, calls, tokens, chart, byRepo, byModel, byHarness, costliest } = spend;
  const head = readNotes({ notRead, progress }) + tiles(range, spend);
  if (cost === 0 && calls === 0 && tokens === 0) return head + emptyState();
  const over = chart
    ? titled('Cost over time', range === 'year' ? 'What each month cost, by model' : 'What each day cost, by model', daysChart('cost', [{ kind: 'stack', name: 'cost', title: 'Cost', chart, format: formatCost, label: usdLabel }]))
    : '';
  const lists =
    list('repo', 'By repo', 'What each repo cost, by its origin, else its folder', byRepo) +
    list('model', 'By model', 'What each model cost, with its provider where the harness logs one', byModel) +
    list('harness', 'By harness', 'What each harness cost', byHarness) +
    costliestList(costliest);
  return `${head}${over}${lists}`;
}
