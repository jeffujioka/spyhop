// How the tests read the session chart (src/live/charts.ts `sessionChart`): its one SVG, its bars,
// and the lines, labels and names of each of its bands, read through the markup's conventions
// (test/helpers/markup.ts); and the Claude Code session view the worker answers for calls and
// compactions, which the chart tests of Claude Code's sessions share.
import { join } from 'node:path';
import { claudeSession, sessionOf, type ClaudeCall, type Compaction } from './live.ts';
import { attr, parts, text } from './markup.ts';

// The session the worker answers for one working Claude Code agent of the workspace `web`/`main`,
// linked to a session of `calls` and `compactions`.
export async function claudeView(calls: ClaudeCall[], compactions: Compaction[] = []) {
  const { answer } = await sessionOf([{ project: 'web', name: 'main', agents: ['working'], harness: 'claude' }], {
    prepare: (home) => claudeSession(home, join(home, 'work/web-main'), { calls, compactions }),
  });
  return answer.session!;
}

// The numbers of the attribute `name` of each of `elements`.
export const numbers = (elements: string[], name: string) => elements.map((element) => Number(attr(element, name)));

// The chart's SVG, with all its bands.
export const svgOf = (chart: string) => parts(chart, 'data-chart', 'session')[0];

// Its bars, one `<g data-bar>` per bar, holding the rect of each band's value for that bar.
export const barsOf = (chart: string) => parts(svgOf(chart), 'data-bar');

// The names of its bands, top to bottom.
export const bandNames = (chart: string) => parts(chart, 'data-band-name').map(text);

// The values of the faint lines of the band `band` (`context`, `output`, `call` or `total`).
export const bandLines = (chart: string, band: string) =>
  parts(svgOf(chart), 'data-scale')
    .filter((line) => attr(line, 'data-band') === band)
    .map((line) => Number(attr(line, 'data-scale')));

// The labels of the lines of the band `band`: each line's value and the text of its label.
export const bandLabels = (chart: string, band: string) =>
  parts(parts(chart, 'data-part', 'plot')[0], 'data-label')
    .filter((label) => attr(label, 'data-band') === band)
    .map((label) => [Number(attr(label, 'data-label')), text(label)]);

// The text of the box of the bar `i`, as its crosshair's box shows it.
export const boxText = (chart: string, i: number) => text(parts(chart, 'data-box')[i]);

// The text of the key under the plot, its rows one after another.
export const keyText = (chart: string) => parts(chart, 'class', 'row key muted').map(text).join(' ');
