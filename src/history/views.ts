// The range tabs' views of the history store (src/history/store.ts): each sums the daily lines of
// a range (`rangeDays`, src/core/days.js).
import { HARNESS_NAMES } from '../agent-cards.ts';
import { CREDIT_USD, lineRates } from '../core/copilot-prices.js';
import { rangeDays } from '../core/days.js';
import { AWAY_BANDS, cap, MISS_CAUSES } from '../core/insights.js';
import { FAILURE_TYPES, replyQuantile } from '../core/reply-times.js';
import type { CacheRepo, CacheView, CostlySession, HealthRepo, HealthView, Num, Range, RangePoint, RepoChart, SpendChart, SpendRepo, SpendRow, SpendView } from '../protocol.ts';
import type { DailyLine, Store } from './store.ts';

// How many of the costliest sessions the Spend tab lists.
export const COSTLIEST = 10;

// `before` with the cost of the daily line figures `figures` added: n/a once a model call it sums
// logged none.
const addCost = (before: Num, figures: DailyLine['figures']): Num => (before === 'n/a' || figures.costNa > 0 ? 'n/a' : before + figures.cost);

// The cost parts, in their order: a series of the chart of the cost by cost part each.
const COST_PARTS = [
  { name: 'coldRewrites', short: 'cold-start rewrites', provider: null },
  { name: 'cacheWrites', short: 'other cache writes', provider: null },
  { name: 'cacheReads', short: 'cache reads', provider: null },
  { name: 'uncached', short: 'input not cached', provider: null },
  { name: 'output', short: 'output', provider: null },
  { name: 'notSplit', short: 'not split', provider: null },
];

// The USD of `tokens` at `rate` AI credits per million tokens.
const usdOf = (tokens: number, rate: number) => ((tokens * rate) / 1_000_000) * CREDIT_USD;

// The cost of the daily line `line` by cost part, in the order of COST_PARTS, an estimate: the
// stored cost of its cold starts' writes, then its other cache writes (those its cold starts did
// not write again), cache reads, input not cached and output at its model's base rates of the
// Copilot price table, scaled by one factor so that the parts add up to its cost. Its whole cost
// is `not split` when the table does not price its model, puts its other parts at 0, or its cost
// is under its cold starts', and when it logs fewer cache writes than its cold starts wrote again
// (odd logs); null, no part, when a model call of it logged no cost.
function costPartsOf(line: DailyLine): number[] | null {
  const { figures } = line;
  if (figures.costNa > 0) return null;
  const notSplit = [0, 0, 0, 0, 0, figures.cost];
  const rates = lineRates(line.model);
  if (!rates) return notSplit;
  const cold = sumOf([line], ...MISS_CAUSES.map((cause) => `coldCost${cap(cause)}`));
  const coldTokens = sumOf([line], ...MISS_CAUSES.map((cause) => `coldTokens${cap(cause)}`));
  const others = [
    usdOf(figures.write - coldTokens, rates.cacheWrite),
    usdOf(figures.read, rates.cachedInput),
    usdOf(figures.uncached, rates.input),
    usdOf(figures.output, rates.output),
  ];
  const estimate = others.reduce((sum, usd) => sum + usd, 0);
  const rest = figures.cost - cold;
  if (estimate === 0 || rest < 0 || figures.write < coldTokens) return notSplit;
  return [cold, ...others.map((usd) => (usd * rest) / estimate), 0];
}

// `into`, the cost by cost part in the order of COST_PARTS, with that of the daily line `line`
// (costPartsOf) added: nothing when a model call of it logged no cost.
const addParts = (into: number[], line: DailyLine) => costPartsOf(line)?.forEach((usd, i) => (into[i] += usd));

// The cost over time of `lines` by cost part (costPartsOf), as a chart stacks it: `points` are the
// keys of the days or months, and `bucketOf` gives a line its key; a point's total is its cost.
function partsStack(lines: DailyLine[], points: string[], bucketOf: (line: DailyLine) => string): SpendChart {
  const buckets = new Map(points.map((key) => [key, { total: 0 as Num, values: COST_PARTS.map(() => 0) }]));
  for (const line of lines) {
    const bucket = buckets.get(bucketOf(line));
    if (!bucket) continue;
    bucket.total = addCost(bucket.total, line.figures);
    addParts(bucket.values, line);
  }
  return { series: COST_PARTS, points: points.map((key) => ({ key, ...buckets.get(key)! })) };
}

