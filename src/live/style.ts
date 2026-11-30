// The live panel's stylesheet, which src/panel.ts puts in a <style>. Orca's theme variables give
// the background, text, cards, borders and accent, and Orca's fonts: sans for text, monospace
// with tabular digits for every figure (`.num`). The plugin's own colours, of the context levels
// (`--spy-ok|warning|hot|critical`), the chart series (`--spy-s1..s6`, `--spy-others`), the Health
// tab's reply time lines (`--spy-typical|slow`, colours no series has) and the sub-agent kinds
// (`--spy-k1..k6`), are set once for Orca's dark theme and once for its light one, by the class
// Orca puts on <html>, so a change of theme recolours the panel in place.
// The panel works from 300 px wide: rows wrap, long words break, and no width is fixed over that.

export const STYLE = `
html.dark {
  --spy-ok: #3fb950; --spy-warning: #d29922; --spy-hot: #f0883e; --spy-critical: #f85149;
  --spy-s1: #58a6ff; --spy-s2: #bc8cff; --spy-s3: #f778ba; --spy-s4: #39c5cf; --spy-s5: #e3b341; --spy-s6: #7ee787; --spy-others: #8b949e;
  --spy-typical: #ffa657; --spy-slow: #ff7b72;
  --spy-k1: #58a6ff; --spy-k2: #bc8cff; --spy-k3: #39c5cf; --spy-k4: #f778ba; --spy-k5: #e3b341; --spy-k6: #8b949e;
}
html.light {
  --spy-ok: #1a7f37; --spy-warning: #9a6700; --spy-hot: #bc4c00; --spy-critical: #cf222e;
  --spy-s1: #0969da; --spy-s2: #8250df; --spy-s3: #bf3989; --spy-s4: #1b7c83; --spy-s5: #9a6700; --spy-s6: #2da44e; --spy-others: #6e7781;
  --spy-typical: #953800; --spy-slow: #a40e26;
  --spy-k1: #0969da; --spy-k2: #8250df; --spy-k3: #1b7c83; --spy-k4: #bf3989; --spy-k5: #9a6700; --spy-k6: #6e7781;
}
* { box-sizing: border-box; }
body {
  margin: 0; padding: 10px; font-family: var(--orca-font-sans); font-size: 13px; line-height: 1.4;
  background: var(--orca-background); color: var(--orca-foreground); overflow-wrap: anywhere;
}
.num { font-family: var(--orca-font-mono); font-variant-numeric: tabular-nums; }
.row { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; min-width: 0; }
/* A basis of 10em, not 0, makes a long neighbour (a folder with no break) wrap to its own line
   rather than squeeze the title beside it to a letter a line. */
.grow { flex: 1 1 10em; min-width: 0; }
.muted { color: var(--orca-muted-foreground); }
header { margin-bottom: 4px; }
.logo { font-weight: 650; font-size: 15px; }
.live { color: var(--orca-muted-foreground); font-size: 11.5px; }
.live .dot { background: var(--spy-ok); }
[data-part="counts"] { margin: 6px 0 0; font-size: 12px; }
[data-part="group"], [data-part="attention"] { margin-top: 14px; }
[data-part="group"] > h2, [data-part="attention"] > h2 {
  margin: 0; font-size: 10.5px; font-weight: 500; letter-spacing: .08em; text-transform: uppercase;
  color: var(--orca-muted-foreground);
}
[data-part="card"], [data-part="costly"], [data-part="folded"], [data-row] {
  margin-top: 8px; padding: 10px 12px; min-width: 0; background: var(--orca-card); color: var(--orca-card-foreground);
  border: 1px solid var(--orca-border); border-radius: var(--orca-radius);
}
[data-part="card"]:hover, [data-part="costly"]:hover, [data-part="folded"]:hover, [data-row]:hover { background: var(--orca-accent); color: var(--orca-accent-foreground); }
[data-part="folded"], [data-row] { padding: 7px 12px; font-size: 12px; }
.tag { font-size: 10px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; color: var(--orca-muted-foreground); }
.title { font-weight: 600; }
.meta { margin-top: 2px; font-size: 11.5px; color: var(--orca-muted-foreground); }
.dot { display: inline-block; flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--orca-muted-foreground); }
[data-state="working"] .dot { background: var(--orca-primary); }
[data-state="blocked"] .dot { background: var(--spy-critical); }
[data-state="waiting"] .dot { background: var(--spy-warning); }
[data-state="done"] .dot { background: var(--spy-ok); }
.context { margin-top: 8px; font-size: 11.5px; }
.lvl-ok { --lvl: var(--spy-ok); }
.lvl-warning { --lvl: var(--spy-warning); }
.lvl-hot { --lvl: var(--spy-hot); }
.lvl-critical { --lvl: var(--spy-critical); }
.num[class*="lvl-"] { color: var(--lvl); font-weight: 600; }
.bar { position: relative; width: 100%; height: 5px; margin-top: 4px; border-radius: 3px; background: var(--orca-muted); }
.bar > i { display: block; height: 100%; border-radius: 3px; background: var(--lvl); }
.bar > u { position: absolute; top: -3px; width: 2px; height: 11px; background: var(--orca-muted-foreground); }
svg { display: block; }
[data-chart="spark"] { height: 22px; margin-top: 6px; }
[data-chart="spark"] path { stroke: var(--spy-s1); stroke-width: 1.5; }
.chips { margin-top: 8px; gap: 5px; }
[data-chip] { font-size: 10.5px; padding: 1px 8px; border: 1px solid var(--orca-border); border-radius: 999px; }
[data-chip="warning"] { color: var(--lvl); border-color: var(--lvl); }
.chart, .box, .figures {
  margin-top: 8px; padding: 10px 12px; min-width: 0; background: var(--orca-card); color: var(--orca-card-foreground);
  border: 1px solid var(--orca-border); border-radius: var(--orca-radius);
}
.headline { align-items: baseline; margin: 4px 0 2px; }
.hero { font-size: 22px; font-weight: 650; }
.headline .muted, .axis, .times, .marks, .key, [data-part="cold-note"], [data-part="bar-note"] { font-size: 11px; }
/* A chart's plot holds its SVG and the values of its scale's lines, laid over it at its left,
   each under its line; the times under it are each at the x of its point. */
.plot { position: relative; margin-top: 4px; }
.plot > [data-label] {
  position: absolute; left: 3px; margin-top: 1px; font-size: 10px; line-height: 1;
  color: var(--orca-muted-foreground); pointer-events: none;
}
.times { position: relative; height: 1.4em; margin-top: 2px; }
.times > [data-time] { position: absolute; top: 0; width: max-content; }
[data-chart="burn"] { height: 130px; }
[data-chart] path, [data-chart] line, [data-chart] polyline { fill: none; vector-effect: non-scaling-stroke; stroke-linecap: round; }
[data-ref] { stroke-width: 1; stroke-dasharray: 3 3; }
[data-ref="0.75"] { stroke: var(--spy-hot); }
[data-ref="0.9"] { stroke: var(--spy-critical); }
[data-mark] { stroke: var(--orca-foreground); stroke-width: 1; stroke-dasharray: 2 2; }
[data-scale] { stroke: var(--orca-muted-foreground); stroke-width: 1; opacity: .25; }
/* the kinds of tokens, the cost of a model call, and the costs of a session's own model calls and of its sub-agents */
.k-read { --k: var(--spy-s4); }
.k-write { --k: var(--spy-s3); }
.k-uncached { --k: var(--spy-others); }
.k-output { --k: var(--spy-s2); }
.k-cost { --k: var(--spy-s5); }
/* the Spend tab's cost part not split; its other parts are in the colours of the kinds of tokens and of a cold start */
.k-not-split { --k: var(--spy-s6); }
/* the Health tab's typical and slow reply time, in colours no repo's place has */
.k-typical { --k: var(--spy-typical); }
.k-slow { --k: var(--spy-slow); }
[data-layer="own"], .k-own { --k: var(--spy-s1); }
[data-layer="sub"], .k-sub { --k: var(--spy-s6); }
[data-bar] rect { fill: var(--k); }
[data-layer] path { stroke: var(--k); stroke-width: 1.5; }
[data-layer] path[data-v] { stroke-width: 4; }
/* the burn rate chart's sessions, by their place, and the others; its layers are filled areas */
.k-s1 { --k: var(--spy-s1); }
.k-s2 { --k: var(--spy-s2); }
.k-s3 { --k: var(--spy-s3); }
.k-s4 { --k: var(--spy-s4); }
.k-s5 { --k: var(--spy-s5); }
.k-s6 { --k: var(--spy-s6); }
.k-others { --k: var(--spy-others); }
[data-chart="burn"] [data-layer] path { fill: var(--k); stroke: none; }
.key { gap: 4px 10px; margin-top: 4px; }
.key i, [data-box] i { display: inline-block; width: 8px; height: 8px; margin-right: 4px; border-radius: 2px; background: var(--k, var(--lvl)); }
.key i[class*="lvl-"] { background: var(--lvl); }
/* A chart's crosshair, one per point, hidden until the page shows the one at the pointer
   (data-on): the line across the chart and a dot on each layer in the layer's colour; the box
   of its point is shown in the chart's readout. */
[data-cross]:not([data-on]), [data-box]:not([data-on]) { display: none; }
[data-cross] line { stroke: var(--orca-foreground); stroke-width: 1; opacity: .5; }
[data-chart] [data-dot] { stroke: var(--k, var(--lvl, var(--spy-s1))); stroke-width: 7; }
.marks { gap: 2px 10px; margin-top: 2px; }
[data-part="cold-note"] { margin-top: 6px; }
/* the session screen */
button {
  font: inherit; color: inherit; background: none; border: 1px solid var(--orca-border);
  border-radius: var(--orca-radius); padding: 2px 10px; cursor: pointer;
}
button:hover { background: var(--orca-accent); color: var(--orca-accent-foreground); }
.back { border: none; padding: 0 4px; font-size: 18px; line-height: 1; color: var(--orca-muted-foreground); }
.focus { font-size: 11.5px; }
.figures { display: grid; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); gap: 10px; }
.figure { min-width: 0; font-size: 10.5px; }
.figure > .num { display: block; margin: 2px 0; font-size: 17px; font-weight: 650; }
/* The session chart's card: its plot keeps a left gutter for the values of its scales, which the
   times under it keep too; a band's name stands at the top left of its plot, and the share of the
   window in a label of the Context band goes under its tokens. */
.session-chart .plot, .bands .plot { padding-left: 34px; }
.session-chart .times, .bands .times { margin-left: 34px; }
/* a scale's value never breaks inside, as the body's overflow-wrap: anywhere would break $0.002 */
.session-chart .plot > [data-label], .bands .plot > [data-label] { left: 0; width: 32px; text-align: right; overflow-wrap: normal; }
.session-chart .share { display: block; }
.session-chart .sep { display: none; }
.plot > [data-band-name] {
  position: absolute; left: 36px; font-size: 10px; font-weight: 600; line-height: 14px;
  color: var(--orca-muted-foreground); pointer-events: none;
}
[data-part="bar-note"] { margin-top: 2px; }
.cost-block > .headline > .num { font-size: 22px; font-weight: 650; }
/* The session chart's box is its readout, fixed under the chart: the time across the top, then
   its groups of values, the input tokens on the left and the output tokens and the cost on the
   right (one under the other under 400 px), each group a title with its total over its rows,
   each row a label and its value at the right. The boxes of all its bars lie one over another in
   one cell, hidden but for the one shown, so the readout is as high as the highest of them and
   the card does not move when the pointer comes and goes. */
.readout { position: relative; display: grid; margin-top: 6px; font-size: 11px; border: 1px solid var(--orca-border); border-radius: var(--orca-radius); }
.readout > [data-box] { grid-area: 1 / 1; display: grid; grid-template-columns: 1fr 1fr; align-content: start; gap: 8px 12px; padding: 8px 9px; visibility: hidden; }
.readout > [data-box][data-on] { visibility: visible; }
.readout > [data-box] > :first-child { grid-column: 1 / -1; font-weight: 600; }
.readout .group:nth-child(2) { grid-column: 1; grid-row: 2 / span 2; }
.readout .group:nth-child(n + 3) { grid-column: 2; }
.readout .group > div { display: flex; align-items: baseline; gap: 4px; padding: 1px 0; }
.readout .group > div > .num:last-child { flex: none; margin-left: auto; padding-left: 4px; font-size: 10.5px; text-align: right; overflow-wrap: normal; }
.readout .group > .title { margin-bottom: 2px; padding-bottom: 2px; border-bottom: 1px solid var(--orca-border); }
.readout.single > [data-box] { grid-template-columns: 1fr; }
.readout.single .group:nth-child(n + 2) { grid-column: 1; grid-row: auto; }
@media (max-width: 24.9em) {
  .readout > [data-box] { grid-template-columns: 1fr; }
  .readout .group:nth-child(2), .readout .group:nth-child(n + 3) { grid-column: 1; grid-row: auto; }
}
.readout:has([data-box][data-on]) > [data-part="readout-hint"] { display: none; }
[data-part="readout-hint"] { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; padding: 8px; text-align: center; }
/* The mark of a pinned point's box, across the box under its groups; the pinned crosshair's line in full. */
.readout > [data-box] > [data-part="pin-mark"] { grid-column: 1 / -1; }
svg[data-pinned] [data-cross] line { opacity: 1; }
/* A pinned point's breakdown, under its box across the readout: the donut by repo beside its
   legend, whose entries pick a repo, the picked one marked; the picked repo's line; then the table of
   its models. A donut is a ring of arcs, each a circle's stroke in its slice's colour. */
.readout > [data-part="breakdown"] { grid-area: 2 / 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; padding: 8px 9px; border-top: 1px solid var(--orca-border); }
.donut-row { display: flex; align-items: center; gap: 10px; }
svg.donut { flex: none; width: 72px; height: 72px; }
svg.donut circle { fill: none; stroke: var(--k); stroke-width: 6; }
.legend { display: flex; flex-direction: column; align-items: flex-start; gap: 1px; min-width: 0; }
.legend .entry { display: flex; align-items: baseline; gap: 4px; padding: 1px 6px; border: 1px solid transparent; font-size: 11px; text-align: left; }
.legend span.entry { color: var(--orca-muted-foreground); }
.legend [aria-pressed="true"] { background: var(--orca-accent); color: var(--orca-accent-foreground); border-color: var(--orca-primary); }
.legend i { display: inline-block; flex: none; width: 8px; height: 8px; border-radius: 2px; background: var(--k); }
/* The table of the picked repo's models: a row each, its title (wrapping), its cost over its
   share, and a column per cost part, each cell an amount over a thin bar in the part's colour.
   Figures break nowhere and a title breaks only between its words, so the table is as wide as
   they need; where the panel is narrower it scrolls sideways, its rows kept whole. */
[data-part="model-scroll"] { overflow-x: auto; }
[data-part="model-table"] { width: 100%; border-collapse: collapse; font-size: 10px; }
[data-part="model-table"] th { padding: 2px 2px; font-size: 9.5px; line-height: 1.2; font-weight: 500; overflow-wrap: break-word; text-align: right; color: var(--orca-muted-foreground); }
[data-part="model-table"] th[scope="row"] { text-align: left; overflow-wrap: break-word; }
[data-part="model-table"] thead th i { display: inline-block; width: 8px; height: 8px; margin-right: 3px; border-radius: 2px; background: var(--k); }
[data-part="model-table"] tbody tr { border-top: 1px solid var(--orca-border); }
[data-part="model-table"] td { padding: 3px 2px; text-align: right; vertical-align: top; }
[data-part="model-table"] td .num { display: block; overflow-wrap: normal; }
[data-part="model-table"] td .strong { font-weight: 650; }
[data-part="model-table"] td .meter { height: 3px; margin-top: 2px; }
[data-part="model-table"] td .meter > i { background: var(--k); }
@media (max-width: 24.9em) {
  .readout > [data-part="breakdown"] { padding-inline: 5px; }
  [data-part="model-table"] { font-size: 9px; }
  [data-part="model-table"] th { font-size: 9px; }
  [data-part="model-table"] td .num { letter-spacing: -0.03em; }
}
[data-part="parts-note"] { margin: 2px 0 0; font-size: 10.5px; }
/* Cache's and Health's picked repo: a column per miss cause or failure type, its count over a
   track it fills from the bottom as its count is of the most, in the repo's colour, and the
   cause's or type's name under it. */
.columns { display: flex; align-items: flex-start; gap: 8px; }
.columns .column { display: flex; flex: 1 1 0; flex-direction: column; align-items: center; gap: 2px; min-width: 0; font-size: 10.5px; text-align: center; }
.columns .track { display: flex; align-items: flex-end; width: 18px; height: 44px; }
.columns .track i { display: block; width: 100%; min-height: 1px; border-radius: 2px 2px 0 0; background: var(--k); }
.box .head { margin-bottom: 4px; }
.box .head .muted { font-size: 11px; }
/* a list of model names, long ones: the name above its figures, each row a name line and a figures line */
[data-stack] .item { flex-direction: column; align-items: flex-start; gap: 0; }
[data-stack] .item > .grow { flex: none; }
.box .item, [data-list] .item { font-size: 12px; padding: 2px 0; }
/* a long model or host name breaks where it must, and its figures wrap under it */
[data-list] .grow { overflow-wrap: anywhere; }
.failed { color: var(--spy-critical); font-size: 11px; }
/* the Sub-agents section: each bar under its label, in the colour of its kind */
.kind-1 { --k: var(--spy-k1); }
.kind-2 { --k: var(--spy-k2); }
.kind-3 { --k: var(--spy-k3); }
.kind-4 { --k: var(--spy-k4); }
.kind-5 { --k: var(--spy-k5); }
.kind-6 { --k: var(--spy-k6); }
.agents { margin-top: 6px; }
.agent { margin-top: 4px; }
.agent .label { font-size: 11.5px; }
.agent .label i { display: inline-block; flex: none; width: 8px; height: 8px; border-radius: 2px; background: var(--k); }
[data-chart="subagents"] { height: 8px; margin-top: 2px; }
[data-chart="subagents"] rect { fill: var(--k); }
.more { margin-top: 6px; font-size: 11px; }
/* the tab bar, the range control, the session screen's Figures and Trace switch, and a range
   tab's or the Trace's titled figures and charts: each its title, the line of what it means
   under it, then its figure or chart */
[data-part="tabs"], [data-part="range"], [data-part="switch"] { gap: 4px; margin-bottom: 8px; }
[data-part="tabs"] [aria-selected="true"], [data-part="range"] [aria-pressed="true"], [data-part="switch"] [aria-pressed="true"] {
  background: var(--orca-accent); color: var(--orca-accent-foreground); border-color: var(--orca-primary);
}
section[data-part="figure"] {
  margin-top: 8px; padding: 10px 12px; min-width: 0; background: var(--orca-card); color: var(--orca-card-foreground);
  border: 1px solid var(--orca-border); border-radius: var(--orca-radius);
}
.figures > section[data-part="figure"] { margin: 0; padding: 0; border: none; }
[data-meaning] { margin: 2px 0 4px; font-size: 11px; }
section[data-part="figure"] > .num { display: block; font-size: 17px; font-weight: 650; }
[data-chart^="range-"] path { stroke: var(--spy-s1); stroke-width: 1.5; }
[data-chart^="range-"] path[data-key] { stroke-width: 4; }
/* each line of a band of several lines, such as Health's reply times, in its own colour */
[data-chart^="range-"] g[data-layer] > path { stroke: var(--k); }
/* the Trace: each lane's spans on one time axis; each sub-agent's row set in by its depth */
[data-chart^="lane-"] { height: 12px; margin-top: 2px; }
[data-chart^="lane-"] rect { fill: var(--spy-s1); }
[data-chart="lane-tools"] rect { fill: var(--spy-s2); }
[data-chart="lane-subagents"] rect { fill: var(--spy-k1); }
[data-chart="lane-developer"] rect { fill: var(--spy-others); }
[data-agent][data-depth] { margin-left: calc((var(--depth) - 1) * 12px); }
/* the range tabs' primitives: chips, tiles, ranked bars, segmented and progress bars, stacked columns */
.chip { display: inline-block; max-width: 100%; padding: 0 7px; font-size: 10.5px; line-height: 1.5; border: 1px solid var(--orca-border); border-radius: 999px; color: var(--orca-muted-foreground); }
.chip.tone-ok { color: var(--spy-ok); border-color: var(--spy-ok); }
.chip.tone-warning { color: var(--spy-warning); border-color: var(--spy-warning); }
.chip.tone-hot { color: var(--spy-hot); border-color: var(--spy-hot); }
.chip.tone-critical { color: var(--spy-critical); border-color: var(--spy-critical); }
.chip.delta { font-family: var(--orca-font-mono); font-variant-numeric: tabular-nums; }
.tiles { container-type: inline-size; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin-top: 8px; }
.tile { min-width: 0; padding: 8px 9px; background: var(--orca-card); color: var(--orca-card-foreground); border: 1px solid var(--orca-border); border-radius: var(--orca-radius); }
.tile.wide { grid-column: 1 / -1; padding: 10px 12px; }
.tile > [data-title] { display: block; font-size: 9.5px; font-weight: 600; letter-spacing: .02em; text-transform: uppercase; color: var(--orca-muted-foreground); }
.tile:not(.wide) > [data-title] { min-height: 2.5em; }
@container (min-width: 21em) { .tile:not(.wide) > [data-title] { min-height: 0; } }
.tile .big { margin-top: 3px; line-height: 1.2; }
.tile .big .num.hero { font-size: clamp(14px, 5.2cqw, 19px); font-weight: 650; overflow-wrap: normal; }
.tile.wide .big .num.hero { font-size: 26px; }
.tile .big .chip { vertical-align: middle; }
.tile > [data-meaning] { margin: 4px 0 0; font-size: 10.5px; line-height: 1.3; }
.tile > p.muted:not([data-meaning]) { margin: 4px 0 0; font-size: 11px; }
.status { margin-top: 8px; }
.status > summary { cursor: pointer; }
.status > p { margin: 4px 0 0; font-size: 11px; }
.progress { display: flex; flex-direction: column; gap: 3px; margin-top: 8px; font-size: 11px; }
.meter { display: block; width: 100%; height: 5px; border-radius: 3px; background: var(--orca-muted); overflow: hidden; }
.meter > i { display: block; height: 100%; border-radius: 3px; background: var(--k, var(--orca-primary)); }
.segbar { display: flex; width: 100%; height: 8px; margin-top: 8px; border-radius: 4px; overflow: hidden; background: var(--orca-muted); }
.segbar > i { display: block; height: 100%; background: var(--k); }
.segbar > i + i { border-left: 1px solid var(--orca-card); }
.sw { display: inline-block; flex: none; width: 8px; height: 8px; margin-right: 4px; border-radius: 2px; background: var(--k, var(--orca-muted-foreground)); }
.ranked .figs { display: flex; flex-direction: column; align-items: flex-end; flex: none; line-height: 1.25; }
.ranked .share { font-size: 10.5px; }
.ranked .label { display: flex; flex-wrap: wrap; align-items: center; gap: 0 6px; }
.ranked .row { gap: 4px 6px; }
.ranked .meter { margin: 3px 0 4px; }
.ranked .meter > i { background: var(--k); }
.empty { margin: 12px 0; text-align: center; }
[data-list] .item.costly { padding: 8px 12px; font-size: 12px; cursor: pointer; }
[data-clamp] { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.costly > .row:first-child { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: start; gap: 8px; }
.costly .meta { margin-top: 4px; gap: 4px 5px; }
.costly .meter { margin-top: 6px; }
.costly .meter > i { background: var(--spy-s1); }
[data-stacked] [data-layer] rect { fill: var(--k); }
[data-stacked] path[data-column] { stroke: none; }
/* the Health tab's reply times: each model's range on one shared log-scaled axis */
.rline { display: flex; align-items: center; gap: 6px; }
.rline > .figs { flex: none; width: 7.6em; text-align: right; font-size: 11.5px; }
.rline > .rtrack, .rline > .raxis { flex: 1 1 0; min-width: 0; }
.raxis { position: relative; height: 1.4em; margin: 4px 5px 0; font-size: 10px; }
.raxis > span { position: absolute; top: 0; width: max-content; transform: translateX(-50%); }
.raxis > span:first-child { transform: none; }
.raxis > span:last-child { transform: translateX(-100%); }
.range { padding: 4px 0 6px; }
.range .label { display: flex; flex-wrap: wrap; align-items: center; gap: 0 6px; overflow-wrap: anywhere; }
[data-part^="left-out-"] { margin: 6px 0 0; font-size: 11px; }
.rtrack { position: relative; height: 12px; margin: 0 5px; }
.rtrack::before { content: ""; position: absolute; left: 0; right: 0; top: 50%; height: 1px; background: var(--orca-border); }
.rtick { position: absolute; top: 3px; bottom: 3px; width: 1px; background: var(--orca-border); }
.rbar { position: absolute; top: 50%; height: 4px; margin-top: -2px; border-radius: 2px; background: var(--k); opacity: .55; }
.rdot { position: absolute; top: 50%; width: 10px; height: 10px; margin: -5px 0 0 -5px; border-radius: 50%; background: var(--k); box-shadow: 0 0 0 2px var(--orca-card); }
.key .rdot, .key .rbar { position: static; display: inline-block; vertical-align: middle; margin: 0 4px 0 0; }
.key .rdot { width: 8px; height: 8px; box-shadow: none; }
.key .rbar { width: 14px; height: 4px; opacity: .55; }
.more-rows > summary { margin-top: 4px; cursor: pointer; font-size: 11px; color: var(--orca-muted-foreground); }
/* the Cache tab: the hit rate's area, time away's paired bars, the compaction chips and the hints */
[data-chart] [data-area] path { fill: var(--spy-s1); fill-opacity: .16; stroke: none; }
.k-warm { --k: var(--spy-ok); }
.k-cold { --k: var(--spy-hot); }
.away { padding: 5px 0; }
.away .row { gap: 4px 8px; }
.away .figline { font-size: 11px; color: var(--orca-muted-foreground); }
[data-list="cold"] .figs { margin-left: auto; }
.pairtrack { display: block; width: 100%; height: 8px; margin-top: 4px; border-radius: 4px; background: var(--orca-muted); overflow: hidden; }
.pair { display: flex; height: 100%; }
.pair > i { display: block; height: 100%; background: var(--k); }
.kindset { display: contents; }
.kinds { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 6px; }
.kind { display: flex; flex: 1 1 5.5em; flex-direction: column; min-width: 0; padding: 5px 10px; border: 1px solid var(--orca-border); border-radius: var(--orca-radius); background: var(--orca-muted); font-size: 11px; }
.kind .num { font-size: 17px; font-weight: 650; }
.hint { display: flex; gap: 8px; margin: 8px 0 0; padding: 8px 10px; border: 1px solid var(--orca-border); border-left: 3px solid var(--k); border-radius: var(--orca-radius); font-size: 12px; line-height: 1.35; }
.hint .bulb { flex: none; width: 16px; height: 16px; margin-top: 1px; fill: none; stroke: var(--k); stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.hint .words { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.hint .muted { font-size: 11px; }
`;
