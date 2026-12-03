import type { Mock } from 'vitest';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { ModuleRegistry, type PresetModuleDefinition } from 'ag-charts-core';
import type {
    AgBarSeriesOptions,
    AgChartInstance,
    AgChartOptions,
    AgChartTheme,
    AgChartThemeName,
    AgChartThemePalette,
    AgColorType,
    AgCssColorOrRef,
} from 'ag-charts-types';

import { AgCharts } from '../../api/agCharts';
import { VERSION } from '../../version';
import { sanitizeThemeModules } from '../factory/processModuleOptions';
import { getSeriesOptions, setAgChartsDebug } from '../test/seriesAccessors';
import {
    deproxy,
    expectWarningsCalls,
    prepareTestOptions,
    setupMockCanvas,
    setupMockConsole,
    waitForChartStability,
} from '../test/utils';
import type { ChartTheme } from '../themes/chartTheme';
import { __clearChartThemeCacheForTests, getChartTheme, themes } from './themes';

describe('themes.ts', () => {
    describe('theme validation', () => {
        setupMockConsole();
        setupMockCanvas();

        const getPalette = (themeName: AgChartThemeName): AgChartThemePalette | undefined => {
            const ctr = themes[themeName];
            if (ctr !== undefined) {
                return ctr().palette;
            }
        };

        const getActualPalette = (chart: AgChartInstance) => {
            let result = undefined;
            for (const series of deproxy(chart).chartOptions.processedOptions.series ?? []) {
                result ??= { fills: [] as AgColorType[], strokes: [] as AgCssColorOrRef[] };

                expect(series.type).toEqual('bar');
                const barseries = series as AgBarSeriesOptions;
                if (barseries.fill !== undefined) {
                    result.fills.push(barseries.fill);
                }
                if (barseries.stroke !== undefined) {
                    result.strokes.push(barseries.stroke);
                }
            }
            return result;
        };

        const opts: AgChartOptions = {
            ...prepareTestOptions({}),
            data: [
                {
                    n: 'A',
                    v0: 4.2,
                    v1: 5.6,
                    v2: 8.6,
                    v3: 8.1,
                    v4: 6.4,
                    v5: 1.3,
                    v6: 6.4,
                    v7: 1.3,
                    v8: 2.2,
                    v9: 8.7,
                },
                {
                    n: 'B',
                    v0: 1.8,
                    v1: 7.1,
                    v2: 8.4,
                    v3: 1.3,
                    v4: 6.8,
                    v5: 5.5,
                    v6: 2.7,
                    v7: 4.8,
                    v8: 4.8,
                    v9: 5.2,
                },
                {
                    n: 'C',
                    v0: 7.1,
                    v1: 7.4,
                    v2: 1.9,
                    v3: 9.8,
                    v4: 1.3,
                    v5: 4.4,
                    v6: 8.3,
                    v7: 9.5,
                    v8: 1.3,
                    v9: 0.9,
                },
                {
                    n: 'D',
                    v0: 3.5,
                    v1: 9.2,
                    v2: 4.2,
                    v3: 2.5,
                    v4: 6.3,
                    v5: 4.4,
                    v6: 5.9,
                    v7: 2.2,
                    v8: 6.8,
                    v9: 0.1,
                },
                { n: 'E', v0: 9, v1: 2.8, v2: 1.9, v3: 7.4, v4: 5.9, v5: 8.1, v6: 0.6, v7: 7.6, v8: 3, v9: 3.4 },
            ],
            series: [
                { type: 'bar', xKey: 'n', yKey: 'v0', stacked: true },
                { type: 'bar', xKey: 'n', yKey: 'v1', stacked: true },
                { type: 'bar', xKey: 'n', yKey: 'v2', stacked: true },
                { type: 'bar', xKey: 'n', yKey: 'v3', stacked: true },
                { type: 'bar', xKey: 'n', yKey: 'v4', stacked: true },
                { type: 'bar', xKey: 'n', yKey: 'v5', stacked: true },
                { type: 'bar', xKey: 'n', yKey: 'v6', stacked: true },
                { type: 'bar', xKey: 'n', yKey: 'v7', stacked: true },
                { type: 'bar', xKey: 'n', yKey: 'v8', stacked: true },
                { type: 'bar', xKey: 'n', yKey: 'v9', stacked: true },
            ],
        };

        // Bespoke: each chart sets `theme` after preparation (some invalid on purpose) and asserts the warnings it raises,
        // which `createChart` would hide by re-preparing the theme.
        it('should show 1 warning for invalid theme type', async () => {
            const chart = AgCharts.create({
                ...opts,
                theme: true as unknown as AgChartTheme,
            });
            await waitForChartStability(chart);

            expectWarningsCalls().toMatchInlineSnapshot(`
[
  [
    "AG Charts - Option \`theme\` cannot be set to \`true\`; expecting a keyword such as 'ag-default', 'ag-default-dark', 'ag-sheets', 'ag-sheets-dark', 'ag-polychroma', 'ag-polychroma-dark', 'ag-vivid', 'ag-vivid-dark', 'ag-material', 'ag-material-dark', 'ag-financial', 'ag-financial-dark', 'ag-opal', 'ag-opal-dark', 'ag-opal-financial' or 'ag-opal-financial-dark' or an object, ignoring.",
  ],
]
`);
        });

        it('missing strokes', async () => {
            const chart = AgCharts.create({
                ...opts,
                theme: {
                    baseTheme: 'ag-default-dark',
                    palette: {
                        fills: ['#5C2983', '#0076C5', '#21B372', '#FDDE02', '#F76700', '#D30018'],
                    },
                },
            });
            await waitForChartStability(chart);

            expect(getActualPalette(chart)?.strokes).toEqual(getPalette('ag-default-dark')?.strokes);
        });

        it('missing fills', async () => {
            const chart = AgCharts.create({
                ...opts,
                theme: {
                    baseTheme: 'ag-default-dark',
                    palette: {
                        strokes: ['black'],
                    },
                },
            });
            await waitForChartStability(chart);

            expect(getActualPalette(chart)?.fills).toEqual(getPalette('ag-default-dark')?.fills);
        });

        it('should show 3 warnings for invalid types', async () => {
            const chart = AgCharts.create({
                ...opts,
                theme: {
                    baseTheme: Number.NaN,
                    palette: 'foobar',
                    overrides: true,
                } as unknown as AgChartTheme,
            });
            await waitForChartStability(chart);

            expectWarningsCalls().toMatchInlineSnapshot(`
[
  [
    "AG Charts - Option \`theme.baseTheme\` cannot be set to \`NaN\`; expecting a string or an object, ignoring.",
  ],
  [
    "AG Charts - Option \`theme.overrides\` cannot be set to \`true\`; expecting an object, ignoring.",
  ],
  [
    "AG Charts - Option \`theme.palette\` cannot be set to \`"foobar"\`; expecting an object, ignoring.",
  ],
]
`);
        });

        it('keeps an unregistered module key known without validating its contents', async () => {
            const chart = AgCharts.create({
                ...opts,
                theme: { overrides: { common: { navigator: { height: 'tall' } } } } as unknown as AgChartTheme,
            });
            await waitForChartStability(chart);

            expectWarningsCalls().toEqual([]);
        });

        it('checks an unregistered contribution against its theme shape', async () => {
            const chart = AgCharts.create({
                ...opts,
                theme: { overrides: { bar: { seriesArea: { backgroundRegions: { fill: 'tomato' } } } } },
            });
            await waitForChartStability(chart);

            expectWarningsCalls().toEqual([]);
        });

        it('checks the shape of an unregistered module key', async () => {
            const chart = AgCharts.create({
                ...opts,
                theme: { overrides: { common: { navigator: 5, notAnOption: 1 } } } as unknown as AgChartTheme,
            });
            await waitForChartStability(chart);

            expectWarningsCalls().toEqual([
                [expect.stringContaining('`theme.overrides.common.navigator` cannot be set to `5`')],
                [expect.stringContaining('Unknown option `theme.overrides.common.notAnOption`')],
            ]);
        });

        it('should show 2 warnings for invalid types - palette', async () => {
            const chart = AgCharts.create({
                ...opts,
                theme: {
                    baseTheme: 'ag-default-dark',
                    palette: {
                        fills: 'red',
                        strokes: 'black',
                    } as unknown as AgChartThemePalette,
                },
            });
            await waitForChartStability(chart);

            expectWarningsCalls().toMatchInlineSnapshot(`
              [
                [
                  "AG Charts - Option \`theme.palette.fills\` cannot be set to \`"red"\`; expecting a supported color string (hex, rgb(), hsl(), oklch() or a CSS color name) or a color object array, ignoring.",
                ],
                [
                  "AG Charts - Option \`theme.palette.strokes\` cannot be set to \`"black"\`; expecting a supported color string (hex, rgb(), hsl(), oklch() or a CSS color name) array, ignoring.",
                ],
              ]
            `);
        });

        it.each([
            { palette: { markerShapes: ['blob'] }, warns: true },
            { palette: { markerShapes: ['square'] }, warns: false },
            { palette: { lineDashes: [[4, -2]] }, warns: true },
            { palette: { lineDashes: ['wiggle'] }, warns: true },
            { palette: { lineDashes: [[4, 2], 'dot', []] }, warns: false },
            { palette: { lineDashes: [] }, warns: false },
            { palette: { colorScaleFills: ['blue', 5] }, warns: true },
            { palette: { colorScaleFills: ['blue'] }, warns: true },
            { palette: { colorScaleFills: [] }, warns: true },
            { palette: { colorScaleFills: ['blue', '#ff0000'] }, warns: false },
        ])('validates palette $palette', async ({ palette, warns }) => {
            const chart = AgCharts.create({
                ...opts,
                theme: { palette: palette as unknown as AgChartThemePalette },
            });
            await waitForChartStability(chart);

            const [key] = Object.keys(palette);
            expectWarningsCalls().toEqual(warns ? [[expect.stringContaining(`theme.palette.${key}`)]] : []);
        });

        it('accepts theme operators in overrides only', async () => {
            const chart = AgCharts.create({
                ...opts,
                theme: {
                    palette: { fills: { $ref: 'foregroundColor' } },
                    overrides: { bar: { series: { fill: { $ref: 'foregroundColor' } } } },
                } as unknown as AgChartTheme,
            });
            await waitForChartStability(chart);

            expectWarningsCalls().toEqual([
                [expect.stringContaining('`theme.palette.fills` cannot be set to `{"$ref":"foregroundColor"}`')],
            ]);
        });

        it('rejects theme operators in params, colour or not', async () => {
            const chart = AgCharts.create({
                ...opts,
                theme: {
                    params: {
                        accentColor: { $ref: 'foregroundColor' },
                        buttonBorder: { color: { $ref: 'foregroundColor' } },
                        fontFamily: { $ref: 'axisLabelFontFamily' },
                        fontSize: { $ref: 'axisLabelFontSize' },
                    },
                } as unknown as AgChartTheme,
            });
            await waitForChartStability(chart);

            expectWarningsCalls().toEqual([
                [expect.stringContaining('`theme.params.accentColor` cannot be set to `{"$ref":"foregroundColor"}`')],
                [
                    expect.stringContaining(
                        '`theme.params.fontFamily` cannot be set to `{"$ref":"axisLabelFontFamily"}`'
                    ),
                ],
                [expect.stringContaining('`theme.params.fontSize` cannot be set to `{"$ref":"axisLabelFontSize"}`')],
                [
                    expect.stringContaining(
                        '`theme.params.buttonBorder.color` cannot be set to `{"$ref":"foregroundColor"}`'
                    ),
                ],
            ]);
        });

        it('accepts a colour ref and a font family list in params', async () => {
            const chart = AgCharts.create({
                ...opts,
                theme: {
                    params: {
                        accentColor: { ref: 'foregroundColor' },
                        fontFamily: [{ googleFont: 'Roboto' }, 'sans-serif'],
                    },
                },
            });
            await waitForChartStability(chart);

            expectWarningsCalls().toEqual([]);
        });
    });

    describe('built-in themes marker shapes', () => {
        setupMockConsole();
        setupMockCanvas();

        const cycledMarkerThemes: AgChartThemeName[] = [
            'ag-opal',
            'ag-opal-dark',
            'ag-opal-financial',
            'ag-opal-financial-dark',
        ];
        const circleMarkerThemes = (Object.keys(themes) as AgChartThemeName[]).filter(
            (name) => !cycledMarkerThemes.includes(name)
        );
        it.each(circleMarkerThemes)('%s defaults palette.markerShapes to circle', (name) => {
            expect(themes[name]?.().palette.markerShapes).toEqual(['circle']);
        });

        it.each(cycledMarkerThemes)('%s cycles wye in place of heart', (name) => {
            const markerShapes = themes[name]?.().palette.markerShapes;
            expect(markerShapes).toContain('wye');
            expect(markerShapes).not.toContain('heart');
        });

        it.each(circleMarkerThemes)('%s defaults palette.lineDashes to solid', (name) => {
            expect(themes[name]?.().palette.lineDashes).toEqual(['solid']);
        });

        it.each(cycledMarkerThemes)('%s cycles dash patterns in place of solid', (name) => {
            const lineDashes = themes[name]?.().palette.lineDashes;
            expect(lineDashes).toContain('solid');
            expect(lineDashes?.length).toBeGreaterThan(1);
        });

        it.each(['ag-default', 'ag-vivid-dark'] as AgChartThemeName[])(
            '%s resolves circle for every marker series',
            async (baseTheme) => {
                const data = [
                    { x: 1, y: 2, s: 3 },
                    { x: 2, y: 4, s: 5 },
                ];
                const chart = AgCharts.create({
                    ...prepareTestOptions({}),
                    theme: baseTheme,
                    data,
                    series: (['line', 'area', 'scatter', 'bubble'] as const).map((type) => ({
                        type,
                        xKey: 'x',
                        yKey: 'y',
                        ...(type === 'bubble' ? { sizeKey: 's' } : {}),
                    })),
                } as AgChartOptions);
                await waitForChartStability(chart);

                const shapes = [0, 1, 2, 3].map((i) => {
                    const { marker, shape } = getSeriesOptions<{ marker?: { shape?: unknown }; shape?: unknown }>(
                        chart,
                        i
                    );
                    return marker?.shape ?? shape;
                });
                expect(shapes).toEqual(['circle', 'circle', 'circle', 'circle']);
            }
        );
    });

    describe('Opal financial theme colours', () => {
        it.each([
            ['ag-opal-financial', 'ag-opal'],
            ['ag-opal-financial-dark', 'ag-opal-dark'],
        ] as const)('%s inherits %s palette colours rather than financial colours', (financialName, opalName) => {
            const { up, down } = themes[financialName]!().palette;
            const opalPalette = themes[opalName]!().palette;
            expect({ up, down }).toEqual({
                up: opalPalette.up,
                down: opalPalette.down,
            });
        });

        it.each([
            ['ag-opal-financial', { fill: '#0f99b6', stroke: '#09768d' }],
            ['ag-opal-financial-dark', { fill: '#b39ddb', stroke: '#ccb6f6' }],
        ] as const)('%s uses a palette colour for `neutral` rather than grey', (financialName, expectedNeutral) => {
            const { neutral } = themes[financialName]!().palette;
            expect(neutral).toEqual(expectedNeutral);
        });
    });

    describe('theme caching across repeat chart creates', () => {
        it('returns the same ChartTheme instance for repeated identical option references', () => {
            const themeOptions = {
                overrides: {
                    line: { series: { stroke: 'rgb(124, 255, 178)', strokeWidth: 2 } },
                },
            };

            const first = getChartTheme(themeOptions);
            const second = getChartTheme(themeOptions);
            const third = getChartTheme(themeOptions);

            expect(second).toBe(first);
            expect(third).toBe(first);
        });

        it('returns the same sanitized ChartTheme instance for repeated calls with the same theme', () => {
            const theme = getChartTheme({
                overrides: {
                    line: { series: { stroke: 'rgb(124, 255, 178)', strokeWidth: 2 } },
                },
            });

            const first = sanitizeThemeModules(theme);
            const second = sanitizeThemeModules(theme);
            const third = sanitizeThemeModules(theme);

            expect(second).toBe(first);
            expect(third).toBe(first);
        });
    });

    describe('theme cache debug logging with "theme" selector', () => {
        setupMockConsole({ includeAllLevels: true });

        let restoreAgChartsDebug: () => void;

        beforeEach(() => {
            restoreAgChartsDebug = setAgChartsDebug('theme');
        });

        afterEach(() => {
            restoreAgChartsDebug();
        });

        function themeCacheLogs() {
            return (console.log as Mock).mock.calls.filter((args) => args[0] === '[CACHE] ChartTheme');
        }

        it('logs a cache miss on first access and a cache hit on the second access for the same reference', () => {
            const themeOptions = {
                overrides: {
                    line: { series: { stroke: 'rgb(10, 20, 30)', strokeWidth: 3 } },
                },
            };

            getChartTheme(themeOptions);
            getChartTheme(themeOptions);

            const logs = themeCacheLogs();
            expect(logs).toHaveLength(2);
            expect(logs[0][1]).toBe('miss');
            expect(logs[1][1]).toBe('hit');
        });

        it('logs a cache hit when sparklines sharing the same theme reference resolve to the same cached instance', () => {
            const theme = {
                overrides: {
                    line: { series: { stroke: 'rgb(20, 100, 255)' } },
                },
            };

            const first = getChartTheme(theme, undefined, 'sparkline');
            const second = getChartTheme(theme, undefined, 'sparkline');

            // The preset key must partition the cache without defeating it.
            expect(second).toBe(first);

            const logs = themeCacheLogs();
            expect(logs).toHaveLength(2);
            expect(logs[0][1]).toBe('miss');
            expect(logs[1][1]).toBe('hit');
        });

        it('does not log a cache hit when different theme object references are used', () => {
            getChartTheme({ overrides: { line: { series: { stroke: 'red' } } } });
            getChartTheme({ overrides: { line: { series: { stroke: 'red' } } } });

            const logs = themeCacheLogs();
            expect(logs).toHaveLength(2);
            expect(logs[0][1]).toBe('miss');
            expect(logs[1][1]).toBe('miss');
        });
    });

    // Heap/finalizer timing can be flaky - retry to keep the signal reliable.
    describe('theme cache memory', { retry: 5 }, () => {
        async function collectGarbage() {
            for (let i = 0; i < 10; i++) {
                globalThis.gc?.();
                await new Promise((resolve) => setTimeout(resolve, 0));
            }
        }

        it('releases resolved themes once their inline theme options object is unreferenced', async () => {
            const total = 20;
            const collected = new Set<number>();
            const registry = new FinalizationRegistry<number>((id) => collected.add(id));

            for (let i = 0; i < total; i++) {
                // Fresh options object per iteration, mirroring per-chart inline themes; keep no
                // strong reference to the input or the resolved theme so both are collectable.
                let themeOptions: AgChartTheme | undefined = {
                    baseTheme: 'ag-default',
                    overrides: { line: { series: { strokeWidth: i } } },
                };
                registry.register(getChartTheme(themeOptions), i);
                themeOptions = undefined;
            }

            await collectGarbage();

            expect(collected.size).toBe(total);
        });
    });

    // A preset's `themeTemplate` is baked into the `ChartTheme` instance, so both caches must key on the
    // preset name, or the first chart on a page decides the template for every later one.
    describe('theme caching across presets', () => {
        setupMockConsole();

        const PRESET_STROKE_WIDTH = 99;

        beforeAll(() => {
            ModuleRegistry.register({
                type: 'preset',
                name: 'test-preset',
                version: VERSION,
                options: {},
                create: (options: unknown) => options,
                themeTemplate: { line: { series: { strokeWidth: PRESET_STROKE_WIDTH } } },
            } as PresetModuleDefinition<unknown>);

            ModuleRegistry.register({
                type: 'preset',
                name: 'test-preset-with-base',
                version: VERSION,
                options: {},
                create: (options: unknown) => options,
                baseTheme: 'ag-vivid',
            } as PresetModuleDefinition<unknown>);
        });

        beforeEach(() => {
            __clearChartThemeCacheForTests();
        });

        const lineStrokeWidth = (theme: ChartTheme) =>
            (theme.config as { line?: { series?: { strokeWidth?: number } } }).line?.series?.strokeWidth;

        it('resolves a stock theme name to a different instance per preset', () => {
            const withPreset = getChartTheme('ag-vivid', undefined, 'test-preset');
            const withoutPreset = getChartTheme('ag-vivid');

            expect(withPreset).not.toBe(withoutPreset);
            expect(lineStrokeWidth(withPreset)).toBe(PRESET_STROKE_WIDTH);
            expect(lineStrokeWidth(withoutPreset)).not.toBe(PRESET_STROKE_WIDTH);
        });

        it('resolves the default theme to a different instance per preset', () => {
            const withPreset = getChartTheme(undefined, undefined, 'test-preset');
            const withoutPreset = getChartTheme(undefined);

            expect(withPreset).not.toBe(withoutPreset);
            expect(lineStrokeWidth(withPreset)).toBe(PRESET_STROKE_WIDTH);
            expect(lineStrokeWidth(withoutPreset)).not.toBe(PRESET_STROKE_WIDTH);
        });

        it('resolves an inline theme object to a different instance per preset', () => {
            const themeOptions: AgChartTheme = { baseTheme: 'ag-vivid' };

            const withPreset = getChartTheme(themeOptions, undefined, 'test-preset');
            const withoutPreset = getChartTheme(themeOptions);

            expect(withPreset).not.toBe(withoutPreset);
            expect(lineStrokeWidth(withPreset)).toBe(PRESET_STROKE_WIDTH);
            expect(lineStrokeWidth(withoutPreset)).not.toBe(PRESET_STROKE_WIDTH);
        });

        it('is independent of which preset resolved the theme value first', () => {
            const presetFirst = getChartTheme('ag-material', undefined, 'test-preset');
            const plainSecond = getChartTheme('ag-material');

            __clearChartThemeCacheForTests();

            const plainFirst = getChartTheme('ag-material');
            const presetSecond = getChartTheme('ag-material', undefined, 'test-preset');

            expect(lineStrokeWidth(presetFirst)).toBe(PRESET_STROKE_WIDTH);
            expect(lineStrokeWidth(presetSecond)).toBe(PRESET_STROKE_WIDTH);
            expect(lineStrokeWidth(plainSecond)).not.toBe(PRESET_STROKE_WIDTH);
            expect(lineStrokeWidth(plainFirst)).not.toBe(PRESET_STROKE_WIDTH);
        });

        it('keeps a preset base theme when the user theme is rejected as invalid', () => {
            const invalid = getChartTheme(true, undefined, 'test-preset-with-base');
            const base = getChartTheme('ag-vivid', undefined, 'test-preset-with-base');

            expect(invalid.palette.fills).toEqual(base.palette.fills);
            expectWarningsCalls().toMatchInlineSnapshot(`
              [
                [
                  "AG Charts - Option \`theme\` cannot be set to \`true\`; expecting a keyword such as 'ag-default', 'ag-default-dark', 'ag-sheets', 'ag-sheets-dark', 'ag-polychroma', 'ag-polychroma-dark', 'ag-vivid', 'ag-vivid-dark', 'ag-material', 'ag-material-dark', 'ag-financial', 'ag-financial-dark', 'ag-opal', 'ag-opal-dark', 'ag-opal-financial' or 'ag-opal-financial-dark' or an object, ignoring.",
                ],
              ]
            `);
        });

        it('still returns one shared instance per theme value and preset pair', () => {
            expect(getChartTheme('ag-sheets', undefined, 'test-preset')).toBe(
                getChartTheme('ag-sheets', undefined, 'test-preset')
            );
            expect(getChartTheme('ag-sheets')).toBe(getChartTheme('ag-sheets'));
        });
    });

    // `config` holds the per-series-type defaults, which depend on the theme class, the preset and the module
    // registry but not on the instance's own overrides, so distinct inline themes share one frozen object.
    describe('defaults config sharing', () => {
        setupMockConsole();

        const inlineTheme = (strokeWidth: number): AgChartTheme => ({
            overrides: { line: { series: { strokeWidth } } },
        });

        it('shares one frozen config between themes that differ only in overrides', () => {
            const first = getChartTheme(inlineTheme(1));
            const second = getChartTheme(inlineTheme(2));

            expect(first).not.toBe(second);
            expect(first.config).toBe(second.config);
            expect(Object.isFrozen(first.config)).toBe(true);
            expect(first.overrides).not.toEqual(second.overrides);
        });

        it('does not share config across theme classes or presets', () => {
            const plain = getChartTheme(inlineTheme(1));

            expect(getChartTheme({ ...inlineTheme(1), baseTheme: 'ag-vivid' }).config).not.toBe(plain.config);
            expect(getChartTheme(inlineTheme(1), undefined, 'test-preset').config).not.toBe(plain.config);
        });

        it('rebuilds the config once the module registry changes', () => {
            const before = getChartTheme(inlineTheme(1)).config;

            ModuleRegistry.register({
                type: 'preset',
                name: 'test-preset-registered-late',
                version: VERSION,
                options: {},
                create: (options: unknown) => options,
            } as PresetModuleDefinition<unknown>);

            expect(getChartTheme(inlineTheme(2)).config).not.toBe(before);
        });
    });
});
