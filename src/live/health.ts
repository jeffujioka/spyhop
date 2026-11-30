// The Health tab of the live panel, as markup: what the running catch-up is reading and the Orca
// hosts it could not read, as the other range tabs say them; tiles for the range's failed model
// calls (with their share of the model calls and their change against the previous period), the
// retries that recovered, the calls cut at the maximum length with their cost, and the thinking
// tokens; for Week, Month and Year the failed calls over time, stacked by type; the failed calls
// by type, Orca host and provider as ranked bars; each model's typical and slow reply time as a
// range on one log-scaled time axis; the calls cut at the maximum length and the thinking tokens
// by model as ranked bars; each under its title and the line of what it means, with a left-out
// note of the harnesses a figure leaves out. A range with no failed call says so.
// Pure: an answer in, a markup string out.

import { formatCompact, formatCost, formatCount, formatSeconds, orNa } from '../core/format.js';
import { NA } from '../core/providers/index.js';
import type { HealthView, Num, Range, RangeAnswer } from '../protocol.ts';
import { daysChart } from './charts.ts';
import { type BarRow, barList, chip, deltaChip, emptyState, esc, kindOf, NAMED_ROWS, num, readNotes, tile, titled } from './html.ts';

// What the previous period is called in the title of a change's chip.
const BEFORE: Record<Range, string> = { day: 'yesterday', week: 'the 7 days before', month: 'the 30 days before', year: 'the 12 months before' };

// The types of failure in the order that gives each its colour, as the view names them: the same
// colour in the chart over time and in the list by type.
const TYPES = ['network', 'auth', 'not found', 'rate limit', 'server', 'other'];
const typeKind = (name: string) => kindOf(Math.max(0, TYPES.indexOf(name)));

// The most models a list of models names before the rest are opened with `show all`.
const NAMED_REPLIES = 12;

// The note that says which harnesses `names` leave out of the figure `part`, as `what` they log.
const leftOut = (part: string, names: string[], what: string) =>
  names.length === 0 ? '' : `<p data-part="left-out-${part}" class="muted">This leaves out ${esc(names.join(', '))}, which ${names.length === 1 ? 'logs' : 'log'} ${what}.</p>`;

// A figure's words: its value, or n/a.
const count = (value: Num) => (value === NA ? NA : formatCount(value));

// A share of failed calls as a tile writes it: to a tenth of a percent, `<0.1%` for one that rounds
// to none, `3%` for a whole one.
function rateText(rate: number) {
  if (rate > 0 && rate < 0.0005) return '<0.1%';
  return `${Number((rate * 100).toFixed(1))}%`;
}

// The rows `rows` (a name each and a value to rank by) as bars, in their order: the NAMED_ROWS
// first by name and, when `fold`, the rest summed as `others`; each bar as wide as its row's share
// of the top. A value n/a draws a muted n/a row with no bar and no share. `amount` writes a row's
// figure, `figure` names it (`data-figure`), `kind` gives its colour.
type Ranked = { name: string; short?: string; provider?: string | null; value: Num; amount: string };
function bars(list: string, rows: Ranked[], kind: (name: string, i: number) => string, fold = false): BarRow[] {
  const shown: Ranked[] = fold && rows.length > NAMED_ROWS ? [...rows.slice(0, NAMED_ROWS), { name: 'others', value: rows.slice(NAMED_ROWS).reduce((sum, { value }) => sum + (value === NA ? 0 : value), 0), amount: '' }] : rows;
  const total = shown.reduce((sum, { value }) => sum + (value === NA ? 0 : value), 0);
  const top = Math.max(0, ...shown.map(({ value }) => (value === NA ? 0 : value)));
  return shown.map(({ name, short, provider, value, amount }, i) => ({
    name,
    short: short ?? name,
    provider: provider ?? null,
    amount: name === 'others' && amount === '' ? formatCount(value as number) : amount,
    share: value === NA || total === 0 ? NA : value / total,
    bar: value === NA || top === 0 ? NA : value / top,
    kind: kind(name, i),
    figure: name === 'others' ? undefined : `${list}-${name}`,
  }));
}

