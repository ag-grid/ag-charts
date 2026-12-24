import { afterEach, describe, expect, it } from 'vitest';

import type {
    AgCartesianAxisOptions,
    AgCartesianChartOptions,
    AgChartInstance,
    AgRangeAreaSeriesOptions,
} from 'ag-charts-community';
import { isPainted, setupMockCanvas, setupMockConsole, stripAxes } from 'ag-charts-community-test';

import { createEnterpriseChart } from '../../test/utils';

// 8,000 rows over 800 pixels, so row 4,000 is at x = 400. Every tenth row is missing, which leaves each group of rows
// that is drawn together with a gap in it. The nine rows between two of those gaps are the peak.
const DATA = Array.from({ length: 8_000 }, (_, x) => {
    if (x % 10 === 0) return { x };
    return { x, low: 10, high: x > 4_000 && x < 4_010 ? 80 : 20 };
});

// The same rows on a category axis, whose keys have no numeric order.
const CATEGORY_DATA = DATA.map((row) => ({ ...row, x: `row ${row.x}` }));

// The same number of rows in a mixed order. The left of the chart is low, the right is high and the middle is missing.
const UNSORTED_DATA = Array.from({ length: 8_000 }, (_, i) => {
    const x = (i * 3_001) % 8_000;
    if (x % 10 === 0 || (x > 3_000 && x < 5_000)) return { x };
    return x < 4_000 ? { x, low: 10, high: 20 } : { x, low: 80, high: 90 };
});

describe('Aggregated range area series with missing values', () => {
    setupMockConsole();
    const ctx = setupMockCanvas();

    let chart: AgChartInstance | undefined;

    afterEach(() => {
        chart?.destroy();
        chart = undefined;
    });

    async function createRangeAreaChart(
        data: object[],
        seriesOptions?: Partial<AgRangeAreaSeriesOptions>,
        xAxis: AgCartesianAxisOptions = { type: 'number', nice: false }
    ) {
        const options: AgCartesianChartOptions = {
            padding: { top: 0, right: 0, bottom: 0, left: 0 },
            animation: { enabled: false },
            legend: { enabled: false },
            data,
            series: [{ type: 'range-area', xKey: 'x', yLowKey: 'low', yHighKey: 'high', ...seriesOptions }],
            axes: stripAxes({
                x: { ...xAxis },
                y: { type: 'number' as const, nice: false, min: 0, max: 100 },
            }),
        };
        chart = await createEnterpriseChart(options);
    }

    it('fills a peak between two gaps', async () => {
        await createRangeAreaChart(DATA);
        expect(isPainted(ctx.snapshot(), 400, 300)).toBe(true);
    });

    it('draws the line of a peak between two gaps', async () => {
        await createRangeAreaChart(DATA, { fillOpacity: 0, item: { high: { strokeWidth: 4 } } });
        expect(isPainted(ctx.snapshot(), 400, 120)).toBe(true);
    });

    it('fills a peak between two gaps on a category axis', async () => {
        await createRangeAreaChart(CATEGORY_DATA, {}, { type: 'category' });
        expect(isPainted(ctx.snapshot(), 400, 300)).toBe(true);
    });

    it('leaves the middle of an unsorted chart empty when its rows are missing', async () => {
        await createRangeAreaChart(UNSORTED_DATA);
        expect(isPainted(ctx.snapshot(), 400, 300)).toBe(false);
    });
});
