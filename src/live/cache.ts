// The Cache tab of the live panel, as markup: what the running catch-up is reading and the Orca
// hosts it could not read, as the Spend tab says them; then tiles: the range's cache hit rate, with
// its change against the previous period and a bar of the tokens read from the cache, written to it
// and sent not cached, and its cold starts, the tokens they wrote again and their cost, each with
// its change; for Week, Month and Year the hit rate over time as an area chart on a scale of 0 to
// 100% and the cold starts over time stacked by repo, whose pinned day or month gives its cold
// starts by repo under the readout; the cold starts by miss cause as ranked bars
// (the tokens they wrote again and their cost, with a note of the harnesses that log no such cost);
// the returns by time away as paired bars of the returns and how many found the cache cold; the
// compactions by kind; and a hint per cause other than `other` that has cold starts: each under
// its title and the line of what it means. An empty range draws the tiles and says so.
// Pure: an answer in, a markup string out.

import { formatCompact, formatCost, formatCount, formatPercent, orNa } from '../core/format.js';
import { NA } from '../core/providers/index.js';
import type { CacheDay, CacheView, Num, Range, RangeAnswer, RepoChart } from '../protocol.ts';
import { daysChart, repoDonut } from './charts.ts';
import { type BarRow, barList, chip, deltaChip, emptyState, esc, kindOf, num, readNotes, type Segment, segmentedBar, tile, titled } from './html.ts';

// Each miss cause: how a row names it, what happened, as a hint says it after the cold starts it
// caused, and the colour class it has in every chart and list of the tab.
const CAUSES: Record<string, { name: string; what: string; kind: string }> = {
  expired: { name: 'Back after the cache expired', what: 'after the cache expired', kind: 'k-s1' },
  model: { name: 'Model switched', what: 'after a switch of model', kind: 'k-s2' },
  thinking: { name: 'Thinking level changed', what: 'after a change of thinking level', kind: 'k-s3' },
  compaction: { name: 'After a compaction', what: 'after a compaction', kind: 'k-s4' },
  other: { name: 'Other', what: 'for no cause spyhop can tell', kind: 'k-others' },
};

const BANDS: Record<string, string> = { under5: 'Under 5 minutes', to60: '5 to 60 minutes', over60: 'Over 60 minutes' };

// What the previous period is called in the title of a change's chip.
const BEFORE: Record<Range, string> = { day: 'yesterday', week: 'the 7 days before', month: 'the 30 days before', year: 'the 12 months before' };

// `count` of a thing: "1 return", "2 returns".
const counted = (count: Num, one: string) => (count === 1 ? `1 ${one}` : `${formatCount(count)} ${one}s`);

// The chip of the change of the hit rate, `change`, in points of 1 (`▲ 3 pts`), green when up, as
// it is better, and orange when down; muted when it rounds to 0; none when it cannot be told.
function pointsChip(change: Num, title: string) {
  if (change === NA) return '';
  const points = Math.round(Math.abs(change) * 100);
  const tone = points === 0 ? 'muted' : change > 0 ? 'ok' : 'hot';
  return `<span class="chip delta tone-${tone}" data-part="delta" title="${esc(title)}">${points === 0 ? '0 pts' : `${change > 0 ? '▲' : '▼'} ${points} ${points === 1 ? 'pt' : 'pts'}`}</span>`;
}

// The parts of the prompt tokens as a bar: read from the cache, written to it and sent not cached,
// in the colours the session chart gives them; '' when they are not known.
function partsBar({ read, write, uncached }: CacheView['parts']) {
  if (read === NA || write === NA || uncached === NA) return '';
  const part = (name: string, tokens: number, words: string, kind: string): Segment => ({ name, value: tokens, amount: formatCompact(tokens), words, kind });
  return segmentedBar([part('partRead', read, 'read from cache', 'k-read'), part('partWritten', write, 'written to cache', 'k-write'), part('partUncached', uncached, 'not cached', 'k-uncached')]);
}

