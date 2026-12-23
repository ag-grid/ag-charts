import { afterEach, describe, expect, it } from 'vitest';

import type { AgCartesianChartOptions, AgChartInstance, AgRangeAreaSeriesOptions } from 'ag-charts-community';
import { isPainted, setupMockCanvas, setupMockConsole, stripAxes } from 'ag-charts-community-test';

import { createEnterpriseChart } from '../../test/utils';

// 8,000 rows over 800 pixels, so row 4,000 is at x = 400. Every tenth row is missing, which leaves each group of rows
// that is drawn together with a gap in it. The nine rows between two of those gaps are the peak.
const DATA = Array.from({ length: 8_000 }, (_, x) => {
    if (x % 10 === 0) return { x };
    return { x, low: 10, high: x > 4_000 && x < 4_010 ? 80 : 20 };
});

describe('Aggregated range area series with missing values', () => {
    setupMockConsole();
    const ctx = setupMockCanvas();

    let chart: AgChartInstance | undefined;

    afterEach(() => {
        chart?.destroy();
        chart = undefined;
    });

    async function createRangeAreaChart(seriesOptions?: Partial<AgRangeAreaSeriesOptions>) {
        const options: AgCartesianChartOptions = {
            padding: { top: 0, right: 0, bottom: 0, left: 0 },
            animation: { enabled: false },
            legend: { enabled: false },
            data: DATA,
            series: [{ type: 'range-area', xKey: 'x', yLowKey: 'low', yHighKey: 'high', ...seriesOptions }],
            axes: stripAxes({
                x: { type: 'number' as const, nice: false },
                y: { type: 'number' as const, nice: false, min: 0, max: 100 },
            }),
        };
        chart = await createEnterpriseChart(options);
    }

    it('fills a peak between two gaps', async () => {
        await createRangeAreaChart();
        expect(isPainted(ctx.snapshot(), 400, 300)).toBe(true);
    });

    it('draws the line of a peak between two gaps', async () => {
        await createRangeAreaChart({ fillOpacity: 0, item: { high: { strokeWidth: 4 } } });
        expect(isPainted(ctx.snapshot(), 400, 120)).toBe(true);
    });
});
