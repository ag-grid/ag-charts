import { afterEach, describe, it } from 'vitest';

import type { AgChartInstance } from 'ag-charts-types';

import { AgCharts } from '../api/agCharts';
import { sharedLegendItemOptions, testIntegratedModuleCreate } from '../chart/test/integratedModule';
import { expectWarningsCalls, setupMockCanvas, setupMockConsole, waitForChartStability } from '../chart/test/utils';
import { AgChartsCommunityModule } from './integrated';

describe('AgChartsCommunityModule', () => {
    testIntegratedModuleCreate(AgChartsCommunityModule);
});

describe('AgCharts.create', () => {
    setupMockConsole();
    setupMockCanvas();

    let chart: AgChartInstance | undefined;
    afterEach(() => {
        chart?.destroy();
        chart = undefined;
    });

    it('creates charts in standalone mode when the options set no mode', async () => {
        chart = AgCharts.create(sharedLegendItemOptions());
        await waitForChartStability(chart);

        expectWarningsCalls().toMatchInlineSnapshot(`
          [
            [
              "AG Charts - legend item 'shared' has multiple fill colours, this may cause unexpected behaviour.",
            ],
          ]
        `);
    });
});