// The name of a repo for a row: the last two parts of its origin's path (`pub/level5` of
// `https://host/pub/level5.git` and of `git@host:pub/level5.git`), else the last part of its
// folder's path; the root is `/`, and n/a stays n/a. A repo is its origin when it has a scheme or
// an scp-style `user@host:` start, else a folder.
export function shortRepo(repo: string): string {
  if (repo === 'n/a') return repo;
  const origin = /^[a-z][a-z0-9+.-]*:\/\/[^/]+\/(.+)$/i.exec(repo) ?? /^[^/\s@]+@[^/\s:]+:(.+)$/.exec(repo);
  const parts = (origin ? origin[1] : repo).replace(/\/+$/, '').replace(/\.git$/, '').split('/');
  const kept = origin ? parts.slice(-2) : parts.slice(-1);
  return kept.join('/') || '/';
}

// A model id split for a row: the id itself as `short` and the provider, its part before the
// first `/`, as a chip's name (`github-copilot` is `copilot`); null for an id with none.
export function modelParts(model: string): { short: string; provider: string | null } {
  const slash = model.indexOf('/');
  if (model === 'n/a' || slash <= 0) return { short: model, provider: null };
  return { short: model.slice(slash + 1), provider: model.slice(0, slash).replace(/^github-/, '') };
}

// The share of each row of `rows` in the sum of those whose cost can be read: n/a for a cost n/a.
function sharesOf(rows: { cost: Num }[]): Num[] {
  const total = rows.reduce((sum, { cost }) => (cost === 'n/a' ? sum : sum + cost), 0);
  return rows.map(({ cost }) => (cost === 'n/a' ? 'n/a' : total === 0 ? 0 : cost / total));
}

// The cost of `lines` by the key `keyOf` gives each, costliest first, a cost n/a last; `short` and
// `provider` name a key for a row.
function costBy(lines: DailyLine[], keyOf: (line: DailyLine) => string, names: (key: string) => { short: string; provider: string | null } = (key) => ({ short: key, provider: null })): SpendRow[] {
  const costs = new Map<string, Num>();
  for (const line of lines) {
    const key = keyOf(line);
    costs.set(key, addCost(costs.get(key) ?? 0, line.figures));
  }
  const rank = (cost: Num) => (cost === 'n/a' ? -Infinity : cost);
  const rows = [...costs].map(([name, cost]) => ({ name, cost })).sort((a, b) => rank(b.cost) - rank(a.cost));
  const shares = sharesOf(rows);
  return rows.map((row, i) => ({ ...row, ...names(row.name), share: shares[i] }));
}

// What the costliest sessions need beyond the store: `shown`, the id of each session a Live card
// shows -> the card's id, and `hostName`, the name of the Orca host of a store key.
export type Places = { shown: Map<string, string>; hostName(key: string): string };

// The COSTLIEST sessions with a model call in the days `from` to `to`, by their whole cost,
// costliest first, a cost n/a last; a session the store keeps no summary of is left out.
function costliest(store: Store, from: string, to: string, { shown, hostName }: Places): CostlySession[] {
  return store
    .costliestIn(from, to, COSTLIEST)
    .flatMap((id) => store.summary(id) ?? [])
    .map(({ id, title, repo, harness, host, cost }) => ({ id, title, repo, repoShort: shortRepo(repo), harness: HARNESS_NAMES[harness] ?? harness, host: hostName(host), cost, card: shown.get(id) ?? null }));
}

// The days of `range` as of `now`, as the store keeps them: its `points` (days, or months for a
// Year), `by` (null for Day), `first` and `last`, the first and last day, and the daily `lines` of them.
function linesOf(store: Store, range: Range, now: number) {
  const { from, to, by, points } = rangeDays(range, now);
  // a Year's from and to are months, which span their first to their last day; `to` is always
  // there, though its inferred type allows none
  const [first, last] = by === 'month' ? [`${from}-01`, `${to}-31`] : [from, to!];
  return { by, points: points as string[], first, last, lines: store.dailyLines(first, last) };
}

// The time one period of `range` before `now`, whose days are those the previous period spans: a
// day, 7 days, 30 days or the twelve months before.
function beforeNow(range: Range, now: number): number {
  const at = new Date(now);
  if (range === 'year') return new Date(at.getFullYear() - 1, at.getMonth(), 1, 12).getTime();
  return new Date(at.getFullYear(), at.getMonth(), at.getDate() - { day: 1, week: 7, month: 30 }[range], 12).getTime();
}

