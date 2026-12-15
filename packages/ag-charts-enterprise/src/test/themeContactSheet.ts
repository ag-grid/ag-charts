import { dirname, join } from 'node:path';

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
    differingContactSheetCells,
    getAxisLabelFills,
    getSeriesOptions,
    prepareRealThemeTestOptions,
    setupMockConsole,
    setupSharedMockCanvas,
    themes,
    waitForChartStability,
} from 'ag-charts-community-test';
import { ModuleRegistry, ModuleType } from 'ag-charts-core';

import { ENTERPRISE_SERIES_FIXTURES } from './conformance/enterpriseSeriesFixtures';
import { LABEL_CONTRAST_CHECK } from './themeSheetLabelContrast';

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

export const THEME_SHEET_CHECKS: ThemeSheetCheck[] = [LABEL_CONTRAST_CHECK];

/** What the theme resolves to, unlike the light test params that `prepareTestOptions` substitutes. */
export interface RealThemeExpectation {
    background: string;
    firstLineStroke: string;
    axisLabelColor: string;
}

/** The themes with a sheet: the ag-default and Opal families, where most theme-only differences live. */
const SHEET_THEMES = {
    'ag-default': { background: '#ffffff', firstLineStroke: '#5090dc', axisLabelColor: '#181d1f' },
    'ag-default-dark': { background: '#192232', firstLineStroke: '#5090dc', axisLabelColor: '#fff' },
    'ag-opal': { background: '#ffffff', firstLineStroke: '#346cae', axisLabelColor: '#333333' },
    'ag-opal-dark': { background: '#000000', firstLineStroke: '#7acdff', axisLabelColor: '#b3b3b3' },
    'ag-opal-financial-dark': { background: '#000000', firstLineStroke: '#7acdff', axisLabelColor: '#b3b3b3' },
} satisfies Partial<Record<AgChartThemeName, RealThemeExpectation>>;

export type SheetThemeName = keyof typeof SHEET_THEMES;

const PALETTE_VARIATION = 'a palette variation on ag-default, whose sheets show the shared layout';

/** Why each other theme has no sheet, so a new theme has to be classified one way or the other. */
const THEMES_WITHOUT_SHEETS = {
    'ag-sheets': PALETTE_VARIATION,
    'ag-sheets-dark': PALETTE_VARIATION,
    'ag-polychroma': PALETTE_VARIATION,
    'ag-polychroma-dark': PALETTE_VARIATION,
    'ag-vivid': PALETTE_VARIATION,
    'ag-vivid-dark': PALETTE_VARIATION,
    'ag-material': PALETTE_VARIATION,
    'ag-material-dark': PALETTE_VARIATION,
    'ag-financial': "the financial layout of ag-default, outside the sheets' scope",
    'ag-financial-dark': "the financial layout of ag-default-dark, outside the sheets' scope",
    'ag-opal-financial': 'the light variant of ag-opal-financial-dark, which has a sheet',
} satisfies Partial<Record<AgChartThemeName, string>>;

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

/** The fixture tiles' place on the sheet; append a new series type at the end, so existing tiles keep theirs. */
const FIXTURE_TILE_ORDER = [
    'box-plot',
    'bubble',
    'candlestick',
    'chord',
    'cone-funnel',
    'funnel',
    'histogram',
    'hlc',
    'linear-gauge',
    'map-line',
    'map-line-background',
    'map-marker',
    'map-shape',
    'map-shape-background',
    'nightingale',
    'ohlc',
    'organization',
    'pie',
    'pyramid',
    'radar-area',
    'radar-line',
    'radial-bar',
    'radial-column',
    'radial-gauge',
    'range-area',
    'range-bar',
    'sankey',
    'scatter',
    'sunburst',
    'waterfall',
];

const byName = (a: string, b: string) => a.localeCompare(b);

const tilePlace = (seriesType: string) => FIXTURE_TILE_ORDER.indexOf(seriesType);

/** Chart options a fixture needs at tile size for its labels to draw. */
const TILE_CHART_OPTIONS: Partial<Record<string, AgChartOptions>> = {
    // Room for the pie's sector labels to fit, in every theme's font.
    pie: { footnote: { enabled: false }, padding: { top: 10, right: 10, bottom: 10, left: 10 } },
};

function withTileOptions(options: AgChartOptions, tileOptions: AgChartOptions | undefined): AgChartOptions {
    return tileOptions ? ({ ...options, ...tileOptions } as AgChartOptions) : options;
}

