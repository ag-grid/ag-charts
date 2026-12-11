import {
    type AgCartesianSeriesOptions,
    type AgChartInstance,
    type AgChartOptions,
    type AgChartThemeName,
    AgCharts,
} from 'ag-charts-community';
import {
    IMAGE_SNAPSHOT_DEFAULTS,
    chartImageData,
    composeContactSheet,
    getSeriesOptions,
    prepareRealThemeTestOptions,
    setupMockConsole,
    setupSharedMockCanvas,
    waitForChartStability,
} from 'ag-charts-community-test';

import { LABEL_CONTRAST_CHECK } from './themeSheetLabelContrast';

/** One chart of the contact sheet. */
export interface ThemeSheetTile {
    name: string;
    seriesType: string;
    options: AgChartOptions;
}

/** A tile as rendered once in the theme, for the sheet and every check to share. */
export interface ThemeSheetRender {
    theme: AgChartThemeName;
    tile: ThemeSheetTile;
    chart: AgChartInstance;
    /** The chart's pixels as first rendered, before any check ran. */
    image: ImageData;
}

/** An assertion run on each tile it applies to, as its own test; it must leave the chart as it found it. */
export interface ThemeSheetCheck {
    name: string;
    applies?: (tile: ThemeSheetTile) => boolean;
    run(render: ThemeSheetRender): void | Promise<void>;
}

export const THEME_SHEET_CHECKS: ThemeSheetCheck[] = [LABEL_CONTRAST_CHECK];

/** What the theme resolves to, unlike the light test params that `prepareTestOptions` substitutes. */
export interface RealThemeExpectation {
    background: string;
    firstLineStroke: string;
}

// The data and series of the Opal docs example `opal-theme-series-types`, with labels on wherever the series has them.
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

function cartesianTile(seriesType: string, series: AgCartesianSeriesOptions[]): ThemeSheetTile {
    return { name: seriesType, seriesType, options: { data: QUARTERS, series } };
}

const eachCategory = <T>(build: (yKey: string, yName: string) => T): T[] =>
    CATEGORIES.map(({ key, name }) => build(key, name));

export const THEME_SHEET_TILES: readonly ThemeSheetTile[] = [
    cartesianTile(
        'bar',
        eachCategory((yKey, yName) => ({ type: 'bar', xKey: 'quarter', yKey, yName, label: { enabled: true } }))
    ),
    cartesianTile(
        'line',
        eachCategory((yKey, yName) => ({
            type: 'line',
            xKey: 'quarter',
            yKey,
            yName,
            marker: { enabled: true },
            label: { enabled: true },
        }))
    ),
    cartesianTile(
        'area',
        eachCategory((yKey, yName) => ({
            type: 'area',
            xKey: 'quarter',
            yKey,
            yName,
            stacked: true,
            label: { enabled: true },
        }))
    ),
    {
        name: 'donut',
        seriesType: 'donut',
        options: {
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
    },
    {
        name: 'treemap',
        seriesType: 'treemap',
        options: {
            data: CATEGORIES.map(({ key, name }) => ({
                label: name,
                children: QUARTERS.map((datum) => ({ label: datum.quarter, revenue: datum[key] })),
            })),
            series: [{ type: 'treemap', labelKey: 'label', secondaryLabelKey: 'revenue', sizeKey: 'revenue' }],
        },
    },
    {
        name: 'heatmap',
        seriesType: 'heatmap',
        options: {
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
    },
];

const TILE_WIDTH = 400;
const TILE_HEIGHT = 300;
const COLUMNS = 3;

/** The light test palette's first fill, which a theme that kept its real palette never resolves to. */
const TEST_PALETTE_FILL = '#f3622d';

const hex = (pixel: ArrayLike<number>) =>
    `#${Array.from(pixel, (channel) => channel.toString(16).padStart(2, '0'))
        .slice(0, 3)
        .join('')}`;

/**
 * Renders every tile once in the real `theme`, compares them as one contact-sheet image, then runs each check on the
 * same renders. Call it once per theme, from that theme's own test file.
 */
export function describeThemeContactSheet(
    theme: AgChartThemeName,
    expected: RealThemeExpectation,
    { tiles = THEME_SHEET_TILES, checks = THEME_SHEET_CHECKS } = {}
) {
    describe(`${theme} contact sheet`, () => {
        setupMockConsole();
        setupSharedMockCanvas({ width: TILE_WIDTH, height: TILE_HEIGHT });

        const renders: ThemeSheetRender[] = [];

        beforeAll(async () => {
            for (const tile of tiles) {
                const options = prepareRealThemeTestOptions({
                    ...tile.options,
                    theme,
                    title: { text: tile.name },
                    animation: { enabled: false },
                });
                // Bespoke: the size is set after preparation, and every chart lives for the whole `describe`.
                const chart = AgCharts.create({ ...options, width: TILE_WIDTH, height: TILE_HEIGHT });
                await waitForChartStability(chart);
                renders.push({ theme, tile, chart, image: chartImageData(chart) });
            }
        });

        afterAll(() => {
            for (const { chart } of renders.splice(0)) chart.destroy();
        });

        it('renders the real theme', () => {
            const render = (seriesType: string) => renders.find(({ tile }) => tile.seriesType === seriesType)!;

            const { stroke } = getSeriesOptions<{ stroke: string }>(render('line').chart, 0);
            expect(stroke).not.toBe(TEST_PALETTE_FILL);
            expect(stroke).toBe(expected.firstLineStroke);

            // A bar chart leaves its corner to the background, in every theme's layout.
            expect(hex(render('bar').image.data.subarray(0, 4))).toBe(expected.background);
        });

        it('contact sheet', () => {
            const sheet = composeContactSheet(
                renders.map(({ image }) => image),
                COLUMNS
            );
            expect(sheet).toMatchImageSnapshot(IMAGE_SNAPSHOT_DEFAULTS);
        });

        for (const check of checks) {
            for (const [index, tile] of tiles.entries()) {
                if (check.applies?.(tile) === false) continue;
                it(`${check.name}: ${tile.name}`, async () => {
                    await check.run(renders[index]);
                });
            }
        }
    });
}
