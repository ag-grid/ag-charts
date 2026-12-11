import type { MatchImageSnapshotOptions } from 'jest-image-snapshot';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AgCharts, _ModuleSupport } from 'ag-charts-community';
import {
    type Chart,
    type ChartTestCase,
    PATTERN_SNAPSHOT_DEFAULTS,
    cartesianChartAssertions,
    compareImageSnapshot,
    contextMenuAction,
    deproxy,
    expectNonBlank,
    expectWarningsCalls,
    findAxis,
    getSeriesAt,
    getSeriesNodeData,
    setupMockCanvas,
    setupMockConsole,
    setupMockPointerEvent,
    waitForChartStability,
} from 'ag-charts-community-test';
import { Logger, type Point, Transformable } from 'ag-charts-core';
import type {
    AgBubbleSeriesOptions,
    AgChartInstance,
    AgChartOptions,
    AgChartTheme,
    AgChartThemeName,
    AgQuadrantChartOptions,
    AgQuadrantRegion,
    AgQuadrantRegionLabelOptions,
    AgQuadrantRegionLabelPosition,
    AgQuadrantRegionsLabelOptions,
    AgSeriesAreaBackgroundRegionLabel,
} from 'ag-charts-types';

import { DEFAULT_CONTEXT_MENU_CLASS } from '../../features/context-menu/contextMenuStyles';
import { getAxesGridLinesVisible } from '../../test/featureAccessors';
import { prepareEnterpriseTestOptions } from '../../test/utils';
import { createQuadrant } from './quadrantPreset';

const NUMERIC: AgQuadrantChartOptions = {
    data: [
        { label: 'One', x: -100, y: -100, size: 1 },
        { label: 'Two', x: -75, y: -75, size: 2 },
        { label: 'Three', x: -75, y: 75, size: 3 },
        { label: 'Four', x: 75, y: 75, size: 4 },
        { label: 'Five', x: 75, y: -75, size: 5 },
        { label: 'Six', x: 100, y: 100, size: 6 },
    ],
    xKey: 'x',
    yKey: 'y',
    label: { enabled: true },
    labelKey: 'label',
    xName: 'X Name',
    yName: 'Y Name',
    xAxis: { title: { text: 'X Axis' } },
    yAxis: { title: { text: 'Y Axis' } },
};

const NO_PIVOT_NUMERIC: AgQuadrantChartOptions = {
    ...NUMERIC,
};

const PIVOT_NUMERIC: AgQuadrantChartOptions = {
    ...NUMERIC,
    pivot: { x: 25, y: -25 },
};

const UNALIGNED_AXES_NUMERIC: AgQuadrantChartOptions = {
    ...NUMERIC,
    pivot: { x: 25, y: -25 },
    alignAxesToPivot: false,
};

const BUBBLE_SIZED_NUMERIC: AgQuadrantChartOptions = {
    ...NUMERIC,
    sizeKey: 'size',
};

const ITEM_STYLERS_NUMERIC: AgQuadrantChartOptions = {
    ...NUMERIC,
    itemStyler: (params) => {
        switch (params.region) {
            case 'top-left':
                return { fill: 'red', stroke: 'black' };
            case 'top-right':
                return { fill: 'white', stroke: 'green', strokeWidth: 4, size: 20 };
            case 'bottom-left':
                return { fill: 'blue', stroke: 'black', shape: 'star', size: 20 };
            case 'bottom-right':
                return {
                    fill: {
                        type: 'pattern',
                        pattern: 'squares',
                        fill: 'sandybrown',
                        stroke: 'maroon',
                        strokeWidth: 2,
                        width: 20,
                        height: 20,
                        backgroundFill: 'bisque',
                    },
                    size: 40,
                    stroke: 'black',
                };
        }
    },
};

const STYLED: AgQuadrantChartOptions = {
    ...NUMERIC,
    label: {
        color: 'purple',
        fontSize: 14,
        fontWeight: 'bold',
    },
    regions: {
        label: {
            color: 'white',
            fontSize: 20,
        },
        topLeft: {
            fill: 'red',
            fillOpacity: 0.5,
            marker: { strokeWidth: 1 },
            stroke: 'red',
            strokeWidth: 4,
            label: {
                text: 'Top Left',
            },
        },
        topRight: {
            fill: 'green',
            marker: { fill: 'white', strokeWidth: 4, size: 20 },
            stroke: 'green',
            strokeWidth: 8,
            label: {
                text: 'Top Right',
                position: 'inside-inner-outer',
            },
        },
        bottomLeft: {
            fill: {
                type: 'gradient',
                rotation: 225,
                colorStops: [
                    { color: 'navy', stop: 0 },
                    { color: 'powderblue', stop: 1 },
                ],
            },
            fillOpacity: 0.5,
            marker: { fill: 'navy', strokeWidth: 0, size: 20, shape: 'star' },
            label: {
                text: 'Bottom Left',
                color: 'red',
                rotation: 45,
            },
        },
        bottomRight: {
            fill: {
                type: 'pattern',
                pattern: 'squares',
                fill: 'sandybrown',
                stroke: 'maroon',
                width: 20,
                height: 20,
                backgroundFill: 'bisque',
            },
            fillOpacity: 0.5,
            marker: { strokeWidth: 1, size: 40 },
            stroke: 'yellow',
            strokeWidth: 4,
            label: {
                text: 'Bottom Right',
                color: { ref: 'foregroundColor' },
                position: 'inside-center-inner' as const,
                fontWeight: 'bold',
            },
        },
    },
};