// The tiles: the hit rate with its parts, the cold starts, the tokens they wrote again and their cost.
function tiles(range: Range, { hitRate, parts, cold, previous, deltas }: CacheView) {
  const before = BEFORE[range];
  const against = `Against ${before}`;
  const rateTitle = previous.hitRate === NA ? '' : `Against ${formatPercent(previous.hitRate)} ${before}`;
  const hero = tile('Cache hit rate', 'The share of prompt tokens read from the prompt cache instead of written to it or sent not cached', `${num('hitRate', formatPercent(hitRate), 'hero')} ${pointsChip(deltas.hitRate, rateTitle)}`, {
    more: partsBar(parts),
    wide: true,
  });
  const cost = cold.cost === null ? NA : cold.cost;
  return (
    `<div class="tiles">${hero}` +
    tile('Cold starts', 'Model calls that wrote the prompt again', `${num('coldStarts', orNa(cold.count, formatCount), 'hero')} ${deltaChip(deltas.cold, 'cost', against)}`) +
    tile('Written again', 'Tokens those calls wrote to the cache', `${num('coldTokens', orNa(cold.tokens, formatCompact), 'hero', cold.tokens === NA ? '' : formatCount(cold.tokens))} ${deltaChip(deltas.tokens, 'cost', against)}`) +
    tile('Cost of cold starts', 'What writing them again cost', `${num('coldCost', orNa(cost, formatCost), 'hero')} ${deltaChip(deltas.cost, 'cost', against)}`) +
    `</div>`
  );
}

// The cold starts of the miss causes as ranked bars, most first, equal ones in the causes' order;
// each reads its count, the tokens it wrote again and its cost, none when no cold start of the
// cause has one, and its share of the cold starts; and the cost's left-out note.
function coldStarts({ causes, costLeftOut }: CacheView) {
  const ranked = causes.map((row, order) => ({ ...row, order })).sort((a, b) => (b.cold === NA ? -1 : (b.cold as number)) - (a.cold === NA ? -1 : (a.cold as number)) || a.order - b.order);
  const top = Math.max(0, ...ranked.map(({ share }) => (share === NA ? 0 : share)));
  const rows: BarRow[] = ranked.map(({ cause, cold, tokens, cost, share }) => {
    const words = cold === NA ? NA : [formatCount(cold), formatCount(tokens), ...(cost === null ? [] : [formatCost(cost)])].join(' · ');
    return { name: CAUSES[cause]?.name ?? cause, short: CAUSES[cause]?.name ?? cause, provider: null, amount: words, share, bar: share === NA ? NA : top === 0 ? 0 : share / top, kind: CAUSES[cause]?.kind ?? 'k-others', figure: `cold-${cause}` };
  });
  const note = costLeftOut.length > 0 ? `<p data-part="left-out" class="muted">The cost leaves out ${esc(costLeftOut.join(', '))}, which log no cost for these cache writes.</p>` : '';
  return titled('Cold starts by cause', 'Model calls that wrote the prompt to the cache again instead of reading it, by what caused them: how many, the tokens written and what they cost', `${barList('cold', rows)}${note}`);
}

