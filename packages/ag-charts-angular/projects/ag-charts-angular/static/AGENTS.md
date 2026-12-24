# ag-charts-angular: a guide for coding agents

- **This wrapper does not register modules.** Call `ModuleRegistry.registerModules([AllCommunityModule])` (from `ag-charts-community`) once at module scope, or the chart throws `AG Charts - No modules have been registered.` at runtime; `tsc` and `ng build` pass either way.
- **`axes` is an object keyed by axis id**: `x`, `y`, or your own id with `type` and `position`. Not an array, and not keyed by type name.
- **Done means the page loads with no `AG Charts -` error in the browser console**, not only that the build passes.

Read this instead of `README.md`; skip the README.

This package holds only the Angular components. Chart options, their types and the modules come from
`ag-charts-community`, or from `ag-charts-enterprise` if you use any Enterprise feature. Read
`node_modules/ag-charts-community/AGENTS.md` (or `node_modules/ag-charts-enterprise/AGENTS.md`) next: it
has the module rule, where each option's type lives, and the names that changed in recent versions.

## Minimal chart

```ts
import { Component } from '@angular/core';

import { AgCharts } from 'ag-charts-angular';
import { type AgChartOptions, AllCommunityModule, ModuleRegistry } from 'ag-charts-community';

ModuleRegistry.registerModules([AllCommunityModule]); // once, at module scope; the component does not do it for you

@Component({
    selector: 'app-revenue-chart',
    standalone: true,
    imports: [AgCharts],
    template: `<ag-charts style="height: 400px" [options]="options"></ag-charts>`,
})
export class RevenueChartComponent {
    options: AgChartOptions = {
        data: [{ quarter: 'Q1', revenue: 120 }],
        series: [{ type: 'bar', xKey: 'quarter', yKey: 'revenue' }],
    };
}
```

- **Modules are not registered by this package.** Register globally as above, or bind `[modules]="[...]"`
  on the component.
- To update, assign a new `options` object; do not mutate the old one. Do not set `container`: the
  component supplies it. `(chartReady)` emits the `AgChartInstance`.
- Other components: `AgFinancialCharts`, `AgGauge`, `AgQuadrantChart` and `AgVolumeProfileChart`, with
  the same `options` and `modules` inputs.

## Before you say you are done

1. The build and `tsc` pass, with no `as any`, `as unknown as` or `@ts-ignore` around chart code. If the
   options only compile with one, the option name or shape is wrong: go back to the `.d.ts`.
2. Modules are registered for every series type, axis type and feature you used. `tsc` does not check this.
3. Required: load the page (for example `ng serve`, then open it in a browser or a headless browser) and
   check the console for `AG Charts -` errors. If you cannot load the page, say so in your final message.
