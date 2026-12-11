import { afterEach, describe, expect, it } from 'vitest';

import type { AgChartInstance, AgChartOptions } from 'ag-charts-community';
import {
    chartPixelAt,
    endHover,
    getSeriesSelectionNodes,
    hoverDatum,
    setupMockCanvas,
    setupMockConsole,
} from 'ag-charts-community-test';
import { Transformable } from 'ag-charts-core';
import type { Node } from 'ag-charts-core';

import { createEnterpriseChart } from '../test/utils';

const FILL = { fill: '#3366cc', fillOpacity: 0.45 };
const CATEGORIES = ['A', 'B', 'C'];

const CASES: { name: string; options: AgChartOptions }[] = [
    {
        name: 'range-bar',
        options: {
            data: CATEGORIES.map((x) => ({ x, low: 2, high: 8 })),
            series: [{ type: 'range-bar', xKey: 'x', yLowKey: 'low', yHighKey: 'high', ...FILL }],
        },
    },
    {
        name: 'waterfall',
        options: {
            data: CATEGORIES.map((x) => ({ x, y: 5 })),
            series: [{ type: 'waterfall', xKey: 'x', yKey: 'y', item: { positive: FILL } }],
        },
    },
    {
        // The median sits off the centre of the box, so the centre pixel is box fill.
        name: 'box-plot',
        options: {
            data: CATEGORIES.map((x) => ({ x, min: 1, q1: 2, median: 3, q3: 8, max: 9 })),
            series: [
                {
                    type: 'box-plot',
                    xKey: 'x',
                    minKey: 'min',
                    q1Key: 'q1',
                    medianKey: 'median',
                    q3Key: 'q3',
                    maxKey: 'max',
                    ...FILL,
                },
            ],
        },
    },
    {
        name: 'heatmap',
        options: {
            data: CATEGORIES.map((x) => ({ x, y: 'P', v: 1 })),
            series: [{ type: 'heatmap', xKey: 'x', yKey: 'y', colorKey: 'v', itemStyler: () => FILL }],
        },
    },
    {
        name: 'candlestick',
        options: {
            data: CATEGORIES.map((x) => ({ x, o: 3, h: 9, l: 1, c: 7 })),
            series: [
                {
                    type: 'candlestick',
                    xKey: 'x',
                    openKey: 'o',
                    highKey: 'h',
                    lowKey: 'l',
                    closeKey: 'c',
                    item: { up: FILL },
                },
            ],
        },
    },
];

describe('hovered item of a translucent series', () => {
    setupMockConsole();
    setupMockCanvas();

    let chart: AgChartInstance;

    afterEach(() => {
        chart?.destroy();
    });

    it.each(CASES)('is painted once, in its resting colour, on $name', async ({ options }) => {
        chart = await createEnterpriseChart({ ...options, legend: { enabled: false } });

        await hoverDatum(chart);
        const [hovered] = getSeriesSelectionNodes<Node>(chart, 'highlightSelection').filter((node) => node.visible);
        expect(hovered).toBeDefined();
        const { x, y, width, height } = Transformable.toCanvas(hovered);
        const centre = [x + width / 2, y + height / 2] as const;
        const hoveredPixel = chartPixelAt(chart, ...centre);

        await endHover(chart);
        const restingPixel = chartPixelAt(chart, ...centre);

        expect(restingPixel[3]).toBeGreaterThan(0);
        expect(restingPixel).not.toEqual([255, 255, 255, 255]);
        expect(hoveredPixel).toEqual(restingPixel);
    });
});