const THEMED: AgQuadrantChartOptions = {
    ...NUMERIC,
    regions: {
        topLeft: { label: { text: 'Top Left' } },
        topRight: { label: { text: 'Top Right' } },
        bottomLeft: { label: { text: 'Bottom Left' } },
        bottomRight: { label: { text: 'Bottom Right' } },
    },
    theme: {
        overrides: {
            scatter: {
                seriesArea: {
                    backgroundRegions: {
                        fill: {
                            type: 'gradient' as const,
                            colorStops: [{ color: 'orangered' }, { color: 'lightsalmon' }],
                        },
                        fillOpacity: 0.8,
                        stroke: 'crimson',
                        strokeOpacity: 0.8,
                        strokeWidth: 8,
                        label: {
                            border: {
                                enabled: true,
                                stroke: 'indigo',
                                strokeOpacity: 0.8,
                                strokeWidth: 4,
                            },
                            color: 'indigo',
                            cornerRadius: 8,
                            fill: {
                                type: 'gradient' as const,
                                colorStops: [{ color: 'mediumpurple' }, { color: 'thistle' }],
                            },
                            fontSize: 14,
                            fontWeight: 'bold' as const,
                            padding: { top: 4, right: 40, bottom: 4, left: 8 },
                        },
                    },
                },
            },
        },
    },
};

const REGION_LABEL_POSITIONS: AgQuadrantRegionLabelPosition[] = [
    'outside-outer',
    'outside-center',
    'outside-inner',
    'inside-outer-outer',
    'inside-outer-center',
    'inside-outer-inner',
    'inside-center-outer',
    'inside-center',
    'inside-center-inner',
    'inside-inner-outer',
    'inside-inner-center',
    'inside-inner-inner',
];

/** An off-centre pivot so that a mirrored placement is distinguishable from a centred one. */
function regionLabelOptions(
    position: AgQuadrantRegionLabelPosition,
    regions?: Partial<Record<'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight', AgQuadrantRegionLabelOptions>>,
    shared?: AgQuadrantRegionsLabelOptions
): AgQuadrantChartOptions {
    return {
        ...NUMERIC,
        pivot: { x: 25, y: -25 },
        regions: {
            label: { position, ...shared },
            topLeft: { label: { text: 'Top Left', ...regions?.topLeft } },
            topRight: { label: { text: 'Top Right', ...regions?.topRight } },
            bottomLeft: { label: { text: 'Bottom Left', ...regions?.bottomLeft } },
            bottomRight: { label: { text: 'Bottom Right', ...regions?.bottomRight } },
        },
    };
}

const assertions = cartesianChartAssertions({ seriesTypes: ['scatter'], axisTypes: { x: 'number', y: 'number' } });

interface QuadrantTestCase extends ChartTestCase {
    options: AgQuadrantChartOptions;
}

const EXAMPLES: Record<string, QuadrantTestCase> = {
    NO_PIVOT_NUMERIC: { options: NO_PIVOT_NUMERIC, assertions },
    PIVOT_NUMERIC: { options: PIVOT_NUMERIC, assertions },
    UNALIGNED_AXES_NUMERIC: { options: UNALIGNED_AXES_NUMERIC, assertions },
    // The pattern tile is resampled at a fractional offset; its edge pixels sit on the default threshold.
    ITEM_STYLERS_NUMERIC: {
        options: ITEM_STYLERS_NUMERIC,
        assertions,
        imageSnapshotDefaults: PATTERN_SNAPSHOT_DEFAULTS,
    },
    BUBBLE_SIZED_NUMERIC: {
        options: BUBBLE_SIZED_NUMERIC,
        assertions: cartesianChartAssertions({ seriesTypes: ['bubble'], axisTypes: { x: 'number', y: 'number' } }),
    },
    STYLED: { options: STYLED, assertions },
    THEMED: { options: THEMED, assertions },
    REGION_LABEL_PER_REGION: {
        options: regionLabelOptions('inside-outer-outer', { bottomRight: { position: 'inside-inner-inner' } }),
        assertions,
    },
    REGION_LABEL_FIT: {
        options: regionLabelOptions(
            'inside-inner-inner',
            {
                topLeft: { text: 'A top left label that wraps' },
                topRight: { text: 'A top right label that truncates', wrapping: 'never' },
                bottomLeft: { text: 'A bottom left label that shrinks', wrapping: 'never', truncate: false },
            },
            { maxWidth: 90, minimumFontSize: 8 }
        ),
        assertions,
    },
};

for (const position of REGION_LABEL_POSITIONS) {
    EXAMPLES[`REGION_LABEL_${position}`] = { options: regionLabelOptions(position), assertions };
}

