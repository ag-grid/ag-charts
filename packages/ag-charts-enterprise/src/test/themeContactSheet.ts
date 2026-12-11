import {
    type AgCartesianSeriesOptions,
    type AgChartInstance,
    type AgChartOptions,
    type AgChartThemeName,
    AgCharts,
    type AgGaugeOptions,
} from 'ag-charts-community';
import {
    COMMUNITY_SERIES_FIXTURES,
    IMAGE_SNAPSHOT_DEFAULTS,
    chartImageData,
    composeContactSheet,
    getSeriesOptions,
    prepareRealThemeTestOptions,
    setupMockConsole,
    setupSharedMockCanvas,
    waitForChartStability,
} from 'ag-charts-community-test';
import { ModuleRegistry, ModuleType } from 'ag-charts-core';

import { ENTERPRISE_SERIES_FIXTURES } from './conformance/enterpriseSeriesFixtures';

/** One chart of the contact sheet. */
export type ThemeSheetTile = {
    /** Stable: checks key their exemptions by it. */
    name: string;
    seriesType: string;
} & ({ kind: 'chart'; options: AgChartOptions } | { kind: 'gauge'; options: AgGaugeOptions });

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

export const THEME_SHEET_CHECKS: ThemeSheetCheck[] = [];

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
    return { name: seriesType, seriesType, kind: 'chart', options: { data: QUARTERS, series } };
}

const eachCategory = <T>(build: (yKey: string, yName: string) => T): T[] =>
    CATEGORIES.map(({ key, name }) => build(key, name));

const OPAL_EXAMPLE_TILES: readonly ThemeSheetTile[] = [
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
        kind: 'chart',
        options: {
            // No legend, so the ring at 400x300 is thick enough for Opal's boxed sector labels to fit and draw.
            legend: { enabled: false },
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
        kind: 'chart',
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
        kind: 'chart',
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

const OPAL_EXAMPLE_TYPES = new Set(OPAL_EXAMPLE_TILES.map(({ seriesType }) => seriesType));

/** A tile for every other series type, from its conformance fixture, with its labels on where it draws any. */
// The chord tile draws no labels: at tile size their inset leaves too little radius, so the series drops them.
const FIXTURE_TILES: ThemeSheetTile[] = Object.values({ ...COMMUNITY_SERIES_FIXTURES, ...ENTERPRISE_SERIES_FIXTURES })
    .filter(({ seriesType }) => !OPAL_EXAMPLE_TYPES.has(seriesType))
    .sort((a, b) => a.seriesType.localeCompare(b.seriesType))
    .map((fixture) => {
        const { seriesType } = fixture;
        return fixture.kind === 'gauge'
            ? { name: seriesType, seriesType, kind: 'gauge', options: fixture.labels ?? fixture.options }
            : { name: seriesType, seriesType, kind: 'chart', options: fixture.labels ?? fixture.options };
    });

export const THEME_SHEET_TILES: readonly ThemeSheetTile[] = [...OPAL_EXAMPLE_TILES, ...FIXTURE_TILES];

const TILE_WIDTH = 400;
const TILE_HEIGHT = 300;
const COLUMNS = 6;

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
                const overrides = { theme, title: { text: tile.name }, animation: { enabled: false } };
                const size = { width: TILE_WIDTH, height: TILE_HEIGHT };
                // Bespoke: gauges need `createGauge`, the size is set after preparation, and every chart lives for
                // the whole `describe`.
                const chart =
                    tile.kind === 'gauge'
                        ? AgCharts.createGauge({
                              ...prepareRealThemeTestOptions({ ...tile.options, ...overrides }),
                              ...size,
                          })
                        : AgCharts.create({
                              ...prepareRealThemeTestOptions({ ...tile.options, ...overrides }),
                              ...size,
                          });
                await waitForChartStability(chart);
                renders.push({ theme, tile, chart, image: chartImageData(chart) });
            }
        });

        afterAll(() => {
            for (const { chart } of renders.splice(0)) chart.destroy();
        });

        it('has a tile for every registered series type', () => {
            const byName = (a: string, b: string) => a.localeCompare(b);
            const registered = [...ModuleRegistry.listModulesByType(ModuleType.Series)].map(({ name }) => name);
            expect(tiles.map(({ seriesType }) => seriesType).toSorted(byName)).toEqual(registered.toSorted(byName));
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