/** A tile for every other series type, from its conformance fixture, with its labels on where it draws any. */
// The chord tile draws no labels: at tile size their inset leaves too little radius, so the series drops them.
const FIXTURE_TILES: ThemeSheetTile[] = Object.values({ ...COMMUNITY_SERIES_FIXTURES, ...ENTERPRISE_SERIES_FIXTURES })
    .filter(({ seriesType }) => !OPAL_EXAMPLE_TYPES.has(seriesType))
    .sort((a, b) => tilePlace(a.seriesType) - tilePlace(b.seriesType))
    .map((fixture) => {
        const { seriesType } = fixture;
        return fixture.kind === 'gauge'
            ? { name: seriesType, seriesType, kind: 'gauge', options: fixture.labels ?? fixture.options }
            : {
                  name: seriesType,
                  seriesType,
                  kind: 'chart',
                  options: withTileOptions(fixture.labels ?? fixture.options, TILE_CHART_OPTIONS[seriesType]),
              };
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

// Exact pixels: a palette colour moved a few steps stays under the default per-pixel colour threshold, and a change
// confined to text or stroke edges is otherwise skipped as antialiasing.
const SHEET_SNAPSHOT_OPTIONS = { ...IMAGE_SNAPSHOT_DEFAULTS, customDiffConfig: { threshold: 0, includeAA: true } };

/**
 * Renders every tile once in the real `theme`, compares them as one contact-sheet image, then runs each check on the
 * same renders. Call it once per theme, from that theme's own test file.
 */
export function describeThemeContactSheet(
    theme: SheetThemeName,
    { tiles = THEME_SHEET_TILES, checks = THEME_SHEET_CHECKS } = {}
) {
    const expected: RealThemeExpectation = SHEET_THEMES[theme];
    const snapshotIdentifier = `${theme}-contact-sheet`;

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
            const registered = [...ModuleRegistry.listModulesByType(ModuleType.Series)].map(({ name }) => name);
            expect(tiles.map(({ seriesType }) => seriesType).toSorted(byName)).toEqual(registered.toSorted(byName));
        });

        it('gives every series type a fixed place on the sheet', () => {
            const unplaced = tiles
                .map(({ seriesType }) => seriesType)
                .filter(
                    (seriesType) => !OPAL_EXAMPLE_TYPES.has(seriesType) && !FIXTURE_TILE_ORDER.includes(seriesType)
                );
            expect(unplaced).toEqual([]);
        });

        it('classifies every theme as on a sheet or not', () => {
            const classified = { ...SHEET_THEMES, ...THEMES_WITHOUT_SHEETS } satisfies Record<
                AgChartThemeName,
                unknown
            >;
            const registered = Object.keys(themes);
            const onBoth = Object.keys(SHEET_THEMES).filter((name) => name in THEMES_WITHOUT_SHEETS);
            expect(onBoth).toEqual([]);
            expect(Object.keys(classified).toSorted(byName)).toEqual(registered.toSorted(byName));
        });

        it('renders the real theme', () => {
            const render = (seriesType: string) => renders.find(({ tile }) => tile.seriesType === seriesType)!;

            const { stroke } = getSeriesOptions<{ stroke: string }>(render('line').chart, 0);
            expect(stroke).not.toBe(TEST_PALETTE_FILL);
            expect(stroke).toBe(expected.firstLineStroke);

            // A bar chart leaves its corner to the background, in every theme's layout.
            expect(hex(render('bar').image.data.subarray(0, 4))).toBe(expected.background);

            const axisLabelFills = getAxisLabelFills(render('bar').chart, 'left');
            expect(axisLabelFills.length).toBeGreaterThan(0);
            expect(new Set(axisLabelFills)).toEqual(new Set([expected.axisLabelColor]));
        });

        it('contact sheet', async () => {
            const images = renders.map(({ image }) => image);
            try {
                expect(composeContactSheet(images, COLUMNS)).toMatchImageSnapshot({
                    ...SHEET_SNAPSHOT_OPTIONS,
                    customSnapshotIdentifier: snapshotIdentifier,
                });
            } catch (error) {
                const stored = join(
                    dirname(expect.getState().testPath!),
                    '__image_snapshots__',
                    `${snapshotIdentifier}.png`
                );
                const differing = await differingContactSheetCells(images, COLUMNS, stored);
                const names = differing.map((index) => renders[index].tile.name).join(', ');
                throw new Error(`Tiles that differ: ${names}\n${String(error)}`, { cause: error });
            }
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