describe('Quadrant Preset', () => {
    setupMockConsole();
    let chart: any;

    afterEach(async () => {
        if (chart) {
            await waitForChartStability(chart);
            chart.destroy();
            (chart as unknown) = undefined;
        }
    });

    const ctx = setupMockCanvas();

    const compare = async (imageSnapshotDefaults?: MatchImageSnapshotOptions) => {
        await compareImageSnapshot(chart, ctx, imageSnapshotDefaults);
    };

    it.each(Object.entries(EXAMPLES))(
        'for %s it should create chart instance as expected',
        async (_exampleName, example) => {
            const options: AgQuadrantChartOptions = { ...example.options };
            prepareEnterpriseTestOptions(options);

            chart = AgCharts.createQuadrantChart(options);
            await waitForChartStability(chart);
            await example.assertions(chart);

            if (example.warnings) {
                for (const [index, message] of example.warnings.entries()) {
                    expect(console.warn).toHaveBeenNthCalledWith(
                        index + 1,
                        ...(Array.isArray(message) ? message : [message])
                    );
                }
            }
            if (example.warnings == null || example.warnings.length === 0) {
                expect(console.warn).not.toHaveBeenCalled();
            }
        }
    );

    it.each(Object.entries(EXAMPLES))(
        'for %s it should render to canvas as expected',
        async (_exampleName, example) => {
            const options: AgQuadrantChartOptions = { ...example.options };
            prepareEnterpriseTestOptions(options);

            chart = AgCharts.createQuadrantChart(options);
            await compare(example.imageSnapshotDefaults);

            if (example.extraScreenshotActions) {
                await example.extraScreenshotActions(chart);
                await compare(example.imageSnapshotDefaults);
            }
        }
    );

    it('forwards overrideDevicePixelRatio to the cartesian chart options', () => {
        const cartesianOptions = createQuadrant(
            // `overrideDevicePixelRatio` is an internal option, absent from the public option types.
            { ...BUBBLE_SIZED_NUMERIC, overrideDevicePixelRatio: 2 } as AgQuadrantChartOptions,
            undefined,
            undefined,
            undefined,
            new Logger(),
            () => undefined
        );

        expect(cartesianOptions).toMatchObject({ overrideDevicePixelRatio: 2 });
    });

    it('accepts overrideDevicePixelRatio without a validation warning', async () => {
        const options = { ...BUBBLE_SIZED_NUMERIC, overrideDevicePixelRatio: 2 };
        prepareEnterpriseTestOptions(options);

        chart = AgCharts.createQuadrantChart(options);
        await waitForChartStability(chart);

        expect(console.warn).not.toHaveBeenCalled();
    });

    it('accepts collideWith.errorBars on point labels without a validation warning', async () => {
        const options: AgQuadrantChartOptions = {
            ...NUMERIC,
            label: { collision: { collideWith: { errorBars: true } } },
        };
        prepareEnterpriseTestOptions(options);

        chart = AgCharts.createQuadrantChart(options);
        await waitForChartStability(chart);

        expect(console.warn).not.toHaveBeenCalled();
    });

    it('selects an item through the series id it is given', async () => {
        const options: AgQuadrantChartOptions = {
            ...BUBBLE_SIZED_NUMERIC,
            id: 'points',
            dataIdKey: 'label',
            selection: { enabled: true },
        };
        prepareEnterpriseTestOptions(options);

        chart = AgCharts.createQuadrantChart(options);
        await waitForChartStability(chart);
        chart.setSelection([{ seriesId: 'points', itemId: 'Two' }]);

        expect(Array.from(chart.getSelection(), ({ seriesId, itemId }) => ({ seriesId, itemId }))).toEqual([
            { seriesId: 'points', itemId: 'Two' },
        ]);
    });

    it.each([
        { name: 'scatter', chartOptions: NUMERIC, seriesType: 'scatter' },
        { name: 'bubble', chartOptions: BUBBLE_SIZED_NUMERIC, seriesType: 'bubble' },
    ])('selects an item by the default series id for a $name chart', async ({ chartOptions, seriesType }) => {
        const options: AgQuadrantChartOptions = {
            ...chartOptions,
            dataIdKey: 'label',
            selection: { enabled: true },
        };
        prepareEnterpriseTestOptions(options);

        chart = AgCharts.createQuadrantChart(options);
        await waitForChartStability(chart);
        expect(deproxy(chart).series.map((s) => s.type)).toEqual([seriesType]);
        chart.setSelection([{ seriesId: 'quadrant', itemId: 'Two' }]);

        expect(Array.from(chart.getSelection(), ({ seriesId, itemId }) => ({ seriesId, itemId }))).toEqual([
            { seriesId: 'quadrant', itemId: 'Two' },
        ]);
    });

    it.each([
        { name: 'scatter', chartOptions: NUMERIC, seriesType: 'scatter' },
        { name: 'bubble', chartOptions: BUBBLE_SIZED_NUMERIC, seriesType: 'bubble' },
    ])('selects an item by a custom series id for a $name chart', async ({ chartOptions, seriesType }) => {
        const options: AgQuadrantChartOptions = {
            ...chartOptions,
            id: 'my-quadrant',
            dataIdKey: 'label',
            selection: { enabled: true },
        };
        prepareEnterpriseTestOptions(options);

        chart = AgCharts.createQuadrantChart(options);
        await waitForChartStability(chart);
        expect(deproxy(chart).series.map((s) => s.type)).toEqual([seriesType]);
        chart.setSelection([{ seriesId: 'my-quadrant', itemId: 'Two' }]);

        expect(Array.from(chart.getSelection(), ({ seriesId, itemId }) => ({ seriesId, itemId }))).toEqual([
            { seriesId: 'my-quadrant', itemId: 'Two' },
        ]);
    });

    it('forwards sizeName to the tooltip renderer params', () => {
        const rendererParams: unknown[] = [];

        const cartesianOptions = createQuadrant(
            {
                ...BUBBLE_SIZED_NUMERIC,
                sizeName: 'Population',
                tooltip: {
                    renderer: (params) => {
                        rendererParams.push(params);
                        return {};
                    },
                },
            },
            undefined,
            undefined,
            undefined,
            new Logger(),
            () => undefined
        );

        const bubbleSeries = cartesianOptions.series?.find(
            (series): series is AgBubbleSeriesOptions => series.type === 'bubble'
        );
        expect(bubbleSeries).toBeDefined();
        expect(bubbleSeries?.sizeName).toBe('Population');

        // The forwarded renderer reads only the datum, the keys and the names, so the other params are left out.
        bubbleSeries?.tooltip?.renderer?.({
            datum: { x: -100, y: -100, size: 1 },
            xKey: 'x',
            yKey: 'y',
            sizeKey: 'size',
            sizeName: 'Population',
        } as Parameters<NonNullable<NonNullable<AgBubbleSeriesOptions['tooltip']>['renderer']>>[0]);

        expect(rendererParams).toHaveLength(1);
        expect(rendererParams[0]).toMatchObject({ sizeName: 'Population', region: 'bottom-left' });
    });

    it.each([
        ['scatter', NUMERIC],
        ['bubble', BUBBLE_SIZED_NUMERIC],
    ] as const)('forwards shadow to the %s series', (type, base) => {
        const shadow = { enabled: true, fill: '#000000', xOffset: 2, yOffset: 3, blur: 4 };

        const cartesianOptions = createQuadrant(
            { ...base, shadow },
            undefined,
            undefined,
            undefined,
            new Logger(),
            () => undefined
        );

        const series = cartesianOptions.series?.filter((s) => s.type === type);
        expect(series?.length).toBeGreaterThan(0);
        for (const s of series!) {
            expect(s).toMatchObject({ shadow });
        }
    });

    describe('region label spacing', () => {
        const SPACING_EXAMPLES: Record<string, AgQuadrantChartOptions> = {
            AWAY_FROM_PIVOT: regionLabelOptions('inside-inner-inner', undefined, { spacing: 40 }),
            TOWARDS_PIVOT: regionLabelOptions('inside-outer-outer', undefined, { spacing: 40 }),
            CLEAR_OF_REGION: {
                ...regionLabelOptions('outside-outer', undefined, { spacing: 20 }),
                padding: { top: 50, right: 60, bottom: 50, left: 60 },
            },
            CENTRED_ON_ONE_AXIS: regionLabelOptions('inside-outer-center', undefined, { spacing: 40 }),
            NONE: regionLabelOptions('inside-inner-inner', undefined, { spacing: 0 }),
            NEGATIVE: regionLabelOptions('inside-inner-inner', undefined, { spacing: -10 }),
            PER_REGION: regionLabelOptions('inside-inner-inner', { bottomRight: { spacing: 40 } }),
        };

        it.each(Object.entries(SPACING_EXAMPLES))(
            'for %s it should render to canvas as expected',
            async (_exampleName, exampleOptions) => {
                const options: AgQuadrantChartOptions = { ...exampleOptions };
                prepareEnterpriseTestOptions(options);

                chart = AgCharts.createQuadrantChart(options);
                await compare();
            }
        );
    });

    describe('region label offsets', () => {
        // The resolved regions are emitted in region order.
        const REGION_ORDER = ['topLeft', 'topRight', 'bottomLeft', 'bottomRight'] as const;

        const resolveLabels = (options: AgQuadrantChartOptions) => {
            const cartesianOptions = createQuadrant(
                options,
                undefined,
                undefined,
                undefined,
                new Logger(),
                () => undefined
            );
            const regions = cartesianOptions.seriesArea?.backgroundRegions;
            expect(regions).toHaveLength(REGION_ORDER.length);

            return Object.fromEntries(
                REGION_ORDER.map((region, index) => {
                    const label: { xOffset?: number; yOffset?: number; spacing?: number } = regions![index].label!;
                    return [region, { x: label.xOffset, y: label.yOffset, spacing: label.spacing }];
                })
            ) as Record<(typeof REGION_ORDER)[number], { x?: number; y?: number; spacing?: number }>;
        };

        // The region applies `spacing` along the label's own direction, so the preset passes it through.
        it('passes the spacing through and leaves the offsets unset when none is set', () => {
            const labels = resolveLabels(regionLabelOptions('inside-outer-outer', undefined, { spacing: 40 }));

            for (const region of REGION_ORDER) {
                expect(labels[region]).toEqual({ x: undefined, y: undefined, spacing: 40 });
            }
        });

        it.each([
            ['a positive offset', { xOffset: 0, yOffset: -10 }],
            ['a negative offset, unclamped', { xOffset: -100, yOffset: -100 }],
            ['an offset on an axis the spacing does not move', { xOffset: 12, yOffset: 0 }],
        ])('passes %s through beside the spacing', (_, { xOffset, yOffset }) => {
            const labels = resolveLabels(
                regionLabelOptions('inside-outer-center', { topLeft: { xOffset, yOffset } }, { spacing: 40 })
            );

            expect(labels.topLeft).toEqual({ x: xOffset, y: yOffset, spacing: 40 });
        });

        it('offsets each region independently', () => {
            const labels = resolveLabels(
                regionLabelOptions(
                    'inside-outer-outer',
                    { topLeft: { yOffset: -10 }, bottomRight: { yOffset: 25 } },
                    { spacing: 40 }
                )
            );

            expect(labels.topLeft.y).toBe(-10);
            expect(labels.bottomRight.y).toBe(25);
            expect(labels.topRight).toEqual({ x: undefined, y: undefined, spacing: 40 });
            expect(labels.bottomLeft).toEqual({ x: undefined, y: undefined, spacing: 40 });
        });

        // Per-region only, so the shared level must reject them — as it already does for `text`.
        it('rejects an offset set on the shared regions.label', async () => {
            const options = regionLabelOptions('inside-outer-outer', undefined, {
                yOffset: -10,
            } as AgQuadrantRegionsLabelOptions);
            prepareEnterpriseTestOptions(options);

            chart = AgCharts.createQuadrantChart(options);
            await waitForChartStability(chart);

            expectWarningsCalls().toEqual([[expect.stringContaining('yOffset')]]);
        });
    });

    it.each([false, true])(
        'starting from alignAxesToPivot %s it should render identically after toggling twice',
        async (alignAxesToPivot) => {
            const options: AgQuadrantChartOptions = { ...PIVOT_NUMERIC, alignAxesToPivot };
            prepareEnterpriseTestOptions(options);

            // The mock canvas only backs the first chart created in a test, so reuse one chart.
            chart = AgCharts.createQuadrantChart(options);
            await waitForChartStability(chart);
            const initialImage = ctx.snapshot();
            expectNonBlank(initialImage);

            for (const toggled of [!alignAxesToPivot, alignAxesToPivot]) {
                await chart.update({ ...options, alignAxesToPivot: toggled });
                await waitForChartStability(chart);
            }

            expect(ctx.snapshot()).toMatchImage(initialImage);
        }
    );

    describe('region label padding', () => {
        const paddingOptions = (padding: AgSeriesAreaBackgroundRegionLabel['padding']): AgQuadrantChartOptions => ({
            ...regionLabelOptions('inside-inner-inner'),
            theme: {
                overrides: {
                    scatter: {
                        seriesArea: {
                            backgroundRegions: {
                                label: {
                                    border: { enabled: true, stroke: 'indigo', strokeWidth: 2 },
                                    fill: 'thistle',
                                    padding,
                                },
                            },
                        },
                    },
                },
            },
        });

        const preparedPaddingOptions = (padding: AgSeriesAreaBackgroundRegionLabel['padding']) => {
            const options = paddingOptions(padding);
            prepareEnterpriseTestOptions(options);
            return options;
        };

        it.each([
            ['NONE', 0],
            ['WIDE', 20],
        ])('for %s it should render to canvas as expected', async (_exampleName, padding) => {
            chart = AgCharts.createQuadrantChart(preparedPaddingOptions(padding));
            await compare();
        });

        // A label border switches the default to the conditional branch of `$applyPadding`, whose sides are vertices
        // of their own that a themed value must still outrank.
        it('should render a themed single number identically to the equivalent padding object', async () => {
            // The mock canvas only backs the first chart created in a test, so reuse one chart.
            chart = AgCharts.createQuadrantChart(preparedPaddingOptions(20));
            await waitForChartStability(chart);
            const shorthandImage = ctx.snapshot();
            expectNonBlank(shorthandImage);

            await chart.update(preparedPaddingOptions({ top: 20, right: 20, bottom: 20, left: 20 }));
            await waitForChartStability(chart);

            expect(ctx.snapshot()).toMatchImage(shorthandImage);
        });
    });

    describe('shared region padding', () => {
        const sharedPaddingOptions = (): AgQuadrantChartOptions => {
            const base = regionLabelOptions('inside-outer-outer');
            const options: AgQuadrantChartOptions = {
                ...base,
                regions: { ...base.regions, padding: 30, topLeft: { ...base.regions?.topLeft, padding: 0 } },
            };
            prepareEnterpriseTestOptions(options);
            return options;
        };

        it('applies regions.padding to every region a region padding does not override', () => {
            const cartesianOptions = createQuadrant(
                sharedPaddingOptions(),
                undefined,
                undefined,
                undefined,
                new Logger(),
                () => undefined
            );

            expect(cartesianOptions.seriesArea?.backgroundRegions?.map((region) => region.padding)).toEqual([
                0, 30, 30, 30,
            ]);
        });

        it('should render to canvas as expected', async () => {
            chart = AgCharts.createQuadrantChart(sharedPaddingOptions());
            await compare();
        });

        it('rejects an invalid regions.padding once, at the path the user set', async () => {
            const options = sharedPaddingOptions();
            options.regions = { ...options.regions, padding: 'wide' as unknown as number };

            chart = AgCharts.createQuadrantChart(options);
            await waitForChartStability(chart);

            expectWarningsCalls().toEqual([[expect.stringContaining('`regions.padding`')]]);
        });
    });
});

