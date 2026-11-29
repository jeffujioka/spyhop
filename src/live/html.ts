// Text put into the live panel's markup, escaped, so that a title or a folder name that holds
// markup is shown as text and never read as tags; the same in an attribute's quoted value. And
// the markup of a figure, which every screen writes alike, of a range tab's titled figure, of a
// part of a cost that says where it comes from, and the rows a list names; and the primitives the
// range tabs draw alike: a tile and its change chip, a ranked list of bars, a bar of the parts of
// one total, a progress bar, the status row of what could not be read, and the empty state.

import { formatCost, formatPercent } from '../core/format.js';
import { NA } from '../core/providers/index.js';
import type { Num, RangeAnswer } from '../protocol.ts';

// The rows a list names, the first of its order; the rest are summed as `others`.
export const NAMED_ROWS = 6;

// A row of a list: its name and its values, such as a tool's calls and failed calls.
export type Row = { name: string; values: Num[] };

// The first `named` rows of `rows`, then the rest summed as the row `others`, each of its values
// n/a when one it sums is; `rows` as they are when none is left.
export function topRows(rows: Row[], named: number): Row[] {
  const rest = rows.slice(named);
  if (rest.length === 0) return rows;
  const values = rest[0].values.map((_, i) => rest.reduce<Num>((sum, { values: own }) => (sum === NA || own[i] === NA ? NA : sum + own[i]), 0));
  return [...rows.slice(0, named), { name: 'others', values }];
}

