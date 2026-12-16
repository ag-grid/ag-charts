import { afterEach, describe, expect, it } from 'vitest';

import {
    type AgChartOptions,
    AgCharts,
    type AgPolarChartOptions,
    type AgRadialColumnSeriesOptions,
    type AgRadialSeriesItemStylerParams,
    type AgRadialSeriesStyle,
    type AgRadialSeriesStylerParams,
} from 'ag-charts-community';
import {
    BIG,
    type ChartOrProxy,
    IMAGE_SNAPSHOT_DEFAULTS,
    MIN_UNHIGHLIGHT_DELAY,
    type MockRadialColumnStyler,
    type SceneFrameInvariant,
    type SceneGeometrySample,
    type SceneNodeExpectation,
    compareImageSnapshot,
    createSceneGeometrySampler,
    deproxy,
    describeSeriesConformance,
    expectAnimatedEndpointsMatchStatic,
    expectMonotonic,
    expectPixelIdenticalAcrossMagnitude,
    expectProgresses,
    expectSceneTrajectory,
    expectWarningsCalls,
    getSeriesContextNodeData,
    getSeriesOptions,
    getSeriesSelectionNodes,
    hoverAction,
    magnitudePair,
    newFreezableMock,
    setupMockCanvas,
    setupMockConsole,
    spyOnAnimationFrames,
    spyOnAnimationManager,
    stripAxes,
    testLegendItemName,
    waitForChartStability,
    withUndocumentedOptions,
} from 'ag-charts-community-test';
import { type Sector, type Shape } from 'ag-charts-core';

import { ENTERPRISE_SERIES_FIXTURES } from '../../test/conformance/enterpriseSeriesFixtures';
import { destroyChart } from '../../test/enterpriseSeriesAccessors';
import {
    DEFAULT_DISABLED_SHADOW,
    SHADOW,
    collectShapes,
    createEnterpriseChart,
    prepareEnterpriseTestOptions,
    renderEnterpriseChartImage,
    shadowedShapes,
} from '../../test/utils';
import type { RadialColumnNodeDatum } from './radialColumnSeriesBase';