// The preset `themeTemplate` is baked into the resolved `ChartTheme`, so charts sharing a theme
// value must not inherit each other's preset template.
describe('Quadrant Preset theme isolation', () => {
    setupMockConsole();

    const DATA = NUMERIC.data;

    const resolveAxes = (options: AgChartOptions | AgQuadrantChartOptions, presetType?: 'quadrant') => {
        // The cast stays: `processedOptions` is typed as the public options union, which declares no `axes` keyed
        // by direction, and these tests read the processed axes as `x` / `y`.
        const { processedOptions } = new _ModuleSupport.ChartOptions(
            options,
            {} as AgChartOptions,
            {},
            {},
            presetType == null ? {} : { presetType }
        ) as unknown as { processedOptions: { axes: Record<'x' | 'y', Record<string, any>> } };
        return processedOptions.axes;
    };

    const quadrantOptions = (): AgQuadrantChartOptions => ({ data: DATA, xKey: 'x', yKey: 'y' });
    const plainOptions = (): AgChartOptions => ({ data: DATA, series: [{ type: 'scatter', xKey: 'x', yKey: 'y' }] });

    const expectQuadrantStyling = (axes: Record<'x' | 'y', Record<string, any>>) => {
        expect(axes.x.line.enabled).toBe(true);
        expect(axes.x.line.stroke).toBe('#8c8e8f');
        expect(axes.x.line.strokeWidth).toBe(1);
    };

    const expectPlainStyling = (axes: Record<'x' | 'y', Record<string, any>>) => {
        expect(axes.x.line.enabled).toBe(false);
        expect(axes.x.line.stroke).toBe('#dcdddd');
    };

    it('does not leak the preset template to a plain chart created afterwards', () => {
        expectQuadrantStyling(resolveAxes(quadrantOptions(), 'quadrant'));
        expectPlainStyling(resolveAxes(plainOptions()));
    });

    it('does not lose the preset template to a plain chart created beforehand', () => {
        expectPlainStyling(resolveAxes(plainOptions()));
        expectQuadrantStyling(resolveAxes(quadrantOptions(), 'quadrant'));
    });
});

