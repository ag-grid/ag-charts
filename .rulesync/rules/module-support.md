---
root: false
targets: ['*']
description: 'module-support.ts barrel export guidelines — bundle-size discipline for the enterprise API surface'
globs: ['packages/ag-charts-community/src/module-support.ts']
---

# module-support.ts — Barrel Export Guidelines

`module-support.ts` is the barrel re-export file that enterprise modules import as `_ModuleSupport`. Every runtime export here becomes part of the enterprise API surface and is pulled into every enterprise consumer's bundle.

## Why to avoid adding exports

The barrel prevents tree-shaking — when any enterprise module destructures from `_ModuleSupport`, **all** runtime exports are included in the bundle. Adding exports here increases bundle size for every enterprise consumer, even if only one module uses the new export.

## The barrel may only shrink

`exportAllowlist.test.ts` fails when `module-support.ts` exports a name, runtime or type, that is not in `module-support.allowlist.json`, and allowlists may only shrink. Do not add an export or an allowlist entry. Import the symbol from `ag-charts-core`, or reach the instance through the chart context (`ctx`).

## Approved alternatives

1. **Pure utility functions** with no community-package dependencies → place in `ag-charts-core` and import directly with `import { fn } from 'ag-charts-core'`
2. **Functions/classes that depend on community internals** → stay in community; enterprise uses an export already on the barrel, or reaches the instance through the chart context (`ctx`)
3. **Type-only exports owned by `ag-charts-core` or `ag-charts-types`** → `import type` from that package directly; type-only imports are erased at compile time and do not affect bundling. Community-owned types already on the barrel are used through `_ModuleSupport` (see `entry-point-hygiene.md`)

## Examples

```typescript
// GOOD: pure function in ag-charts-core, imported directly by enterprise
import { computeColorBins } from 'ag-charts-core';
// GOOD: type-only import from core
import type { GradientColorStop } from 'ag-charts-core';

// GOOD: scene graph classes live in ag-charts-core
import { Selection } from 'ag-charts-core';

// GOOD: community-dependent class already on the barrel, accessed via _ModuleSupport
const { AbstractBarSeries } = _ModuleSupport;

// AVOID: adding exports to module-support.ts (exportAllowlist.test.ts fails)
export { myPureHelper } from './utils/myHelper'; // should be in ag-charts-core
```
