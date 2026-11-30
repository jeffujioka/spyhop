// The Spend tab of the live panel, as markup: what the running catch-up is reading, of a host and
// harness never read through, and the Orca hosts the last catch-up could not read, when there are
// any; then tiles: the range's cost, with its change against the previous period and, when part
// of it is from GitHub prices, where it comes from, its tokens, model calls and side calls' cost;
// for Week, Month and Year its cost over time in two bands, by repo and by cost part (an
// estimate), whose pinned day or month gives its breakdown by repo under the readout; its cost by
// repo, model and harness as ranked bars, each under its title and the line of what it means; then
// its costliest sessions, each a card that opens its session's screen. An empty range draws the
// tiles and says so.
// Pure: an answer in, a markup string out.

import { formatCompact, formatCost, formatCount, formatPercent, orNa } from '../core/format.js';
import { NA } from '../core/providers/index.js';
import type { CostlySession, Num, Range, RangeAnswer, RepoChart, SpendChart, SpendDay, SpendRepo, SpendRow, SpendView } from '../protocol.ts';
import { daysChart, repoDonut, usdLabel } from './charts.ts';
import { type BarRow, barList, deltaChip, emptyState, esc, kindOf, NAMED_ROWS, num, pressable, readNotes, type Segment, segmentedBar, tile, titled } from './html.ts';

// What the previous period is called in the title of a change's chip.
const BEFORE: Record<Range, string> = { day: 'yesterday', week: 'the 7 days before', month: 'the 30 days before', year: 'the 12 months before' };

// The colour of each cost part, by its series' name: cold-start rewrites in the colour of a cold
// start, the tokens' parts in those the session chart gives the kinds of tokens.
const PART_KINDS: Record<string, string> = { coldRewrites: 'k-cold', cacheWrites: 'k-write', cacheReads: 'k-read', uncached: 'k-uncached', output: 'k-output', notSplit: 'k-not-split' };

// The cost parts that are a series only where they are not 0.
const WHEN_THERE = ['uncached', 'notSplit'];

// The cost by cost part `parts` as its band stacks it: input not cached and `not split` left out
// when they are 0 at every point.
function partsShown({ series, points }: SpendChart): SpendChart {
  const kept = series.flatMap(({ name }, k) => (!WHEN_THERE.includes(name) || points.some(({ values }) => values[k] !== 0) ? [k] : []));
  return { series: kept.map((k) => series[k]), points: points.map((point) => ({ ...point, values: kept.map((k) => point.values[k]) })) };
}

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

// The table of the models `models` of a repo costing `cost`: a row each, titled by its short id
// (its full name on the row), with its cost and its share of the repo's cost (n/a with no share
// when either is n/a, or the repo's is 0), then a column per cost part of `parts`' series that
// the models' amounts of it total at least 1% of the repo's cost (of the models' that can be read
// when the repo's is n/a). A cell is the model's amount of the part to the cent, `-` for none,
// and under it a thin bar, the amount's share of the model's cost, in the part's colour; a model
// whose cost is n/a has `-` and no bar. Under it, a note that the parts are an estimate and the
// parts left out, with their totals.
function modelTable(models: SpendRepo['models'], cost: Num, parts: SpendChart['series']) {
  const figure = (value: string, more = '') => `<span class="num${more}">${esc(value)}</span>`;
  const totals = parts.map((_, k) => models.reduce((sum, { parts: costs }) => sum + costs[k], 0));
  const whole = cost === NA ? models.reduce((sum, { cost: own }) => sum + (own === NA ? 0 : own), 0) : cost;
  const shown = parts.flatMap((_, k) => (totals[k] > 0 && totals[k] >= whole / 100 ? [k] : []));
  const left = parts.flatMap(({ short }, k) => (!shown.includes(k) && totals[k] >= 0.005 ? [`${short} ${formatCost(totals[k])}`] : []));
  const head = shown.map((k) => `<th data-part="column" data-name="${esc(parts[k].name)}"><i class="${PART_KINDS[parts[k].name]}"></i>${esc(parts[k].short)}</th>`);
  const rows = models.map(({ name, short, cost: own, parts: costs }) => {
    const share = own === NA || cost === NA || cost === 0 ? NA : own / cost;
    const amount = figure(formatCost(own), ' strong') + (share === NA ? '' : figure(formatPercent(share), ' muted'));
    const cells = shown.map((k) => {
      const kind = PART_KINDS[parts[k].name];
      if (own === NA) return `<td data-part="cell" data-name="${esc(parts[k].name)}">${figure('-')}</td>`;
      const there = costs[k] >= 0.005;
      const width = there && own > 0 ? +Math.min(100, (costs[k] / own) * 100).toFixed(1) : 0;
      return `<td data-part="cell" data-name="${esc(parts[k].name)}">${figure(there ? formatCost(costs[k]) : '-')}<span class="meter"><i class="${kind}" style="width:${width}%"></i></span></td>`;
    });
    return `<tr data-part="model" title="${esc(name)}"><th data-part="model-title" class="muted" scope="row">${esc(short)}</th><td data-part="model-cost">${amount}</td>${cells.join('')}</tr>`;
  });
  const note = `By cost part (estimate).${left.length === 0 ? '' : ` Under 1% of the repo's cost, left out: ${left.join(', ')}.`}`;
  return (
    `<div data-part="model-scroll"><table data-part="model-table"><thead><tr><th></th><th>cost</th>${head.join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>` +
    `<p data-part="parts-note" class="muted">${esc(note)}</p>`
  );
}

