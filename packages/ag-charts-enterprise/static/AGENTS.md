# ag-charts-enterprise: a guide for coding agents

- **Register modules first or nothing renders:** `ModuleRegistry.registerModules([AllEnterpriseModule])` once, before the first `AgCharts.create()`. Without it `tsc` passes and the page throws `AG Charts - No modules have been registered.` at runtime.
- **`axes` is an object keyed by axis id**: `x`, `y`, or your own id with `type` and `position`. Not an array, and not keyed by type name.
- **Done means the page loads with no `AG Charts -` error in the browser console**, not only that `tsc` passes.

Read this instead of `README.md`. The README is a product overview with a script-tag (UMD) quick start
that does not apply to a bundled TypeScript or ESM app; skip it.

This file is a map, not the reference. The reference is the type declarations: check every option you
write against its `.d.ts` before you use it, then typecheck.

## Which package to import from

| You are building | Import from |
| --- | --- |
| Community charts in TypeScript or JavaScript | `ag-charts-community` |
| Anything using an Enterprise feature (heatmap, waterfall, box plot, zoom, navigator, crosshair, annotations, financial charts, gauges, maps...) | `ag-charts-enterprise`. It re-exports all of `ag-charts-community`, so import everything from it. |
| React | the component from `ag-charts-react`; options types and modules from `ag-charts-community` (or `ag-charts-enterprise`) |
| Angular / Vue | `ag-charts-angular` / `ag-charts-vue3` |

Do not import from `ag-charts-types`, `ag-charts-core` or `ag-charts-locale` for options, types or modules:
they are dependencies of this package and everything public is re-exported from `ag-charts-enterprise`. The one exception
is a built-in translation such as `AG_CHARTS_LOCALE_FR_FR`, which comes from `ag-charts-locale`.

## Rule 1: register modules

Since v13 nothing renders until its modules are registered (only the UMD script bundle registers them
for you). **TypeScript cannot catch a missing module.** The page throws
`AG Charts - No modules have been registered` or logs `AG Charts - required modules are not registered`
at runtime, after `tsc` and `vite build` have both passed.

```ts
import { AgCharts, AllEnterpriseModule, LicenseManager, ModuleRegistry } from 'ag-charts-enterprise';

ModuleRegistry.registerModules([AllEnterpriseModule]); // once, before the first chart; includes every Community module
LicenseManager.setLicenseKey(myLicenseKey); // once, before the first chart

AgCharts.create({
    container: document.getElementById('chart')!,
    data: [{ day: 'Mon', hour: '09:00', visits: 120 }],
    series: [{ type: 'heatmap', xKey: 'hour', yKey: 'day', colorKey: 'visits' }],
});
```

Without a valid licence key the chart still renders, with a watermark and console messages about the licence;
those messages are expected in development.

- For a smaller bundle, register only what you use: each series type, axis type and feature has a
  `...Module` export, listed in `node_modules/ag-charts-enterprise/dist/types/src/main.d.ts` (Enterprise, for example
  `HeatmapSeriesModule`, `WaterfallSeriesModule`, `ZoomModule`) and
  `node_modules/ag-charts-community/dist/types/src/main.d.ts` (Community, for example `BarSeriesModule`,
  `CategoryAxisModule`, `NumberAxisModule`, `LegendModule`). All of them can be imported from
  `ag-charts-enterprise`. A cartesian chart needs
  its axis modules as well as its series modules.
- Per chart instead of globally: `AgCharts.create(options, { modules: [...] })`, or the `modules` prop of
  the framework components.

## Creating and updating

- `const chart = AgCharts.create(options)` returns an `AgChartInstance`.
- `chart.update(options)` replaces the whole configuration; `chart.updateDelta(partial)` merges a partial
  one; `chart.getOptions()` returns what is applied; `chart.destroy()` removes it. There is no static
  `AgCharts.update`.
- Pass new arrays for `data` rather than mutating them in place.

## Where the types live

Paths are under `node_modules/ag-charts-types/dist/types/src/`.