// The change of `now` against `before` as a share of `before`: n/a when either is n/a or `before` is 0.
const changeOf = (now: Num, before: Num): Num => (now === 'n/a' || before === 'n/a' || before === 0 ? 'n/a' : (now - before) / before);

// The sum of the readable cost of `lines`, a cost n/a counted as far as it was read.
const readableCost = (lines: DailyLine[]) => lines.reduce((sum, { figures }) => sum + figures.cost, 0);

// The most repos the stacked chart names, the rest being summed as `others`.
const STACKED = 5;

// The range's repos of `lines`, costliest first, by their short names: the ranking that names the
// repos of every range tab's chart.
const reposOf = (lines: DailyLine[]) => costBy(lines, (line) => line.repo, (repo) => ({ short: shortRepo(repo), provider: null }));

// The daily lines `lines` of each of the days or months `points`, by its key, `bucketOf` giving a
// line its key; a line of none of them is left out.
function linesByPoint(lines: DailyLine[], points: string[], bucketOf: (line: DailyLine) => string) {
  const found = new Map<string, DailyLine[]>(points.map((key) => [key, []]));
  for (const line of lines) found.get(bucketOf(line))?.push(line);
  return found;
}

// A figure of `lines` over time stacked by repo: see RepoChart. `points` are the keys of the days
// or months, `bucketOf` gives a line its key, `repos` are the range's repos, costliest first
// (reposOf), and `add` adds a line's figure to a sum: a count's sum is a number, a cost's may be
// n/a. The named repos are the STACKED costliest that cost anything (n/a too), each at its place
// among them; a series is a named repo whose figure in the range is not 0, by its short name,
// then `others`, which sums the rest when one of them has any.
function stackOf<V extends Num>(lines: DailyLine[], points: string[], bucketOf: (line: DailyLine) => string, repos: SpendRow[], add: (sum: V, line: DailyLine) => V): RepoChart {
  // the sum of none of the figure, which is a sum of either kind
  const none = 0 as V;
  const named = repos.slice(0, STACKED).filter(({ cost }) => cost !== 0);
  const place = new Map(named.map(({ name }, i) => [name, i]));
  const sums = new Map<string, V>();
  for (const line of lines) sums.set(line.repo, add(sums.get(line.repo) ?? none, line));
  const shown = named.filter(({ name }) => (sums.get(name) ?? 0) !== 0);
  const others = [...sums].some(([repo, sum]) => !place.has(repo) && sum !== 0);
  const series = [
    ...shown.map(({ name, short, provider }) => ({ name, short, provider, place: place.get(name)! })),
    ...(others ? [{ name: 'others', short: 'others', provider: null, place: null }] : []),
  ];
  const slot = new Map(shown.map(({ name }, i) => [name, i]));
  const buckets = new Map<string, { total: V; values: V[] }>(points.map((key) => [key, { total: none, values: series.map(() => none) }]));
  for (const line of lines) {
    const bucket = buckets.get(bucketOf(line));
    if (!bucket) continue;
    bucket.total = add(bucket.total, line);
    // a line of a repo neither shown nor in `others` has none of the figure
    const i = slot.get(line.repo) ?? (others ? series.length - 1 : -1);
    if (i >= 0) bucket.values[i] = add(bucket.values[i], line);
  }
  return { series, points: points.map((key) => ({ key, ...buckets.get(key)! })) };
}

// The most models a repo of a day's or month's breakdown names, the rest being summed as `others`.
const DAY_MODELS = 4;

// The cost of `lines`: n/a once a model call of them logged none.
const costOf = (lines: DailyLine[]) => lines.reduce<Num>((sum, { figures }) => addCost(sum, figures), 0);

// The daily lines `lines` grouped by the key `keyOf` gives each, ranked as costBy ranks them: the
// `named` costliest groups that `has` holds for (by default, those that cost anything) a group
// each, by its key, then the rest it holds for as one group `others`.
function costliestGroups(lines: DailyLine[], keyOf: (line: DailyLine) => string, named: number, has: (group: DailyLine[]) => boolean = (group) => costOf(group) !== 0) {
  const groups = new Map<string, DailyLine[]>();
  for (const line of lines) {
    const key = keyOf(line);
    const group = groups.get(key);
    if (group) group.push(line);
    else groups.set(key, [line]);
  }
  const rows = costBy(lines, keyOf).filter(({ name }) => has(groups.get(name)!));
  const rest = rows.slice(named);
  return [
    ...rows.slice(0, named).map(({ name }) => ({ name, lines: groups.get(name)! })),
    ...(rest.length === 0 ? [] : [{ name: 'others', lines: rest.flatMap(({ name }) => groups.get(name)!) }]),
  ];
}