// A list of failed calls (`rows`: name and count) under its title; '' without a row.
function failures(list: string, title: string, meaning: string, rows: HealthView['byType'], kind: (name: string, i: number) => string, fold: boolean) {
  const ranked = bars(list, rows.map(({ name, count: value }) => ({ name, value, amount: formatCount(value) })), kind, fold);
  return rows.length === 0 ? '' : titled(title, meaning, barList(list, ranked));
}

// The round time `ms` as an axis writes it: 500ms, 2s, 1m.
function tickText(ms: number) {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 120_000) return `${Number((ms / 1000).toPrecision(3))}s`;
  return `${Number((ms / 60_000).toPrecision(3))}m`;
}

// One model's reply times: its name above (the provider chip and the id, which never split), a dot
// at its typical time and a bar from it to its slow one on the shared axis, and the two times.
function replyRow({ model, short, provider, typical, slow, from, to }: HealthView['replies'][number], ticks: { at: number }[]) {
  const grid = ticks.map(({ at }) => `<i class="rtick" style="left:${+(at * 100).toFixed(2)}%"></i>`).join('');
  const bar = `<i class="rbar" style="left:${+(from * 100).toFixed(2)}%;width:${+(Math.max(0, to - from) * 100).toFixed(2)}%"></i><i class="rdot" style="left:${+(from * 100).toFixed(2)}%"></i>`;
  const times = `${formatSeconds(typical)} · ${formatSeconds(slow)}`;
  return (
    `<div data-name="${esc(model)}" class="item range">` +
    `<div class="label" title="${esc(model)}">${provider ? `${chip(provider)} ` : ''}<span class="short">${esc(short)}</span></div>` +
    `<div class="rline"><div class="rtrack" role="img" aria-label="${esc(`typical ${formatSeconds(typical)}, slow ${formatSeconds(slow)}`)}" title="${esc(times)}">${grid}${bar}</div>` +
    `<span class="figs">${num(`typical-${model}`, formatSeconds(typical))}<span class="muted"> · </span>${num(`slow-${model}`, formatSeconds(slow))}</span></div>` +
    `</div>`
  );
}

// The reply times of every model on one log-scaled axis: the legend and the axis' times once at
// the top, the NAMED_REPLIES slowest models and the rest under `show all`.
function replyRanges({ replies, axis }: HealthView) {
  if (replies.length === 0 || !axis) return '';
  const rows = replies.map((reply) => replyRow(reply, axis.ticks));
  const legend = `<div class="row key muted"><span><i class="rdot"></i>typical</span><span><i class="rbar"></i>slow</span></div>`;
  const marks = `<div class="rline"><div class="raxis muted" aria-hidden="true">${axis.ticks.map(({ ms, at }) => `<span class="num" style="left:${+(at * 100).toFixed(2)}%">${tickText(ms)}</span>`).join('')}</div><span class="figs"></span></div>`;
  const rest = rows.slice(NAMED_REPLIES);
  const more = rest.length === 0 ? '' : `<details class="more-rows"><summary>show all ${replies.length}</summary>${rest.join('')}</details>`;
  return titled(
    'Reply times',
    'How long each model took to answer: the typical call (the median) and the slow one (the 95th percentile), over the calls that ended without failure',
    `${legend}${marks}<div data-list="replies" class="ranges">${rows.slice(0, NAMED_REPLIES).join('')}${more}</div>`,
  );
}