// The breakdown of the pinned day or month `day` (a `unit`) of a chart whose repo series are
// `series`: its donut of cold starts by repo (repoDonut), `picked` the repo picked; then the
// picked repo's line, with its hit rate, over a column per miss cause it had, most first (equal
// ones in the causes' order), each with its count and as tall as its count is of the most, in the
// repo's colour. `No cold starts on this day` (or month) when no repo had one.
function breakdown({ repos }: CacheDay, unit: string, series: RepoChart['series'], picked: string | null) {
  if (repos.length === 0) return `<p data-part="nothing" class="muted">No cold starts on this ${unit}</p>`;
  const ring = repoDonut(
    `Cold starts of the ${unit} by repo`,
    repos.map(({ name, short, cold }) => ({ name, short, value: cold, amount: formatCount(cold) })),
    series,
    picked,
  );
  const repo = repos.find(({ name }) => name === ring.picked);
  if (!repo) return ring.html;
  const line = `<div data-part="picked-line" title="${esc(repo.name)}">Cold starts of ${esc(repo.short)} by cause · its hit rate <span class="num">${esc(formatPercent(repo.hitRate))}</span></div>`;
  const ranked = [...repo.causes].sort((a, b) => b.cold - a.cold);
  const most = ranked[0]?.cold ?? 0;
  const columns = ranked.map(({ cause, cold }) => {
    const name = CAUSES[cause]?.name ?? cause;
    return (
      `<div data-part="cause" class="cause" title="${esc(name)}">${num('cause-cold', formatCount(cold))}` +
      `<span class="track"><i data-part="cause-bar" class="${ring.kind}" style="height:${+((cold / most) * 100).toFixed(1)}%"></i></span>` +
      `<span data-part="cause-name" class="muted">${esc(name)}</span></div>`
    );
  });
  return `${ring.html}${line}<div data-part="causes" class="causes">${columns.join('')}</div>`;
}

// The hit rate and the cold starts over time as one chart of two bands on one axis of days or
// months: the hit rate when it is known on a day, on a scale that starts at 80% or 90% when it
// never falls under it, and the cold starts stacked by repo, each repo in the colour of its place
// on the Spend tab's chart, when the range has more than one day or month and a cold start, with
// the day or month `pinned` pinned and its breakdown (`breakdown`) under the readout, `picked`
// the repo picked in it; '' when it has neither.
function overTime(range: Range, { chart, stack, days }: CacheView, pinned: string | null, picked: string | null) {
  const rate = chart?.some(({ v }) => v !== NA) ? [{ kind: 'share' as const, name: 'hitRate', title: 'Cache hit rate', points: chart, floor: true }] : [];
  const cold =
    stack && stack.points.length >= 2 && stack.series.length > 0
      ? [{ kind: 'stack' as const, name: 'cold', title: 'Cold starts', chart: stack, format: formatCount, label: (v: number) => formatCount(+v.toFixed(1)), colours: stack.series.map(({ place }) => (place === null ? 'k-others' : kindOf(place))) }]
      : [];
  const bands = [...rate, ...cold];
  const unit = range === 'year' ? 'month' : 'day';
  const day = pinned === null ? undefined : days?.find(({ key }) => key === pinned);
  const more = day && stack ? breakdown(day, unit, stack.series, picked) : '';
  return bands.length === 0 ? '' : titled('Cache over time', `The cache hit rate and how many cold starts, by repo, each ${unit} had`, daysChart('cache', bands, pinned, more));
}

// The returns by their time away: a row each with how many returns, how many found the cache
// cold and the cold share, over a bar as long as the band's returns are of the busiest band's,
// its cold part in orange; '' without a row.
function timeAway({ away }: CacheView) {
  const most = Math.max(0, ...away.map(({ returns }) => (returns === NA ? 0 : returns)));
  const rows = away.map(({ band, returns, cold, coldShare }) => {
    const known = returns !== NA && cold !== NA;
    const words = known ? `${counted(returns, 'return')} · ${formatCount(cold)} cold` : NA;
    const tone = coldShare === NA ? '' : coldShare >= 0.5 ? 'hot' : coldShare >= 0.25 ? 'warning' : 'ok';
    const percent = coldShare === NA ? '' : chip(`${formatPercent(coldShare)} cold`, tone);
    const bar =
      known && most > 0 && returns > 0
        ? `<span class="pairtrack"><span class="pair" style="width:${+((returns / most) * 100).toFixed(1)}%"><i class="k-warm" style="width:${+((1 - (coldShare as number)) * 100).toFixed(1)}%"></i><i class="k-cold" style="width:${+((coldShare as number) * 100).toFixed(1)}%"></i></span></span>`
        : '';
    return (
      `<div class="item away${known ? '' : ' muted'}"><div class="row"><b class="grow">${BANDS[band] ?? esc(band)}</b>${percent}</div><div class="figline">${num(`away-${band}`, words)}</div>${bar}</div>`
    );
  });
  const key = `<div class="row key muted"><span class="k-warm"><i></i>returned to a warm cache</span><span class="k-cold"><i></i>found it cold</span></div>`;
  return titled('Time away', 'How long the developer was away before returning to a session, and how many found its prompt cache cold', `<div data-list="away">${rows.join('')}</div>${key}`);
}

