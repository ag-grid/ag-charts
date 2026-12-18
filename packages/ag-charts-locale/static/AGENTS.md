# ag-charts-locale: a guide for coding agents

This package holds the built-in translations of AG Charts' own text (toolbar, menus, accessibility
labels). Import a locale from here only to pass it to a chart:

```ts
import { AG_CHARTS_LOCALE_FR_FR } from 'ag-charts-locale';

AgCharts.create({ ...options, locale: { localeText: AG_CHARTS_LOCALE_FR_FR } });
```

The exported names are listed in `dist/types/src/main.d.ts`. Everything else about charts (imports, module
registration, option types) is in `node_modules/ag-charts-community/AGENTS.md`.
