# ag-charts-vue3: a guide for coding agents

- **This wrapper does not register modules.** Call `ModuleRegistry.registerModules([AllCommunityModule])` (from `ag-charts-community`) once at module scope, or the chart throws `AG Charts - No modules have been registered.` at runtime; `vue-tsc` and `vite build` pass either way.
- **`axes` is an object keyed by axis id**: `x`, `y`, or your own id with `type` and `position`. Not an array, and not keyed by type name.
- **Done means the page loads with no `AG Charts -` error in the browser console**, not only that the build passes.

Read this instead of `README.md`; skip the README.

This package holds only the Vue components. Chart options, their types and the modules come from
`ag-charts-community`, or from `ag-charts-enterprise` if you use any Enterprise feature. Read
`node_modules/ag-charts-community/AGENTS.md` (or `node_modules/ag-charts-enterprise/AGENTS.md`) next: it
has the module rule, where each option's type lives, and the names that changed in recent versions.

## Minimal chart

```vue
<script setup lang="ts">
import { ref } from 'vue';

import { type AgChartOptions, AllCommunityModule, ModuleRegistry } from 'ag-charts-community';
import { AgCharts } from 'ag-charts-vue3';

ModuleRegistry.registerModules([AllCommunityModule]); // once; the component does not do it for you

const options = ref<AgChartOptions>({
    data: [{ quarter: 'Q1', revenue: 120 }],
    series: [{ type: 'bar', xKey: 'quarter', yKey: 'revenue' }],
});
</script>

<template>
    <AgCharts :options="options" style="height: 400px" />
</template>
```

- **Modules are not registered by this package.** Register globally as above, or pass `:modules="[...]"`.
- To update, assign a new options object (`options.value = { ...options.value, data: newData }`). The
  component watches the `options` prop itself, not its contents, so mutating it in place does not
  update the chart. Do not set `container`: the component supplies it.
- Other components: `AgFinancialCharts`, `AgGauge`, `AgQuadrantChart` and `AgVolumeProfileChart`, in
  `node_modules/ag-charts-vue3/dist/types/src/index.d.ts`.

## Before you say you are done

1. `vue-tsc --noEmit` (or `tsc`) passes, with no `as any`, `as unknown as` or `@ts-ignore` around chart
   code. If the options only compile with one, the option name or shape is wrong: go back to the `.d.ts`.
2. Modules are registered for every series type, axis type and feature you used. `tsc` does not check this.
3. Required: load the page (for example `npx vite`, then open it in a browser or a headless browser) and
   check the console for `AG Charts -` errors. If you cannot load the page, say so in your final message.
