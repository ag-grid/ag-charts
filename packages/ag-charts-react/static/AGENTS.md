# ag-charts-react: a guide for coding agents

- **This wrapper does not register modules.** Call `ModuleRegistry.registerModules([AllCommunityModule])` (from `ag-charts-community`) once at module scope, or the chart throws `AG Charts - No modules have been registered.` at runtime; `tsc` passes either way.
- **`axes` is an object keyed by axis id**: `x`, `y`, or your own id with `type` and `position`. Not an array, and not keyed by type name.
- **Done means the page loads with no `AG Charts -` error in the browser console**, not only that `tsc` passes.

Read this instead of `README.md`; skip the README.

This package holds only the React components. Chart options, their types and the modules come from
`ag-charts-community`, or from `ag-charts-enterprise` if you use any Enterprise feature. Read
`node_modules/ag-charts-community/AGENTS.md` (or `node_modules/ag-charts-enterprise/AGENTS.md`) next: it
has the module rule, where each option's type lives, and the names that changed in recent versions.

## Minimal chart

```tsx
import { useState } from 'react';

import { type AgChartOptions, AllCommunityModule, ModuleRegistry } from 'ag-charts-community';
import { AgCharts } from 'ag-charts-react';

ModuleRegistry.registerModules([AllCommunityModule]); // once, at module scope; the component does not do it for you

export function RevenueChart() {
    const [options, setOptions] = useState<AgChartOptions>({
        data: [{ quarter: 'Q1', revenue: 120 }],
        series: [{ type: 'bar', xKey: 'quarter', yKey: 'revenue' }],
    });
    return <AgCharts options={options} style={{ height: 400 }} />;
}
```

- **Modules are not registered by this package.** `tsc` passes without them and the chart then fails at
  runtime with `AG Charts - No modules have been registered`. Register globally as above, or pass
  `modules={[...]}` to the component.
- To update, pass a new `options` object (for example through `setOptions`); do not mutate the old one.
  Do not set `container`: the component supplies it.
- Other components: `AgFinancialCharts`, `AgGauge`, `AgQuadrantChart` and `AgVolumeProfileChart`, all in
  `node_modules/ag-charts-react/dist/types/src/index.d.ts` with their props.
- The `ref` is the `AgChartInstance` (see `chartBuilderOptions.d.ts` in `ag-charts-types`).

## Before you say you are done

1. `npx tsc --noEmit` passes, with no `as any`, `as unknown as` or `@ts-ignore` around chart code. If the
   options only compile with one, the option name or shape is wrong: go back to the `.d.ts`.
2. Modules are registered for every series type, axis type and feature you used. `tsc` does not check this.
3. Required: load the page (for example `npx vite`, then open it in a browser or a headless browser) and
   check the console for `AG Charts -` errors. If you cannot load the page, say so in your final message.
