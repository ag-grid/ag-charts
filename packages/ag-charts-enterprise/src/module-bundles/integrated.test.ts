import { afterEach, describe, expect, it } from 'vitest';

import type { AgChartInstance } from 'ag-charts-community';
import { setupMockCanvas, setupMockConsole } from 'ag-charts-community-test';

import { createEnterpriseChart } from '../test/utils';
import { AgChartsEnterpriseModule } from './integrated';

describe('Integrated Charts contract', () => {
    setupMockConsole();
    setupMockCanvas();

    let chart: AgChartInstance | undefined;

    afterEach(() => {
        chart?.destroy();
        chart = undefined;
    });

    it('reads the resolved options without the navigator mini-chart data', async () => {
        const data = [
            { x: 1, y: 10 },
            { x: 2, y: 14 },
        ];
        chart = await createEnterpriseChart({
            data,
            series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
            navigator: { miniChart: { enabled: true, series: [{ type: 'line', xKey: 'x', yKey: 'y', data }] } },
        });
        const resolved = AgChartsEnterpriseModule.inspect(chart).getResolvedOptions() as {
            navigator?: { miniChart?: { series?: object[] } };
        };

        const miniChartSeries = resolved.navigator?.miniChart?.series;
        expect(miniChartSeries).toHaveLength(1);
        expect(miniChartSeries?.[0]).not.toHaveProperty('data');
    });
});