describe('Quadrant Preset label enabled default', () => {
    const resolveLabelEnabled = (options: Partial<AgQuadrantChartOptions>) => {
        // The cast stays: `processedOptions` is typed from the `{}` overrides, which declares no `series`.
        const { processedOptions } = new _ModuleSupport.ChartOptions(
            { data: NUMERIC.data, xKey: 'x', yKey: 'y', ...options },
            {},
            {},
            {},
            { presetType: 'quadrant' }
        ) as unknown as { processedOptions: { series: Record<string, any>[] } };
        return processedOptions.series[0].label.enabled;
    };

    const cases: [string, Partial<AgQuadrantChartOptions>, boolean][] = [
        ['AC1: labelKey given', { labelKey: 'label' }, true],
        ['AC1: labelKey given alongside label styling', { labelKey: 'label', label: { color: 'purple' } }, true],
        ['AC1: empty label object opts in', { label: {} }, true],
        ['AC1: label styling without enabled opts in', { label: { fontSize: 12 } }, true],
        ['AC1: label object opts in on the bubble branch', { sizeKey: 'size', label: {} }, true],
        ['AC1: label object opts in even with an empty labelKey', { labelKey: '', label: { fontSize: 12 } }, true],
        ['AC2: no labelKey', {}, false],
        ['AC2: no labelKey on the bubble branch', { sizeKey: 'size' }, false],
        ['AC2: empty labelKey', { labelKey: '' }, false],
        ['AC3: no labelKey but label.enabled', { label: { enabled: true } }, true],
        ['AC3: labelKey but label.enabled false', { labelKey: 'label', label: { enabled: false } }, false],
    ];

    it.each(cases)('%s', (_name, options, expected) => {
        expect(resolveLabelEnabled(options)).toBe(expected);
    });
});