// The part `usd` of a cost (`data-figure` `name`) and the words of where it comes from, as a line
// under the cost; '' when it is 0 (under half a cent) or not known.
export function costPart(name: string, usd: Num, words: string): string {
  return usd === NA || usd < 0.005 ? '' : `<div class="muted">${num(name, formatCost(usd))} ${words}</div>`;
}

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function esc(text: string): string {
  return text.replace(/[&<>"']/g, (char) => ESCAPES[char]);
}

// The figure `name` (`data-figure`, escaped, so a name taken from data is safe), reading `value`, in the font of figures (`.num`), with the
// classes `classes` beside it when given (a level's colour, a headline's size).
// `title`, when given, is the figure's `title` attribute: such as the exact count of a compact one.
export function num(name: string, value: string, classes = '', title = ''): string {
  return `<span class="num${classes ? ` ${classes}` : ''}" data-figure="${esc(name)}"${title ? ` title="${esc(title)}"` : ''}>${esc(value)}</span>`;
}

// A figure or chart of the range tabs (`data-part="figure"`, named by its title): its title in
// plain words, under it the one line of what it means, then `body`.
export function titled(title: string, meaning: string, body: string): string {
  return `<section data-part="figure" data-name="${esc(title)}"><b data-title>${esc(title)}</b><p data-meaning class="muted">${esc(meaning)}</p>${body}</section>`;
}

// The attributes that make a block the control whose `data-press` is `kind:` and the encoded id
// `id` (which holds a NUL, `::` and slashes): a block cannot go inside a <button>, so it is a
// button by its role, which the keyboard reaches (`tabindex`) and presses (src/panel.ts). `open`
// opens the session screen of a card, `past` that of a past session.
export function pressable(kind: 'open' | 'past', id: string): string {
  return `role="button" tabindex="0" data-press="${esc(`${kind}:${encodeURIComponent(id)}`)}"`;
}

// The colour class of the series or row `i` (from 0) of a chart or a list: the plugin's series
// colours in turn (`k-s1` to `k-s6`); `others` has its own.
export const kindOf = (i: number, name = '') => (name === 'others' ? 'k-others' : `k-s${(i % NAMED_ROWS) + 1}`);

// A small pill of `text`, `tone` being '' or the name of a level (`ok`, `warning`, `hot`, `critical`)
// that colours it, and `title` its `title` attribute when given.
export function chip(text: string, tone = '', title = ''): string {
  return `<span class="chip${tone ? ` tone-${tone}` : ''}"${title ? ` title="${esc(title)}"` : ''}>${esc(text)}</span>`;
}

// How a change against the previous period reads: a share of 1, as `▲ 12%`, `▼ 8%` or `0%`;
// `n/a` when it cannot be told.
export function changeText(change: Num): string {
  if (change === NA) return NA;
  const percent = Math.round(Math.abs(change) * 100);
  return percent === 0 ? '0%' : `${change > 0 ? '▲' : '▼'} ${formatPercent(Math.abs(change))}`;
}

// The chip of a `change` against the previous period (`changeText`), coloured by `meaning`: `cost`
// (more is worse, so up is hot and down ok), `rate` (more is better) or `neutral` (no colour), and
// `title` its `title`; muted when it rounds to 0; none when it cannot be told (n/a).
export function deltaChip(change: Num, meaning: 'cost' | 'rate' | 'neutral', title = ''): string {
  if (change === NA) return '';
  const flat = Math.round(Math.abs(change) * 100) === 0;
  const up = !flat && (change as number) > 0;
  const tone = flat || meaning === 'neutral' ? 'muted' : up === (meaning === 'cost') ? 'hot' : 'ok';
  return `<span class="chip delta tone-${tone}" data-part="delta"${title ? ` title="${esc(title)}"` : ''}>${esc(changeText(change))}</span>`;
}

// A tile of a range tab (`data-part="figure"` named by its title, as `titled` does): its title as a
// small label, `value` (the figure and what goes beside it) big, then the line of what it means and
// `more` under it; `wide` makes it span its row.
export function tile(title: string, meaning: string, value: string, { more = '', wide = false } = {}): string {
  return `<section data-part="figure" data-name="${esc(title)}" class="tile${wide ? ' wide' : ''}"><b data-title>${esc(title)}</b><div class="big">${value}</div><p data-meaning class="muted">${esc(meaning)}</p>${more}</section>`;
}

// A row of a ranked list of bars: what it is of by its full `name`, its `short` name, the
// `provider` chip of a model (null for none), its `amount` as written, its `share` of the list
// (n/a draws no share and no bar), the width its bar takes, `bar`, as a share of the list's top
// row, and the class `kind` of its colour; `figure`, when given, names the amount as a figure
// (`data-figure`).
export type BarRow = { name: string; short: string; provider: string | null; amount: string; share: Num; bar: Num; kind: string; figure?: string };

// A share as a row writes it: whole percents, `<1%` for a share that rounds to none.
const shareText = (share: number) => (share > 0 && share < 0.005 ? '<1%' : formatPercent(share));

// The ranked list `key` (`data-list`) of `rows`, as they are given: each a colour swatch, the short
// name (the full name in its `title`, a model's provider a chip before it, the id never split
// over lines), the amount, the share and under them a thin bar. A row whose share is n/a draws a muted
// n/a and no bar, so it never moves the scale. The rows after the first `named` (all by default)
// are left under a `show all` that opens them (no script).
export function barList(key: string, rows: BarRow[], named = rows.length): string {
  const items = rows.map(({ name, short, provider, amount, share, bar, kind, figure }) => {
    const known = share !== NA && bar !== NA;
    const label = `${provider ? `${chip(provider)} ` : ''}<span class="short">${esc(short)}</span>`;
    return (
      `<div data-name="${esc(name)}" class="item ranked ${kind}${known ? '' : ' muted'}">` +
      `<div class="row"><i class="sw"></i><span class="grow label" title="${esc(name)}">${label}</span>` +
      `<span class="figs"><span class="num" data-amount${figure ? ` data-figure="${esc(figure)}"` : ''}>${esc(amount)}</span><span class="num share muted">${known ? esc(shareText(share as number)) : ''}</span></span></div>` +
      (known ? `<span class="meter"><i style="width:${+(Math.min(1, Math.max(0, bar as number)) * 100).toFixed(1)}%"></i></span>` : '') +
      `</div>`
    );
  });
  const rest = items.slice(named);
  const more = rest.length === 0 ? '' : `<details class="more-rows"><summary>show all ${items.length}</summary>${rest.join('')}</details>`;
  return `<div data-list="${esc(key)}">${items.slice(0, named).join('')}${more}</div>`;
}

// A part of a total for `segmentedBar`: its figure's `name`, its `value` (in the bar), the
// `amount` as the legend writes it, the `words` after it, and the class `kind` of its colour.
export type Segment = { name: string; value: number; amount: string; words: string; kind: string };

// A bar of the `segments` of one total, each as wide as its share of it, under a legend of each
// one's amount and words; a segment of no value is left out. '' without a segment.
export function segmentedBar(segments: Segment[]): string {
  const shown = segments.filter(({ value }) => value > 0);
  const total = shown.reduce((sum, { value }) => sum + value, 0);
  if (total === 0) return '';
  const bar = shown.map(({ value, kind }) => `<i class="${kind}" style="width:${+((value / total) * 100).toFixed(2)}%"></i>`).join('');
  const legend = shown.map(({ name, amount, words, kind }) => `<span class="${kind}"><i class="sw"></i>${num(name, amount)} ${esc(words)}</span>`).join('');
  return `<div class="segbar" role="img" aria-label="${esc(shown.map(({ value, words }) => `${words} ${formatPercent(value / total)}`).join(', '))}">${bar}</div><div class="row key muted">${legend}</div>`;
}

// A thin bar filled to the share `share` (0..1) of its width, with `label` beside it (`data-part`
// `name`).
export function progressBar(name: string, share: number, label: string): string {
  return `<div data-part="${esc(name)}" class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(share * 100)}"><span class="meter"><i style="width:${+(Math.min(1, Math.max(0, share)) * 100).toFixed(1)}%"></i></span><span class="muted">${esc(label)}</span></div>`;
}

// What a range tab says of the empty range: a muted line.
export const emptyState = (words = 'Nothing in this range yet') => `<p data-part="empty" class="empty muted">${esc(words)}</p>`;

// What the range tabs say of the history's reading, above their figures: a thin bar of what the
// running catch-up is reading, of a host and harness never read through, and, when there are
// any, a chip of how many Orca hosts the last catch-up could not read, which opens their names.
export function readNotes({ notRead, progress }: Pick<RangeAnswer, 'notRead' | 'progress'>): string {
  const reading = progress ? progressBar('progress', progress.share, `Reading history: ${progress.host}, ${progress.harness}, ${formatPercent(progress.share)}`) : '';
  const unread =
    notRead.length > 0
      ? `<details data-part="not-read" class="status"><summary>${chip(`${notRead.length} ${notRead.length === 1 ? 'host' : 'hosts'} not read`, 'warning')}</summary>` +
        `<p class="muted">Not read this time: ${esc(notRead.join(', '))}. Their figures are those read before.</p></details>`
      : '';
  return reading + unread;
}