// The breakdown by repo of the daily lines `lines` of one day or month: see SpendDay. A repo's
// models are named by their ids without the provider.
function breakdownOf(lines: DailyLine[]): SpendRepo[] {
  return costliestGroups(lines, (line) => line.repo, STACKED).map(({ name, lines: of }) => {
    const cost = costOf(of);
    const calls = sumOf(of, 'calls');
    return {
      name,
      short: shortRepo(name),
      cost,
      perCall: calls === 0 || cost === 'n/a' ? 'n/a' : cost / calls,
      contextPerCall: calls === 0 ? 'n/a' : sumOf(of, 'read', 'write', 'uncached') / calls,
      models: costliestGroups(of, (line) => line.model, DAY_MODELS).map(({ name: model, lines: used }) => {
        const parts = COST_PARTS.map(() => 0);
        for (const line of used) addParts(parts, line);
        return { name: model, short: modelParts(model).short, cost: costOf(used), parts };
      }),
    };
  });
}

// The Spend tab of `range` as of the epoch ms `now`: the cost, tokens and model calls of every
// daily line of its days, the cost n/a when a model call logged none, and its cost by each day or
// month of the range stacked by its five costliest repos (stackOf) and by cost part (partsStack),
// with each one's breakdown by repo (breakdownOf), none for Day; its cost by repo, model
// and harness (named as a card names it, with short names and shares), its costliest sessions
// (`places` names their hosts and the Live cards of those a card shows; none without `places`),
// the side calls' cost and share of the cost, the Copilot calls' share of the cost, and how the
// cost, tokens and calls changed against the previous period.
export function spendView(store: Store, range: Range, now: number, places: Places | null): SpendView {
  const { by, points, first, last, lines } = linesOf(store, range, now);
  const before = linesOf(store, range, beforeNow(range, now)).lines;
  let tokens = 0;
  let calls = 0;
  let sideCost = 0;
  let copilot = 0;
  let cost: Num = 0;
  for (const { figures } of lines) {
    tokens += figures.tokens;
    calls += figures.calls;
    sideCost += figures.sideCost;
    copilot += figures.copilotCost;
    cost = addCost(cost, figures);
  }
  const byRepo = reposOf(lines);
  const bucketOf = (line: DailyLine) => (by === 'month' ? line.day.slice(0, 7) : line.day);
  const buckets = linesByPoint(lines, points, bucketOf);
  const previous = before.reduce<{ cost: Num; tokens: number; calls: number }>(
    (sum, { figures }) => ({ cost: addCost(sum.cost, figures), tokens: sum.tokens + figures.tokens, calls: sum.calls + figures.calls }),
    { cost: 0, tokens: 0, calls: 0 },
  );
  // a period with no line is not a period of 0, and a change from 0 is no share
  const had = before.length > 0;
  return {
    cost,
    tokens,
    calls,
    chart: by === null ? null : stackOf(lines, points, bucketOf, byRepo, (sum, line) => addCost(sum, line.figures)),
    parts: by === null ? null : partsStack(lines, points, bucketOf),
    days: by === null ? null : points.map((key) => ({ key, repos: breakdownOf(buckets.get(key)!) })),
    byRepo,
    byModel: costBy(lines, (line) => line.model, modelParts),
    byHarness: costBy(lines, (line) => HARNESS_NAMES[line.harness] ?? line.harness),
    costliest: places ? costliest(store, first, last, places) : [],
    sideCost,
    sources: cost === 'n/a' ? { copilot: 'n/a', logged: 'n/a' } : { copilot, logged: cost - copilot },
    previousCost: had ? previous.cost : 'n/a',
    deltas: {
      cost: had ? changeOf(cost, previous.cost) : 'n/a',
      tokens: had ? changeOf(tokens, previous.tokens) : 'n/a',
      calls: had ? changeOf(calls, previous.calls) : 'n/a',
    },
    costAtLeast: cost === 'n/a' ? readableCost(lines) : null,
    sideShare: cost === 'n/a' || cost === 0 ? 'n/a' : sideCost / cost,
  };
}

