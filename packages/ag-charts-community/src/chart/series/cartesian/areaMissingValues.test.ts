import { afterEach, describe, expect, it } from 'vitest';

import type { AgAreaSeriesOptions, AgCartesianChartOptions, AgChartInstance } from 'ag-charts-types';

import { stripAxes } from '../../test/bigintExamples';
import { isPainted } from '../../test/pixelRuns';
import { createChart, setupMockCanvas, setupMockConsole } from '../../test/utils';

// 8,000 rows over 800 pixels, so row 4,000 is at x = 400. Every tenth row is missing, which leaves each group of rows
// that is drawn together with a gap in it. The nine rows between two of those gaps are the peak.
const DATA = Array.from({ length: 8_000 }, (_, x) => {
    if (x % 10 === 0) return { x };
    return { x, value: x > 4_000 && x < 4_010 ? 80 : 10, other: 10 };
});

describe('Aggregated area series with missing values', () => {
    setupMockConsole();
    const ctx = setupMockCanvas();

    let chart: AgChartInstance | undefined;

    afterEach(() => {
        chart?.destroy();
        chart = undefined;
    });

    async function createAreaChart(...series: AgAreaSeriesOptions[]) {
        const options: AgCartesianChartOptions = {
            padding: { top: 0, right: 0, bottom: 0, left: 0 },
            animation: { enabled: false },
            legend: { enabled: false },
            data: DATA,
            series,
            axes: stripAxes({
                x: { type: 'number' as const, nice: false },
                y: { type: 'number' as const, nice: false, min: 0, max: 100 },
            }),
        };
        chart = await createChart(options);
    }

    it('fills a peak between two gaps', async () => {
        await createAreaChart({ type: 'area', xKey: 'x', yKey: 'value' });
        expect(isPainted(ctx.snapshot(), 400, 300)).toBe(true);
    });

    it('draws the line of a peak between two gaps', async () => {
        await createAreaChart({ type: 'area', xKey: 'x', yKey: 'value', fillOpacity: 0, strokeWidth: 4 });
        expect(isPainted(ctx.snapshot(), 400, 120)).toBe(true);
    });

    it('stacks a peak between two gaps on the series below', async () => {
        await createAreaChart(
            { type: 'area', xKey: 'x', yKey: 'other', stacked: true },
            { type: 'area', xKey: 'x', yKey: 'value', stacked: true }
        );
        expect(isPainted(ctx.snapshot(), 400, 90)).toBe(true);
    });
});