describe('AG-18413 quadrant with a key naming no column', () => {
    setupMockConsole();
    setupMockCanvas();

    let chart: Chart | undefined;

    afterEach(() => {
        chart?.destroy();
        chart = undefined;
    });

    // Bespoke: creates through `AgCharts.createQuadrantChart`, which the shared factory does not cover.
    const createQuadrantChart = async (overrides: Partial<AgQuadrantChartOptions>) => {
        const options: AgQuadrantChartOptions = { ...NUMERIC, ...overrides };
        // The helper's overloads take the cartesian or gauge options, not the quadrant preset's.
        prepareEnterpriseTestOptions(options as AgChartOptions);
        const created = deproxy(AgCharts.createQuadrantChart(options));
        chart = created;
        await waitForChartStability(created);
        return created;
    };

    // An empty key names a column like any other string, so it takes the unmatched-key warning —
    // and, with nothing renderable behind it, the no-data overlay stands alone over the axes.
    it('draws no markers and warns for an empty sizeKey', async () => {
        const created = await createQuadrantChart({ sizeKey: '' });
        const series = getSeriesAt(created);

        expect(getSeriesNodeData(created)).toEqual([]);
        expect(series.hasData).toBe(false);
        // The no-data overlay stands alone over the axes: no markers, and no gridlines behind it.
        expect(getAxesGridLinesVisible(created)).toEqual([false, false]);
        expectWarningsCalls().toEqual([[`AG Charts - the key '' was not found in any data element for ${series.id}.`]]);
    });

    it('keeps the series populated for a sizeKey that does name a column', async () => {
        const created = await createQuadrantChart({ sizeKey: 'size' });

        expect(getSeriesNodeData(created)).toHaveLength(NUMERIC.data!.length);
        expectWarningsCalls().toEqual([]);
    });
});