// The names of the harnesses of the daily lines `lines` that `unlogged` holds for, each once, in
// the order of HARNESS_NAMES: those a figure leaves out, which log none of it.
export function leftOutOf(lines: DailyLine[], unlogged: (line: DailyLine) => boolean): string[] {
  const left = new Set(lines.filter(unlogged).map(({ harness }) => HARNESS_NAMES[harness] ?? harness));
  const order = [...new Set(Object.values(HARNESS_NAMES))];
  return [...order.filter((name) => left.has(name)), ...[...left].filter((name) => !order.includes(name))];
}

// The sum of the figures `names` over the daily lines `lines`.
const sumOf = (lines: DailyLine[], ...names: string[]) => lines.reduce((sum, { figures }) => names.reduce((more, name) => more + figures[name], sum), 0);

// The hit rate of the figures of `lines`: what the model calls read from the cache over what they
// read, wrote and sent not cached; n/a without any.
function hitRateOf(lines: DailyLine[]): Num {
  const [read, other] = lines.reduce(([r, o], { figures }) => [r + figures.read, o + figures.write + figures.uncached], [0, 0]);
  return read + other === 0 ? 'n/a' : read / (read + other);
}

// The tokens `lines` read from the cache, wrote to it and sent not cached: n/a without any.
function partsOf(lines: DailyLine[]): CacheView['parts'] {
  const [read, write, uncached] = ['read', 'write', 'uncached'].map((name) => sumOf(lines, name));
  return read + write + uncached === 0 ? { read: 'n/a', write: 'n/a', uncached: 'n/a' } : { read, write, uncached };
}

// The cold starts of the miss cause `cause` in `lines`: their count, the tokens they wrote again
// and their cost: n/a when a cold start of it has one n/a, none when every one is of a harness
// that logs none, else the sum of those that have.
function causeOf(lines: DailyLine[], cause: string) {
  const [cold, tokens, cost, unpriced, costNa] = ['cold', 'coldTokens', 'coldCost', 'coldUnpriced', 'coldCostNa'].map((name) => sumOf(lines, `${name}${cap(cause)}`));
  const priced: Num | null = costNa > 0 ? 'n/a' : cold === unpriced ? null : cost;
  return { cause, cold, tokens, cost: priced };
}

// The cold starts of every cause of `lines` together: the cost n/a when a cause's is, none when
// none is told, else the sum of those told.
function coldOf(lines: DailyLine[]) {
  const causes = MISS_CAUSES.map((cause: string) => causeOf(lines, cause));
  const costs = causes.flatMap(({ cost }) => (cost === null ? [] : [cost]));
  const cost: Num | null = costs.includes('n/a') ? 'n/a' : costs.length === 0 ? null : costs.reduce<number>((sum, one) => sum + (one as number), 0);
  return { causes, count: causes.reduce((sum, { cold }) => sum + cold, 0), tokens: causes.reduce((sum, { tokens }) => sum + tokens, 0), cost };
}

// The names of the figures of the cold starts of each miss cause.
const COLD_NAMES = MISS_CAUSES.map((cause: string) => `cold${cap(cause)}`);

// The cold starts of every miss cause of `lines`.
const coldIn = (lines: DailyLine[]) => sumOf(lines, ...COLD_NAMES);

// The repos of the daily lines `lines` of one day or month that have any of the figure `count`
// gives a group of lines: ranked by cost to be named (costliestGroups), then by that figure, most
// first, `others` last; each with its short name, its lines and its `count` of the figure.
function reposWith(lines: DailyLine[], count: (lines: DailyLine[]) => number) {
  return costliestGroups(lines, (line) => line.repo, STACKED, (group) => count(group) > 0)
    .map(({ name, lines: of }) => ({ name, short: shortRepo(name), lines: of, count: count(of) }))
    .sort((a, b) => Number(a.name === 'others') - Number(b.name === 'others') || b.count - a.count);
}

// Each of `keys` that `lines` have any of the figure of, `figureOf` naming it, in their order,
// with that figure's sum as its `count`.
const countsOf = (lines: DailyLine[], keys: string[], figureOf: (key: string) => string) =>
  keys.flatMap((key) => {
    const count = sumOf(lines, figureOf(key));
    return count === 0 ? [] : [{ key, count }];
  });