| Topic | Start with |
| --- | --- |
| Licence: `LicenseManager.setLicenseKey` | `node_modules/ag-charts-enterprise/dist/types/src/license/licenseManager.d.ts` |
| `AgChartOptions` and the chart kinds (cartesian, polar, standalone, topology); `AgChartInstance` | `chartBuilderOptions.d.ts` |
| Title, subtitle, footer, padding, background, shared chart options | `chart/chartOptions.d.ts` |
| Cartesian axes: number, log, category, time, unit-time, ordinal-time; secondary axes; cross lines | `chart/cartesianOptions.d.ts` |
| Axis labels, intervals, `AgTimeInterval`, label formatter params | `chart/axisOptions.d.ts` |
| Bar, line, area, scatter, bubble, histogram, heatmap, waterfall and other cartesian series | `series/cartesian/<type>Options.d.ts` |
| Pie, donut, radar, radial bar and column, nightingale | `series/polar/<type>Options.d.ts` |
| Sunburst, treemap, sankey, chord, pyramid, organisation | `series/standalone/<type>Options.d.ts` |
| Map series | `series/topology/<type>Options.d.ts` |
| Tooltips, including the renderer's return type `AgTooltipRendererResult` | `chart/tooltipOptions.d.ts` |
| Number and date formatting, callback params | `chart/formatterOptions.d.ts`, `chart/callbackOptions.d.ts` |
| Legend | `chart/legendOptions.d.ts` |
| Themes and palettes (`AgChartTheme`); theme params such as `fontFamily` | `chart/themeOptions.d.ts`, `chart/themeParamsOptions.d.ts` |
| Zoom, navigator, crosshair, annotations, ranges (Enterprise) | `chart/zoomOptions.d.ts`, `chart/navigatorOptions.d.ts`, `chart/crosshairOptions.d.ts`, `chart/annotationsOptions.d.ts`, `chart/rangesOptions.d.ts` |
| Financial charts, gauges, sparklines | `presets/financial/`, `presets/gauge/`, `presets/sparkline/` |

To find an option and read its documentation and `Default:`:

```sh
T=node_modules/ag-charts-types/dist/types/src
grep -rn "interface AgDonutSeriesOptions" $T             # where a type is declared
grep -rn -B4 -A2 "^\s*gap?:" $T/series/polar/donutOptions.d.ts   # one option with its comment
```

## Names that changed in recent major versions

Older examples, including much of what you may remember, use names that no longer exist:

- v13: `axes` is an object keyed by axis id (`axes: { x: {...}, y: {...} }`), not an array. The keys are
  ids, not type names: `axes: { number: {...} }` typechecks but is wrong; use `x`/`y`, or your own id with
  `type` and `position`. A secondary axis is a series `yKeyAxis: 'myAxis'` plus an `axes.myAxis` entry
  (with `type` and `position`), not `keys: [...]`.
- v15: axis `label.autoRotate` became `label.rotation` (an array of fallback angles, default `[0, 335]` on
  category axes); `label.avoidCollisions: false` became `label.collision.alwaysShow: true`;
  `label.minSpacing` became `label.collision.threshold`; pie and donut `sectorSpacing` became `gap`; pie
  and donut charts are `AgStandaloneChartOptions`, not `AgPolarChartOptions`.
- Time axis intervals are `interval: { step: 'month' }` (an `AgTimeInterval`); there is no `time` export
  and no `tick.interval`.
- A tooltip `renderer` returns `{ heading?, title?, symbol?, data?: [{ label, value }] }` or an HTML
  string; there is no `content` field.

## Before you say you are done

1. `npx tsc --noEmit` passes.
2. No `as any`, `as unknown as`, `@ts-ignore` or `@ts-expect-error` around chart code. If the options only
   compile with one, the option name or shape is wrong: go back to the `.d.ts`.
3. Every series type, axis type and feature you used is covered by a registered module (or you registered
   `AllCommunityModule` / `AllEnterpriseModule`). `tsc` does not check this.
4. Required: load the page (for example `npx vite`, then open it in a browser or a headless browser) and
   check the console for `AG Charts -` errors and warnings. A missing module and an unknown or misplaced
   option only show up there. If you cannot load the page, say so in your final message: the chart is
   then unverified.
