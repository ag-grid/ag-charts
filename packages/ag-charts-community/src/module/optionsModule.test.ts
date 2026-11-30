import type { Mock } from 'vitest';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import {
    type DeepPartial,
    Logger,
    type ModuleDefinition,
    ModuleRegistry,
    ModuleType,
    type OptionsContribution,
    ambientLog,
    ambientLogger,
    contributionHost,
    contributionMatchesChartType,
    contributionsOf,
    describeValidator,
    nestAtOptionsPath,
    parseOptionsPath,
    visitOptionsPath,
} from 'ag-charts-core';
import type {
    AgAreaSeriesOptions,
    AgBarSeriesOptions,
    AgCartesianChartOptions,
    AgChartHighlightMode,
    AgChartOptions,
    AgChartTheme,
    AgColorType,
    AgGaugeOptions,
    AgLineSeriesOptions,
    AgNumberAxisOptions,
    AgSparklineOptions,
    AgTooltipMode,
    SeriesType,
} from 'ag-charts-types';

import { CrossLinesModule } from '../chart/crossline/crossLinesModule';
import { ExpectedModules, type ModulePlaceholder } from '../chart/factory/expectedModules';
import { removeUnregisteredModuleOptions, sanitizeThemeModules } from '../chart/factory/processModuleOptions';
import { __clearChartThemeCacheForTests } from '../chart/mapping/themes';
import { BarSeriesModule } from '../chart/series/cartesian/barSeriesModule';
import { LineSeriesModule } from '../chart/series/cartesian/lineSeriesModule';
import * as examples from '../chart/test/examples';
import { setAgChartsDebug } from '../chart/test/seriesAccessors';
import { captureUncaught } from '../chart/test/utils';
import { ChartTheme } from '../chart/themes/chartTheme';
import { createProvisionalRuntime } from '../chart/validation/chartValidations';
import { VERSION } from '../version';
import { CategoryAxisModule } from './axis-modules/categoryAxisModule';
import { NumberAxisModule } from './axis-modules/numberAxisModule';
import { resolveSeriesThemeDefaultsMemoised } from './optionsGraph';
import { ChartOptions } from './optionsModule';
import { __clearStructuralCacheForTests } from './optionsStructuralCache';
import {
    fakeComputedStyle,
    functionAt,
    invalidOption,
    omitSeriesData,
    optionAt,
    partialModule,
    strictOptionAt,
    valuesAt,
} from './test/moduleAccessors';

const moduleMessages = () =>
    (console.error as Mock).mock.calls
        .map(([m]) => String(m))
        .filter((m) => m.includes('required modules are not registered'));

// Restore exactly what was registered: the stacking/grouping suite below registers its own
// ad-hoc series definitions at collection time, which re-registering the bundle would drop.
function prepareOptionsWithOnly(modules: ModuleDefinition[], userOptions: AgChartOptions) {
    const registeredModules = [...ModuleRegistry.listModules()];
    ModuleRegistry.reset();
    ModuleRegistry.registerModules(modules);
    try {
        return prepareOptions(userOptions);
    } finally {
        ModuleRegistry.reset();
        ModuleRegistry.registerModules(registeredModules);
    }
}

function runtimeFor(logger?: Logger) {
    return logger == null ? undefined : createProvisionalRuntime(logger);
}

function prepareOptions<T extends AgChartOptions>(userOptions: T, logger?: Logger): T {
    const chartOptions = new ChartOptions(
        userOptions,
        {} as T,
        {},
        {},
        {},
        undefined,
        false,
        false,
        undefined,
        runtimeFor(logger)
    );
    return chartOptions.processedOptions;
}

const SPARKLINE_METADATA: ConstructorParameters<typeof ChartOptions>[4] = {
    presetType: 'sparkline',
    pool: true,
    domMode: 'minimal',
    withDragInterpretation: false,
};

// Mirrors AgCharts.__createSparkline() -> createOrUpdate(): no base options, the user options as the
// new options, and the sparkline preset metadata.
function prepareSparklineOptions(userOptions: AgSparklineOptions, logger?: Logger): AgChartOptions {
    const chartOptions = new ChartOptions(
        undefined,
        userOptions as AgChartOptions,
        {},
        {},
        SPARKLINE_METADATA,
        undefined,
        false,
        false,
        undefined,
        runtimeFor(logger)
    );
    return chartOptions.processedOptions;
}

// Mirrors AgCharts.createGauge() -> createOrUpdate(): the gauge preset module ships in enterprise,
// so under the community registry used by these tests it is never registered.
function prepareGaugeOptions(userOptions: AgGaugeOptions, logger?: Logger): AgChartOptions {
    const chartOptions = new ChartOptions(
        undefined,
        userOptions as AgChartOptions,
        {},
        {},
        { presetType: 'gauge-preset' },
        undefined,
        false,
        false,
        undefined,
        runtimeFor(logger)
    );
    return chartOptions.processedOptions;
}

function getSeriesOptions(seriesType: string, mapper?: <T>(series: T) => T) {
    const seriesOptions = seriesOptionsMap[seriesType];
    return mapper ? seriesOptions.map(mapper) : seriesOptions;
}

function setSeriesType(
    type: 'bar' | 'line' | 'area',
    series: Omit<AgBarSeriesOptions | AgLineSeriesOptions | AgAreaSeriesOptions, 'type'>
): AgBarSeriesOptions | AgLineSeriesOptions | AgAreaSeriesOptions {
    // `Omit` on the union loses the discriminant, so the spread has to be asserted back onto it.
    return { ...series, type } as AgBarSeriesOptions | AgLineSeriesOptions | AgAreaSeriesOptions;
}

const baseSeriesIPhone = {
    xKey: 'quarter',
    yKey: 'iphone',
    yName: 'IPhone',
};
const baseSeriesMac = {
    xKey: 'quarter',
    yKey: 'mac',
    yName: 'Mac',
};
const baseSeriesWearables = {
    xKey: 'quarter',
    yKey: 'wearables',
    yName: 'Wearables',
};
const baseSeriesServices = {
    xKey: 'quarter',
    yKey: 'services',
    yName: 'Services',
};

const colSeriesIPhone = setSeriesType('bar', baseSeriesIPhone);
const colSeriesMac = setSeriesType('bar', baseSeriesMac);
const colSeriesWearables = setSeriesType('bar', baseSeriesWearables);
const colSeriesServices = setSeriesType('bar', baseSeriesServices);
const lineSeriesIPhone = setSeriesType('line', baseSeriesIPhone);
const lineSeriesMac = setSeriesType('line', baseSeriesMac);
const areaSeriesIPhone = setSeriesType('area', baseSeriesIPhone);
const areaSeriesMac = setSeriesType('area', baseSeriesMac);
const areaSeriesWearables = setSeriesType('area', baseSeriesWearables);
const areaSeriesServices = setSeriesType('area', baseSeriesServices);

const seriesOptions: Array<AgBarSeriesOptions | AgLineSeriesOptions | AgAreaSeriesOptions> = [
    {
        ...colSeriesIPhone,
        fill: 'pink',
        showInLegend: true,
    } as AgBarSeriesOptions,
    lineSeriesMac,
    {
        ...colSeriesMac,
        fill: 'red',
        showInLegend: false,
    } as AgBarSeriesOptions,
    lineSeriesIPhone,
    {
        ...colSeriesWearables,
        showInLegend: true,
        grouped: true,
    } as AgBarSeriesOptions,
    {
        ...colSeriesServices,
        showInLegend: false,
        grouped: true,
    } as AgBarSeriesOptions,
];

const areas = [areaSeriesIPhone, areaSeriesMac, areaSeriesWearables, areaSeriesServices];
const lines = [lineSeriesIPhone, lineSeriesMac];
const columns = [colSeriesIPhone, colSeriesMac, colSeriesWearables, colSeriesServices];
const rangeColumns = [
    {
        type: 'range-bar',
        xKey: 'date',
        yLowKey: 'low',
        yHighKey: 'high',
    },
    {
        type: 'range-bar',
        xKey: 'date',
        yLowKey: 'low2',
        yHighKey: 'high2',
    },
];

const nightingales = [
    {
        type: 'nightingale',
        angleKey: 'product',
        radiusKey: 'A sales',
    },
    {
        type: 'nightingale',
        angleKey: 'product',
        radiusKey: 'B sales',
    },
];

const seriesOptionsMap: Record<string, any[]> = {
    area: areas,
    bar: columns,
    line: lines,
    nightingale: nightingales,
    'range-bar': rangeColumns,
};

type TestCase = {
    options: AgChartOptions;
};
const EXAMPLES: Record<string, TestCase> = {
    BAR_CHART_EXAMPLE: {
        options: examples.BAR_CHART_EXAMPLE,
    },
    GROUPED_BAR_CHART_EXAMPLE: {
        options: examples.GROUPED_BAR_CHART_EXAMPLE,
    },
    STACKED_BAR_CHART_EXAMPLE: {
        options: examples.STACKED_BAR_CHART_EXAMPLE,
    },
    ONE_HUNDRED_PERCENT_STACKED_BAR_EXAMPLE: {
        options: examples.ONE_HUNDRED_PERCENT_STACKED_BAR_EXAMPLE,
    },
    BAR_CHART_WITH_LABELS_EXAMPLE: {
        options: examples.BAR_CHART_WITH_LABELS_EXAMPLE,
    },
    SIMPLE_COLUMN_CHART_EXAMPLE: {
        options: examples.SIMPLE_COLUMN_CHART_EXAMPLE,
    },
    GROUPED_COLUMN_EXAMPLE: {
        options: examples.GROUPED_COLUMN_EXAMPLE,
    },
    STACKED_COLUMN_GRAPH_EXAMPLE: {
        options: examples.STACKED_COLUMN_GRAPH_EXAMPLE,
    },
    ONE_HUNDRED_PERCENT_STACKED_COLUMNS_EXAMPLE: {
        options: examples.ONE_HUNDRED_PERCENT_STACKED_COLUMNS_EXAMPLE,
    },
    COLUMN_CHART_WITH_NEGATIVE_VALUES_EXAMPLE: {
        options: examples.COLUMN_CHART_WITH_NEGATIVE_VALUES_EXAMPLE,
    },
    SIMPLE_PIE_CHART_EXAMPLE: {
        options: examples.SIMPLE_PIE_CHART_EXAMPLE,
    },
    SIMPLE_DONUT_CHART_EXAMPLE: {
        options: examples.SIMPLE_DONUT_CHART_EXAMPLE,
    },
    SIMPLE_LINE_CHART_EXAMPLE: {
        options: examples.SIMPLE_LINE_CHART_EXAMPLE,
    },
    LINE_GRAPH_WITH_GAPS_EXAMPLE: {
        options: examples.LINE_GRAPH_WITH_GAPS_EXAMPLE,
    },
    SIMPLE_SCATTER_CHART_EXAMPLE: {
        options: examples.SIMPLE_SCATTER_CHART_EXAMPLE,
    },
    BUBBLE_GRAPH_WITH_NEGATIVE_VALUES_EXAMPLE: {
        options: examples.BUBBLE_GRAPH_WITH_NEGATIVE_VALUES_EXAMPLE,
    },
    BUBBLE_GRAPH_WITH_CATEGORIES_EXAMPLE: {
        options: examples.BUBBLE_GRAPH_WITH_CATEGORIES_EXAMPLE,
    },
    SIMPLE_AREA_GRAPH_EXAMPLE: {
        options: examples.SIMPLE_AREA_GRAPH_EXAMPLE,
    },
    STACKED_AREA_GRAPH_EXAMPLE: {
        options: examples.STACKED_AREA_GRAPH_EXAMPLE,
    },
    ONE_HUNDRED_PERCENT_STACKED_AREA_GRAPH_EXAMPLE: {
        options: examples.ONE_HUNDRED_PERCENT_STACKED_AREA_GRAPH_EXAMPLE,
    },
    AREA_GRAPH_WITH_NEGATIVE_VALUES_EXAMPLE: {
        options: examples.AREA_GRAPH_WITH_NEGATIVE_VALUES_EXAMPLE,
    },
    // START ADVANCED EXAMPLES =====================================================================
    ADV_TIME_AXIS_WITH_IRREGULAR_INTERVALS: {
        options: examples.ADV_TIME_AXIS_WITH_IRREGULAR_INTERVALS,
    },
    LOG_AXIS_EXAMPLE: {
        options: examples.LOG_AXIS_EXAMPLE,
    },
    ADV_COMBINATION_SERIES_CHART_EXAMPLE: {
        options: examples.ADV_COMBINATION_SERIES_CHART_EXAMPLE,
    },
    ADV_CHART_CUSTOMISATION: {
        options: examples.ADV_CHART_CUSTOMISATION,
    },
    ADV_CUSTOM_MARKER_SHAPES_EXAMPLE: {
        options: examples.ADV_CUSTOM_MARKER_SHAPES_EXAMPLE,
    },
    ADV_CUSTOM_TOOLTIPS_EXAMPLE: {
        options: examples.ADV_CUSTOM_TOOLTIPS_EXAMPLE,
    },
    ADV_PER_MARKER_CUSTOMISATION_EXAMPLE: {
        options: examples.ADV_PER_MARKER_CUSTOMISATION,
    },
};

const COMBO_CHART_EXAMPLE: AgCartesianChartOptions = {
    series: [
        { type: 'line', xKey: 'abc', yKey: 'test2' },
        { type: 'bar', xKey: 'abc', yKey: 'test' },
        { type: 'area', xKey: 'abc', yKey: 'test3' },
    ],
    theme: {
        baseTheme: invalidOption({
            baseTheme: 'ag-default',
            overrides: {
                bar: { series: { label: { enabled: true } } },
                line: { series: { label: { enabled: true } } },
                area: { series: { label: { enabled: true } } },
            },
        }),
        overrides: {},
    },
};

const COMPLEX_THEME_SCENARIO: AgCartesianChartOptions = {
    series: [
        { type: 'line', xKey: 'abc', yKey: 'test2' },
        { type: 'bar', xKey: 'abc', yKey: 'test' },
        { type: 'area', xKey: 'abc', yKey: 'test3' },
        { type: 'area', xKey: 'abc', yKey: 'test4', label: {} },
    ],
    axes: {
        x: { type: 'time', position: 'bottom' },
        xSecondary: { type: 'time', position: 'bottom', title: { text: 'Time' } },
        y: { type: 'number', position: 'left', title: { text: 'Velocity' } },
        ySecondary: { type: 'number', position: 'right', title: { text: 'G', enabled: true } },
    },
    theme: {
        baseTheme: invalidOption({
            baseTheme: 'ag-default',
            overrides: {
                common: {
                    axes: {
                        number: { title: { _enabledFromTheme: true, enabled: false } },
                    },
                },
                bar: { series: { label: { enabled: false, _enabledFromTheme: true } } },
                line: { series: { label: { enabled: true, _enabledFromTheme: true } } },
            },
        }),
        overrides: {},
    },
};

const ENABLED_FALSE_OPTIONS: AgCartesianChartOptions = {
    ...examples.SIMPLE_LINE_CHART_EXAMPLE,
    title: {
        enabled: false,
        text: 'Custom Title',
        fontSize: 40,
        spacing: 200,
    },
    subtitle: {
        enabled: false,
        text: 'Custom Subtitle',
        fontSize: 20,
        spacing: 100,
    },
    footnote: {
        enabled: false,
        text: 'Custom Footnote',
        fontSize: 30,
        spacing: 150,
    },
    axes: {
        x: {
            position: 'bottom',
            type: 'time',
            interval: {
                maxSpacing: 26,
            },
            tick: {
                enabled: false,
                width: 66,
                size: 44,
            },
            title: {
                enabled: false,
                text: 'Custom Bottom Axis Title',
            },
            label: {
                enabled: false,
                avoidCollisions: false,
                autoRotate: true,
                minSpacing: 15,
            },
            crossLines: [
                {
                    enabled: false,
                    type: 'range',
                    range: [new Date('2019-01-01'), new Date('2019-06-01')],
                    label: {
                        enabled: false,
                        text: 'Custom Crossline Label',
                    },
                },
            ],
        },
        y: {
            position: 'left',
            type: 'number',
            title: {
                text: 'Custom Left Axis Title',
            },
            label: {
                autoRotate: true,
            },
        },
    },
    series: [
        {
            ...examples.SIMPLE_LINE_CHART_EXAMPLE.series?.[0],
            marker: {
                enabled: false,
                strokeWidth: 20,
            },
            label: {
                enabled: false,
                color: 'pink',
            },
            tooltip: {
                enabled: false,
                renderer: ({ datum, yKey }) => {
                    const { [yKey]: yValue } = datum;
                    return { title: `Custom Series Tooltip Renderer: ${yValue}` };
                },
            },
        },
    ] as AgLineSeriesOptions[],
    tooltip: {
        enabled: false,
        range: 20,
    },
    legend: {
        enabled: false,
        maxHeight: 100,
        maxWidth: 500,
        orientation: 'horizontal',
        spacing: 55,
        reverseOrder: true,
        pagination: {
            marker: {
                shape: 'circle',
            },
        },
        item: {
            label: {
                maxLength: 33,
            },
        },
    },
    navigator: {
        enabled: false,
        height: 229,
    },
    initialState: {
        zoom: {
            ratioX: {
                start: 0.5,
                end: 0.8,
            },
        },
    },
};

const INTRINSIC_ENABLE_CROSSLINE_OPTIONS: AgCartesianChartOptions = {
    ...examples.SIMPLE_LINE_CHART_EXAMPLE,
    axes: {
        x: {
            position: 'bottom',
            type: 'time',
            crossLines: [
                {
                    type: 'range',
                    range: [new Date('2019-01-01'), new Date('2019-06-01')],
                    label: {
                        text: 'Custom Crossline Label',
                    },
                },
            ],
        },
        y: {
            position: 'left',
            type: 'number',
        },
    },
};