// The breakdown by repo of the daily lines `lines` of one day or month: see CacheDay.
function coldBreakdownOf(lines: DailyLine[]): CacheRepo[] {
  return reposWith(lines, coldIn).map(({ name, short, lines: of, count }) => ({
    name,
    short,
    cold: count,
    hitRate: hitRateOf(of),
    causes: countsOf(of, MISS_CAUSES, (cause) => `cold${cap(cause)}`).map(({ key, count: cold }) => ({ cause: key, cold })),
  }));
}

// The Cache tab of `range` as of the epoch ms `now`: see CacheView.
export function cacheView(store: Store, range: Range, now: number): CacheView {
  const { by, points, lines } = linesOf(store, range, now);
  const before = linesOf(store, range, beforeNow(range, now)).lines;
  const bucketOf = (line: DailyLine) => (by === 'month' ? line.day.slice(0, 7) : line.day);
  const { causes, count, tokens, cost } = coldOf(lines);
  const was = coldOf(before);
  const days = linesByPoint(lines, points, bucketOf);
  const total = (name: string) => sumOf(lines, name);
  const unpricedNames = MISS_CAUSES.map((cause: string) => `coldUnpriced${cap(cause)}`);
  const hitRate = hitRateOf(lines);
  const hitRateBefore = hitRateOf(before);
  // a period with no line is not a period of 0, and a change from 0 is no share
  const had = before.length > 0;
  const share = (part: number, whole: number): Num => (whole === 0 ? 'n/a' : part / whole);
  return {
    hitRate,
    chart: by === null ? null : points.map((key) => ({ key, v: hitRateOf(days.get(key)!) })),
    causes: causes.map((row) => ({ ...row, share: share(row.cold, count) })),
    costLeftOut: leftOutOf(lines, (line) => sumOf([line], ...unpricedNames) > 0),
    away: AWAY_BANDS.map((band: string) => {
      const [returns, cold] = [total(`returns${cap(band)}`), total(`returnsCold${cap(band)}`)];
      return { band, returns, cold, coldShare: share(cold, returns) };
    }),
    compactions: { idle: total('compactionsIdle'), full: total('compactionsFull'), manual: total('compactionsManual'), inferred: total('compactionsInferred') },
    parts: partsOf(lines),
    cold: { count, tokens, cost },
    stack: by === null ? null : stackOf(lines, points, bucketOf, reposOf(lines), (sum: number, line) => sum + coldIn([line])),
    days: by === null ? null : points.map((key) => ({ key, repos: coldBreakdownOf(days.get(key)!) })),
    previous: { hitRate: hitRateBefore },
    deltas: {
      hitRate: hitRate === 'n/a' || hitRateBefore === 'n/a' ? 'n/a' : hitRate - hitRateBefore,
      cold: had ? changeOf(count, was.count) : 'n/a',
      tokens: had ? changeOf(tokens, was.tokens) : 'n/a',
      cost: had && cost !== null && was.cost !== null ? changeOf(cost, was.cost) : 'n/a',
    },
  };
}

// The sum of the `figures` named of the daily lines of `lines` that `keyOf` gives one key.
function sumsBy(lines: DailyLine[], keyOf: (line: DailyLine) => string, ...names: string[]) {
  const sums = new Map<string, Record<string, number>>();
  for (const line of lines) {
    const key = keyOf(line);
    const sum = sums.get(key) ?? Object.fromEntries(names.map((name) => [name, 0]));
    for (const name of names) sum[name] += line.figures[name];
    sums.set(key, sum);
  }
  return sums;
}

// `counts` (name -> count) as rows: those over 0, most first, equal counts in their order.
const ranked = (counts: Iterable<[string, number]>) =>
  [...counts]
    .filter(([, count]) => count > 0)
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);

// The failed calls of `lines` (the sum of the figures `names`) by the key `keyOf` gives each line.
function failedBy(lines: DailyLine[], keyOf: (line: DailyLine) => string, names: string[]) {
  const counts = new Map<string, number>();
  for (const line of lines) counts.set(keyOf(line), (counts.get(keyOf(line)) ?? 0) + sumOf([line], ...names));
  return ranked([...counts].sort(([a], [b]) => a.localeCompare(b)));
}

// How the Health tab names a type of failure.
const TYPE_NAMES: Record<string, string> = { notFound: 'not found', rateLimit: 'rate limit' };