// The tiles of the tab: the failed calls, the retries, the calls cut and the thinking tokens.
function tiles(range: Range, health: HealthView) {
  const { failed, calls, rate, change, previousFailed, retries, cutTotal, thinkingTotal } = health;
  const before = BEFORE[range];
  const against = previousFailed === NA ? '' : `Against ${formatCount(previousFailed)} ${before}`;
  const share = rate === NA || calls === NA ? `<p class="muted" data-part="failure-rate">n/a</p>` : `<p class="muted" data-part="failure-rate">${num('failureRate', rateText(rate))} of ${num('modelCalls', formatCount(calls))} calls</p>`;
  const hero = tile('Failed model calls', 'Model calls that ended in an error, not those the developer interrupted', `${num('failed', count(failed), 'hero')} ${deltaChip(change, 'cost', against)}`, { more: share, wide: true });
  const cost = cutTotal.cost === NA ? 'cost n/a' : `${formatCost(cutTotal.cost)} cost`;
  return (
    `<div class="tiles">${hero}` +
    tile('Retries that recovered', 'Failed, then succeeded on a retry', num('retries', count(retries), 'hero')) +
    tile('Output cut', 'Cut at the maximum length, and their cost', num('cutCalls', formatCount(cutTotal.calls), 'hero'), {
      more: `<p class="muted">${num('cutCost', cost)}</p>`,
    }) +
    tile('Thinking tokens', 'Spent before answering', num('thinkingTokens', orNa(thinkingTotal, formatCompact), 'hero', thinkingTotal === NA ? '' : formatCount(thinkingTotal))) +
    `</div>`
  );
}

// The Health tab of `answer`, with the day or month `pinned` pinned on its chart when given; ''
// when it holds no Health tab.
export function healthTab({ range, health, notRead, progress }: RangeAnswer, pinned: string | null = null): string {
  if (!health) return '';
  const { failed, chart, rates, byType, byHost, byProvider, cut, thinking } = health;
  const head = readNotes({ notRead, progress }) + tiles(range, health) + leftOut('retries', health.retriesLeftOut, 'no retries');
  const calm = failed === 0 ? emptyState('No failed model calls in this range') : '';
  const over =
    chart && failed !== NA && failed > 0
      ? titled(
          'Failures over time',
          range === 'year' ? 'Failed model calls each month, by type, and their share of the model calls' : 'Failed model calls each day, by type, and their share of the model calls',
          daysChart('failed', [
            { kind: 'stack', name: 'failed', title: 'Failed calls', chart, format: formatCount, label: (v) => (Number.isInteger(v) ? formatCount(v) : ''), colours: chart.series.map(({ name }) => typeKind(name)) },
            ...(rates?.some(({ v }) => v !== NA) ? [{ kind: 'share' as const, name: 'rate', title: 'Share of calls', points: rates }] : []),
          ], pinned),
        )
      : '';
  const neutral = () => 'k-others';
  const lists =
    failures('failed-type', 'Failed by type', 'Failed model calls by what went wrong: the network, the login, a missing model, a rate limit, the server, or something else', byType, typeKind, false) +
    failures('failed-host', 'Failed by Orca host', 'Failed model calls by the Orca host they ran on', byHost, neutral, true) +
    failures('failed-provider', 'Failed by provider', 'Failed model calls by the provider of their model', byProvider, neutral, true);
  const cutRows = bars(
    'cut',
    cut.map(({ model, short, provider, calls, cost }) => ({ name: model, short, provider, value: calls, amount: `${formatCount(calls)} · ${cost === NA ? NA : formatCost(cost)}` })),
    (_, i) => kindOf(i),
  );
  const thinkingRows = bars(
    'thinking',
    thinking.map(({ model, short, provider, tokens }) => ({ name: model, short, provider, value: tokens, amount: count(tokens) })),
    (_, i) => kindOf(i),
  );
  const cutList =
    cut.length === 0
      ? ''
      : titled(
          'Output cut at the maximum length',
          'Model calls whose reply the model had to stop at its maximum length, by model, with what they cost',
          `${barList('cut', cutRows, NAMED_REPLIES)}${leftOut('cut', health.cutLeftOut, 'no cost for these calls')}`,
        );
  const thinkingList =
    thinking.length === 0
      ? ''
      : titled('Thinking tokens by model', 'The tokens each model spent thinking before it answered', `${barList('thinking', thinkingRows, NAMED_REPLIES)}${leftOut('thinking', health.thinkingLeftOut, 'no thinking tokens')}`);
  return `${head}${calm}${over}${lists}${replyRanges(health)}${cutList}${thinkingList}`;
}