describe('ChartOptions', () => {
    beforeEach(() => {
        console.warn = vi.fn();
        console.error = vi.fn();
        ambientLog.reset();
    });

    describe('structural cache validation issues', () => {
        const invalidOptions = (): AgChartOptions =>
            ({
                series: [{ type: 'line', xKey: 'x', yKey: 'y', strokeWidth: invalidOption('notanumber') }],
            }) as AgChartOptions;

        let restoreDebug: () => void;

        beforeEach(() => {
            __clearStructuralCacheForTests();
            console.log = vi.fn();
            restoreDebug = setAgChartsDebug(['opts']);
        });

        afterEach(() => {
            restoreDebug();
        });

        it('replays captured issues on a cache hit instead of discarding them', () => {
            const cacheProbe = (label: string) =>
                (console.log as Mock).mock.calls.filter(
                    (args) => args[0] === '[CACHE] StructuralOptions' && args[1] === label
                ).length;

            const first = new ChartOptions(invalidOptions(), {} as AgChartOptions, {}, {}, { domMode: 'minimal' });
            expect(first.issues.length).toBeGreaterThan(0);
            expect(cacheProbe('miss')).toBe(1);

            const second = new ChartOptions(invalidOptions(), {} as AgChartOptions, {}, {}, { domMode: 'minimal' });
            expect(cacheProbe('hit')).toBe(1);
            expect(second.issues).toEqual(first.issues);
        });
    });

    describe('type warnings', () => {
        it('warns when a series type is missing', () => {
            prepareOptions({
                series: [invalidOption({ xKey: 'x', yKey: 'y' })],
            });

            expect(console.warn).toHaveBeenCalledTimes(1);
            const [message] = (console.warn as Mock).mock.calls[0];
            expect(message).toContain('Option `series[0].type` is required and has not been provided');
            expect(message).toContain("'line'");
        });

        it('gives a series-less chart the cartesian default axes', () => {
            const options = prepareOptionsWithOnly([BarSeriesModule, CategoryAxisModule, NumberAxisModule], {
                series: [],
            } as AgChartOptions);

            expect(console.error).not.toHaveBeenCalled();
            expect(console.warn).not.toHaveBeenCalled();
            expect(optionAt(options, 'axes')).toMatchObject({
                x: { type: 'category', position: 'bottom' },
                y: { type: 'number', position: 'left' },
            });
        });

        it('reports no series module for a series-less chart when none is registered', () => {
            const options = prepareOptionsWithOnly([CategoryAxisModule, NumberAxisModule], {} as AgChartOptions);

            expect(console.error).not.toHaveBeenCalled();
            expect(console.warn).not.toHaveBeenCalled();
            expect(optionAt(options, 'axes')).toMatchObject({
                x: { type: 'category', position: 'bottom' },
                y: { type: 'number', position: 'left' },
            });
        });

        it('stays silent for a series-less chart with every module registered', () => {
            prepareOptions({} as AgChartOptions);

            expect(console.error).not.toHaveBeenCalled();
            expect(console.warn).not.toHaveBeenCalled();
        });

        it('warns when a series type is unknown and suggests valid types', () => {
            prepareOptions({
                series: [{ type: invalidOption('lien'), xKey: 'x', yKey: 'y' }],
            });

            expect(console.warn).toHaveBeenCalledTimes(1);
            const [message] = (console.warn as Mock).mock.calls[0];
            expect(message).toContain('Unknown type `lien` at `series[0].type`');
            expect(message).toContain("'line'");
        });

        it('warns when an axis type is unknown and suggests valid types', () => {
            prepareOptions({
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                axes: {
                    x: { type: 'category', position: 'bottom' },
                    y: { type: invalidOption('nmuber'), position: 'left' },
                },
            });

            expect(console.warn).toHaveBeenCalledTimes(1);
            const [message] = (console.warn as Mock).mock.calls[0];
            expect(message).toContain('Unknown type `nmuber` at `axes.y.type`');
            expect(message).toContain("'number'");
            expect(message).toContain('ignoring.');
        });

        it('warns when an enterprise axis type is not registered', () => {
            const logger = new Logger();
            const instanceErrorOnce = vi.spyOn(logger, 'errorOnce');
            const ambientErrorOnce = vi.spyOn(ambientLogger, 'errorOnce');

            prepareOptions(
                {
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                    axes: {
                        x: { type: 'ordinal-time', position: 'bottom' },
                        y: { type: 'number', position: 'left' },
                    },
                },
                logger
            );

            const messages = (console.error as Mock).mock.calls.map(([m]) => String(m));
            expect(messages.some((m) => m.includes('required modules are not registered'))).toBe(true);
            expect(messages.some((m) => m.includes('OrdinalTimeAxisModule'))).toBe(true);

            const instanceMessages = instanceErrorOnce.mock.calls.map(([m]) => String(m));
            expect(instanceMessages.some((m) => m.includes('required modules are not registered'))).toBe(true);
            expect(instanceMessages.some((m) => m.includes('OrdinalTimeAxisModule'))).toBe(true);
            expect(ambientErrorOnce).not.toHaveBeenCalled();
        });

        it('warns with a CDN-friendly message when an enterprise feature is used in UMD mode', () => {
            ModuleRegistry.setRegistryMode(ModuleRegistry.RegistryMode.UMD);
            try {
                const logger = new Logger();
                const instanceWarnOnce = vi.spyOn(logger, 'warnOnce');
                const ambientWarnOnce = vi.spyOn(ambientLogger, 'warnOnce');

                prepareOptions(
                    {
                        series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                        axes: {
                            x: { type: 'ordinal-time', position: 'bottom' },
                            y: { type: 'number', position: 'left' },
                        },
                    },
                    logger
                );

                const warnings = (console.warn as Mock).mock.calls.map(([m]) => String(m));
                expect(
                    warnings.some((m) =>
                        m.includes(
                            "unable to use these enterprise features as 'ag-charts-enterprise' has not been loaded"
                        )
                    )
                ).toBe(true);
                expect(warnings.some((m) => m.includes('ordinal-time'))).toBe(true);
                expect(
                    warnings.some((m) => m.includes('https://www.ag-grid.com/charts/javascript/installation/'))
                ).toBe(true);
                expect(warnings.some((m) => m.includes('has not been loaded:\n\nordinal-time'))).toBe(true);
                expect(warnings.some((m) => m.includes('ordinal-time\n\nSee '))).toBe(true);
                expect(warnings.every((m) => !m.includes('import {'))).toBe(true);
                expect(warnings.every((m) => !m.includes('ModuleRegistry.registerModules'))).toBe(true);

                const errors = (console.error as Mock).mock.calls.map(([m]) => String(m));
                expect(errors.every((m) => !m.includes('unable to use these enterprise features'))).toBe(true);

                const instanceWarnings = instanceWarnOnce.mock.calls.map(([m]) => String(m));
                expect(instanceWarnings.some((m) => m.includes('ordinal-time'))).toBe(true);
                expect(ambientWarnOnce).not.toHaveBeenCalled();
            } finally {
                ModuleRegistry.clearRegistryModes();
            }
        });

        it('names the API entry point when an enterprise preset is not registered in UMD mode', () => {
            ModuleRegistry.setRegistryMode(ModuleRegistry.RegistryMode.UMD);
            try {
                prepareGaugeOptions({ type: 'radial-gauge', value: 50, scale: { min: 0, max: 100 } });

                const warnings = (console.warn as Mock).mock.calls.map(([m]) => String(m));
                expect(
                    warnings.some((m) =>
                        m.includes(
                            "unable to use these enterprise features as 'ag-charts-enterprise' has not been loaded"
                        )
                    )
                ).toBe(true);
                expect(warnings.some((m) => m.includes('AgCharts.createGauge'))).toBe(true);
                expect(warnings.every((m) => !m.includes('gauge-preset'))).toBe(true);
                expect(warnings.every((m) => !m.includes('Unknown option'))).toBe(true);
            } finally {
                ModuleRegistry.clearRegistryModes();
            }
        });

        it('reports the preset module when an enterprise preset is not registered', () => {
            prepareGaugeOptions({ type: 'radial-gauge', value: 50, scale: { min: 0, max: 100 } });

            const errors = (console.error as Mock).mock.calls.map(([m]) => String(m));
            expect(errors.some((m) => m.includes('required modules are not registered'))).toBe(true);
            expect(errors.some((m) => m.includes('RadialGaugeModule'))).toBe(true);
            expect(errors.every((m) => !m.includes('LinearGaugeModule'))).toBe(true);
            expect((console.warn as Mock).mock.calls.every(([m]) => !String(m).includes('Unknown option'))).toBe(true);
        });

        const backgroundRegionsOptions = () =>
            ({
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                seriesArea: { backgroundRegions: [{ xRange: { start: 0, end: 1 } }] },
            }) as AgCartesianChartOptions;

        it('reports BackgroundRegionsModule for `seriesArea.backgroundRegions` and drops it outside enterprise', () => {
            const processedOptions = prepareOptions(backgroundRegionsOptions(), new Logger());

            expect(moduleMessages()).toEqual([expect.stringContaining('BackgroundRegionsModule')]);
            expect(processedOptions.seriesArea?.backgroundRegions).toBeUndefined();
        });

        it('leaves the community `seriesArea` options alongside it untouched', () => {
            const processedOptions = prepareOptions({
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                seriesArea: { clip: true, backgroundRegions: [{ xRange: { start: 0, end: 1 } }] },
            } as AgCartesianChartOptions);

            expect(processedOptions.seriesArea?.clip).toBe(true);
            expect(processedOptions.seriesArea?.backgroundRegions).toBeUndefined();
        });

        it('stays silent when `backgroundRegions` appears only as a theme override', () => {
            prepareOptions({
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                theme: { overrides: { line: { seriesArea: { backgroundRegions: { fill: '#f00' } } } } },
            } as AgCartesianChartOptions);

            expect(moduleMessages()).toEqual([]);
        });
    });

    describe('top-level object option type warnings', () => {
        const objectKeys = [
            'animation',
            'annotations',
            'contextMenu',
            'flashOnUpdate',
            'navigator',
            'scrollbar',
            'selection',
            'sync',
            'tooltip',
            'zoom',
        ] as const;

        const baseOptions = (extra: object): AgCartesianChartOptions =>
            ({
                data: [{ x: 'a', y: 1 }],
                series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
                ...extra,
            }) as AgCartesianChartOptions;

        it.each(objectKeys)('warns exactly once when `%s` is set to `true`, and ignores the value', (key) => {
            const processedOptions = prepareOptions(baseOptions({ [key]: true }));

            expect(console.warn).toHaveBeenCalledTimes(1);
            const [message] = (console.warn as Mock).mock.calls[0];
            expect(message).toContain(`Option \`${key}\` cannot be set to \`true\`; expecting an object, ignoring.`);
            expect(processedOptions[key as keyof AgCartesianChartOptions]).not.toBe(true);
        });

        it('warns exactly once when `series` is set to `true`, and ignores the value', () => {
            const processedOptions = prepareOptions({ data: [{ x: 'a', y: 1 }], series: invalidOption(true) });

            expect(console.warn).toHaveBeenCalledTimes(1);
            const [message] = (console.warn as Mock).mock.calls[0];
            expect(message).toContain('Option `series` cannot be set to `true`; expecting an array, ignoring.');
            expect(optionAt(processedOptions, 'series')).not.toBe(true);
        });
    });

    describe('tooltip range warnings', () => {
        it('warns when tooltip.range is set to area for non-area series', () => {
            prepareOptions({
                series: [{ type: 'line', xKey: 'x', yKey: 'y', tooltip: { range: 'area' } }],
            });

            const messages = (console.warn as Mock).mock.calls.map(([message]) => String(message));
            expect(messages.some((message) => message.includes('series[0].tooltip.range'))).toBe(true);
            expect(messages.some((message) => /["'`]?area["'`]?/.test(message))).toBe(true);
        });

        it('allows tooltip.range to be set to area for area series', () => {
            const options = prepareOptions({
                series: [{ type: 'area', xKey: 'x', yKey: 'y', tooltip: { range: 'area' } }],
            });

            expect(console.warn).not.toHaveBeenCalled();
            expect(options.series?.[0]?.tooltip?.range).toBe('area');
        });

        it('falls back to the default range when chart tooltip range is area for bar series', () => {
            const options = prepareOptions<AgCartesianChartOptions>({
                tooltip: { range: 'area' },
                series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
            });

            expect(console.warn).not.toHaveBeenCalled();
            expect(options.series?.[0]?.tooltip?.range).toBe('exact');
        });
    });

    describe('highlight.mode option', () => {
        it('does not warn when highlight.mode is left unset', () => {
            const options = prepareOptions<AgCartesianChartOptions>({
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
            });

            expect(console.warn).not.toHaveBeenCalled();
            expect(optionAt(options, 'highlight.mode')).toBe('single');
        });

        it('accepts highlight.mode: shared', () => {
            const options = prepareOptions<AgCartesianChartOptions>({
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                highlight: { mode: 'shared' },
            });

            expect(console.warn).not.toHaveBeenCalled();
            expect(optionAt(options, 'highlight.mode')).toBe('shared');
        });

        it('rejects an invalid highlight.mode and drops it', () => {
            const options = prepareOptions<AgCartesianChartOptions>({
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                highlight: { mode: invalidOption('invalid') },
            });

            const messages = (console.warn as Mock).mock.calls.map(([m]) => String(m));
            expect(messages.some((m) => m.includes('Option `highlight.mode` cannot be set to `"invalid"`'))).toBe(true);
            expect(messages.some((m) => m.includes("expecting a keyword such as 'single' or 'shared'"))).toBe(true);
            // The invalid value is dropped and the theme default applies.
            expect(optionAt(options, 'highlight.mode')).toBe('single');
        });
    });

    describe('lineDash', () => {
        const warnings = () => (console.warn as Mock).mock.calls.map(([m]) => String(m));

        const LOCATIONS: Array<[string, string, (lineDash: never, strokeWidth?: number) => AgCartesianChartOptions]> = [
            [
                'series',
                'series[0].lineDash',
                (lineDash, strokeWidth) => ({
                    series: [{ type: 'line', xKey: 'x', yKey: 'y', lineDash, strokeWidth }],
                }),
            ],
            [
                'series marker',
                'series[0].marker.lineDash',
                (lineDash, strokeWidth) => ({
                    series: [{ type: 'line', xKey: 'x', yKey: 'y', marker: { lineDash, strokeWidth } }],
                }),
            ],
            [
                'series highlight',
                'series[0].highlight.highlightedItem.lineDash',
                (lineDash, strokeWidth) => ({
                    series: [
                        {
                            type: 'line',
                            xKey: 'x',
                            yKey: 'y',
                            highlight: { highlightedItem: { lineDash, strokeWidth } },
                        },
                    ],
                }),
            ],
            [
                'series selection',
                'series[0].selection.selectedItem.lineDash',
                (lineDash, strokeWidth) => ({
                    series: [
                        { type: 'line', xKey: 'x', yKey: 'y', selection: { selectedItem: { lineDash, strokeWidth } } },
                    ],
                }),
            ],
            [
                'axis line',
                'axes.x.line.lineDash',
                (lineDash, strokeWidth) => ({
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                    axes: { x: { type: 'category', position: 'bottom', line: { lineDash, strokeWidth } } },
                }),
            ],
            [
                'axis grid line',
                'axes.y.gridLine.style[0].lineDash',
                (lineDash, strokeWidth) => ({
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                    axes: { y: { type: 'number', position: 'left', gridLine: { style: [{ lineDash, strokeWidth }] } } },
                }),
            ],
            [
                'cross line',
                'axes.x.crossLines[0].lineDash',
                (lineDash, strokeWidth) => ({
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                    axes: {
                        x: {
                            type: 'category',
                            position: 'bottom',
                            crossLines: [{ type: 'line', value: 'a', lineDash, strokeWidth }],
                        },
                    },
                }),
            ],
        ];

        // `long-dash-dot-dot` is [7, 2, 1, 2, 1, 2] in multiples of the stroke width. Rendering: `chart/lineDash.test.ts`.
        it.each(LOCATIONS)(
            'resolves a stock dash name on a %s, scaled by its strokeWidth, and not an array',
            (_, path, build) => {
                const named = prepareOptions<AgCartesianChartOptions>(build('long-dash-dot-dot' as never, 3));
                expect(optionAt(named, path)).toEqual([21, 6, 3, 6, 3, 6]);

                const array = prepareOptions<AgCartesianChartOptions>(build([6, 4] as never, 3));
                expect(optionAt(array, path)).toEqual([6, 4]);
                expect(warnings()).toEqual([]);
            }
        );

        const SERIES: AgCartesianChartOptions['series'] = [{ type: 'line', xKey: 'x', yKey: 'y' }];
        const CROSS_LINE_AXES: AgCartesianChartOptions['axes'] = {
            x: { type: 'category', position: 'bottom', crossLines: [{ type: 'line', value: 'a' }] },
        };

        const OTHER_ROUTES: Array<[string, string, (lineDash: never) => AgCartesianChartOptions]> = [
            [
                'a theme override on an axis position',
                'axes.x.line.lineDash',
                (lineDash) => ({
                    series: SERIES,
                    axes: { x: { type: 'category', position: 'bottom' } },
                    theme: { overrides: { common: { axes: { category: { bottom: { line: { lineDash } } } } } } },
                }),
            ],
            [
                'a theme override on a cross line type',
                'axes.x.crossLines[0].lineDash',
                (lineDash) => ({
                    series: SERIES,
                    axes: CROSS_LINE_AXES,
                    theme: { overrides: { common: { axes: { category: { crossLines: { line: { lineDash } } } } } } },
                }),
            ],
        ];

        it.each(OTHER_ROUTES)('resolves a stock dash name from %s, and an array unchanged', (_, path, build) => {
            const named = prepareOptions<AgCartesianChartOptions>(build('dash' as never));
            expect(optionAt(named, path)).toEqual([3, 2]);

            const array = prepareOptions<AgCartesianChartOptions>(build([7, 3] as never));
            expect(optionAt(array, path)).toEqual([7, 3]);
            expect(warnings()).toEqual([]);
        });

        it('resolves a theme override operator to the dash it stands for', () => {
            const resolve = (lineDash: unknown, seriesDash?: number[]) =>
                optionAt(
                    prepareOptions<AgCartesianChartOptions>({
                        series: [{ ...SERIES[0], lineDash: seriesDash } as never],
                        theme: { overrides: { line: { series: { lineDash } } } } as never,
                    }),
                    'series[0].lineDash'
                );

            expect(resolve({ $if: [true, [9, 9], [1, 1]] })).toEqual([9, 9]);
            // A series line is 2px wide by default.
            expect(resolve({ $if: [true, 'dash', 'dot'] })).toEqual([6, 4]);
            expect(resolve({ $if: [true, [9, 9], [1, 1]] }, [4])).toEqual([4, 9]);
        });

        it('scales a stock dash name in the legend disabled style by the legend line strokeWidth, else 2', () => {
            const resolve = (line: object) =>
                optionAt(
                    prepareOptions<AgCartesianChartOptions>({
                        series: SERIES,
                        legend: { item: { line: { ...line, disabledStyle: { lineDash: 'dash' as never } } } },
                    }),
                    'legend.item.line.disabledStyle.lineDash'
                );

            expect(resolve({})).toEqual([6, 4]);
            expect(resolve({ strokeWidth: 3 })).toEqual([9, 6]);
            expect(warnings()).toEqual([]);
        });

        it('scales a stock dash name as if the strokeWidth were 1 when it is unset (1 on an axis line) or zero', () => {
            for (const strokeWidth of [undefined, 0]) {
                const options = prepareOptions<AgCartesianChartOptions>({
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                    axes: { x: { type: 'category', position: 'bottom', line: { lineDash: 'dash-dot', strokeWidth } } },
                });
                expect(optionAt(options, 'axes.x.line.lineDash'), `strokeWidth ${strokeWidth}`).toEqual([
                    3, 1.5, 1, 1.5,
                ]);
            }
        });

        it('rejects an unknown dash name at every location and drops it', () => {
            for (const [location, path, build] of LOCATIONS) {
                (console.warn as Mock).mockClear();
                const options = prepareOptions<AgCartesianChartOptions>(build(invalidOption('wavy')));

                // The reported path carries the cross line's discriminator.
                const reportedPath = path.replace('crossLines[0]', 'crossLines[0][type=line]');
                const expected = `Option \`${reportedPath}\` cannot be set to \`"wavy"\``;
                expect(
                    warnings().some((m) => m.includes(expected)),
                    location
                ).toBe(true);
                expect(optionAt(options, path), location).not.toBe('wavy');
            }
            expect(warnings().some((m) => m.includes("'solid'") && m.includes("'long-dash-dash-dash'"))).toBe(true);
        });
    });

    describe('highlight.mode and tooltip.mode defaults', () => {
        type Modes = { tooltip?: AgTooltipMode; highlight?: AgChartHighlightMode };
        const bar = (count: number) =>
            Array.from({ length: count }, (_, i) => ({ type: 'bar' as const, xKey: 'x', yKey: `y${i}` }));
        const scatter = (count: number) =>
            Array.from({ length: count }, (_, i) => ({ type: 'scatter' as const, xKey: 'x', yKey: `y${i}` }));
        const pie = (count: number) => Array.from({ length: count }, () => ({ type: 'pie' as const, angleKey: 'v' }));
        const withModes = ({ tooltip, highlight }: Modes) => ({
            ...(tooltip == null ? {} : { tooltip: { mode: tooltip } }),
            ...(highlight == null ? {} : { highlight: { mode: highlight } }),
        });

        it.each([
            ['1 bar series', bar(1)],
            ['2 bar series', bar(2)],
            ['3 bar series', bar(3)],
            ['4 bar series', bar(4)],
            ['2 scatter series', scatter(2)],
            ['1 pie series', pie(1)],
            ['2 pie series', pie(2)],
        ])('resolves both modes to single when neither is set: %s', (_, series) => {
            const options = prepareOptions({ series } as AgChartOptions);

            expect(console.warn).not.toHaveBeenCalled();
            expect(optionAt(options, 'tooltip.mode')).toBe('single');
            expect(optionAt(options, 'highlight.mode')).toBe('single');
        });

        it.each([
            [{ tooltip: 'shared' }, 2, { tooltip: 'shared', highlight: 'shared' }],
            [{ tooltip: 'shared' }, 5, { tooltip: 'shared', highlight: 'shared' }],
            [{ tooltip: 'single' }, 2, { tooltip: 'single', highlight: 'single' }],
            [{ tooltip: 'single' }, 5, { tooltip: 'single', highlight: 'single' }],
            [{ tooltip: 'compact' }, 2, { tooltip: 'compact', highlight: 'single' }],
            [{ tooltip: 'compact' }, 5, { tooltip: 'compact', highlight: 'single' }],
            [{ highlight: 'shared' }, 2, { tooltip: 'shared', highlight: 'shared' }],
            [{ highlight: 'shared' }, 5, { tooltip: 'shared', highlight: 'shared' }],
            [{ highlight: 'single' }, 2, { tooltip: 'single', highlight: 'single' }],
            [{ highlight: 'single' }, 5, { tooltip: 'single', highlight: 'single' }],
            [{ tooltip: 'shared', highlight: 'single' }, 2, { tooltip: 'shared', highlight: 'single' }],
            [{ tooltip: 'shared', highlight: 'single' }, 5, { tooltip: 'shared', highlight: 'single' }],
            [{ tooltip: 'single', highlight: 'shared' }, 2, { tooltip: 'single', highlight: 'shared' }],
            [{ tooltip: 'single', highlight: 'shared' }, 5, { tooltip: 'single', highlight: 'shared' }],
        ] as [Modes, number, Required<Modes>][])('resolves %o on %i bar series to %o', (modes, count, expected) => {
            const options = prepareOptions({ series: bar(count), ...withModes(modes) } as AgChartOptions);

            expect(console.warn).not.toHaveBeenCalled();
            expect(optionAt(options, 'tooltip.mode')).toBe(expected.tooltip);
            expect(optionAt(options, 'highlight.mode')).toBe(expected.highlight);
        });

        it.each([
            ['tooltip', { tooltip: 'single' }, 'single'],
            ['highlight', { highlight: 'shared' }, 'shared'],
        ] as [string, Modes, AgTooltipMode][])('follows a pie chart %s.mode set on its own', (_, modes, expected) => {
            const options = prepareOptions({ series: pie(4), ...withModes(modes) } as AgChartOptions);

            expect(optionAt(options, 'tooltip.mode')).toBe(expected);
            expect(optionAt(options, 'highlight.mode')).toBe(expected);
        });

        it('falls back to single highlighting for an invalid tooltip.mode', () => {
            const options = prepareOptions({
                series: bar(2),
                tooltip: { mode: invalidOption('invalid') },
            } as AgChartOptions);

            expect(optionAt(options, 'highlight.mode')).toBe('single');
        });
    });

    describe('circular opaque payloads (CRT-1143 regression)', () => {
        // A `context` may hold self-references (AG Grid's cross-filter passes a component instance), so
        // the `update()` diff walk must skip these opaque pass-throughs by name or it overflows the stack.
        class CrossFilterContext {
            readonly self = this;
            readonly gui: { owner: CrossFilterContext };
            constructor() {
                this.gui = { owner: this };
            }
        }

        const lineOptions = (): AgChartOptions => ({
            series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
        });

        it('survives a full update() when the context payload reference changes', () => {
            const base = new ChartOptions(
                { ...lineOptions(), context: new CrossFilterContext() } as AgChartOptions,
                {} as AgChartOptions,
                {},
                {},
                {}
            );

            const nextContext = new CrossFilterContext();
            let updated!: ChartOptions;
            expect(() => {
                updated = new ChartOptions(
                    base,
                    { ...lineOptions(), context: nextContext } as AgChartOptions,
                    {},
                    {},
                    {}
                );
            }).not.toThrow();
            expect(updated.processedOptions.context).toBe(nextContext);
        });

        it('survives a full update() when a circular context is newly introduced', () => {
            const base = new ChartOptions(lineOptions(), {} as AgChartOptions, {}, {}, {});

            const context = new CrossFilterContext();
            let updated!: ChartOptions;
            expect(() => {
                updated = new ChartOptions(base, { ...lineOptions(), context } as AgChartOptions, {}, {}, {});
            }).not.toThrow();
            expect(updated.processedOptions.context).toBe(context);
        });

        it('survives a full update() when context is a self-referential plain object', () => {
            const base = new ChartOptions(lineOptions(), {} as AgChartOptions, {}, {}, {});

            const context: Record<string, unknown> = {};
            context.context = context;
            let updated!: ChartOptions;
            expect(() => {
                updated = new ChartOptions(base, { ...lineOptions(), context } as AgChartOptions, {}, {}, {});
            }).not.toThrow();
            expect(updated.processedOptions.context).toBe(context);
        });
    });

    describe('#processSeriesOptions', () => {
        it('Simple series options processing works as expected', () => {
            const { series: options } = prepareOptions({ series: seriesOptions });

            expect(options).toMatchInlineSnapshot(`
              [
                {
                  "cornerRadius": 0,
                  "cursor": "default",
                  "direction": "vertical",
                  "fill": "pink",
                  "fillOpacity": 1,
                  "gap": 0,
                  "glow": {
                    "blur": 1,
                    "enabled": false,
                    "fillOpacity": 0.6,
                    "gap": 1,
                    "spread": 2,
                  },
                  "highlight": {
                    "bringToFront": true,
                    "enabled": true,
                    "highlightedItem": {
                      "glow": {
                        "enabled": true,
                      },
                    },
                    "highlightedSeries": {
                      "glow": {
                        "enabled": false,
                      },
                    },
                    "unhighlightedItem": {
                      "glow": {
                        "enabled": false,
                      },
                      "opacity": 1,
                    },
                    "unhighlightedSeries": {
                      "glow": {
                        "enabled": false,
                      },
                      "opacity": 0.5,
                    },
                  },
                  "itemPadding": 2,
                  "label": {
                    "border": {
                      "enabled": false,
                      "stroke": "rgba(24, 29, 31, 0.08)",
                      "strokeWidth": 1,
                    },
                    "collision": {
                      "alwaysShow": false,
                      "collideWith": {
                        "shapes": false,
                      },
                      "threshold": 4,
                    },
                    "cornerRadius": 4,
                    "enabled": false,
                    "fontFamily": ""IBM Plex Sans", -apple-system, "system-ui", "Segoe UI", Roboto, Oxygen-Sans, Ubuntu, Cantarell, "Helvetica Neue", sans-serif",
                    "fontSize": 12,
                    "fontWeight": 400,
                    "insideStyle": {
                      "border": {
                        "enabled": false,
                      },
                      "color": "#ffffff",
                    },
                    "outsideStyle": {
                      "border": {
                        "enabled": false,
                      },
                      "color": "#181d1f",
                    },
                    "padding": 8,
                    "placement": [
                      "inside-center",
                      "outside-end",
                    ],
                    "spacing": 8,
                    "truncate": false,
                    "wrapping": "on-space",
                  },
                  "lineDash": [
                    0,
                  ],
                  "lineDashOffset": 0,
                  "nodeClickRange": "exact",
                  "segmentation": {
                    "enabled": false,
                    "key": "x",
                  },
                  "selection": {
                    "containment": "any",
                    "enabled": false,
                    "selectedItem": {
                      "opacity": 1,
                      "strokeWidth": 2,
                    },
                    "unselectedItem": {
                      "opacity": 0.5,
                    },
                    "unselectedSeries": {
                      "opacity": 0.5,
                    },
                  },
                  "seriesGrouping": {
                    "groupCount": 4,
                    "groupId": "bar-quarter-grouped",
                    "groupIndex": 0,
                    "stackCount": 0,
                    "stackIndex": 0,
                  },
                  "shadow": {
                    "blur": 5,
                    "enabled": false,
                    "fill": "#000",
                    "fillOpacity": 0.5,
                    "xOffset": 3,
                    "yOffset": 3,
                  },
                  "showInLegend": true,
                  "stroke": "#2b5c95",
                  "strokeOpacity": 1,
                  "strokeWidth": 0,
                  "tooltip": {
                    "interaction": {
                      "enabled": false,
                    },
                    "position": {
                      "anchorTo": "pointer",
                      "offset": 12,
                      "xOffset": 0,
                      "yOffset": 0,
                    },
                    "range": "exact",
                  },
                  "type": "bar",
                  "visible": true,
                  "xKey": "quarter",
                  "yKey": "iphone",
                  "yName": "IPhone",
                },
                {
                  "cornerRadius": 0,
                  "cursor": "default",
                  "direction": "vertical",
                  "fill": "red",
                  "fillOpacity": 1,
                  "gap": 0,
                  "glow": {
                    "blur": 1,
                    "enabled": false,
                    "fillOpacity": 0.6,
                    "gap": 1,
                    "spread": 2,
                  },
                  "highlight": {
                    "bringToFront": true,
                    "enabled": true,
                    "highlightedItem": {
                      "glow": {
                        "enabled": true,
                      },
                    },
                    "highlightedSeries": {
                      "glow": {
                        "enabled": false,
                      },
                    },
                    "unhighlightedItem": {
                      "glow": {
                        "enabled": false,
                      },
                      "opacity": 1,
                    },
                    "unhighlightedSeries": {
                      "glow": {
                        "enabled": false,
                      },
                      "opacity": 0.5,
                    },
                  },
                  "itemPadding": 2,
                  "label": {
                    "border": {
                      "enabled": false,
                      "stroke": "rgba(24, 29, 31, 0.08)",
                      "strokeWidth": 1,
                    },
                    "collision": {
                      "alwaysShow": false,
                      "collideWith": {
                        "shapes": false,
                      },
                      "threshold": 4,
                    },
                    "cornerRadius": 4,
                    "enabled": false,
                    "fontFamily": ""IBM Plex Sans", -apple-system, "system-ui", "Segoe UI", Roboto, Oxygen-Sans, Ubuntu, Cantarell, "Helvetica Neue", sans-serif",
                    "fontSize": 12,
                    "fontWeight": 400,
                    "insideStyle": {
                      "border": {
                        "enabled": false,
                      },
                      "color": "#ffffff",
                    },
                    "outsideStyle": {
                      "border": {
                        "enabled": false,
                      },
                      "color": "#181d1f",
                    },
                    "padding": 8,
                    "placement": [
                      "inside-center",
                      "outside-end",
                    ],
                    "spacing": 8,
                    "truncate": false,
                    "wrapping": "on-space",
                  },
                  "lineDash": [
                    0,
                  ],
                  "lineDashOffset": 0,
                  "nodeClickRange": "exact",
                  "segmentation": {
                    "enabled": false,
                    "key": "x",
                  },
                  "selection": {
                    "containment": "any",
                    "enabled": false,
                    "selectedItem": {
                      "opacity": 1,
                      "strokeWidth": 2,
                    },
                    "unselectedItem": {
                      "opacity": 0.5,
                    },
                    "unselectedSeries": {
                      "opacity": 0.5,
                    },
                  },
                  "seriesGrouping": {
                    "groupCount": 4,
                    "groupId": "bar-quarter-grouped",
                    "groupIndex": 1,
                    "stackCount": 0,
                    "stackIndex": 0,
                  },
                  "shadow": {
                    "blur": 5,
                    "enabled": false,
                    "fill": "#000",
                    "fillOpacity": 0.5,
                    "xOffset": 3,
                    "yOffset": 3,
                  },
                  "showInLegend": false,
                  "stroke": "#cc6f10",
                  "strokeOpacity": 1,
                  "strokeWidth": 0,
                  "tooltip": {
                    "interaction": {
                      "enabled": false,
                    },
                    "position": {
                      "anchorTo": "pointer",
                      "offset": 12,
                      "xOffset": 0,
                      "yOffset": 0,
                    },
                    "range": "exact",
                  },
                  "type": "bar",
                  "visible": true,
                  "xKey": "quarter",
                  "yKey": "mac",
                  "yName": "Mac",
                },
                {
                  "cornerRadius": 0,
                  "cursor": "default",
                  "direction": "vertical",
                  "fill": "#459d55",
                  "fillOpacity": 1,
                  "gap": 0,
                  "glow": {
                    "blur": 1,
                    "enabled": false,
                    "fillOpacity": 0.6,
                    "gap": 1,
                    "spread": 2,
                  },
                  "highlight": {
                    "bringToFront": true,
                    "enabled": true,
                    "highlightedItem": {
                      "glow": {
                        "enabled": true,
                      },
                    },
                    "highlightedSeries": {
                      "glow": {
                        "enabled": false,
                      },
                    },
                    "unhighlightedItem": {
                      "glow": {
                        "enabled": false,
                      },
                      "opacity": 1,
                    },
                    "unhighlightedSeries": {
                      "glow": {
                        "enabled": false,
                      },
                      "opacity": 0.5,
                    },
                  },
                  "itemPadding": 2,
                  "label": {
                    "border": {
                      "enabled": false,
                      "stroke": "rgba(24, 29, 31, 0.08)",
                      "strokeWidth": 1,
                    },
                    "collision": {
                      "alwaysShow": false,
                      "collideWith": {
                        "shapes": false,
                      },
                      "threshold": 4,
                    },
                    "cornerRadius": 4,
                    "enabled": false,
                    "fontFamily": ""IBM Plex Sans", -apple-system, "system-ui", "Segoe UI", Roboto, Oxygen-Sans, Ubuntu, Cantarell, "Helvetica Neue", sans-serif",
                    "fontSize": 12,
                    "fontWeight": 400,
                    "insideStyle": {
                      "border": {
                        "enabled": false,
                      },
                      "color": "#ffffff",
                    },
                    "outsideStyle": {
                      "border": {
                        "enabled": false,
                      },
                      "color": "#181d1f",
                    },
                    "padding": 8,
                    "placement": [
                      "inside-center",
                      "outside-end",
                    ],
                    "spacing": 8,
                    "truncate": false,
                    "wrapping": "on-space",
                  },
                  "lineDash": [
                    0,
                  ],
                  "lineDashOffset": 0,
                  "nodeClickRange": "exact",
                  "segmentation": {
                    "enabled": false,
                    "key": "x",
                  },
                  "selection": {
                    "containment": "any",
                    "enabled": false,
                    "selectedItem": {
                      "opacity": 1,
                      "strokeWidth": 2,
                    },
                    "unselectedItem": {
                      "opacity": 0.5,
                    },
                    "unselectedSeries": {
                      "opacity": 0.5,
                    },
                  },
                  "seriesGrouping": {
                    "groupCount": 4,
                    "groupId": "bar-quarter-grouped",
                    "groupIndex": 2,
                    "stackCount": 0,
                    "stackIndex": 0,
                  },
                  "shadow": {
                    "blur": 5,
                    "enabled": false,
                    "fill": "#000",
                    "fillOpacity": 0.5,
                    "xOffset": 3,
                    "yOffset": 3,
                  },
                  "showInLegend": true,
                  "stroke": "#1e652e",
                  "strokeOpacity": 1,
                  "strokeWidth": 0,
                  "tooltip": {
                    "interaction": {
                      "enabled": false,
                    },
                    "position": {
                      "anchorTo": "pointer",
                      "offset": 12,
                      "xOffset": 0,
                      "yOffset": 0,
                    },
                    "range": "exact",
                  },
                  "type": "bar",
                  "visible": true,
                  "xKey": "quarter",
                  "yKey": "wearables",
                  "yName": "Wearables",
                },
                {
                  "cornerRadius": 0,
                  "cursor": "default",
                  "direction": "vertical",
                  "fill": "#34bfe1",
                  "fillOpacity": 1,
                  "gap": 0,
                  "glow": {
                    "blur": 1,
                    "enabled": false,
                    "fillOpacity": 0.6,
                    "gap": 1,
                    "spread": 2,
                  },
                  "highlight": {
                    "bringToFront": true,
                    "enabled": true,
                    "highlightedItem": {
                      "glow": {
                        "enabled": true,
                      },
                    },
                    "highlightedSeries": {
                      "glow": {
                        "enabled": false,
                      },
                    },
                    "unhighlightedItem": {
                      "glow": {
                        "enabled": false,
                      },
                      "opacity": 1,
                    },
                    "unhighlightedSeries": {
                      "glow": {
                        "enabled": false,
                      },
                      "opacity": 0.5,
                    },
                  },
                  "itemPadding": 2,
                  "label": {
                    "border": {
                      "enabled": false,
                      "stroke": "rgba(24, 29, 31, 0.08)",
                      "strokeWidth": 1,
                    },
                    "collision": {
                      "alwaysShow": false,
                      "collideWith": {
                        "shapes": false,
                      },
                      "threshold": 4,
                    },
                    "cornerRadius": 4,
                    "enabled": false,
                    "fontFamily": ""IBM Plex Sans", -apple-system, "system-ui", "Segoe UI", Roboto, Oxygen-Sans, Ubuntu, Cantarell, "Helvetica Neue", sans-serif",
                    "fontSize": 12,
                    "fontWeight": 400,
                    "insideStyle": {
                      "border": {
                        "enabled": false,
                      },
                      "color": "#ffffff",
                    },
                    "outsideStyle": {
                      "border": {
                        "enabled": false,
                      },
                      "color": "#181d1f",
                    },
                    "padding": 8,
                    "placement": [
                      "inside-center",
                      "outside-end",
                    ],
                    "spacing": 8,
                    "truncate": false,
                    "wrapping": "on-space",
                  },
                  "lineDash": [
                    0,
                  ],
                  "lineDashOffset": 0,
                  "nodeClickRange": "exact",
                  "segmentation": {
                    "enabled": false,
                    "key": "x",
                  },
                  "selection": {
                    "containment": "any",
                    "enabled": false,
                    "selectedItem": {
                      "opacity": 1,
                      "strokeWidth": 2,
                    },
                    "unselectedItem": {
                      "opacity": 0.5,
                    },
                    "unselectedSeries": {
                      "opacity": 0.5,
                    },
                  },
                  "seriesGrouping": {
                    "groupCount": 4,
                    "groupId": "bar-quarter-grouped",
                    "groupIndex": 3,
                    "stackCount": 0,
                    "stackIndex": 0,
                  },
                  "shadow": {
                    "blur": 5,
                    "enabled": false,
                    "fill": "#000",
                    "fillOpacity": 0.5,
                    "xOffset": 3,
                    "yOffset": 3,
                  },
                  "showInLegend": false,
                  "stroke": "#18859e",
                  "strokeOpacity": 1,
                  "strokeWidth": 0,
                  "tooltip": {
                    "interaction": {
                      "enabled": false,
                    },
                    "position": {
                      "anchorTo": "pointer",
                      "offset": 12,
                      "xOffset": 0,
                      "yOffset": 0,
                    },
                    "range": "exact",
                  },
                  "type": "bar",
                  "visible": true,
                  "xKey": "quarter",
                  "yKey": "services",
                  "yName": "Services",
                },
                {
                  "connectMissingData": false,
                  "cursor": "default",
                  "highlight": {
                    "bringToFront": true,
                    "enabled": true,
                    "highlightedItem": {
                      "glow": {
                        "enabled": true,
                      },
                    },
                    "highlightedSeries": {
                      "glow": {
                        "enabled": false,
                      },
                    },
                    "unhighlightedItem": {
                      "glow": {
                        "enabled": false,
                      },
                      "opacity": 1,
                    },
                    "unhighlightedSeries": {
                      "glow": {
                        "enabled": false,
                      },
                      "opacity": 0.3,
                    },
                  },
                  "interpolation": {
                    "type": "linear",
                  },
                  "itemPadding": 2,
                  "label": {
                    "border": {
                      "enabled": false,
                      "stroke": "rgba(24, 29, 31, 0.08)",
                      "strokeWidth": 1,
                    },
                    "collision": {
                      "alwaysShow": false,
                      "collideWith": {
                        "seriesArea": true,
                      },
                    },
                    "cornerRadius": 4,
                    "enabled": false,
                    "fontFamily": ""IBM Plex Sans", -apple-system, "system-ui", "Segoe UI", Roboto, Oxygen-Sans, Ubuntu, Cantarell, "Helvetica Neue", sans-serif",
                    "fontSize": 12,
                    "fontWeight": 400,
                    "insideStyle": {
                      "border": {
                        "enabled": false,
                      },
                      "color": "#ffffff",
                    },
                    "outsideStyle": {
                      "border": {
                        "enabled": false,
                      },
                      "color": "#181d1f",
                    },
                    "padding": 8,
                    "placement": [
                      "top",
                      "bottom",
                      "right",
                      "left",
                    ],
                    "truncate": false,
                    "wrapping": "on-space",
                  },
                  "lineDash": [
                    0,
                  ],
                  "lineDashOffset": 0,
                  "marker": {
                    "enabled": true,
                    "fill": "#e1cc00",
                    "fillOpacity": 1,
                    "glow": {
                      "blur": 1,
                      "enabled": false,
                      "fillOpacity": 0.6,
                      "gap": 1,
                      "spread": 2,
                    },
                    "lineDash": [
                      0,
                    ],
                    "lineDashOffset": 0,
                    "shadow": {
                      "blur": 5,
                      "enabled": false,
                      "fill": "#000",
                      "fillOpacity": 0.5,
                      "xOffset": 3,
                      "yOffset": 3,
                    },
                    "shape": "circle",
                    "size": 7,
                    "stroke": "#a69400",
                    "strokeOpacity": 1,
                    "strokeWidth": 0,
                  },
                  "nodeClickRange": "exact",
                  "segmentation": {
                    "enabled": false,
                    "key": "x",
                  },
                  "selection": {
                    "containment": "any",
                    "enabled": false,
                    "selectedItem": {
                      "opacity": 1,
                      "strokeWidth": 2,
                    },
                    "unselectedItem": {
                      "opacity": 0.3,
                    },
                    "unselectedSeries": {
                      "opacity": 0.3,
                    },
                  },
                  "showInLegend": true,
                  "stroke": "#e1cc00",
                  "strokeOpacity": 1,
                  "strokeWidth": 2,
                  "tooltip": {
                    "interaction": {
                      "enabled": false,
                    },
                    "position": {
                      "anchorTo": "node",
                      "offset": 12,
                      "xOffset": 0,
                      "yOffset": 0,
                    },
                    "range": "nearest",
                  },
                  "type": "line",
                  "visible": true,
                  "xKey": "quarter",
                  "yKey": "mac",
                  "yName": "Mac",
                },
                {
                  "connectMissingData": false,
                  "cursor": "default",
                  "highlight": {
                    "bringToFront": true,
                    "enabled": true,
                    "highlightedItem": {
                      "glow": {
                        "enabled": true,
                      },
                    },
                    "highlightedSeries": {
                      "glow": {
                        "enabled": false,
                      },
                    },
                    "unhighlightedItem": {
                      "glow": {
                        "enabled": false,
                      },
                      "opacity": 1,
                    },
                    "unhighlightedSeries": {
                      "glow": {
                        "enabled": false,
                      },
                      "opacity": 0.3,
                    },
                  },
                  "interpolation": {
                    "type": "linear",
                  },
                  "itemPadding": 2,
                  "label": {
                    "border": {
                      "enabled": false,
                      "stroke": "rgba(24, 29, 31, 0.08)",
                      "strokeWidth": 1,
                    },
                    "collision": {
                      "alwaysShow": false,
                      "collideWith": {
                        "seriesArea": true,
                      },
                    },
                    "cornerRadius": 4,
                    "enabled": false,
                    "fontFamily": ""IBM Plex Sans", -apple-system, "system-ui", "Segoe UI", Roboto, Oxygen-Sans, Ubuntu, Cantarell, "Helvetica Neue", sans-serif",
                    "fontSize": 12,
                    "fontWeight": 400,
                    "insideStyle": {
                      "border": {
                        "enabled": false,
                      },
                      "color": "#ffffff",
                    },
                    "outsideStyle": {
                      "border": {
                        "enabled": false,
                      },
                      "color": "#181d1f",
                    },
                    "padding": 8,
                    "placement": [
                      "top",
                      "bottom",
                      "right",
                      "left",
                    ],
                    "truncate": false,
                    "wrapping": "on-space",
                  },
                  "lineDash": [
                    0,
                  ],
                  "lineDashOffset": 0,
                  "marker": {
                    "enabled": true,
                    "fill": "#9669cb",
                    "fillOpacity": 1,
                    "glow": {
                      "blur": 1,
                      "enabled": false,
                      "fillOpacity": 0.6,
                      "gap": 1,
                      "spread": 2,
                    },
                    "lineDash": [
                      0,
                    ],
                    "lineDashOffset": 0,
                    "shadow": {
                      "blur": 5,
                      "enabled": false,
                      "fill": "#000",
                      "fillOpacity": 0.5,
                      "xOffset": 3,
                      "yOffset": 3,
                    },
                    "shape": "circle",
                    "size": 7,
                    "stroke": "#603c88",
                    "strokeOpacity": 1,
                    "strokeWidth": 0,
                  },
                  "nodeClickRange": "exact",
                  "segmentation": {
                    "enabled": false,
                    "key": "x",
                  },
                  "selection": {
                    "containment": "any",
                    "enabled": false,
                    "selectedItem": {
                      "opacity": 1,
                      "strokeWidth": 2,
                    },
                    "unselectedItem": {
                      "opacity": 0.3,
                    },
                    "unselectedSeries": {
                      "opacity": 0.3,
                    },
                  },
                  "showInLegend": true,
                  "stroke": "#9669cb",
                  "strokeOpacity": 1,
                  "strokeWidth": 2,
                  "tooltip": {
                    "interaction": {
                      "enabled": false,
                    },
                    "position": {
                      "anchorTo": "node",
                      "offset": 12,
                      "xOffset": 0,
                      "yOffset": 0,
                    },
                    "range": "nearest",
                  },
                  "type": "line",
                  "visible": true,
                  "xKey": "quarter",
                  "yKey": "iphone",
                  "yName": "IPhone",
                },
              ]
            `);
        });

        it('Series options with grouped columns processing works as expected', () => {
            const { series: options } = prepareOptions({
                series: seriesOptions.map((s) => (s.type === 'bar' ? { ...s, grouped: true } : s)),
            });

            expect(options).toMatchInlineSnapshot(`
              [
                {
                  "cornerRadius": 0,
                  "cursor": "default",
                  "direction": "vertical",
                  "fill": "pink",
                  "fillOpacity": 1,
                  "gap": 0,
                  "glow": {
                    "blur": 1,
                    "enabled": false,
                    "fillOpacity": 0.6,
                    "gap": 1,
                    "spread": 2,
                  },
                  "highlight": {
                    "bringToFront": true,
                    "enabled": true,
                    "highlightedItem": {
                      "glow": {
                        "enabled": true,
                      },
                    },
                    "highlightedSeries": {
                      "glow": {
                        "enabled": false,
                      },
                    },
                    "unhighlightedItem": {
                      "glow": {
                        "enabled": false,
                      },
                      "opacity": 1,
                    },
                    "unhighlightedSeries": {
                      "glow": {
                        "enabled": false,
                      },
                      "opacity": 0.5,
                    },
                  },
                  "itemPadding": 2,
                  "label": {
                    "border": {
                      "enabled": false,
                      "stroke": "rgba(24, 29, 31, 0.08)",
                      "strokeWidth": 1,
                    },
                    "collision": {
                      "alwaysShow": false,
                      "collideWith": {
                        "shapes": false,
                      },
                      "threshold": 4,
                    },
                    "cornerRadius": 4,
                    "enabled": false,
                    "fontFamily": ""IBM Plex Sans", -apple-system, "system-ui", "Segoe UI", Roboto, Oxygen-Sans, Ubuntu, Cantarell, "Helvetica Neue", sans-serif",
                    "fontSize": 12,
                    "fontWeight": 400,
                    "insideStyle": {
                      "border": {
                        "enabled": false,
                      },
                      "color": "#ffffff",
                    },
                    "outsideStyle": {
                      "border": {
                        "enabled": false,
                      },
                      "color": "#181d1f",
                    },
                    "padding": 8,
                    "placement": [
                      "inside-center",
                      "outside-end",
                    ],
                    "spacing": 8,
                    "truncate": false,
                    "wrapping": "on-space",
                  },
                  "lineDash": [
                    0,
                  ],
                  "lineDashOffset": 0,
                  "nodeClickRange": "exact",
                  "segmentation": {
                    "enabled": false,
                    "key": "x",
                  },
                  "selection": {
                    "containment": "any",
                    "enabled": false,
                    "selectedItem": {
                      "opacity": 1,
                      "strokeWidth": 2,
                    },
                    "unselectedItem": {
                      "opacity": 0.5,
                    },
                    "unselectedSeries": {
                      "opacity": 0.5,
                    },
                  },
                  "seriesGrouping": {
                    "groupCount": 4,
                    "groupId": "bar-quarter-grouped",
                    "groupIndex": 0,
                    "stackCount": 0,
                    "stackIndex": 0,
                  },
                  "shadow": {
                    "blur": 5,
                    "enabled": false,
                    "fill": "#000",
                    "fillOpacity": 0.5,
                    "xOffset": 3,
                    "yOffset": 3,
                  },
                  "showInLegend": true,
                  "stroke": "#2b5c95",
                  "strokeOpacity": 1,
                  "strokeWidth": 0,
                  "tooltip": {
                    "interaction": {
                      "enabled": false,
                    },
                    "position": {
                      "anchorTo": "pointer",
                      "offset": 12,
                      "xOffset": 0,
                      "yOffset": 0,
                    },
                    "range": "exact",
                  },
                  "type": "bar",
                  "visible": true,
                  "xKey": "quarter",
                  "yKey": "iphone",
                  "yName": "IPhone",
                },
                {
                  "cornerRadius": 0,
                  "cursor": "default",
                  "direction": "vertical",
                  "fill": "red",
                  "fillOpacity": 1,
                  "gap": 0,
                  "glow": {
                    "blur": 1,
                    "enabled": false,
                    "fillOpacity": 0.6,
                    "gap": 1,
                    "spread": 2,
                  },
                  "highlight": {
                    "bringToFront": true,
                    "enabled": true,
                    "highlightedItem": {
                      "glow": {
                        "enabled": true,
                      },
                    },
                    "highlightedSeries": {
                      "glow": {
                        "enabled": false,
                      },
                    },
                    "unhighlightedItem": {
                      "glow": {
                        "enabled": false,
                      },
                      "opacity": 1,
                    },
                    "unhighlightedSeries": {
                      "glow": {
                        "enabled": false,
                      },
                      "opacity": 0.5,
                    },
                  },
                  "itemPadding": 2,
                  "label": {
                    "border": {
                      "enabled": false,
                      "stroke": "rgba(24, 29, 31, 0.08)",
                      "strokeWidth": 1,
                    },
                    "collision": {
                      "alwaysShow": false,
                      "collideWith": {
                        "shapes": false,
                      },
                      "threshold": 4,
                    },
                    "cornerRadius": 4,
                    "enabled": false,
                    "fontFamily": ""IBM Plex Sans", -apple-system, "system-ui", "Segoe UI", Roboto, Oxygen-Sans, Ubuntu, Cantarell, "Helvetica Neue", sans-serif",
                    "fontSize": 12,
                    "fontWeight": 400,
                    "insideStyle": {
                      "border": {
                        "enabled": false,
                      },
                      "color": "#ffffff",
                    },
                    "outsideStyle": {
                      "border": {
                        "enabled": false,
                      },
                      "color": "#181d1f",
                    },
                    "padding": 8,
                    "placement": [
                      "inside-center",
                      "outside-end",
                    ],
                    "spacing": 8,
                    "truncate": false,
                    "wrapping": "on-space",
                  },
                  "lineDash": [
                    0,
                  ],
                  "lineDashOffset": 0,
                  "nodeClickRange": "exact",
                  "segmentation": {
                    "enabled": false,
                    "key": "x",
                  },
                  "selection": {
                    "containment": "any",
                    "enabled": false,
                    "selectedItem": {
                      "opacity": 1,
                      "strokeWidth": 2,
                    },
                    "unselectedItem": {
                      "opacity": 0.5,
                    },
                    "unselectedSeries": {
                      "opacity": 0.5,
                    },
                  },
                  "seriesGrouping": {
                    "groupCount": 4,
                    "groupId": "bar-quarter-grouped",
                    "groupIndex": 1,
                    "stackCount": 0,
                    "stackIndex": 0,
                  },
                  "shadow": {
                    "blur": 5,
                    "enabled": false,
                    "fill": "#000",
                    "fillOpacity": 0.5,
                    "xOffset": 3,
                    "yOffset": 3,
                  },
                  "showInLegend": false,
                  "stroke": "#cc6f10",
                  "strokeOpacity": 1,
                  "strokeWidth": 0,
                  "tooltip": {
                    "interaction": {
                      "enabled": false,
                    },
                    "position": {
                      "anchorTo": "pointer",
                      "offset": 12,
                      "xOffset": 0,
                      "yOffset": 0,
                    },
                    "range": "exact",
                  },
                  "type": "bar",
                  "visible": true,
                  "xKey": "quarter",
                  "yKey": "mac",
                  "yName": "Mac",
                },
                {
                  "cornerRadius": 0,
                  "cursor": "default",
                  "direction": "vertical",
                  "fill": "#459d55",
                  "fillOpacity": 1,
                  "gap": 0,
                  "glow": {
                    "blur": 1,
                    "enabled": false,
                    "fillOpacity": 0.6,
                    "gap": 1,
                    "spread": 2,
                  },
                  "highlight": {
                    "bringToFront": true,
                    "enabled": true,
                    "highlightedItem": {
                      "glow": {
                        "enabled": true,
                      },
                    },
                    "highlightedSeries": {
                      "glow": {
                        "enabled": false,
                      },
                    },
                    "unhighlightedItem": {
                      "glow": {
                        "enabled": false,
                      },
                      "opacity": 1,
                    },
                    "unhighlightedSeries": {
                      "glow": {
                        "enabled": false,
                      },
                      "opacity": 0.5,
                    },
                  },
                  "itemPadding": 2,
                  "label": {
                    "border": {
                      "enabled": false,
                      "stroke": "rgba(24, 29, 31, 0.08)",
                      "strokeWidth": 1,
                    },
                    "collision": {
                      "alwaysShow": false,
                      "collideWith": {
                        "shapes": false,
                      },
                      "threshold": 4,
                    },
                    "cornerRadius": 4,
                    "enabled": false,
                    "fontFamily": ""IBM Plex Sans", -apple-system, "system-ui", "Segoe UI", Roboto, Oxygen-Sans, Ubuntu, Cantarell, "Helvetica Neue", sans-serif",
                    "fontSize": 12,
                    "fontWeight": 400,
                    "insideStyle": {
                      "border": {
                        "enabled": false,
                      },
                      "color": "#ffffff",
                    },
                    "outsideStyle": {
                      "border": {
                        "enabled": false,
                      },
                      "color": "#181d1f",
                    },
                    "padding": 8,
                    "placement": [
                      "inside-center",
                      "outside-end",
                    ],
                    "spacing": 8,
                    "truncate": false,
                    "wrapping": "on-space",
                  },
                  "lineDash": [
                    0,
                  ],
                  "lineDashOffset": 0,
                  "nodeClickRange": "exact",
                  "segmentation": {
                    "enabled": false,
                    "key": "x",
                  },
                  "selection": {
                    "containment": "any",
                    "enabled": false,
                    "selectedItem": {
                      "opacity": 1,
                      "strokeWidth": 2,
                    },
                    "unselectedItem": {
                      "opacity": 0.5,
                    },
                    "unselectedSeries": {
                      "opacity": 0.5,
                    },
                  },
                  "seriesGrouping": {
                    "groupCount": 4,
                    "groupId": "bar-quarter-grouped",
                    "groupIndex": 2,
                    "stackCount": 0,
                    "stackIndex": 0,
                  },
                  "shadow": {
                    "blur": 5,
                    "enabled": false,
                    "fill": "#000",
                    "fillOpacity": 0.5,
                    "xOffset": 3,
                    "yOffset": 3,
                  },
                  "showInLegend": true,
                  "stroke": "#1e652e",
                  "strokeOpacity": 1,
                  "strokeWidth": 0,
                  "tooltip": {
                    "interaction": {
                      "enabled": false,
                    },
                    "position": {
                      "anchorTo": "pointer",
                      "offset": 12,
                      "xOffset": 0,
                      "yOffset": 0,
                    },
                    "range": "exact",
                  },
                  "type": "bar",
                  "visible": true,
                  "xKey": "quarter",
                  "yKey": "wearables",
                  "yName": "Wearables",
                },
                {
                  "cornerRadius": 0,
                  "cursor": "default",
                  "direction": "vertical",
                  "fill": "#34bfe1",
                  "fillOpacity": 1,
                  "gap": 0,
                  "glow": {
                    "blur": 1,
                    "enabled": false,
                    "fillOpacity": 0.6,
                    "gap": 1,
                    "spread": 2,
                  },
                  "highlight": {
                    "bringToFront": true,
                    "enabled": true,
                    "highlightedItem": {
                      "glow": {
                        "enabled": true,
                      },
                    },
                    "highlightedSeries": {
                      "glow": {
                        "enabled": false,
                      },
                    },
                    "unhighlightedItem": {
                      "glow": {
                        "enabled": false,
                      },
                      "opacity": 1,
                    },
                    "unhighlightedSeries": {
                      "glow": {
                        "enabled": false,
                      },
                      "opacity": 0.5,
                    },
                  },
                  "itemPadding": 2,
                  "label": {
                    "border": {
                      "enabled": false,
                      "stroke": "rgba(24, 29, 31, 0.08)",
                      "strokeWidth": 1,
                    },
                    "collision": {
                      "alwaysShow": false,
                      "collideWith": {
                        "shapes": false,
                      },
                      "threshold": 4,
                    },
                    "cornerRadius": 4,
                    "enabled": false,
                    "fontFamily": ""IBM Plex Sans", -apple-system, "system-ui", "Segoe UI", Roboto, Oxygen-Sans, Ubuntu, Cantarell, "Helvetica Neue", sans-serif",
                    "fontSize": 12,
                    "fontWeight": 400,
                    "insideStyle": {
                      "border": {
                        "enabled": false,
                      },
                      "color": "#ffffff",
                    },
                    "outsideStyle": {
                      "border": {
                        "enabled": false,
                      },
                      "color": "#181d1f",
                    },
                    "padding": 8,
                    "placement": [
                      "inside-center",
                      "outside-end",
                    ],
                    "spacing": 8,
                    "truncate": false,
                    "wrapping": "on-space",
                  },
                  "lineDash": [
                    0,
                  ],
                  "lineDashOffset": 0,
                  "nodeClickRange": "exact",
                  "segmentation": {
                    "enabled": false,
                    "key": "x",
                  },
                  "selection": {
                    "containment": "any",
                    "enabled": false,
                    "selectedItem": {
                      "opacity": 1,
                      "strokeWidth": 2,
                    },
                    "unselectedItem": {
                      "opacity": 0.5,
                    },
                    "unselectedSeries": {
                      "opacity": 0.5,
                    },
                  },
                  "seriesGrouping": {
                    "groupCount": 4,
                    "groupId": "bar-quarter-grouped",
                    "groupIndex": 3,
                    "stackCount": 0,
                    "stackIndex": 0,
                  },
                  "shadow": {
                    "blur": 5,
                    "enabled": false,
                    "fill": "#000",
                    "fillOpacity": 0.5,
                    "xOffset": 3,
                    "yOffset": 3,
                  },
                  "showInLegend": false,
                  "stroke": "#18859e",
                  "strokeOpacity": 1,
                  "strokeWidth": 0,
                  "tooltip": {
                    "interaction": {
                      "enabled": false,
                    },
                    "position": {
                      "anchorTo": "pointer",
                      "offset": 12,
                      "xOffset": 0,
                      "yOffset": 0,
                    },
                    "range": "exact",
                  },
                  "type": "bar",
                  "visible": true,
                  "xKey": "quarter",
                  "yKey": "services",
                  "yName": "Services",
                },
                {
                  "connectMissingData": false,
                  "cursor": "default",
                  "highlight": {
                    "bringToFront": true,
                    "enabled": true,
                    "highlightedItem": {
                      "glow": {
                        "enabled": true,
                      },
                    },
                    "highlightedSeries": {
                      "glow": {
                        "enabled": false,
                      },
                    },
                    "unhighlightedItem": {
                      "glow": {
                        "enabled": false,
                      },
                      "opacity": 1,
                    },
                    "unhighlightedSeries": {
                      "glow": {
                        "enabled": false,
                      },
                      "opacity": 0.3,
                    },
                  },
                  "interpolation": {
                    "type": "linear",
                  },
                  "itemPadding": 2,
                  "label": {
                    "border": {
                      "enabled": false,
                      "stroke": "rgba(24, 29, 31, 0.08)",
                      "strokeWidth": 1,
                    },
                    "collision": {
                      "alwaysShow": false,
                      "collideWith": {
                        "seriesArea": true,
                      },
                    },
                    "cornerRadius": 4,
                    "enabled": false,
                    "fontFamily": ""IBM Plex Sans", -apple-system, "system-ui", "Segoe UI", Roboto, Oxygen-Sans, Ubuntu, Cantarell, "Helvetica Neue", sans-serif",
                    "fontSize": 12,
                    "fontWeight": 400,
                    "insideStyle": {
                      "border": {
                        "enabled": false,
                      },
                      "color": "#ffffff",
                    },
                    "outsideStyle": {
                      "border": {
                        "enabled": false,
                      },
                      "color": "#181d1f",
                    },
                    "padding": 8,
                    "placement": [
                      "top",
                      "bottom",
                      "right",
                      "left",
                    ],
                    "truncate": false,
                    "wrapping": "on-space",
                  },
                  "lineDash": [
                    0,
                  ],
                  "lineDashOffset": 0,
                  "marker": {
                    "enabled": true,
                    "fill": "#e1cc00",
                    "fillOpacity": 1,
                    "glow": {
                      "blur": 1,
                      "enabled": false,
                      "fillOpacity": 0.6,
                      "gap": 1,
                      "spread": 2,
                    },
                    "lineDash": [
                      0,
                    ],
                    "lineDashOffset": 0,
                    "shadow": {
                      "blur": 5,
                      "enabled": false,
                      "fill": "#000",
                      "fillOpacity": 0.5,
                      "xOffset": 3,
                      "yOffset": 3,
                    },
                    "shape": "circle",
                    "size": 7,
                    "stroke": "#a69400",
                    "strokeOpacity": 1,
                    "strokeWidth": 0,
                  },
                  "nodeClickRange": "exact",
                  "segmentation": {
                    "enabled": false,
                    "key": "x",
                  },
                  "selection": {
                    "containment": "any",
                    "enabled": false,
                    "selectedItem": {
                      "opacity": 1,
                      "strokeWidth": 2,
                    },
                    "unselectedItem": {
                      "opacity": 0.3,
                    },
                    "unselectedSeries": {
                      "opacity": 0.3,
                    },
                  },
                  "showInLegend": true,
                  "stroke": "#e1cc00",
                  "strokeOpacity": 1,
                  "strokeWidth": 2,
                  "tooltip": {
                    "interaction": {
                      "enabled": false,
                    },
                    "position": {
                      "anchorTo": "node",
                      "offset": 12,
                      "xOffset": 0,
                      "yOffset": 0,
                    },
                    "range": "nearest",
                  },
                  "type": "line",
                  "visible": true,
                  "xKey": "quarter",
                  "yKey": "mac",
                  "yName": "Mac",
                },
                {
                  "connectMissingData": false,
                  "cursor": "default",
                  "highlight": {
                    "bringToFront": true,
                    "enabled": true,
                    "highlightedItem": {
                      "glow": {
                        "enabled": true,
                      },
                    },
                    "highlightedSeries": {
                      "glow": {
                        "enabled": false,
                      },
                    },
                    "unhighlightedItem": {
                      "glow": {
                        "enabled": false,
                      },
                      "opacity": 1,
                    },
                    "unhighlightedSeries": {
                      "glow": {
                        "enabled": false,
                      },
                      "opacity": 0.3,
                    },
                  },
                  "interpolation": {
                    "type": "linear",
                  },
                  "itemPadding": 2,
                  "label": {
                    "border": {
                      "enabled": false,
                      "stroke": "rgba(24, 29, 31, 0.08)",
                      "strokeWidth": 1,
                    },
                    "collision": {
                      "alwaysShow": false,
                      "collideWith": {
                        "seriesArea": true,
                      },
                    },
                    "cornerRadius": 4,
                    "enabled": false,
                    "fontFamily": ""IBM Plex Sans", -apple-system, "system-ui", "Segoe UI", Roboto, Oxygen-Sans, Ubuntu, Cantarell, "Helvetica Neue", sans-serif",
                    "fontSize": 12,
                    "fontWeight": 400,
                    "insideStyle": {
                      "border": {
                        "enabled": false,
                      },
                      "color": "#ffffff",
                    },
                    "outsideStyle": {
                      "border": {
                        "enabled": false,
                      },
                      "color": "#181d1f",
                    },
                    "padding": 8,
                    "placement": [
                      "top",
                      "bottom",
                      "right",
                      "left",
                    ],
                    "truncate": false,
                    "wrapping": "on-space",
                  },
                  "lineDash": [
                    0,
                  ],
                  "lineDashOffset": 0,
                  "marker": {
                    "enabled": true,
                    "fill": "#9669cb",
                    "fillOpacity": 1,
                    "glow": {
                      "blur": 1,
                      "enabled": false,
                      "fillOpacity": 0.6,
                      "gap": 1,
                      "spread": 2,
                    },
                    "lineDash": [
                      0,
                    ],
                    "lineDashOffset": 0,
                    "shadow": {
                      "blur": 5,
                      "enabled": false,
                      "fill": "#000",
                      "fillOpacity": 0.5,
                      "xOffset": 3,
                      "yOffset": 3,
                    },
                    "shape": "circle",
                    "size": 7,
                    "stroke": "#603c88",
                    "strokeOpacity": 1,
                    "strokeWidth": 0,
                  },
                  "nodeClickRange": "exact",
                  "segmentation": {
                    "enabled": false,
                    "key": "x",
                  },
                  "selection": {
                    "containment": "any",
                    "enabled": false,
                    "selectedItem": {
                      "opacity": 1,
                      "strokeWidth": 2,
                    },
                    "unselectedItem": {
                      "opacity": 0.3,
                    },
                    "unselectedSeries": {
                      "opacity": 0.3,
                    },
                  },
                  "showInLegend": true,
                  "stroke": "#9669cb",
                  "strokeOpacity": 1,
                  "strokeWidth": 2,
                  "tooltip": {
                    "interaction": {
                      "enabled": false,
                    },
                    "position": {
                      "anchorTo": "node",
                      "offset": 12,
                      "xOffset": 0,
                      "yOffset": 0,
                    },
                    "range": "nearest",
                  },
                  "type": "line",
                  "visible": true,
                  "xKey": "quarter",
                  "yKey": "iphone",
                  "yName": "IPhone",
                },
              ]
            `);
        });

        it('Series options with stacked columns processing works as expected', () => {
            const { series: options } = prepareOptions({
                series: seriesOptions.map((s) => (s.type === 'bar' ? { ...s, stacked: true, grouped: undefined } : s)),
            });

            expect(options).toMatchInlineSnapshot(`
              [
                {
                  "cornerRadius": 0,
                  "cursor": "default",
                  "direction": "vertical",
                  "fill": "pink",
                  "fillOpacity": 1,
                  "gap": 0,
                  "glow": {
                    "blur": 1,
                    "enabled": false,
                    "fillOpacity": 0.6,
                    "gap": 1,
                    "spread": 2,
                  },
                  "highlight": {
                    "bringToFront": true,
                    "enabled": true,
                    "highlightedItem": {
                      "glow": {
                        "enabled": true,
                      },
                    },
                    "highlightedSeries": {
                      "glow": {
                        "enabled": false,
                      },
                    },
                    "unhighlightedItem": {
                      "glow": {
                        "enabled": false,
                      },
                      "opacity": 1,
                    },
                    "unhighlightedSeries": {
                      "glow": {
                        "enabled": false,
                      },
                      "opacity": 0.5,
                    },
                  },
                  "itemPadding": 2,
                  "label": {
                    "border": {
                      "enabled": false,
                      "stroke": "rgba(24, 29, 31, 0.08)",
                      "strokeWidth": 1,
                    },
                    "collision": {
                      "alwaysShow": false,
                      "collideWith": {
                        "shapes": false,
                      },
                      "threshold": 4,
                    },
                    "cornerRadius": 4,
                    "enabled": false,
                    "fontFamily": ""IBM Plex Sans", -apple-system, "system-ui", "Segoe UI", Roboto, Oxygen-Sans, Ubuntu, Cantarell, "Helvetica Neue", sans-serif",
                    "fontSize": 12,
                    "fontWeight": 400,
                    "insideStyle": {
                      "border": {
                        "enabled": false,
                      },
                      "color": "#ffffff",
                    },
                    "outsideStyle": {
                      "border": {
                        "enabled": false,
                      },
                      "color": "#181d1f",
                    },
                    "padding": 8,
                    "placement": [
                      "inside-center",
                      "outside-end",
                    ],
                    "spacing": 8,
                    "truncate": false,
                    "wrapping": "on-space",
                  },
                  "lineDash": [
                    0,
                  ],
                  "lineDashOffset": 0,
                  "nodeClickRange": "exact",
                  "segmentation": {
                    "enabled": false,
                    "key": "x",
                  },
                  "selection": {
                    "containment": "any",
                    "enabled": false,
                    "selectedItem": {
                      "opacity": 1,
                      "strokeWidth": 2,
                    },
                    "unselectedItem": {
                      "opacity": 0.5,
                    },
                    "unselectedSeries": {
                      "opacity": 0.5,
                    },
                  },
                  "seriesGrouping": {
                    "groupCount": 1,
                    "groupId": "bar-quarter-stacked",
                    "groupIndex": 0,
                    "stackCount": 4,
                    "stackIndex": 0,
                  },
                  "shadow": {
                    "blur": 5,
                    "enabled": false,
                    "fill": "#000",
                    "fillOpacity": 0.5,
                    "xOffset": 3,
                    "yOffset": 3,
                  },
                  "showInLegend": true,
                  "stroke": "#2b5c95",
                  "strokeOpacity": 1,
                  "strokeWidth": 0,
                  "tooltip": {
                    "interaction": {
                      "enabled": false,
                    },
                    "position": {
                      "anchorTo": "pointer",
                      "offset": 12,
                      "xOffset": 0,
                      "yOffset": 0,
                    },
                    "range": "exact",
                  },
                  "type": "bar",
                  "visible": true,
                  "xKey": "quarter",
                  "yKey": "iphone",
                  "yName": "IPhone",
                },
                {
                  "cornerRadius": 0,
                  "cursor": "default",
                  "direction": "vertical",
                  "fill": "red",
                  "fillOpacity": 1,
                  "gap": 0,
                  "glow": {
                    "blur": 1,
                    "enabled": false,
                    "fillOpacity": 0.6,
                    "gap": 1,
                    "spread": 2,
                  },
                  "highlight": {
                    "bringToFront": true,
                    "enabled": true,
                    "highlightedItem": {
                      "glow": {
                        "enabled": true,
                      },
                    },
                    "highlightedSeries": {
                      "glow": {
                        "enabled": false,
                      },
                    },
                    "unhighlightedItem": {
                      "glow": {
                        "enabled": false,
                      },
                      "opacity": 1,
                    },
                    "unhighlightedSeries": {
                      "glow": {
                        "enabled": false,
                      },
                      "opacity": 0.5,
                    },
                  },
                  "itemPadding": 2,
                  "label": {
                    "border": {
                      "enabled": false,
                      "stroke": "rgba(24, 29, 31, 0.08)",
                      "strokeWidth": 1,
                    },
                    "collision": {
                      "alwaysShow": false,
                      "collideWith": {
                        "shapes": false,
                      },
                      "threshold": 4,
                    },
                    "cornerRadius": 4,
                    "enabled": false,
                    "fontFamily": ""IBM Plex Sans", -apple-system, "system-ui", "Segoe UI", Roboto, Oxygen-Sans, Ubuntu, Cantarell, "Helvetica Neue", sans-serif",
                    "fontSize": 12,
                    "fontWeight": 400,
                    "insideStyle": {
                      "border": {
                        "enabled": false,
                      },
                      "color": "#ffffff",
                    },
                    "outsideStyle": {
                      "border": {
                        "enabled": false,
                      },
                      "color": "#181d1f",
                    },
                    "padding": 8,
                    "placement": [
                      "inside-center",
                      "outside-end",
                    ],
                    "spacing": 8,
                    "truncate": false,
                    "wrapping": "on-space",
                  },
                  "lineDash": [
                    0,
                  ],
                  "lineDashOffset": 0,
                  "nodeClickRange": "exact",
                  "segmentation": {
                    "enabled": false,
                    "key": "x",
                  },
                  "selection": {
                    "containment": "any",
                    "enabled": false,
                    "selectedItem": {
                      "opacity": 1,
                      "strokeWidth": 2,
                    },
                    "unselectedItem": {
                      "opacity": 0.5,
                    },
                    "unselectedSeries": {
                      "opacity": 0.5,
                    },
                  },
                  "seriesGrouping": {
                    "groupCount": 1,
                    "groupId": "bar-quarter-stacked",
                    "groupIndex": 0,
                    "stackCount": 4,
                    "stackIndex": 1,
                  },
                  "shadow": {
                    "blur": 5,
                    "enabled": false,
                    "fill": "#000",
                    "fillOpacity": 0.5,
                    "xOffset": 3,
                    "yOffset": 3,
                  },
                  "showInLegend": false,
                  "stroke": "#cc6f10",
                  "strokeOpacity": 1,
                  "strokeWidth": 0,
                  "tooltip": {
                    "interaction": {
                      "enabled": false,
                    },
                    "position": {
                      "anchorTo": "pointer",
                      "offset": 12,
                      "xOffset": 0,
                      "yOffset": 0,
                    },
                    "range": "exact",
                  },
                  "type": "bar",
                  "visible": true,
                  "xKey": "quarter",
                  "yKey": "mac",
                  "yName": "Mac",
                },
                {
                  "cornerRadius": 0,
                  "cursor": "default",
                  "direction": "vertical",
                  "fill": "#459d55",
                  "fillOpacity": 1,
                  "gap": 0,
                  "glow": {
                    "blur": 1,
                    "enabled": false,
                    "fillOpacity": 0.6,
                    "gap": 1,
                    "spread": 2,
                  },
                  "highlight": {
                    "bringToFront": true,
                    "enabled": true,
                    "highlightedItem": {
                      "glow": {
                        "enabled": true,
                      },
                    },
                    "highlightedSeries": {
                      "glow": {
                        "enabled": false,
                      },
                    },
                    "unhighlightedItem": {
                      "glow": {
                        "enabled": false,
                      },
                      "opacity": 1,
                    },
                    "unhighlightedSeries": {
                      "glow": {
                        "enabled": false,
                      },
                      "opacity": 0.5,
                    },
                  },
                  "itemPadding": 2,
                  "label": {
                    "border": {
                      "enabled": false,
                      "stroke": "rgba(24, 29, 31, 0.08)",
                      "strokeWidth": 1,
                    },
                    "collision": {
                      "alwaysShow": false,
                      "collideWith": {
                        "shapes": false,
                      },
                      "threshold": 4,
                    },
                    "cornerRadius": 4,
                    "enabled": false,
                    "fontFamily": ""IBM Plex Sans", -apple-system, "system-ui", "Segoe UI", Roboto, Oxygen-Sans, Ubuntu, Cantarell, "Helvetica Neue", sans-serif",
                    "fontSize": 12,
                    "fontWeight": 400,
                    "insideStyle": {
                      "border": {
                        "enabled": false,
                      },
                      "color": "#ffffff",
                    },
                    "outsideStyle": {
                      "border": {
                        "enabled": false,
                      },
                      "color": "#181d1f",
                    },
                    "padding": 8,
                    "placement": [
                      "inside-center",
                      "outside-end",
                    ],
                    "spacing": 8,
                    "truncate": false,
                    "wrapping": "on-space",
                  },
                  "lineDash": [
                    0,
                  ],
                  "lineDashOffset": 0,
                  "nodeClickRange": "exact",
                  "segmentation": {
                    "enabled": false,
                    "key": "x",
                  },
                  "selection": {
                    "containment": "any",
                    "enabled": false,
                    "selectedItem": {
                      "opacity": 1,
                      "strokeWidth": 2,
                    },
                    "unselectedItem": {
                      "opacity": 0.5,
                    },
                    "unselectedSeries": {
                      "opacity": 0.5,
                    },
                  },
                  "seriesGrouping": {
                    "groupCount": 1,
                    "groupId": "bar-quarter-stacked",
                    "groupIndex": 0,
                    "stackCount": 4,
                    "stackIndex": 2,
                  },
                  "shadow": {
                    "blur": 5,
                    "enabled": false,
                    "fill": "#000",
                    "fillOpacity": 0.5,
                    "xOffset": 3,
                    "yOffset": 3,
                  },
                  "showInLegend": true,
                  "stroke": "#1e652e",
                  "strokeOpacity": 1,
                  "strokeWidth": 0,
                  "tooltip": {
                    "interaction": {
                      "enabled": false,
                    },
                    "position": {
                      "anchorTo": "pointer",
                      "offset": 12,
                      "xOffset": 0,
                      "yOffset": 0,
                    },
                    "range": "exact",
                  },
                  "type": "bar",
                  "visible": true,
                  "xKey": "quarter",
                  "yKey": "wearables",
                  "yName": "Wearables",
                },
                {
                  "cornerRadius": 0,
                  "cursor": "default",
                  "direction": "vertical",
                  "fill": "#34bfe1",
                  "fillOpacity": 1,
                  "gap": 0,
                  "glow": {
                    "blur": 1,
                    "enabled": false,
                    "fillOpacity": 0.6,
                    "gap": 1,
                    "spread": 2,
                  },
                  "highlight": {
                    "bringToFront": true,
                    "enabled": true,
                    "highlightedItem": {
                      "glow": {
                        "enabled": true,
                      },
                    },
                    "highlightedSeries": {
                      "glow": {
                        "enabled": false,
                      },
                    },
                    "unhighlightedItem": {
                      "glow": {
                        "enabled": false,
                      },
                      "opacity": 1,
                    },
                    "unhighlightedSeries": {
                      "glow": {
                        "enabled": false,
                      },
                      "opacity": 0.5,
                    },
                  },
                  "itemPadding": 2,
                  "label": {
                    "border": {
                      "enabled": false,
                      "stroke": "rgba(24, 29, 31, 0.08)",
                      "strokeWidth": 1,
                    },
                    "collision": {
                      "alwaysShow": false,
                      "collideWith": {
                        "shapes": false,
                      },
                      "threshold": 4,
                    },
                    "cornerRadius": 4,
                    "enabled": false,
                    "fontFamily": ""IBM Plex Sans", -apple-system, "system-ui", "Segoe UI", Roboto, Oxygen-Sans, Ubuntu, Cantarell, "Helvetica Neue", sans-serif",
                    "fontSize": 12,
                    "fontWeight": 400,
                    "insideStyle": {
                      "border": {
                        "enabled": false,
                      },
                      "color": "#ffffff",
                    },
                    "outsideStyle": {
                      "border": {
                        "enabled": false,
                      },
                      "color": "#181d1f",
                    },
                    "padding": 8,
                    "placement": [
                      "inside-center",
                      "outside-end",
                    ],
                    "spacing": 8,
                    "truncate": false,
                    "wrapping": "on-space",
                  },
                  "lineDash": [
                    0,
                  ],
                  "lineDashOffset": 0,
                  "nodeClickRange": "exact",
                  "segmentation": {
                    "enabled": false,
                    "key": "x",
                  },
                  "selection": {
                    "containment": "any",
                    "enabled": false,
                    "selectedItem": {
                      "opacity": 1,
                      "strokeWidth": 2,
                    },
                    "unselectedItem": {
                      "opacity": 0.5,
                    },
                    "unselectedSeries": {
                      "opacity": 0.5,
                    },
                  },
                  "seriesGrouping": {
                    "groupCount": 1,
                    "groupId": "bar-quarter-stacked",
                    "groupIndex": 0,
                    "stackCount": 4,
                    "stackIndex": 3,
                  },
                  "shadow": {
                    "blur": 5,
                    "enabled": false,
                    "fill": "#000",
                    "fillOpacity": 0.5,
                    "xOffset": 3,
                    "yOffset": 3,
                  },
                  "showInLegend": false,
                  "stroke": "#18859e",
                  "strokeOpacity": 1,
                  "strokeWidth": 0,
                  "tooltip": {
                    "interaction": {
                      "enabled": false,
                    },
                    "position": {
                      "anchorTo": "pointer",
                      "offset": 12,
                      "xOffset": 0,
                      "yOffset": 0,
                    },
                    "range": "exact",
                  },
                  "type": "bar",
                  "visible": true,
                  "xKey": "quarter",
                  "yKey": "services",
                  "yName": "Services",
                },
                {
                  "connectMissingData": false,
                  "cursor": "default",
                  "highlight": {
                    "bringToFront": true,
                    "enabled": true,
                    "highlightedItem": {
                      "glow": {
                        "enabled": true,
                      },
                    },
                    "highlightedSeries": {
                      "glow": {
                        "enabled": false,
                      },
                    },
                    "unhighlightedItem": {
                      "glow": {
                        "enabled": false,
                      },
                      "opacity": 1,
                    },
                    "unhighlightedSeries": {
                      "glow": {
                        "enabled": false,
                      },
                      "opacity": 0.3,
                    },
                  },
                  "interpolation": {
                    "type": "linear",
                  },
                  "itemPadding": 2,
                  "label": {
                    "border": {
                      "enabled": false,
                      "stroke": "rgba(24, 29, 31, 0.08)",
                      "strokeWidth": 1,
                    },
                    "collision": {
                      "alwaysShow": false,
                      "collideWith": {
                        "seriesArea": true,
                      },
                    },
                    "cornerRadius": 4,
                    "enabled": false,
                    "fontFamily": ""IBM Plex Sans", -apple-system, "system-ui", "Segoe UI", Roboto, Oxygen-Sans, Ubuntu, Cantarell, "Helvetica Neue", sans-serif",
                    "fontSize": 12,
                    "fontWeight": 400,
                    "insideStyle": {
                      "border": {
                        "enabled": false,
                      },
                      "color": "#ffffff",
                    },
                    "outsideStyle": {
                      "border": {
                        "enabled": false,
                      },
                      "color": "#181d1f",
                    },
                    "padding": 8,
                    "placement": [
                      "top",
                      "bottom",
                      "right",
                      "left",
                    ],
                    "truncate": false,
                    "wrapping": "on-space",
                  },
                  "lineDash": [
                    0,
                  ],
                  "lineDashOffset": 0,
                  "marker": {
                    "enabled": true,
                    "fill": "#e1cc00",
                    "fillOpacity": 1,
                    "glow": {
                      "blur": 1,
                      "enabled": false,
                      "fillOpacity": 0.6,
                      "gap": 1,
                      "spread": 2,
                    },
                    "lineDash": [
                      0,
                    ],
                    "lineDashOffset": 0,
                    "shadow": {
                      "blur": 5,
                      "enabled": false,
                      "fill": "#000",
                      "fillOpacity": 0.5,
                      "xOffset": 3,
                      "yOffset": 3,
                    },
                    "shape": "circle",
                    "size": 7,
                    "stroke": "#a69400",
                    "strokeOpacity": 1,
                    "strokeWidth": 0,
                  },
                  "nodeClickRange": "exact",
                  "segmentation": {
                    "enabled": false,
                    "key": "x",
                  },
                  "selection": {
                    "containment": "any",
                    "enabled": false,
                    "selectedItem": {
                      "opacity": 1,
                      "strokeWidth": 2,
                    },
                    "unselectedItem": {
                      "opacity": 0.3,
                    },
                    "unselectedSeries": {
                      "opacity": 0.3,
                    },
                  },
                  "showInLegend": true,
                  "stroke": "#e1cc00",
                  "strokeOpacity": 1,
                  "strokeWidth": 2,
                  "tooltip": {
                    "interaction": {
                      "enabled": false,
                    },
                    "position": {
                      "anchorTo": "node",
                      "offset": 12,
                      "xOffset": 0,
                      "yOffset": 0,
                    },
                    "range": "nearest",
                  },
                  "type": "line",
                  "visible": true,
                  "xKey": "quarter",
                  "yKey": "mac",
                  "yName": "Mac",
                },
                {
                  "connectMissingData": false,
                  "cursor": "default",
                  "highlight": {
                    "bringToFront": true,
                    "enabled": true,
                    "highlightedItem": {
                      "glow": {
                        "enabled": true,
                      },
                    },
                    "highlightedSeries": {
                      "glow": {
                        "enabled": false,
                      },
                    },
                    "unhighlightedItem": {
                      "glow": {
                        "enabled": false,
                      },
                      "opacity": 1,
                    },
                    "unhighlightedSeries": {
                      "glow": {
                        "enabled": false,
                      },
                      "opacity": 0.3,
                    },
                  },
                  "interpolation": {
                    "type": "linear",
                  },
                  "itemPadding": 2,
                  "label": {
                    "border": {
                      "enabled": false,
                      "stroke": "rgba(24, 29, 31, 0.08)",
                      "strokeWidth": 1,
                    },
                    "collision": {
                      "alwaysShow": false,
                      "collideWith": {
                        "seriesArea": true,
                      },
                    },
                    "cornerRadius": 4,
                    "enabled": false,
                    "fontFamily": ""IBM Plex Sans", -apple-system, "system-ui", "Segoe UI", Roboto, Oxygen-Sans, Ubuntu, Cantarell, "Helvetica Neue", sans-serif",
                    "fontSize": 12,
                    "fontWeight": 400,
                    "insideStyle": {
                      "border": {
                        "enabled": false,
                      },
                      "color": "#ffffff",
                    },
                    "outsideStyle": {
                      "border": {
                        "enabled": false,
                      },
                      "color": "#181d1f",
                    },
                    "padding": 8,
                    "placement": [
                      "top",
                      "bottom",
                      "right",
                      "left",
                    ],
                    "truncate": false,
                    "wrapping": "on-space",
                  },
                  "lineDash": [
                    0,
                  ],
                  "lineDashOffset": 0,
                  "marker": {
                    "enabled": true,
                    "fill": "#9669cb",
                    "fillOpacity": 1,
                    "glow": {
                      "blur": 1,
                      "enabled": false,
                      "fillOpacity": 0.6,
                      "gap": 1,
                      "spread": 2,
                    },
                    "lineDash": [
                      0,
                    ],
                    "lineDashOffset": 0,
                    "shadow": {
                      "blur": 5,
                      "enabled": false,
                      "fill": "#000",
                      "fillOpacity": 0.5,
                      "xOffset": 3,
                      "yOffset": 3,
                    },
                    "shape": "circle",
                    "size": 7,
                    "stroke": "#603c88",
                    "strokeOpacity": 1,
                    "strokeWidth": 0,
                  },
                  "nodeClickRange": "exact",
                  "segmentation": {
                    "enabled": false,
                    "key": "x",
                  },
                  "selection": {
                    "containment": "any",
                    "enabled": false,
                    "selectedItem": {
                      "opacity": 1,
                      "strokeWidth": 2,
                    },
                    "unselectedItem": {
                      "opacity": 0.3,
                    },
                    "unselectedSeries": {
                      "opacity": 0.3,
                    },
                  },
                  "showInLegend": true,
                  "stroke": "#9669cb",
                  "strokeOpacity": 1,
                  "strokeWidth": 2,
                  "tooltip": {
                    "interaction": {
                      "enabled": false,
                    },
                    "position": {
                      "anchorTo": "node",
                      "offset": 12,
                      "xOffset": 0,
                      "yOffset": 0,
                    },
                    "range": "nearest",
                  },
                  "type": "line",
                  "visible": true,
                  "xKey": "quarter",
                  "yKey": "iphone",
                  "yName": "IPhone",
                },
              ]
            `);
        });

        describe('Stacking and grouping configuration combinations', () => {
            const seriesTypes: {
                [K in SeriesType]?: { stackable: boolean; groupable: boolean; stackedByDefault: boolean };
            } = {
                area: { stackable: true, groupable: false, stackedByDefault: false },
                bar: { stackable: true, groupable: true, stackedByDefault: false },
                line: { stackable: true, groupable: false, stackedByDefault: false },
                nightingale: { stackable: true, groupable: true, stackedByDefault: true },
                'range-bar': { stackable: false, groupable: true, stackedByDefault: false },
            };

            for (const [seriesType, { stackable, groupable, stackedByDefault }] of Object.entries(seriesTypes)) {
                // Only the flags the stacking logic reads: there is no `create`, as no chart is built from these.
                ModuleRegistry.register(
                    partialModule({
                        type: 'series',
                        name: seriesType,
                        chartType: 'cartesian',
                        version: VERSION,
                        stackable,
                        groupable,
                        stackedByDefault,
                    })
                );
            }

            it.each(Object.keys(seriesTypes))(
                "handle stacked property 'true' for series type [%s] appropriately",
                (seriesType) => {
                    const testOptions = getSeriesOptions(seriesType, (s) => ({ ...s, stacked: true }));
                    const options = prepareOptions({ series: testOptions });
                    const { stackable, groupable } = seriesTypes[seriesType as SeriesType]!;

                    for (const series of options.series) {
                        expect(series.stacked).toBe(undefined);
                        expect(series.grouped).toBe(undefined);

                        if (stackable) {
                            expect(console.warn).not.toHaveBeenCalled();
                            expect(series.seriesGrouping).toMatchSnapshot({
                                groupIndex: expect.any(Number),
                                groupCount: expect.any(Number),
                                stackIndex: expect.any(Number),
                                stackCount: expect.any(Number),
                            });
                        } else {
                            expect(console.warn).toHaveBeenCalledWith(
                                `AG Charts - unsupported stacking of series type "${seriesType}".`
                            );
                            if (groupable) {
                                expect(series.seriesGrouping).toMatchSnapshot({
                                    groupIndex: expect.any(Number),
                                    groupCount: expect.any(Number),
                                    stackIndex: expect.any(Number),
                                    stackCount: expect.any(Number),
                                });
                            } else {
                                expect(series.seriesGrouping).toBe(undefined);
                            }
                        }
                    }
                }
            );

            it.each(Object.keys(seriesTypes))(
                "handle stacked property 'false' for series type [%s] appropriately",
                (seriesType) => {
                    const testOptions = getSeriesOptions(seriesType, (s) => ({ ...s, stacked: false }));
                    const options = prepareOptions({ series: testOptions });
                    const { groupable } = seriesTypes[seriesType as SeriesType]!;

                    for (const series of options.series) {
                        expect(series.stacked).toBe(undefined);
                        expect(series.grouped).toBe(undefined);
                        expect(console.warn).not.toHaveBeenCalled();

                        if (groupable) {
                            expect(series.seriesGrouping).toMatchSnapshot({
                                groupIndex: expect.any(Number),
                                groupCount: expect.any(Number),
                                stackIndex: 0,
                                stackCount: 0,
                            });
                        } else {
                            expect(series.seriesGrouping).toBe(undefined);
                        }
                    }
                }
            );

            it.each(Object.keys(seriesTypes))(
                'handle omitted stacked property for series type [%s] appropriately',
                (seriesType) => {
                    const testOptions = getSeriesOptions(seriesType, (s) => ({ ...s, stacked: undefined }));
                    const options = prepareOptions({ series: testOptions });
                    const { stackable, stackedByDefault, groupable } = seriesTypes[seriesType as SeriesType]!;

                    for (const series of options.series) {
                        expect(series.stacked).toBe(undefined);
                        expect(series.grouped).toBe(undefined);
                        expect(console.warn).not.toHaveBeenCalled();

                        if (stackable && stackedByDefault) {
                            expect(series.seriesGrouping).toMatchSnapshot({
                                groupIndex: expect.any(Number),
                                groupCount: expect.any(Number),
                                stackIndex: expect.any(Number),
                                stackCount: expect.any(Number),
                            });
                        } else if (groupable) {
                            expect(series.seriesGrouping).toMatchSnapshot({
                                groupIndex: expect.any(Number),
                                groupCount: expect.any(Number),
                                stackIndex: 0,
                                stackCount: 0,
                            });
                        } else {
                            expect(series.seriesGrouping).toBe(undefined);
                        }
                    }
                }
            );

            it.each(Object.keys(seriesTypes))(
                "handle grouped property 'true' for series type [%s] appropriately",
                (seriesType) => {
                    const testOptions = getSeriesOptions(seriesType, (s) => ({ ...s, grouped: true }));
                    const options = prepareOptions({ series: testOptions });
                    const { groupable } = seriesTypes[seriesType as SeriesType]!;

                    for (const series of options.series) {
                        expect(series.stacked).toBe(undefined);
                        expect(series.grouped).toBe(undefined);

                        if (groupable) {
                            expect(console.warn).not.toHaveBeenCalled();
                            expect(series.seriesGrouping).toMatchSnapshot({
                                groupIndex: expect.any(Number),
                                groupCount: expect.any(Number),
                                stackIndex: 0,
                                stackCount: 0,
                            });
                        } else {
                            expect(console.warn).toHaveBeenCalledWith(
                                expect.stringMatching(/AG Charts - Unknown option `series\[\d+].grouped`, ignoring./)
                            );
                            expect(series.seriesGrouping).toBe(undefined);
                        }
                    }
                }
            );

            it.each(Object.keys(seriesTypes))(
                "handle grouped property 'false' for series type [%s] appropriately",
                (seriesType) => {
                    const testOptions = getSeriesOptions(seriesType, (s) => ({ ...s, grouped: false }));
                    const options = prepareOptions({ series: testOptions });
                    const { groupable, stackable, stackedByDefault } = seriesTypes[seriesType as SeriesType]!;

                    for (const series of options.series) {
                        expect(series.stacked).toBe(undefined);
                        expect(series.grouped).toBe(undefined);

                        if (groupable) {
                            expect(console.warn).not.toHaveBeenCalled();
                        } else {
                            expect(console.warn).toHaveBeenCalledWith(
                                expect.stringMatching(/AG Charts - Unknown option `series\[\d+].grouped`, ignoring./)
                            );
                        }

                        if (stackable && stackedByDefault) {
                            expect(series.seriesGrouping).toMatchSnapshot({
                                groupIndex: expect.any(Number),
                                groupCount: expect.any(Number),
                                stackIndex: expect.any(Number),
                                stackCount: expect.any(Number),
                            });
                        } else {
                            expect(series.seriesGrouping).toBe(undefined);
                        }
                    }
                }
            );

            it.each(Object.keys(seriesTypes))(
                'handle omitted grouped property for series type [%s] appropriately',
                (seriesType) => {
                    const testOptions = getSeriesOptions(seriesType, (s) => ({ ...s, grouped: undefined }));
                    const options = prepareOptions({ series: testOptions });
                    const { stackable, stackedByDefault, groupable } = seriesTypes[seriesType as SeriesType]!;

                    for (const series of options.series) {
                        expect(series.stacked).toBe(undefined);
                        expect(series.grouped).toBe(undefined);
                        expect(console.warn).not.toHaveBeenCalled();

                        if (stackable ? stackedByDefault || groupable : groupable) {
                            expect(series.seriesGrouping).toMatchSnapshot({
                                groupIndex: expect.any(Number),
                                groupCount: expect.any(Number),
                                stackIndex: expect.any(Number),
                                stackCount: expect.any(Number),
                            });
                        } else {
                            expect(series.seriesGrouping).toBe(undefined);
                        }
                    }
                }
            );

            it.each(Object.keys(seriesTypes))(
                "handle grouped property 'true', stacked property 'true' for series type [%s] appropriately",
                (seriesType) => {
                    const testOptions = getSeriesOptions(seriesType, (s) => ({ ...s, stacked: true, grouped: true }));
                    const options = prepareOptions({ series: testOptions });
                    const { stackable, groupable } = seriesTypes[seriesType as SeriesType]!;

                    for (const series of options.series) {
                        expect(series.stacked).toBe(undefined);
                        expect(series.grouped).toBe(undefined);

                        if (!stackable) {
                            expect(console.warn).toHaveBeenCalledWith(
                                `AG Charts - unsupported stacking of series type "${seriesType}".`
                            );
                        }
                        if (!groupable) {
                            expect(console.warn).toHaveBeenCalledWith(
                                expect.stringMatching(/AG Charts - Unknown option `series\[\d+].grouped`, ignoring./)
                            );
                        }
                        if (stackable && groupable) {
                            expect(console.warn).not.toHaveBeenCalled();
                        }

                        if (stackable) {
                            expect(series.seriesGrouping).toMatchSnapshot({
                                groupIndex: expect.any(Number),
                                groupCount: expect.any(Number),
                                stackIndex: expect.any(Number),
                                stackCount: expect.any(Number),
                            });
                        } else if (groupable) {
                            expect(series.seriesGrouping).toMatchSnapshot({
                                groupIndex: expect.any(Number),
                                groupCount: expect.any(Number),
                                stackIndex: 0,
                                stackCount: 0,
                            });
                        } else {
                            expect(series.seriesGrouping).toBe(undefined);
                        }
                    }
                }
            );

            it.each(Object.keys(seriesTypes))(
                "handle grouped property 'false', stacked property 'false' for series type [%s] appropriately",
                (seriesType) => {
                    const testOptions = getSeriesOptions(seriesType, (s) => ({
                        ...s,
                        stacked: false,
                        grouped: false,
                    }));
                    const options = prepareOptions({ series: testOptions });
                    const { groupable } = seriesTypes[seriesType as SeriesType]!;

                    for (const series of options.series) {
                        expect(series.stacked).toBe(undefined);
                        expect(series.grouped).toBe(undefined);
                        expect(series.seriesGrouping).toBe(undefined);

                        if (groupable) {
                            expect(console.warn).not.toHaveBeenCalled();
                        } else {
                            expect(console.warn).toHaveBeenCalledWith(
                                expect.stringMatching(/AG Charts - Unknown option `series\[\d+].grouped`, ignoring./)
                            );
                        }
                    }
                }
            );

            it.each(Object.keys(seriesTypes))(
                "handle grouped property 'true', stacked property 'false' for series type [%s] appropriately",
                (seriesType) => {
                    const testOptions = getSeriesOptions(seriesType, (s) => ({
                        ...s,
                        stacked: false,
                        grouped: true,
                    }));
                    const options = prepareOptions({ series: testOptions });
                    const { groupable } = seriesTypes[seriesType as SeriesType]!;

                    for (const series of options.series) {
                        expect(series.stacked).toBe(undefined);
                        expect(series.grouped).toBe(undefined);

                        if (groupable) {
                            expect(console.warn).not.toHaveBeenCalled();
                        } else {
                            expect(console.warn).toHaveBeenCalledWith(
                                expect.stringMatching(/AG Charts - Unknown option `series\[\d+].grouped`, ignoring./)
                            );
                        }

                        if (groupable) {
                            expect(series.seriesGrouping).toMatchSnapshot({
                                groupIndex: expect.any(Number),
                                groupCount: expect.any(Number),
                                stackIndex: 0,
                                stackCount: 0,
                            });
                        } else {
                            expect(series.seriesGrouping).toBe(undefined);
                        }
                    }
                }
            );

            it.each(Object.keys(seriesTypes))(
                "handle grouped property 'false', stacked property 'true' for series type [%s] appropriately",
                (seriesType) => {
                    const testOptions = getSeriesOptions(seriesType, (s) => ({
                        ...s,
                        stacked: true,
                        grouped: false,
                    }));
                    const options = prepareOptions({ series: testOptions });
                    const { groupable, stackable } = seriesTypes[seriesType as SeriesType]!;

                    for (const series of options.series) {
                        expect(series.stacked).toBe(undefined);
                        expect(series.grouped).toBe(undefined);

                        if (stackable) {
                            expect(series.seriesGrouping).toMatchSnapshot({
                                groupIndex: expect.any(Number),
                                groupCount: expect.any(Number),
                                stackIndex: expect.any(Number),
                                stackCount: expect.any(Number),
                            });
                        }

                        if (stackable && groupable) {
                            expect(console.warn).not.toHaveBeenCalled();
                        } else {
                            if (!stackable) {
                                expect(console.warn).toHaveBeenCalledWith(
                                    `AG Charts - unsupported stacking of series type "${seriesType}".`
                                );
                            }
                            if (!groupable) {
                                expect(console.warn).toHaveBeenCalledWith(
                                    expect.stringMatching(
                                        /AG Charts - Unknown option `series\[\d+].grouped`, ignoring./
                                    )
                                );
                            }
                        }
                    }
                }
            );

            it.each(Object.keys(seriesTypes))(
                'handle omitted grouped and stacked properties for series type [%s] appropriately',
                (seriesType) => {
                    const testOptions = getSeriesOptions(seriesType, (s) => ({
                        ...s,
                        stacked: undefined,
                        grouped: undefined,
                    }));
                    const options = prepareOptions({ series: testOptions });
                    const { stackable, stackedByDefault, groupable } = seriesTypes[seriesType as SeriesType]!;

                    for (const series of options.series) {
                        expect(series.stacked).toBe(undefined);
                        expect(series.grouped).toBe(undefined);
                        expect(console.warn).not.toHaveBeenCalled();

                        if (stackable ? stackedByDefault || groupable : groupable) {
                            expect(series.seriesGrouping).toMatchSnapshot({
                                groupIndex: expect.any(Number),
                                groupCount: expect.any(Number),
                                stackIndex: expect.any(Number),
                                stackCount: expect.any(Number),
                            });
                        } else {
                            expect(series.seriesGrouping).toBe(undefined);
                        }
                    }
                }
            );
        });
    });

    describe('#prepareOptions', () => {
        it.each(Object.entries(EXAMPLES))('for %s it should prepare options as expected', (_exampleName, example) => {
            const options: AgChartOptions = example.options;
            options.container = document.createElement('div');

            const preparedOptions = prepareOptions(options);

            if (options.data) {
                expect(preparedOptions).toHaveProperty('data', options.data);
                expect(preparedOptions).toMatchSnapshot({
                    container: expect.any(HTMLElement),
                    data: expect.any(Array.isArray(options.data) ? Array : Object),
                });
            } else {
                expect(omitSeriesData(preparedOptions)).toMatchSnapshot({
                    container: expect.any(HTMLElement),
                });
            }
        });

        it('should merge combo-chart series overrides as expected', () => {
            const options = COMBO_CHART_EXAMPLE;
            options.container = document.createElement('div');

            const preparedOptions = prepareOptions(options);

            expect(preparedOptions.series?.length).toEqual(3);
            expect(preparedOptions.series?.map((s) => s.type)).toEqual(['line', 'bar', 'area']);
            expect(preparedOptions.series?.map((s) => 'label' in s && s.label?.enabled)).toEqual([true, true, true]);
        });

        it('should merge complex theme setups as expected', () => {
            const options = COMPLEX_THEME_SCENARIO;

            options.container = document.createElement('div');

            const preparedOptions = prepareOptions(options);

            expect(Object.keys(preparedOptions.axes ?? {})).toHaveLength(4);
            expect(preparedOptions.axes).toMatchObject({
                x: { type: 'time', title: { enabled: false } },
                y: { type: 'number', title: { enabled: false } },
                __AXIS_ID_2: { type: 'time', title: { enabled: true } },
                __AXIS_ID_3: { type: 'number', title: { enabled: true } },
            });
            expect(preparedOptions.series?.length).toEqual(4);
            expect(preparedOptions.series?.map((s) => s.type)).toEqual(['line', 'bar', 'area', 'area']);
            expect(preparedOptions.series?.map((s) => 'label' in s && s.label?.enabled)).toEqual([
                true,
                false,
                false,
                true,
            ]);
        });

        it('should resolve axis label verticalAlign from a theme override, with a per-axis inline value taking precedence', () => {
            const options: AgCartesianChartOptions = {
                series: [
                    { type: 'line', xKey: 'x', yKey: 'y' },
                    { type: 'line', xKey: 'x', yKey: 'y2', yKeyAxis: 'y2' },
                ],
                axes: {
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                    y2: { type: 'number', position: 'right', label: { verticalAlign: 'bottom' } },
                },
                theme: {
                    overrides: {
                        line: {
                            axes: {
                                number: { label: { verticalAlign: 'top' } },
                            },
                        },
                    },
                },
            };

            const preparedOptions = prepareOptions(options);

            expect((preparedOptions.axes?.y as AgNumberAxisOptions | undefined)?.label?.verticalAlign).toBe('top');
            expect((preparedOptions.axes?.__AXIS_ID_2 as AgNumberAxisOptions | undefined)?.label?.verticalAlign).toBe(
                'bottom'
            );
        });

        it('should drop unregistered theme overrides before processing', () => {
            const warnSpy = vi.spyOn(console, 'warn');
            const theme: AgChartTheme = {
                overrides: {
                    common: {
                        annotations: { enabled: true },
                        navigator: { enabled: true },
                        axes: {
                            // @ts-expect-error Testing unregistered axis plugins
                            'angle-number': { crosshair: { enabled: true } },
                        },
                    },
                    'radial-bar': {
                        series: {
                            strokeWidth: 5,
                            // @ts-expect-error Radial bar has no error bars, so the type rejects the override this test expects to be dropped
                            errorBar: { visible: true },
                        },
                    },
                },
            };

            const chartOptions = new ChartOptions(
                {
                    data: [{ x: 1, y: 2 }],
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                    theme,
                },
                {} as AgCartesianChartOptions,
                {},
                {},
                {}
            );

            try {
                expect(chartOptions.activeTheme.overrides?.common?.navigator?.enabled).toBe(true);
                expect(chartOptions.activeTheme.overrides?.common?.annotations?.enabled).toBe(true);
                expect(chartOptions.activeTheme.overrides?.common?.axes?.['angle-number']).toBeUndefined();
                expect(optionAt(chartOptions.activeTheme.overrides, 'radial-bar')).toBeUndefined();
                expect(warnSpy).not.toHaveBeenCalled();
            } finally {
                warnSpy.mockRestore();
            }
        });

        it('sanitizes theme defaults when modules are missing', () => {
            const baseTheme = new ChartTheme();
            const themeWithExtras = Object.create(baseTheme, {
                config: {
                    value: { ...baseTheme.config, 'radial-bar': { series: { strokeWidth: 2 } } },
                    enumerable: true,
                },
                overrides: {
                    value: {
                        ...(baseTheme.overrides ?? {}),
                        common: {
                            ...(baseTheme.overrides?.common ?? {}),
                            navigator: { enabled: true },
                            axes: {
                                ...(baseTheme.overrides?.common?.axes ?? {}),
                                number: {
                                    ...(baseTheme.overrides?.common?.axes?.number ?? {}),
                                    crosshair: { enabled: true },
                                    bandHighlight: { enabled: false },
                                },
                            },
                        },
                        'radial-bar': { series: { strokeWidth: 5 } },
                        line: { series: { errorBar: { enabled: true } } },
                    },
                    enumerable: true,
                },
                presets: {
                    value: { ...(baseTheme.presets ?? {}), 'linear-gauge': { enabled: true } },
                    enumerable: true,
                },
            }) as ChartTheme;

            const sanitizedTheme = sanitizeThemeModules(themeWithExtras);

            expect(sanitizedTheme.config['radial-bar']).toBeUndefined();
            expect(optionAt(sanitizedTheme.overrides, 'radial-bar')).toBeUndefined();
            expect(optionAt(sanitizedTheme.overrides, 'common.navigator.enabled')).toBe(true);
            expect(optionAt(sanitizedTheme.overrides, 'common.axes.number.crosshair.enabled')).toBe(true);
            expect(optionAt(sanitizedTheme.overrides, 'common.axes.number.bandHighlight')).toBeUndefined();
            expect(optionAt(sanitizedTheme.overrides, 'line.series.errorBar')).toBeUndefined();
            expect(optionAt(sanitizedTheme.presets, 'linear-gauge')).toBeUndefined();
        });

        it('should use default theme options when `enabled` is set to `false` on an options object', () => {
            const options = ENABLED_FALSE_OPTIONS;
            options.container = document.createElement('div');

            const preparedOptions = prepareOptions(options);
            const theme = new ChartTheme();

            expect(preparedOptions.title?.enabled).toBe(false);
            expect(preparedOptions.title?.text).toBe(theme.config.line.title.text);
            expect(preparedOptions.title?.fontSize).toBe(17);
            expect(preparedOptions.title?.spacing).toBe(20);

            expect(preparedOptions.subtitle?.enabled).toBe(false);
            expect(preparedOptions.subtitle?.text).toBe(theme.config.line.subtitle.text);
            expect(preparedOptions.subtitle?.fontSize).toBe(13);
            expect(preparedOptions.subtitle?.spacing).toBe(theme.config.line.subtitle.spacing);

            expect(preparedOptions.footnote?.enabled).toBe(false);
            expect(preparedOptions.footnote?.text).toBe(theme.config.line.footnote.text);
            expect(preparedOptions.footnote?.fontSize).toBe(13);
            expect(preparedOptions.footnote?.spacing).toBe(theme.config.line.footnote.spacing);

            const numberAxis = preparedOptions.axes?.x as AgNumberAxisOptions;
            expect(numberAxis?.tick?.enabled).toBe(false);
            expect(numberAxis?.tick?.width).toBe(theme.config.line.axes.time.tick.width);
            expect(numberAxis?.tick?.size).toBe(theme.config.line.axes.time.tick.size);

            expect(numberAxis?.title?.enabled).toBe(false);
            expect(numberAxis?.title?.text).toBe(theme.config.line.axes.time.title.text);

            expect(numberAxis?.label?.enabled).toBe(false);
            expect(numberAxis?.label?.avoidCollisions).toBe(theme.config.line.axes.time.label.avoidCollisions);
            expect(numberAxis?.label?.autoRotate).toBe(theme.config.line.axes.time.label.autoRotate);
            expect(numberAxis?.label?.minSpacing).toBe(theme.config.line.axes.time.label.minSpacing);

            expect(preparedOptions.axes!.y?.title?.enabled).toBe(true);
            expect(preparedOptions.axes!.y?.title?.text).toBe('Custom Left Axis Title');

            const series0 = preparedOptions.series?.[0] as AgLineSeriesOptions | undefined;
            expect(series0?.marker?.enabled).toBe(false);
            expect(series0?.marker?.strokeWidth).toBe(0);
            expect(series0?.label?.enabled).toBe(false);
            expect(series0?.label?.outsideStyle?.color).toBe('#181d1f');

            expect(series0?.tooltip?.enabled).toBe(false);
            expect(series0?.tooltip?.renderer).toBe(theme.config.line.series.tooltip.renderer);

            expect(preparedOptions.tooltip?.enabled).toBe(false);
            expect(preparedOptions.tooltip?.range).toBe(theme.config.line.tooltip.range);

            expect(preparedOptions.legend).not.toBeUndefined();
        });

        it('should intrinsically enable nested crossline options', () => {
            const options = INTRINSIC_ENABLE_CROSSLINE_OPTIONS;
            options.container = document.createElement('div');

            const preparedOptions = prepareOptions(options);

            const numberAxis = preparedOptions.axes?.x as AgNumberAxisOptions;
            expect(numberAxis.crossLines?.[0].enabled).toBe(true);
            expect(numberAxis.crossLines?.[0].label?.enabled).toBe(undefined);
        });

        describe('axes', () => {
            it('should persist valid axes', () => {
                const options: AgCartesianChartOptions = {
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                    axes: {
                        x: { type: 'category', position: 'bottom' },
                        y: { type: 'number', position: 'left' },
                        myAxis: { type: 'number', position: 'right' },
                    },
                };

                const preparedOptions = prepareOptions(options);

                expect(Object.keys(preparedOptions.axes ?? {})).toHaveLength(3);
                expect(preparedOptions.axes).toMatchObject({
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                    __AXIS_ID_2: { type: 'number', position: 'right' },
                });
                expect(preparedOptions.series?.[0]).toMatchObject({
                    xKeyAxis: 'x',
                    yKeyAxis: 'y',
                });
            });

            it('should remap axes to the primary axis ids', () => {
                const options: AgCartesianChartOptions = {
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                    axes: {
                        myAxis0: { type: 'category', position: 'bottom' },
                        myAxis1: { type: 'number', position: 'top' },
                        myAxis2: { type: 'number', position: 'left' },
                    },
                };

                const preparedOptions = prepareOptions(options);

                expect(Object.keys(preparedOptions.axes ?? {})).toHaveLength(3);
                expect(preparedOptions.axes).toMatchObject({
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                    __AXIS_ID_2: { type: 'number', position: 'top' },
                });
                expect(preparedOptions.series?.[0]).toMatchObject({
                    xKeyAxis: 'x',
                    yKeyAxis: 'y',
                });
            });

            it('should remap axes to the primary axis ids when given incorrect directional ids', () => {
                const options: AgCartesianChartOptions = {
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                    axes: {
                        y: { type: 'category', position: 'bottom' },
                        x: { type: 'number', position: 'left' },
                        myAxis: { type: 'number', position: 'right' },
                    },
                };

                const preparedOptions = prepareOptions(options);

                expect(Object.keys(preparedOptions.axes ?? {})).toHaveLength(3);
                expect(preparedOptions.axes).toMatchObject({
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                    __AXIS_ID_2: { type: 'number', position: 'right' },
                });
                expect(preparedOptions.series?.[0]).toMatchObject({
                    xKeyAxis: 'x',
                    yKeyAxis: 'y',
                });
            });

            it('should append an axis when only referenced by a series axis key', () => {
                const options: AgCartesianChartOptions = {
                    series: [{ type: 'line', xKey: 'x', yKey: 'y', xKeyAxis: 'myAxis', yKeyAxis: 'y' }],
                    axes: {
                        x: { type: 'category', position: 'bottom' },
                        y: { type: 'number', position: 'left' },
                    },
                };

                const preparedOptions = prepareOptions(options);

                expect(Object.keys(preparedOptions.axes ?? {})).toHaveLength(3);
                expect(preparedOptions.axes).toMatchObject({
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                    __AXIS_ID_2: { type: 'category', position: 'top' },
                });
                expect(preparedOptions.series?.[0]).toMatchObject({
                    xKeyAxis: '__AXIS_ID_2',
                    yKeyAxis: 'y',
                });
            });

            it('should append a primary axis when only one series references a secondary axis', () => {
                const options: AgCartesianChartOptions = {
                    series: [
                        { type: 'line', xKey: 'x', yKey: 'y' },
                        { type: 'line', xKey: 'x', yKey: 'y', yKeyAxis: 'myAxis' },
                    ],
                    axes: {
                        myAxis: { type: 'number' },
                        x: { type: 'category', position: 'bottom' },
                    },
                };

                const preparedOptions = prepareOptions(options);

                expect(Object.keys(preparedOptions.axes ?? {})).toHaveLength(3);
                expect(preparedOptions.axes).toMatchObject({
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                    __AXIS_ID_2: { type: 'number' }, // myAxis
                });
                expect(preparedOptions.series?.[0]).toMatchObject({
                    xKeyAxis: 'x',
                    yKeyAxis: 'y',
                });
                expect(preparedOptions.series?.[1]).toMatchObject({
                    xKeyAxis: 'x',
                    yKeyAxis: '__AXIS_ID_2', // myAxis
                });
            });

            it('should append a primary axis when only one series references an undefined secondary axis', () => {
                const options: AgCartesianChartOptions = {
                    series: [
                        { type: 'line', xKey: 'x', yKey: 'y' },
                        { type: 'line', xKey: 'x', yKey: 'y', yKeyAxis: 'myAxis' },
                    ],
                    axes: {
                        y: { type: 'number' },
                        x: { type: 'category', position: 'bottom' },
                    },
                };

                const preparedOptions = prepareOptions(options);

                expect(Object.keys(preparedOptions.axes ?? {})).toHaveLength(3);
                expect(preparedOptions.axes).toMatchObject({
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number' },
                    __AXIS_ID_2: { type: 'number' }, // myAxis
                });
                expect(preparedOptions.series?.[0]).toMatchObject({
                    xKeyAxis: 'x',
                    yKeyAxis: 'y',
                });
                expect(preparedOptions.series?.[1]).toMatchObject({
                    xKeyAxis: 'x',
                    yKeyAxis: '__AXIS_ID_2', // myAxis
                });
            });

            it('should append a secondary axis when all series reference axes', () => {
                const options: AgCartesianChartOptions = {
                    series: [
                        { type: 'line', xKey: 'x', yKey: 'y', yKeyAxis: 'myOtherAxis' },
                        { type: 'line', xKey: 'x', yKey: 'y', yKeyAxis: 'myAxis' },
                    ],
                    axes: {
                        myAxis: { type: 'number' },
                        x: { type: 'category', position: 'bottom' },
                        myOtherAxis: { type: 'number' },
                    },
                };

                const preparedOptions = prepareOptions(options);

                expect(Object.keys(preparedOptions.axes ?? {})).toHaveLength(3);
                expect(preparedOptions.axes).toMatchObject({
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number' },
                    __AXIS_ID_2: { type: 'number' }, // myOtherAxis
                });
                expect(preparedOptions.series?.[0]).toMatchObject({
                    xKeyAxis: 'x',
                    yKeyAxis: '__AXIS_ID_2', // myOtherAxis
                });
                expect(preparedOptions.series?.[1]).toMatchObject({
                    xKeyAxis: 'x',
                    yKeyAxis: 'y', // myAxis
                });
            });

            it('should provide default axes where a direction is missing', () => {
                const options: AgCartesianChartOptions = {
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                    axes: {
                        x: { type: 'category', position: 'bottom' },
                        myAxis: { type: 'number', position: 'top' },
                    },
                };

                const preparedOptions = prepareOptions(options);

                expect(Object.keys(preparedOptions.axes ?? {})).toHaveLength(3);
                expect(preparedOptions.axes).toMatchObject({
                    y: { type: 'number', position: 'left' },
                    x: { type: 'category', position: 'bottom' },
                    __AXIS_ID_1: { type: 'number', position: 'top' }, // myAxis
                });
                expect(preparedOptions.series?.[0]).toMatchObject({
                    xKeyAxis: 'x',
                    yKeyAxis: 'y',
                });
            });

            it('should persist axes when no position is provided and keys are standard', () => {
                const options: AgCartesianChartOptions = {
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                    axes: {
                        y: { type: 'number' },
                        x: { type: 'time' },
                        myAxis: { type: 'number' },
                    },
                };

                const preparedOptions = prepareOptions(options);

                expect(Object.keys(preparedOptions.axes ?? {})).toHaveLength(3);
                expect(preparedOptions.axes).toMatchObject({
                    x: { type: 'time' }, // matched by key
                    y: { type: 'number' }, // matched by key
                    __AXIS_ID_2: { type: 'number' },
                });
                expect(preparedOptions.series?.[0]).toMatchObject({
                    xKeyAxis: 'x',
                    yKeyAxis: 'y',
                });
            });

            it('should remap axes when no position is provided and keys are non-standard', () => {
                const options: AgCartesianChartOptions = {
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                    axes: {
                        myAxis0: { type: 'time' },
                        myAxis1: { type: 'number' },
                        myAxis2: { type: 'number' },
                    },
                };

                const preparedOptions = prepareOptions(options);

                expect(Object.keys(preparedOptions.axes ?? {})).toHaveLength(3);
                expect(preparedOptions.axes).toMatchObject({
                    x: { type: 'time' }, // matched by index, myAxis0
                    y: { type: 'number' }, // matched by index, myAxis1
                    __AXIS_ID_2: { type: 'number' }, // myAxis2
                });
                expect(preparedOptions.series?.[0]).toMatchObject({
                    xKeyAxis: 'x',
                    yKeyAxis: 'y',
                });
            });

            it('should remap axes when a mixture of position and no position', () => {
                const options: AgCartesianChartOptions = {
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                    axes: {
                        x: { type: 'category' },
                        y: { type: 'number', position: 'left' },
                        myAxis: { type: 'number' },
                    },
                };

                const preparedOptions = prepareOptions(options);

                expect(Object.keys(preparedOptions.axes ?? {})).toHaveLength(3);
                expect(preparedOptions.axes).toMatchObject({
                    x: { type: 'category' },
                    y: { type: 'number' },
                    __AXIS_ID_2: { type: 'number' },
                });
                expect(preparedOptions.series?.[0]).toMatchObject({
                    xKeyAxis: 'x',
                    yKeyAxis: 'y',
                });
            });

            it('should position unreferenced axes without a position as secondary vertical axes', () => {
                const options: AgCartesianChartOptions = {
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                    axes: {
                        x: { type: 'category' },
                        y: { type: 'number' },
                        myAxis: { type: 'number' },
                        myOtherAxis: { type: 'number' },
                    },
                };

                const preparedOptions = prepareOptions(options);

                expect(preparedOptions.axes).toMatchObject({
                    x: { position: 'bottom' },
                    y: { position: 'left' },
                    __AXIS_ID_2: { position: 'right' },
                    __AXIS_ID_3: { position: 'left' },
                });
            });

            it('should let a theme position place an unreferenced axis without one', () => {
                const options: AgCartesianChartOptions = {
                    theme: { overrides: { line: { axes: { number: { position: 'top' } } } } },
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                    axes: { x: { type: 'category' }, y: { type: 'number' }, myAxis: { type: 'number' } },
                };

                const preparedOptions = prepareOptions(options);

                expect(preparedOptions.axes).toMatchObject({
                    x: { position: 'bottom' },
                    y: { position: 'left' },
                    __AXIS_ID_2: { position: 'top' },
                });
            });

            it.each([
                {
                    name: 'a primary axis',
                    axes: { x: { position: 'middle' }, y: { type: 'number' } },
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                    expected: { x: { position: 'bottom' }, y: { position: 'left' } },
                },
                {
                    name: 'a referenced secondary axis',
                    axes: { x: { type: 'category' }, y: { type: 'number' }, y2: { position: 'middle' } },
                    series: [
                        { type: 'line', xKey: 'x', yKey: 'y' },
                        { type: 'line', xKey: 'x', yKey: 'z', yKeyAxis: 'y2' },
                    ],
                    expected: {
                        x: { position: 'bottom' },
                        y: { position: 'left' },
                        __AXIS_ID_2: { position: 'right' },
                    },
                },
                {
                    name: 'a referenced secondary axis of a horizontal series',
                    axes: { x: { type: 'number' }, y: { type: 'category' }, y2: { position: 'middle' } },
                    series: [
                        { type: 'bar', direction: 'horizontal', xKey: 'x', yKey: 'y' },
                        { type: 'bar', direction: 'horizontal', xKey: 'x', yKey: 'z', yKeyAxis: 'y2' },
                    ],
                    expected: { __AXIS_ID_2: { position: 'top' } },
                },
            ])('should position $name without a type whose position is invalid', ({ axes, series, expected }) => {
                const preparedOptions = prepareOptions({ axes, series } as AgCartesianChartOptions);

                expect(preparedOptions.axes).toMatchObject(expected);
                expect(String((console.warn as Mock).mock.calls[0]?.[0])).toContain('cannot be set to `"middle"`');
            });

            describe('series referencing axes by key', () => {
                const series = [
                    { type: 'line', xKey: 'x', yKey: 'total', yKeyAxis: 'axisA' },
                    { type: 'line', xKey: 'x', yKey: 'gold', yKeyAxis: 'axisB' },
                ];
                const seriesAxes = (preparedOptions: AgCartesianChartOptions) =>
                    preparedOptions.series?.map((s) => ({
                        x: optionAt(preparedOptions.axes, String(optionAt(s, 'xKeyAxis'))),
                        y: optionAt(preparedOptions.axes, String(optionAt(s, 'yKeyAxis'))),
                    }));
                const warnings = () => (console.warn as Mock).mock.calls.map(([m]) => String(m));

                it('should place each series on its own vertical axis when an axes key matches no series', () => {
                    const preparedOptions = prepareOptions({
                        series,
                        axes: { orphanKey: { type: 'number' } },
                    } as AgCartesianChartOptions);

                    expect(seriesAxes(preparedOptions)).toMatchObject([
                        { x: { type: 'category', position: 'bottom' }, y: { type: 'number', position: 'left' } },
                        { x: { type: 'category', position: 'bottom' }, y: { type: 'number', position: 'right' } },
                    ]);
                });

                it('should place an axis omitted from axes opposite one positioned on the right', () => {
                    const preparedOptions = prepareOptions({
                        series,
                        axes: { axisB: { position: 'right' } },
                    } as AgCartesianChartOptions);

                    expect(seriesAxes(preparedOptions)).toMatchObject([
                        { y: { position: 'left' } },
                        { y: { position: 'right' } },
                    ]);
                });

                it('should ignore and warn about a position that does not match how a series uses the axis', () => {
                    const preparedOptions = prepareOptions({
                        series,
                        axes: { axisA: { position: 'top' } },
                    } as AgCartesianChartOptions);

                    // Placed as `axisA: {}` would be: an unpositioned user axis is secondary.
                    expect(seriesAxes(preparedOptions)).toMatchObject([
                        { x: { type: 'category', position: 'bottom' }, y: { type: 'number', position: 'right' } },
                        { x: { type: 'category', position: 'bottom' }, y: { type: 'number', position: 'left' } },
                    ]);
                    expect(warnings()).toEqual([expect.stringContaining('`axes.axisA.position`')]);
                });

                it('should keep swapped positions on the default axes keys', () => {
                    const preparedOptions = prepareOptions({
                        series: [{ type: 'line', xKey: 'x', yKey: 'total' }],
                        axes: { x: { type: 'number', position: 'left' }, y: { type: 'category', position: 'bottom' } },
                    } as AgCartesianChartOptions);

                    expect(seriesAxes(preparedOptions)).toMatchObject([
                        { x: { type: 'category', position: 'bottom' }, y: { type: 'number', position: 'left' } },
                    ]);
                    expect(warnings()).toEqual([]);
                });

                it('should keep swapped positions on axes keys that series reference', () => {
                    const preparedOptions = prepareOptions({
                        series: [{ type: 'line', xKey: 'x', yKey: 'total', xKeyAxis: 'axisA' }],
                        axes: {
                            axisA: { type: 'number', position: 'left' },
                            y: { type: 'category', position: 'bottom' },
                        },
                    } as AgCartesianChartOptions);

                    expect(seriesAxes(preparedOptions)).toMatchObject([
                        { x: { type: 'category', position: 'bottom' }, y: { type: 'number', position: 'left' } },
                    ]);
                    expect(warnings()).toEqual([]);
                });
            });

            // TODO: predict the axes based on their types?
            it.fails(
                'should remap axes when no position is provided and keys are non-standard and axes are in wrong order',
                () => {
                    const options: AgCartesianChartOptions = {
                        series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                        axes: {
                            myAxis0: { type: 'number' },
                            myAxis1: { type: 'time' },
                        },
                    };

                    const preparedOptions = prepareOptions(options);

                    expect(Object.keys(preparedOptions.axes ?? {})).toHaveLength(2);
                    expect(preparedOptions.axes).toMatchObject({
                        x: { type: 'time' },
                        y: { type: 'number' },
                    });
                    expect(preparedOptions.series?.[0]).toMatchObject({
                        xKeyAxis: 'x',
                        yKeyAxis: 'y',
                    });
                }
            );

            it('should create default axes by series type', () => {
                const options: AgCartesianChartOptions = {
                    series: [{ type: 'scatter', xKey: 'x', yKey: 'y' }],
                };

                const preparedOptions = prepareOptions(options);

                expect(Object.keys(preparedOptions.axes ?? {})).toHaveLength(2);
                expect(preparedOptions.axes).toMatchObject({
                    x: { type: 'number', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                });
            });

            it('should create default axes when series have axis keys but no axes are provided', () => {
                const options: AgCartesianChartOptions = {
                    series: [{ type: 'line', xKey: 'x', yKey: 'y', xKeyAxis: 'myXAxis', yKeyAxis: 'myYAxis' }],
                };

                const preparedOptions = prepareOptions(options);

                expect(Object.keys(preparedOptions.axes ?? {})).toHaveLength(2);
                expect(preparedOptions.axes).toMatchObject({
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                });
                expect(preparedOptions.series?.[0]).toMatchObject({
                    xKeyAxis: 'x',
                    yKeyAxis: 'y',
                });
            });

            it('should create new axes when series have axis keys that do not match provided axes', () => {
                const options: AgCartesianChartOptions = {
                    series: [{ type: 'line', xKey: 'x', yKey: 'y', xKeyAxis: 'myXAxis', yKeyAxis: 'myYAxis' }],
                    axes: {
                        x: { type: 'category', position: 'bottom' },
                    },
                };

                const preparedOptions = prepareOptions(options);

                expect(Object.keys(preparedOptions.axes ?? {})).toHaveLength(3);
                expect(preparedOptions.axes).toMatchObject({
                    x: { type: 'category', position: 'bottom' },
                    __AXIS_ID_2: { type: 'category', position: 'top' },
                    y: { type: 'number', position: 'left' },
                });
                expect(preparedOptions.series?.[0]).toMatchObject({
                    xKeyAxis: '__AXIS_ID_2', // user's myXAxis
                    yKeyAxis: 'y', // user's myYAxis, since no axes.y provided
                });
            });

            it('should create default and secondary axes when series have axis keys but no axes are provided', () => {
                const options: AgCartesianChartOptions = {
                    series: [
                        { type: 'line', xKey: 'x', yKey: 'y', yKeyAxis: 'myYAxis' },
                        { type: 'line', xKey: 'x', yKey: 'y' },
                    ],
                };

                const preparedOptions = prepareOptions(options);

                expect(Object.keys(preparedOptions.axes ?? {})).toHaveLength(3);
                expect(preparedOptions.axes).toMatchObject({
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                    __AXIS_ID_2: { type: 'number', position: 'right' },
                });
                expect(preparedOptions.series?.[0]).toMatchObject({
                    xKeyAxis: 'x',
                    yKeyAxis: 'y', // user's myYAxis becomes the primary y-axis
                });
                expect(preparedOptions.series?.[1]).toMatchObject({
                    xKeyAxis: 'x',
                    yKeyAxis: '__AXIS_ID_2', // the implicit `yKeyAxis: 'y'` axis becomes a secondary axis
                });
            });

            it('should remap and create default axes', () => {
                const options: AgCartesianChartOptions = {
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                    axes: {
                        y: { type: 'category', position: 'bottom' },
                        myAxis: { type: 'number', position: 'top' },
                    },
                };

                const preparedOptions = prepareOptions(options);

                expect(Object.keys(preparedOptions.axes ?? {})).toHaveLength(3);
                expect(preparedOptions.axes).toMatchObject({
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                    __AXIS_ID_1: { type: 'number', position: 'top' },
                });
                expect(preparedOptions.series?.[0]).toMatchObject({
                    xKeyAxis: 'x',
                    yKeyAxis: 'y',
                });
            });

            it('should predict missing types and positions', () => {
                const options: AgCartesianChartOptions = {
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                    axes: {
                        x: {},
                        y: {},
                    },
                };

                const preparedOptions = prepareOptions(options);

                expect(Object.keys(preparedOptions.axes ?? {})).toHaveLength(2);
                expect(preparedOptions.axes).toMatchObject({
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                });
            });

            it('should predict missing types and positions for secondary axes', () => {
                const options: AgCartesianChartOptions = {
                    series: [
                        { type: 'line', xKey: 'x', yKey: 'y' },
                        { type: 'line', xKey: 'x', yKey: 'y', yKeyAxis: 'myAxis' },
                    ],
                    axes: {
                        x: {},
                        y: {},
                        myAxis: {},
                    },
                };

                const preparedOptions = prepareOptions(options);

                expect(Object.keys(preparedOptions.axes ?? {})).toHaveLength(3);
                expect(preparedOptions.axes).toMatchObject({
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                    __AXIS_ID_2: { type: 'number', position: 'right' },
                });
            });

            it('should should predict missing types when given positions', () => {
                const options: AgCartesianChartOptions = {
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                    axes: {
                        myAxis1: { position: 'left' },
                        myAxis2: { position: 'bottom' },
                    },
                };

                const preparedOptions = prepareOptions(options);

                expect(Object.keys(preparedOptions.axes ?? {})).toHaveLength(2);
                expect(preparedOptions.axes).toMatchObject({
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                });
            });

            it('should predict missing positions for primary axes when secondary axes have positions', () => {
                const options: AgCartesianChartOptions = {
                    series: [
                        { type: 'line', xKey: 'x', yKey: 'y' },
                        { type: 'line', xKey: 'x', yKey: 'y', yKeyAxis: 'myAxis' },
                    ],
                    axes: {
                        x: {},
                        y: {},
                        myAxis: { position: 'right' },
                    },
                };

                const preparedOptions = prepareOptions(options);

                expect(Object.keys(preparedOptions.axes ?? {})).toHaveLength(3);
                expect(preparedOptions.axes).toMatchObject({
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                    __AXIS_ID_2: { type: 'number', position: 'right' },
                });
            });

            it('should predict missing positions when primary and secondary axes given types', () => {
                const options: AgCartesianChartOptions = {
                    series: [
                        { type: 'line', xKey: 'x', yKey: 'y' },
                        { type: 'line', xKey: 'x', yKey: 'y', yKeyAxis: 'myAxis' },
                    ],
                    axes: {
                        x: {},
                        y: { type: 'number' },
                        myAxis: { type: 'number' },
                    },
                };

                const preparedOptions = prepareOptions(options);

                expect(Object.keys(preparedOptions.axes ?? {})).toHaveLength(3);
                expect(preparedOptions.axes).toMatchObject({
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                    __AXIS_ID_2: { type: 'number', position: 'right' },
                });
            });

            it('should discard secondary axes that are not referenced and have no position or type', () => {
                const options: AgCartesianChartOptions = {
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                    axes: {
                        myAxis1: {},
                        myAxis2: {},
                        myAxis3: {},
                    },
                };

                const preparedOptions = prepareOptions(options);

                expect(Object.keys(preparedOptions.axes ?? {})).toHaveLength(2);
            });

            it('should discard invalid axes', () => {
                const options: AgCartesianChartOptions = {
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                    axes: {
                        x: { type: invalidOption('invalid') },
                        y: { type: invalidOption('invalid') },
                    },
                };

                const preparedOptions = prepareOptions(options);

                expect(console.warn).toHaveBeenCalledTimes(2);
                const [[message1], [message2]] = (console.warn as Mock).mock.calls;
                expect(message1).toContain('Unknown type `invalid` at `axes.x.type`');
                expect(message2).toContain('Unknown type `invalid` at `axes.y.type`');

                expect(Object.keys(preparedOptions.axes ?? {})).toHaveLength(2);
                expect(preparedOptions.axes).toMatchObject({
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                });
            });

            it('should discard invalid axes and keep valid axes', () => {
                const options: AgCartesianChartOptions = {
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                    axes: {
                        x: { type: invalidOption('invalid') },
                        y: { type: 'category', position: 'right' },
                    },
                };

                const preparedOptions = prepareOptions(options);

                expect(console.warn).toHaveBeenCalledTimes(1);
                const [[message1]] = (console.warn as Mock).mock.calls;
                expect(message1).toContain('Unknown type `invalid` at `axes.x.type`');

                expect(Object.keys(preparedOptions.axes ?? {})).toHaveLength(2);
                expect(preparedOptions.axes).toMatchObject({
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'category', position: 'right' },
                });
            });

            it('should flip axes when a series is horizontal', () => {
                const options: AgCartesianChartOptions = {
                    series: [{ type: 'bar', xKey: 'x', yKey: 'y', direction: 'horizontal' }],
                    axes: {
                        x: { type: 'category', position: 'left' },
                        y: { type: 'number', position: 'bottom' },
                    },
                };

                const preparedOptions = prepareOptions(options);

                expect(Object.keys(preparedOptions.axes ?? {})).toHaveLength(2);
                expect(preparedOptions.axes).toMatchObject({
                    x: { type: 'number', position: 'bottom' },
                    y: { type: 'category', position: 'left' },
                });
                expect(preparedOptions.series?.[0]).toMatchObject({
                    xKeyAxis: 'y',
                    yKeyAxis: 'x',
                });
            });

            it('should flip axes when a theme override makes a series horizontal', () => {
                const options: AgCartesianChartOptions = {
                    series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
                    theme: { overrides: { bar: { series: { direction: 'horizontal' } } } },
                };

                const preparedOptions = prepareOptions(options);

                expect(preparedOptions.axes).toMatchObject({
                    x: { type: 'number', position: 'bottom' },
                    y: { type: 'category', position: 'left' },
                });
                expect(preparedOptions.series?.[0]).toMatchObject({
                    direction: 'horizontal',
                    xKeyAxis: 'y',
                    yKeyAxis: 'x',
                });
            });

            it('should flip provided axes when a theme override makes a series horizontal', () => {
                const options: AgCartesianChartOptions = {
                    series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
                    axes: {
                        y: { type: 'category', position: 'left' },
                        x: { type: 'number', position: 'bottom' },
                    },
                    theme: { overrides: { bar: { series: { direction: 'horizontal' } } } },
                };

                const preparedOptions = prepareOptions(options);

                expect(preparedOptions.axes).toMatchObject({
                    x: { type: 'number', position: 'bottom' },
                    y: { type: 'category', position: 'left' },
                });
                expect(preparedOptions.series?.[0]).toMatchObject({ xKeyAxis: 'y', yKeyAxis: 'x' });
            });

            it.each([
                ['an untyped axis', { axes: { y: { position: 'left', title: { text: { $path: '/title/text' } } } } }],
                ['initial state', { initialState: { zoom: { $path: '/title' } } }],
            ])('should not interpret a private theme operator in %s', (_name, options) => {
                const preparedOptions = prepareOptions({
                    title: { text: 'secret-title' },
                    data: [{ x: 'a', y: 1 }],
                    series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
                    ...options,
                } as AgCartesianChartOptions);

                expect(JSON.stringify(preparedOptions).split('secret-title')).toHaveLength(2);
            });

            it('should flip axes when a theme operator makes a series horizontal', () => {
                const options: AgCartesianChartOptions = {
                    series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
                    theme: {
                        // @ts-expect-error theme operations are resolved at runtime but not typed in overrides
                        overrides: { bar: { series: { direction: { $lightDark: ['horizontal', 'vertical'] } } } },
                    },
                };

                const preparedOptions = prepareOptions(options);

                expect(preparedOptions.axes).toMatchObject({
                    x: { type: 'number', position: 'bottom' },
                    y: { type: 'category', position: 'left' },
                });
                expect(preparedOptions.series?.[0]).toMatchObject({
                    direction: 'horizontal',
                    xKeyAxis: 'y',
                    yKeyAxis: 'x',
                });
            });

            it('should predict axes for a series made horizontal by a theme override', () => {
                const options: AgCartesianChartOptions = {
                    data: [
                        { x: new Date(2020, 0, 1), y: 1 },
                        { x: new Date(2020, 0, 2), y: 2 },
                    ],
                    series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
                    theme: { overrides: { bar: { series: { direction: 'horizontal' } } } },
                };

                const preparedOptions = prepareOptions(options);

                expect(preparedOptions.axes).toMatchObject({
                    x: { type: 'number', position: 'bottom' },
                    y: { type: 'time', position: 'left' },
                });
            });

            it('should let a series direction take precedence over a theme override', () => {
                const options: AgCartesianChartOptions = {
                    series: [{ type: 'bar', xKey: 'x', yKey: 'y', direction: 'vertical' }],
                    theme: { overrides: { bar: { series: { direction: 'horizontal' } } } },
                };

                const preparedOptions = prepareOptions(options);

                expect(preparedOptions.axes).toMatchObject({
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                });
                expect(preparedOptions.series?.[0]).toMatchObject({ direction: 'vertical' });
            });

            it('should flip axes when a series is horizontal and no axes are provided', () => {
                const options: AgCartesianChartOptions = {
                    series: [
                        { type: 'bar', xKey: 'x', yKey: 'y', direction: 'horizontal', yKeyAxis: 'myAxis1' },
                        { type: 'bar', xKey: 'x', yKey: 'y', direction: 'horizontal', yKeyAxis: 'myAxis2' },
                    ],
                };

                const preparedOptions = prepareOptions(options);

                expect(Object.keys(preparedOptions.axes ?? {})).toHaveLength(3);
                expect(preparedOptions.axes).toMatchObject({
                    x: { type: 'number', position: 'bottom' }, // myAxis1
                    y: { type: 'category', position: 'left' },
                    __AXIS_ID_2: { type: 'number', position: 'top' }, // myAxis2
                });
                expect(preparedOptions.series?.[0]).toMatchObject({
                    xKeyAxis: 'y',
                    yKeyAxis: 'x', // myAxis1
                });
                expect(preparedOptions.series?.[1]).toMatchObject({
                    xKeyAxis: 'y',
                    yKeyAxis: '__AXIS_ID_2', // myAxis2
                });
            });

            it('should flip and position axes when a series is horizontal', () => {
                const options: AgCartesianChartOptions = {
                    series: [
                        {
                            type: 'bar',
                            xKey: 'x',
                            yKey: 'y',
                            direction: 'horizontal',
                            xKeyAxis: 'myAxis1', // should be left
                            yKeyAxis: 'myAxis2', // should be bottom
                        },
                        {
                            type: 'bar',
                            xKey: 'x',
                            yKey: 'y',
                            direction: 'horizontal',
                            xKeyAxis: 'myAxis1', // should be left
                            yKeyAxis: 'myAxis3', // should be top
                        },
                    ],
                    axes: {
                        myAxis1: { type: 'category' }, // should be left
                        myAxis2: { type: 'number' }, // should be bottom
                        myAxis3: { type: 'number' }, // should be top
                    },
                };

                const preparedOptions = prepareOptions(options);

                expect(Object.keys(preparedOptions.axes ?? {})).toHaveLength(3);
                expect(preparedOptions.axes).toMatchObject({
                    x: { type: 'number', position: 'bottom' }, // myAxis2
                    y: { type: 'category', position: 'left' }, // myAxis1
                    __AXIS_ID_2: { type: 'number', position: 'top' }, // myAxis3
                });
            });

            it('should alternate secondary x-axis positions', () => {
                const options: AgCartesianChartOptions = {
                    series: [
                        { type: 'line', xKey: 'x', yKey: 'y', xKeyAxis: 'myAxis1' },
                        { type: 'line', xKey: 'x', yKey: 'y', xKeyAxis: 'myAxis2' },
                        { type: 'line', xKey: 'x', yKey: 'y', xKeyAxis: 'myAxis3' },
                        { type: 'line', xKey: 'x', yKey: 'y', xKeyAxis: 'myAxis4' },
                    ],
                };

                const preparedOptions = prepareOptions(options);

                expect(Object.keys(preparedOptions.axes ?? {})).toHaveLength(5);
                expect(preparedOptions.axes).toMatchObject({
                    x: { type: 'category', position: 'bottom' },
                    __AXIS_ID_2: { type: 'category', position: 'top' },
                    __AXIS_ID_3: { type: 'category', position: 'bottom' },
                    __AXIS_ID_4: { type: 'category', position: 'bottom' },
                });
            });

            it('should alternate secondary y-axis positions', () => {
                const options: AgCartesianChartOptions = {
                    series: [
                        { type: 'line', xKey: 'x', yKey: 'y', yKeyAxis: 'myAxis1' },
                        { type: 'line', xKey: 'x', yKey: 'y', yKeyAxis: 'myAxis2' },
                        { type: 'line', xKey: 'x', yKey: 'y', yKeyAxis: 'myAxis3' },
                        { type: 'line', xKey: 'x', yKey: 'y', yKeyAxis: 'myAxis4' },
                    ],
                };

                const preparedOptions = prepareOptions(options);

                expect(Object.keys(preparedOptions.axes ?? {})).toHaveLength(5);
                expect(preparedOptions.axes).toMatchObject({
                    y: { type: 'number', position: 'left' },
                    __AXIS_ID_2: { type: 'number', position: 'right' },
                    __AXIS_ID_3: { type: 'number', position: 'left' },
                    __AXIS_ID_4: { type: 'number', position: 'left' },
                });
            });
        });
    });

    // Pins the post-theme-merge `processedOptions` for the documented AG Grid sparkline colDefs, so any
    // change to how the preset's theme template is layered shows up as a snapshot diff.
    describe('#prepareOptions > sparkline preset', () => {
        beforeEach(__clearStructuralCacheForTests);

        const sparklineData = [1, 3, 2, 5, 4];

        function sparklineTooltipRenderer(params: { xValue: any; yValue: any }) {
            return { title: String(params.xValue), content: String(params.yValue) };
        }

        function markerItemStyler(params: { highlightState?: string }) {
            return params.highlightState === 'highlighted-item' ? { size: 7 } : { size: 0 };
        }

        function labelFormatter(params: { value: any }) {
            return `${params.value}%`;
        }

        it('resolves a bar sparkline with user-supplied axis styling', () => {
            const options: AgSparklineOptions = {
                type: 'bar',
                direction: 'vertical',
                fill: '#fac858',
                data: sparklineData,
                axis: { type: 'category', stroke: '#cccccc', strokeWidth: 2, visible: true },
            };

            const preparedOptions = prepareSparklineOptions(options);

            expect(preparedOptions).toMatchSnapshot();
        });

        it('resolves a horizontal bar sparkline with user-supplied axis styling', () => {
            const options: AgSparklineOptions = {
                type: 'bar',
                direction: 'horizontal',
                min: 0,
                max: 6,
                fill: '#5470c6',
                data: sparklineData,
                axis: { type: 'category', stroke: '#cccccc', strokeWidth: 2, visible: true },
            };

            const preparedOptions = prepareSparklineOptions(options);

            expect(preparedOptions).toMatchSnapshot();
        });

        it('resolves a line sparkline with top-level padding', () => {
            const options: AgSparklineOptions = {
                type: 'line',
                stroke: 'rgb(124, 255, 178)',
                strokeWidth: 2,
                data: sparklineData,
                padding: { top: 5, bottom: 5 },
            };

            const preparedOptions = prepareSparklineOptions(options);

            expect(preparedOptions).toMatchSnapshot();
        });

        it('resolves an area sparkline with fill opacity and a marker styler', () => {
            const options: AgSparklineOptions = {
                type: 'area',
                fill: 'rgba(216, 204, 235, 0.3)',
                fillOpacity: 0.5,
                stroke: 'rgb(119,77,185)',
                data: sparklineData,
                marker: { enabled: true, size: 0, itemStyler: markerItemStyler },
                axis: { type: 'category', stroke: 'rgb(204, 204, 235)' },
            };

            const preparedOptions = prepareSparklineOptions(options);

            expect(preparedOptions).toMatchSnapshot();
        });

        it('resolves a line sparkline with a tooltip renderer and a marker styler', () => {
            const options: AgSparklineOptions = {
                type: 'line',
                stroke: 'rgb(124, 255, 178)',
                data: sparklineData,
                marker: { enabled: true, size: 0, itemStyler: markerItemStyler },
                tooltip: { renderer: sparklineTooltipRenderer },
            };

            const preparedOptions = prepareSparklineOptions(options);

            expect(preparedOptions).toMatchSnapshot();
        });

        it('resolves a bar sparkline with labels and a label formatter', () => {
            const options: AgSparklineOptions = {
                type: 'bar',
                direction: 'vertical',
                fill: '#fac858',
                data: sparklineData,
                padding: { top: 10, bottom: 10 },
                label: {
                    enabled: true,
                    color: '#999999',
                    placement: 'inside-end',
                    fontSize: 7.5,
                    padding: 1,
                    formatter: labelFormatter,
                },
            };

            const preparedOptions = prepareSparklineOptions(options);

            expect(preparedOptions).toMatchSnapshot();
        });

        it('resolves a line sparkline with a user theme override', () => {
            const options: AgSparklineOptions = {
                type: 'line',
                stroke: 'rgb(124, 255, 178)',
                data: sparklineData,
                // The preset's own theme sets `keyboard: { enabled: false }`, so this pins which
                // layer wins when the user overrides the same key.
                theme: { overrides: { common: { keyboard: { enabled: true } } } },
            };

            const preparedOptions = prepareSparklineOptions(options);

            expect(preparedOptions).toMatchSnapshot();
        });
    });

    describe('displayNullData propagation', () => {
        it('should propagate displayNullData to series allowNullKeys', () => {
            const options: AgCartesianChartOptions = {
                data: [
                    { x: null, y: 1 },
                    { x: 'a', y: 2 },
                ],
                series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
                // @ts-expect-error `displayNullData` is read by the options processing but is not in the public types
                displayNullData: true,
            };

            const processed = prepareOptions(options);
            expect(optionAt(processed, 'series[0].allowNullKeys')).toBe(true);
        });

        it('should not propagate displayNullData when series has explicit allowNullKeys', () => {
            const series: AgBarSeriesOptions = {
                type: 'bar',
                xKey: 'x',
                yKey: 'y',
                // @ts-expect-error `allowNullKeys` is an internal series option that the public types do not list
                allowNullKeys: false,
            };
            const options: AgCartesianChartOptions = {
                data: [{ x: null, y: 1 }],
                series: [series],
                // @ts-expect-error `displayNullData` is read by the options processing but is not in the public types
                displayNullData: true,
            };

            const processed = prepareOptions(options);
            expect(strictOptionAt(processed, 'series[0].allowNullKeys')).toBe(false);
        });

        it('should not set allowNullKeys when displayNullData is not provided', () => {
            const options: AgCartesianChartOptions = {
                data: [{ x: 'a', y: 1 }],
                series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
            };

            const processed = prepareOptions(options);
            expect(strictOptionAt(processed, 'series[0].allowNullKeys')).toBeUndefined();
        });
    });

    describe('font extraction', () => {
        function extractFonts(userOptions: AgChartOptions) {
            const chartOptions = new ChartOptions(userOptions, {} as AgChartOptions, {}, {}, {});
            return {
                fonts: chartOptions.fonts ?? new Set<string>(),
                googleFonts: chartOptions.googleFonts ?? new Set<string>(),
            };
        }

        it('collects weight-specific shorthands for concrete families and excludes generics', () => {
            const { fonts } = extractFonts({
                data: [{ x: 'a', y: 1 }],
                series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
                title: {
                    text: [{ text: '★', fontFamily: 'Font Awesome 6 Free', fontWeight: 900 }],
                },
                subtitle: { text: 'S', fontFamily: 'CustomFont, sans-serif' },
            } as AgChartOptions);

            // Weight is part of the spec: a family shipping one file per weight (e.g. FontAwesome solid
            // vs regular) must load the file the options reference.
            expect(fonts).toContain('900 16px "Font Awesome 6 Free"');
            expect(fonts).toContain('16px CustomFont');
            expect([...fonts].some((spec) => spec.includes('sans-serif'))).toBe(false);
        });

        it('routes google fonts to the googleFonts CDN set', () => {
            const { googleFonts } = extractFonts({
                data: [{ x: 'a', y: 1 }],
                series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
                loadGoogleFonts: true,
                title: { text: 'T', fontFamily: { googleFont: 'Pacifico' } },
            } as AgChartOptions);

            expect(googleFonts).toContain('Pacifico');
        });

        it('converts array and google-font values of *FontFamily theme params to strings', () => {
            const chartOptions = new ChartOptions(
                {
                    data: [{ x: 'a', y: 1 }],
                    series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
                    loadGoogleFonts: true,
                    title: { text: 'T' },
                    subtitle: { text: 'S' },
                    footnote: { text: 'F' },
                    theme: {
                        params: {
                            titleFontFamily: ['Georgia', 'serif'],
                            titleFontWeight: 'bold',
                            subtitleFontFamily: { googleFont: 'Roboto' },
                            footnoteFontFamily: [{ googleFont: 'Pacifico' }, 'cursive'],
                        },
                    },
                } as AgChartOptions,
                {} as AgChartOptions,
                {},
                {},
                {}
            );
            const { processedOptions } = chartOptions;

            expect(optionAt(processedOptions, 'title.fontFamily')).toBe('Georgia, serif');
            expect(optionAt(processedOptions, 'subtitle.fontFamily')).toBe('Roboto');
            expect(optionAt(processedOptions, 'footnote.fontFamily')).toBe('Pacifico, cursive');
            expect(chartOptions.googleFonts).toEqual(new Set(['Roboto', 'Pacifico']));
            expect(chartOptions.fonts).toContain('bold 16px Georgia');
            expect(console.error).not.toHaveBeenCalled();
        });

        it.each([
            {
                name: 'a google-font',
                chromeFontFamily: { googleFont: 'Lato' },
                expected: 'Lato',
                googleFonts: ['Lato'],
            },
            {
                name: 'a mixed array',
                chromeFontFamily: [{ googleFont: 'Lato' }, 'sans-serif'],
                expected: 'Lato, sans-serif',
                googleFonts: ['Lato'],
            },
            {
                name: 'a string-array',
                chromeFontFamily: ['Verdana', 'sans-serif'],
                expected: 'Verdana, sans-serif',
                googleFonts: [],
            },
        ])('converts $name chromeFontFamily param to a string', ({ chromeFontFamily, expected, googleFonts }) => {
            const chartOptions = new ChartOptions(
                {
                    data: [{ x: 'a', y: 1 }],
                    series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
                    loadGoogleFonts: true,
                    theme: { params: { chromeFontFamily } },
                } as AgChartOptions,
                {} as AgChartOptions,
                {},
                {},
                {}
            );

            // This param only feeds `--ag-charts-chrome-font-family`, so it must resolve to a CSS font-family string.
            expect(chartOptions.themeParameters.chromeFontFamily).toBe(expected);
            expect(chartOptions.googleFonts ?? new Set()).toEqual(new Set(googleFonts));
            expect(console.error).not.toHaveBeenCalled();
        });

        it('carries the referenced-font set through a fast-path delta update', () => {
            const baseOptions: AgChartOptions = {
                data: [{ x: 'a', y: 1 }],
                series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
                title: { text: [{ text: '★', fontFamily: 'Font Awesome 6 Free', fontWeight: 900 }] },
            } as AgChartOptions;
            const base = new ChartOptions(baseOptions, {} as AgChartOptions, {}, {}, {});

            // A width-only delta takes the fast path, which never re-extracts fonts.
            const updated = new ChartOptions(base, {} as AgChartOptions, {}, {}, {}, { width: 400 });

            expect(updated.fonts).toContain('900 16px "Font Awesome 6 Free"');
        });
    });

    describe('mini-chart series theme defaults', () => {
        it('substitutes css variables while resolving the series defaults', () => {
            const theme = new ChartTheme({ params: { foregroundColor: 'var(--fg)' } });

            const defaults = resolveSeriesThemeDefaultsMemoised(theme, 'line', ModuleRegistry.resolveModuleScope(), {
                'var(--fg)': '#123456',
            });

            expect(defaults.type).toBe('line');
            expect(JSON.stringify(defaults)).not.toContain('var(--fg)');
        });
    });

    const mockComputedStyle = (container: HTMLElement, values: Record<string, string>) => {
        vi.spyOn(container.ownerDocument.defaultView!, 'getComputedStyle').mockReturnValue(fakeComputedStyle(values));
    };

    describe('invalid `ontoColor` var fallback (AG-17816 AC4)', () => {
        it('drops the invalid ontoColor, leaving ref + mix (transparency)', () => {
            const container = document.createElement('div');
            mockComputedStyle(container, { '--bad': 'not-a-color' });
            const chartOptions = new ChartOptions({}, {} as AgChartOptions, {}, {}, {});

            const node: any = { foregroundColor: { ref: 'accentColor', mix: 0.5, ontoColor: 'var(--bad)' } };
            chartOptions.processCSSVariablesPartial(node, container);

            expect(node).toEqual({ foregroundColor: { ref: 'accentColor', mix: 0.5 } });
            expect((console.warn as Mock).mock.calls.some(([m]) => String(m).includes('is not a valid color'))).toBe(
                true
            );
        });

        it('resolves a nested var() fallback in ontoColor', () => {
            const container = document.createElement('div');
            mockComputedStyle(container, { '--fallback': '#00ff00' });
            const chartOptions = new ChartOptions({}, {} as AgChartOptions, {}, {}, {});

            const node: any = {
                foregroundColor: { ref: 'accentColor', mix: 0.5, ontoColor: 'var(--onto, var(--fallback))' },
            };
            const cssVariables = chartOptions.processCSSVariablesPartial(node, container);

            expect(cssVariables).toEqual({ 'var(--onto, var(--fallback))': '#00ff00' });
            expect(node.foregroundColor).toEqual({
                ref: 'accentColor',
                mix: 0.5,
                ontoColor: 'var(--onto, var(--fallback))',
            });
        });

        it('deletes only the offending key for a direct-value invalid var', () => {
            const container = document.createElement('div');
            mockComputedStyle(container, { '--bad': 'not-a-color' });
            const chartOptions = new ChartOptions({}, {} as AgChartOptions, {}, {}, {});

            const node: any = { foregroundColor: 'var(--bad)', backgroundColor: 'red' };
            chartOptions.processCSSVariablesPartial(node, container);

            expect(node).toEqual({ backgroundColor: 'red' });
        });

        it('resolves an invalid ontoColor var on a theme param to the ref + mix blend, not undefined', () => {
            const container = document.createElement('div');
            // Attached: a detached container defers an unset variable rather than reporting it.
            document.body.append(container);
            onTestFinished(() => container.remove());
            mockComputedStyle(container, {});

            const chartOptions = new ChartOptions<AgChartOptions>(
                {
                    container,
                    theme: {
                        params: {
                            accentColor: '#ff0000',
                            foregroundColor: { ref: 'accentColor', mix: 0.5, ontoColor: 'var(--bad)' },
                        },
                    },
                    data: [{ x: 'a', y: 1 }],
                    series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
                    axes: { x: { type: 'category' }, y: { type: 'number' } },
                },
                {} as AgChartOptions,
                {},
                {},
                {}
            );

            expect(chartOptions.themeParameters.foregroundColor).toBe('rgba(255, 0, 0, 0.5)');
            expect((console.warn as Mock).mock.calls.some(([m]) => String(m).includes('is not a valid color'))).toBe(
                true
            );
        });
    });

    describe('incomplete var() values', () => {
        const value = 'var(--x, rgb(1,2,3) junk{} .testMarker{})';

        it.each([
            ['a title text', { title: { text: value } }, 'title.text'],
            ['a series yName', { series: [{ type: 'bar', xKey: 'x', yKey: 'y', yName: value }] }, 'series[0].yName'],
            [
                'an annotation text',
                { initialState: { annotations: [{ type: 'text', x: 'a', y: 1, text: value }] } },
                'initialState.annotations[0].text',
            ],
        ])('does not collect %s as a CSS variable', (_name, options, path) => {
            const container = document.createElement('div');
            document.body.append(container);
            onTestFinished(() => container.remove());
            mockComputedStyle(container, {});

            const chartOptions = new ChartOptions<AgChartOptions>(
                {
                    container,
                    data: [{ x: 'a', y: 1 }],
                    series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
                    ...options,
                } as AgChartOptions,
                {} as AgChartOptions,
                {},
                {},
                {}
            );

            expect(chartOptions.processedCSSVariables).not.toHaveProperty([value]);
            expect(optionAt(chartOptions.processedOptions, path)).toBe(value);
        });
    });

    describe('complete var() values outside colour options (AG-19346)', () => {
        const value = 'var(--brand)';
        const createChartOptions = (container: HTMLElement, options: object) =>
            new ChartOptions<AgChartOptions>(
                {
                    container,
                    data: [{ x: 'a', y: 1 }],
                    series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
                    ...options,
                } as AgChartOptions,
                {} as AgChartOptions,
                {},
                {},
                {}
            );

        it.each([
            ['a title text', { title: { text: value } }, 'title.text'],
            ['a series yName', { series: [{ type: 'bar', xKey: 'x', yKey: 'y', yName: value }] }, 'series[0].yName'],
            [
                'an annotation text',
                { initialState: { annotations: [{ type: 'text', x: 'a', y: 1, text: value }] } },
                'initialState.annotations[0].text',
            ],
        ])('leaves %s literal whether or not the variable is set', (_name, options, path) => {
            const container = document.createElement('div');
            document.body.append(container);
            onTestFinished(() => container.remove());

            for (const styles of [{ '--brand': '#00ff00' }, {}] as Record<string, string>[]) {
                mockComputedStyle(container, styles);
                const chartOptions = createChartOptions(container, options);

                expect(chartOptions.processedCSSVariables).not.toHaveProperty([value]);
                expect(optionAt(chartOptions.processedOptions, path)).toBe(value);
            }
            expect((console.warn as Mock).mock.calls.some(([m]) => String(m).includes('is not a valid color'))).toBe(
                false
            );
        });

        it('substitutes a variable shared with a colour option only in the colour option', () => {
            const container = document.createElement('div');
            document.body.append(container);
            onTestFinished(() => container.remove());
            mockComputedStyle(container, { '--brand': '#00ff00' });

            const chartOptions = createChartOptions(container, {
                title: { text: value },
                // jsdom's style declaration rejects a `var()` as a colour, so this goes through `ontoColor`.
                theme: {
                    params: {
                        accentColor: '#ff0000',
                        foregroundColor: { ref: 'accentColor', mix: 0.5, ontoColor: value },
                    },
                },
            });

            expect(chartOptions.processedCSSVariables).toEqual({ [value]: '#00ff00' });
            expect(chartOptions.themeParameters.foregroundColor).toBe('#808000');
            expect(optionAt(chartOptions.processedOptions, 'title.text')).toBe(value);
        });

        it('collects variables in colour lists, but not in other lists', () => {
            const container = document.createElement('div');
            mockComputedStyle(container, { '--a': '#ff0000', '--b': '#0000ff', '--c': '#00ff00' });
            const chartOptions = new ChartOptions({}, {} as AgChartOptions, {}, {}, {});

            const node: any = {
                fills: ['var(--a)', { type: 'gradient', colorStops: [{ color: 'var(--b)' }] }],
                sequentialColors: [['var(--c)']],
                keys: ['var(--d)'],
            };

            expect(chartOptions.processCSSVariablesPartial(node, container)).toEqual({
                'var(--a)': '#ff0000',
                'var(--b)': '#0000ff',
                'var(--c)': '#00ff00',
            });
        });
    });

    describe('var() on a detached container', () => {
        // jsdom's style declaration rejects a `var()` as a colour, so these go through `ontoColor`, whose own
        // validator admits one.
        const createTheme = () => ({
            params: {
                accentColor: '#ff0000',
                foregroundColor: { ref: 'accentColor', mix: 0.5, ontoColor: 'var(--onto)' },
            },
        });
        const createOptions = (container: HTMLElement, theme: object, optionMetadata: object = {}) =>
            new ChartOptions<AgChartOptions>(
                {
                    container,
                    theme,
                    data: [{ x: 'a', y: 1 }],
                    series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
                    axes: { x: { type: 'category' }, y: { type: 'number' } },
                },
                {} as AgChartOptions,
                {},
                {},
                optionMetadata
            );
        const warnedInvalidColour = () =>
            (console.warn as Mock).mock.calls.some(([m]) => String(m).includes('is not a valid color'));

        it('defers a theme param var() with no value instead of warning, and leaves the caller theme intact', () => {
            const container = document.createElement('div');
            mockComputedStyle(container, {});
            const theme = createTheme();

            const chartOptions = createOptions(container, theme);

            expect(warnedInvalidColour()).toBe(false);
            expect(chartOptions.deferredCSSVariables).toEqual(['var(--onto)']);
            expect(chartOptions.processedCSSVariables).toEqual({});
            expect(theme).toEqual(createTheme());
            expect(chartOptions.themeParameters.foregroundColor).toBe('rgba(255, 0, 0, 0.5)');
        });

        it('resolves the deferred theme param from the same theme once the container is attached', () => {
            const container = document.createElement('div');
            mockComputedStyle(container, {});
            const theme = createTheme();
            createOptions(container, theme);

            document.body.append(container);
            onTestFinished(() => container.remove());
            mockComputedStyle(container, { '--onto': '#00ff00' });
            const attached = createOptions(container, theme);

            expect(warnedInvalidColour()).toBe(false);
            expect(attached.deferredCSSVariables).toEqual([]);
            expect(attached.processedCSSVariables).toEqual({ 'var(--onto)': '#00ff00' });
            expect(attached.themeParameters.foregroundColor).not.toBe('rgba(255, 0, 0, 0.5)');
        });

        it('still warns about a theme param var() that has no value once the container is attached', () => {
            const container = document.createElement('div');
            document.body.append(container);
            onTestFinished(() => container.remove());
            mockComputedStyle(container, {});

            const chartOptions = createOptions(container, createTheme());

            expect(warnedInvalidColour()).toBe(true);
            expect(chartOptions.deferredCSSVariables).toEqual([]);
            expect(chartOptions.themeParameters.foregroundColor).toBe('rgba(255, 0, 0, 0.5)');
        });

        it('warns about a value that is set but is not a colour even while detached', () => {
            const container = document.createElement('div');
            mockComputedStyle(container, { '--onto': 'not-a-color' });

            const chartOptions = createOptions(container, createTheme());

            expect(warnedInvalidColour()).toBe(true);
            expect(chartOptions.deferredCSSVariables).toEqual([]);
        });

        it('reports no deferred variables on a fast-path pass, which does not process CSS variables', () => {
            const container = document.createElement('div');
            mockComputedStyle(container, {});
            const base = createOptions(container, createTheme());
            expect(base.deferredCSSVariables).toEqual(['var(--onto)']);

            const updated = new ChartOptions<AgChartOptions>(
                base,
                {} as AgChartOptions,
                {},
                {},
                {},
                {
                    data: [{ x: 'b', y: 2 }],
                }
            );

            expect(updated.revalidated).toBe(false);
            expect(updated.deferredCSSVariables).toBeUndefined();
        });

        it('leaves a series option var() out without warning while detached', () => {
            const container = document.createElement('div');
            mockComputedStyle(container, {});
            const chartOptions = new ChartOptions({}, {} as AgChartOptions, {}, {}, {});

            const node: any = { fill: 'var(--my-color)' };
            chartOptions.processCSSVariablesPartial(node, container);

            expect(node).toEqual({});
            expect(warnedInvalidColour()).toBe(false);
        });

        it('records a series option var() that a styler result leaves out while detached, once', () => {
            const container = document.createElement('div');
            mockComputedStyle(container, {});
            const chartOptions = new ChartOptions({}, {} as AgChartOptions, {}, {}, {});

            expect(chartOptions.takePartialDeferredCSSVariables()).toBeUndefined();

            chartOptions.processCSSVariablesPartial({ fill: 'var(--my-color)' }, container);
            chartOptions.processCSSVariablesPartial({ fill: 'var(--my-color)', stroke: 'var(--my-stroke)' }, container);

            expect(chartOptions.takePartialDeferredCSSVariables()).toEqual(['var(--my-color)', 'var(--my-stroke)']);
            expect(chartOptions.takePartialDeferredCSSVariables()).toBeUndefined();
        });

        it('records nothing from a styler result once the container is attached, and warns as before', () => {
            const container = document.createElement('div');
            document.body.append(container);
            onTestFinished(() => container.remove());
            mockComputedStyle(container, {});
            const chartOptions = new ChartOptions({}, {} as AgChartOptions, {}, {}, {});

            const node: any = { fill: 'var(--my-color)' };
            chartOptions.processCSSVariablesPartial(node, container);

            expect(node).toEqual({});
            expect(warnedInvalidColour()).toBe(true);
            expect(chartOptions.takePartialDeferredCSSVariables()).toBeUndefined();
        });

        it('does not report a deferred theme param var() as resolved when served from the structural cache', () => {
            __clearStructuralCacheForTests();
            onTestFinished(__clearStructuralCacheForTests);
            const container = document.createElement('div');
            mockComputedStyle(container, {});
            const create = () => createOptions(container, createTheme(), { domMode: 'minimal' });

            expect(create().deferredCSSVariables).toEqual(['var(--onto)']);

            // The cached pass does not walk the theme params, so it must leave the pending state as it was.
            const cached = create();
            expect(cached.deferredCSSVariables).toBeUndefined();
            expect(warnedInvalidColour()).toBe(false);
        });
    });

    describe('CSS-variable validation warning routing', () => {
        it('routes the invalid-colour warning through the instance logger', () => {
            const container = document.createElement('div');
            vi.spyOn(container.ownerDocument.defaultView!, 'getComputedStyle').mockReturnValue(
                fakeComputedStyle({ '--bad': 'not-a-color' })
            );
            const logger = new Logger();
            const instanceWarnOnce = vi.spyOn(logger, 'warnOnce');
            const unrelatedWarnOnce = vi.spyOn(ambientLogger, 'warnOnce').mockImplementation(() => {});
            const chartOptions = new ChartOptions(
                {},
                {} as AgChartOptions,
                {},
                {},
                {},
                undefined,
                false,
                false,
                undefined,
                runtimeFor(logger)
            );

            chartOptions.processCSSVariablesPartial({ foregroundColor: 'var(--bad)' }, container);

            const isInvalidColour = ([m]: unknown[]) => String(m).includes('is not a valid color');
            expect(instanceWarnOnce.mock.calls.some(isInvalidColour)).toBe(true);
            expect(unrelatedWarnOnce.mock.calls.some(isInvalidColour)).toBe(false);
        });

        it('still warns and drops a var() that resolves to an unsupported lch() format (AG-17839)', () => {
            const container = document.createElement('div');
            vi.spyOn(container.ownerDocument.defaultView!, 'getComputedStyle').mockReturnValue(
                fakeComputedStyle({ '--x': 'lch(50% 70 40)' })
            );
            const chartOptions = new ChartOptions({}, {} as AgChartOptions, {}, {}, {});

            const node: any = { fill: 'var(--x)' };
            chartOptions.processCSSVariablesPartial(node, container);

            expect(node).toEqual({});
            expect(
                (console.warn as Mock).mock.calls.some(([m]) =>
                    String(m).includes('CSS property [var(--x)] is not a valid color, ignoring.')
                )
            ).toBe(true);
        });
    });

    describe('rejects unsupported color formats at validation time (AG-17839)', () => {
        it('warns and ignores an oklab() color set directly on series[0].fill', () => {
            const options = prepareOptions({
                series: [{ type: 'bar', xKey: 'x', yKey: 'y', fill: 'oklab(0.5 0.1 0.1)' }],
            });

            const message = (console.warn as Mock).mock.calls.map(([m]) => String(m)).find((m) => m.includes('.fill`'));
            expect(message).toContain('Option `series[0].fill`');
            expect(message).toContain('oklab(0.5 0.1 0.1)');
            expect(message).toContain('ignoring.');
            expect(strictOptionAt(options, 'series[0].fill')).not.toBe('oklab(0.5 0.1 0.1)');
        });

        it('warns and clears a lab() theme param instead of reaching a blend op', () => {
            const chartOptions = new ChartOptions<AgChartOptions>(
                {
                    data: [{ x: 'a', y: 1 }],
                    series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
                    axes: { x: { type: 'category' }, y: { type: 'number' } },
                    theme: {
                        params: {
                            accentColor: 'lab(50% 40 59.5)',
                        },
                    },
                },
                {} as AgChartOptions,
                {},
                {},
                {}
            );

            const message = (console.warn as Mock).mock.calls
                .map(([m]) => String(m))
                .find((m) => m.includes('theme.params.accentColor'));
            expect(message).toContain('Option `theme.params.accentColor`');
            expect(message).toContain('lab(50% 40 59.5)');
            expect(message).toContain('ignoring.');
            expect(chartOptions.themeParameters.accentColor).not.toBe('lab(50% 40 59.5)');
            expect(chartOptions.themeParameters.accentColor).toBeDefined();
        });

        const lightDark = 'light-dark(red, blue)';
        const lightDarkWarning = (path: string) =>
            (console.warn as Mock).mock.calls.map(([m]) => String(m)).find((m) => m.includes(`Option \`${path}\``));
        const expectLightDarkAdvice = (message: string | undefined) => {
            expect(message).toContain(lightDark);
            expect(message).toContain('light-dark() is not supported');
            expect(message).toContain('use CSS variables or separate light and dark themes instead');
        };

        it.each([
            ['series fill', 'series[0].fill', lightDark],
            [
                'gradient colour stop',
                'series[0].fill[type=gradient].colorStops[0].color',
                { type: 'gradient', colorStops: [{ color: lightDark }, { color: 'white' }] },
            ],
        ])('warns with light-dark() advice and ignores a light-dark() %s', (_name, path, fill) => {
            const options = prepareOptions({
                series: [{ type: 'bar', xKey: 'x', yKey: 'y', fill: fill as AgColorType }],
            });

            expectLightDarkAdvice(lightDarkWarning(path));
            expect(JSON.stringify(strictOptionAt(options, 'series[0].fill') ?? null)).not.toContain(lightDark);
        });

        it.each([
            ['theme param', 'theme.params.foregroundColor', { params: { foregroundColor: lightDark } }],
            [
                'colour ref ontoColor',
                'theme.params.accentColor.ontoColor',
                { params: { accentColor: { ref: 'foregroundColor', mix: 0.5, ontoColor: lightDark } } },
            ],
            ['palette fill', 'theme.palette.fills', { palette: { fills: ['red', lightDark] } }],
            ['palette stroke', 'theme.palette.strokes', { palette: { strokes: ['red', lightDark] } }],
        ])('warns with light-dark() advice and uses the theme default for a light-dark() %s', (_name, path, theme) => {
            const chartOptions = new ChartOptions<AgChartOptions>(
                {
                    data: [{ x: 'a', y: 1 }],
                    series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
                    axes: { x: { type: 'category' }, y: { type: 'number' } },
                    theme: theme as AgChartTheme,
                },
                {} as AgChartOptions,
                {},
                {},
                {}
            );

            expectLightDarkAdvice(lightDarkWarning(path));
            expect(JSON.stringify(chartOptions.themeParameters)).not.toContain(lightDark);
            expect(chartOptions.themeParameters.foregroundColor).toBeDefined();
        });

        it('warns and uses the theme default for an operator in a theme param', () => {
            const create = (accentColor?: unknown) =>
                new ChartOptions<AgChartOptions>(
                    {
                        data: [{ x: 'a', y: 1 }],
                        series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
                        axes: { x: { type: 'category' }, y: { type: 'number' } },
                        theme: { params: { accentColor: invalidOption(accentColor) } },
                    },
                    {} as AgChartOptions,
                    {},
                    {},
                    {}
                );
            const defaultAccentColor = create().themeParameters.accentColor;
            (console.warn as Mock).mockClear();

            const chartOptions = create({ $ref: 'foregroundColor' });

            const message = (console.warn as Mock).mock.calls
                .map(([m]) => String(m))
                .find((m) => m.includes('theme.params.accentColor'));
            expect(message).toContain('Option `theme.params.accentColor`');
            expect(message).toContain('ignoring.');
            expect(chartOptions.themeParameters.accentColor).toEqual(defaultAccentColor);
        });

        it('rejects an lch() color stop in colorScale.fills[].color', () => {
            ModuleRegistry.setRegistryMode(ModuleRegistry.RegistryMode.Enterprise);
            try {
                const options = prepareOptions<AgCartesianChartOptions>({
                    series: [
                        {
                            type: 'scatter',
                            xKey: 'x',
                            yKey: 'y',
                            colorKey: 'x',
                            colorScale: {
                                fills: [
                                    { color: 'red', stop: 0 },
                                    { color: 'lch(50% 70 40)', stop: 1 },
                                ],
                            },
                        },
                    ],
                });

                const message = (console.warn as Mock).mock.calls
                    .map(([m]) => String(m))
                    .find((m) => m.includes('colorScale'));
                expect(message).toContain('colorScale');
                expect(message).toContain('lch(50% 70 40)');
                expect(message).toContain('ignoring.');
                expect(strictOptionAt(options, 'series[0].colorScale.fills[1].color')).not.toBe('lch(50% 70 40)');
            } finally {
                ModuleRegistry.clearRegistryModes();
            }
        });
    });

    describe('theme overrides and conditional defaults', () => {
        // `overrides` is an opaque object here, so the result is asserted onto the chart options rather than checked.
        const barOptions = (overrides: object) =>
            ({
                data: [{ category: 'A', value: 5 }],
                series: [{ type: 'bar', xKey: 'category', yKey: 'value' }],
                theme: { overrides: { bar: { series: overrides } } },
            }) as AgChartOptions;

        it('resolves a conditional default from a value supplied through theme overrides', () => {
            const prepared = prepareOptions(barOptions({ stroke: 'rgb(190, 55, 55)' }));

            expect(optionAt(prepared, 'series[0].strokeWidth')).toBe(2);
        });

        // Themes style; they do not activate. Only an explicit `enabled` switches a border on.
        it('does not enable a feature from styling supplied through theme overrides', () => {
            const prepared = prepareOptions(barOptions({ label: { border: { stroke: 'rgb(190, 55, 55)' } } }));

            expect(strictOptionAt(prepared, 'series[0].label.border.enabled') ?? false).toBe(false);
        });

        it('honours an explicit enabled supplied through theme overrides', () => {
            const prepared = prepareOptions(
                barOptions({ label: { border: { enabled: true, stroke: 'rgb(190, 55, 55)' } } })
            );

            expect(optionAt(prepared, 'series[0].label.border.enabled')).toBe(true);
        });
    });

    describe('negative padding validation (AG-17973)', () => {
        it('rejects negative chart-level padding and keeps the theme default', () => {
            const options = prepareOptions<AgChartOptions>({
                padding: { top: -20, right: -20, bottom: -20, left: -20 },
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
            });

            const messages = (console.warn as Mock).mock.calls.map(([m]) => String(m));
            expect(messages).toHaveLength(4);
            expect(messages.every((m) => m.startsWith('AG Charts - Option `padding.'))).toBe(true);
            expect(messages.every((m) => m.includes('expecting a number greater than or equal to 0'))).toBe(true);
            // The invalid object padding is dropped in full, so the theme default (20 on every side) applies.
            expect(optionAt(options, 'padding')).toEqual({ top: 20, right: 20, bottom: 20, left: 20 });
        });

        it('rejects negative padding on a series label box and keeps the theme default', () => {
            const options = prepareOptions<AgChartOptions>({
                series: [{ type: 'bar', xKey: 'x', yKey: 'y', label: { padding: -20 } } as AgBarSeriesOptions],
            });

            const messages = (console.warn as Mock).mock.calls.map(([m]) => String(m));
            expect(messages).toHaveLength(1);
            expect(messages[0]).toContain('Option `series[0].label.padding` cannot be set to `-20`');
            expect(messages[0]).toContain('expecting a number greater than or equal to 0');
            // The invalid scalar padding is dropped, so the bar label's theme default (8) applies.
            expect(optionAt(options, 'series[0].label.padding')).toBe(8);
        });

        it('rejects negative legend item padding and keeps the theme default', () => {
            const options = prepareOptions<AgChartOptions>({
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                legend: { item: { padding: -10 } },
            });

            const messages = (console.warn as Mock).mock.calls.map(([m]) => String(m));
            expect(messages).toHaveLength(1);
            expect(messages[0]).toContain('Option `legend.item.padding` cannot be set to `-10`');
            expect(messages[0]).toContain('expecting a number greater than or equal to 0');
            // The invalid scalar padding is dropped, so the legend item's theme default applies.
            expect(optionAt(options, 'legend.item.padding')).toEqual({ top: 4, right: 8, bottom: 4, left: 8 });
        });

        const crossLineChart = (label: object, theme?: object) =>
            prepareOptions<AgCartesianChartOptions>({
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                axes: {
                    x: { type: 'category', position: 'bottom' },
                    y: {
                        type: 'number',
                        position: 'left',
                        crossLines: [{ type: 'line', value: 5, label: { text: 'threshold', ...label } }],
                    },
                },
                theme,
            } as AgCartesianChartOptions);

        it.each([
            ['the chart options', { padding: -30 }, undefined],
            [
                'a theme override',
                {},
                { overrides: { common: { axes: { number: { crossLines: { label: { padding: -30 } } } } } } },
            ],
        ])(
            'rejects negative padding on a cross-line label set through %s and keeps the theme default',
            (_, label, theme) => {
                const options = crossLineChart(label, theme);

                const messages = (console.warn as Mock).mock.calls.map(([m]) => String(m));
                expect(messages).toHaveLength(1);
                expect(messages[0]).toContain('cannot be set to `-30`');
                expect(messages[0]).toContain('expecting a number greater than or equal to 0');
                expect(optionAt(options, 'axes.y.crossLines[0].label.padding')).toBe(5);
            }
        );

        it('accepts a negative spacing on a cross-line label', () => {
            const options = crossLineChart({ spacing: -30 });

            expect(console.warn).not.toHaveBeenCalled();
            expect(optionAt(options, 'axes.y.crossLines[0].label.spacing')).toBe(-30);
        });
    });

    const invalidOptions = (extra?: object): AgChartOptions =>
        ({
            series: [{ type: 'line', xKey: 'x', yKey: 'y', strokeWidth: invalidOption('notanumber') }],
            ...extra,
        }) as AgChartOptions;

    // The pass under test is run for what it logs and throws, not for the instance it yields.
    const construct = (userOptions: AgChartOptions, base?: ChartOptions) =>
        base == null
            ? new ChartOptions(userOptions, {} as AgChartOptions, {}, {}, {})
            : new ChartOptions(base, userOptions, {}, {}, {});

    const themeValidations = (validations?: object) => ({ overrides: { common: { validations } } });

    describe('validations.consoleOn', () => {
        it('honours an explicit `[]`, silencing first-render warnings without silencing validation itself', () => {
            const chartOptions = construct(invalidOptions({ validations: { consoleOn: [] } }));

            expect(console.warn).not.toHaveBeenCalled();
            expect(chartOptions.issues.length).toBeGreaterThan(0);
            // An empty selection is a usable value, so it is honoured rather than defaulted away.
            expect(chartOptions.issues.some((issue) => issue.message.includes('validations.consoleOn'))).toBe(false);
        });

        it('warns for the same invalid options without a consoleOn override', () => {
            const chartOptions = construct(invalidOptions());

            expect(console.warn).toHaveBeenCalled();
            expect(chartOptions.issues.length).toBeGreaterThan(0);
        });

        it("silences warning-severity output when set to `['error']`", () => {
            const chartOptions = construct(invalidOptions({ validations: { consoleOn: ['error'] } }));

            expect(console.warn).not.toHaveBeenCalled();
            expect(chartOptions.issues.length).toBeGreaterThan(0);
        });

        it('treats a duplicated severity as if it had been listed once, without reporting it', () => {
            const chartOptions = construct(invalidOptions({ validations: { consoleOn: ['error', 'error'] } }));

            // A repeat is not an invalid value: the array is accepted whole, and `['error', 'error']`
            // selects exactly what `['error']` does - warning-severity output stays silenced.
            expect(chartOptions.issues.some((issue) => issue.message.includes('validations.consoleOn'))).toBe(false);
            expect(console.warn).not.toHaveBeenCalled();
            expect(chartOptions.issues.length).toBeGreaterThan(0);
        });

        it('reports an invalid consoleOn value rather than silencing logging with it', () => {
            const chartOptions = construct(invalidOptions({ validations: { consoleOn: 'verbose' } }));

            expect(chartOptions.issues.some((issue) => issue.message.includes('validations.consoleOn'))).toBe(true);
            const messages = (console.warn as Mock).mock.calls.map(([m]) => String(m));
            expect(messages.some((m) => m.includes('validations.consoleOn'))).toBe(true);
            expect(messages.some((m) => m.includes('notanumber'))).toBe(true);
        });

        // A rejected array must fall back to the *loudest* default, never to the elements that
        // happened to parse: the report of the bad value itself goes through `logger.warn`.
        it.each<{ label: string; value: unknown }>([
            { label: "['loud']", value: ['loud'] },
            { label: "['error', 'loud']", value: ['error', 'loud'] },
            { label: "'error' (not an array)", value: 'error' },
        ])(
            'falls back to the loudest default for an unusable consoleOn ($label), and still reports it',
            ({ value }) => {
                const chartOptions = construct(invalidOptions({ validations: { consoleOn: value } }));

                expect(chartOptions.issues.some((issue) => issue.message.includes('validations.consoleOn'))).toBe(true);
                const messages = (console.warn as Mock).mock.calls.map(([m]) => String(m));
                expect(messages.some((m) => m.includes('validations.consoleOn'))).toBe(true);
                // `['error', 'loud']` filtered to `['error']` would leave warnings off and lose both messages.
                expect(messages.some((m) => m.includes('notanumber'))).toBe(true);
            }
        );

        it('reports an explicit null consoleOn rather than deferring to a silencing override', () => {
            const chartOptions = new ChartOptions(
                invalidOptions({ validations: { consoleOn: null } }),
                {} as AgChartOptions,
                { validations: { consoleOn: [] } } as Partial<AgChartOptions>,
                {},
                {}
            );

            const messages = (console.warn as Mock).mock.calls.map(([m]) => String(m));
            expect(messages.some((m) => m.includes('notanumber'))).toBe(true);
            expect(chartOptions.issues.length).toBeGreaterThan(0);
        });

        it('returns to default logging once a delta update removes an empty-array override', () => {
            const base = construct(invalidOptions({ validations: { consoleOn: [] } }));
            expect(console.warn).not.toHaveBeenCalled();

            const updated = new ChartOptions(base, invalidOptions(), {}, {}, {});

            expect(console.warn).toHaveBeenCalled();
            expect(updated.issues.length).toBeGreaterThan(0);
        });
    });

    describe('validations supplied by a theme', () => {
        beforeEach(__clearChartThemeCacheForTests);

        it('accepts `theme.overrides.common.validations` without reporting it as an unknown option', () => {
            const chartOptions = construct(invalidOptions({ theme: themeValidations({ consoleOn: ['error'] }) }));

            expect(chartOptions.issues.some((issue) => issue.message.includes('theme.overrides.common'))).toBe(false);
            expect(optionAt(chartOptions.processedOptions, 'validations.consoleOn')).toEqual(['error']);
        });

        it('honours a theme `consoleOn: []` for first-render warnings, while still recording the issues', () => {
            const chartOptions = construct(invalidOptions({ theme: themeValidations({ consoleOn: [] }) }));

            expect(console.warn).not.toHaveBeenCalled();
            expect(chartOptions.issues.length).toBeGreaterThan(0);
        });

        it("honours a theme `consoleOn: ['error']`, silencing warning-severity output", () => {
            construct(invalidOptions({ theme: themeValidations({ consoleOn: ['error'] }) }));

            expect(console.warn).not.toHaveBeenCalled();
        });

        it('gives a chart option `consoleOn` precedence over the theme value', () => {
            construct(
                invalidOptions({
                    theme: themeValidations({ consoleOn: [] }),
                    validations: { consoleOn: ['error', 'warning', 'deprecation'] },
                })
            );

            const messages = (console.warn as Mock).mock.calls.map(([m]) => String(m));
            expect(messages.some((m) => m.includes('notanumber'))).toBe(true);
        });

        it('reports an explicit null chart option `consoleOn` rather than deferring to a silencing theme', () => {
            construct(invalidOptions({ theme: themeValidations({ consoleOn: [] }), validations: { consoleOn: null } }));

            const messages = (console.warn as Mock).mock.calls.map(([m]) => String(m));
            expect(messages.some((m) => m.includes('notanumber'))).toBe(true);
        });

        it('tells a theme `issueRaised` listener about first-render issues', () => {
            const issueRaised = vi.fn();
            construct(invalidOptions({ theme: themeValidations({ issueRaised }) }));

            expect(issueRaised).toHaveBeenCalledWith(
                expect.objectContaining({ severity: 'warning', message: expect.stringContaining('notanumber') })
            );
        });

        it('does not tell a theme `issueRaised` listener again about an issue re-raised by an update', () => {
            const issueRaised = vi.fn();
            const theme = themeValidations({ issueRaised });
            const runtime = createProvisionalRuntime(new Logger());
            const update = (base: ChartOptions | undefined, userOptions: AgChartOptions) =>
                new ChartOptions(base, userOptions, {}, {}, {}, undefined, false, false, undefined, runtime);

            const base = update(undefined, invalidOptions({ theme }));
            const secondSeries = { type: 'line', xKey: 'x', yKey: 'z' };
            update(base, invalidOptions({ theme, series: [...valuesAt(invalidOptions(), 'series'), secondSeries] }));

            const strokeWidthCalls = issueRaised.mock.calls.filter(([issue]) => issue.message.includes('notanumber'));
            expect(strokeWidthCalls).toHaveLength(1);
        });

        describe('for issues inside the theme itself', () => {
            const validChart = (theme: object) =>
                ({ series: [{ type: 'line', xKey: 'x', yKey: 'y' }], theme }) as AgChartOptions;
            const invalidTheme = (validations?: object) => ({
                ...themeValidations(validations),
                params: { borderRadius: invalidOption('notround') },
            });
            const isThemeIssue = (message: unknown) => String(message).includes('notround');
            const themeWarnings = () => (console.warn as Mock).mock.calls.filter(([m]) => isThemeIssue(m));

            it('honours the theme `consoleOn: []` while still recording the issue', () => {
                const chartOptions = construct(validChart(invalidTheme({ consoleOn: [] })));

                expect(themeWarnings()).toHaveLength(0);
                expect(chartOptions.issues.some((issue) => isThemeIssue(issue.message))).toBe(true);
            });

            it('still prints the issue when the theme sets no `validations`', () => {
                construct(validChart(invalidTheme()));

                expect(themeWarnings()).toHaveLength(1);
            });

            it('tells the theme `issueRaised` listener', () => {
                const issueRaised = vi.fn();
                construct(validChart(invalidTheme({ issueRaised })));

                expect(issueRaised).toHaveBeenCalledWith(
                    expect.objectContaining({ severity: 'warning', message: expect.stringContaining('notround') })
                );
            });

            it("applies the updated theme's settings rather than the previous theme's", () => {
                const runtime = createProvisionalRuntime(new Logger());
                const update = (base: ChartOptions | undefined, userOptions: AgChartOptions) =>
                    new ChartOptions(base, userOptions, {}, {}, {}, undefined, false, false, undefined, runtime);

                const base = update(undefined, validChart(themeValidations()));
                update(base, validChart(invalidTheme({ consoleOn: [] })));

                expect(themeWarnings()).toHaveLength(0);
            });
        });

        it('resolves a theme `showOverlayOn` into the processed options', () => {
            const chartOptions = construct(invalidOptions({ theme: themeValidations({ showOverlayOn: ['error'] }) }));

            expect(optionAt(chartOptions.processedOptions, 'validations.showOverlayOn')).toEqual(['error']);
        });
    });

    describe('validations.throwOn', () => {
        let capture: ReturnType<typeof captureUncaught>;
        beforeEach(() => {
            capture = captureUncaught();
        });
        afterEach(() => capture.restore());

        const uncaughtMessages = async () => {
            await capture.settle();
            return capture.uncaught.map(String);
        };

        describe('supplied by a theme', () => {
            beforeEach(() => {
                __clearChartThemeCacheForTests();
                __clearStructuralCacheForTests();
            });

            it('throws uncaught for a warning-severity option error, exactly as the chart option does', async () => {
                const chartOptions = construct(invalidOptions({ theme: themeValidations({ throwOn: ['warning'] }) }));

                expect(await uncaughtMessages()).toEqual([
                    expect.stringMatching(
                        /^Error: AG Charts - validations\.throwOn: warning - Option `series\[0\]\.strokeWidth` cannot be set/
                    ),
                ]);
                expect(chartOptions.issues.some((issue) => issue.message.includes('theme.overrides.common'))).toBe(
                    false
                );
            });

            it('does not throw when the theme sets no `validations`', async () => {
                construct(invalidOptions({ theme: themeValidations() }));

                expect(await uncaughtMessages()).toEqual([]);
            });

            it('gives a chart option `throwOn: []` precedence over the theme value', async () => {
                const chartOptions = construct(
                    invalidOptions({ theme: themeValidations({ throwOn: ['warning'] }), validations: { throwOn: [] } })
                );

                expect(await uncaughtMessages()).toEqual([]);
                expect(optionAt(chartOptions.processedOptions, 'validations.throwOn')).toEqual([]);
            });

            it("replaces the theme's array wholesale with the chart option's, rather than merging by index", async () => {
                const chartOptions = construct(
                    invalidOptions({
                        theme: themeValidations({ throwOn: ['warning', 'deprecation'] }),
                        validations: { throwOn: ['error'] },
                    })
                );

                expect(await uncaughtMessages()).toEqual([]);
                expect(optionAt(chartOptions.processedOptions, 'validations.throwOn')).toEqual(['error']);
            });

            it("lets a theme's own `throwOn` take precedence over its `baseTheme`'s", async () => {
                construct(
                    invalidOptions({
                        theme: {
                            baseTheme: themeValidations({ throwOn: ['error'] }),
                            ...themeValidations({ throwOn: ['warning'] }),
                        },
                    })
                );

                expect(await uncaughtMessages()).toHaveLength(1);
            });

            it('keeps throwing on a warm update that re-validates', async () => {
                const theme = themeValidations({ throwOn: ['warning'] });
                const base = construct({ series: [{ type: 'line', xKey: 'x', yKey: 'y' }], theme } as AgChartOptions);
                expect(await uncaughtMessages()).toEqual([]);

                construct(invalidOptions({ theme }), base);
                expect(await uncaughtMessages()).toHaveLength(1);
            });

            it('throws uncaught for an issue inside the theme itself', async () => {
                construct({
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                    theme: {
                        ...themeValidations({ throwOn: ['warning'] }),
                        params: { borderRadius: invalidOption('notround') },
                    },
                } as AgChartOptions);

                expect(await uncaughtMessages()).toEqual([
                    expect.stringMatching(/^Error: AG Charts - validations\.throwOn: warning - .*notround/),
                ]);
            });

            it('throws for each chart served from the structural cache', async () => {
                const themed = () =>
                    new ChartOptions(
                        invalidOptions({ theme: themeValidations({ throwOn: ['warning'] }) }),
                        {} as AgChartOptions,
                        {},
                        {},
                        { domMode: 'minimal' }
                    );

                themed();
                expect(await uncaughtMessages()).toHaveLength(1);

                themed();
                expect(await uncaughtMessages()).toHaveLength(2);
            });
        });

        it('does not throw for the default (option absent), and still logs the existing warning', async () => {
            const chartOptions = construct(invalidOptions());

            expect(console.warn).toHaveBeenCalled();
            expect(chartOptions.issues.length).toBeGreaterThan(0);
            expect(await uncaughtMessages()).toEqual([]);
        });

        it('honours an explicit `[]`, which never throws and is not reported as unusable', async () => {
            const chartOptions = construct(invalidOptions({ validations: { throwOn: [] } }));

            expect(console.warn).toHaveBeenCalled();
            expect(chartOptions.issues.some((issue) => issue.message.includes('validations.throwOn'))).toBe(false);
            expect(await uncaughtMessages()).toEqual([]);
        });

        // A bad element rejects the whole array, so the key is dropped and the default (off) applies -
        // the diagnostic is reported at the option path rather than at an element of it.
        it.each<{ label: string; value: unknown }>([
            { label: "'loud'", value: 'loud' },
            { label: 'null', value: null },
            { label: '42', value: 42 },
            { label: "['loud']", value: ['loud'] },
            { label: "['error', 'loud']", value: ['error', 'loud'] },
            { label: "'error' (not an array)", value: 'error' },
        ])(
            'does not throw for an unusable throwOn value ($label), and the validator still reports it',
            async ({ value }) => {
                const chartOptions = construct(invalidOptions({ validations: { throwOn: value } }));

                expect(chartOptions.issues.some((issue) => issue.message.includes('validations.throwOn'))).toBe(true);
                const messages = (console.warn as Mock).mock.calls.map(([m]) => String(m));
                expect(messages.some((m) => m.includes('validations.throwOn'))).toBe(true);
                expect(await uncaughtMessages()).toEqual([]);
            }
        );

        it('returns from the options pass, then throws uncaught for a warning-severity option error, naming the option path', async () => {
            expect(() => construct(invalidOptions({ validations: { throwOn: ['warning'] } }))).not.toThrow();

            expect(await uncaughtMessages()).toEqual([
                expect.stringMatching(
                    /^Error: AG Charts - validations\.throwOn: warning - Option `series\[0\]\.strokeWidth` cannot be set/
                ),
            ]);
        });

        it('writes the console record as well as throwing (AC2)', async () => {
            construct(invalidOptions({ validations: { throwOn: ['warning'] } }));

            const messages = (console.warn as Mock).mock.calls.map(([m]) => String(m));
            expect(messages.some((m) => m.includes('notanumber'))).toBe(true);
            expect(await uncaughtMessages()).toHaveLength(1);
        });

        it('throws the console wording, fallback clause included, because the fallback is applied before the throw', async () => {
            construct(invalidOptions({ validations: { throwOn: ['warning'] } }));

            const [thrown] = await uncaughtMessages();
            expect(thrown).toMatch(
                /^Error: AG Charts - validations\.throwOn: warning - Option `series\[0\]\.strokeWidth` cannot be set .*expecting a number greater than or equal to 0, ignoring\.$/
            );

            const messages = (console.warn as Mock).mock.calls.map(([m]) => String(m));
            expect(messages.some((m) => /notanumber/.test(m) && /, ignoring\.$/.test(m))).toBe(true);
        });

        it('throws once per qualifying issue, so every issue of the pass is both reported and thrown (AC3)', async () => {
            const options: AgChartOptions = {
                series: [
                    {
                        type: 'line',
                        xKey: 'x',
                        yKey: 'y',
                        strokeWidth: invalidOption('notanumber'),
                        lineDash: invalidOption('notanarray'),
                    },
                ],
                validations: { throwOn: ['warning'] },
            } as AgChartOptions;

            construct(options);

            expect(console.warn).toHaveBeenCalledTimes(2);
            expect(await uncaughtMessages()).toEqual([
                expect.stringContaining('series[0].strokeWidth'),
                expect.stringContaining('series[0].lineDash'),
            ]);
        });

        it("does not throw at `['error']` for a warning-severity option error (nothing in the option pass is error-severity)", async () => {
            construct(invalidOptions({ validations: { throwOn: ['error'] } }));

            expect(console.warn).toHaveBeenCalled();
            expect(await uncaughtMessages()).toEqual([]);
        });

        it("does not throw at `['deprecation']` for a warning-severity option error, each severity being independent", async () => {
            const chartOptions = construct(invalidOptions({ validations: { throwOn: ['deprecation'] } }));

            expect(console.warn).toHaveBeenCalled();
            expect(chartOptions.issues.some((issue) => issue.severity === 'warning')).toBe(true);
            expect(await uncaughtMessages()).toEqual([]);
        });

        it('re-validates and throws again on a warm update, rather than carrying validation issues forward (S6/D4)', async () => {
            const validOptions: AgChartOptions = {
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                validations: { throwOn: ['warning'] },
            } as AgChartOptions;

            const base = construct(validOptions);
            expect(console.warn).not.toHaveBeenCalled();
            expect(await uncaughtMessages()).toEqual([]);

            construct(invalidOptions({ validations: { throwOn: ['warning'] } }), base);
            expect(await uncaughtMessages()).toHaveLength(1);
        });

        // A rejected pass hands the chart back its previous `validations`, but the failure belongs to the
        // pass that was attempted, so it is reported under that pass's settings.
        describe('a processing failure on a warm update', () => {
            const throwingDataOptions = (validations?: object): AgChartOptions => {
                const data = [
                    {
                        x: 'A',
                        get y() {
                            throw new Error('datum boom');
                        },
                    },
                ];
                return { data, series: [{ type: 'line', xKey: 'x', yKey: 'y' }], validations } as AgChartOptions;
            };
            const validOptions = (): AgChartOptions =>
                ({ data: [{ x: 'A', y: 1 }], series: [{ type: 'line', xKey: 'x', yKey: 'y' }] }) as AgChartOptions;

            it("throws the fail-fast error when the rejected pass armed `['error']`, then restores the previous settings", async () => {
                const runtime = createProvisionalRuntime(new Logger());
                const base = new ChartOptions(
                    validOptions(),
                    {} as AgChartOptions,
                    {},
                    {},
                    {},
                    undefined,
                    false,
                    false,
                    undefined,
                    runtime
                );

                expect(
                    () =>
                        new ChartOptions(
                            base,
                            throwingDataOptions({ throwOn: ['error'] }),
                            {},
                            {},
                            {},
                            undefined,
                            false,
                            false,
                            undefined,
                            runtime
                        )
                ).toThrow('datum boom');
                expect(await uncaughtMessages()).toEqual([
                    expect.stringMatching(/^Error: AG Charts - validations\.throwOn: error - datum boom/),
                ]);

                runtime.logger.error('later error');
                expect(await uncaughtMessages()).toHaveLength(1);
            });

            it('tells the `issueRaised` listener the rejected pass supplied', () => {
                const runtime = createProvisionalRuntime(new Logger());
                const base = new ChartOptions(
                    validOptions(),
                    {} as AgChartOptions,
                    {},
                    {},
                    {},
                    undefined,
                    false,
                    false,
                    undefined,
                    runtime
                );
                const issueRaised = vi.fn();

                expect(
                    () =>
                        new ChartOptions(
                            base,
                            throwingDataOptions({ issueRaised }),
                            {},
                            {},
                            {},
                            undefined,
                            false,
                            false,
                            undefined,
                            runtime
                        )
                ).toThrow('datum boom');

                expect(issueRaised).toHaveBeenCalledWith({ severity: 'error', message: 'datum boom' });
            });
        });

        describe('unregistered modules (AC5)', () => {
            describe('a path owned by modules of different chart types', () => {
                const crossLineOptions = (): AgChartOptions => ({
                    axes: { angle: { crossLines: [{ type: 'line', value: 'a' }] } },
                });
                const scope = ModuleRegistry.resolveModuleScope([CrossLinesModule]);

                it('reports the polar owner when only the cartesian owner is registered', () => {
                    const options = crossLineOptions();
                    const missing = removeUnregisteredModuleOptions('polar', options, scope);

                    expect(missing.map(({ module }) => module.moduleId)).toEqual(['PolarCrossLinesModule']);
                    expect(strictOptionAt(options, 'axes.angle.crossLines')).toBeUndefined();
                });

                it('treats the path as covered on the chart type the registered owner supports', () => {
                    const options = crossLineOptions();
                    const missing = removeUnregisteredModuleOptions('cartesian', options, scope);

                    expect(missing).toEqual([]);
                    expect(optionAt(options, 'axes.angle.crossLines')).toHaveLength(1);
                });
            });

            describe('every enterprise option contribution', () => {
                beforeEach(() => {
                    __clearStructuralCacheForTests();
                    ambientLog.reset();
                });

                const requestedValue = (contribution: OptionsContribution) => {
                    const description = contribution.options && describeValidator(contribution.options);
                    if (description === 'a function') return () => {};
                    if (description === 'an array' || description === 'an object array') return [{}];
                    return { enabled: true };
                };

                const cases: [string, ModulePlaceholder, OptionsContribution][] = [];
                for (const module of ExpectedModules.values()) {
                    if (!module.enterprise) continue;
                    for (const contribution of contributionsOf(module)) {
                        if (!contributionMatchesChartType(contribution, 'cartesian')) continue;
                        cases.push([`${module.moduleId} owns \`${contribution.path}\``, module, contribution]);
                    }
                }

                it.each(cases)(
                    '%s: a community chart reports the module and drops the option',
                    (_, module, contribution) => {
                        const path = parseOptionsPath(contribution.path);
                        const { host, relative } = contributionHost(path);
                        const series = { type: 'line', xKey: 'x', yKey: 'y' };
                        const axes = {
                            x: { type: 'category', position: 'bottom' },
                            y: { type: 'number', position: 'left' },
                        };
                        const options = { series: [series], axes };
                        const hosts = { chart: options, axis: axes.x, series };
                        const target = hosts[host];
                        Object.assign(target, nestAtOptionsPath(relative, requestedValue(contribution)));

                        // Enterprise options on a community chart: the types do not cover them.
                        const processed = prepareOptions(invalidOption(options), new Logger());

                        expect(moduleMessages()).toEqual([expect.stringContaining(module.moduleId)]);
                        const remaining: unknown[] = [];
                        visitOptionsPath(processed, path, (owner, key) => {
                            if (owner[key] != null) remaining.push(owner[key]);
                        });
                        expect(remaining).toEqual([]);
                    }
                );
            });

            const unregisteredAxisOptions = (extra?: object): AgChartOptions => ({
                series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                axes: {
                    x: { type: 'ordinal-time', position: 'bottom' },
                    y: { type: 'number', position: 'left' },
                },
                ...extra,
            });

            const moduleThrow = expect.stringMatching(
                /^Error: AG Charts - validations\.throwOn: error - required modules are not registered/
            );

            it("throws at `['error']` for a dropped axis module, after the console record is written", async () => {
                prepareOptions(unregisteredAxisOptions({ validations: { throwOn: ['error'] } }), new Logger());

                const messages = (console.error as Mock).mock.calls.map(([m]) => String(m));
                expect(messages.some((m) => m.includes('required modules are not registered'))).toBe(true);
                expect(await uncaughtMessages()).toEqual([moduleThrow]);
            });

            it('silently drops the unregistered module when throwOn is left at its default, exactly as today', async () => {
                prepareOptions(unregisteredAxisOptions(), new Logger());

                const messages = (console.error as Mock).mock.calls.map(([m]) => String(m));
                expect(messages.some((m) => m.includes('required modules are not registered'))).toBe(true);
                expect(await uncaughtMessages()).toEqual([]);
            });

            it("throws at `['error']` for a dropped plugin module too, not just series/axes", async () => {
                const options = {
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                    zoom: { enabled: true },
                    validations: { throwOn: ['error'] },
                } as AgChartOptions;

                prepareOptions(options, new Logger());

                const messages = (console.error as Mock).mock.calls.map(([m]) => String(m));
                expect(messages.some((m) => m.includes('required modules are not registered'))).toBe(true);
                expect(await uncaughtMessages()).toEqual([moduleThrow]);
            });

            describe('axis click listeners', () => {
                const axisListenerOptions = (extra?: object): AgChartOptions => ({
                    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                    axes: {
                        x: { type: 'category', position: 'bottom', listeners: { click: () => {} } },
                        y: { type: 'number', position: 'left' },
                    },
                    ...extra,
                });

                it('reports the enterprise variant of the listening axis and strips the listener', () => {
                    const processed = prepareOptions(axisListenerOptions(), new Logger());

                    expect(moduleMessages()).toEqual([expect.stringContaining('CategoryAxisModule')]);
                    expect(moduleMessages()).toEqual([expect.stringContaining("from 'ag-charts-enterprise'")]);
                    expect(moduleMessages()).toEqual([expect.not.stringContaining('NumberAxisModule')]);
                    expect(valuesAt(processed, 'axes').some((axis) => optionAt(axis, 'listeners.click'))).toBe(false);
                });

                it('reports the enterprise variant of every axis in use for a chart-level axisDoubleClick listener', () => {
                    const options = {
                        series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                        listeners: { axisDoubleClick: () => {} },
                    } as AgChartOptions;
                    const processed = prepareOptions(options, new Logger());

                    expect(moduleMessages()).toEqual([
                        expect.stringMatching(
                            /registerModules\(\[(?=[^\]]*CategoryAxisModule)(?=[^\]]*NumberAxisModule)/
                        ),
                    ]);
                    expect(optionAt(processed, 'listeners.axisDoubleClick')).toBeUndefined();
                });

                it('reports unregistered community axes from enterprise when a chart-level listener needs them', () => {
                    prepareOptionsWithOnly([LineSeriesModule], {
                        series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                        axes: { x: { type: 'category' }, y: { type: 'number' } },
                        listeners: { axisClick: () => {} },
                    } as AgChartOptions);

                    expect(moduleMessages()).toEqual([expect.stringContaining("from 'ag-charts-enterprise'")]);
                    expect(moduleMessages()).toEqual([expect.not.stringContaining("from 'ag-charts-community'")]);
                    const [message] = moduleMessages();
                    for (const moduleId of ['CategoryAxisModule', 'NumberAxisModule']) {
                        expect([...message.matchAll(new RegExp(`^\\s*${moduleId},$`, 'gm'))]).toHaveLength(2);
                    }
                });

                it('strips the listener from a non-cartesian chart as unsupported rather than as a missing module', () => {
                    const options = {
                        series: [{ type: 'pie', angleKey: 'y' }],
                        listeners: { axisClick: () => {} },
                    } as AgChartOptions;
                    const processed = prepareOptions(options, new Logger());

                    expect(moduleMessages()).toEqual([]);
                    expect(optionAt(processed, 'listeners.axisClick')).toBeUndefined();
                    expect((console.warn as Mock).mock.calls.map(([m]) => String(m))).toEqual([
                        expect.stringContaining(
                            'Option `listeners.axisClick` is not supported by `pie` series, ignoring.'
                        ),
                    ]);
                });

                it("throws at `['error']` for the dropped axis click listener", async () => {
                    prepareOptions(axisListenerOptions({ validations: { throwOn: ['error'] } }), new Logger());

                    expect(await uncaughtMessages()).toEqual([moduleThrow]);
                });

                it('keeps the listener quiet when a registered module contributes the listener path', () => {
                    const registeredModules = [...ModuleRegistry.listModules()];
                    const axisInteraction: ModuleDefinition = {
                        type: ModuleType.Plugin,
                        name: 'axis-interaction',
                        version: VERSION,
                        contributes: [{ path: 'axes[].listeners.click' }],
                        create: () => ({}),
                    };
                    ModuleRegistry.registerModules([axisInteraction]);
                    try {
                        const processed = prepareOptions(axisListenerOptions(), new Logger());

                        expect(moduleMessages()).toEqual([]);
                        expect(valuesAt(processed, 'axes').some((axis) => optionAt(axis, 'listeners.click'))).toBe(
                            true
                        );
                    } finally {
                        ModuleRegistry.reset();
                        ModuleRegistry.registerModules(registeredModules);
                    }
                });
            });

            // Asserted on the module message rather than on whether anything throws, so an unrelated
            // diagnostic from the same fixture cannot decide the case either way.
            it("arms only the tier it names — the dropped module throws at `['error']` but not at `['warning']`", async () => {
                prepareOptions(unregisteredAxisOptions({ validations: { throwOn: ['error'] } }), new Logger());
                expect(await uncaughtMessages()).toEqual([moduleThrow]);

                capture.uncaught.length = 0;
                prepareOptions(unregisteredAxisOptions({ validations: { throwOn: ['warning'] } }), new Logger());
                expect(await uncaughtMessages()).not.toContainEqual(moduleThrow);
            });
        });
    });

    describe('validations.issueRaised', () => {
        const badStrokeWidthOptions = (validations?: AgChartOptions['validations']): AgChartOptions => ({
            series: [{ type: 'line', xKey: 'x', yKey: 'y', strokeWidth: invalidOption('notanumber') }],
            validations,
        });

        // `issueRaised` is wired up on the `Chart`, absent at this level, so assert on `issues`, the
        // Logger capture the listener is fed from.
        it('records an issue whose message matches the console warning content', () => {
            const chartOptions = new ChartOptions(badStrokeWidthOptions(), {} as AgChartOptions, {}, {}, {});

            const messages = (console.warn as Mock).mock.calls.map(([m]) => String(m));
            expect(chartOptions.issues).toContainEqual({
                severity: 'warning',
                message:
                    'Option `series[0].strokeWidth` cannot be set to `"notanumber"`; expecting a number greater than or equal to 0, ignoring.',
            });
            expect(messages).toContain(
                'AG Charts - Option `series[0].strokeWidth` cannot be set to `"notanumber"`; expecting a number greater than or equal to 0, ignoring.'
            );
        });

        it('records the issue independently of `consoleOn` silencing the console', () => {
            const chartOptions = new ChartOptions(
                badStrokeWidthOptions({ consoleOn: [] }),
                {} as AgChartOptions,
                {},
                {},
                {}
            );

            expect(console.warn).not.toHaveBeenCalled();
            expect(chartOptions.issues).toContainEqual({
                severity: 'warning',
                message:
                    'Option `series[0].strokeWidth` cannot be set to `"notanumber"`; expecting a number greater than or equal to 0, ignoring.',
            });
        });

        it('rejects a non-function `issueRaised` without throwing', () => {
            let chartOptions: ChartOptions | undefined;
            expect(() => {
                chartOptions = new ChartOptions(
                    {
                        series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
                        validations: { issueRaised: invalidOption('not-a-function') },
                    } as AgChartOptions,
                    {} as AgChartOptions,
                    {},
                    {},
                    {}
                );
            }).not.toThrow();

            expect(chartOptions!.issues).toContainEqual({
                severity: 'warning',
                message:
                    'Option `validations.issueRaised` cannot be set to `"not-a-function"`; expecting a function, ignoring.',
            });
        });
    });

    describe('delta updates', () => {
        const rows = (count: number) =>
            Array.from({ length: count }, (_, i) => ({ id: `r${i}`, x: `c${i}`, y: i * 2 + 1, z: i }));

        const createBase = (userOptions: AgChartOptions) =>
            new ChartOptions(userOptions, {} as AgChartOptions, {}, {}, {});
        const applyDelta = (
            base: ChartOptions<AgChartOptions>,
            delta: DeepPartial<AgChartOptions>,
            metadata: ConstructorParameters<typeof ChartOptions>[4] = {}
        ) => new ChartOptions<AgChartOptions>(base, {} as AgChartOptions, {}, {}, metadata, delta);

        // The container is a per-instance element, so it is left out when comparing options.
        const strip = (options: object) => ({ ...options, container: undefined });

        // A tuple's value is read from its `datum`, which a number row doesn't have.
        const tooltipOf = (chartOptions: ChartOptions) => {
            const renderer = functionAt(chartOptions.processedOptions, 'series[0].tooltip.renderer');
            const datum = optionAt(chartOptions.processedOptions, 'data[3]');
            return renderer({ datum, xKey: 'x', yKey: 'y' });
        };

        describe('growing `data`', () => {
            it.each([
                {
                    name: 'a bar series',
                    options: { series: [{ type: 'bar', xKey: 'x', yKey: 'y' }] },
                },
                {
                    name: 'a bar series keyed by dataIdKey',
                    options: { dataIdKey: 'id', series: [{ type: 'bar', xKey: 'x', yKey: 'y' }] },
                },
                {
                    name: 'multiple series with their own fills',
                    options: {
                        series: [
                            { type: 'line', xKey: 'x', yKey: 'y' },
                            { type: 'line', xKey: 'x', yKey: 'z' },
                            { type: 'bar', xKey: 'x', yKey: 'z', fill: 'red' },
                        ],
                    },
                },
                {
                    name: 'a pie series with more sectors than palette colours',
                    options: { series: [{ type: 'pie', angleKey: 'y', sectorLabelKey: 'x' }] },
                },
                {
                    name: 'a donut series with a cycled fill palette',
                    options: {
                        series: [{ type: 'donut', angleKey: 'y', fills: ['red', 'green', 'blue'] }],
                    },
                },
            ])('takes the fast path and matches a fresh pass for $name', ({ options }) => {
                const base = createBase({ ...options, data: rows(4) } as AgChartOptions);
                const grown = rows(20);

                const updated = applyDelta(base, { data: grown });
                const fresh = createBase({ ...options, data: grown } as AgChartOptions);

                // `revalidated` is false only when the fast path carried the previous pass forward.
                expect(updated.revalidated).toBe(false);
                expect(updated.processedOptions.data).toEqual(grown);
                expect(strip(updated.processedOptions)).toEqual(strip(fresh.processedOptions));
            });

            it('stays on the fast path through consecutive growing deltas of dated rows', () => {
                const dated = (count: number) =>
                    Array.from({ length: count }, (_, i) => ({ when: new Date(2020, i, 1), gdp: i }));
                const base = createBase({
                    data: dated(5),
                    series: [{ type: 'line', xKey: 'when', yKey: 'gdp' }],
                } as AgChartOptions);

                const first = applyDelta(base, { data: dated(6) });
                const second = applyDelta(first, { data: dated(7) });
                const third = applyDelta(second, { data: dated(8) });

                expect([first, second, third].map((options) => options.revalidated)).toEqual([false, false, false]);
                expect(third.processedOptions.data).toHaveLength(8);
            });

            it('takes the fast path for a shrinking data set', () => {
                const base = createBase({
                    data: rows(20),
                    series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
                } as AgChartOptions);

                const updated = applyDelta(base, { data: rows(3) });

                expect(updated.revalidated).toBe(false);
                expect(updated.processedOptions.data).toHaveLength(3);
            });

            it.each([
                { name: 'filling an empty data set', from: 0, to: 5 },
                { name: 'emptying a data set', from: 5, to: 0 },
            ])('keeps the slow path when $name, which changes the predicted axes', ({ from, to }) => {
                const base = createBase({
                    data: rows(from),
                    series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
                } as AgChartOptions);

                const updated = applyDelta(base, { data: rows(to) });

                expect(updated.revalidated).toBe(true);
                expect(updated.processedOptions.data).toHaveLength(to);
            });

            it("predicts a sparkline's axes from its transformed rows, so dated pairs stay on the fast path", () => {
                const pairs = (count: number) =>
                    Array.from({ length: count }, (_, i) => [new Date(2020, i, 1), i] as [Date, number]);
                const base = new ChartOptions(
                    undefined,
                    { type: 'line', data: pairs(3) } as AgChartOptions,
                    {},
                    {},
                    SPARKLINE_METADATA
                );

                const updated = applyDelta(base, { data: pairs(7) }, SPARKLINE_METADATA);

                expect(updated.revalidated).toBe(false);
                expect(updated.processedOptions.data).toHaveLength(7);
            });

            it('keeps a sparkline on the fast path when its data grows', () => {
                const base = new ChartOptions(
                    undefined,
                    { type: 'line', data: [1, 2, 3] } as AgChartOptions,
                    {},
                    {},
                    SPARKLINE_METADATA
                );

                const updated = applyDelta(base, { data: [1, 2, 3, 4, 5, 6, 7] }, SPARKLINE_METADATA);

                expect(updated.revalidated).toBe(false);
                expect(updated.processedOptions.data).toHaveLength(7);
            });

            it('keeps the preset data transform on a sparkline whose data grows', () => {
                const metadata = SPARKLINE_METADATA;
                const options = { type: 'line', data: [1, 2, 3] } as AgChartOptions;
                const base = new ChartOptions(undefined, options, {}, {}, metadata);

                const updated = applyDelta(base, { data: [1, 2, 3, 4, 5] }, metadata);
                const fresh = new ChartOptions(
                    undefined,
                    { ...options, data: [1, 2, 3, 4, 5] } as AgChartOptions,
                    {},
                    {},
                    metadata
                );

                expect(updated.processedOptions.data).toEqual([
                    { x: 0, y: 1 },
                    { x: 1, y: 2 },
                    { x: 2, y: 3 },
                    { x: 3, y: 4 },
                    { x: 4, y: 5 },
                ]);
                expect(strip(updated.processedOptions)).toEqual(strip(fresh.processedOptions));
            });

            it('re-derives the tooltip of a sparkline whose rows change shape along with their count', () => {
                const metadata = SPARKLINE_METADATA;
                const options = { type: 'line', data: [1, 2, 3] } as AgChartOptions;
                const tuples = [1, 2, 3, 4, 5].map((v) => [v, v * 2]);
                const base = new ChartOptions(undefined, options, {}, {}, metadata);

                const updated = applyDelta(base, { data: tuples }, metadata);
                const fresh = new ChartOptions(
                    undefined,
                    { ...options, data: tuples } as AgChartOptions,
                    {},
                    {},
                    metadata
                );

                expect(updated.revalidated).toBe(true);
                expect(tooltipOf(updated)).toEqual(tooltipOf(fresh));
            });
        });

        describe('a sparkline whose shape changes', () => {
            it('re-derives the tooltip of a sparkline that changes shape in a same-length delta, then grows', () => {
                const metadata = SPARKLINE_METADATA;
                const options = { type: 'line', data: [1, 2, 3] } as AgChartOptions;
                const tuples = (count: number) => Array.from({ length: count }, (_, i) => [i + 1, i + 2]);
                const base = new ChartOptions(undefined, options, {}, {}, metadata);

                const sameLength = applyDelta(base, { data: tuples(3) }, metadata);
                const grown = applyDelta(sameLength, { data: tuples(4) }, metadata);
                const grownAgain = applyDelta(grown, { data: tuples(5) }, metadata);
                const fresh = new ChartOptions(
                    undefined,
                    { ...options, data: tuples(4) } as AgChartOptions,
                    {},
                    {},
                    metadata
                );

                expect(sameLength.revalidated).toBe(false);
                expect(grown.revalidated).toBe(true);
                expect(tooltipOf(grown)).toEqual(tooltipOf(fresh));
                // The shape key follows the slow pass, so further growth stays on the fast path.
                expect(grownAgain.revalidated).toBe(false);
            });

            it.each([
                { name: 'numbers', data: Array.from({ length: 50 }, (_, i) => i) },
                { name: 'tuples', data: Array.from({ length: 50 }, (_, i) => [i, i * 2]) },
                { name: 'leading nulls', data: [null, undefined, ...Array.from({ length: 48 }, (_, i) => i)] },
                { name: 'only nulls', data: Array.from({ length: 50 }, () => null) },
            ])('transforms the rows of a sparkline created from $name at most once', ({ data }) => {
                __clearStructuralCacheForTests();
                const presetDef = ModuleRegistry.getPresetModule('sparkline') as {
                    processData: (data: any[]) => unknown;
                };
                const processData = vi.spyOn(presetDef, 'processData');
                const create = () =>
                    new ChartOptions(undefined, { type: 'line', data } as AgChartOptions, {}, {}, SPARKLINE_METADATA);
                // Calls through the definition that see every row, rather than the shape key's one-row sample.
                const wholeTransforms = () => processData.mock.calls.filter(([sample]) => sample.length > 1).length;
                try {
                    // The preset's own `create` transforms the rows directly, so a cache miss adds no call here.
                    create();
                    expect(processData).toHaveBeenCalled();
                    expect(wholeTransforms()).toBe(0);

                    // A cache hit skips `create` and transforms the rows once to restore this chart's data.
                    create();
                    expect(wholeTransforms()).toBe(1);
                } finally {
                    processData.mockRestore();
                }
            });

            it('keeps a grown sparkline on the fast path when its leading rows are null', () => {
                const metadata = SPARKLINE_METADATA;
                const rowsOf = (count: number) => [null, ...Array.from({ length: count }, (_, i) => i + 1)];
                const base = new ChartOptions(
                    undefined,
                    { type: 'line', data: rowsOf(3) } as AgChartOptions,
                    {},
                    {},
                    metadata
                );

                const updated = applyDelta(base, { data: rowsOf(4) }, metadata);

                expect(updated.revalidated).toBe(false);
            });
        });

        describe('`data` that is not an array', () => {
            it.each([
                { name: 'a string', data: 'foo' },
                { name: 'an object', data: {} },
                { name: 'null', data: null },
            ])('validates $name on the slow path', ({ data }) => {
                const base = createBase({
                    data: rows(4),
                    series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
                } as AgChartOptions);

                const updated = applyDelta(base, { data: invalidOption(data) });

                expect(updated.revalidated).toBe(true);
                expect(updated.processedOptions.data).not.toBe(data);
            });
        });

        describe('deltas that do not pass `data`', () => {
            const options = {
                data: rows(10),
                title: { text: 'Before' },
                series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
            } as AgChartOptions;

            it.each<{ name: string; delta: DeepPartial<AgChartOptions> }>([
                { name: 'a title', delta: { title: { text: 'After' } } },
                { name: 'a series colour', delta: { series: [{ type: 'bar', xKey: 'x', yKey: 'y', fill: 'red' }] } },
            ])('does not report a data change for $name', ({ delta }) => {
                const base = createBase(options);

                const updated = applyDelta(base, delta);

                // The slow path ran, so the options were rebuilt around the unchanged data.
                expect(updated.revalidated).toBe(true);
                expect(updated.userOptions.data).toBe(base.userOptions.data);
                expect(updated.processedOptions.data).toBe(base.processedOptions.data);
                expect(updated.diffOptions(base)).not.toHaveProperty('data');
            });

            it('keeps the previous series data when the series are not in the delta', () => {
                const base = createBase({
                    title: { text: 'Before' },
                    series: [{ type: 'line', xKey: 'x', yKey: 'y', data: rows(5) }],
                } as AgChartOptions);

                const updated = applyDelta(base, { title: { text: 'After' } });

                const seriesData = (chartOptions: ChartOptions) =>
                    (chartOptions.processedOptions.series?.[0] as { data?: unknown } | undefined)?.data;
                expect(seriesData(updated)).toBe(seriesData(base));
                expect(updated.diffOptions(base)).toEqual({ title: { text: 'After' } });
            });

            it('does not report the preset data of a sparkline as changed', () => {
                const metadata = SPARKLINE_METADATA;
                const base = new ChartOptions(
                    undefined,
                    { type: 'line', data: [1, 2, 3] } as AgChartOptions,
                    {},
                    {},
                    metadata
                );

                const updated = applyDelta(base, { title: { text: 'After' } }, metadata);

                expect(updated.diffOptions(base)).not.toHaveProperty('data');
            });

            it('still reports data the delta passes', () => {
                const base = createBase(options);
                const data = rows(10);

                const updated = applyDelta(base, { data });

                expect(updated.processedOptions.data).toEqual(data);
                expect(updated.diffOptions(base)).toHaveProperty('data');
            });

            it('treats `data` inside a series delta as data the caller passed', () => {
                const base = createBase({
                    series: [{ type: 'line', xKey: 'x', yKey: 'y', data: rows(5) }],
                } as AgChartOptions);
                const seriesData = rows(6);

                const updated = applyDelta(base, {
                    series: [{ type: 'line', xKey: 'x', yKey: 'y', data: seriesData }],
                });

                const processed = updated.processedOptions.series?.[0] as { data?: unknown };
                expect(processed.data).toEqual(rows(6));
                expect(processed.data).not.toBe((base.processedOptions.series?.[0] as { data?: unknown }).data);
                expect((updated.userOptions.series?.[0] as { data?: unknown }).data).not.toBe(seriesData);
            });

            it('does not read `data` inside `context` as a data change', () => {
                const base = createBase(options);

                const updated = applyDelta(base, { context: { data: rows(2) } });

                expect(updated.userOptions.data).toBe(base.userOptions.data);
                expect(updated.diffOptions(base)).not.toHaveProperty('data');
            });

            it('does not let later deltas mutate the data the caller passed', () => {
                const data = rows(3);
                const base = createBase({ ...options, data } as AgChartOptions);

                const updated = applyDelta(base, { title: { text: 'After' } });
                (updated.userOptions.data as unknown[]).push({ id: 'extra' });

                expect(data).toEqual(rows(3));
            });
        });
    });
});