// The provider of a model: its part before the `/`, n/a for a model that has none.
const providerOf = (model: string) => (model !== 'n/a' && model.includes('/') ? model.slice(0, model.indexOf('/')) : 'n/a');

// Most first, equal values by name; n/a last.
const mostFirst = <T extends { model: string }>(rows: T[], value: (row: T) => Num) => {
  const rank = (row: T) => {
    const v = value(row);
    return v === 'n/a' ? -1 : v;
  };
  return rows.sort((a, b) => rank(b) - rank(a) || a.model.localeCompare(b.model));
};

// The times a reply-time axis names, from the 1-2-5 series of each power of ten (ms), the finest
// series that names at most MOST_TICKS of them between the axis's ends.
const TICK_SERIES = [[1, 2, 5], [1, 3], [1]];
const MOST_TICKS = 4;

// The log-scaled axis of the reply times `times` (ms, at least one): its round ticks from the one
// at or under the least to the one at or over the greatest (one more when they are the same one),
// each with its place from 0 to 1, and `at`, the place of any time.
function replyAxis(times: number[]) {
  const [least, most] = [Math.min(...times), Math.max(...times)];
  const ticksOf = (series: number[]) => {
    const found: number[] = [];
    for (let power = Math.floor(Math.log10(least)) - 1; power <= Math.ceil(Math.log10(most)) + 1; power++) for (const k of series) found.push(k * 10 ** power);
    const under = found.filter((ms) => ms <= least * (1 + 1e-9));
    const over = found.filter((ms) => ms >= most * (1 - 1e-9));
    const [from, to] = [under.at(-1)!, over[0] === under.at(-1) ? found[found.indexOf(over[0]) + 1] : over[0]];
    return found.filter((ms) => ms >= from && ms <= to);
  };
  const ticks = TICK_SERIES.map(ticksOf).find((found) => found.length <= MOST_TICKS) ?? ticksOf([1]);
  const [lo, hi] = [Math.log(ticks[0]), Math.log(ticks.at(-1)!)];
  const at = (ms: number) => Math.min(1, Math.max(0, (Math.log(ms) - lo) / (hi - lo)));
  return { axis: { ticks: ticks.map((ms) => ({ ms, at: at(ms) })) }, at };
}

// The typical (median) and slow (95th percentile) reply time of the model calls of each bucket of
// `points`, every model together, from `daily`, the replies of each day by bucket (the store's
// `dailyReplies`), `bucketOf` giving a day its key: see HealthView's replyTimes. n/a for both in a
// bucket without a reply.
function replyTimesOf(daily: Map<string, Map<number, number>>, points: string[], bucketOf: (day: string) => string) {
  const buckets = new Map(points.map((key) => [key, new Map<number, number>()]));
  for (const [day, counts] of daily) {
    const sums = buckets.get(bucketOf(day));
    if (sums) for (const [bucket, count] of counts) sums.set(bucket, (sums.get(bucket) ?? 0) + count);
  }
  return points.map((key): { key: string; typical: Num; slow: Num } => {
    const counts = buckets.get(key)!;
    return { key, typical: replyQuantile(counts, 0.5) ?? 'n/a', slow: replyQuantile(counts, 0.95) ?? 'n/a' };
  });
}

// The names of the figures of the failed calls of each type.
const FAIL_NAMES = FAILURE_TYPES.map((type: string) => `fail${cap(type)}`);

// The failed calls of every type of `lines`.
const failedIn = (lines: DailyLine[]) => sumOf(lines, ...FAIL_NAMES);

// The failure rate of `lines`: their failed calls over every model call made, the failed ones
// too; n/a without a call.
function failureRateOf(lines: DailyLine[]): Num {
  const failed = failedIn(lines);
  const calls = sumOf(lines, 'calls') + failed;
  return calls === 0 ? 'n/a' : failed / calls;
}

// The breakdown by repo of the daily lines `lines` of one day or month: see HealthDay.
function failedBreakdownOf(lines: DailyLine[]): HealthRepo[] {
  return reposWith(lines, failedIn).map(({ name, short, lines: of, count }) => ({
    name,
    short,
    failed: count,
    rate: failureRateOf(of),
    types: countsOf(of, FAILURE_TYPES, (type) => `fail${cap(type)}`).map(({ key, count: failed }) => ({ type: TYPE_NAMES[key] ?? key, failed })),
  }));
}

