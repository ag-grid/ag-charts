import { afterEach, describe, expect, it } from 'vitest';

import type { AgChartInstance, AgChartOptions } from 'ag-charts-community';
import {
    chartPixelAt,
    endHover,
    getActiveHighlight,
    getSeriesSelectionNodes,
    hoverAction,
    hoverDatum,
    setupMockCanvas,
    setupMockConsole,
} from 'ag-charts-community-test';
import { Transformable } from 'ag-charts-core';
import type { Node } from 'ag-charts-core';

import { createEnterpriseChart } from '../test/utils';

const FILL = { fill: '#3366cc', fillOpacity: 0.45 };
const FILLS = { fills: ['#3366cc'], fillOpacity: 0.45 };
const CATEGORIES = ['A', 'B', 'C'];
const STAGES = ['A', 'B', 'C', 'D'].map((c) => ({ c, v: 10 }));
const FLOWS = [
    { f: 'A', t: 'X', s: 10 },
    { f: 'B', t: 'X', s: 10 },
    { f: 'A', t: 'Y', s: 10 },
    { f: 'B', t: 'Y', s: 10 },
];

/** `at` is a canvas point inside an item, hovered by the pointer; without it the first datum is hovered. */
const CASES: { name: string; options: AgChartOptions; at?: [number, number] }[] = [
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
    {
        name: 'ohlc',
        options: {
            data: CATEGORIES.map((x) => ({ x, o: 3, h: 9, l: 1, c: 7 })),
            series: [
                {
                    type: 'ohlc',
                    xKey: 'x',
                    openKey: 'o',
                    highKey: 'h',
                    lowKey: 'l',
                    closeKey: 'c',
                    item: { up: { stroke: '#3366cc', strokeOpacity: 0.45, strokeWidth: 8 } },
                },
            ],
        },
    },
    {
        name: 'histogram',
        at: [200, 200],
        options: {
            data: [1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8].map((x) => ({ x })),
            series: [{ type: 'histogram', xKey: 'x', ...FILL }],
        },
    },
    {
        name: 'funnel',
        at: [150, 55],
        options: { data: STAGES, series: [{ type: 'funnel', stageKey: 'c', valueKey: 'v', ...FILLS }] },
    },
    {
        name: 'pyramid',
        at: [410, 130],
        options: { data: STAGES, series: [{ type: 'pyramid', stageKey: 'c', valueKey: 'v', ...FILLS }] },
    },
    {
        name: 'radial-bar',
        at: [475, 300],
        options: { data: STAGES, series: [{ type: 'radial-bar', angleKey: 'v', radiusKey: 'c', ...FILL }] },
    },
    {
        name: 'radial-column',
        at: [450, 112],
        options: { data: STAGES, series: [{ type: 'radial-column', angleKey: 'c', radiusKey: 'v', ...FILL }] },
    },
    {
        name: 'nightingale',
        at: [320, 190],
        options: { data: STAGES, series: [{ type: 'nightingale', angleKey: 'c', radiusKey: 'v', ...FILL }] },
    },
    {
        name: 'sunburst',
        at: [377, 154],
        options: {
            data: [{ c: 'root', children: STAGES }],
            series: [{ type: 'sunburst', labelKey: 'c', sizeKey: 'v', ...FILLS }],
        },
    },
    {
        // The leaf lies over its translucent group, which must still show through it.
        name: 'treemap',
        at: [150, 150],
        options: {
            data: [
                {
                    c: 'g',
                    children: [
                        { c: 'a', v: 3 },
                        { c: 'b', v: 2 },
                    ],
                },
            ],
            series: [
                {
                    type: 'treemap',
                    labelKey: 'c',
                    sizeKey: 'v',
                    fills: FILLS.fills,
                    tile: { fillOpacity: 0.45 },
                    group: { fill: '#cc3333', fillOpacity: 0.45 },
                },
            ],
        },
    },
    {
        // The header of the group, which is also drawn beneath its leaves.
        name: 'treemap group',
        at: [150, 30],
        options: {
            data: [
                {
                    c: 'g',
                    children: [
                        { c: 'a', v: 3 },
                        { c: 'b', v: 2 },
                    ],
                },
            ],
            series: [
                {
                    type: 'treemap',
                    labelKey: 'c',
                    sizeKey: 'v',
                    fills: FILLS.fills,
                    tile: { fillOpacity: 0.45 },
                    group: { fill: '#cc3333', fillOpacity: 0.45 },
                },
            ],
        },
    },
    {
        name: 'sankey',
        at: [43, 110],
        options: {
            data: FLOWS,
            series: [
                {
                    type: 'sankey',
                    fromKey: 'f',
                    toKey: 't',
                    sizeKey: 's',
                    fills: FILLS.fills,
                    node: { fillOpacity: 0.45 },
                    link: { fillOpacity: 0.45 },
                },
            ],
        },
    },
    {
        name: 'chord',
        at: [560, 300],
        options: {
            data: FLOWS,
            series: [
                {
                    type: 'chord',
                    fromKey: 'f',
                    toKey: 't',
                    sizeKey: 's',
                    fills: FILLS.fills,
                    node: { fillOpacity: 0.45 },
                    link: { fillOpacity: 0.45 },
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

    it.each(CASES)('is painted once, in its resting colour, on $name', async ({ options, at }) => {
        chart = await createEnterpriseChart({ ...options, legend: { enabled: false } });

        let centre: readonly [number, number];
        let hoveredPixel: number[];
        let restingPixel: number[];
        if (at) {
            centre = at;
            restingPixel = chartPixelAt(chart, ...centre);
            await hoverAction(...at)(chart);
            expect(getActiveHighlight(chart) != null).toBe(true);
            hoveredPixel = chartPixelAt(chart, ...centre);
        } else {
            await hoverDatum(chart);
            const [hovered] = getSeriesSelectionNodes<Node>(chart, 'highlightSelection').filter((node) => node.visible);
            expect(hovered).toBeDefined();
            const { x, y, width, height } = Transformable.toCanvas(hovered);
            centre = [x + width / 2, y + height / 2];
            hoveredPixel = chartPixelAt(chart, ...centre);
            await endHover(chart);
            restingPixel = chartPixelAt(chart, ...centre);
        }

        expect(restingPixel[3]).toBeGreaterThan(0);
        expect(restingPixel).not.toEqual([255, 255, 255, 255]);
        expect(hoveredPixel).toEqual(restingPixel);
    });
});