// `region` must reach the two series-area scopes and no others. These are compile-time assertions; the
// `@ts-expect-error` directives fail the build if the generic threading regresses.
export const CONTEXT_MENU_TYPE_CHECK: AgQuadrantChartOptions = {
    xKey: 'x',
    yKey: 'y',
    contextMenu: {
        getItems: (params) => {
            const regions: (AgQuadrantRegion | undefined)[] = [];
            if (params.showOn === 'series-node') {
                regions.push(params.region);
            }
            if (params.showOn === 'series-area') {
                regions.push(params.region);
            }
            if (params.showOn === 'axis') {
                // @ts-expect-error an axis click does not fall in a region
                regions.push(params.region);
            }
            for (const scope of params.allShowOnParams) {
                if (scope.showOn === 'series-node') {
                    regions.push(scope.region);
                }
                if (scope.showOn === 'legend-item') {
                    // @ts-expect-error a legend item does not fall in a region
                    regions.push(scope.region);
                }
            }
            return regions.map((region) => ({ label: region ?? 'none' }));
        },
    },
};

export const PLAIN_CONTEXT_MENU_TYPE_CHECK: AgChartOptions = {
    contextMenu: {
        getItems: (params) => {
            if (params.showOn === 'series-node') {
                // @ts-expect-error region is a quadrant preset addition, not part of the shared API
                return [{ label: String(params.region) }];
            }
            return undefined;
        },
    },
};

