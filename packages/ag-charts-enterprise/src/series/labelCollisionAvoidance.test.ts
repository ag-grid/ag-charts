import { afterEach, describe, expect, it } from 'vitest';

import type {
    AgCartesianChartOptions,
    AgChartInstance,
    AgChartLabelCollisionOptions,
    AgChartLabelOrientation,
    AgChartOptions,
    AgConeFunnelSeriesLabelPlacement,
    AgConeFunnelSeriesOptions,
    AgFunnelSeriesOptions,
    AgMapLineSeriesOptions,
    AgMapMarkerSeriesOptions,
    AgPyramidSeriesOptions,
    AgRangeAreaSeriesLabelPlacement,
    AgRangeAreaSeriesOptions,
    AgRangeBarSeriesLabelPlacement,
    AgRangeBarSeriesOptions,
    AgSankeySeriesOptions,
    AgSeriesLabelCollisionOptions,
    AgWaterfallSeriesLabelPlacement,
    AgWaterfallSeriesOptions,
} from 'ag-charts-community';
import { AgCharts } from 'ag-charts-community';
import {
    LABEL_BOX,
    MIN_UNHIGHLIGHT_DELAY,
    NO_LABEL_BOX,
    compareImageSnapshot,
    deproxy,
    expectPixelIdenticalAcrossUpdate,
    expectWarningsCalls,
    getSeriesAt,
    getSeriesContextNodeData,
    getSeriesLabelObstacles,
    getSeriesSelectionNodes,
    getVisibleLabelNodes,
    hoverAction,
    multiLineLabel,
    overlappingLinePairs,
    setupMockCanvas,
    setupMockConsole,
    shownLabels,
    topLabelAnchorGap,
    waitForChartStability,
} from 'ag-charts-community-test';
import { type Text, Transformable } from 'ag-charts-core';

import { getEnterpriseSelectionNodes, getPlacedLabelData } from '../test/enterpriseSeriesAccessors';
import { overflowSeriesArea } from '../test/seriesHelpers';
import { createEnterpriseChart, prepareEnterpriseTestOptions } from '../test/utils';
import { ukRoadData } from './map-test/ukRoadData';
import ukRoadTopology from './map-test/ukRoadTopology.json';
import ukTopology from './map-test/ukTopology.json';