// The Health tab of `range` as of the epoch ms `now`: see HealthView. `places` names the Orca
// host of a failed call, as the Spend tab does; the store's key of it without.
export function healthView(store: Store, range: Range, now: number, places: Places | null): HealthView {
  const { by, points, first, last, lines } = linesOf(store, range, now);
  const before = linesOf(store, range, beforeNow(range, now)).lines;
  // the key of the day `day` among `points`: its month for a Year
  const dayKey = (day: string) => (by === 'month' ? day.slice(0, 7) : day);
  const days = linesByPoint(lines, points, (line) => dayKey(line.day));
  const models = sumsBy(lines, (line) => line.model, 'calls', 'cutCalls', 'cutCost', 'cutCostNa', 'thinkingCalls', 'thinkingTokens');
  const found = [...store.replies(first, last)].flatMap(([model, counts]) => {
    const typical = replyQuantile(counts, 0.5);
    return typical === null ? [] : [{ model, typical, slow: replyQuantile(counts, 0.95)! }];
  });
  const { axis, at } = found.length === 0 ? { axis: null, at: () => 0 } : replyAxis(found.flatMap(({ typical, slow }) => [typical, slow]));
  const replies = found
    .map(({ model, typical, slow }) => ({ model, ...modelParts(model), typical, slow, from: at(typical), to: at(slow) }))
    .sort((a, b) => b.slow - a.slow || a.model.localeCompare(b.model));
  const failed = failedIn(lines);
  const calls = sumOf(lines, 'calls') + failed;
  const previousFailed = failedIn(before);
  const cutCost: Num = [...models.values()].some((sum) => sum.cutCostNa > 0) ? 'n/a' : [...models.values()].reduce((sum, row) => sum + row.cutCost, 0);
  const thinkingRows = [...models.values()].filter((sum) => sum.thinkingCalls > 0);
  return {
    failed,
    calls,
    rate: calls === 0 ? 'n/a' : failed / calls,
    // a period with no line is not a period of 0
    previousFailed: before.length > 0 ? previousFailed : 'n/a',
    change: before.length > 0 ? changeOf(failed, previousFailed) : 'n/a',
    chart: by === null ? null : stackOf(lines, points, (line) => dayKey(line.day), reposOf(lines), (sum: number, line) => sum + failedIn([line])),
    rates: by === null ? null : points.map((key) => ({ key, v: failureRateOf(days.get(key)!) })),
    days: by === null ? null : points.map((key) => ({ key, repos: failedBreakdownOf(days.get(key)!) })),
    replyTimes: by === null ? null : replyTimesOf(store.dailyReplies(first, last), points, dayKey),
    byType: ranked(FAILURE_TYPES.map((type: string, i: number) => [TYPE_NAMES[type] ?? type, sumOf(lines, FAIL_NAMES[i])] as [string, number])),
    byHost: failedBy(lines, (line) => (places ? places.hostName(line.host) : line.host), FAIL_NAMES),
    byProvider: failedBy(lines, (line) => providerOf(line.model), FAIL_NAMES),
    retries: sumOf(lines, 'retries'),
    retriesLeftOut: leftOutOf(lines, (line) => line.harness === 'claude'),
    replies,
    axis,
    cut: mostFirst(
      [...models].filter(([, sum]) => sum.cutCalls > 0).map(([model, sum]) => ({ model, ...modelParts(model), calls: sum.cutCalls, cost: sum.cutCostNa > 0 ? ('n/a' as Num) : sum.cutCost })),
      (row) => row.calls,
    ),
    cutTotal: { calls: sumOf(lines, 'cutCalls'), cost: cutCost },
    cutLeftOut: leftOutOf(lines, (line) => line.harness === 'claude' && line.figures.cutCostNa > 0),
    thinking: mostFirst(
      [...models].filter(([, sum]) => sum.calls > 0).map(([model, sum]) => ({ model, ...modelParts(model), tokens: sum.thinkingCalls === 0 ? ('n/a' as Num) : sum.thinkingTokens })),
      (row) => row.tokens,
    ),
    thinkingTotal: thinkingRows.length === 0 ? 'n/a' : thinkingRows.reduce((sum, row) => sum + row.thinkingTokens, 0),
    thinkingLeftOut: leftOutOf(lines, (line) => line.harness === 'omp'),
  };
}