// The breakdown of the pinned day or month `day` (a `unit`) of a chart whose repo series are
// `series` and whose cost parts are `parts`' series: its donut by repo (repoDonut), `picked` the
// repo picked; then the picked repo's line, its cost, cost per call and context tokens per call,
// and the table of its models by cost part (modelTable). `Nothing on this day` (or month) when no
// repo cost anything.
function breakdown({ repos }: SpendDay, unit: string, series: RepoChart['series'], parts: SpendChart['series'], picked: string | null) {
  if (repos.length === 0) return `<p data-part="nothing" class="muted">Nothing on this ${unit}</p>`;
  const ring = repoDonut(
    `Cost of the ${unit} by repo`,
    repos.map(({ name, short, cost }) => ({ name, short, value: cost, amount: formatCost(cost) })),
    series,
    picked,
  );
  const repo = repos.find(({ name }) => name === ring.picked);
  if (!repo) return ring.html;
  const figure = (value: string) => `<span class="num">${esc(value)}</span>`;
  const line =
    `<div data-part="picked-line" title="${esc(repo.name)}">${esc(repo.short)} · ${figure(formatCost(repo.cost))} · ${figure(formatCost(repo.perCall))} per call · ` +
    `${figure(orNa(repo.contextPerCall, formatCompact))} tokens of context per call · by model:</div>`;
  return `${ring.html}${line}${modelTable(repo.models, repo.cost, parts)}`;
}

// The Spend tab of `answer`, with the day or month `pinned` pinned on its chart when given, and
// its breakdown with the repo `picked` picked (the first when none is, or it is not on the
// donut); '' when it holds no Spend tab.
export function spendTab({ range, spend, notRead, progress }: RangeAnswer, pinned: string | null = null, picked: string | null = null): string {
  if (!spend) return '';
  const { cost, calls, tokens, chart, parts, days, byRepo, byModel, byHarness, costliest } = spend;
  const head = readNotes({ notRead, progress }) + tiles(range, spend);
  if (cost === 0 && calls === 0 && tokens === 0) return head + emptyState();
  const shown = parts && partsShown(parts);
  const unit = range === 'year' ? 'month' : 'day';
  const day = pinned === null ? undefined : days?.find(({ key }) => key === pinned);
  const over =
    chart && shown
      ? titled(
          'Cost over time',
          `What each ${unit} cost, by repo and by what it paid for`,
          daysChart('cost', [
            { kind: 'stack', name: 'repo', title: 'Cost, by repo', chart, format: formatCost, label: usdLabel },
            { kind: 'stack', name: 'parts', title: 'Cost, by cost part (estimate)', chart: shown, format: formatCost, label: usdLabel, colours: shown.series.map(({ name }) => PART_KINDS[name]) },
          ], pinned, day && parts ? breakdown(day, unit, chart.series, parts.series, picked) : ''),
        )
      : '';
  const lists =
    list('repo', 'By repo', 'What each repo cost, by its origin, else its folder', byRepo) +
    list('model', 'By model', 'What each model cost, with its provider where the harness logs one', byModel) +
    list('harness', 'By harness', 'What each harness cost', byHarness) +
    costliestList(costliest);
  return `${head}${over}${lists}`;
}
