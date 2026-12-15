# Showcase benchmark (prototype)

Times whole-app scenarios in the React showcase demos (trading-terminal, web-analytics), built once
per AG Charts version, and writes reports in the shape `tools/benchmark/compare-browser-results.js`
reads. Not in CI: `.github/workflows/showcase-benchmark.yml` only measures its same-build noise on
hosted runners, from this branch.

It sits beside the parity harness, not in `tools/benchmark/`, because it is a Playwright suite over
the demos that reuses the harness's pins (`e2e/parity/pins.ts`), drivers (`e2e/parity/states.ts`)
and settled check (`e2e/chart-assertions.ts`) by relative import, under the demos package's
`tsconfig.e2e.json` and Playwright install. `tools/benchmark/` holds the single-chart runner and the
comparator, which this reuses unchanged.

## Run it

From the repository root, with `NX_DAEMON=false`:

```sh
# 1. Pack this checkout the way the published packages are packed (head side).
yarn nx run-many -t pack -p ag-charts-types,ag-charts-core,ag-charts-locale,ag-charts-community,ag-charts-enterprise,ag-charts-react --configuration production

# 2. Build the seeds against npm 15.0.0 (base) and the packed tarballs (head): ~15 s.
node packages/ag-charts-demos/e2e/benchmark/build-sides.mjs --side base=npm:15.0.0 --side head=local

# 3a. A/A: the same build on both sides.
node packages/ag-charts-demos/e2e/benchmark/run.mjs --base dist/demo-benchmark/base --compare dist/demo-benchmark/base --label aa

# 3b. A real comparison.
node packages/ag-charts-demos/e2e/benchmark/run.mjs --base dist/demo-benchmark/base --compare dist/demo-benchmark/head --label npm-vs-head
```

`run.mjs` options: `--runs 3`, `--iterations 8`, `--warmup 2`, `--ports 4811,4812` (it refuses busy
ports), `--filter <demo/scenario substring>`. Results land in `dist/demo-benchmark/results/<label>/`:
one report per side and run (`base-run1.json`, …), `compare.log` and `compare.json` from the
comparator, `summary.md` from `summarise.mjs`, and `run-meta.json` (load average per pass, total
time).

## Environment of one pass

`run.mjs` sets these for `benchmark.spec.ts`. Set them yourself only to run one pass by hand:

- `BENCH_URL`: where the side's demos are served (`<BENCH_URL>/<demo>/dist/`). Required.
- `BENCH_OUT`: the report file to write. Required.
- `BENCH_SIDE`: a label for the side.
- `BENCH_ITERATIONS`, `BENCH_WARMUP`: timed and warm-up iterations.
- `BENCH_FILTER`: a substring of `<demo>/<scenario>`.
- `BENCH_PIN_CACHE`: where third-party responses are pinned on disk.

## What it builds

`build-sides.mjs` copies `seeds/<demo>/react` to `dist/demo-benchmark/<side>/<demo>`, points every
`ag-charts-*` package (with `overrides`) at the side's version, installs with npm and builds with
Vite. The seed in the repo is not touched. Three changes are made to the copy only:

- every `ag-charts-*` module goes into its own chunk (`ag-charts-*.js`), on both sides;
- `base: './'`, so each side serves all demos from one root;
- `main.tsx` awaits the demos app shell's font wait (`src/fonts.ts`) before the first render when
  loaded with `?deterministic=1`, as `src/App.tsx` does. The standalone seed has no font wait of its
  own: its first chart mounts before Urbanist is loaded, and lays out again when it arrives.

`build-manifest.json` records the resolved charts versions, a hash of the charts chunk, chunk sizes
and every other dependency's resolved version; the build fails if two sides of a demo resolved
different non-charts dependencies.

## How a scenario is timed

`observer.ts` is injected into every page. It watches each `.ag-charts-wrapper`'s
`data-update-pending`, `data-animating` and `data-scene-renders` and records `performance.now()`
when, after the input, every chart (at least the scenario's expected count) is:

- **painted**: rendered, with no update outstanding other than a running animation's frames;
- **finished**: rendered, no update outstanding, not animating;
- **settled**: the single end point reported for trading-terminal, whose theme turns animation off.

The input time is the first `pointerdown` or `keydown` after the step is armed, or 0 (navigation
start) for a cold load. Each end point is the _last_ time its condition turned true before the page
went quiet (finished, and no wrapper attribute changed for 500 ms); the number of times "painted"
turned true is kept as `paintedTransitions`. No tracing or CDP profiling runs, outside profile mode.

Scenarios (`scenarios.ts`): cold load of every demo (fresh context per iteration); web-analytics
tab switch (Overview → Audience → Behavior → Overview) and date range (7 ↔ 90 days);
trading-terminal instrument selection (ACME ↔ NOVA) and range button (2H ↔ 1H); procurement tab
switch (orders → suppliers → spend → orders), its five view toggles and supplier select ↔ clear.
A scenario with more than one step also gets a `step=pooled` row: each iteration's steps summed,
so a toggle's two directions gate as one row. trading-terminal `stream-tick` times one 500 ms
stream tick, stepped from the harness (`ticks.ts`).

Each result row also carries, beside the fields the comparator reads: `renderDeltas` (scene renders
per chart for each sample), `chartCounts`, `paintedTransitions`, `fontsLoaded` and `warnings`
(console warnings and errors of the scenario, licence banners excluded). `summarise.mjs` marks a
scenario non-comparable when an `Unknown option` warning appears on one side only.

## Gate, contention and sensitivity

- **Gate.** `run.mjs --floor <a-a-results-dir>` (or `summarise.mjs <dir> --floor <a-a-dir>`) gates
  each row on a stored same-build run (`stats.mjs`). The floor is the largest gap between the
  medians of any even split of its passes; a change counts when it exceeds both 1.5 × that floor
  and a minimum of 6% and 1 ms (`stats.mjs` says why). Repeat `--floor` to
  gate each row on the widest gate among several stored runs.
- **Contention.** Before each pass `run.mjs` waits for the 1-minute load to fall to `--max-load`
  (default 8). A pass is rerun (up to twice) when any load sample in it (before, after, or around
  any scenario) was over that, or when web-analytics'
  cold-load render total fell under 1000 (it animates by the clock, so the total tracks the frame
  rate). The contended report is kept as `contended-<side>-run<n>-<attempt>.json`.
- **Sensitivity.** `inject-slowdown.mjs --from <side> --to <side> --spin-ms <D>` copies a side and
  adds a D ms busy-wait to every `Chart.performUpdate()`, counting the calls; the rows' `updates`
  then give the injected library time. Compare a `--spin-ms 0` copy (the counting control) with
  slower ones.
- **Library time.** `run.mjs --profile` runs each iteration under a V8 CPU profile opened in-page
  (`console.profile()` at the input) and records the chart-library milliseconds to each end point
  (`profile.ts`: samples whose innermost scripted frame is the charts chunk). Profiled timings are
  inflated; use the library share, not the times.

## Known limits

- The page's requests go through Playwright's `context.route` (third-party responses are replayed
  from `dist/demo-benchmark/pins/`), so a cold load includes Node-side routing round trips.
- The parity drivers wait with Playwright assertions, which poll the page during the measured
  window.
