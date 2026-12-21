# Showcase benchmark

Times whole-app scenarios in the React showcase demos (trading-terminal, web-analytics, procurement), built once
per AG Charts version, and writes reports in the shape `tools/benchmark/compare-browser-results.js` reads.

`.github/workflows/showcase-benchmark.yml` runs it on hosted runners:

- **Nightly** (`schedule`, or `workflow_dispatch` with scope `nightly`): all three demos, the packages packed from the
  checked-out commit against the last npm release. The release is npm's `latest` tag of `ag-charts-community`, resolved
  once per run and checked to exist for all six charts packages. On the first night after a release the base moves to
  it, so a change that shipped in it stops alerting; confirm it before the release or record it.
- **Test scopes** (`smoke`, `round4`): injected slowdowns and a forced unknown, for testing the workflow itself. A push
  runs one only when its head commit message names it (`[showcase-benchmark smoke]`); any other push runs the plan job.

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

`run.mjs` options: `--runs 3`, `--iterations 8`, `--warmup 2`, `--ports 4811,4812,4813` (it refuses busy
ports), `--filter <demo/scenario substrings, comma-separated>`, `--aa <side>` (a second copy of base, below) and `--floor-file
<json>`. Results land in `dist/demo-benchmark/results/<label>/`:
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
so a toggle's two directions gate as one row. procurement's schedule-view to-table and
breakdown-view to-grouped-table steps update no chart, so they run and count in their pooled rows but
have no row of their own (`noRow`). trading-terminal `stream-tick` times one 500 ms
stream tick, stepped from the harness (`ticks.ts`).

Each result row also carries, beside the fields the comparator reads: `renderDeltas` (scene renders
per chart for each sample), `chartCounts`, `paintedTransitions`, `fontsLoaded` and `warnings`
(console warnings and errors of the scenario, licence banners excluded). `summarise.mjs` marks a
scenario non-comparable when an `Unknown option` warning appears on one side only.

## Gate, contention and sensitivity

- **Gate.** Each row's gate is the widest of: the run's own same-build gate, when `run.mjs --aa <side>`
  adds a second copy of base (served on the third port and rotated with the other two sides, so its
  passes and base's measure this machine's noise without the compare side's); the stored hosted gate
  from `--floor-file hosted-floors.json`, the median of the per-run gates of earlier hosted same-build
  runs, so a typical VM sets it; and any `--floor <a-a-results-dir>`. Every gate is from `stats.mjs`:
  1.5 × the split floor (the largest gap between the medians of any even split of the passes), and at
  least 6% and 1 ms. A change counts when it exceeds the gate in both. A noisy VM widens only its own
  run's gate. `store-floors.mjs` writes the floor file from hosted same-build result dirs; never store
  a Mac run in it, as the Mac's floors are not the runner's.
- **Confirmation.** On a hosted runner a gate trip alerts only when it repeats on another VM. `summarise.mjs`
  writes each row's verdict to `gate.json`. `confirm.mjs plan` lists the demo jobs that tripped any row,
  each narrowed to the scenarios that tripped (`--filter` takes a comma-separated list), cheapest first
  within `--budget-minutes`. The workflow reruns those as new jobs, so each gets a fresh VM, with the same
  gates. A row that trips in both runs in the same direction, slower or faster, is confirmed.
- **Rerun limit.** Each demo's rerun has its own time limit, `RERUN_TIMEOUT_MINUTES` in `confirm.mjs`: 1.5 × the longest
  whole-demo job measured (19.0 min trading-terminal, 27.1 web-analytics, 49.0 procurement), rounded up to 5 minutes. A
  new demo needs an entry, or `plan` fails. The limit is on the benchmark step, so the job fails; a job-level timeout
  would mark the whole run cancelled, so that is only a backstop 15 minutes later. `rerunTimeout` in a matrix entry overrides it, for tests only.
- **Unknown.** A tripped row with no usable rerun (skipped for the budget, failed, timed out, or missing the row) is
  unknown, never "not confirmed". So is a planned job that gave no result.
- **Alert.** `confirm.mjs report` exits 1 on any confirmed or unknown entry, which fails the confirm job, with the reason
  at the top of the job summary. It also writes the Slack message (`slack-message.json`, each section within Slack's
  3,000 characters) to the summary and the `showcase-benchmark-confirmed` artifact. Nothing sends it.
- **Not compared.** A row where only one side warns of an `Unknown option` draws a different chart on each side, so it
  cannot trip; the report lists it.
- **Stored floors.** `hosted-floors.json` comes from 32 same-build jobs of npm 15.0.0 on `ubuntu-24.04`: 16 from runs
  49498721513 and 49501516081 (two sides), 9 from 49532773556 and 7 from 49779418664 (three sides). Four procurement rows
  for steps that update no chart have only the first 5 jobs; later runs no longer report them. web-analytics' rows are
  noisier in the later runs (median row gate 6.9%, then 15.0% and 14.4%), so its tab-switch gates are 14–18%, and a
  1 ms injection that tripped them under the first 16 jobs' floors no longer does.
- **Contention.** Without `--aa`, `run.mjs` waits for the 1-minute load to fall to `--max-load`
  (default 8) before each pass and reruns a pass (up to twice) when any load sample in it was over
  that, or when web-analytics' cold-load render total fell under 1000 (it animates by the clock, so
  the total tracks the frame rate; the threshold is the reference Mac's). The contended report is
  kept as `contended-<side>-run<n>-<attempt>.json`. With `--aa` both checks are off: the run's own
  same-build gate measures the machine instead (on hosted runners the load never passed 3 and the
  render total is about 570).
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
