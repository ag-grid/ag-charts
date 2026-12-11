import { Canvas } from 'skia-canvas';
import { afterEach, describe, expect, it } from 'vitest';

import type { AgChartInstance, AgChartOptions, AgChartThemeName } from 'ag-charts-community';
import { AgCharts } from 'ag-charts-community';
import {
    CANVAS_TO_BUFFER_DEFAULTS,
    IMAGE_SNAPSHOT_DEFAULTS,
    getSeriesOptions,
    prepareRealThemeTestOptions,
    setupMockCanvas,
    setupMockConsole,
    waitForChartStability,
} from 'ag-charts-community-test';

import { setupEnterpriseModules } from './setup';

setupEnterpriseModules();

// The data and series of the Opal docs example `opal-theme-series-types`, one tile per series type it switches between.
const QUARTERS = [
    { quarter: "Q1'18", mac: 16, ipad: 14, wearables: 12, services: 20 },
    { quarter: "Q2'18", mac: 20, ipad: 14, wearables: 12, services: 30 },
    { quarter: "Q3'18", mac: 20, ipad: 18, wearables: 14, services: 36 },
    { quarter: "Q4'18", mac: 24, ipad: 14, wearables: 14, services: 36 },
];
const CATEGORIES = [
    { key: 'mac', name: 'Mac' },
    { key: 'ipad', name: 'iPad' },
    { key: 'wearables', name: 'Wearables' },
    { key: 'services', name: 'Services' },
] as const;

const cartesian = (type: 'bar' | 'line' | 'area', extra: object): AgChartOptions => ({
    data: QUARTERS,
    series: CATEGORIES.map(({ key, name }) => ({ type, xKey: 'quarter', yKey: key, yName: name, ...extra })) as any,
});

const TILES: Record<string, AgChartOptions> = {
    bar: cartesian('bar', { label: { enabled: true } }),
    line: cartesian('line', { marker: { enabled: true } }),
    area: cartesian('area', { stacked: true }),
    donut: {
        data: CATEGORIES.map(({ key, name }) => ({ category: name, revenue: QUARTERS[3][key] })),
        series: [
            {
                type: 'donut',
                angleKey: 'revenue',
                calloutLabelKey: 'category',
                sectorLabelKey: 'revenue',
                legendItemKey: 'category',
                innerRadiusRatio: 0.5,
            },
        ],
    },
    treemap: {
        data: CATEGORIES.map(({ key, name }) => ({
            label: name,
            children: QUARTERS.map((datum) => ({ label: datum.quarter, revenue: datum[key] })),
        })),
        series: [{ type: 'treemap', labelKey: 'label', secondaryLabelKey: 'revenue', sizeKey: 'revenue' }],
    },
    heatmap: {
        data: QUARTERS.flatMap((datum) =>
            CATEGORIES.map(({ key, name }) => ({ quarter: datum.quarter, category: name, revenue: datum[key] }))
        ),
        series: [
            {
                type: 'heatmap',
                xKey: 'quarter',
                yKey: 'category',
                colorKey: 'revenue',
                colorName: 'Revenue',
                label: { enabled: true },
            },
        ],
    },
};

const TILE_WIDTH = 400;
const TILE_HEIGHT = 300;
const COLUMNS = 3;
const ROWS = Math.ceil(Object.keys(TILES).length / COLUMNS);

/** The light test palette's first fill, which a theme that kept its real palette never resolves to. */
const TEST_PALETTE_FILL = '#f3622d';

const THEMES = {
    'ag-default': { background: '#ffffff', lineStroke: '#5090dc' },
    'ag-default-dark': { background: '#192232', lineStroke: '#5090dc' },
    'ag-opal': { background: '#ffffff', lineStroke: '#346cae' },
    'ag-opal-dark': { background: '#000000', lineStroke: '#7acdff' },
} satisfies Partial<Record<AgChartThemeName, { background: string; lineStroke: string }>>;

const hex = (pixel: ArrayLike<number>) =>
    `#${Array.from(pixel, (channel) => channel.toString(16).padStart(2, '0'))
        .slice(0, 3)
        .join('')}`;

describe('theme contact sheet', () => {
    setupMockConsole();
    const canvas = setupMockCanvas({ width: TILE_WIDTH, height: TILE_HEIGHT });

    let chart: AgChartInstance | undefined;
    afterEach(() => {
        chart?.destroy();
        chart = undefined;
    });

    const tileOptions = (theme: AgChartThemeName, type: string): AgChartOptions => {
        const options = prepareRealThemeTestOptions({
            ...TILES[type],
            theme,
            title: { text: type },
            animation: { enabled: false },
        });
        return { ...options, width: TILE_WIDTH, height: TILE_HEIGHT };
    };

    it.each(Object.keys(THEMES) as Array<keyof typeof THEMES>)('%s', async (theme) => {
        const expected = THEMES[theme];
        const sheet = new Canvas(TILE_WIDTH * COLUMNS, TILE_HEIGHT * ROWS);
        const sheetContext = sheet.getContext('2d');
        let lineStroke: string | undefined;

        for (const [index, type] of Object.keys(TILES).entries()) {
            // Bespoke: the tiles are one chart updated through each series type, as the docs example's buttons do,
            // because the mock canvas captures only the first chart of a test; and the size is set after preparation.
            if (chart == null) {
                chart = AgCharts.create(tileOptions(theme, type));
            } else {
                await chart.update(tileOptions(theme, type));
            }
            await waitForChartStability(chart);

            expect(hex(canvas.snapshot().data.subarray(0, 4))).toBe(expected.background);
            sheetContext.drawImage(
                canvas.nodeCanvas,
                (index % COLUMNS) * TILE_WIDTH,
                Math.floor(index / COLUMNS) * TILE_HEIGHT
            );

            if (type === 'line') lineStroke = getSeriesOptions<{ stroke: string }>(chart, 0).stroke;
        }

        expect(lineStroke).not.toBe(TEST_PALETTE_FILL);
        expect(lineStroke).toBe(expected.lineStroke);

        expect(sheet.toBufferSync('png', CANVAS_TO_BUFFER_DEFAULTS)).toMatchImageSnapshot(IMAGE_SNAPSHOT_DEFAULTS);
    });
});
