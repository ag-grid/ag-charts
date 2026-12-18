# ag-charts-types: a guide for coding agents

**Do not import from this package.** It holds the option type declarations for AG Charts, and
`ag-charts-community` and `ag-charts-enterprise` re-export all of it. Import types such as
`AgChartOptions` from whichever of those two your app uses. Read
`node_modules/ag-charts-community/AGENTS.md` (or `ag-charts-enterprise/AGENTS.md`) first: it has the
module registration rule, which `tsc` cannot check.

**`axes` is an object keyed by axis id**: `x`, `y`, or your own id with `type` and `position`. Not an array, and not keyed by type name.

This package is, though, where to read the types. Everything public is under `dist/types/src/`:

| Topic | Start with |
| --- | --- |
| `AgChartOptions`, chart kinds, `AgChartInstance` | `chartBuilderOptions.d.ts` |
| Cartesian axes, secondary axes, cross lines | `chart/cartesianOptions.d.ts` |
| Axis labels, intervals, `AgTimeInterval` | `chart/axisOptions.d.ts` |
| Cartesian series (bar, line, area, scatter, heatmap, waterfall...) | `series/cartesian/<type>Options.d.ts` |
| Pie, donut, radar, radial | `series/polar/<type>Options.d.ts` |
| Sunburst, treemap, sankey, chord, pyramid, organisation | `series/standalone/<type>Options.d.ts` |
| Tooltips and the renderer result | `chart/tooltipOptions.d.ts` |
| Formatting and callbacks | `chart/formatterOptions.d.ts`, `chart/callbackOptions.d.ts` |
| Legend | `chart/legendOptions.d.ts` |
| Themes, palettes, theme params | `chart/themeOptions.d.ts`, `chart/themeParamsOptions.d.ts` |

```sh
grep -rn "interface AgBarSeriesOptions" node_modules/ag-charts-types/dist/types/src
```

Each member's comment gives its meaning and, where there is one, its `Default:`. If code only compiles
with `as any` or `as unknown as`, the option is wrong: find the right member here.