describe('RadialColumnSeries', () => {
    setupMockConsole();
    let chart: ChartOrProxy<any>;
    const ctx = setupMockCanvas();

    afterEach(() => {
        chart = destroyChart(chart);
    });

    const EXAMPLE_OPTIONS: AgChartOptions = {
        title: {
            text: `Night & Gale Inc revenue by product category`,
        },
        subtitle: {
            text: 'in million U.S. dollars',
        },
        data: [
            { quarter: `Q1'22`, 'Mountain air': 4.35, 'Polar winds': 2.14, 'Donut holes': 3.91 },
            { quarter: `Q2'22`, 'Mountain air': 4.28, 'Polar winds': 3.13, 'Donut holes': 3.04 },
            { quarter: `Q3'22`, 'Mountain air': 4.14, 'Polar winds': 3.34, 'Donut holes': 3.18 },
            { quarter: `Q4'22`, 'Mountain air': 3.48, 'Polar winds': 3.56, 'Donut holes': 3.61 },
            { quarter: `Q1'23`, 'Mountain air': 3.35, 'Polar winds': 3.14, 'Donut holes': 3.91 },
            { quarter: `Q2'23`, 'Mountain air': 3.28, 'Polar winds': 3.13, 'Donut holes': 3.54 },
            { quarter: `Q3'23`, 'Mountain air': 3.14, 'Polar winds': 2.84, 'Donut holes': 3.18 },
            { quarter: `Q4'23`, 'Mountain air': 2.48, 'Polar winds': 2.46, 'Donut holes': 3.21 },
        ],
        series: [
            {
                type: 'radial-column',
                angleKey: 'quarter',
                radiusKey: 'Mountain air',
            },
            {
                type: 'radial-column',
                angleKey: 'quarter',
                radiusKey: 'Polar winds',
            },
            {
                type: 'radial-column',
                angleKey: 'quarter',
                radiusKey: 'Donut holes',
            },
        ],
    };

    const compare = async () => {
        await compareImageSnapshot(chart, ctx);
    };

    it(`should render radial column chart as expected`, async () => {
        const options: AgChartOptions = { ...EXAMPLE_OPTIONS };
        chart = await createEnterpriseChart(options);
        await compare();
    });

    it(`should render radial column chart as expected with reversed axes`, async () => {
        const options: AgChartOptions = {
            ...EXAMPLE_OPTIONS,
            axes: {
                angle: {
                    type: 'angle-category',
                    reverse: true,
                },
                radius: {
                    type: 'radius-number',
                    reverse: true,
                },
            },
        };
        chart = await createEnterpriseChart(options);
        await compare();
    });

    it(`should render stacked radial column as expected`, async () => {
        const options: AgChartOptions = {
            ...EXAMPLE_OPTIONS,
            series: EXAMPLE_OPTIONS.series?.map((series) => {
                return {
                    ...series,
                    stacked: true,
                };
            }),
        };
        chart = await createEnterpriseChart(options);
        await compare();
    });

    it(`should render stacked radial column with per-series data as expected`, async () => {
        const { data, series, ...exampleOptions } = EXAMPLE_OPTIONS;
        const options: AgChartOptions = {
            ...exampleOptions,
            series: series?.map((s) => {
                return {
                    ...s,
                    stacked: true,
                    data: [...(data ?? [])],
                };
            }),
        };
        chart = await createEnterpriseChart(options);
        await compare();
    });

    it(`should render stacked radial column as expected with reversed axes`, async () => {
        const options: AgChartOptions = {
            ...EXAMPLE_OPTIONS,
            series: EXAMPLE_OPTIONS.series?.map((series) => {
                return {
                    ...series,
                    stacked: true,
                };
            }),
            axes: {
                angle: {
                    type: 'angle-category',
                    reverse: true,
                },
                radius: {
                    type: 'radius-number',
                    reverse: true,
                },
            },
        };
        chart = await createEnterpriseChart(options);
        await compare();
    });

    it(`should render normalized radial column as expected`, async () => {
        const options: AgChartOptions = {
            ...EXAMPLE_OPTIONS,
            series: EXAMPLE_OPTIONS.series?.map((series) => {
                return {
                    ...series,
                    stacked: true,
                    normalizedTo: 100,
                };
            }),
        };
        chart = await createEnterpriseChart(options);
        await compare();
    });

    it(`should render normalized radial column as expected with reversed axes`, async () => {
        const options: AgChartOptions = {
            ...EXAMPLE_OPTIONS,
            series: EXAMPLE_OPTIONS.series?.map((series) => {
                return {
                    ...series,
                    stacked: true,
                    normalizedTo: 100,
                };
            }),
            axes: {
                angle: {
                    type: 'angle-category',
                    reverse: true,
                },
                radius: {
                    type: 'radius-number',
                    reverse: true,
                },
            },
        };
        chart = await createEnterpriseChart(options);
        await compare();
    });

    it('should render radial column chart with all negative values', async () => {
        const options: AgChartOptions = {
            data: [
                { category: 'A', value: -10 },
                { category: 'B', value: -15 },
                { category: 'C', value: -8 },
                { category: 'D', value: -12 },
            ],
            series: [
                {
                    type: 'radial-column',
                    angleKey: 'category',
                    radiusKey: 'value',
                },
            ],
        };
        chart = await createEnterpriseChart(options);
        await compare();
    });

    it('should render radial column chart with all negative values and reversed axes', async () => {
        const options: AgChartOptions = {
            data: [
                { category: 'A', value: -10 },
                { category: 'B', value: -15 },
                { category: 'C', value: -8 },
                { category: 'D', value: -12 },
            ],
            series: [
                {
                    type: 'radial-column',
                    angleKey: 'category',
                    radiusKey: 'value',
                },
            ],
            axes: {
                angle: {
                    type: 'angle-category',
                    reverse: true,
                },
                radius: {
                    type: 'radius-number',
                    reverse: true,
                },
            },
        };
        chart = await createEnterpriseChart(options);
        await compare();
    });

    it('should render stacked radial column chart with corner clipping', async () => {
        const options: AgChartOptions = {
            data: [
                { quarter: 'Q1', software: 4.35, hardware: 2.14 },
                { quarter: 'Q2', software: 4.28, hardware: 3.13 },
                { quarter: 'Q3', software: 4.14, hardware: 3.34 },
                { quarter: 'Q4', software: 3.48, hardware: 3.56 },
                { quarter: 'Q5', software: 3.35, hardware: 3.14 },
            ],
            series: [
                {
                    type: 'radial-column',
                    angleKey: 'quarter',
                    radiusKey: 'software',
                    radiusName: 'Software',
                    stackGroup: 'stack',
                },
                {
                    type: 'radial-column',
                    angleKey: 'quarter',
                    radiusKey: 'hardware',
                    radiusName: 'Hardware',
                    stackGroup: 'stack',
                },
            ],
            axes: {
                angle: {
                    type: 'angle-category',
                },
                radius: {
                    type: 'radius-number',
                    nice: false,
                },
            },
        };
        chart = await createEnterpriseChart(options);
        await compare();
    });

    // A stack that straddles the baseline: alternating positive/negative quarters, stacked.
    it('should render stacked radial column chart with mixed-sign data', async () => {
        const options: AgChartOptions = {
            data: [
                { quarter: `Q1'22`, software: 4.35, hardware: 2.14 },
                { quarter: `Q2'22`, software: -4.28, hardware: -3.13 },
                { quarter: `Q3'22`, software: 4.14, hardware: 3.34 },
                { quarter: `Q4'22`, software: -3.48, hardware: -3.56 },
                { quarter: `Q1'23`, software: 3.35, hardware: 3.14 },
            ],
            series: [
                {
                    type: 'radial-column',
                    angleKey: 'quarter',
                    radiusKey: 'software',
                    radiusName: 'Software',
                    stackGroup: 'stack',
                },
                {
                    type: 'radial-column',
                    angleKey: 'quarter',
                    radiusKey: 'hardware',
                    radiusName: 'Hardware',
                    stackGroup: 'stack',
                },
            ],
            axes: {
                angle: { type: 'angle-category' },
                radius: { type: 'radius-number', nice: false },
            },
        };
        chart = await createEnterpriseChart(options);
        await compare();
    });

    it('should render single datum radial column with label positioned at top center', async () => {
        const options: AgChartOptions = {
            data: [{ quarter: `Q1'22`, revenue: 4.35 }],
            series: [
                {
                    type: 'radial-column',
                    angleKey: 'quarter',
                    radiusKey: 'revenue',
                    label: {
                        enabled: true,
                    },
                },
            ],
        };
        chart = await createEnterpriseChart(options);
        await compare();
    });

    describe('item styler stroke', () => {
        const styledItems = async (type: 'radial-column' | 'radial-bar', stroked: object) => {
            chart = await createEnterpriseChart({
                data: EXAMPLE_OPTIONS.data,
                animation: { enabled: false },
                series: [
                    {
                        type,
                        angleKey: 'quarter',
                        radiusKey: 'Mountain air',
                        lineDash: 'dash',
                        itemStyler: ({ datum }: { datum: { quarter: string } }) =>
                            datum.quarter === `Q2'22` ? stroked : {},
                    },
                ],
            } as AgChartOptions);
            return getSeriesSelectionNodes<Shape>(chart, 'itemSelection');
        };

        it.each(['radial-column', 'radial-bar'] as const)(
            '%s: a stroke-only item styler gets the themed strokeWidth',
            async (type) => {
                const [plain, stroked] = await styledItems(type, { stroke: 'red' });
                expect(plain.strokeWidth).toBe(0);
                expect(stroked.strokeWidth).toBe(1);
                expect(stroked.lineDash).toEqual([3, 2]);
            }
        );

        it.each(['radial-column', 'radial-bar'] as const)(
            '%s: an item styler strokeWidth rescales a named lineDash',
            async (type) => {
                const [, widened] = await styledItems(type, { stroke: 'red', strokeWidth: 4 });
                expect(widened.strokeWidth).toBe(4);
                expect(widened.lineDash).toEqual([12, 8]);
            }
        );
    });

    describe('cornerRadius', () => {
        type StackKey = 'software' | 'hardware' | 'services';
        type CategoryDatum = { category: string; value: number };

        const STACK_DATA = [
            { quarter: 'Q1', software: 4.35, hardware: 2.14, services: 0.15 },
            { quarter: 'Q2', software: 4.28, hardware: 3.13, services: null },
            { quarter: 'Q3', software: 4.14, hardware: 3.34, services: 1.2 },
            { quarter: 'Q4', software: 3.48, hardware: 0.1, services: 0 },
            { quarter: 'Q5', software: 3.35, hardware: 3.14, services: 2.1 },
        ];
        const stackSeries = ({
            hidden,
            ...overrides
        }: Partial<AgRadialColumnSeriesOptions> & { hidden?: StackKey } = {}) =>
            (['software', 'hardware', 'services'] as const).map((radiusKey): AgRadialColumnSeriesOptions => ({
                type: 'radial-column',
                angleKey: 'quarter',
                radiusKey,
                stacked: true,
                cornerRadius: 12,
                visible: radiusKey !== hidden,
                ...overrides,
            }));
        const roundedExampleSeries = (EXAMPLE_OPTIONS.series as AgRadialColumnSeriesOptions[]).map((series) => ({
            ...series,
            cornerRadius: 12,
        }));
        const MIXED_SIGN_DATA = [
            { category: 'A', value: -10, other: 4 },
            { category: 'B', value: 15, other: -6 },
            { category: 'C', value: -8, other: -3 },
            { category: 'D', value: 12, other: 5 },
            { category: 'E', value: 6, other: -2 },
        ];
        const singleSeries = (radiusKey: string, cornerRadius = 12): AgRadialColumnSeriesOptions => ({
            type: 'radial-column',
            angleKey: 'category',
            radiusKey,
            cornerRadius,
        });
        const POLYGON_AXES: AgPolarChartOptions['axes'] = {
            angle: { type: 'angle-category' },
            radius: { type: 'radius-number', shape: 'polygon' },
        };
        const REVERSED_RADIUS_AXES: AgPolarChartOptions['axes'] = {
            angle: { type: 'angle-category' },
            radius: { type: 'radius-number', reverse: true },
        };
        const WIDE_OUTLINED_COLUMN = {
            columnWidthRatio: 1,
            maxColumnWidthRatio: 1,
            fillOpacity: 0.5,
            stroke: 'black',
            strokeWidth: 1,
        };

        it('should render grouped positive values', async () => {
            chart = await createEnterpriseChart({ ...EXAMPLE_OPTIONS, series: roundedExampleSeries });
            await compare();
        });

        it('should render grouped positive values on a polygon radius axis', async () => {
            chart = await createEnterpriseChart({
                ...EXAMPLE_OPTIONS,
                series: roundedExampleSeries,
                axes: POLYGON_AXES,
            });
            await compare();
        });

        it('should render mixed-sign values', async () => {
            chart = await createEnterpriseChart({ data: MIXED_SIGN_DATA, series: [singleSeries('value')] });
            await compare();
        });

        it('should render mixed-sign values on a polygon radius axis', async () => {
            chart = await createEnterpriseChart({
                data: MIXED_SIGN_DATA,
                series: [singleSeries('value')],
                axes: POLYGON_AXES,
            });
            await compare();
        });

        it('should render mixed-sign values with a reversed radius axis', async () => {
            chart = await createEnterpriseChart({
                data: MIXED_SIGN_DATA,
                series: [singleSeries('value')],
                axes: REVERSED_RADIUS_AXES,
            });
            await compare();
        });

        it('should render all negative values ending on the inner circle', async () => {
            chart = await createEnterpriseChart({
                data: [
                    { category: 'A', value: -10 },
                    { category: 'B', value: -15 },
                    { category: 'C', value: -8 },
                    { category: 'D', value: -12 },
                    { category: 'E', value: -6 },
                ],
                series: [singleSeries('value')],
            });
            await compare();
        });

        it('should render stacked series with thin, null and zero top segments', async () => {
            chart = await createEnterpriseChart({
                data: STACK_DATA,
                series: stackSeries(),
                axes: { radius: { type: 'radius-number', nice: false } },
            });
            await compare();
        });

        it('should render stacked series with the top series hidden', async () => {
            chart = await createEnterpriseChart({ data: STACK_DATA, series: stackSeries({ hidden: 'services' }) });
            await compare();
        });

        it('should render stroked mixed-sign stacked series', async () => {
            chart = await createEnterpriseChart({
                data: MIXED_SIGN_DATA,
                series: [
                    {
                        type: 'radial-column',
                        angleKey: 'category',
                        radiusKey: 'value',
                        stacked: true,
                        cornerRadius: 6,
                        strokeWidth: 6,
                    },
                    {
                        type: 'radial-column',
                        angleKey: 'category',
                        radiusKey: 'other',
                        stacked: true,
                        cornerRadius: 6,
                        strokeWidth: 1,
                    },
                ],
            });
            await compare();
        });

        it('should render two stack groups', async () => {
            chart = await createEnterpriseChart({
                data: STACK_DATA,
                series: [
                    {
                        type: 'radial-column',
                        angleKey: 'quarter',
                        radiusKey: 'software',
                        stackGroup: 'a',
                        cornerRadius: 12,
                    },
                    {
                        type: 'radial-column',
                        angleKey: 'quarter',
                        radiusKey: 'hardware',
                        stackGroup: 'b',
                        cornerRadius: 12,
                    },
                    {
                        type: 'radial-column',
                        angleKey: 'quarter',
                        radiusKey: 'services',
                        stackGroup: 'b',
                        cornerRadius: 12,
                    },
                ],
            });
            await compare();
        });

        it('should render normalised stacks', async () => {
            chart = await createEnterpriseChart({ data: STACK_DATA, series: stackSeries({ normalizedTo: 100 }) });
            await compare();
        });

        it('should render wide stacked columns clipped by the outer circle', async () => {
            chart = await createEnterpriseChart({
                data: STACK_DATA.slice(0, 3),
                series: stackSeries({ cornerRadius: 30 }),
                axes: { radius: { type: 'radius-number', nice: false } },
            });
            await compare();
        });

        it('should render wide columns on a high inner radius ratio', async () => {
            chart = await createEnterpriseChart({
                data: [
                    { category: 'A', value: 40 },
                    { category: 'B', value: 8 },
                    { category: 'C', value: 30 },
                    { category: 'D', value: 8 },
                    { category: 'E', value: 40 },
                ],
                series: [
                    {
                        ...singleSeries('value'),
                        ...WIDE_OUTLINED_COLUMN,
                        itemStyler: ({ datum }: { datum: CategoryDatum }) => ({
                            cornerRadius: datum.value > 35 ? 80 : 12,
                        }),
                    },
                ],
                axes: { radius: { type: 'radius-number', innerRadiusRatio: 0.9, max: 10 } },
            });
            await compare();
        });

        it('should render wide inward columns on a high inner radius ratio', async () => {
            chart = await createEnterpriseChart({
                data: [
                    { category: 'A', value: -10 },
                    { category: 'B', value: -4 },
                    { category: 'C', value: -10 },
                    { category: 'D', value: -7 },
                    { category: 'E', value: -10 },
                ],
                series: [{ ...singleSeries('value', 40), ...WIDE_OUTLINED_COLUMN }],
                axes: { radius: { type: 'radius-number', innerRadiusRatio: 0.9, min: -10, max: 0 } },
            });
            await compare();
        });

        it('should render short, wide columns at the outer circle with square corners', async () => {
            chart = await createEnterpriseChart({
                data: [
                    { category: 'A', value: -1 },
                    { category: 'B', value: -2 },
                    { category: 'C', value: -4 },
                ],
                series: [{ ...singleSeries('value', 0), ...WIDE_OUTLINED_COLUMN }],
                axes: { radius: { type: 'radius-number', min: -10, max: 0 } },
            });
            await compare();
        });

        it('should render short, wide columns at the outer circle with rounded corners', async () => {
            chart = await createEnterpriseChart({
                data: [
                    { category: 'A', value: -1 },
                    { category: 'B', value: -2 },
                    { category: 'C', value: -4 },
                ],
                series: [{ ...singleSeries('value', 30), ...WIDE_OUTLINED_COLUMN }],
                axes: { radius: { type: 'radius-number', min: -10, max: 0 } },
            });
            await compare();
        });

        it('should render a radius axis maximum below the data', async () => {
            chart = await createEnterpriseChart({
                data: STACK_DATA,
                series: stackSeries(),
                axes: { radius: { type: 'radius-number', max: 6 } },
            });
            await compare();
        });

        it('should render per-item cornerRadius from itemStyler and styler', async () => {
            chart = await createEnterpriseChart({
                data: STACK_DATA,
                series: [
                    {
                        type: 'radial-column',
                        angleKey: 'quarter',
                        radiusKey: 'software',
                        itemStyler: ({ datum }: { datum: (typeof STACK_DATA)[number] }) => ({
                            cornerRadius: datum.quarter === 'Q1' ? 0 : 25,
                        }),
                    },
                    {
                        type: 'radial-column',
                        angleKey: 'quarter',
                        radiusKey: 'hardware',
                        styler: () => ({ cornerRadius: 6 }),
                    },
                ],
            });
            await compare();
        });
        describe('initial animation', () => {
            const animate = spyOnAnimationManager();

            it('should round each column as it grows from zero', async () => {
                animate(1200, 0.5);
                const options: AgChartOptions = {
                    data: MIXED_SIGN_DATA,
                    series: [
                        { ...singleSeries('value'), stacked: true },
                        { ...singleSeries('other'), stacked: true },
                    ],
                };
                prepareEnterpriseTestOptions(options);
                chart = AgCharts.create(options);
                await waitForChartStability(chart);
                await compare();
            });
        });
    });

    // Bespoke: these tests reuse their prepared options in `update` or the endpoint check.
    // Only the empty→ready reveal animates (columns grow radially from a shared baseline); data updates, adds and removes fall through to PolarSeries.animateWaitingUpdateReady and snap with no tween.
    describe('animation -test page actions', () => {
        const frames = spyOnAnimationFrames();

        type Row = { quarter: string; air: number; winds: number };
        const RC_DATA: Row[] = [
            { quarter: `Q1'22`, air: 4.35, winds: 2.14 },
            { quarter: `Q2'22`, air: 4.28, winds: 3.13 },
            { quarter: `Q3'22`, air: 4.14, winds: 3.34 },
            { quarter: `Q4'22`, air: 3.48, winds: 3.56 },
        ];
        // Pinned radius axis keeps scaling fixed across data mutations, so only the marks move.
        const radialOptions = (data: Row[] = RC_DATA): AgPolarChartOptions => ({
            data: [...data],
            series: [
                { type: 'radial-column', angleKey: 'quarter', radiusKey: 'air', radiusName: 'Air' },
                { type: 'radial-column', angleKey: 'quarter', radiusKey: 'winds', radiusName: 'Winds' },
            ],
            axes: {
                angle: { type: 'angle-category' },
                radius: { type: 'radius-number', min: 0, max: 10, nice: false },
            },
            legend: { enabled: true },
        });
        const preparedOptions = (data?: Row[]) =>
            prepareEnterpriseTestOptions<AgPolarChartOptions>(radialOptions(data));
        const grow = (data: Row[]) => data.map((d) => ({ ...d, air: d.air * 1.8 }));

        const pathEntries = (sample: SceneGeometrySample) =>
            [...sample].filter(([key]) => /^series\[\d+\]\/path\[/.test(key));
        const pathCount = (sample: SceneGeometrySample) => pathEntries(sample).length;

        // Farthest AABB corner from the polar centre: unlike a single bbox dimension, this rises monotonically with a column's radial extent regardless of its angle.
        const outerExtent = (sample: SceneGeometrySample, key: string): number | undefined => {
            const v = sample.get(key);
            if (v == null) return undefined;
            const { x, y, width, height } = v;
            if (![x, y, width, height].every((n) => Number.isFinite(n))) return undefined;
            return Math.hypot(Math.max(Math.abs(x), Math.abs(x + width)), Math.max(Math.abs(y), Math.abs(y + height)));
        };
        const extents = (trajectory: SceneGeometrySample[], key: string): number[] =>
            trajectory.map((f) => outerExtent(f, key)).filter((v): v is number => v != null);

        const labelFadeIn: Record<string, SceneNodeExpectation> = {
            'series[0]/labels/text[*]': {
                opacity: { during: 'trailing', expect: ['increases', 'bounded'] },
                x: 'any',
                y: 'any',
            },
            'series[1]/labels/text[*]': {
                opacity: { during: 'trailing', expect: ['increases', 'bounded'] },
                x: 'any',
                y: 'any',
            },
        };
        // Guards the fade-in specs above against passing vacuously if labels snapped straight to full opacity.
        const expectLabelsStartHidden = (trajectory: SceneGeometrySample[]) => {
            const hidden = [...trajectory[0]].filter(([key]) => /^series\[\d+\]\/labels\/text\[.+\]$/.test(key));
            expect(hidden.length, 'label nodes at frame 0').toBeGreaterThan(0);
            for (const [key, props] of hidden) {
                expect(props.opacity, `${key} opacity at frame 0`).toBeLessThanOrEqual(0.01);
            }
        };
        // Columns are matched `any`: a narrow rotated column path legitimately leaves some x-stations NaN, which the whole-scene constancy check would otherwise reject.
        const expectMarksSnapped = (trajectory: SceneGeometrySample[]) => {
            expectSceneTrajectory(trajectory, { 'series[0]/path[*]': 'any', 'series[1]/path[*]': 'any' });
            for (const [key] of pathEntries(trajectory[0])) {
                const extent = extents(trajectory, key);
                expect(Math.max(...extent) - Math.min(...extent), `${key} radial extent must not move`).toBeLessThan(1);
            }
        };

        it('initial load: every column grows radially from a shared baseline while labels fade in', async () => {
            const proxy = await createEnterpriseChart(radialOptions());
            chart = deproxy(proxy);
            const sampleScene = createSceneGeometrySampler(proxy);
            const trajectory = await frames.captureAnimationFrames(proxy, sampleScene);
            await frames.runToEnd(proxy);
            const pathKeys = pathEntries(sampleScene()).map(([key]) => key);
            expect(pathKeys).toHaveLength(8);

            const baselines = pathKeys.map((key) => extents(trajectory, key)[0]);
            const finals = pathKeys.map((key) => extents(trajectory, key).at(-1)!);
            const baseline = baselines[0];
            for (const [i, value] of baselines.entries()) {
                expect(value, `${pathKeys[i]} baseline`).toBeCloseTo(baseline, 0);
            }
            expect(Math.max(...finals) - Math.min(...finals), 'targets are distinct').toBeGreaterThan(15);

            // All columns advance by one shared growth fraction on every frame — the desync detector.
            const columnsGrowInSync: SceneFrameInvariant = {
                name: 'all columns share one radial growth fraction',
                check: (frame) => {
                    const fractions: number[] = [];
                    for (const key of pathKeys) {
                        const current = outerExtent(frame, key);
                        const target = extents(trajectory, key).at(-1)!;
                        if (current == null || target - baseline < 20) continue;
                        fractions.push((current - baseline) / (target - baseline));
                    }
                    if (fractions.length < 2) return undefined;
                    const spread = Math.max(...fractions) - Math.min(...fractions);
                    return spread > 0.1 ? `growth fractions desynced by ${spread.toFixed(3)}` : undefined;
                },
            };

            expectSceneTrajectory(
                trajectory,
                { 'series[0]/path[*]': 'any', 'series[1]/path[*]': 'any', ...labelFadeIn },
                { frameInvariants: [columnsGrowInSync] }
            );
            expectLabelsStartHidden(trajectory);

            for (const key of pathKeys) {
                const extent = extents(trajectory, key);
                expect(extent[0], `${key} baseline`).toBeCloseTo(baseline, 0);
                expectMonotonic(extent, 'increasing');
                expectProgresses(extent);
                expect(extent.at(-1)! - extent[0], `${key} radial growth`).toBeGreaterThan(5);
            }
        });

        it('update data: value changes snap into place without a tween', async () => {
            const options = preparedOptions();
            const proxy = AgCharts.create(options);
            chart = deproxy(proxy);
            const sampleScene = createSceneGeometrySampler(proxy);
            const { before, trajectory, after } = await frames.captureSnap(proxy, sampleScene, () =>
                proxy.update({ ...options, data: grow(RC_DATA) })
            );

            const key = `series[0]/path[Q1'22]`;
            // Anti-vacuity: confirm the update genuinely moved the column before asserting it snapped.
            expect(outerExtent(after, key)! - outerExtent(before, key)!, 'air column grew').toBeGreaterThan(20);
            expect(
                Math.abs(outerExtent(trajectory[0], key)! - outerExtent(after, key)!),
                'snapped at frame 0'
            ).toBeLessThan(1);
            expectMarksSnapped(trajectory);
        });

        it('add data: new columns appear fully formed without animating in', async () => {
            const options = preparedOptions();
            const proxy = AgCharts.create({ ...options, data: RC_DATA.slice(0, 3) });
            chart = deproxy(proxy);
            const sampleScene = createSceneGeometrySampler(proxy);
            const { before, trajectory, after } = await frames.captureSnap(proxy, sampleScene, () =>
                proxy.update({ ...options, data: RC_DATA })
            );
            expect(pathCount(before)).toBe(6);

            expect(pathCount(after), 'two columns added').toBe(8);
            expect(pathCount(trajectory[0]), 'added columns present from frame 0').toBe(8);
            // A >170px floor rejects a stuck-collapsed entrant (which would sit at the ~148px reveal baseline) while every real column (>=187px here) clears it.
            for (const key of [`series[0]/path[Q4'22]`, `series[1]/path[Q4'22]`]) {
                expect(outerExtent(after, key)!, `${key} entrant at full size`).toBeGreaterThan(170);
                expect(
                    Math.abs(outerExtent(trajectory[0], key)! - outerExtent(after, key)!),
                    `${key} snapped at frame 0`
                ).toBeLessThan(1);
            }
            expectMarksSnapped(trajectory);
        });

        it('remove data: dropped columns disappear without collapsing', async () => {
            const options = preparedOptions();
            const proxy = AgCharts.create(options);
            chart = deproxy(proxy);
            const sampleScene = createSceneGeometrySampler(proxy);
            const { before, trajectory, after } = await frames.captureSnap(proxy, sampleScene, () =>
                proxy.update({ ...options, data: RC_DATA.slice(0, 3) })
            );
            expect(pathCount(before)).toBe(8);

            expect(pathCount(after), 'two columns removed').toBe(6);
            expect(pathCount(trajectory[0]), 'dropped columns gone from frame 0').toBe(6);
            expectMarksSnapped(trajectory);
        });

        it('sanity: update-data endpoints match static renders', async () => {
            const before = preparedOptions();
            const proxy = AgCharts.create(before);
            chart = deproxy(proxy);
            await expectAnimatedEndpointsMatchStatic(frames, () => ctx.snapshot(), proxy, before, {
                ...before,
                data: grow(RC_DATA),
            });
        });

        it('sanity: add-data endpoints match static renders', async () => {
            const before: AgPolarChartOptions = { ...preparedOptions(), data: RC_DATA.slice(0, 3) };
            const proxy = AgCharts.create(before);
            chart = deproxy(proxy);
            await expectAnimatedEndpointsMatchStatic(frames, () => ctx.snapshot(), proxy, before, {
                ...before,
                data: [...RC_DATA],
            });
        });

        it('sanity: remove-data endpoints match static renders', async () => {
            const before = preparedOptions();
            const proxy = AgCharts.create(before);
            chart = deproxy(proxy);
            await expectAnimatedEndpointsMatchStatic(frames, () => ctx.snapshot(), proxy, before, {
                ...before,
                data: RC_DATA.slice(0, 3),
            });
        });

        const stackedOptions = (data: Row[] = RC_DATA): AgPolarChartOptions => ({
            ...preparedOptions(data),
            series: (preparedOptions(data).series ?? []).flatMap((s) =>
                s.type === 'radial-column' ? [{ ...s, stackGroup: 'stack' }] : []
            ),
        });
        const signedAxes: AgPolarChartOptions['axes'] = {
            angle: { type: 'angle-category' },
            radius: { type: 'radius-number', min: -10, max: 10, nice: false },
        };
        const signedOptions = (data: Row[]): AgPolarChartOptions => ({ ...preparedOptions(data), axes: signedAxes });
        const reversedRadiusOptions = (data: Row[] = RC_DATA): AgPolarChartOptions => ({
            ...preparedOptions(data),
            axes: {
                angle: { type: 'angle-category' },
                radius: { type: 'radius-number', min: 0, max: 10, nice: false, reverse: true },
            },
        });
        const negativeData = RC_DATA.map((d) => ({ ...d, air: -d.air, winds: -d.winds }));

        // Toggling stackGroup rebuilds the series' node set, re-running the empty→ready reveal rather than snapping.
        it('toggle stacked: stacked columns reveal-grow from a shared baseline', async () => {
            const proxy = await createEnterpriseChart(radialOptions());
            chart = deproxy(proxy);
            const sampleScene = createSceneGeometrySampler(proxy);
            await frames.runToEnd(proxy);

            await proxy.update(stackedOptions());
            const trajectory = await frames.captureAnimationFrames(proxy, sampleScene);
            await frames.runToEnd(proxy);
            const after = sampleScene();

            const stackedKeys = pathEntries(after)
                .map(([key]) => key)
                .filter((key) => extents(trajectory, key).length === trajectory.length);
            expect(stackedKeys.length, 'stacked columns present across all frames').toBe(8);
            const baselines = stackedKeys.map((key) => extents(trajectory, key)[0]);
            const finals = stackedKeys.map((key) => extents(trajectory, key).at(-1)!);
            // Anti-vacuity: a snap would show frame 0 already spread across the (distinct) targets.
            for (const [i, value] of baselines.entries()) {
                expect(value, `${stackedKeys[i]} baseline`).toBeCloseTo(baselines[0], 0);
            }
            expect(Math.max(...finals) - Math.min(...finals), 'stacked targets are distinct').toBeGreaterThan(15);
            for (const key of stackedKeys) {
                const extent = extents(trajectory, key);
                expectMonotonic(extent, 'increasing');
                expectProgresses(extent);
                expect(extent.at(-1)! - extent[0], `${key} reveal growth`).toBeGreaterThan(15);
            }
        });

        it('toggle stacked: endpoints match static renders', async () => {
            const before = preparedOptions();
            const proxy = AgCharts.create(before);
            chart = deproxy(proxy);
            await expectAnimatedEndpointsMatchStatic(frames, () => ctx.snapshot(), proxy, before, stackedOptions());
        });

        it('flip data sign: columns move across the baseline and snap', async () => {
            const proxy = await createEnterpriseChart({ ...radialOptions(RC_DATA), axes: signedAxes });
            chart = deproxy(proxy);
            const sampleScene = createSceneGeometrySampler(proxy);
            const {
                before: beforeSample,
                trajectory,
                after,
            } = await frames.captureSnap(proxy, sampleScene, () => proxy.update(signedOptions(negativeData)));

            const key = `series[0]/path[Q1'22]`;
            expect(
                Math.abs(outerExtent(after, key)! - outerExtent(beforeSample, key)!),
                'sign flip moved the column'
            ).toBeGreaterThan(15);
            expectMarksSnapped(trajectory);
        });

        it('flip data sign: endpoints match static renders', async () => {
            const before = signedOptions(RC_DATA);
            const proxy = AgCharts.create(before);
            chart = deproxy(proxy);
            await expectAnimatedEndpointsMatchStatic(
                frames,
                () => ctx.snapshot(),
                proxy,
                before,
                signedOptions(negativeData)
            );
        });

        it('reverse radius axis: columns remap and snap', async () => {
            const proxy = await createEnterpriseChart(radialOptions());
            chart = deproxy(proxy);
            const sampleScene = createSceneGeometrySampler(proxy);
            const {
                before: beforeSample,
                trajectory,
                after,
            } = await frames.captureSnap(proxy, sampleScene, () => proxy.update(reversedRadiusOptions()));

            const key = `series[0]/path[Q1'22]`;
            expect(
                Math.abs(outerExtent(after, key)! - outerExtent(beforeSample, key)!),
                'radius reverse remapped the column'
            ).toBeGreaterThan(15);
            expectMarksSnapped(trajectory);
        });

        it('reverse radius axis: endpoints match static renders', async () => {
            const before = preparedOptions();
            const proxy = AgCharts.create(before);
            chart = deproxy(proxy);
            await expectAnimatedEndpointsMatchStatic(
                frames,
                () => ctx.snapshot(),
                proxy,
                before,
                reversedRadiusOptions()
            );
        });
    });

    describe('gradient fill', () => {
        it('should render radial column series with a default gradient fill', async () => {
            const options: AgChartOptions = {
                ...EXAMPLE_OPTIONS,
                series: [
                    {
                        type: 'radial-column',
                        angleKey: 'quarter',
                        radiusKey: 'Mountain air',
                        fill: {
                            type: 'gradient',
                        },
                    },
                ],
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render radial column series with a gradient fill', async () => {
            const options: AgChartOptions = {
                ...EXAMPLE_OPTIONS,
                series: [
                    {
                        type: 'radial-column',
                        angleKey: 'quarter',
                        radiusKey: 'Mountain air',
                        fill: {
                            type: 'gradient',
                            colorStops: [
                                {
                                    color: 'green',
                                },
                                {
                                    color: 'white',
                                },
                            ],
                        },
                    },
                ],
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render radial column series with an item bound gradient fill', async () => {
            const fill = withUndocumentedOptions(
                {
                    type: 'gradient' as const,
                    colorStops: [{ color: 'green' }, { color: 'white' }],
                },
                { bounds: 'item' }
            );
            const options: AgChartOptions = {
                ...EXAMPLE_OPTIONS,
                series: [{ type: 'radial-column', angleKey: 'quarter', radiusKey: 'Mountain air', fill }],
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render radial column series with a linear gradient fill', async () => {
            const fill = withUndocumentedOptions(
                {
                    type: 'gradient' as const,
                    colorStops: [{ color: 'green' }, { color: 'white' }],
                },
                { gradient: 'linear' }
            );
            const options: AgChartOptions = {
                ...EXAMPLE_OPTIONS,
                series: [{ type: 'radial-column', angleKey: 'quarter', radiusKey: 'Mountain air', fill }],
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render radial column series with an item bound linear gradient fill', async () => {
            const fill = withUndocumentedOptions(
                {
                    type: 'gradient' as const,
                    colorStops: [{ color: 'green' }, { color: 'white' }],
                },
                { gradient: 'linear', bounds: 'item' }
            );
            const options: AgChartOptions = {
                ...EXAMPLE_OPTIONS,
                series: [{ type: 'radial-column', angleKey: 'quarter', radiusKey: 'Mountain air', fill }],
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });
    });

    it('AG-8290 label boxing', async () => {
        chart = await createEnterpriseChart({
            data: [
                { department: 'Sales', quality: 40, efficiency: 75 },
                { department: 'Engineering', quality: 45, efficiency: 90 },
                { department: 'HR', quality: 80, efficiency: 60 },
                { department: 'Marketing', quality: 80, efficiency: 60 },
                { department: 'Finance', quality: 85, efficiency: 50 },
            ],
            series: [
                {
                    type: 'radial-column',
                    angleKey: 'department',
                    radiusKey: 'quality',
                    label: {
                        fontWeight: 'bold',
                        padding: 5,
                        border: { strokeWidth: 3, stroke: 'lightblue' },
                        fill: 'lightgrey',
                        fillOpacity: 0.7,
                        cornerRadius: 10,
                    },
                },
            ],
        });
        await compare();
    });

    describe('AG-15782 styler', () => {
        type D = { quarter: string; sw: number; hw: number };
        type C = unknown;
        type O = AgPolarChartOptions<D, C>;
        type M = MockRadialColumnStyler<D, C>;
        let styler: ReturnType<typeof newFreezableMock<D, C, M>>;
        let data: D[];

        beforeEach(() => {
            data = [
                { quarter: `Q1'22`, sw: 4.35, hw: 2.14 },
                { quarter: `Q2'22`, sw: 4.28, hw: 3.13 },
                { quarter: `Q3'22`, sw: 4.14, hw: 3.34 },
                { quarter: `Q4'22`, sw: 3.48, hw: 3.56 },
                { quarter: `Q1'23`, sw: 3.35, hw: 3.14 },
                { quarter: `Q2'23`, sw: 3.28, hw: 3.13 },
                { quarter: `Q3'23`, sw: 3.14, hw: 2.84 },
                { quarter: `Q4'23`, sw: 2.48, hw: 2.46 },
            ];
            styler = newFreezableMock<D, C, M>(
                (params: AgRadialSeriesStylerParams<D, C>): AgRadialSeriesStyle | undefined => {
                    if (params.radiusKey === 'sw') {
                        return {
                            fill: 'cyan',
                            lineDash: [7, 2],
                            lineDashOffset: 5,
                            stroke: 'blue',
                            strokeWidth: 7,
                            strokeOpacity: 0.5,
                        };
                    }
                    if (params.radiusKey === 'hw')
                        return {
                            fill: 'hotpink',
                            stroke: 'darkmagenta',
                            strokeWidth: 4,
                        };
                    return {};
                }
            );
        });
        describe('init', () => {
            let c1: C;
            let c2: C;
            beforeEach(async () => {
                c1 = { name: 'software context 1' };
                c2 = { name: 'hardware context 2' };
                chart = await createEnterpriseChart<O>({
                    data,
                    series: [
                        {
                            type: 'radial-column',
                            angleKey: 'quarter',
                            radiusKey: 'sw',
                            radiusName: 'Software',
                            context: c1,
                            fill: 'lime', // ignored
                            fillOpacity: 0.5, // not ignored
                            styler: styler.frozen,
                        },
                        {
                            type: 'radial-column',
                            angleKey: 'quarter',
                            radiusKey: 'hw',
                            context: c2,
                            stroke: 'CornflowerBlue', // ignored
                            strokeOpacity: 0.5, // not ignored
                            strokeWidth: 15, // ignored
                            styler: styler.frozen,
                        },
                    ],
                });
            });
            it('snapshot', async () => {
                await compare();
            });
            describe('callbacks', () => {
                it('context', () => {
                    styler.expect().nthCalledWithContext(0, c1);
                    styler.expect().nthCalledWithContext(1, c2);
                    styler.expect().toHaveBeenCalledTimes(2);
                });
                it('params', () => {
                    expect(styler.mock.mock.calls).toMatchSnapshot();
                });
            });
        });
        describe('priorities', () => {
            beforeEach(async () => {
                const itemStyler = (params: AgRadialSeriesItemStylerParams<D, C>): AgRadialSeriesStyle => {
                    if (params.radiusKey === 'sw' && params.datum.quarter === `Q1'22`) {
                        return { fill: 'lightskyblue', stroke: 'deepskyblue' };
                    }
                    if (params.radiusKey === 'hw' && params.datum.quarter === `Q3'23`) {
                        return { fill: 'darkkhaki', strokeWidth: 7, strokeOpacity: 1 };
                    }
                    return {};
                };
                chart = await createEnterpriseChart<O>({
                    data,
                    series: [
                        {
                            type: 'radial-column',
                            angleKey: 'quarter',
                            radiusKey: 'sw',
                            radiusName: 'Software',
                            fill: 'lime', // ignored
                            fillOpacity: 0.5, // not ignored
                            styler: styler.frozen,
                            itemStyler,
                        },
                        {
                            type: 'radial-column',
                            angleKey: 'quarter',
                            radiusKey: 'hw',
                            stroke: 'CornflowerBlue', // ignored
                            strokeOpacity: 0.5, // not ignored
                            strokeWidth: 15, // ignored
                            styler: styler.frozen,
                            itemStyler,
                        },
                    ],
                });
            });
            it('snapshot', async () => {
                await compare();
            });
        });
        describe('gradient-pattern', () => {
            beforeEach(async () => {
                chart = await createEnterpriseChart<O>({
                    data,
                    series: [
                        {
                            type: 'radial-column',
                            angleKey: 'quarter',
                            radiusKey: 'sw',
                            radiusName: 'Software',
                            styler: () => {
                                return { fill: { type: 'gradient' } };
                            },
                        },
                        {
                            type: 'radial-column',
                            angleKey: 'quarter',
                            radiusKey: 'hw',
                            styler: () => {
                                return { fill: { type: 'pattern' } };
                            },
                        },
                    ],
                });
            });
            it('snapshot', async () => {
                await compare();
            });
        });
        describe('highlights', () => {
            beforeEach(async () => {
                chart = await createEnterpriseChart<O>({
                    data,
                    series: [
                        {
                            type: 'radial-column',
                            angleKey: 'quarter',
                            radiusKey: 'sw',
                            radiusName: 'Software',
                            styler: styler.frozen,
                        },
                        {
                            type: 'radial-column',
                            angleKey: 'quarter',
                            radiusKey: 'hw',
                            styler: styler.frozen,
                        },
                    ],
                });
            });

            const miss = { x: 100, y: 100 } as const;
            const series0datum0 = { x: 400, y: 200 } as const;
            const series0datum2 = { x: 465, y: 275 } as const;
            const series1datum0 = { x: 400, y: 120 } as const;
            const legendItem0 = { x: 375, y: 570 } as const;
            const legendItem1 = { x: 450, y: 570 } as const;

            describe('single', () => {
                async function testHover(p: { readonly x: number; readonly y: number }) {
                    await hoverAction(p.x, p.y)(chart);
                    expect(styler.mock.mock.calls).toMatchSnapshot();
                }
                it('miss', async () => testHover(miss));
                it('series[0].datum[0]', async () => testHover(series0datum0));
                it('series[0].datum[2]', async () => testHover(series0datum2));
                it('series[1].datum[0]', async () => testHover(series1datum0));
                it('legendItem[0]', async () => testHover(legendItem0));
                it('legendItem[1]', async () => testHover(legendItem1));
            });
            describe('sequenced', () => {
                async function hover(p: { readonly x: number; readonly y: number }) {
                    await hoverAction(p.x, p.y)(chart);
                    await waitForChartStability(chart);
                }
                function popCalls() {
                    const result = [...styler.mock.mock.calls];
                    styler.mock.mockClear();
                    return result;
                }
                it('1', async () => {
                    await hover(miss);
                    expect(popCalls()).toMatchSnapshot();

                    await hover(series0datum0);
                    expect(popCalls()).toMatchSnapshot();

                    await hover(miss);
                    expect(popCalls()).toMatchSnapshot();

                    await hover(series0datum2);
                    expect(popCalls()).toMatchSnapshot();

                    await hover(miss);
                    expect(popCalls()).toMatchSnapshot();

                    await hover(series1datum0);
                    expect(popCalls()).toMatchSnapshot();

                    await hover(miss);
                    expect(popCalls()).toMatchSnapshot();

                    await hover(legendItem0);
                    expect(popCalls()).toMatchSnapshot();

                    await hover(legendItem1);
                    // Wait for delayed unhighlights to complete
                    await waitForChartStability(chart, MIN_UNHIGHLIGHT_DELAY);
                    expect(popCalls()).toMatchSnapshot();
                });
            });
        });
    });

    describe('AG-15448', () => {
        const DATA1 = [
            { quarter: `Q1'22`, revenue: 4.35, status: 1 },
            { quarter: `Q2'22`, revenue: 4.28, status: 1 },
            { quarter: `Q3'22`, revenue: 4.14, status: 1 },
            { quarter: `Q4'22`, revenue: 3.48, status: 2 },
            { quarter: `Q3'23`, revenue: 3.14, status: 2 }, // This overlaps with the DATA2 dataset and can render in the wrong color.
            { quarter: `Q4'23`, revenue: 2.48, status: 1 },
        ];

        const DATA2 = [
            { quarter: `Q1'23`, revenue: 3.35, status: 2 },
            { quarter: `Q2'23`, revenue: 3.28, status: 1 },
            { quarter: `Q3'23`, revenue: 3.14, status: 2 },
        ];

        const TEST_OPTIONS: AgChartOptions<
            { quarter: string; revenue: number; status: number },
            { colors: Record<number, string> }
        > = {
            context: { colors: { 1: 'orange', 2: 'green' } },
            data: DATA1,
            series: [
                {
                    type: 'radial-column',
                    angleKey: 'quarter',
                    radiusKey: 'revenue',
                    label: { formatter: ({ datum, context }) => context?.colors[datum.status] ?? 'none' },
                    itemStyler: ({ datum, context }) => ({
                        fill: context?.colors[datum.status] ?? 'none',
                    }),
                },
            ],
        };

        it('should render updated data in the itemStyler specified colors', async () => {
            const options = { ...TEST_OPTIONS };
            chart = await createEnterpriseChart(options);
            await chart.updateDelta({ data: DATA2 });
            await compare();
        });
    });

    describe('AG-15743 legendItemName', () => {
        testLegendItemName({
            create: async (o) => (chart = await createEnterpriseChart(o)),
            compare,
            chartOptions: {
                data: [
                    { x: 0, s1: 100, s2: 200, s3: 300 },
                    { x: 1, s1: 100, s2: 200, s3: 300 },
                    { x: 3, s1: 100, s2: 200, s3: 300 },
                ],
                series: [
                    { type: 'radial-column', angleKey: 'x', radiusKey: 's1', radiusName: 'series 1' },
                    { type: 'radial-column', angleKey: 'x', radiusKey: 's2', radiusName: 'series 2' },
                    { type: 'radial-column', angleKey: 'x', radiusKey: 's3', radiusName: 'series 3' },
                ],
            },
        });
    });

    describe('null category key', () => {
        const RADIAL_COLUMN_NULL_CATEGORY_KEY_DATA = [
            { category: 'A', value: 10 },
            { category: null, value: 20 },
            { category: 'B', value: 15 },
        ];

        const RADIAL_COLUMN_NULL_CATEGORY_KEY_OPTIONS: AgChartOptions = {
            data: RADIAL_COLUMN_NULL_CATEGORY_KEY_DATA,
            series: [
                {
                    type: 'radial-column',
                    angleKey: 'category',
                    radiusKey: 'value',
                },
            ],
        };

        it('should reject null category key with warning', async () => {
            const options: AgChartOptions = { ...RADIAL_COLUMN_NULL_CATEGORY_KEY_OPTIONS };
            chart = await createEnterpriseChart(options);

            expectWarningsCalls().toMatchInlineSnapshot(`
[
  [
    "AG Charts - invalid value of type [object] for [RadialColumnSeries-1 / angleValue] ignored:",
    "[null]",
  ],
]
`);
            await compare();
        });

        it('should accept null category key when allowNullKeys is true', async () => {
            const series = withUndocumentedOptions(RADIAL_COLUMN_NULL_CATEGORY_KEY_OPTIONS.series![0], {
                allowNullKeys: true,
            });
            const options: AgChartOptions = { ...RADIAL_COLUMN_NULL_CATEGORY_KEY_OPTIONS, series: [series] };
            chart = await createEnterpriseChart(options);

            expectWarningsCalls().toMatchInlineSnapshot(`[]`);
            await compare();
        });
    });

    describe('undefined category key', () => {
        const RADIAL_COLUMN_UNDEFINED_CATEGORY_KEY_DATA = [
            { category: 'A', value: 10 },
            { category: undefined, value: 20 },
            { category: 'B', value: 15 },
        ];

        const RADIAL_COLUMN_NULL_AND_UNDEFINED_KEYS_DATA = [
            { category: 'A', value: 10 },
            { category: null, value: 20 },
            { category: undefined, value: 25 },
            { category: 'B', value: 15 },
        ];

        const RADIAL_COLUMN_UNDEFINED_CATEGORY_KEY_OPTIONS: AgChartOptions = {
            data: RADIAL_COLUMN_UNDEFINED_CATEGORY_KEY_DATA,
            series: [
                {
                    type: 'radial-column',
                    angleKey: 'category',
                    radiusKey: 'value',
                },
            ],
        };

        const RADIAL_COLUMN_NULL_AND_UNDEFINED_KEYS_OPTIONS: AgChartOptions = {
            data: RADIAL_COLUMN_NULL_AND_UNDEFINED_KEYS_DATA,
            series: [
                {
                    type: 'radial-column',
                    angleKey: 'category',
                    radiusKey: 'value',
                },
            ],
        };

        it('should reject undefined category key with warning', async () => {
            const options: AgChartOptions = { ...RADIAL_COLUMN_UNDEFINED_CATEGORY_KEY_OPTIONS };
            chart = await createEnterpriseChart(options);

            expectWarningsCalls().toMatchInlineSnapshot(`
[
  [
    "AG Charts - invalid value of type [undefined] for [RadialColumnSeries-1 / angleValue] ignored:",
    "[undefined]",
  ],
]
`);
            await compare();
        });

        it('should accept undefined category key when allowNullKeys is true', async () => {
            const series = withUndocumentedOptions(RADIAL_COLUMN_UNDEFINED_CATEGORY_KEY_OPTIONS.series![0], {
                allowNullKeys: true,
            });
            const options: AgChartOptions = { ...RADIAL_COLUMN_UNDEFINED_CATEGORY_KEY_OPTIONS, series: [series] };
            chart = await createEnterpriseChart(options);

            expectWarningsCalls().toMatchInlineSnapshot(`[]`);
            await compare();
        });

        it('should treat null and undefined as distinct categories', async () => {
            const series = withUndocumentedOptions(RADIAL_COLUMN_NULL_AND_UNDEFINED_KEYS_OPTIONS.series![0], {
                allowNullKeys: true,
            });
            const options: AgChartOptions = { ...RADIAL_COLUMN_NULL_AND_UNDEFINED_KEYS_OPTIONS, series: [series] };
            chart = await createEnterpriseChart(options);

            expectWarningsCalls().toMatchInlineSnapshot(`[]`);
            await compare();
        });
    });

    describe.each(['radial-column', 'nightingale'] as const)('%s', (seriesType) => {
        const polarAxes = {
            angle: { type: 'angle-category' as const },
            radius: { type: 'radius-number' as const },
        };
        const plainData = [
            { quarter: 'Q1', value: BIG },
            { quarter: 'Q2', value: BIG * 2n },
            { quarter: 'Q3', value: BIG * 3n },
        ];
        const pairedData = [
            { quarter: 'Q1', value: BIG, value2: BIG * 2n },
            { quarter: 'Q2', value: BIG * 2n, value2: BIG * 3n },
            { quarter: 'Q3', value: BIG * 3n, value2: BIG },
        ];

        describe('bigint values (AG-16608)', () => {
            it(`renders a plain ${seriesType} series with out-of-safe-range bigint values`, async () => {
                expect(
                    await renderEnterpriseChartImage(ctx, {
                        data: plainData,
                        series: [{ type: seriesType, angleKey: 'quarter', radiusKey: 'value' }],
                        axes: polarAxes,
                    })
                ).toMatchImageSnapshot(IMAGE_SNAPSHOT_DEFAULTS);
            });

            it(`renders a stacked ${seriesType} series with bigint values`, async () => {
                expect(
                    await renderEnterpriseChartImage(ctx, {
                        data: pairedData,
                        series: [
                            { type: seriesType, angleKey: 'quarter', radiusKey: 'value', stacked: true },
                            { type: seriesType, angleKey: 'quarter', radiusKey: 'value2', stacked: true },
                        ],
                        axes: polarAxes,
                    })
                ).toMatchImageSnapshot(IMAGE_SNAPSHOT_DEFAULTS);
            });

            it(`renders a grouped ${seriesType} series with bigint values`, async () => {
                expect(
                    await renderEnterpriseChartImage(ctx, {
                        data: pairedData,
                        series: [
                            { type: seriesType, angleKey: 'quarter', radiusKey: 'value', grouped: true },
                            { type: seriesType, angleKey: 'quarter', radiusKey: 'value2', grouped: true },
                        ],
                        axes: polarAxes,
                    })
                ).toMatchImageSnapshot(IMAGE_SNAPSHOT_DEFAULTS);
            });

            it(`renders a 100%-stacked ${seriesType} series with bigint values`, async () => {
                expect(
                    await renderEnterpriseChartImage(ctx, {
                        data: pairedData,
                        series: [
                            {
                                type: seriesType,
                                angleKey: 'quarter',
                                radiusKey: 'value',
                                stacked: true,
                                normalizedTo: 100,
                            },
                            {
                                type: seriesType,
                                angleKey: 'quarter',
                                radiusKey: 'value2',
                                stacked: true,
                                normalizedTo: 100,
                            },
                        ],
                        axes: polarAxes,
                    })
                ).toMatchImageSnapshot(IMAGE_SNAPSHOT_DEFAULTS);
            });
        });

        describe('shadow', () => {
            const shadowData = [
                { quarter: 'Q1', value: 4 },
                { quarter: 'Q2', value: 7 },
                { quarter: 'Q3', value: 5 },
                { quarter: 'Q4', value: 9 },
            ];
            const shadowOptions = (seriesShadow?: typeof SHADOW): AgChartOptions => ({
                data: shadowData,
                series: [{ type: seriesType, angleKey: 'quarter', radiusKey: 'value', shadow: seriesShadow }],
                axes: polarAxes,
                legend: { enabled: false },
            });

            it('defaults to a disabled shadow', async () => {
                chart = await createEnterpriseChart(shadowOptions());

                expect(getSeriesOptions<AgRadialColumnSeriesOptions>(chart).shadow).toEqual(DEFAULT_DISABLED_SHADOW);
            });

            it('shadows nothing when no shadow is set', async () => {
                chart = await createEnterpriseChart(shadowOptions());

                const { contentGroup } = deproxy(chart).series[0];
                const shapes = collectShapes(contentGroup);
                expect(shapes).toHaveLength(shadowData.length);
                expect(shadowedShapes(contentGroup)).toEqual([]);
            });

            it('applies an enabled shadow to every shape', async () => {
                chart = await createEnterpriseChart(shadowOptions(SHADOW));

                const shapes = collectShapes(deproxy(chart).series[0].contentGroup);
                expect(shapes).toHaveLength(shadowData.length);
                for (const shape of shapes) {
                    expect(shape.fillShadow).toMatchObject(SHADOW);
                }
            });

            it('renders with the shadow enabled', async () => {
                chart = await createEnterpriseChart(shadowOptions(SHADOW));
                await compare();
            });
        });

        describe('bigint magnitude invariance (AG-16608)', () => {
            const values = (vals: number[]) => (toValue: (v: number) => number | bigint) =>
                vals.map((value, i) => ({ quarter: `Q${i + 1}`, value: toValue(value) }));

            it(`positions a plain ${seriesType} series identically when scaled beyond Number.MAX_VALUE`, async () => {
                await expectPixelIdenticalAcrossMagnitude(
                    ctx,
                    createEnterpriseChart,
                    magnitudePair(
                        {
                            series: [{ type: seriesType, angleKey: 'quarter', radiusKey: 'value' }],
                            axes: stripAxes({
                                angle: { type: 'angle-category' },
                                radius: { type: 'radius-number', nice: false },
                            }),
                            legend: { enabled: false },
                        },
                        values([1, 2, 3])
                    )
                );
            });
        });
    });

    describe('AG-18978 missing radius value', () => {
        const QUARTERS = [`Q1'18`, `Q2'18`, `Q3'18`, `Q4'18`];

        const missingValueOptions = (
            missingIndex: number,
            missingValue: 'absent' | null,
            stacked = false
        ): AgChartOptions => ({
            data: QUARTERS.map((quarter, index) => {
                const row: Record<string, unknown> = {
                    quarter,
                    iphone: 140 + index,
                    mac: 16 + index,
                    ipad: 14 + index,
                };
                if (index === missingIndex) {
                    if (missingValue === 'absent') {
                        delete row.ipad;
                    } else {
                        row.ipad = missingValue;
                    }
                }
                return row;
            }),
            series: ['iphone', 'mac', 'ipad'].map((radiusKey) => ({
                type: 'radial-column' as const,
                angleKey: 'quarter',
                radiusKey,
                stacked,
                label: { enabled: true },
            })),
        });

        const summariseNodeData = (nodeData: RadialColumnNodeDatum[]) =>
            nodeData.map(({ radiusValue, negative, innerRadius, outerRadius, startAngle, endAngle, label }) => ({
                radiusValue,
                negative,
                innerRadius,
                outerRadius,
                startAngle,
                endAngle,
                label: label ? { text: label.text, x: label.x, y: label.y } : undefined,
            }));

        const createMissingValueChart = async (options: AgChartOptions) => {
            chart = await createEnterpriseChart(options);
            return getSeriesContextNodeData<RadialColumnNodeDatum>(chart, 2).nodeData;
        };

        it.each([
            { row: 'first', missingIndex: 0, stacked: false },
            { row: 'middle', missingIndex: 1, stacked: false },
            { row: 'last', missingIndex: 3, stacked: false },
            { row: 'last', missingIndex: 3, stacked: true },
        ])(
            'should leave a gap at the $row row and draw the other rows (stacked: $stacked)',
            async ({ missingIndex, stacked }) => {
                const nodeData = await createMissingValueChart(missingValueOptions(missingIndex, 'absent', stacked));

                expect(nodeData).toHaveLength(QUARTERS.length);
                for (const [index, nodeDatum] of nodeData.entries()) {
                    const drawn = Number.isFinite(nodeDatum.innerRadius) && Number.isFinite(nodeDatum.outerRadius);
                    expect(drawn).toBe(index !== missingIndex);
                }

                const absentSummary = summariseNodeData(nodeData);
                chart.destroy();
                const nullNodeData = await createMissingValueChart(missingValueOptions(missingIndex, null, stacked));
                expect(absentSummary).toEqual(summariseNodeData(nullNodeData));
            }
        );

        it('should render an absent value as a gap', async () => {
            chart = await createEnterpriseChart(missingValueOptions(3, 'absent'));
            await compare();
        });

        describe('during the initial animation', () => {
            const frames = spyOnAnimationFrames();

            it('should keep the missing column hidden on every frame', async () => {
                const proxy = await createEnterpriseChart(missingValueOptions(3, 'absent'));
                chart = deproxy(proxy);
                const sampleNodes = () =>
                    getSeriesSelectionNodes<Sector<RadialColumnNodeDatum>>(proxy, 'itemSelection', 2).map((node) => ({
                        missing: !Number.isFinite(node.datum!.outerRadius),
                        visible: node.visible,
                        outerRadius: node.outerRadius,
                    }));
                const trajectory = await frames.captureAnimationFrames(proxy, sampleNodes);
                await frames.runToEnd(proxy);

                for (const frame of trajectory) {
                    expect(frame).toHaveLength(QUARTERS.length);
                    expect(frame.filter((node) => node.missing)).toEqual([expect.objectContaining({ visible: false })]);
                }
                // Guards against passing vacuously: the drawn columns must grow over the captured frames.
                const drawnRadii = trajectory.map((frame) => frame.find((node) => !node.missing)!.outerRadius);
                expect(drawnRadii.at(-1)).toBeGreaterThan(drawnRadii[0]);
            });
        });
    });
});

describeSeriesConformance(ENTERPRISE_SERIES_FIXTURES['radial-column'], AgCharts);