describe('Quadrant Preset context menu region', () => {
    setupMockConsole();
    setupMockCanvas();
    setupMockPointerEvent();

    // Away from the origin, so a pass proves the region comes from the pivot and not the sign of the value.
    const PIVOT = { x: 25, y: -25 };

    const CONTEXT_MENU_OPTIONS: AgQuadrantChartOptions = {
        data: [
            { label: 'bottom-left', x: -100, y: -100 },
            { label: 'top-left', x: -75, y: 75 },
            { label: 'top-right', x: 75, y: 75 },
            { label: 'bottom-right', x: 75, y: -75 },
        ],
        xKey: 'x',
        yKey: 'y',
        labelKey: 'label',
        pivot: PIVOT,
        // A domain far wider than the data keeps every marker away from the edge-placed axis labels, which claim a
        // context-menu click of their own.
        xAxis: { min: -400, max: 400 },
        yAxis: { min: -400, max: 400 },
    };

    let chart: AgChartInstance;

    afterEach(() => {
        chart?.destroy();
        (chart as unknown) = undefined;
    });

    const prepareChart = async (
        contextMenu: AgQuadrantChartOptions['contextMenu'],
        overrides?: Partial<AgQuadrantChartOptions>
    ) => {
        const options: AgQuadrantChartOptions = { ...CONTEXT_MENU_OPTIONS, ...overrides, contextMenu };
        // The helper's overloads take the cartesian or gauge options, not the quadrant preset's.
        prepareEnterpriseTestOptions(options as AgChartOptions);
        chart = AgCharts.createQuadrantChart(options);
        await waitForChartStability(chart);
    };

    /** Canvas point of the marker whose datum carries `label`. */
    const markerPoint = (label: string) => {
        const node = getSeriesNodeData<{ datum: { label: string }; point: Point }>(chart).find(
            (n) => n.datum.label === label
        );
        expect(node).toBeDefined();
        return Transformable.toCanvasPoint(getSeriesAt(chart).contentGroup, node!.point.x, node!.point.y);
    };

    /**
     * A point inside the series area in the named quadrant, clear of both the markers and the crossing axes.
     * x increases rightwards and y increases upwards, so the series rect corners map onto the quadrants.
     */
    const seriesAreaPoint = (quadrant: AgQuadrantRegion) => {
        const { x, y, width, height } = deproxy(chart).seriesRect!;
        const left = quadrant === 'top-left' || quadrant === 'bottom-left';
        const top = quadrant === 'top-left' || quadrant === 'top-right';
        return {
            canvasX: x + width * (left ? 0.15 : 0.85),
            canvasY: y + height * (top ? 0.15 : 0.85),
        };
    };

    const rightClick = async (point: { canvasX: number; canvasY: number }) => {
        await contextMenuAction(point.canvasX, point.canvasY)(chart);
        await waitForChartStability(chart);
    };

    const QUADRANTS: AgQuadrantRegion[] = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];

    it.each(QUADRANTS)('reports the %s region for a series-node click', async (quadrant) => {
        const getItems = vi.fn((_params: any) => []);
        await prepareChart({ enabled: true, getItems });

        await rightClick(markerPoint(quadrant));

        expect(getItems).toHaveBeenCalledTimes(1);
        const params = getItems.mock.calls[0][0];
        expect(params.showOn).toBe('series-node');
        expect(params.region).toBe(quadrant);
    });

    it.each(QUADRANTS)('reports the %s region for a series-area click', async (quadrant) => {
        const getItems = vi.fn((_params: any) => []);
        await prepareChart({ enabled: true, getItems });

        await rightClick(seriesAreaPoint(quadrant));

        expect(getItems).toHaveBeenCalledTimes(1);
        const params = getItems.mock.calls[0][0];
        expect(params.showOn).toBe('series-area');
        expect(params.region).toBe(quadrant);
    });

    it('derives the series-area region from the pivot rather than from zero', async () => {
        const getItems = vi.fn((_params: any) => []);
        await prepareChart({ enabled: true, getItems });

        const { x, y } = deproxy(chart).seriesRect!;
        const xAxis = findAxis(chart, 'bottom');
        const yAxis = findAxis(chart, 'left');

        // Positive x and negative y: a zero-based split would call this 'bottom-right', the pivot puts it top-left.
        await rightClick({ canvasX: x + xAxis.scale.convert(10), canvasY: y + yAxis.scale.convert(-10) });

        const params = getItems.mock.calls[0][0];
        expect(params.coordinates.x.value).toBeGreaterThan(0);
        expect(params.coordinates.y.value).toBeLessThan(0);
        expect(params.region).toBe('top-left');
    });

    it('enriches the series-node and series-area entries in allShowOnParams', async () => {
        const getItems = vi.fn((_params: any) => []);
        await prepareChart({ enabled: true, getItems });

        await rightClick(markerPoint('top-right'));

        const params = getItems.mock.calls[0][0];
        const node = params.allShowOnParams.find((p: any) => p.showOn === 'series-node');
        const area = params.allShowOnParams.find((p: any) => p.showOn === 'series-area');
        expect(node).toBeDefined();
        expect(area).toBeDefined();
        expect(node.region).toBe('top-right');
        expect(node.region).toBe(params.region);
        expect(area.region).toBe('top-right');
    });

    it('leaves an overlapping series-area scope without a region when an axis label takes the click', async () => {
        const getItems = vi.fn((_params: any) => []);
        // Only crossing-placed labels put an axis hit target inside the series area.
        await prepareChart({ enabled: true, getItems }, { axisPlacement: { label: 'crossing' } });

        const { x, y, width } = deproxy(chart).seriesRect!;
        const yAxis = findAxis(chart, 'left');
        await rightClick({ canvasX: x + width * 0.3, canvasY: y + yAxis.scale.convert(PIVOT.y) });

        const params = getItems.mock.calls[0][0];
        expect(params.showOn).toBe('axis');
        // An axis click reports no coordinates, so the region behind it cannot be derived.
        expect(params.coordinates).toBeUndefined();
        const area = params.allShowOnParams.find((p: any) => p.showOn === 'series-area');
        expect(area).toBeDefined();
        expect('region' in area).toBe(true);
        expect(area.region).toBeUndefined();
    });

    it('leaves a click outside the series area without a region', async () => {
        const getItems = vi.fn((_params: any) => []);
        await prepareChart({ enabled: true, getItems });

        await rightClick({ canvasX: 1, canvasY: 1 });

        expect(getItems).toHaveBeenCalledTimes(1);
        const params = getItems.mock.calls[0][0];
        expect(params.showOn).toBe('always');
        expect('region' in params).toBe(false);
    });

    it('falls back to items when the composed getItems returns undefined', async () => {
        const getItems = vi.fn((_params: any) => undefined);
        await prepareChart({ enabled: true, getItems, items: ['download'] });

        await rightClick(seriesAreaPoint('top-right'));

        expect(getItems).toHaveBeenCalledTimes(1);
        expect(getItems.mock.results[0].value).toBeUndefined();
        expect(document.body.getElementsByClassName(DEFAULT_CONTEXT_MENU_CLASS)).toMatchSnapshot();
    });
});

// The stock Opal theme, rather than the test theme, since its series-level `fill` must not outrank the regions.
describe('Quadrant Preset stock Opal theme', () => {
    setupMockConsole();
    const ctx = setupMockCanvas();
    let chart: AgChartInstance | undefined;

    afterEach(() => {
        chart?.destroy();
        chart = undefined;
    });

    // Only the first case fails without the fix. The others guard what must stay: bubble sets no fill of its own, and
    // a theme override of the user's must still apply to every region, unlike the theme's own.
    const USER_OVERRIDES: AgChartTheme = {
        baseTheme: 'ag-opal',
        overrides: { scatter: { series: { fill: 'crimson', stroke: 'black' } } },
    };

    const CASES: [string, AgQuadrantChartOptions, AgChartTheme | AgChartThemeName][] = [
        ['scatter', NUMERIC, 'ag-opal'],
        ['scatter (dark)', NUMERIC, 'ag-opal-dark'],
        ['bubble', BUBBLE_SIZED_NUMERIC, 'ag-opal'],
        ['scatter with user theme overrides', NUMERIC, USER_OVERRIDES],
    ];

    it.each(CASES)('draws %s markers', async (_name, options, theme) => {
        const opalOptions = prepareEnterpriseTestOptions({ ...options });
        opalOptions.theme = theme;

        chart = AgCharts.createQuadrantChart(opalOptions);
        await compareImageSnapshot(chart, ctx);
    });
});
