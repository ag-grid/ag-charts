import type { PluginModuleDefinition } from 'ag-charts-core';

import { communityModule } from '../module/moduleIdentity';
import { VERSION } from '../version';

/** Defaults `mode` to `'integrated'` for the charts the Integrated Charts module creates. */
export const IntegratedModeModule: PluginModuleDefinition<never> = /* #__PURE__ */ communityModule({
    type: 'plugin',
    name: 'integratedMode',
    version: VERSION,
    contributes: [{ path: 'mode', themeTemplate: 'integrated' }],
    create: () => ({}),
});
