import { ModuleRegistry } from 'ag-charts-core';
import type { AgChartOptions, IntegratedModule } from 'ag-charts-types';

import { AgCharts } from '../api/agCharts';
import { _Theme } from '../integrated-charts';
import { VERSION } from '../version';
import { AllCommunityModule } from './all';
import { IntegratedModeModule } from './integratedModeModule';

export const AgChartsCommunityModule = {
    VERSION,
    _Theme,
    create: <O extends AgChartOptions<any, any>>(options: O) =>
        AgCharts.create(options, { modules: [IntegratedModeModule] }),
    createSparkline: AgCharts.__createSparkline.bind(AgCharts),
    setup: () => {
        ModuleRegistry.setRegistryMode(ModuleRegistry.RegistryMode.Integrated);
        ModuleRegistry.registerModules(AllCommunityModule);
    },
    isEnterprise: false,
} satisfies IntegratedModule;