// The compactions by kind, a chip each, the kinds there are counts of, marked inferred when any was
// told apart by inference.
function compactionKinds({ compactions: { idle, full, manual, inferred } }: CacheView) {
  const kinds = [['context full', full], ['idle', idle], ['manual', manual]] as const;
  const chips = kinds
    .map(([kind, count]) => `<span class="kind${count === 0 ? ' muted' : ''}"><b class="num">${esc(orNa(count, formatCount))}</b><span>${kind}</span></span>`)
    .join('');
  const mark = typeof inferred === 'number' && inferred > 0 ? `<span class="chip" data-part="inferred" title="omp logs no reason for a compaction, so its kind is told by inference">inferred</span>` : '';
  const body = [full, idle, manual].includes(NA) ? num('compactions', NA) : `<div class="kinds"><span class="kindset" data-figure="compactions">${chips}</span>${mark}</div>`;
  return titled('Compactions', 'How often a session was compacted: when its context was full, when it sat idle, or when the developer asked', body);
}

// A light bulb, drawn as lines in the colour of the text it is set in.
const BULB =
  '<svg class="bulb" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.9 10.5c.7.7.9 1.5.9 2.5h6c0-1 .2-1.8.9-2.5A6 6 0 0 0 12 3z"/></svg>';

// A hint per cause other than `other` with cold starts: a card in the cause's colour that says how
// many cold starts it caused and, when a cost can be read, that avoiding them would have saved up
// to that cost, an estimate.
function hints({ causes }: CacheView) {
  const found = causes.flatMap(({ cause, cold, cost }) => {
    if (cause === 'other' || typeof cold !== 'number' || cold === 0) return [];
    const saved = cost === null || cost === NA ? '' : `<span class="muted">Avoiding them would have saved up to ${num(`hint-${cause}`, formatCost(cost))}, <span data-estimate>an estimate</span></span>`;
    return [`<p data-part="hint" data-cause="${cause}" class="hint ${CAUSES[cause]?.kind ?? 'k-others'}">${BULB}<span class="words"><span><b>${counted(cold, 'cold start')}</b> ${esc(CAUSES[cause]?.what ?? cause)}</span>${saved}</span></p>`];
  });
  return found.length === 0 ? '' : titled('Hints', 'What caused cold starts that could have been avoided, and what avoiding them would have saved', found.join(''));
}

// The Cache tab of `answer`, with the day or month `pinned` pinned on its chart when given, and
// its breakdown with the repo `picked` picked (the first when none is, or it is not on the
// donut); '' when it holds no Cache tab.
export function cacheTab({ range, cache, notRead, progress }: RangeAnswer, pinned: string | null = null, picked: string | null = null): string {
  if (!cache) return '';
  const head = readNotes({ notRead, progress }) + tiles(range, cache);
  const empty = cache.hitRate === NA && cache.cold.count === 0 && cache.away.every(({ returns }) => returns === 0) && [cache.compactions.idle, cache.compactions.full, cache.compactions.manual].every((count) => count === 0);
  if (empty) return head + emptyState();
  return `${head}${overTime(range, cache, pinned, picked)}${coldStarts(cache)}${timeAway(cache)}${compactionKinds(cache)}${hints(cache)}`;
}