describe('label collision avoidance', () => {
    setupMockConsole();

    let chart: AgChartInstance;

    afterEach(() => {
        chart?.destroy();
    });

    const ctx = setupMockCanvas();

    type Box = { x: number; y: number; width: number; height: number };
    const overlaps = (a: Box, b: Box) =>
        a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

    const renderAndSnapshot = async (options: AgChartOptions) => {
        chart = await createEnterpriseChart(options);
        await compareImageSnapshot(chart, ctx);
    };

    /** The visible label nodes of the series at `seriesIndex`; `TDatum` is the datum the series draws its labels for. */
    const visibleLabelNodes = <TDatum = unknown>(seriesIndex = 0) => {
        const nodes = getSeriesSelectionNodes<Text<TDatum> & { datum: TDatum }>(chart, 'labelSelection', seriesIndex);
        // The selection sets the datum of every node it holds, which the node types as optional.
        for (const node of nodes) expect(node.datum, 'label datum').toBeDefined();
        return nodes.filter((node) => node.visible);
    };

    const visibleLabelCount = (seriesIndex = 0) => visibleLabelNodes(seriesIndex).length;

    const renderPlacementCount = async <TPlacement extends string>(
        makeOptions: (
            collision: AgSeriesLabelCollisionOptions,
            placement?: TPlacement | TPlacement[]
        ) => AgChartOptions,
        collision: AgSeriesLabelCollisionOptions,
        placement?: TPlacement | TPlacement[]
    ) => {
        chart = await createEnterpriseChart(makeOptions(collision, placement));
        return visibleLabelCount();
    };

    const shownLabelNodes = async (options: AgChartOptions, seriesIndex = 0) => {
        chart?.destroy();
        chart = await createEnterpriseChart(options);
        return visibleLabelNodes(seriesIndex);
    };

    // A tight cluster of markers forces overlapping labels, so placement candidates always resolve
    // real collisions.
    describe('map-marker', () => {
        // A ~1° box lands in a small pixel region at the UK-wide projection, so labels overlap heavily.
        const collisionData = Array.from({ length: 16 }, (_, i) => ({
            name: `Site ${i + 1}`,
            lat: 51.5 + (i % 4) * 0.3,
            lon: -1.5 + Math.floor(i / 4) * 0.3,
        }));
        // The map-marker series follows the background series.
        const MAP_MARKER_SERIES = 1;
        const markerOptions = (config: AgMapMarkerSeriesOptions['label']): AgChartOptions => ({
            topology: ukTopology,
            series: [
                { type: 'map-shape-background' },
                {
                    type: 'map-marker',
                    data: collisionData,
                    latitudeKey: 'lat',
                    longitudeKey: 'lon',
                    labelKey: 'name',
                    label: { enabled: true, placement: ['top', 'right', 'left', 'bottom'], ...config },
                },
            ],
        });

        it('collides multi-line labels by the box their styler draws', async () => {
            const shownWith = (label: object) => shownLabelNodes(markerOptions(label), MAP_MARKER_SERIES);
            const unboxed = await shownWith(multiLineLabel());
            expect(overlappingLinePairs(unboxed)).toBe(0);
            const unboxedShown = shownLabels(unboxed);
            const boxedShown = shownLabels(await shownWith(multiLineLabel(LABEL_BOX)));
            expect(boxedShown.length).toBeLessThan(unboxedShown.length);

            const styledBox = await shownWith(multiLineLabel({ itemStyler: () => LABEL_BOX }));
            expect(shownLabels(styledBox)).toEqual(boxedShown);
            const styledUnboxed = await shownWith(multiLineLabel({ ...LABEL_BOX, itemStyler: () => NO_LABEL_BOX }));
            expect(shownLabels(styledUnboxed)).toEqual(unboxedShown);
            expect(overlappingLinePairs(styledUnboxed)).toBe(0);
        });

        it('reposition overlapping labels around the candidate list (alwaysShow: false)', async () => {
            await renderAndSnapshot(markerOptions({ collision: { alwaysShow: false } }));
        });

        it('keeps a label that fails every candidate visible when alwaysShow is true', async () => {
            await renderAndSnapshot(markerOptions({ collision: { alwaysShow: true } }));
        });

        // The theme default is `collision.alwaysShow: false`, so an unset option must match it.
        it('hides overlapping labels by default, matching the explicit alwaysShow: false count', async () => {
            const render = async (config: NonNullable<AgMapMarkerSeriesOptions['label']>) => {
                chart?.destroy();
                chart = await createEnterpriseChart(markerOptions(config));
                return visibleLabelCount(MAP_MARKER_SERIES);
            };

            const defaultVisible = await render({});
            expect(defaultVisible).toBeLessThan(collisionData.length);

            const explicitVisible = await render({ collision: { alwaysShow: false } });
            expect(defaultVisible).toBe(explicitVisible);
        });

        // A single isolated marker, so its 'top' label never collides and only spacing varies.
        const singleMarker = (spacing: number): AgChartOptions => ({
            topology: ukTopology,
            series: [
                { type: 'map-shape-background' },
                {
                    type: 'map-marker',
                    data: [{ name: 'Site', lat: 52, lon: -1.5 }],
                    latitudeKey: 'lat',
                    longitudeKey: 'lon',
                    labelKey: 'name',
                    label: { enabled: true, placement: 'top', spacing },
                },
            ],
        });

        const anchorGap = async (spacing: number) => {
            chart?.destroy();
            chart = await createEnterpriseChart(singleMarker(spacing));
            return topLabelAnchorGap({ placedLabelData: getPlacedLabelData(chart, MAP_MARKER_SERIES) });
        };

        it('a larger label.spacing widens the gap between a map-marker label and its anchor', async () => {
            const near = await anchorGap(5);
            const far = await anchorGap(40);
            expect(far).toBeGreaterThan(near);
            expect(far - near).toBeCloseTo(35, 0);
        });

        // The northernmost marker sits on the series area's top edge, so its `top` label spills into the padding.
        it.each([
            [undefined, 0],
            [true, 1],
            [false, 0],
        ])(
            'keeps a label overflowing the series area only when seriesArea is true (%s)',
            async (seriesArea, expected) => {
                chart = await createEnterpriseChart({
                    topology: ukTopology,
                    padding: { top: 60 },
                    series: [
                        { type: 'map-shape-background' },
                        {
                            type: 'map-marker',
                            data: [{ name: 'North', lat: 60.86, lon: -0.88 }],
                            latitudeKey: 'lat',
                            longitudeKey: 'lon',
                            labelKey: 'name',
                            label: {
                                enabled: true,
                                placement: 'top',
                                collision: { alwaysShow: false, collideWith: { seriesArea } },
                            },
                        },
                    ],
                });
                expect(visibleLabelCount(MAP_MARKER_SERIES)).toBe(expected);
            }
        );
    });

    // Map-line labels centre on the line, so collision only decides hidden vs kept.
    describe('map-line', () => {
        const lineOptions = (config: AgMapLineSeriesOptions['label']): AgChartOptions => ({
            topology: ukRoadTopology,
            data: ukRoadData,
            series: [
                {
                    type: 'map-line',
                    idKey: 'name',
                    labelKey: 'name',
                    // Large bold labels so neighbouring route names genuinely overlap.
                    label: { enabled: true, fontSize: 24, fontWeight: 'bold', ...config },
                },
            ],
        });

        it('collides multi-line labels by the box their styler draws', async () => {
            const shownWith = (label: object) => shownLabelNodes(lineOptions(label));
            const unboxed = await shownWith(multiLineLabel());
            expect(overlappingLinePairs(unboxed)).toBe(0);
            const unboxedShown = shownLabels(unboxed);
            const boxedShown = shownLabels(await shownWith(multiLineLabel(LABEL_BOX)));
            expect(boxedShown.length).toBeLessThan(unboxedShown.length);

            const styledBox = await shownWith(multiLineLabel({ itemStyler: () => LABEL_BOX }));
            expect(shownLabels(styledBox)).toEqual(boxedShown);
            const styledUnboxed = await shownWith(multiLineLabel({ ...LABEL_BOX, itemStyler: () => NO_LABEL_BOX }));
            expect(shownLabels(styledUnboxed)).toEqual(unboxedShown);
            expect(overlappingLinePairs(styledUnboxed)).toBe(0);
        });

        it('drops overlapping route labels (alwaysShow: false)', async () => {
            await renderAndSnapshot(lineOptions({ collision: { alwaysShow: false } }));
        });

        it('keeps every overlapping route label when alwaysShow is true', async () => {
            await renderAndSnapshot(lineOptions({ collision: { alwaysShow: true } }));
        });

        // The theme default is `collision.alwaysShow: false`, so an unset option must match it.
        it('drops overlapping route labels by default, matching the explicit alwaysShow: false count', async () => {
            const render = async (config: NonNullable<AgMapLineSeriesOptions['label']>) => {
                chart?.destroy();
                chart = await createEnterpriseChart(lineOptions(config));
                return visibleLabelCount();
            };

            const defaultVisible = await render({});
            expect(defaultVisible).toBeLessThan(ukRoadData.length);

            const explicitVisible = await render({ collision: { alwaysShow: false } });
            expect(defaultVisible).toBe(explicitVisible);
        });

        // The outer routes bound the map extent, so their centred labels straddle the series area's edges.
        it.each([
            [undefined, 1],
            [true, 3],
            [false, 1],
        ])(
            'keeps route labels overflowing the series area only when seriesArea is true (%s)',
            async (seriesArea, expected) => {
                const route = (name: string, lat: number) => ({
                    type: 'Feature' as const,
                    properties: { name },
                    geometry: {
                        type: 'LineString' as const,
                        coordinates: [
                            [-5, lat],
                            [5, lat],
                        ],
                    },
                });
                chart = await createEnterpriseChart({
                    topology: {
                        type: 'FeatureCollection',
                        features: [route('North', 60), route('Middle', 55), route('South', 50)],
                    },
                    data: [{ name: 'North' }, { name: 'Middle' }, { name: 'South' }],
                    series: [
                        {
                            type: 'map-line',
                            idKey: 'name',
                            labelKey: 'name',
                            label: { enabled: true, collision: { alwaysShow: false, collideWith: { seriesArea } } },
                        },
                    ],
                });
                expect(visibleLabelCount()).toBe(expected);
            }
        );
    });

    // A `placement` array is an ordered fallback list: the first candidate that clears its obstacles wins.
    describe('bar-family placement cascade (first fitting candidate wins)', () => {
        it('waterfall renders an array placement identically to its first candidate', async () => {
            const options = (
                placement: AgWaterfallSeriesLabelPlacement | AgWaterfallSeriesLabelPlacement[]
            ): AgChartOptions => ({
                data: [
                    { year: '2020', spending: 10 },
                    { year: '2021', spending: -20 },
                    { year: '2022', spending: 30 },
                ],
                series: [
                    {
                        type: 'waterfall',
                        xKey: 'year',
                        yKey: 'spending',
                        item: {
                            positive: { label: { enabled: true, placement } },
                            negative: { label: { enabled: true, placement } },
                            total: { label: { enabled: true, placement } },
                        },
                    },
                ],
            });
            await expectPixelIdenticalAcrossUpdate(
                ctx,
                createEnterpriseChart,
                options('inside-end'),
                options(['inside-end', 'outside-end'])
            );
        });

        const rangeData = [
            { x: 'A', low: 2, high: 8 },
            { x: 'B', low: 3, high: 9 },
            { x: 'C', low: 1, high: 7 },
        ];
        const rangeAxes: AgCartesianChartOptions['axes'] = {
            x: { type: 'category', position: 'bottom' },
            y: { type: 'number', position: 'left' },
        };

        it('range-bar renders an array placement identically to its first candidate', async () => {
            const options = (
                placement: AgRangeBarSeriesLabelPlacement | AgRangeBarSeriesLabelPlacement[]
            ): AgChartOptions => ({
                data: rangeData,
                axes: rangeAxes,
                series: [
                    {
                        type: 'range-bar',
                        xKey: 'x',
                        yLowKey: 'low',
                        yHighKey: 'high',
                        label: { enabled: true, placement },
                    },
                ],
            });
            await expectPixelIdenticalAcrossUpdate(
                ctx,
                createEnterpriseChart,
                options('outside'),
                options(['outside', 'inside'])
            );
        });

        it('range-area renders an array placement identically to its first candidate', async () => {
            const options = (
                placement: AgRangeAreaSeriesLabelPlacement | AgRangeAreaSeriesLabelPlacement[]
            ): AgChartOptions => ({
                data: rangeData,
                axes: rangeAxes,
                series: [
                    {
                        type: 'range-area',
                        xKey: 'x',
                        yLowKey: 'low',
                        yHighKey: 'high',
                        label: { enabled: true, placement },
                    },
                ],
            });
            await expectPixelIdenticalAcrossUpdate(
                ctx,
                createEnterpriseChart,
                options('outside'),
                options(['outside', 'inside'])
            );
        });
    });

    describe('bar-family label orientation', () => {
        const orientations: AgChartLabelOrientation[] = ['horizontal', 'vertical', 'vertical-reversed'];
        const rangeData = [
            { x: 'A', low: 2, high: 8 },
            { x: 'B', low: 3, high: 9 },
            { x: 'C', low: 1, high: 7 },
        ];
        const rangeAxes: AgCartesianChartOptions['axes'] = {
            x: { type: 'category', position: 'bottom' },
            y: { type: 'number', position: 'left' },
        };

        for (const orientation of orientations) {
            it(`waterfall renders labels with orientation '${orientation}'`, async () => {
                await renderAndSnapshot({
                    data: [
                        { year: '2020', spending: 10 },
                        { year: '2021', spending: -20 },
                        { year: '2022', spending: 30 },
                    ],
                    series: [
                        {
                            type: 'waterfall',
                            xKey: 'year',
                            yKey: 'spending',
                            item: {
                                positive: { label: { enabled: true, orientation } },
                                negative: { label: { enabled: true, orientation } },
                                total: { label: { enabled: true, orientation } },
                            },
                        },
                    ],
                });
            });

            it(`range-bar renders labels with orientation '${orientation}'`, async () => {
                await renderAndSnapshot({
                    data: rangeData,
                    axes: rangeAxes,
                    series: [
                        {
                            type: 'range-bar',
                            xKey: 'x',
                            yLowKey: 'low',
                            yHighKey: 'high',
                            label: { enabled: true, orientation },
                        },
                    ],
                });
            });
        }

        // Tall, thin bars whose horizontal label overflows the bar width must fall through to the
        // vertical candidate; alternating deltas keep the bars tall enough for it to fit.
        it('waterfall falls through to vertical when the horizontal label overflows a thin bar', async () => {
            const thinWaterfall = (
                orientation: AgChartLabelOrientation | AgChartLabelOrientation[]
            ): AgChartOptions => {
                const label = {
                    enabled: true,
                    placement: 'inside-center' as const,
                    orientation,
                    formatter: () => 'WWWWWWWWWW',
                };
                return {
                    data: Array.from({ length: 12 }, (_, i) => ({ year: `Y${i}`, spending: i % 2 === 0 ? 100 : -100 })),
                    series: [
                        {
                            type: 'waterfall',
                            xKey: 'year',
                            yKey: 'spending',
                            item: { positive: { label }, negative: { label }, total: { label } },
                        },
                    ],
                };
            };
            await expectPixelIdenticalAcrossUpdate(
                ctx,
                createEnterpriseChart,
                thinWaterfall(['horizontal', 'vertical']),
                thinWaterfall('vertical')
            );
        });

        // Range-bar carries two labels per node, and an inside orientation array must slide each
        // flush inside the bar rect rather than straddling it.
        it('range-bar resolves an inside-placement orientation array against the bar rect', async () => {
            await renderAndSnapshot({
                data: Array.from({ length: 10 }, (_, i) => ({ x: `C${i}`, low: 0, high: 100 })),
                axes: rangeAxes,
                series: [
                    {
                        type: 'range-bar',
                        xKey: 'x',
                        yLowKey: 'low',
                        yHighKey: 'high',
                        label: {
                            enabled: true,
                            placement: 'inside',
                            orientation: ['horizontal', 'vertical'],
                            formatter: () => 'WWWWWWWWWW',
                        },
                    },
                ],
            });
        });
    });

    describe('cross-series obstacles (baked range-bar labels vs scatter label)', () => {
        // The HIT scatter point sits just below range-bar A's low label so its `top` candidate
        // collides; the rest are clear.
        const rangeData = [
            { x: 'A', low: 2, high: 8 },
            { x: 'B', low: 3, high: 7 },
            { x: 'C', low: 1, high: 9 },
        ];
        const scatterData = [
            { x: 'A', y: 1.9, name: 'HIT' },
            { x: 'B', y: 5, name: 'S1' },
        ];

        const visibleLabelBoxes = (seriesIndex: number): Box[] =>
            visibleLabelNodes(seriesIndex).map((node) => node.getBBox());

        const options = (): AgChartOptions => ({
            legend: { enabled: false },
            axes: { x: { type: 'category' }, y: { type: 'number' } },
            series: [
                {
                    type: 'range-bar',
                    xKey: 'x',
                    yLowKey: 'low',
                    yHighKey: 'high',
                    data: rangeData,
                    label: { enabled: true, collision: { alwaysShow: true } },
                },
                {
                    type: 'scatter',
                    xKey: 'x',
                    yKey: 'y',
                    labelKey: 'name',
                    data: scatterData,
                    label: {
                        enabled: true,
                        placement: ['top', 'bottom'],
                        collision: { alwaysShow: false },
                    },
                },
            ],
        });

        it('renders with the scatter label cleared off the range-bar labels', async () => {
            await renderAndSnapshot(options());
        });

        it('drops a hideable scatter label overlapping a range-bar baked label', async () => {
            chart = await createEnterpriseChart(options());
            const rangeBarBoxes = visibleLabelBoxes(0);
            const scatterBoxes = visibleLabelBoxes(1);
            expect(rangeBarBoxes.length).toBeGreaterThan(0);
            expect(scatterBoxes.length).toBeGreaterThan(0);
            // A hideable scatter label must never remain visible on top of a range-bar's baked label.
            for (const rangeBarBox of rangeBarBoxes) {
                for (const scatterBox of scatterBoxes) {
                    expect(overlaps(rangeBarBox, scatterBox)).toBe(false);
                }
            }
        });
    });

    describe('waterfall series-level labels take part in collision avoidance', () => {
        // The same configuration written at `series.label` rather than per item type must reach
        // collision avoidance on identical terms — same visible labels, same geometry.
        const options = (label: AgWaterfallSeriesOptions['label'], atSeriesLevel: boolean): AgChartOptions => ({
            data: [
                { x: 'A', y: 10 },
                { x: 'B', y: -4 },
            ],
            legend: { enabled: false },
            padding: { top: 100, right: 10, bottom: 10, left: 10 },
            axes: { x: { type: 'category' }, y: { type: 'number', min: -10, max: 10 } },
            series: [
                {
                    type: 'waterfall',
                    xKey: 'x',
                    yKey: 'y',
                    ...(atSeriesLevel
                        ? { label }
                        : { item: { positive: { label }, negative: { label }, total: { label } } }),
                },
            ],
        });

        const renderLabelBoxes = async (
            label: NonNullable<AgWaterfallSeriesOptions['label']>,
            atSeriesLevel: boolean
        ) => {
            chart = await createEnterpriseChart(options(label, atSeriesLevel));
            const boxes = visibleLabelNodes().map(({ x, y, text }) => ({ x, y, text }));
            chart.destroy();
            return boxes;
        };

        it.each<[string, NonNullable<AgWaterfallSeriesOptions['label']>]>([
            [
                'kept by alwaysShow',
                { enabled: true, collision: { alwaysShow: true, collideWith: { seriesArea: false } } },
            ],
            [
                'hidden by series-area avoidance',
                { enabled: true, collision: { alwaysShow: false, collideWith: { seriesArea: false } } },
            ],
            [
                'cascaded to an inside placement',
                {
                    enabled: true,
                    placement: ['outside-end', 'inside-center'],
                    collision: { alwaysShow: false, collideWith: { seriesArea: false } },
                },
            ],
        ])('resolves identically to the item-level equivalent (%s)', async (_name, label) => {
            const itemLevel = await renderLabelBoxes(label, false);
            const seriesLevel = await renderLabelBoxes(label, true);

            expect(seriesLevel).toStrictEqual(itemLevel);
        });

        it('renders labels at series level, so the parity cases above are not comparing two blank charts', async () => {
            const boxes = await renderLabelBoxes(
                { enabled: true, collision: { alwaysShow: true, collideWith: { seriesArea: false } } },
                true
            );

            expect(boxes.length).toBeGreaterThan(0);
        });
    });

    describe('waterfall placement cascade and own-label hiding', () => {
        // The bar's `outside-end` label overflows the series area, so series-area avoidance must
        // drop a single-placement label and cascade a placement array to an inside candidate.
        const options = (
            collision: AgSeriesLabelCollisionOptions,
            placement: AgWaterfallSeriesLabelPlacement | AgWaterfallSeriesLabelPlacement[] = 'outside-end'
        ): AgChartOptions => ({
            data: [{ x: 'A', y: 10 }],
            legend: { enabled: false },
            padding: { top: 100, right: 10, bottom: 10, left: 10 },
            axes: { x: { type: 'category' }, y: { type: 'number', min: 0, max: 10 } },
            series: [
                {
                    type: 'waterfall',
                    xKey: 'x',
                    yKey: 'y',
                    item: { positive: { label: { enabled: true, placement, collision } } },
                },
            ],
        });

        it('drops a hideable outside label overflowing the series area', async () => {
            expect(await renderPlacementCount(options, { alwaysShow: false, collideWith: { seriesArea: false } })).toBe(
                0
            );
        });

        it('keeps the same label when it is not hideable (alwaysShow: true)', async () => {
            expect(await renderPlacementCount(options, { alwaysShow: true, collideWith: { seriesArea: false } })).toBe(
                1
            );
        });

        it('cascades a hideable outside label to an inside placement that fits', async () => {
            // The single `outside-end` label above hides (0); the array falls through to `inside-center`,
            // which fits inside the tall bar, so the label is kept even though `alwaysShow` is false.
            expect(
                await renderPlacementCount(options, { alwaysShow: false, collideWith: { seriesArea: false } }, [
                    'outside-end',
                    'inside-center',
                ])
            ).toBe(1);
        });

        // Only an inside-only placement binds label text to the bar rect; a cascade with a fallback must not.
        it('keeps full text and cascades an oversized inside-first label to the outside fallback', async () => {
            // A very short bar whose long label cannot fit inside.
            chart = await createEnterpriseChart({
                data: [{ x: 'A', y: 1 }],
                legend: { enabled: false },
                padding: { top: 100, right: 100, bottom: 10, left: 100 },
                axes: { x: { type: 'category' }, y: { type: 'number', min: 0, max: 100 } },
                series: [
                    {
                        type: 'waterfall',
                        xKey: 'x',
                        yKey: 'y',
                        item: {
                            positive: {
                                label: {
                                    enabled: true,
                                    formatter: () => 'WWWWWWWWWWWWWWWWWWWW',
                                    placement: ['inside-center', 'outside-end'],
                                    collision: { alwaysShow: false },
                                },
                            },
                        },
                    },
                ],
            });
            const labels = visibleLabelNodes<{ label?: { placement?: string } }>();
            expect(labels).toHaveLength(1);
            expect(labels[0].datum.label?.placement).toBe('outside-end');
        });

        // Bars sized to cover each outcome: outside-end fits, overflows and cascades inside, or is too wide inside.
        const multiBarCascade = (label: AgWaterfallSeriesOptions['label']): AgChartOptions => {
            const barLabel: NonNullable<AgWaterfallSeriesOptions['label']> = {
                enabled: true,
                placement: ['outside-end', 'inside-center'],
                collision: { alwaysShow: false, collideWith: { seriesArea: false } },
                ...label,
            };
            return {
                data: [
                    { year: 'Y0', spending: 3 },
                    { year: 'Y1', spending: 3 },
                    { year: 'Y2', spending: 4 },
                ],
                legend: { enabled: false },
                padding: { top: 60, right: 10, bottom: 10, left: 10 },
                axes: { x: { type: 'category' }, y: { type: 'number', min: 0, max: 10 } },
                series: [
                    {
                        type: 'waterfall',
                        xKey: 'year',
                        yKey: 'spending',
                        totals: [{ totalType: 'total', index: 2, axisLabel: 'Total' }],
                        item: {
                            positive: { label: barLabel },
                            negative: { label: barLabel },
                            total: { label: { ...barLabel, formatter: () => 'WWWWWWWWWWWWWWWWWWWW' } },
                        },
                    },
                ],
            };
        };

        // A placement array turns truncation on, so the total's oversized label is ellipsised into the
        // candidate that keeps the most of it rather than dropped.
        it('renders outside, cascaded-inside and dropped labels across a multi-bar chart', async () => {
            await renderAndSnapshot(multiBarCascade({}));
        });

        // Opting out of truncation leaves nothing to fall back on: every candidate for the oversized
        // label overflows at full text, so it is dropped instead.
        it('drops rather than truncates the oversized label when truncate is off', async () => {
            await renderAndSnapshot(multiBarCascade({ truncate: false }));
        });
    });

    // A range bar carries an independent label at each value end (low, high). With a placement array each
    // end cascades on its own, so only the end whose candidates all collide is hidden or repositioned.
    describe('range-bar per-label placement cascade and hiding', () => {
        // The bar's high end sits at the axis max, so its `outside` label overflows the top series-area
        // padding band; the low end sits mid-plot with room, so its `outside` label clears it.
        const options = (
            collision: AgSeriesLabelCollisionOptions,
            placement: AgRangeBarSeriesLabelPlacement | AgRangeBarSeriesLabelPlacement[] = 'outside'
        ): AgChartOptions => ({
            data: [{ x: 'A', low: 2, high: 10 }],
            legend: { enabled: false },
            padding: { top: 100, right: 10, bottom: 10, left: 10 },
            axes: { x: { type: 'category' }, y: { type: 'number', min: 0, max: 10 } },
            series: [
                {
                    type: 'range-bar',
                    xKey: 'x',
                    yLowKey: 'low',
                    yHighKey: 'high',
                    label: { enabled: true, placement, collision },
                },
            ],
        });

        it('drops only the colliding high-end label, keeping the low-end label', async () => {
            expect(await renderPlacementCount(options, { alwaysShow: false, collideWith: { seriesArea: false } })).toBe(
                1
            );
        });

        it('keeps both labels when not hideable (alwaysShow: true)', async () => {
            expect(await renderPlacementCount(options, { alwaysShow: true, collideWith: { seriesArea: false } })).toBe(
                2
            );
        });

        it('cascades the colliding high-end label to an inside placement, keeping both', async () => {
            // Only the high end overflows: it falls through to `inside`, while the low end stays outside.
            expect(
                await renderPlacementCount(options, { alwaysShow: false, collideWith: { seriesArea: false } }, [
                    'outside',
                    'inside',
                ])
            ).toBe(2);
        });

        // One render, every outcome: A keeps both outside, B's high end cascades inside, C's high label is dropped.
        const multiBarCascade = (label: AgRangeBarSeriesOptions['label']): AgChartOptions => {
            const barLabel: NonNullable<AgRangeBarSeriesOptions['label']> = {
                enabled: true,
                // Range-bar labels default to white (usually drawn inside the bar); force a dark
                // colour so the outside labels are legible against the series area background too.
                color: 'black',
                formatter: ({ datum }: { datum: { x: string } }) =>
                    datum.x === 'C' ? 'WWWWWWWWWWWWWWWWWWWW' : undefined,
                placement: ['outside', 'inside'],
                collision: { alwaysShow: false, collideWith: { seriesArea: false } },
                ...label,
            };
            return {
                data: [
                    { x: 'A', low: 2, high: 6 },
                    { x: 'B', low: 1, high: 10 },
                    { x: 'C', low: 1, high: 10 },
                ],
                legend: { enabled: false },
                padding: { top: 60, right: 10, bottom: 10, left: 10 },
                axes: { x: { type: 'category' }, y: { type: 'number', min: 0, max: 10 } },
                series: [{ type: 'range-bar', xKey: 'x', yLowKey: 'low', yHighKey: 'high', label: barLabel }],
            };
        };

        // A placement array turns truncation on, so bar C's oversized high label is ellipsised into the
        // candidate that keeps the most of it rather than dropped.
        it('renders outside, cascaded-inside and dropped labels across a multi-bar chart', async () => {
            await renderAndSnapshot(multiBarCascade({}));
        });

        // Opting out of truncation leaves nothing to fall back on: every candidate for that label
        // overflows at full text, so it is dropped instead.
        it('drops rather than truncates the oversized label when truncate is off', async () => {
            await renderAndSnapshot(multiBarCascade({ truncate: false }));
        });
    });

    describe('range-bar sibling-label collision (shared bar rect)', () => {
        const visibleLabels = () =>
            visibleLabelNodes<{ placement?: string }>().map((node) => ({
                placement: node.datum.placement,
                box: node.getBBox(),
            }));

        // The bar is tall enough to hold one end label, so the sibling obstacle — not fit alone — drives the cascade.
        it('cascades one sibling label outside instead of dropping or overlapping it inside', async () => {
            chart = await createEnterpriseChart({
                data: [{ x: 'A', low: 47, high: 53 }],
                legend: { enabled: false },
                axes: { x: { type: 'category' }, y: { type: 'number', min: 0, max: 100 } },
                series: [
                    {
                        type: 'range-bar',
                        xKey: 'x',
                        yLowKey: 'low',
                        yHighKey: 'high',
                        label: {
                            enabled: true,
                            placement: ['inside', 'outside'],
                            collision: { alwaysShow: false },
                        },
                    },
                ],
            });
            const labels = visibleLabels();
            // Anti-vacuous guard: both end labels must stay visible (neither hidden for failing inside).
            expect(labels.length).toBe(2);
            expect(overlaps(labels[0].box, labels[1].box)).toBe(false);
            // Exactly one end cascades outside; the other stays inside.
            expect(labels.filter((l) => l.placement?.startsWith('outside'))).toHaveLength(1);
        });

        // Default styling, so the snapshot also pins `outsideStyle` being applied to the escaped label.
        it('renders one label per short bar outside to avoid the inside collision', async () => {
            await renderAndSnapshot({
                data: [
                    { x: 'A', low: 44, high: 50 },
                    { x: 'B', low: 47, high: 53 },
                    { x: 'C', low: 50, high: 56 },
                ],
                legend: { enabled: false },
                padding: { top: 40, right: 40, bottom: 20, left: 40 },
                axes: { x: { type: 'category' }, y: { type: 'number', min: 0, max: 100 } },
                series: [
                    {
                        type: 'range-bar',
                        xKey: 'x',
                        yLowKey: 'low',
                        yHighKey: 'high',
                        label: { enabled: true, placement: ['inside', 'outside'] },
                    },
                ],
            });
        });
    });

    describe('range-bar reversed value axis', () => {
        // A reversed value axis puts low at the top of the bar, so the low label must render above the high label.
        const reversedLabelEnds = async (label: AgRangeBarSeriesOptions['label']) => {
            chart = await createEnterpriseChart({
                data: [{ x: 'A', low: 2, high: 8 }],
                legend: { enabled: false },
                padding: { top: 60, right: 40, bottom: 60, left: 40 },
                axes: { x: { type: 'category' }, y: { type: 'number', min: 0, max: 10, reverse: true } },
                series: [{ type: 'range-bar', xKey: 'x', yLowKey: 'low', yHighKey: 'high', label }],
            });
            const nodes = visibleLabelNodes<{ itemType: string }>();
            const low = nodes.find((node) => node.datum.itemType === 'low')?.getBBox();
            const high = nodes.find((node) => node.datum.itemType === 'high')?.getBBox();
            return { low, high };
        };

        it('places the low label above the high label (baked inside placement)', async () => {
            const { low, high } = await reversedLabelEnds({ enabled: true, placement: 'inside' });
            expect(low).toBeDefined();
            expect(high).toBeDefined();
            expect(low!.y).toBeLessThan(high!.y);
        });

        it('places the low label above the high label (placement cascade)', async () => {
            const { low, high } = await reversedLabelEnds({
                enabled: true,
                placement: ['outside', 'inside'],
                collision: { alwaysShow: false },
            });
            expect(low).toBeDefined();
            expect(high).toBeDefined();
            expect(low!.y).toBeLessThan(high!.y);
        });
    });

    // Range-area labels are point-anchored, so `outside`/`inside` map per datum onto compass directions.
    describe('range-area label placement', () => {
        /** The datum a range-area label is drawn for. */
        type LabelDatum = { itemType: string; placement?: string; valueSide: string };
        /** A visible label node's resolved placement, band side, and rendered box. */
        type PlacedLabelInfo = { placement?: string; side: string; box: Box };
        /** Range-area's engine output, in the plot-local coordinates its anchor points also use. */
        type RangeAreaPlacedLabel = {
            y: number;
            height: number;
            placement?: string;
            datum: { itemType: string; point: { y: number } };
        };
        const placedLabelData = () => getPlacedLabelData<RangeAreaPlacedLabel>(chart);

        const placedLabels = async (options: AgChartOptions): Promise<PlacedLabelInfo[]> => {
            chart?.destroy();
            chart = await createEnterpriseChart(options);
            return visibleLabelNodes<LabelDatum>().map((node) => ({
                placement: node.datum.placement,
                side: node.datum.valueSide,
                box: node.getBBox(),
            }));
        };

        const narrowBand = (label: AgRangeAreaSeriesOptions['label']): AgChartOptions => ({
            data: [{ x: 'A', low: 46, high: 54 }],
            legend: { enabled: false },
            padding: { top: 40, right: 40, bottom: 20, left: 40 },
            axes: { x: { type: 'category' }, y: { type: 'number', min: 0, max: 100 } },
            series: [
                { type: 'range-area', xKey: 'x', yLowKey: 'low', yHighKey: 'high', label: { enabled: true, ...label } },
            ],
        });

        // A band too narrow for both end labels, so the second must treat its sibling as an obstacle.
        it('cascades one sibling label outside instead of dropping or overlapping it inside', async () => {
            const labels = await placedLabels(
                narrowBand({ enabled: true, placement: ['inside', 'outside'], collision: { alwaysShow: false } })
            );
            // Anti-vacuous guard: both end labels stay visible (neither hidden for failing inside).
            expect(labels).toHaveLength(2);
            expect(overlaps(labels[0].box, labels[1].box)).toBe(false);
            // Both resolved a vertical placement, and exactly one of them cascaded outside.
            expect(labels.filter((l) => l.placement === 'bottom' || l.placement === 'top')).toHaveLength(2);
            const outside = labels.filter((l) => (l.placement === 'top') === (l.side === 'high'));
            expect(outside).toHaveLength(1);
        });

        // A dense band of long labels: every candidate collides, so `alwaysShow` decides the outcome.
        const crowded = (collision: AgChartLabelCollisionOptions): AgChartOptions => ({
            data: Array.from({ length: 12 }, (_, i) => ({ x: `Category ${i}`, low: 40 + i, high: 44 + i })),
            legend: { enabled: false },
            axes: { x: { type: 'category' }, y: { type: 'number', min: 0, max: 100 } },
            series: [
                {
                    type: 'range-area',
                    xKey: 'x',
                    yLowKey: 'low',
                    yHighKey: 'high',
                    label: {
                        enabled: true,
                        formatter: () => 'A very long range-area label',
                        placement: ['outside', 'inside'],
                        collision,
                    },
                },
            ],
        });

        it('drops labels that fit nowhere when alwaysShow is false, keeps them when true', async () => {
            const hidden = await placedLabels(crowded({ alwaysShow: false }));
            const kept = await placedLabels(crowded({ alwaysShow: true }));
            expect(hidden.length).toBeLessThan(kept.length);
            expect(kept).toHaveLength(24);
        });

        it('collides multi-line labels by the box their styler draws', async () => {
            const options = (label: object): AgChartOptions => ({
                data: Array.from({ length: 30 }, (_, i) => {
                    const low = 40 + 20 * Math.sin(i / 2.5);
                    return { x: `Category ${i}`, low, high: low + 20 };
                }),
                legend: { enabled: false },
                axes: { x: { type: 'category' }, y: { type: 'number', min: 0, max: 100 } },
                series: [
                    {
                        type: 'range-area',
                        xKey: 'x',
                        yLowKey: 'low',
                        yHighKey: 'high',
                        label: { enabled: true, ...label },
                    },
                ],
            });
            const shownWith = (label: object) => shownLabelNodes(options(label));
            const unboxed = await shownWith(multiLineLabel());
            expect(overlappingLinePairs(unboxed)).toBe(0);
            const unboxedShown = shownLabels(unboxed);
            const boxedShown = shownLabels(await shownWith(multiLineLabel(LABEL_BOX)));
            expect(boxedShown.length).toBeLessThan(unboxedShown.length);

            const styledBox = await shownWith(multiLineLabel({ itemStyler: () => LABEL_BOX }));
            expect(shownLabels(styledBox)).toEqual(boxedShown);
            const styledUnboxed = await shownWith(multiLineLabel({ ...LABEL_BOX, itemStyler: () => NO_LABEL_BOX }));
            expect(shownLabels(styledUnboxed)).toEqual(unboxedShown);
            expect(overlappingLinePairs(styledUnboxed)).toBe(0);
        });

        // The high value sits on the axis maximum, so its outside label overflows into the top padding.
        it.each([
            [undefined, 1],
            [true, 2],
            [false, 1],
        ])(
            'keeps an outside label overflowing the series area only when seriesArea is true (%s)',
            async (seriesArea, expected) => {
                const labels = await placedLabels({
                    ...narrowBand({
                        enabled: true,
                        placement: 'outside',
                        collision: { alwaysShow: false, collideWith: { seriesArea } },
                    }),
                    data: [{ x: 'A', low: 20, high: 100 }],
                });
                expect(labels).toHaveLength(expected);
            }
        );

        // `low > high` draws the low value above the high value, so each label's facing side flips: the
        // `high` label of an inverted datum must render below its own stroke, not above it.
        it('places every outside label clear of the band, including on an inverted datum', async () => {
            await placedLabels({
                data: [
                    { x: 'A', low: 20, high: 80 },
                    { x: 'B', low: 80, high: 20 },
                ],
                legend: { enabled: false },
                padding: { top: 40, right: 40, bottom: 20, left: 40 },
                axes: { x: { type: 'category' }, y: { type: 'number', min: 0, max: 100 } },
                series: [
                    {
                        type: 'range-area',
                        xKey: 'x',
                        yLowKey: 'low',
                        yHighKey: 'high',
                        invertedStyle: { enabled: true },
                        label: { enabled: true, placement: 'outside', collision: overflowSeriesArea },
                    },
                ],
            });
            const placed = placedLabelData();
            expect(placed).toHaveLength(4);
            const anchorYs = placed.map((label) => label.datum.point.y);
            const bandMidY = (Math.min(...anchorYs) + Math.max(...anchorYs)) / 2;
            for (const label of placed) {
                const anchorY = label.datum.point.y;
                if (anchorY < bandMidY) {
                    // Upper stroke: the label sits entirely above its anchor.
                    expect(label.placement).toBe('top');
                    expect(label.y + label.height).toBeLessThanOrEqual(anchorY);
                } else {
                    expect(label.placement).toBe('bottom');
                    expect(label.y).toBeGreaterThanOrEqual(anchorY);
                }
            }
            // Anti-vacuous guard: the inverted datum's `high` label is the one on the lower stroke.
            const invertedHigh = placed.filter(
                (label) => label.datum.itemType === 'high' && label.placement === 'bottom'
            );
            expect(invertedHigh).toHaveLength(1);
        });

        // A label sits `gap + spacing` from its anchor, `gap` reaching the outside of the marker's stroke, so it never
        // lands on its own marker.
        it('offsets an outside label from its marker by the marker radius, half its stroke and label.spacing', async () => {
            const markerSize = 20;
            const strokeWidth = 4;
            const spacing = 12;
            await placedLabels({
                data: [{ x: 'A', low: 20, high: 80 }],
                legend: { enabled: false },
                padding: { top: 60, right: 40, bottom: 20, left: 40 },
                axes: { x: { type: 'category' }, y: { type: 'number', min: 0, max: 100 } },
                series: [
                    {
                        type: 'range-area',
                        xKey: 'x',
                        yLowKey: 'low',
                        yHighKey: 'high',
                        marker: { enabled: true, size: markerSize, strokeWidth },
                        label: { enabled: true, placement: 'outside', spacing },
                    },
                ],
            });
            expect(topLabelAnchorGap({ placedLabelData: getPlacedLabelData(chart) })).toBeCloseTo(
                markerSize / 2 + strokeWidth / 2 + spacing,
                5
            );
        });

        it('reports the resolved coarse placement to the label itemStyler', async () => {
            const captured: (string | undefined)[] = [];
            const itemStyler = (params: { placement?: string }) => {
                captured.push(params.placement);
                return {};
            };
            await placedLabels(
                narrowBand({
                    enabled: true,
                    placement: ['inside', 'outside'],
                    collision: { alwaysShow: false },
                    itemStyler,
                })
            );
            expect(new Set(captured)).toEqual(new Set(['inside', 'outside']));
        });

        // These pin what renders, not just the resolved placement, so a label drawn in the wrong spot still fails.
        describe('rendered placement fallback', () => {
            // Bands narrow enough that the two end labels cannot both sit inside at the theme's spacing.
            const cascadeBands = (
                placement: AgRangeAreaSeriesLabelPlacement | AgRangeAreaSeriesLabelPlacement[]
            ): AgChartOptions => ({
                data: [
                    { x: 'A', low: 46, high: 54 },
                    { x: 'B', low: 44, high: 56 },
                    { x: 'C', low: 47, high: 53 },
                ],
                legend: { enabled: false },
                padding: { top: 40, right: 40, bottom: 40, left: 40 },
                axes: { x: { type: 'category' }, y: { type: 'number', min: 0, max: 100 } },
                series: [
                    {
                        type: 'range-area',
                        xKey: 'x',
                        yLowKey: 'low',
                        yHighKey: 'high',
                        label: {
                            enabled: true,
                            placement,
                            collision: { alwaysShow: false, ...overflowSeriesArea },
                        },
                    },
                ],
            });
            const isOutside = (l: { placement?: string; side: string }) =>
                (l.placement === 'top') === (l.side === 'high');

            it('drops the colliding sibling label when inside is the only placement', async () => {
                const labels = await placedLabels(cascadeBands('inside'));
                // Two of the six end labels have nowhere to go once their sibling claims the inside slot.
                expect(labels).toHaveLength(4);
                expect(labels.filter(isOutside)).toHaveLength(0);
                await compareImageSnapshot(chart, ctx);
            });

            it('keeps both sibling labels by cascading one outside when a fallback is offered', async () => {
                const labels = await placedLabels(cascadeBands(['inside', 'outside']));
                // Same data as above: the two labels dropped there are recovered outside their bands.
                expect(labels).toHaveLength(6);
                expect(labels.filter(isOutside)).toHaveLength(2);
                await compareImageSnapshot(chart, ctx);
            });

            // Labels too long for either candidate are dropped rather than overlapped, leaving visible gaps.
            it('drops labels whose every placement candidate collides', async () => {
                const labels = await placedLabels({
                    data: Array.from({ length: 8 }, (_, i) => ({ x: `Category ${i}`, low: 42 + i, high: 50 + i })),
                    legend: { enabled: false },
                    padding: { top: 40, right: 40, bottom: 40, left: 40 },
                    axes: { x: { type: 'category' }, y: { type: 'number', min: 0, max: 100 } },
                    series: [
                        {
                            type: 'range-area',
                            xKey: 'x',
                            yLowKey: 'low',
                            yHighKey: 'high',
                            label: {
                                enabled: true,
                                placement: ['outside', 'inside'],
                                formatter: () => 'A very long range-area label',
                                collision: { alwaysShow: false },
                            },
                        },
                    ],
                });
                // All three cascade outcomes must be present, so the render shows each of them: some
                // labels keep `outside`, some fall back to `inside`, and the rest are dropped.
                expect(labels.filter(isOutside).length).toBeGreaterThan(0);
                expect(labels.filter((l) => !isOutside(l)).length).toBeGreaterThan(0);
                expect(labels.length).toBeLessThan(16);
                await compareImageSnapshot(chart, ctx);
            });
        });
    });

    describe('markers of range-area series without labels', () => {
        it.each([
            ['moves a label off', true, 'bottom'],
            ['keeps a label over the hidden marker of', false, 'top'],
        ])('%s the high item', async (_, highMarker, placement) => {
            chart = await createEnterpriseChart({
                axes: {
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left', min: 0, max: 10 },
                },
                series: [
                    {
                        type: 'range-area',
                        data: [{ x: 'C', low: 1, high: 5.6 }],
                        xKey: 'x',
                        yLowKey: 'low',
                        yHighKey: 'high',
                        item: { high: { marker: { enabled: highMarker, size: 30 } } },
                    },
                    {
                        type: 'scatter',
                        data: [{ x: 'C', value: 5, label: 'Label' }],
                        xKey: 'x',
                        yKey: 'value',
                        labelKey: 'label',
                        label: { enabled: true, placement: ['top', 'bottom'] },
                    },
                ],
            });

            expect(getPlacedLabelData<{ placement: string }>(chart, 1).map((p) => p.placement)).toEqual([placement]);
        });
    });

    // Labels reaching over the corner of a large square marker, where its nominal circle leaves room.
    describe('marker outlines', () => {
        // Styled, a small circle series draws its marker through the itemStyler.
        const drawn = (shape: 'circle' | 'square', styled: boolean) =>
            styled
                ? { shape: 'circle' as const, size: 4, itemStyler: () => ({ shape, size: 40 }) }
                : { shape, size: 40 };

        it.each([false, true])(
            'range-area: moves a label off the corner of a square marker (styled: %s)',
            async (styled) => {
                chart = await createEnterpriseChart({
                    legend: { enabled: false },
                    axes: {
                        x: { type: 'number', position: 'bottom', min: 0, max: 10 },
                        y: { type: 'number', position: 'left', min: 0, max: 10 },
                    },
                    series: [
                        {
                            type: 'range-area',
                            data: [{ x: 5, low: 5, high: 9 }],
                            xKey: 'x',
                            yLowKey: 'low',
                            yHighKey: 'high',
                            marker: { enabled: true, ...drawn('square', styled) },
                            label: { enabled: true, formatter: () => 'A' },
                        },
                        {
                            type: 'scatter',
                            data: [{ x: 5.7, y: 5.7, l: 'Label' }],
                            xKey: 'x',
                            yKey: 'y',
                            labelKey: 'l',
                            size: 4,
                            label: {
                                enabled: true,
                                placement: ['bottom-left', 'top-right'],
                                truncate: false,
                                wrapping: 'never',
                                collision: { alwaysShow: false },
                            },
                        },
                    ],
                });
                expect(getPlacedLabelData<{ placement?: string }>(chart, 1).map((l) => l.placement)).toEqual([
                    'top-right',
                ]);
            }
        );

        // One datum's markers are styled apart: each label nearby clears the larger marker, not its sibling.
        it.each([
            { large: 'low', at: { x: 5.7, y: 5.7 }, placement: ['bottom-left', 'top-right'], expected: 'top-right' },
            { large: 'high', at: { x: 4.3, y: 8.3 }, placement: ['top-right', 'bottom-left'], expected: 'bottom-left' },
        ])('range-area: moves a label off the corner of a $large marker larger than its sibling', async (c) => {
            chart = await createEnterpriseChart({
                legend: { enabled: false },
                axes: {
                    x: { type: 'number', position: 'bottom', min: 0, max: 10 },
                    y: { type: 'number', position: 'left', min: 0, max: 10 },
                },
                series: [
                    {
                        type: 'range-area',
                        data: [{ x: 5, low: 5, high: 9 }],
                        xKey: 'x',
                        yLowKey: 'low',
                        yHighKey: 'high',
                        marker: { enabled: true, shape: 'square', size: 4, itemStyler: () => ({}) },
                        item: { [c.large]: { marker: { size: 40 } } },
                        label: { enabled: true, formatter: () => 'A' },
                    },
                    {
                        type: 'scatter',
                        data: [{ ...c.at, l: 'Label' }],
                        xKey: 'x',
                        yKey: 'y',
                        labelKey: 'l',
                        size: 4,
                        label: {
                            enabled: true,
                            placement: c.placement,
                            truncate: false,
                            wrapping: 'never',
                            collision: { alwaysShow: false },
                        },
                    },
                ],
            } as AgChartOptions);
            expect(getPlacedLabelData<{ placement?: string }>(chart, 1).map((l) => l.placement)).toEqual([c.expected]);
        });

        // A diamond series whose `styler` draws squares: the label must clear the square, not the diamond.
        const DIAMOND = { shape: 'diamond', size: 40 } as const;
        const SQUARE = { shape: 'square', size: 40 } as const;
        const MARKER = { enabled: true, ...DIAMOND };
        it.each<[string, object]>([
            ['line', { type: 'line', yKey: 'y', marker: MARKER, styler: () => ({ marker: SQUARE }) }],
            ['area', { type: 'area', yKey: 'y', marker: MARKER, styler: () => ({ marker: SQUARE }) }],
            ['scatter', { type: 'scatter', yKey: 'y', labelKey: 'l', ...DIAMOND, styler: () => SQUARE }],
            [
                'bubble',
                {
                    type: 'bubble',
                    yKey: 'y',
                    sizeKey: 's',
                    labelKey: 'l',
                    shape: 'diamond',
                    minSize: 40,
                    maxSize: 40,
                    styler: () => ({ shape: 'square' }),
                },
            ],
            [
                'range-area',
                {
                    type: 'range-area',
                    yLowKey: 'y',
                    yHighKey: 'high',
                    marker: MARKER,
                    styler: () => ({ item: { low: { marker: SQUARE }, high: { marker: SQUARE } } }),
                },
            ],
        ])('%s: moves a label off the corner of the square a series styler draws', async (_type, series) => {
            chart = await createEnterpriseChart({
                legend: { enabled: false },
                axes: {
                    x: { type: 'number', position: 'bottom', min: 0, max: 10 },
                    y: { type: 'number', position: 'left', min: 0, max: 10 },
                },
                series: [
                    {
                        data: [{ x: 5, y: 5, high: 9, s: 1, l: 'A' }],
                        xKey: 'x',
                        label: { enabled: true, formatter: () => 'A' },
                        ...(series as NonNullable<AgCartesianChartOptions['series']>[number]),
                    },
                    {
                        type: 'scatter',
                        data: [{ x: 5.7, ny: 5.7, l: 'Label' }],
                        xKey: 'x',
                        yKey: 'ny',
                        labelKey: 'l',
                        size: 4,
                        label: {
                            enabled: true,
                            placement: ['bottom-left', 'top-right'],
                            truncate: false,
                            wrapping: 'never',
                            collision: { alwaysShow: false },
                        },
                    },
                ],
            });
            expect(getPlacedLabelData<{ placement?: string }>(chart, 1).map((l) => l.placement)).toEqual(['top-right']);
        });

        // Both markers share a point; the diagonal placements land only on corners the circle misses.
        it.each([false, true])(
            'map-marker: hides a label that reaches over a square marker on every side (styled: %s)',
            async (styled) => {
                const site = { name: 'Site', lat: 52, lon: -1.5 };
                const markers = (shape: 'circle' | 'square'): AgChartOptions => ({
                    topology: ukTopology,
                    series: [
                        { type: 'map-shape-background' },
                        {
                            type: 'map-marker',
                            data: [site],
                            latitudeKey: 'lat',
                            longitudeKey: 'lon',
                            // Only series with labels contribute their markers as obstacles.
                            labelKey: 'name',
                            label: { enabled: true, placement: 'bottom' },
                            ...drawn(shape, styled),
                        },
                        {
                            type: 'map-marker',
                            data: [site],
                            latitudeKey: 'lat',
                            longitudeKey: 'lon',
                            labelKey: 'name',
                            size: 10,
                            label: {
                                enabled: true,
                                placement: ['top-right', 'top-left', 'bottom-right', 'bottom-left'],
                                spacing: 10,
                                collision: { alwaysShow: false },
                            },
                        },
                    ],
                });
                chart = await createEnterpriseChart(markers('circle'));
                expect(visibleLabelCount(2)).toBe(1);
                chart.destroy();
                chart = await createEnterpriseChart(markers('square'));
                expect(visibleLabelCount(2)).toBe(0);
            }
        );

        // State restyles the marker after the first render, but labels are placed from the resting marker.
        describe('marker restyled by state', () => {
            const SERIES_TYPES = ['line', 'area', 'scatter', 'bubble', 'range-area'] as const;
            /** Options of a `type` series drawing `marker`, with any `itemStyler` set where that series takes it. */
            const markerSeries = (
                type: (typeof SERIES_TYPES)[number],
                marker: { shape: string; size: number; itemStyler?: unknown }
            ) => {
                const { shape, size, ...styler } = marker;
                switch (type) {
                    case 'scatter':
                        return { type, yKey: 'y', labelKey: 'l', shape, size, ...styler };
                    case 'bubble':
                        return {
                            type,
                            yKey: 'y',
                            sizeKey: 's',
                            labelKey: 'l',
                            shape,
                            minSize: size,
                            maxSize: size,
                            ...styler,
                        };
                    case 'range-area':
                        return { type, yLowKey: 'y', yHighKey: 'high', marker: { enabled: true, ...marker } };
                    default:
                        return { type, yKey: 'y', marker: { enabled: true, ...marker } };
                }
            };
            const createRestyledChart = async (series: object) => {
                chart = await createEnterpriseChart({
                    legend: { enabled: false },
                    axes: {
                        x: { type: 'number', position: 'bottom', min: 0, max: 10 },
                        y: { type: 'number', position: 'left', min: 0, max: 10 },
                    },
                    // Declared last and clear of axis labels, so neither a raise nor the axes' relayout re-solves by chance.
                    series: [
                        {
                            type: 'scatter',
                            data: [{ x: 5.7, ny: 5.7, l: 'Label' }],
                            xKey: 'x',
                            yKey: 'ny',
                            labelKey: 'l',
                            size: 4,
                            label: {
                                enabled: true,
                                placement: ['bottom-left', 'top-right'],
                                truncate: false,
                                wrapping: 'never',
                                collision: { alwaysShow: false, collideWith: { axisLabels: true } },
                            },
                        },
                        {
                            data: [{ x: 5, y: 5, high: 9, s: 1, l: 'A' }],
                            xKey: 'x',
                            label: {
                                enabled: true,
                                formatter: () => 'A',
                                collision: { collideWith: { axisLabels: true } },
                            },
                            ...series,
                        },
                    ],
                } as AgCartesianChartOptions);
            };
            const neighbourPlacements = () =>
                getPlacedLabelData<{ placement?: string }>(chart, 0).map((l) => l.placement);
            const hoverNode = async (seriesIndex: number, nodeIndex: number) => {
                const { contentGroup } = getSeriesAt(chart, seriesIndex);
                const { nodeData } = getSeriesContextNodeData<{ point: { x: number; y: number } }>(chart, seriesIndex);
                const { point } = nodeData[nodeIndex];
                const { canvasX, canvasY } = Transformable.toCanvasPoint(contentGroup, point.x, point.y);
                await hoverAction(canvasX, canvasY)(chart);
                await waitForChartStability(chart);
            };
            const unhover = async () => {
                await hoverAction(1, 1)(chart);
                await waitForChartStability(chart, MIN_UNHIGHLIGHT_DELAY);
            };

            const bySelection = ({ selectionState }: { selectionState?: string }) =>
                selectionState === 'selected-item' ? SQUARE : DIAMOND;
            const select = async (selected: boolean) => {
                if (selected) {
                    const { id: seriesId, data } = deproxy(chart).series[1];
                    chart.setSelection([{ seriesId, itemId: data!.getItemIdFromIndex(0) }]);
                } else {
                    chart.clearSelection();
                }
                await waitForChartStability(chart);
            };

            it.each(SERIES_TYPES)('%s: keeps a label in place while a selection draws a square', async (type) => {
                await createRestyledChart({
                    ...markerSeries(type, { ...DIAMOND, itemStyler: bySelection }),
                    selection: { enabled: true },
                });
                expect(neighbourPlacements()).toEqual(['bottom-left']);
                await select(true);
                expect(neighbourPlacements()).toEqual(['bottom-left']);
                await select(false);
                expect(neighbourPlacements()).toEqual(['bottom-left']);
            });

            // No styler or selection: the highlight `size` alone resizes the marker.
            it.each(SERIES_TYPES)('%s: keeps a label in place while a highlight shrinks the square', async (type) => {
                await createRestyledChart({
                    ...markerSeries(type, SQUARE),
                    highlight: { unhighlightedSeries: { size: 4 } },
                });
                expect(neighbourPlacements()).toEqual(['top-right']);
                await hoverNode(0, 0);
                expect(neighbourPlacements()).toEqual(['top-right']);
                await unhover();
                expect(neighbourPlacements()).toEqual(['top-right']);
            });

            // A map marker's itemStyler result is cached per datum, so it is the highlight that restyles it here.
            it.each([
                ['with', { itemStyler: () => ({ fill: 'red' }) }],
                ['without', {}],
            ])(
                'map-marker: keeps a label hidden while a highlight shrinks the square it reaches over (%s an itemStyler)',
                async (_styled, styler) => {
                    const site = { name: 'Site', lat: 52, lon: -1.5 };
                    const far = { name: 'Far', lat: 54, lon: -3 };
                    chart = await createEnterpriseChart({
                        topology: ukTopology,
                        series: [
                            { type: 'map-shape-background' },
                            {
                                type: 'map-marker',
                                data: [site, far],
                                latitudeKey: 'lat',
                                longitudeKey: 'lon',
                                labelKey: 'name',
                                label: { enabled: true, placement: 'bottom' },
                                ...SQUARE,
                                ...styler,
                                highlight: { unhighlightedItem: { size: 4 } },
                            },
                            {
                                type: 'map-marker',
                                data: [site],
                                latitudeKey: 'lat',
                                longitudeKey: 'lon',
                                labelKey: 'name',
                                size: 10,
                                label: {
                                    enabled: true,
                                    placement: ['top-right', 'top-left', 'bottom-right', 'bottom-left'],
                                    spacing: 10,
                                    collision: { alwaysShow: false },
                                },
                            },
                        ],
                    } as AgChartOptions);
                    expect(visibleLabelCount(2)).toBe(0);
                    await hoverNode(1, 1);
                    expect(visibleLabelCount(2)).toBe(0);
                    await unhover();
                    expect(visibleLabelCount(2)).toBe(0);
                }
            );
        });

        // A styler that only recolours draws the same markers, so it must leave every label where it was.
        describe('colour-only styler', () => {
            type Styling = 'none' | 'itemStyler' | 'styler';
            const CASCADE = {
                enabled: true,
                placement: ['top', 'right', 'bottom', 'left'],
                collision: { alwaysShow: false },
            } as const;
            const RED = { fill: 'red' };
            const points = Array.from({ length: 24 }, (_, i) => ({
                x: i % 6,
                y: Math.floor(i / 6) + (i % 2) * 0.4,
                high: Math.floor(i / 6) + 2,
                size: 1 + (i % 5),
                name: `Item ${i}`,
            }));
            const cartesian = (series: object): AgChartOptions => ({
                legend: { enabled: false },
                axes: {
                    x: { type: 'number', position: 'bottom', min: -1, max: 6 },
                    y: { type: 'number', position: 'left', min: -1, max: 6 },
                },
                series: [series as NonNullable<AgCartesianChartOptions['series']>[number]],
            });
            const itemStyler = (styling: Styling) => (styling === 'itemStyler' ? { itemStyler: () => RED } : {});
            const styler = (styling: Styling, result: object) => (styling === 'styler' ? { styler: () => result } : {});
            const marker = (styling: Styling) => ({
                enabled: true,
                shape: 'square' as const,
                size: 14,
                ...itemStyler(styling),
            });
            const cases: Array<[string, (styling: Styling) => AgChartOptions, number]> = [
                [
                    'line',
                    (styling) =>
                        cartesian({
                            type: 'line',
                            data: points,
                            xKey: 'x',
                            yKey: 'y',
                            marker: marker(styling),
                            ...styler(styling, { marker: RED }),
                            label: CASCADE,
                        }),
                    0,
                ],
                [
                    'area',
                    (styling) =>
                        cartesian({
                            type: 'area',
                            data: points,
                            xKey: 'x',
                            yKey: 'y',
                            marker: marker(styling),
                            ...styler(styling, { marker: RED }),
                            label: CASCADE,
                        }),
                    0,
                ],
                [
                    'scatter',
                    (styling) =>
                        cartesian({
                            type: 'scatter',
                            data: points,
                            xKey: 'x',
                            yKey: 'y',
                            labelKey: 'name',
                            shape: 'square',
                            size: 14,
                            ...itemStyler(styling),
                            ...styler(styling, RED),
                            label: CASCADE,
                        }),
                    0,
                ],
                [
                    'bubble',
                    (styling) =>
                        cartesian({
                            type: 'bubble',
                            data: points,
                            xKey: 'x',
                            yKey: 'y',
                            sizeKey: 'size',
                            labelKey: 'name',
                            shape: 'square',
                            minSize: 6,
                            maxSize: 24,
                            ...itemStyler(styling),
                            ...styler(styling, RED),
                            label: CASCADE,
                        }),
                    0,
                ],
                [
                    'range-area',
                    (styling) =>
                        cartesian({
                            type: 'range-area',
                            data: points,
                            xKey: 'x',
                            yLowKey: 'y',
                            yHighKey: 'high',
                            marker: marker(styling),
                            ...styler(styling, { item: { low: { marker: RED }, high: { marker: RED } } }),
                            label: { ...CASCADE, placement: ['outside', 'inside'] },
                        }),
                    0,
                ],
                [
                    // Sized by `sizeKey`, so each drawn marker differs from the configured size. No series styler.
                    'map-marker',
                    (styling) => ({
                        topology: ukTopology,
                        series: [
                            { type: 'map-shape-background' },
                            {
                                type: 'map-marker',
                                data: points.map((d) => ({ ...d, lat: 52 + d.y * 0.15, lon: -1.5 + d.x * 0.15 })),
                                latitudeKey: 'lat',
                                longitudeKey: 'lon',
                                labelKey: 'name',
                                sizeKey: 'size',
                                shape: 'square',
                                size: 6,
                                maxSize: 24,
                                ...itemStyler(styling),
                                label: { ...CASCADE, placement: [...CASCADE.placement] },
                            } satisfies AgMapMarkerSeriesOptions,
                        ],
                    }),
                    1,
                ],
            ];
            const stylings = cases.flatMap(([name, options, index]) =>
                (['itemStyler', 'styler'] as const)
                    .filter((styling) => name !== 'map-marker' || styling === 'itemStyler')
                    .map((styling) => [name, styling, options, index] as const)
            );
            const placedBoxes = (index: number) =>
                getPlacedLabelData<Box & { text: unknown }>(chart, index).map(({ x, y, width, height, text }) => ({
                    x,
                    y,
                    width,
                    height,
                    text,
                }));

            it.each(stylings)('%s places the same labels with and without a colour-only %s', async (...args) => {
                const [, styling, options, index] = args;
                chart = await createEnterpriseChart(options('none'));
                const plain = placedBoxes(index);
                chart.destroy();
                chart = await createEnterpriseChart(options(styling));
                expect(placedBoxes(index)).toEqual(plain);
                expect(plain.length).toBeGreaterThan(0);
            });

            // Too dense to draw markers, so selection keeps them at size 0 until selected; too few to aggregate.
            const dense = Array.from({ length: 990 }, (_, i) => ({
                x: i,
                y: i % 3,
                high: 5 + (i % 3),
                name: i % 300 === 150 ? 'Item' : '',
            }));
            const denseSeries = {
                line: { type: 'line', yKey: 'y', styler: () => ({ marker: RED }) },
                area: { type: 'area', yKey: 'y', styler: () => ({ marker: RED }) },
                'range-area': {
                    type: 'range-area',
                    yLowKey: 'y',
                    yHighKey: 'high',
                    styler: () => ({ item: { low: { marker: RED }, high: { marker: RED } } }),
                },
            };
            // A line marker itemStyler sized hidden markers at 0 before, so only its series styler is compared.
            it.each([
                ['area', 'top', 'itemStyler'],
                ['area', 'inside', 'itemStyler'],
                ['range-area', 'outside', 'itemStyler'],
                ['range-area', 'inside', 'itemStyler'],
                ['line', 'top', 'styler'],
                ['area', 'top', 'styler'],
                ['area', 'inside', 'styler'],
                ['range-area', 'outside', 'styler'],
                ['range-area', 'inside', 'styler'],
            ] as const)(
                '%s places the same %s labels with and without a colour-only %s on hidden selectable markers',
                async (type, placement, styling) => {
                    const options = (s: Styling): AgChartOptions => {
                        const { styler: seriesStyler, ...series } = denseSeries[type];
                        return {
                            animation: { enabled: false },
                            legend: { enabled: false },
                            series: [
                                {
                                    ...series,
                                    ...(s === 'styler' ? { styler: seriesStyler } : {}),
                                    data: dense,
                                    xKey: 'x',
                                    selection: { enabled: true },
                                    marker: marker(s),
                                    label: {
                                        enabled: true,
                                        placement,
                                        formatter: ({ datum }: any) => datum.name,
                                        collision: { alwaysShow: true },
                                    },
                                } as NonNullable<AgCartesianChartOptions['series']>[number],
                            ],
                        };
                    };
                    chart = await createEnterpriseChart(options('none'));
                    const plain = placedBoxes(0);
                    chart.destroy();
                    chart = await createEnterpriseChart(options(styling));
                    expect(placedBoxes(0)).toEqual(plain);
                    expect(plain.length).toBeGreaterThan(0);
                }
            );
        });
    });
    // Funnel, cone funnel and pyramid value labels all cascade through the bar candidate list. Funnel and
    // pyramid place along the stage axis (`before`/`after`); cone funnel places across its divider
    // (`before`/`middle`/`after`) and along it (`start`/`center`/`end`).
    describe('funnel family', () => {
        const stageData = [
            { stage: 'Qualify', value: 7910 },
            { stage: 'Develop', value: 8170 },
            { stage: 'Propose', value: 7260 },
            { stage: 'Close', value: 4460 },
        ];

        type LabelDatum = { x: number; y: number; placement?: string; hidden?: boolean; text: unknown };

        const labelDatums = () => getSeriesContextNodeData<unknown, LabelDatum>(chart).labelData;

        const labelNodes = () => getSeriesSelectionNodes<Text>(chart, 'labelSelection');

        type StageChartOptions = { axes?: AgCartesianChartOptions['axes']; enableRtl?: boolean };

        const render = async (options: AgChartOptions) => {
            chart?.destroy();
            chart = await createEnterpriseChart(options);
        };

        /** Every stage's label anchor and resolved placement, in stage order. */
        const anchors = async (options: AgChartOptions) => {
            await render(options);
            return labelDatums().map(({ x, y, placement, hidden }) => ({ x, y, placement, hidden }));
        };

        const visibleCount = async (options: AgChartOptions) => {
            await render(options);
            return labelNodes().filter((node) => node.visible).length;
        };

        describe('funnel', () => {
            const options = (
                label: NonNullable<AgFunnelSeriesOptions['label']> = {},
                series: Partial<AgFunnelSeriesOptions> = {},
                chartOptions: StageChartOptions = {}
            ): AgChartOptions => ({
                data: stageData,
                legend: { enabled: false },
                padding: { top: 40, right: 80, bottom: 40, left: 80 },
                series: [
                    {
                        type: 'funnel',
                        stageKey: 'stage',
                        valueKey: 'value',
                        label: { enabled: true, ...label },
                        ...series,
                    },
                ],
                ...chartOptions,
            });

            const categoryAxes = (reverse: boolean): AgCartesianChartOptions['axes'] => ({
                x: { type: 'number' },
                y: { type: 'category', reverse },
            });

            it('renders the theme default exactly as an explicit inside-center placement', async () => {
                await expectPixelIdenticalAcrossUpdate(
                    ctx,
                    createEnterpriseChart,
                    options(),
                    options({ placement: 'inside-center' })
                );
            });

            it('places inside-start and inside-end at opposite ends of the stage axis', async () => {
                const centre = await anchors(options());
                const start = await anchors(options({ placement: 'inside-start' }));
                const end = await anchors(options({ placement: 'inside-end' }));

                expect(start.map((label) => label.placement)).toEqual(stageData.map(() => 'inside-start'));
                for (const [index, label] of start.entries()) {
                    expect(label.y).toBeLessThan(centre[index].y);
                    expect(end[index].y).toBeGreaterThan(centre[index].y);
                    expect(label.x).toBeCloseTo(centre[index].x, 5);
                }
            });

            it('reports only funnel placements to the label itemStyler', async () => {
                const captured: (string | undefined)[] = [];
                const itemStyler = (params: { placement?: string }) => {
                    captured.push(params.placement);
                    return {};
                };
                await render(
                    options({
                        placement: ['outside-start', 'inside-center'],
                        collision: { alwaysShow: false },
                        itemStyler,
                    })
                );
                expect(captured.length).toBeGreaterThan(0);
                for (const placement of captured) {
                    expect(['outside-start', 'inside-center']).toContain(placement);
                }
            });

            it('swaps the two sides when the category axis is reversed', async () => {
                const centre = await anchors(options({}, {}, { axes: categoryAxes(false) }));
                const start = await anchors(options({ placement: 'inside-start' }, {}, { axes: categoryAxes(false) }));
                const reversedCentre = await anchors(options({}, {}, { axes: categoryAxes(true) }));
                const reversedStart = await anchors(
                    options({ placement: 'inside-start' }, {}, { axes: categoryAxes(true) })
                );

                for (const [index, label] of start.entries()) {
                    expect(label.y).toBeLessThan(centre[index].y);
                    expect(reversedStart[index].y).toBeGreaterThan(reversedCentre[index].y);
                }
            });

            it('places along the horizontal axis for a horizontal funnel', async () => {
                const centre = await anchors(options({}, { direction: 'horizontal' }));
                const start = await anchors(options({ placement: 'inside-start' }, { direction: 'horizontal' }));

                for (const [index, label] of start.entries()) {
                    expect(label.x).toBeLessThan(centre[index].x);
                    expect(label.y).toBeCloseTo(centre[index].y, 5);
                }
            });

            const bars = () => getSeriesContextNodeData<Box>(chart).nodeData;

            it('places before and after either side of the bar, across the value axis', async () => {
                const outsideBefore = await anchors(options({ placement: 'outside-before' }));
                const insideBefore = await anchors(options({ placement: 'inside-before' }));
                const insideAfter = await anchors(options({ placement: 'inside-after' }));
                const outsideAfter = await anchors(options({ placement: 'outside-after' }));

                expect(outsideBefore.map((label) => label.placement)).toEqual(stageData.map(() => 'outside-before'));
                for (const [index, bar] of bars().entries()) {
                    const left = bar.x;
                    const right = bar.x + bar.width;
                    const centreY = bar.y + bar.height / 2;
                    expect(outsideBefore[index].x).toBeLessThan(left);
                    expect(insideBefore[index].x).toBeGreaterThan(left);
                    expect(insideBefore[index].x).toBeLessThan(bar.x + bar.width / 2);
                    expect(insideAfter[index].x).toBeGreaterThan(bar.x + bar.width / 2);
                    expect(insideAfter[index].x).toBeLessThan(right);
                    expect(outsideAfter[index].x).toBeGreaterThan(right);
                    for (const label of [outsideBefore, insideBefore, insideAfter, outsideAfter]) {
                        expect(label[index].y).toBeCloseTo(centreY, 5);
                    }
                }
            });

            it('places before above and after below the bar on a horizontal funnel', async () => {
                const before = await anchors(options({ placement: 'outside-before' }, { direction: 'horizontal' }));
                const after = await anchors(options({ placement: 'outside-after' }, { direction: 'horizontal' }));

                for (const [index, bar] of bars().entries()) {
                    expect(before[index].y).toBeLessThan(bar.y);
                    expect(after[index].y).toBeGreaterThan(bar.y + bar.height);
                    expect(before[index].x).toBeCloseTo(bar.x + bar.width / 2, 5);
                    expect(after[index].x).toBeCloseTo(bar.x + bar.width / 2, 5);
                }
            });

            it('mirrors before and after under RTL on a vertical funnel, but not on a horizontal one', async () => {
                const vertical = await anchors(options({ placement: 'outside-before' }, {}, { enableRtl: true }));
                expect(vertical.map((label) => label.placement)).toEqual(stageData.map(() => 'outside-after'));
                for (const [index, bar] of bars().entries()) {
                    expect(vertical[index].x).toBeGreaterThan(bar.x + bar.width);
                }

                const horizontal = await anchors(
                    options({ placement: 'outside-before' }, { direction: 'horizontal' }, { enableRtl: true })
                );
                expect(horizontal.map((label) => label.placement)).toEqual(stageData.map(() => 'outside-before'));
                for (const [index, bar] of bars().entries()) {
                    expect(horizontal[index].y).toBeLessThan(bar.y);
                }
            });

            it('keeps before and after in place when the category axis is reversed', async () => {
                const before = await anchors(
                    options({ placement: 'outside-before' }, {}, { axes: categoryAxes(false) })
                );
                const reversed = await anchors(
                    options({ placement: 'outside-before' }, {}, { axes: categoryAxes(true) })
                );

                expect(reversed.map((label) => label.placement)).toEqual(stageData.map(() => 'outside-before'));
                for (const [index, label] of before.entries()) {
                    expect(reversed[index].x).toBeCloseTo(label.x, 5);
                }
            });

            it('positions each placement of a mixed cascade against its own axis', async () => {
                const cascade = (formatter: () => string, overlap: boolean) =>
                    options({
                        placement: ['outside-before', 'inside-start'],
                        formatter,
                        collision: { alwaysShow: false, collideWith: { seriesArea: overlap, axisLabels: overlap } },
                    });
                // The widest stage spans the series area, so only ignoring it and the axis labels keeps every label outside.
                const fitting = await anchors(cascade(() => 'A', true));
                const fittingBars = bars();
                const overflowing = await anchors(cascade(() => 'A very long funnel stage label', false));
                const overflowingBars = bars();

                expect(fitting.map((label) => label.placement)).toEqual(stageData.map(() => 'outside-before'));
                expect(overflowing.map((label) => label.placement)).toEqual(stageData.map(() => 'inside-start'));
                for (const [index, label] of fitting.entries()) {
                    expect(label.x).toBeLessThan(fittingBars[index].x);
                    expect(label.y).toBeCloseTo(fittingBars[index].y + fittingBars[index].height / 2, 5);
                }
                for (const [index, label] of overflowing.entries()) {
                    const bar = overflowingBars[index];
                    expect(label.x).toBeCloseTo(bar.x + bar.width / 2, 5);
                    expect(label.y).toBeLessThan(bar.y + bar.height / 2);
                    expect(label.y).toBeGreaterThan(bar.y);
                }
            });

            it('styles an inside placement differently from an outside one', async () => {
                const visibleFills = () => labelNodes().flatMap((node) => (node.visible ? [node.fill] : []));
                await render(options({ placement: 'inside-center' }));
                const inside = visibleFills();
                await render(options({ placement: 'outside-start' }));
                const outside = visibleFills();

                expect(new Set(inside).size).toBe(1);
                expect(new Set(outside).size).toBe(1);
                expect(inside[0]).not.toBe(outside[0]);
            });

            it('drops a hideable outside label overflowing the series area and keeps it when allowed', async () => {
                const overflowing = (seriesArea: boolean) =>
                    options({
                        placement: 'outside-start',
                        collision: { alwaysShow: false, collideWith: { seriesArea } },
                    });

                expect(await visibleCount(overflowing(false))).toBeLessThan(stageData.length);
                expect(await visibleCount(overflowing(true))).toBe(stageData.length);
            });

            it('hides colliding labels only while they are hideable', async () => {
                const crowded = (alwaysShow: boolean) =>
                    options({
                        placement: 'outside-end',
                        formatter: () => 'A very long funnel stage label',
                        collision: { alwaysShow },
                    });

                expect(await visibleCount(crowded(false))).toBeLessThan(stageData.length);
                expect(await visibleCount(crowded(true))).toBe(stageData.length);
            });

            it('hides more labels as the collision threshold grows', async () => {
                const spaced = (threshold: number) =>
                    options({
                        placement: 'inside-center',
                        formatter: () => 'Stage',
                        collision: { alwaysShow: false, threshold },
                    });

                expect(await visibleCount(spaced(0))).toBeGreaterThan(await visibleCount(spaced(200)));
            });

            it('drops a hideable outside label overlapping the neighbouring stage', async () => {
                // Taller than the gap between stages, with the series area allowed: only the stage above is left.
                const overlapping = (shapes?: boolean) =>
                    options({
                        placement: 'outside-start',
                        formatter: () => 'A',
                        fontSize: 30,
                        collision: { alwaysShow: false, collideWith: { seriesArea: true, shapes } },
                    });

                expect(await visibleCount(overlapping())).toBe(0);
                expect(await visibleCount(overlapping(true))).toBeGreaterThan(0);
            });

            it('cascades to the first placement that fits', async () => {
                // `outside-start` on every stage collides with the neighbouring stage's bar, so the
                // cascade falls through to the inside candidate rather than dropping the label.
                const cascaded = await anchors(
                    options({
                        placement: ['outside-start', 'inside-center'],
                        formatter: () => 'A very long funnel stage label',
                        collision: { alwaysShow: false },
                    })
                );
                expect(cascaded.some((label) => label.placement === 'inside-center')).toBe(true);
                expect(cascaded.every((label) => label.hidden !== true)).toBe(true);
            });
        });

        describe('cone funnel', () => {
            const CONE_PLACEMENTS: AgConeFunnelSeriesLabelPlacement[] = [
                'start-before',
                'start-center',
                'start-after',
                'middle-before',
                'middle-center',
                'middle-after',
                'end-before',
                'end-center',
                'end-after',
            ];

            const options = (
                label: NonNullable<AgConeFunnelSeriesOptions['label']> = {},
                series: Partial<AgConeFunnelSeriesOptions> = {},
                chartOptions: StageChartOptions = {}
            ): AgChartOptions => ({
                data: stageData,
                legend: { enabled: false },
                padding: { top: 40, right: 80, bottom: 40, left: 80 },
                series: [
                    {
                        type: 'cone-funnel',
                        stageKey: 'stage',
                        valueKey: 'value',
                        label: { enabled: true, ...label },
                        ...series,
                    },
                ],
                ...chartOptions,
            });

            it('renders the theme default exactly as an explicit start-center placement', async () => {
                await expectPixelIdenticalAcrossUpdate(
                    ctx,
                    createEnterpriseChart,
                    options(),
                    options({ placement: 'start-center' })
                );
            });

            it('renders all nine placements at distinct anchors', async () => {
                const seen = new Set<string>();
                for (const placement of CONE_PLACEMENTS) {
                    const [first] = await anchors(options({ placement }));
                    seen.add(`${first.x.toFixed(2)},${first.y.toFixed(2)}`);
                }
                expect(seen.size).toBe(CONE_PLACEMENTS.length);
            });

            // Without series-area padding, the first divider's `start-before` label overflows the series area.
            it.each([
                [undefined, 3],
                [false, 3],
                [true, 4],
            ])(
                'drops a hideable divider label overflowing the series area unless seriesArea is true (%s)',
                async (seriesArea, expected) => {
                    const count = await visibleCount({
                        ...options({
                            placement: 'start-before',
                            collision: { alwaysShow: false, collideWith: { seriesArea } },
                        }),
                        seriesArea: { padding: { top: 0, bottom: 0 } },
                    });
                    expect(count).toBe(expected);
                }
            );

            it('keeps a middle placement visible with alwaysShow off', async () => {
                const middle = await anchors(options({ placement: 'middle-center', collision: { alwaysShow: false } }));
                expect(middle.every((label) => label.hidden !== true)).toBe(true);
            });

            it('swaps before and after under RTL when the dividers span the horizontal axis', async () => {
                const ltr = await anchors(options({ placement: 'start-before' }));
                const rtl = await anchors(options({ placement: 'start-before' }, {}, { enableRtl: true }));

                expect(ltr.map((label) => label.placement)).toEqual(stageData.map(() => 'start-before'));
                expect(rtl.map((label) => label.placement)).toEqual(stageData.map(() => 'start-after'));
            });

            it('mirrors start and end, but not before and after, under RTL when the dividers span the vertical axis', async () => {
                const horizontal = (chartOptions: StageChartOptions = {}) =>
                    options({ placement: 'start-before' }, { direction: 'horizontal' }, chartOptions);
                const ltr = await anchors(horizontal());
                const rtl = await anchors(horizontal({ enableRtl: true }));

                expect(rtl.map((label) => label.placement)).toEqual(stageData.map(() => 'end-before'));
                for (const [index, label] of ltr.entries()) {
                    expect(rtl[index].x).toBeGreaterThan(label.x);
                    expect(rtl[index].y).toBeCloseTo(label.y, 5);
                }
            });

            it('runs before to after down a vertical divider', async () => {
                const along = (placement: AgConeFunnelSeriesLabelPlacement) =>
                    anchors(options({ placement }, { direction: 'horizontal' }));
                const before = await along('start-before');
                const after = await along('start-after');

                for (const [index, label] of before.entries()) {
                    expect(label.y).toBeLessThan(after[index].y);
                    expect(label.x).toBeCloseTo(after[index].x, 5);
                }
            });

            it('does not warn for the theme default placement', async () => {
                await render(options());
                expectWarningsCalls().toEqual([]);
            });
        });

        describe('pyramid', () => {
            const options = (
                label: NonNullable<AgPyramidSeriesOptions['label']> = {},
                series: Partial<AgPyramidSeriesOptions> = {},
                chartOptions: StageChartOptions = {}
            ): AgChartOptions => ({
                data: stageData,
                legend: { enabled: false },
                padding: { top: 40, right: 80, bottom: 40, left: 80 },
                series: [
                    {
                        type: 'pyramid',
                        stageKey: 'stage',
                        valueKey: 'value',
                        label: { enabled: true, ...label },
                        ...series,
                    },
                ],
                ...chartOptions,
            });

            const stageLabels = () => getEnterpriseSelectionNodes<Text>(chart, 'stageLabelSelection');

            it('renders the theme default exactly as an explicit inside-center placement', async () => {
                await expectPixelIdenticalAcrossUpdate(
                    ctx,
                    createEnterpriseChart,
                    options(),
                    options({ placement: 'inside-center' })
                );
            });

            it('places inside-start and inside-end at opposite ends of the stage axis', async () => {
                const centre = await anchors(options());
                const start = await anchors(options({ placement: 'inside-start' }));
                const end = await anchors(options({ placement: 'inside-end' }));

                for (const [index, label] of start.entries()) {
                    expect(label.y).toBeLessThan(centre[index].y);
                    expect(end[index].y).toBeGreaterThan(centre[index].y);
                }
            });

            it('reports only pyramid placements to the label itemStyler', async () => {
                const captured: (string | undefined)[] = [];
                const itemStyler = (params: { placement?: string }) => {
                    captured.push(params.placement);
                    return {};
                };
                await render(
                    options({
                        placement: ['outside-start', 'inside-center'],
                        collision: { alwaysShow: false },
                        itemStyler,
                    })
                );
                expect(captured.length).toBeGreaterThan(0);
                for (const placement of captured) {
                    expect(['outside-start', 'inside-center']).toContain(placement);
                }
            });

            it('places along the horizontal axis for a horizontal pyramid', async () => {
                const centre = await anchors(options({}, { direction: 'horizontal' }));
                const start = await anchors(options({ placement: 'inside-start' }, { direction: 'horizontal' }));

                for (const [index, label] of start.entries()) {
                    expect(label.x).toBeLessThan(centre[index].x);
                }
            });

            const stageNodes = () =>
                getSeriesContextNodeData<{
                    x: number;
                    y: number;
                    top: number;
                    right: number;
                    bottom: number;
                    left: number;
                }>(chart).nodeData;

            it('places before and after either side of the stage, across the value axis', async () => {
                const outsideBefore = await anchors(options({ placement: 'outside-before' }));
                const insideBefore = await anchors(options({ placement: 'inside-before' }));
                const insideAfter = await anchors(options({ placement: 'inside-after' }));
                const outsideAfter = await anchors(options({ placement: 'outside-after' }));

                expect(outsideBefore.map((label) => label.placement)).toEqual(stageData.map(() => 'outside-before'));
                for (const [index, stage] of stageNodes().entries()) {
                    const halfWidth = Math.max(stage.top, stage.bottom) / 2;
                    expect(outsideBefore[index].x).toBeLessThan(stage.x - halfWidth);
                    expect(insideBefore[index].x).toBeGreaterThan(stage.x - halfWidth);
                    expect(insideBefore[index].x).toBeLessThan(stage.x);
                    expect(insideAfter[index].x).toBeGreaterThan(stage.x);
                    expect(insideAfter[index].x).toBeLessThan(stage.x + halfWidth);
                    expect(outsideAfter[index].x).toBeGreaterThan(stage.x + halfWidth);
                    for (const label of [outsideBefore, insideBefore, insideAfter, outsideAfter]) {
                        expect(label[index].y).toBeCloseTo(stage.y, 5);
                    }
                }
            });

            it('places before above and after below the stage on a horizontal pyramid', async () => {
                const before = await anchors(options({ placement: 'outside-before' }, { direction: 'horizontal' }));
                const after = await anchors(options({ placement: 'outside-after' }, { direction: 'horizontal' }));

                for (const [index, stage] of stageNodes().entries()) {
                    const halfHeight = Math.max(stage.left, stage.right) / 2;
                    expect(before[index].y).toBeLessThan(stage.y - halfHeight);
                    expect(after[index].y).toBeGreaterThan(stage.y + halfHeight);
                    expect(before[index].x).toBeCloseTo(stage.x, 5);
                }
            });

            it('mirrors before and after under RTL on a vertical pyramid, but not on a horizontal one', async () => {
                const vertical = await anchors(options({ placement: 'outside-before' }, {}, { enableRtl: true }));
                expect(vertical.map((label) => label.placement)).toEqual(stageData.map(() => 'outside-after'));
                for (const [index, stage] of stageNodes().entries()) {
                    expect(vertical[index].x).toBeGreaterThan(stage.x);
                }

                const horizontal = await anchors(
                    options({ placement: 'outside-before' }, { direction: 'horizontal' }, { enableRtl: true })
                );
                expect(horizontal.map((label) => label.placement)).toEqual(stageData.map(() => 'outside-before'));
                for (const [index, stage] of stageNodes().entries()) {
                    expect(horizontal[index].y).toBeLessThan(stage.y);
                }
            });

            it('styles an inside placement differently from an outside one', async () => {
                await render(options({ placement: 'inside-center' }));
                const inside = labelNodes().map((node) => node.fill);
                await render(options({ placement: 'outside-end' }));
                const outside = labelNodes().map((node) => node.fill);

                expect(inside[0]).not.toBe(outside[0]);
            });

            it('anchors a centred value label on the centre of its stage', async () => {
                const labels = await anchors(options({ placement: 'inside-center' }));
                const stages = getSeriesContextNodeData<{ x: number; y: number }>(chart).nodeData;

                for (const [index, label] of labels.entries()) {
                    expect(label.x).toBeCloseTo(stages[index].x);
                    expect(label.y).toBeCloseTo(stages[index].y);
                }
            });

            it('bounds the fitted text of a tapering stage to the width where the text sits', async () => {
                const text = 'A very long pyramid stage label';
                await render(options({ placement: 'inside-center', formatter: () => text, truncate: true }));
                const lineCounts = labelNodes().map((node) => String(node.text).split('\n').length);

                // The apex stage is the narrowest across its label's own band, so its label wraps the
                // hardest, while the base stage is wide enough to keep the text on one line.
                expect(lineCounts[0]).toBeGreaterThan(lineCounts.at(-1)!);
                expect(String(labelNodes().at(-1)!.text)).toBe(text);
            });

            it('keeps the stage labels identical across value label placements', async () => {
                await render(options({ placement: 'inside-center' }));
                const centred = stageLabels().map(({ x, y, text }) => ({ x, y, text: String(text) }));
                await render(options({ placement: 'outside-end', spacing: 40 }));
                const outside = stageLabels().map(({ x, y, text }) => ({ x, y, text: String(text) }));

                expect(outside).toEqual(centred);
            });
        });
    });

    describe('sankey', () => {
        const data = [
            { from: 'Alpha source with a long name', to: 'An interior node with a very long label', size: 10 },
            { from: 'Beta', to: 'Another long interior label here', size: 6 },
            { from: 'An interior node with a very long label', to: 'Gamma destination', size: 10 },
            { from: 'Another long interior label here', to: 'Gamma destination', size: 6 },
            { from: 'Gamma destination', to: 'Delta end of the long flow', size: 16 },
        ];
        const options = (label: AgSankeySeriesOptions['label']): AgChartOptions => ({
            data,
            series: [{ type: 'sankey', fromKey: 'from', toKey: 'to', sizeKey: 'size', label }],
        });
        // The text of a drawn label is a string for the plain labels this series draws.
        const drawnLabels = () =>
            visibleLabelNodes()
                .filter((node) => node.text !== '')
                .map((node) => ({ text: String(node.text), getBBox: () => node.getBBox() }));
        const overlappingPairs = () => {
            const boxes = drawnLabels().map((node) => node.getBBox());
            let pairs = 0;
            for (let i = 0; i < boxes.length; i++) {
                for (let j = i + 1; j < boxes.length; j++) {
                    if (overlaps(boxes[i], boxes[j])) pairs++;
                }
            }
            return pairs;
        };
        // Bespoke: the size is set after preparation, which the factory would overwrite with the default canvas size.
        const render = async (opts: AgChartOptions, width = 520, height = 360) => {
            chart?.destroy();
            prepareEnterpriseTestOptions(opts);
            chart = AgCharts.create({ ...opts, width, height });
            await waitForChartStability(chart);
        };
        const plunker = (): AgChartOptions => ({
            ...options({ placement: 'center' }),
            title: { text: 'Centre placement' },
        });
        const interiorText = () => drawnLabels().find((node) => node.text.startsWith('An interior'))?.text;

        it('runs a label past its column even when it cannot run past whole', async () => {
            await render(plunker(), 480, 400);
            const runningWhole = interiorText();
            await render(plunker(), 479, 400);
            expect(interiorText()?.length).toBeGreaterThanOrEqual(runningWhole!.length - 2);
        });

        it('keeps centred labels running past their column clear of each other', async () => {
            await render(options({ placement: 'center' }));
            expect(drawnLabels().length).toBeGreaterThan(0);
            expect(overlappingPairs()).toBe(0);
        });

        it('shrinks the label running past its column rather than the one within its own column', async () => {
            await render(options({ placement: 'center', wrapping: 'never' }));
            const texts = drawnLabels().map((node) => node.text);
            expect(texts).toContain('Alpha source with a…');
            expect(texts).not.toContain('An interior node with a very long label');
            expect(texts.some((text) => text.startsWith('An interior') && text.endsWith('…'))).toBe(true);
        });

        it('rewraps a colliding label onto more lines rather than hiding it', async () => {
            await render(options({ placement: 'center', wrapping: 'on-space' }));
            const interior = drawnLabels().filter((node) => node.text.startsWith('An interior'));
            expect(interior).toHaveLength(1);
            expect(interior[0].text).toContain('\n');
            expect(overlappingPairs()).toBe(0);
        });

        it('reserves the box an itemStyler gives each label', async () => {
            await render(options({ itemStyler: () => ({ padding: 24, fill: 'white' }) }));
            expect(drawnLabels().length).toBeGreaterThan(0);
            expect(overlappingPairs()).toBe(0);
        });

        describe('collision threshold', () => {
            const lone = (collision: AgChartLabelCollisionOptions): AgChartOptions => ({
                data: [{ from: 'A long source name', to: 'A long destination name', size: 1 }],
                series: [{ type: 'sankey', fromKey: 'from', toKey: 'to', sizeKey: 'size', label: { collision } }],
            });

            it('leaves a label with nothing nearby untouched', async () => {
                await render(lone({ threshold: 40 }));
                expect(drawnLabels().map((node) => node.text)).toEqual([
                    'A long source name',
                    'A long destination name',
                ]);
            });

            it('keeps labels at least the threshold apart', async () => {
                const threshold = 12;
                await render(options({ placement: 'center', collision: { threshold } }));
                const boxes = drawnLabels().map((node) => node.getBBox());
                expect(boxes.length).toBeGreaterThan(1);
                const grown = boxes.map(({ x, y, width, height }) => ({
                    x: x - threshold,
                    y: y - threshold,
                    width: width + 2 * threshold,
                    height: height + 2 * threshold,
                }));
                const close = grown.flatMap((a, i) => boxes.filter((b, j) => j !== i && overlaps(a, b)));
                expect(close).toEqual([]);
            });
        });

        describe('when a label cannot shrink clear of a collision', () => {
            const colliding = 'An interior node with a very long label';
            const shortSource = data.map((d) => (d.from.startsWith('Alpha') ? { ...d, from: 'Alpha source' } : d));
            const unshrinkable = (collision: AgChartLabelCollisionOptions): AgChartOptions => ({
                ...options({ placement: 'center', wrapping: 'never', truncate: false, collision }),
                data: shortSource,
            });

            it('hides it by default', async () => {
                await render(unshrinkable({}));
                const texts = drawnLabels().map((node) => node.text);
                expect(texts).toContain('Alpha source');
                expect(texts).not.toContain(colliding);
            });

            it('keeps it when alwaysShow is true', async () => {
                await render(unshrinkable({ alwaysShow: true }));
                expect(drawnLabels().map((node) => node.text)).toContain(colliding);
            });
        });

        it('renders centred labels shrunk clear of each other', async () => {
            await render(options({ placement: 'center' }));
            await compareImageSnapshot(chart, ctx);
        });
    });

    describe('own shape obstacles', () => {
        const barData = [
            { x: 'A', y: 10, low: 2, high: 8 },
            { x: 'B', y: -4, low: 3, high: 9 },
            { x: 'C', y: 6, low: 1, high: 5 },
        ];
        const binData = [1, 2, 2, 3, 3, 3, 7, 8].map((x) => ({ x }));
        const orientation: AgChartLabelOrientation[] = ['horizontal', 'vertical'];
        // An orientation array on a label that is never hidden resolves only its orientation.
        const orientationLabel = { orientation, collision: { alwaysShow: true } };
        const cascade = ['inside-center', 'outside-end'] as AgWaterfallSeriesLabelPlacement[];
        const waterfall = (label: object): AgChartOptions => ({
            data: barData,
            series: [
                {
                    type: 'waterfall',
                    xKey: 'x',
                    yKey: 'y',
                    item: {
                        positive: { label: { enabled: true, ...label } },
                        negative: { label: { enabled: true, ...label } },
                    },
                },
            ],
        });
        const rangeBar = (label: object): AgChartOptions => ({
            data: barData,
            series: [
                { type: 'range-bar', xKey: 'x', yLowKey: 'low', yHighKey: 'high', label: { enabled: true, ...label } },
            ],
        });

        // Range-bar's empty-text route is not covered: `buildBarLabelData` drops empty labels, so it emits no datum.
        it.each<[string, 'positioned' | 'orientation', AgChartOptions]>([
            ['waterfall', 'positioned', waterfall({ placement: cascade })],
            ['waterfall', 'orientation', waterfall({ placement: 'inside-center', ...orientationLabel })],
            ['range-bar', 'positioned', rangeBar({ placement: ['inside', 'outside'] })],
            ['range-bar', 'orientation', rangeBar({ placement: 'inside', ...orientationLabel })],
            [
                'funnel',
                'positioned',
                {
                    data: [
                        { stage: 'Qualify', value: 7910 },
                        { stage: 'Develop', value: 8170 },
                        { stage: 'Close', value: 4460 },
                    ],
                    series: [
                        {
                            type: 'funnel',
                            stageKey: 'stage',
                            valueKey: 'value',
                            label: { enabled: true, placement: ['outside-start', 'inside-center'] },
                        },
                    ],
                },
            ],
            [
                'sankey',
                'positioned',
                {
                    data: [
                        { from: 'A', to: 'B', size: 10 },
                        { from: 'A', to: 'C', size: 6 },
                        { from: 'B', to: 'D', size: 10 },
                    ],
                    series: [{ type: 'sankey', fromKey: 'from', toKey: 'to', sizeKey: 'size' }],
                },
            ],
            [
                'bar',
                'orientation',
                {
                    data: barData,
                    series: [
                        {
                            type: 'bar',
                            xKey: 'x',
                            yKey: 'y',
                            label: { placement: 'inside-center', ...orientationLabel },
                        },
                    ],
                },
            ],
            [
                'histogram',
                'orientation',
                {
                    data: binData,
                    series: [
                        { type: 'histogram', xKey: 'x', label: { placement: 'inside-center', ...orientationLabel } },
                    ],
                },
            ],
        ])(
            'gives each %s label on the %s route exactly one owned shape, its own bar',
            async (_type, route, options) => {
                chart = await createEnterpriseChart(options);
                const series = getSeriesAt(chart);
                const obstacles = getSeriesLabelObstacles(chart);
                const labels = series.getLabelData();

                expect(labels.length).toBeGreaterThan(0);
                expect(labels.map((d) => (d.positionedCandidates == null ? 'orientation' : 'positioned'))).toEqual(
                    labels.map(() => route)
                );
                const ownShapes = labels.map(({ entityIndex, ownBox }) => {
                    const owned = obstacles.filter(
                        (o) => o.category === 'shape' && o.sourceId === series.id && o.entityIndex === entityIndex
                    );
                    const bar = owned[0]?.box;
                    const onOwnBar =
                        bar != null &&
                        ownBox != null &&
                        ownBox.x >= bar.x &&
                        ownBox.y >= bar.y &&
                        ownBox.x + ownBox.width <= bar.x + bar.width &&
                        ownBox.y + ownBox.height <= bar.y + bar.height;
                    return { owned: owned.length, onOwnBar };
                });
                expect(ownShapes).toEqual(labels.map(() => ({ owned: 1, onOwnBar: true })));
            }
        );
    });

    // Each threshold sits between the gap from a label to the neighbouring shape and the gap to the
    // neighbouring label, so only the shape can collide.
    describe('neighbouring-shape threshold', () => {
        const rangeData = ['Q1', 'Q2', 'Q3', 'Q4'].map((q, index) => {
            const high = 40 + index * 8;
            return { q, al: 5, ah: high, bl: 5, bh: high, cl: 5, ch: high, dl: 5, dh: high };
        });

        it.each([
            {
                name: 'ignored inside a grouped range bar',
                options: {
                    data: rangeData,
                    series: ['a', 'b', 'c', 'd'].map((key) => ({
                        type: 'range-bar',
                        direction: 'horizontal',
                        xKey: 'q',
                        yLowKey: `${key}l`,
                        yHighKey: `${key}h`,
                        itemPadding: 0,
                        label: { enabled: true, placement: 'inside', collision: { threshold: 5 } },
                    })),
                },
                expected: [8, 8, 8, 8],
            },
            {
                name: 'ignored inside a waterfall bar',
                options: {
                    data: Array.from({ length: 16 }, (_, index) => ({ q: `Q${index}`, v: index % 2 === 0 ? 20 : -8 })),
                    axes: { y: { type: 'category', position: 'left', paddingInner: 0.02 } },
                    series: [
                        {
                            type: 'waterfall',
                            direction: 'horizontal',
                            xKey: 'q',
                            yKey: 'v',
                            label: { enabled: true, placement: 'inside-center', collision: { threshold: 12 } },
                        },
                    ],
                },
                expected: [16],
            },
            {
                name: 'ignored inside a funnel stage',
                options: {
                    data: Array.from({ length: 10 }, (_, index) => ({ s: `S${index}`, v: 100 - index * 8 })),
                    series: [
                        {
                            type: 'funnel',
                            stageKey: 's',
                            valueKey: 'v',
                            spacingRatio: 0.02,
                            label: { enabled: true, placement: 'inside-center', collision: { threshold: 20 } },
                        },
                    ],
                },
                expected: [10],
            },
        ])('$name', async ({ options, expected }) => {
            chart = await createEnterpriseChart({
                width: 460,
                height: 600,
                title: { text: 'Inside labels' },
                ...options,
            } as AgChartOptions);
            const counts = expected.map((_, index) => getVisibleLabelNodes(chart, index).length);
            expect(counts).toEqual(expected);
            await compareImageSnapshot(chart, ctx);
        });
    });
});
