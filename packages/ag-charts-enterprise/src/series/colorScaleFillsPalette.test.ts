import { afterEach, describe, expect, it } from 'vitest';

import type { AgChartInstance, AgChartOptions } from 'ag-charts-community';
import {
    compareImageSnapshot,
    getSeriesOptions,
    setupMockCanvas,
    setupMockConsole,
    waitForChartStability,
} from 'ag-charts-community-test';

import { createEnterpriseChart } from '../test/utils';
import { ukData } from './map-test/ukData';
import { ukRoadData } from './map-test/ukRoadData';
import ukRoadTopology from './map-test/ukRoadTopology.json';
import ukTopology from './map-test/ukTopology.json';

interface Case {
    type: string;
    /** The chart options bar the theme and the series' `colorScale`. */
    options: AgChartOptions;
    /** The series that carries the colour scale: a map marker series follows its background. */
    index: number;
}

const POINTS = [
    { x: 1, y: 2, size: 10, value: 1 },
    { x: 2, y: 5, size: 20, value: 4 },
    { x: 3, y: 3, size: 30, value: 7 },
    { x: 4, y: 6, size: 15, value: 10 },
];

const GRID = ['A', 'B', 'C'].flatMap((x, i) => ['P', 'Q', 'R'].map((y, j) => ({ x, y, value: 1 + i * 3 + j })));

const HIERARCHY = [
    {
        name: 'North',
        children: [
            { name: 'N1', size: 6, value: 1 },
            { name: 'N2', size: 4, value: 5 },
        ],
    },
    {
        name: 'South',
        children: [
            { name: 'S1', size: 5, value: 9 },
            { name: 'S2', size: 3, value: 3 },
        ],
    },
];

const CASES: Case[] = [
    {
        type: 'heatmap',
        index: 0,
        options: { data: GRID, series: [{ type: 'heatmap', xKey: 'x', yKey: 'y', colorKey: 'value' }] },
    },
    {
        type: 'scatter',
        index: 0,
        options: { data: POINTS, series: [{ type: 'scatter', xKey: 'x', yKey: 'y', colorKey: 'value' }] },
    },
    {
        type: 'bubble',
        index: 0,
        options: {
            data: POINTS,
            series: [{ type: 'bubble', xKey: 'x', yKey: 'y', sizeKey: 'size', colorKey: 'value' }],
        },
    },
    {
        type: 'sunburst',
        index: 0,
        options: {
            data: HIERARCHY,
            series: [{ type: 'sunburst', labelKey: 'name', sizeKey: 'size', colorKey: 'value' }],
        },
    },
    {
        type: 'treemap',
        index: 0,
        options: {
            data: HIERARCHY,
            series: [{ type: 'treemap', labelKey: 'name', sizeKey: 'size', colorKey: 'value' }],
        },
    },
    {
        type: 'map-shape',
        index: 0,
        options: {
            data: ukData,
            topology: ukTopology,
            series: [{ type: 'map-shape', idKey: 'name', colorKey: 'population' }],
        },
    },
    {
        type: 'map-line',
        index: 0,
        options: {
            data: ukRoadData,
            topology: ukRoadTopology,
            series: [{ type: 'map-line', idKey: 'name', colorKey: 'dailyVehicles' }],
        },
    },
    {
        type: 'map-marker',
        index: 1,
        options: {
            data: ukData,
            topology: ukTopology,
            series: [{ type: 'map-shape-background' }, { type: 'map-marker', idKey: 'name', colorKey: 'population' }],
        },
    },
];

/** Not the colours of any built-in theme, nor of `FILLS`, so that nothing can match them by chance. */
const COLOR_SCALE_FILLS = ['#ff00ff', '#00ffff', '#ffff00'];
const FILLS = ['blue', 'red'];
/** Polychroma's colour scale has two colours, not three; the accessible themes' middle colour is grey. */
const BASE_THEMES = ['ag-polychroma', 'ag-accessible'];
/** Shorter than the palette's, so that none of its elements can show through an element-wise merge. */
const SERIES_FILLS = ['#000000', '#ffffff'];

describe('palette.colorScaleFills', () => {
    setupMockConsole();
    const ctx = setupMockCanvas();

    let chart: AgChartInstance | undefined;
    afterEach(() => {
        chart?.destroy();
        chart = undefined;
    });

    /** Renders the chart of `testCase` and returns the colours that its colour scale resolved to. */
    const render = async (
        { options, index }: Case,
        {
            palette,
            colorScaleFills,
            baseTheme,
        }: { palette?: object; colorScaleFills?: string[]; baseTheme?: string } = {}
    ) => {
        chart?.destroy();
        const series = (options.series as object[]).map((s, i) =>
            i === index && colorScaleFills
                ? { ...s, colorScale: { fills: colorScaleFills.map((color) => ({ color })) } }
                : s
        );
        chart = await createEnterpriseChart({
            ...options,
            series,
            theme: { baseTheme, palette },
            width: 600,
            height: 400,
            animation: { enabled: false },
        } as AgChartOptions);
        await waitForChartStability(chart);

        const { colorScale } = getSeriesOptions<{ colorScale: { fills: { color: string }[] } }>(chart, index);
        return colorScale.fills.map(({ color }) => color);
    };

    it.each(CASES)('$type takes its colour scale from the palette, not from palette.fills', async (testCase) => {
        // `palette.colorScaleFills` sets it, whatever `palette.fills` is. The mock canvas follows the first chart of a
        // test, so this is the one to snapshot.
        expect(await render(testCase, { palette: { fills: FILLS, colorScaleFills: COLOR_SCALE_FILLS } })).toEqual(
            COLOR_SCALE_FILLS
        );
        await compareImageSnapshot(chart!, ctx);

        // A custom `palette.fills` alone leaves the colour scale at the theme's default. Only Heatmap and the Map series
        // derived their scale from it before, so this guards those four; the rest never did.
        const theme = await render(testCase);
        expect(theme).toHaveLength(3);
        expect(theme).not.toEqual(COLOR_SCALE_FILLS);
        expect(await render(testCase, { palette: { fills: FILLS } })).toEqual(theme);

        // The default is the base theme's own, whatever its number of colours or their order.
        for (const baseTheme of BASE_THEMES) {
            const base = await render(testCase, { baseTheme });
            expect(base).not.toEqual(theme);
            expect(await render(testCase, { baseTheme, palette: { fills: FILLS } })).toEqual(base);
        }

        // A series' own `colorScale.fills` replaces the palette's outright.
        expect(
            await render(testCase, { palette: { colorScaleFills: COLOR_SCALE_FILLS }, colorScaleFills: SERIES_FILLS })
        ).toEqual(SERIES_FILLS);
    });
});
