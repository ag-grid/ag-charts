import { afterEach, describe, expect, it } from 'vitest';

import { type RotatableText, Transformable } from 'ag-charts-core';
import type {
    AgBarSeriesLabelPlacement,
    AgCartesianChartOptions,
    AgChartInstance,
    AgChartLabelOrientation,
    AgHistogramSeriesLabelPlacement,
    AgLineSeriesOptions,
    AgScatterSeriesOptions,
} from 'ag-charts-types';

import { AgCharts } from '../../../api/agCharts';
import { getAxisLabelNodes } from '../../test/axisAccessors';
import { expectPixelIdenticalAcrossUpdate } from '../../test/bigintExamples';
import {
    getPlacedLabelData,
    getSeriesLabelObstacles,
    getVisibleLabelTextNodes,
} from '../../test/communitySeriesAccessors';
import { overlappingLinePairs } from '../../test/drawnLines';
import { getSeriesContextNodeData, getSeriesSelectionNodes } from '../../test/seriesAccessors';
import { LABEL_BOX, NO_LABEL_BOX, multiLineLabel, shownLabels } from '../../test/styledLabelBox';
import {
    IMAGE_SNAPSHOT_DEFAULTS,
    PATTERN_SNAPSHOT_DEFAULTS,
    compareImageSnapshot,
    createChart,
    deproxy,
    expectWarningsCalls,
    getVisibleLabelNodes,
    prepareTestOptions,
    setupMockCanvas,
    setupMockConsole,
    topLabelAnchorGap,
    waitForChartStability,
} from '../../test/utils';

// Placements differ per series type, so these option objects are built untyped and passed through to
// `createChart` unchecked.
type LabelCollisionConfig = {
    placement?: string[];
    collision?: {
        threshold?: number;
        alwaysShow?: boolean;
        collideWith?: object;
    };
    spacing?: number;
    truncate?: boolean;
};

const PLACED_LABEL_STRATEGIES: Record<string, LabelCollisionConfig> = {
    'keep overlapping (alwaysShow: true)': {
        placement: ['top', 'bottom'],
        collision: { alwaysShow: true },
        truncate: false,
    },
    'reposition top-bottom': {
        placement: ['top', 'bottom'],
        collision: { alwaysShow: false },
        truncate: false,
    },
    'reposition left-right': {
        placement: ['left', 'right'],
        collision: { alwaysShow: false },
        truncate: false,
    },
    'reposition all directions': {
        placement: ['top', 'bottom', 'left', 'right', 'top-left', 'top-right', 'bottom-left', 'bottom-right'],
        collision: { alwaysShow: false },
        truncate: false,
    },
    'reposition with min spacing': {
        placement: ['top', 'bottom'],
        collision: { alwaysShow: false, threshold: 3 },
        truncate: false,
    },
};

// Scatter and bubble label at their own fixed `label.placement` and ignore the candidates, so
// `alwaysShow` is the only meaningful axis for marker series.
const MARKER_LABEL_STRATEGIES: Record<string, LabelCollisionConfig> = {
    'keep overlapping (alwaysShow: true)': { collision: { alwaysShow: true } },
    'hide on collision (alwaysShow: false, default)': { collision: { alwaysShow: false } },
};

type LabelBox = { x: number; y: number; width: number; height: number };

// The visible labels' bounding boxes for a series, used by the cross-series obstacle tests to assert one
// series' labels clear another's.
const seriesVisibleLabelBoxes = (chart: AgChartInstance, seriesIndex: number) =>
    getVisibleLabelTextNodes(chart, seriesIndex).map((node): LabelBox => node.getBBox());

describe('label collision avoidance', () => {
    setupMockConsole();

    let chart: AgChartInstance;
    const ctx = setupMockCanvas();

    afterEach(() => {
        chart?.destroy();
    });

    const renderAndSnapshot = async (options: object, defaults = IMAGE_SNAPSHOT_DEFAULTS) => {
        chart = await createChart(options);
        await compareImageSnapshot(chart, ctx, defaults);
    };

    const placedLabelPlacements = () => getPlacedLabelData(chart);

    const renderedLabelTexts = () => getVisibleLabelNodes(chart).map((node) => node.text);

    const expectAllEllipsised = (fullText: string) => {
        const texts = renderedLabelTexts();
        expect(texts.length).toBeGreaterThan(0);
        for (const rendered of texts) {
            expect(rendered).not.toBe(fullText);
            expect(rendered.endsWith('…')).toBe(true);
        }
    };

    const cartesianAxes = {
        x: { position: 'bottom', type: 'number' },
        y: { position: 'left', type: 'number' },
    };

    // Dense series so adjacent labels overlap at the default canvas size and exercise the engine.
    const lineData = Array.from({ length: 90 }, (_, i) => ({ x: i, y: 50 + 30 * Math.sin(i / 2.5) }));
    const markerData = Array.from({ length: 60 }, (_, i) => ({
        x: i % 6,
        y: i % 9,
        size: 4 + (i % 4),
        label: `Point ${i}`,
    }));

    // Three points close enough that their padded label boxes overlap; used by the alwaysShow and
    // threshold acceptance suites to force a collision at a known, tight spacing.
    const closeData = [
        { x: 10, y: 50 },
        { x: 11, y: 50 },
        { x: 12, y: 50 },
    ];
    const tightAxes = {
        x: { position: 'bottom', type: 'number', min: 0, max: 24 },
        y: { position: 'left', type: 'number' },
    };

    const renderPlaced = async (label: object) => {
        const options: any = {
            data: closeData,
            legend: { enabled: false },
            axes: tightAxes,
            series: [
                {
                    type: 'line',
                    xKey: 'x',
                    yKey: 'y',
                    marker: { enabled: true, size: 6 },
                    label: {
                        enabled: true,
                        formatter: ({ value }: any) => String(value),
                        placement: 'top',
                        // A padded, filled box forces the labels to collide at this tight spacing (as in
                        // the box-footprint suite above), independent of `collision.alwaysShow`.
                        fill: 'white',
                        padding: 20,
                        ...label,
                    },
                },
            ],
        };
        chart = await createChart(options);
        return getPlacedLabelData(chart);
    };

    describe('line series', () => {
        const data = lineData;

        for (const [name, config] of Object.entries(PLACED_LABEL_STRATEGIES)) {
            it(`renders with ${name}`, async () => {
                await renderAndSnapshot({
                    data,
                    legend: { enabled: false },
                    axes: cartesianAxes,
                    series: [
                        {
                            type: 'line',
                            xKey: 'x',
                            yKey: 'y',
                            marker: { enabled: true, size: 6 },
                            label: {
                                enabled: true,
                                formatter: ({ value }: any) => value.toFixed(1),
                                ...config,
                            },
                        },
                    ],
                });
            });
        }
    });

    describe('area series', () => {
        const data = lineData;

        for (const [name, config] of Object.entries(PLACED_LABEL_STRATEGIES)) {
            it(`renders with ${name}`, async () => {
                await renderAndSnapshot({
                    data,
                    legend: { enabled: false },
                    axes: cartesianAxes,
                    series: [
                        {
                            type: 'area',
                            xKey: 'x',
                            yKey: 'y',
                            marker: { enabled: true, size: 6 },
                            label: {
                                enabled: true,
                                formatter: ({ value }: any) => value.toFixed(1),
                                ...config,
                            },
                        },
                    ],
                });
            });
        }
    });

    // A user placement must override the theme default placement list.
    describe('multi-line labels', () => {
        const shownWith = async (type: 'line' | 'scatter' | 'bubble', labelOptions: object) => {
            chart?.destroy();
            const label = { enabled: true, ...labelOptions };
            const markerKeys = type === 'line' ? {} : { labelKey: 'y', ...(type === 'bubble' && { sizeKey: 'x' }) };
            const series = { type, xKey: 'x', yKey: 'y', ...markerKeys, label };
            const options: object = {
                data: lineData,
                legend: { enabled: false },
                axes: cartesianAxes,
                series: [series],
            };
            chart = await createChart(options);
            return getVisibleLabelTextNodes(chart);
        };

        it.each(['line', 'scatter', 'bubble'] as const)('%s: collides by the box their styler draws', async (type) => {
            const unboxed = await shownWith(type, multiLineLabel());
            expect(overlappingLinePairs(unboxed)).toBe(0);
            const unboxedShown = shownLabels(unboxed);
            const boxedShown = shownLabels(await shownWith(type, multiLineLabel(LABEL_BOX)));
            expect(boxedShown.length).toBeLessThan(unboxedShown.length);

            const styledBox = await shownWith(type, multiLineLabel({ itemStyler: () => LABEL_BOX }));
            expect(shownLabels(styledBox)).toEqual(boxedShown);
            const styledUnboxed = await shownWith(
                type,
                multiLineLabel({ ...LABEL_BOX, itemStyler: () => NO_LABEL_BOX })
            );
            expect(shownLabels(styledUnboxed)).toEqual(unboxedShown);
            expect(overlappingLinePairs(styledUnboxed)).toBe(0);
        });
    });

    describe('placement defaults', () => {
        // Clear of the x-axis ends, so no label leaves the series area sideways.
        const sparseData = Array.from({ length: 5 }, (_, i) => ({ x: i + 1, y: 50 }));

        const placedLabels = () => getPlacedLabelData(chart);

        const render = async (type: 'line' | 'area', placement?: string | string[]) => {
            const options: any = {
                data: sparseData,
                legend: { enabled: false },
                axes: { ...cartesianAxes, x: { ...cartesianAxes.x, min: 0, max: sparseData.length + 1 } },
                series: [
                    {
                        type,
                        xKey: 'x',
                        yKey: 'y',
                        marker: { enabled: true, size: 6 },
                        label: {
                            enabled: true,
                            formatter: ({ value }: any) => String(value),
                            collision: { alwaysShow: true },
                            ...(placement == null ? {} : { placement }),
                        },
                    },
                ],
            };
            chart = await createChart(options);
            return placedLabels();
        };

        // The area's zero-based domain seats the flat data on the top edge, so `'top'` leaves the canvas.
        it.each([
            ['line', 'top', -1],
            ['area', 'bottom', 1],
        ] as const)('%s: takes the first default placement that fits (%s)', async (type, placement, side) => {
            const placed = await render(type);
            expect(placed.length).toBe(sparseData.length);
            for (const label of placed) {
                expect(label.placement).toBe(placement);
                expect(Math.sign(label.y - label.datum.point.y)).toBe(side);
            }
        });

        for (const type of ['line', 'area'] as const) {
            it(`${type}: honours a scalar placement over the theme default`, async () => {
                const placed = await render(type, 'bottom');
                expect(placed.length).toBe(sparseData.length);
                for (const label of placed) {
                    expect(label.placement).toBe('bottom');
                    expect(label.y).toBeGreaterThan(label.datum.point.y);
                }
            });

            it(`${type}: honours a directional scalar placement`, async () => {
                const placed = await render(type, 'right');
                expect(placed.length).toBe(sparseData.length);
                for (const label of placed) {
                    expect(label.placement).toBe('right');
                    expect(label.x).toBeGreaterThan(label.datum.point.x);
                }
            });
        }
    });

    // `inside` centres the label on the marker and fits its text to the marker, hiding text that
    // cannot fit — distinct from the directional placements, which offset the label off the marker.
    describe('inside placement (centre in marker, fit to marker)', () => {
        const sparseData = Array.from({ length: 5 }, (_, i) => ({ x: i, y: 50 }));

        const placedLabels = () => getPlacedLabelData(chart);

        const render = async (
            type: 'line' | 'area',
            opts: {
                markerSize?: number;
                markerEnabled?: boolean;
                placement?: string | string[];
                alwaysShow?: boolean;
                truncate?: boolean;
                text?: string;
            } = {}
        ) => {
            const {
                markerSize = 40,
                markerEnabled = true,
                placement = 'inside',
                alwaysShow = true,
                truncate,
                text,
            } = opts;
            const options: any = {
                data: sparseData,
                legend: { enabled: false },
                axes: cartesianAxes,
                series: [
                    {
                        type,
                        xKey: 'x',
                        yKey: 'y',
                        marker: { enabled: markerEnabled, size: markerSize },
                        label: {
                            enabled: true,
                            placement,
                            truncate,
                            formatter: ({ value }: any) => text ?? String(value),
                            collision: { alwaysShow },
                        },
                    },
                ],
            };
            chart = await createChart(options);
            return placedLabels();
        };

        for (const type of ['line', 'area'] as const) {
            it(`${type}: centres each label on its point when it fits the marker`, async () => {
                const placed = await render(type, { markerSize: 40 });
                expect(placed.length).toBe(sparseData.length);
                for (const label of placed) {
                    expect(label.placement).toBe('inside');
                    expect(label.x + label.width / 2).toBeCloseTo(label.datum.point.x, 0);
                    expect(label.y + label.height / 2).toBeCloseTo(label.datum.point.y, 0);
                }
            });

            it(`${type}: overflows a small marker at full text when alwaysShow is on`, async () => {
                const placed = await render(type, { markerSize: 4 });
                expect(placed.length).toBe(sparseData.length);
                for (const label of placed) {
                    expect(label.placement).toBe('inside');
                    expect(label.x + label.width / 2).toBeCloseTo(label.datum.point.x, 0);
                    expect(label.y + label.height / 2).toBeCloseTo(label.datum.point.y, 0);
                }
                expect(renderedLabelTexts()).toEqual(sparseData.map(() => '50'));
            });

            it(`${type}: centres inside labels on the point when the marker is disabled`, async () => {
                const placed = await render(type, { markerEnabled: false, markerSize: 40 });
                expect(placed.length).toBe(sparseData.length);
                for (const label of placed) {
                    expect(label.x + label.width / 2).toBeCloseTo(label.datum.point.x, 0);
                    expect(label.y + label.height / 2).toBeCloseTo(label.datum.point.y, 0);
                }
                expect(renderedLabelTexts()).toEqual(sparseData.map(() => '50'));
            });

            it(`${type}: hides labels whose text overflows a small marker when alwaysShow is off`, async () => {
                const placed = await render(type, { markerSize: 4, alwaysShow: false });
                expect(placed.length).toBe(0);
            });

            it(`${type}: ellipsises an overflowing label to the marker when truncate is set`, async () => {
                const text = 'Category value';
                const placed = await render(type, { markerSize: 60, truncate: true, text });
                expect(placed.length).toBe(sparseData.length);
                expectAllEllipsised(text);
            });

            it(`${type}: cascades an oversized inside label to a directional fallback`, async () => {
                // A small marker can't contain the full-size text, so a mixed list must reject the `inside`
                // candidate and cascade to a directional placement rather than leaving it overflowing inside.
                const placed = await render(type, {
                    markerSize: 4,
                    placement: ['inside', 'top', 'bottom'],
                });
                expect(placed.length).toBe(sparseData.length);
                for (const label of placed) {
                    expect(['top', 'bottom']).toContain(label.placement);
                }
            });

            it(`${type}: keeps a fitting inside label inside for a mixed list`, async () => {
                // The text fits the large marker, so the first (`inside`) candidate is chosen and the
                // directional fallback is never reached.
                const placed = await render(type, { markerSize: 40, placement: ['inside', 'top'] });
                expect(placed.length).toBe(sparseData.length);
                for (const label of placed) {
                    expect(label.placement).toBe('inside');
                }
            });
        }

        it('renders inside labels overflowing markers too small to contain them', async () => {
            await renderAndSnapshot({
                data: sparseData,
                legend: { enabled: false },
                axes: cartesianAxes,
                series: [
                    {
                        type: 'line',
                        xKey: 'x',
                        yKey: 'y',
                        marker: { enabled: true, size: 4 },
                        // Labels overflow onto the background, where the inside default is invisible.
                        label: {
                            enabled: true,
                            placement: 'inside',
                            insideStyle: { color: { ref: 'textColor' } },
                            formatter: ({ value }: any) => String(value),
                        },
                    },
                ],
            });
        });
    });

    // The engine reserves the larger of the two placement styles' box extents, so a boxed label's drawn
    // box has to be re-centred within that reservation instead of sitting flush to its top-left.
    describe('inside placement centres the drawn box on the marker', () => {
        const sparseData = [
            { x: 10, y: 50 },
            { x: 50, y: 50 },
            { x: 90, y: 50 },
        ];

        const drawnBoxesOnMarkers = () => {
            const nodes = getSeriesSelectionNodes<RotatableText>(chart, 'labelSelection');
            return getPlacedLabelData(chart).flatMap((placed, index) =>
                nodes[index] == null ? [] : [{ box: nodes[index].getBBox(), marker: placed.datum.point }]
            );
        };

        const render = async (type: 'line' | 'area' | 'scatter', labelStyle: object) => {
            const options: any = {
                data: sparseData,
                legend: { enabled: false },
                axes: cartesianAxes,
                series: [
                    {
                        type,
                        xKey: 'x',
                        yKey: 'y',
                        ...(type === 'scatter'
                            ? { labelKey: 'y', size: 100 }
                            : { marker: { enabled: true, size: 100 } }),
                        label: {
                            enabled: true,
                            placement: 'inside',
                            formatter: () => 'Ab',
                            collision: { alwaysShow: true },
                            ...labelStyle,
                        },
                    },
                ],
            };
            chart = await createChart(options);
            return drawnBoxesOnMarkers();
        };

        for (const type of ['line', 'area', 'scatter'] as const) {
            it(`${type}: centres a bordered box on the marker`, async () => {
                const placed = await render(type, {
                    fill: 'white',
                    padding: 4,
                    border: { stroke: 'black', strokeWidth: 6 },
                });
                expect(placed.length).toBe(sparseData.length);
                for (const { box, marker } of placed) {
                    expect(box.x + box.width / 2).toBeCloseTo(marker.x, 0);
                    expect(box.y + box.height / 2).toBeCloseTo(marker.y, 0);
                }
            });

            it(`${type}: centres the box when the placement styles' padding diverges`, async () => {
                const placed = await render(type, {
                    fill: 'white',
                    insideStyle: { padding: 2 },
                    outsideStyle: { padding: 20 },
                });
                expect(placed.length).toBe(sparseData.length);
                for (const { box, marker } of placed) {
                    expect(box.x + box.width / 2).toBeCloseTo(marker.x, 0);
                    expect(box.y + box.height / 2).toBeCloseTo(marker.y, 0);
                }
            });
        }

        it('renders bordered inside labels centred on their markers', async () => {
            await renderAndSnapshot({
                data: sparseData,
                legend: { enabled: false },
                axes: cartesianAxes,
                series: [
                    {
                        type: 'line',
                        xKey: 'x',
                        yKey: 'y',
                        marker: { enabled: true, size: 100, fill: 'lightsteelblue' },
                        label: {
                            enabled: true,
                            placement: 'inside',
                            formatter: () => 'Ab',
                            fill: 'white',
                            padding: 10,
                            border: { stroke: 'crimson', strokeWidth: 6 },
                            // The inside default resolves to the chart background, which is invisible on this white box.
                            insideStyle: { color: { ref: 'textColor' } },
                        },
                    },
                ],
            });
        });
    });

    // Three close parallel lines: the middle label collides top and bottom and falls through to `inside`,
    // where it fits the 23px marker rather than being dropped.
    describe('mixed directional/inside cascade (three parallel lines)', () => {
        const parallelLineData = [
            { x: 0, top: 58, mid: 50, bottom: 42 },
            { x: 1, top: 59, mid: 51, bottom: 43 },
            { x: 2, top: 60, mid: 52, bottom: 44 },
            { x: 3, top: 61, mid: 53, bottom: 45 },
            { x: 4, top: 62, mid: 54, bottom: 46 },
            { x: 5, top: 63, mid: 55, bottom: 47 },
            { x: 6, top: 64, mid: 56, bottom: 48 },
            { x: 7, top: 65, mid: 57, bottom: 49 },
        ];

        const lineSeries = (yKey: string, color: string) => ({
            type: 'line',
            xKey: 'x',
            yKey,
            stroke: color,
            marker: { enabled: true, size: 23, fill: color },
            label: {
                enabled: true,
                placement: ['top', 'bottom', 'inside'],
            },
        });

        it('cascades overlapping labels off their markers', async () => {
            await renderAndSnapshot({
                data: parallelLineData,
                legend: { enabled: false },
                axes: {
                    x: { type: 'number', position: 'bottom' },
                    // Wide fixed range compresses the pixel gap between the lines so their labels overlap.
                    y: { type: 'number', position: 'left', min: 0, max: 150 },
                },
                series: [
                    lineSeries('top', 'seagreen'),
                    lineSeries('mid', 'dodgerblue'),
                    lineSeries('bottom', 'tomato'),
                ],
            });
        });
    });

    // Marker series cascade a mixed `inside`+directional list: the label fits inside the marker when it can,
    // else falls back to a directional placement with full text. Scatter shares BubbleSeries' pipeline.
    describe('inside placement fallback cascade (marker series)', () => {
        // Three well-separated mid-height points: no inter-marker or inter-label collisions, so an
        // inside failure is isolated to the marker-fit test and directional fallbacks stay clear.
        const sparseData = [
            { x: 10, y: 50, size: 1, label: 'A' },
            { x: 50, y: 50, size: 1, label: 'B' },
            { x: 90, y: 50, size: 1, label: 'C' },
        ];

        const render = async (
            type: 'scatter' | 'bubble',
            opts: {
                markerSize: number;
                placement: string | string[];
                alwaysShow?: boolean;
                truncate?: boolean;
                text?: string;
            }
        ) => {
            const { markerSize, placement, alwaysShow, truncate, text } = opts;
            const options: any = {
                data: sparseData,
                legend: { enabled: false },
                axes: cartesianAxes,
                series: [
                    {
                        type,
                        xKey: 'x',
                        yKey: 'y',
                        labelKey: 'label',
                        ...(type === 'bubble'
                            ? { sizeKey: 'size', minSize: markerSize, maxSize: markerSize }
                            : { size: markerSize }),
                        label: {
                            enabled: true,
                            placement,
                            truncate,
                            ...(text == null ? {} : { formatter: () => text }),
                            ...(alwaysShow == null ? {} : { collision: { alwaysShow } }),
                        },
                    },
                ],
            };
            chart = await createChart(options);
            return placedLabelPlacements();
        };

        it('scatter: keeps the label inside when it fits the marker', async () => {
            const placed = await render('scatter', { markerSize: 100, placement: ['inside', 'top', 'bottom'] });
            expect(placed.length).toBe(sparseData.length);
            for (const label of placed) {
                expect(label.placement).toBe('inside');
            }
        });

        it('scatter: cascades to a directional fallback when the marker is too small', async () => {
            const placed = await render('scatter', { markerSize: 6, placement: ['inside', 'top', 'bottom'] });
            // No vanishing: every label renders at the directional fallback with full text.
            expect(placed.length).toBe(sparseData.length);
            for (const label of placed) {
                expect(label.placement).toBe('top');
            }
        });

        it('scatter: a lone inside placement still hides on a too-small marker (no fallback)', async () => {
            const placed = await render('scatter', { markerSize: 6, placement: 'inside' });
            expect(placed.length).toBe(0);
        });

        for (const type of ['scatter', 'bubble'] as const) {
            it(`${type}: a lone inside placement overflows a too-small marker when alwaysShow is on`, async () => {
                const placed = await render(type, { markerSize: 6, placement: 'inside', alwaysShow: true });
                expect(placed.length).toBe(sparseData.length);
                for (const label of placed) {
                    expect(label.placement).toBe('inside');
                }
                expect(renderedLabelTexts()).toEqual(sparseData.map(({ label }) => label));
            });

            it(`${type}: alwaysShow with truncate still ellipsises to the marker`, async () => {
                const text = 'Category value';
                const placed = await render(type, {
                    markerSize: 40,
                    placement: 'inside',
                    alwaysShow: true,
                    truncate: true,
                    text,
                });
                expect(placed.length).toBe(sparseData.length);
                expectAllEllipsised(text);
            });
        }

        it('bubble: cascades to a directional fallback when the marker is too small', async () => {
            const placed = await render('bubble', { markerSize: 6, placement: ['inside', 'top', 'bottom'] });
            expect(placed.length).toBe(sparseData.length);
            for (const label of placed) {
                expect(label.placement).toBe('top');
            }
        });

        // With a size range, small bubbles cascade their labels to top/bottom while large bubbles
        // keep them inside — none vanish.
        it('bubble: renders a mixed inside/top/bottom cascade across a size range', async () => {
            await renderAndSnapshot(
                {
                    data: [
                        { x: 1, y: 3, size: 1, label: 'Alpha' },
                        { x: 2, y: 5, size: 4, label: 'Bravo' },
                        { x: 3, y: 2, size: 8, label: 'Charlie' },
                        { x: 4, y: 6, size: 10, label: 'Delta' },
                        { x: 5, y: 4, size: 2, label: 'Echo' },
                        { x: 6, y: 7, size: 6, label: 'Foxtrot' },
                    ],
                    legend: { enabled: false },
                    axes: cartesianAxes,
                    series: [
                        {
                            type: 'bubble',
                            xKey: 'x',
                            yKey: 'y',
                            sizeKey: 'size',
                            labelKey: 'label',
                            minSize: 6,
                            maxSize: 60,
                            label: { enabled: true, placement: ['inside', 'top', 'bottom'] },
                        },
                    ],
                },
                PATTERN_SNAPSHOT_DEFAULTS
            );
        });
    });

    describe('series-area overflow (marker series)', () => {
        // A label spilling past the series area counts as a collision unless `collideWith.seriesArea` is true.
        const topEdgeData = [{ x: 5, y: 10, size: 4, label: 'Edge' }];
        const edgeAxes = {
            x: { position: 'bottom', type: 'number', min: 0, max: 10 },
            y: { position: 'left', type: 'number', min: 0, max: 10 },
        };

        const seriesOptions = (markerSize: number) => ({
            scatter: { labelKey: 'label', size: markerSize },
            bubble: { labelKey: 'label', sizeKey: 'size', minSize: markerSize, maxSize: markerSize },
            line: { marker: { enabled: true, size: markerSize } },
            area: { marker: { enabled: true, size: markerSize } },
        });

        const render = async (
            type: 'scatter' | 'bubble' | 'line' | 'area',
            opts: {
                seriesAreaPaddingTop?: number;
                placement?: string;
                markerSize?: number;
                seriesArea?: boolean;
            } = {}
        ) => {
            const { seriesAreaPaddingTop, placement = 'top', markerSize = 6, seriesArea } = opts;
            const options: any = {
                data: topEdgeData,
                legend: { enabled: false },
                padding: { top: 80, right: 10, bottom: 10, left: 10 },
                ...(seriesAreaPaddingTop == null ? {} : { seriesArea: { padding: { top: seriesAreaPaddingTop } } }),
                axes: edgeAxes,
                series: [
                    {
                        type,
                        xKey: 'x',
                        yKey: 'y',
                        ...seriesOptions(markerSize)[type],
                        label: {
                            enabled: true,
                            formatter: () => 'Edge',
                            placement,
                            collision: {
                                alwaysShow: false,
                                ...(seriesArea == null ? {} : { collideWith: { seriesArea } }),
                            },
                        },
                    },
                ],
            };
            chart = await createChart(options);
            return placedLabelPlacements();
        };

        // Over the animatable-node limit, so the update reuses the line's existing node data in place.
        it('line: drops a label overflowing the series area after seriesArea is updated to false', async () => {
            const data = Array.from({ length: 1001 }, (_, x) => ({ x, y: x === 500 ? 10 : 0 }));
            const options = (seriesArea: boolean): AgCartesianChartOptions => ({
                data,
                legend: { enabled: false },
                padding: { top: 80, right: 10, bottom: 10, left: 10 },
                axes: { x: { type: 'number' }, y: { type: 'number', min: 0, max: 10 } },
                series: [
                    {
                        type: 'line',
                        xKey: 'x',
                        yKey: 'y',
                        label: {
                            enabled: true,
                            placement: 'top',
                            formatter: ({ value }) => (value === 10 ? 'Edge' : ''),
                            collision: { alwaysShow: false, collideWith: { seriesArea } },
                        },
                    },
                ],
            });
            const edgeLabels = () => renderedLabelTexts().filter((text) => text === 'Edge');

            chart = await createChart(options(true));
            expect(edgeLabels()).toHaveLength(1);

            await chart.update(options(false));
            await waitForChartStability(chart);
            expect(edgeLabels()).toHaveLength(0);
        });

        for (const type of ['scatter', 'bubble', 'line', 'area'] as const) {
            it.each([
                { seriesArea: undefined, expected: 0 },
                { seriesArea: false, expected: 0 },
                { seriesArea: true, expected: 1 },
            ])(`${type}: places $expected label overflowing the series area with seriesArea $seriesArea`, async (c) => {
                const placed = await render(type, { seriesArea: c.seriesArea });
                expect(placed.length).toBe(c.expected);
            });

            it(`${type}: keeps the label when seriesArea padding grows the region to contain it`, async () => {
                const placed = await render(type, { seriesArea: false, seriesAreaPaddingTop: 80 });
                expect(placed.length).toBe(1);
            });

            // An `inside` label is fitted to and centred on its marker, so it is exempt from the series-area
            // containment that hides directional labels spilling into the padding band.
            it(`${type}: keeps an inside label centred on an edge marker even with seriesArea false`, async () => {
                const placed = await render(type, { seriesArea: false, placement: 'inside', markerSize: 60 });
                expect(placed.length).toBe(1);
            });
        }

        // Only `left` fits an edge point near the top corner, and the neighbours there have no drawn markers.
        it.each(['line', 'area'] as const)(
            '%s: places an edge label beside neighbours whose markers are disabled',
            async (type) => {
                const data = Array.from({ length: 101 }, (_, x) => ({ x, y: 9 + (0.7 * x) / 100 }));
                chart = await createChart({
                    data,
                    legend: { enabled: false },
                    axes: {
                        x: { position: 'bottom', type: 'number', min: 0, max: 100 },
                        y: { position: 'left', type: 'number', min: 0, max: 10 },
                    },
                    series: [
                        {
                            type,
                            xKey: 'x',
                            yKey: 'y',
                            marker: { enabled: false, size: 20 },
                            label: {
                                enabled: true,
                                formatter: ({ datum }) => (datum.x === 100 ? 'Edge' : ''),
                                placement: ['top', 'right', 'left'],
                                collision: { alwaysShow: false },
                            },
                        },
                    ],
                });
                expect(renderedLabelTexts()).toEqual(['Edge']);
            }
        );
    });

    describe('bar collideWith overrides', () => {
        // Bars resolve collideWith from their theme (shapes and the series area avoided, markers and labels
        // by default) merged with the user's, so a user override must reach the bar label placement path.
        const barAxes = {
            x: { position: 'bottom', type: 'category' },
            y: { position: 'left', type: 'number', min: 0, max: 10 },
        };

        const visibleBarLabelCount = (seriesIndex = 0) => {
            return getVisibleLabelNodes(chart, seriesIndex).length;
        };

        describe('seriesArea', () => {
            // A single bar filling the value axis; its `outside-end` label sits above the bar top,
            // overflowing the series area into the chart padding band.
            const topBarData = [{ x: 'A', y: 10 }];

            const render = async (collision: object) => {
                const options: any = {
                    data: topBarData,
                    legend: { enabled: false },
                    padding: { top: 100, right: 10, bottom: 10, left: 10 },
                    axes: barAxes,
                    series: [
                        {
                            type: 'bar',
                            xKey: 'x',
                            yKey: 'y',
                            label: { enabled: true, placement: 'outside-end', collision },
                        },
                    ],
                };
                chart = await createChart(options);
                return visibleBarLabelCount();
            };

            it('drops an outside label overflowing the series area by default', async () => {
                expect(await render({ alwaysShow: false })).toBe(0);
            });

            it('keeps the outside label when collideWith.seriesArea is true', async () => {
                expect(await render({ alwaysShow: false, collideWith: { seriesArea: true } })).toBe(1);
            });

            // The tallest bar's `outside-end` label fits the 40px series-area padding but not the narrower
            // chart padding, so allowing overflow must not leave it less room than containment does.
            it.each([true, false])(
                'keeps an outside label within a wide series-area padding when seriesArea is %s',
                async (seriesArea) => {
                    chart = await createChart({
                        data: [
                            { x: 'A', y: 10 },
                            { x: 'B', y: 40 },
                        ],
                        legend: { enabled: false },
                        padding: { top: 10 },
                        seriesArea: { padding: { top: 40 } },
                        axes: { x: { position: 'bottom', type: 'category' }, y: { ...barAxes.y, max: 40 } },
                        series: [
                            {
                                type: 'bar',
                                xKey: 'x',
                                yKey: 'y',
                                label: {
                                    enabled: true,
                                    placement: ['outside-end', 'inside-end'],
                                    collision: { collideWith: { seriesArea } },
                                },
                            },
                        ],
                    } as AgCartesianChartOptions);
                    const placements = getVisibleLabelNodes<{ label?: { placement?: string } }>(chart).map(
                        (node) => node.datum?.label?.placement
                    );
                    expect(placements).toEqual(['outside-end', 'outside-end']);
                }
            );
        });

        describe('shapes', () => {
            // Closely spaced bars, so each beside-after-center label lands on its neighbouring bar.
            const besideData = Array.from({ length: 10 }, (_, i) => ({ x: `c${i}`, y: 10 }));

            const render = async (collideWith: object) => {
                chart = await createChart({
                    data: besideData,
                    legend: { enabled: false },
                    axes: barAxes,
                    series: [
                        {
                            type: 'bar',
                            xKey: 'x',
                            yKey: 'y',
                            label: {
                                placement: 'beside-after-center',
                                formatter: () => 'WWWW',
                                collision: { alwaysShow: false, collideWith },
                            },
                        },
                    ],
                } as AgCartesianChartOptions);
                return visibleBarLabelCount();
            };

            it('keeps avoiding neighbouring bars when another collideWith key is set', async () => {
                const avoiding = await render({ seriesArea: true });
                const overlapping = await render({ seriesArea: true, shapes: true });
                expect(avoiding).toBeLessThan(overlapping);
            });
        });

        describe('labels', () => {
            // A line and a bar share a category and top value so their padded label boxes overlap; the line is
            // declared first, so its kept label seeds the obstacle before the hideable bar label resolves.
            const comboData = [{ x: 'A', line: 10, bar: 10 }];
            const boxedLabel = { fill: 'white', padding: 20 };

            const render = async (barCollision: object) => {
                const options: any = {
                    data: comboData,
                    legend: { enabled: false },
                    padding: { top: 100, right: 40, bottom: 10, left: 40 },
                    axes: barAxes,
                    series: [
                        {
                            type: 'line',
                            xKey: 'x',
                            yKey: 'line',
                            marker: { enabled: true, size: 6 },
                            label: { enabled: true, placement: 'top', ...boxedLabel, collision: { alwaysShow: true } },
                        },
                        {
                            type: 'bar',
                            xKey: 'x',
                            yKey: 'bar',
                            label: { enabled: true, placement: 'outside-end', ...boxedLabel, collision: barCollision },
                        },
                    ],
                };
                chart = await createChart(options);
                return visibleBarLabelCount(1);
            };

            it('drops the bar label colliding with the line label by default', async () => {
                // seriesArea allowed so the label is not dropped for overflowing the series area instead.
                expect(await render({ alwaysShow: false, collideWith: { seriesArea: true } })).toBe(0);
            });

            it('keeps the bar label when collideWith.labels is true', async () => {
                expect(await render({ alwaysShow: false, collideWith: { seriesArea: true, labels: true } })).toBe(1);
            });

            const barWithLabels = (data: object[], labelsMayOverlap: boolean, yKey = 'y') => ({
                type: 'bar',
                grouped: false,
                data,
                xKey: 'x',
                yKey,
                label: {
                    placement: ['outside-end', 'inside-end'],
                    formatter: () => 'Bar label',
                    collision: { collideWith: { labels: labelsMayOverlap } },
                },
            });
            // The scatter label may overlap anything, and sits where the bar label's first placement would go.
            const scatterOverBarLabels = (xs: string[], yKey = 'y') => ({
                type: 'scatter',
                data: xs.map((x) => ({ x, [yKey]: 5.3, label: 'Scatter label' })),
                xKey: 'x',
                yKey,
                labelKey: 'label',
                size: 0,
                label: {
                    placement: 'inside',
                    color: 'black',
                    collision: { alwaysShow: true, collideWith: { labels: true, markers: true, shapes: true } },
                },
            });

            it.each([
                ['moves off', 'after', false, false],
                ['moves off', 'before', false, false],
                ['stays over', 'after', true, true],
            ])(
                'the bar label %s a label that may overlap it, of a series declared %s it, unless labels may overlap',
                async (_moves, order, barLabelsMayOverlap, overlapping) => {
                    const bar = barWithLabels([{ x: 'C', y: 5 }], barLabelsMayOverlap);
                    const scatter = scatterOverBarLabels(['C']);
                    chart = await createChart({
                        legend: { enabled: false },
                        axes: barAxes,
                        series: order === 'after' ? [bar, scatter] : [scatter, bar],
                    } as AgCartesianChartOptions);

                    const [barLabel, scatterLabel] = (order === 'after' ? [0, 1] : [1, 0]).map((index) => {
                        const nodes = getVisibleLabelTextNodes(chart, index);
                        expect(nodes).toHaveLength(1);
                        return Transformable.toCanvas(nodes[0]);
                    });
                    expect(barLabel.collidesBBox(scatterLabel)).toBe(overlapping);
                }
            );

            it('renders bar labels around labels that may overlap them', async () => {
                const before = 'Scatter declared before';
                const after = 'Scatter declared after';
                const control = 'Control: labels may overlap';
                await renderAndSnapshot({
                    legend: { enabled: false },
                    axes: barAxes,
                    series: [
                        scatterOverBarLabels([before], 's1'),
                        barWithLabels(
                            [
                                { x: before, y: 5 },
                                { x: after, y: 5 },
                            ],
                            false
                        ),
                        barWithLabels([{ x: control, y2: 5 }], true, 'y2'),
                        scatterOverBarLabels([after, control], 's2'),
                    ],
                });
            });
        });
    });

    // A label that opted into overflow control has a third answer to an obstacle, beyond moving to another
    // placement and giving up: shrinking its bound to the room the obstacle leaves and re-fitting the text
    // into it. A shrunk candidate is still a compromise, so it only ever wins when nothing clears outright.
    describe('shrinking a colliding label into the room its obstacles leave', () => {
        const LABEL_TEXT = 'Annual revenue growth';

        // Eight bars, each label wider than its band, so every `outside-end` label collides with both of its
        // neighbours. Its candidate offers no container of its own — an outside label floats clear of the bar
        // rect — so the obstacles are the only thing that can bound it.
        const renderCrowdedBarLabels = async (label: object) => {
            const options: any = {
                data: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map((x, i) => ({ x, y: 5 + (i % 3) })),
                legend: { enabled: false },
                padding: { top: 60, right: 20, bottom: 10, left: 20 },
                axes: {
                    x: { position: 'bottom', type: 'category' },
                    y: { position: 'left', type: 'number', min: 0, max: 10 },
                },
                series: [
                    {
                        type: 'bar',
                        xKey: 'x',
                        yKey: 'y',
                        label: {
                            enabled: true,
                            placement: 'outside-end',
                            formatter: () => LABEL_TEXT,
                            // seriesArea allowed so a dropped label can only be the neighbouring-label collision.
                            collision: { alwaysShow: false, collideWith: { seriesArea: true } },
                            ...label,
                        },
                    },
                ],
            };
            chart = await createChart(options);
            return renderedLabelTexts();
        };

        it('wraps floating bar labels into the room their neighbours leave rather than dropping them', async () => {
            const texts = await renderCrowdedBarLabels({ truncate: true });
            expect(texts.length).toBe(8);
            expect(texts.some((text) => text.includes('\n'))).toBe(true);
            // Shrinking to clear a neighbour costs width, which wrapping pays for in height: no text is lost.
            expect(texts.some((text) => text.includes('…'))).toBe(false);
        });

        it('shrinks bar labels that may not be hidden instead of overlapping them', async () => {
            const texts = await renderCrowdedBarLabels({
                truncate: true,
                collision: { alwaysShow: true, collideWith: { seriesArea: true } },
            });
            expect(texts.length).toBe(8);
            // Kept-forever labels still adapt: they wrap into the room their neighbours leave.
            expect(texts.filter((text) => text.includes('\n')).length).toBeGreaterThan(4);
        });

        // Two bars in a plot narrower than either label, so each `outside-end` box overflows the plot on one
        // side as well as colliding with its neighbour.
        it('shrinks bar labels wider than the plot area they overflow', async () => {
            const options: any = {
                data: [
                    { x: 'Alpha Widget', y: 9.6 },
                    { x: 'Beta Widget', y: 9.4 },
                ],
                legend: { enabled: false },
                axes: {
                    x: { position: 'bottom', type: 'category' },
                    y: { position: 'left', type: 'number', min: 0, max: 12 },
                },
                series: [
                    {
                        type: 'bar',
                        xKey: 'x',
                        yKey: 'y',
                        label: {
                            enabled: true,
                            placement: 'outside-end',
                            formatter: () => LABEL_TEXT,
                            truncate: true,
                            wrapping: 'on-space',
                            collision: { alwaysShow: true },
                        },
                    },
                ],
            };
            prepareTestOptions(options);
            // Bespoke: the size under test is applied after preparation, which the shared factory would overwrite.
            // This applies to every bare create in this suite.
            options.width = 260;
            options.height = 500;
            chart = AgCharts.create(options);
            await waitForChartStability(chart);
            const texts = renderedLabelTexts();
            expect(texts.length).toBe(2);
            expect(texts).not.toContain(LABEL_TEXT);
            await compareImageSnapshot(chart, ctx);
        });

        it('drops the same bar labels when nothing about them can adapt', async () => {
            const texts = await renderCrowdedBarLabels({ wrapping: 'never', truncate: false });
            expect(texts.length).toBeLessThan(8);
        });

        // Two points close enough that their boxed labels overlap at the shared `top` placement, with no
        // second placement to fall through to.
        const renderTwoCrowdedPoints = async (label: object) => {
            const options: any = {
                data: [
                    { x: 10, y: 50 },
                    { x: 13, y: 50 },
                ],
                legend: { enabled: false },
                axes: tightAxes,
                series: [
                    {
                        type: 'bubble',
                        xKey: 'x',
                        yKey: 'y',
                        sizeKey: 'y',
                        labelKey: 'y',
                        minSize: 6,
                        maxSize: 6,
                        label: {
                            enabled: true,
                            placement: 'top',
                            formatter: () => LABEL_TEXT,
                            fill: 'white',
                            padding: 10,
                            collision: { alwaysShow: false },
                            ...label,
                        },
                    },
                ],
            };
            chart = await createChart(options);
            return renderedLabelTexts();
        };

        it('shrinks a crowded point label rather than hiding it', async () => {
            const texts = await renderTwoCrowdedPoints({ truncate: true });
            expect(texts.length).toBe(2);
            // One label keeps its place and its text; the other is re-fitted into what is left beside it.
            expect(texts).toContain(LABEL_TEXT);
            expect(texts.some((text) => text !== LABEL_TEXT)).toBe(true);
        });

        // A marker whose label overhangs it only slightly on the vertical: the cheapest retreat off the
        // colliding box is a couple of pixels of height, which a single-line label cannot spend.
        it('truncates a point label whose cheapest retreat is height it cannot give up', async () => {
            const options: any = {
                data: [
                    { x: 7, y: 7, size: 6, label: 'Tiny Bubble Descriptive Label' },
                    { x: 2, y: 8, size: 30, label: 'Roomy' },
                    { x: 8, y: 2, size: 30, label: 'Spacious' },
                    { x: 8.5, y: 8.5, size: 25, label: 'Wide Open' },
                ],
                padding: { top: 100, right: 10, bottom: 10, left: 10 },
                axes: {
                    x: { type: 'number', min: 0, max: 10 },
                    y: { type: 'number', min: 0, max: 10 },
                },
                series: [
                    {
                        type: 'bubble',
                        xKey: 'x',
                        yKey: 'y',
                        sizeKey: 'size',
                        labelKey: 'label',
                        label: {
                            enabled: true,
                            placement: ['inside', 'top'],
                            truncate: true,
                            wrapping: 'never',
                            collision: { alwaysShow: false },
                        },
                    },
                ],
            };
            prepareTestOptions(options);
            options.width = 350;
            options.height = 350;
            chart = AgCharts.create(options);
            await waitForChartStability(chart);
            const texts = renderedLabelTexts();
            expect(texts.length).toBe(4);
            expect(texts).not.toContain('Tiny Bubble Descriptive Label');
            expect(texts.some((text) => text.startsWith('Tiny Bubble') && text.endsWith('\u2026'))).toBe(true);
            await compareImageSnapshot(chart, ctx);
        });

        it('drops the same point label when nothing about it can adapt', async () => {
            expect(await renderTwoCrowdedPoints({ wrapping: 'never', truncate: false })).toHaveLength(1);
        });

        // Both charts carry the same two markers, so the size domain — and with it the roomy marker's own
        // room — is fixed and only the neighbour's distance differs.
        it('shrinks an inside label a neighbouring marker encroaches on, its own marker unchanged', async () => {
            const bubbles = (data: object[], label: object = {}) => {
                const options: any = {
                    data,
                    legend: { enabled: false },
                    axes: {
                        x: { type: 'number', min: 0, max: 10 },
                        y: { type: 'number', min: 0, max: 10 },
                    },
                    series: [
                        {
                            type: 'bubble',
                            xKey: 'x',
                            yKey: 'y',
                            sizeKey: 'size',
                            labelKey: 'label',
                            minSize: 26,
                            maxSize: 190,
                            label: {
                                enabled: true,
                                placement: 'inside',
                                ...label,
                            },
                        },
                    ],
                };
                prepareTestOptions(options);
                options.width = 500;
                options.height = 400;
                return options;
            };
            const roomy = { x: 4, y: 5, size: 10, label: 'Roomy' };
            const near = { x: 4.55, y: 5, size: 1, label: 'N' };
            const far = { x: 9, y: 1, size: 1, label: 'N' };

            const shrinkable = { wrapping: 'never', truncate: true, collision: { alwaysShow: false } };
            chart = AgCharts.create(bubbles([roomy, far], shrinkable));
            await waitForChartStability(chart);
            expect(renderedLabelTexts()).toContain('Roomy');

            chart.destroy();
            chart = AgCharts.create(bubbles([roomy, near], shrinkable));
            await waitForChartStability(chart);
            const crowded = renderedLabelTexts();
            expect(crowded).not.toContain('Roomy');
            expect(crowded.some((text) => text.endsWith('\u2026') && 'Roomy'.startsWith(text.slice(0, -1)))).toBe(true);
        });
    });

    // The first placement reaches into a square marker's corner, which its nominal circle leaves empty.
    describe('marker outlines', () => {
        const square = (type: 'line' | 'area' | 'scatter', styled: boolean): object => {
            // Styled, a small circle series draws the square through its itemStyler.
            const marker = styled
                ? { shape: 'circle', size: 4, itemStyler: () => ({ shape: 'square', size: 40 }) }
                : { shape: 'square', size: 40 };
            return {
                type,
                data: [{ x: 5, y: 5, l: 'A' }],
                xKey: 'x',
                yKey: 'y',
                yName: 'Square',
                label: { enabled: true, placement: 'bottom', ...(type === 'scatter' ? {} : { formatter: () => 'A' }) },
                ...(type === 'scatter' ? { labelKey: 'l', ...marker } : { marker: { enabled: true, ...marker } }),
            };
        };
        const neighbour = {
            type: 'scatter',
            data: [{ x: 5.7, y: 5.7, l: 'Label' }],
            xKey: 'x',
            yKey: 'y',
            yName: 'Neighbour',
            labelKey: 'l',
            size: 4,
            label: {
                enabled: true,
                placement: ['bottom-left', 'top-right'],
                truncate: false,
                wrapping: 'never',
                collision: { alwaysShow: false },
            },
        };
        const placedBoxes = () =>
            getPlacedLabelData(chart).map(({ text, x, y, width, height }) => ({ text, x, y, width, height }));
        const placedWithMarker = () =>
            getPlacedLabelData(chart).map(({ x, y, width, height, datum }) => ({
                box: { x, y, width, height },
                anchor: datum.anchor,
                markerShape: datum.markerShape,
                markerSize: datum.markerSize,
                markerRestyled: datum.markerRestyled,
            }));
        const squareMarkerOptions = (type: 'line' | 'area' | 'scatter', styled: boolean): any => ({
            legend: { enabled: false },
            axes: {
                x: { type: 'number', position: 'bottom', min: 0, max: 10 },
                y: { type: 'number', position: 'left', min: 0, max: 10 },
            },
            series: [square(type, styled), neighbour],
        });

        it.each([
            ['line', false],
            ['area', false],
            ['scatter', false],
            ['line', true],
            ['area', true],
            ['scatter', true],
        ] as const)('%s: moves a label off a square marker corner (styled: %s)', async (type, styled) => {
            chart = await createChart(squareMarkerOptions(type, styled));
            expect(getPlacedLabelData(chart, 1).map((l) => l.placement)).toEqual(['top-right']);
        });

        it('renders a label moved off a square marker corner', async () => {
            await renderAndSnapshot(squareMarkerOptions('scatter', false));
        });

        // A small marker styled into a large triangle must sit and fit its label as a triangle series does.
        it.each(['line', 'area', 'scatter'] as const)(
            '%s: sits and fits an inside label in the styled marker',
            async (type) => {
                const insideLabelOptions = (styled: boolean): any => {
                    const marker = styled
                        ? { shape: 'circle', size: 6, itemStyler: () => ({ shape: 'triangle', size: 60 }) }
                        : { shape: 'triangle', size: 60 };
                    return {
                        legend: { enabled: false },
                        series: [
                            {
                                type,
                                data: [{ x: 5, y: 5, l: 'AB' }],
                                xKey: 'x',
                                yKey: 'y',
                                label: {
                                    enabled: true,
                                    placement: 'inside',
                                    truncate: true,
                                    ...(type === 'scatter' ? {} : { formatter: () => 'AB' }),
                                },
                                ...(type === 'scatter'
                                    ? { labelKey: 'l', ...marker }
                                    : { marker: { enabled: true, ...marker } }),
                            },
                        ],
                    };
                };
                const placed = async (styled: boolean) => {
                    chart?.destroy();
                    chart = await createChart(insideLabelOptions(styled));
                    return placedBoxes();
                };
                const drawnAsTriangle = await placed(false);
                expect(drawnAsTriangle).toHaveLength(1);
                expect(await placed(true)).toEqual(drawnAsTriangle);
            }
        );

        // Wider than the circle's inscribed rect, so only its row-by-row fit keeps the full text.
        it('bubble: places an inside label under a colour-only styler as without one', async () => {
            const placed = async (itemStyler?: () => object) => {
                chart?.destroy();
                chart = await createChart({
                    legend: { enabled: false },
                    series: [
                        {
                            type: 'bubble',
                            data: [{ x: 5, y: 5, size: 1, l: 'Wide label' }],
                            xKey: 'x',
                            yKey: 'y',
                            sizeKey: 'size',
                            labelKey: 'l',
                            minSize: 72,
                            maxSize: 72,
                            itemStyler,
                            label: { enabled: true, placement: 'inside', truncate: true },
                        },
                    ],
                } as any);
                return placedBoxes();
            };
            const unstyled = await placed();
            expect(unstyled.map((l) => l.text)).toEqual(['Wide label']);
            expect(await placed(() => ({ fill: 'red' }))).toEqual(unstyled);
        });

        it('bubble: places no label for a restyled marker without label text', async () => {
            chart = await createChart({
                legend: { enabled: false },
                series: [
                    {
                        type: 'bubble',
                        data: [
                            { x: 2, y: 5, size: 1, l: '' },
                            { x: 8, y: 5, size: 1, l: 'B' },
                        ],
                        xKey: 'x',
                        yKey: 'y',
                        sizeKey: 'size',
                        labelKey: 'l',
                        minSize: 64,
                        maxSize: 64,
                        itemStyler: () => ({ shape: 'square' }),
                        label: { enabled: true, placement: 'inside' },
                    },
                ],
            } as any);
            expect(getPlacedLabelData(chart).map((l) => l.text)).toEqual(['B']);
        });

        it.each([
            ['line', 'size'],
            ['line', 'shape'],
            ['scatter', 'size'],
            ['scatter', 'shape'],
            ['bubble', 'size'],
            ['bubble', 'shape'],
        ] as const)('%s: fits an inside label to a marker restyled by %s as to a series drawn so', async (type, by) => {
            const data = [
                { x: 1, y: 5, s: 1, l: 'Alpha' },
                { x: 2, y: 5, s: 1, l: 'Gamma label' },
                { x: 3, y: 5, s: 1, l: 'A much longer label' },
            ];
            const series = (marker: { shape: string; size: number; itemStyler?: () => object }) => {
                const label = { enabled: true, placement: 'inside', truncate: true };
                if (type === 'line') {
                    const formatter = ({ datum }: any) => datum.l;
                    const lineMarker = { enabled: true, ...marker };
                    return { type, data, xKey: 'x', yKey: 'y', marker: lineMarker, label: { ...label, formatter } };
                }
                const { size, ...rest } = marker;
                const sizing = type === 'bubble' ? { sizeKey: 's', minSize: size, maxSize: size } : { size };
                return { type, data, xKey: 'x', yKey: 'y', labelKey: 'l', ...sizing, ...rest, label };
            };
            const placed = async (marker: Parameters<typeof series>[0]) => {
                chart?.destroy();
                chart = await createChart({ legend: { enabled: false }, series: [series(marker)] } as any);
                return placedBoxes();
            };
            const drawn = await placed(by === 'size' ? { shape: 'circle', size: 80 } : { shape: 'heart', size: 80 });
            expect(drawn.length).toBeGreaterThan(0);
            const restyled =
                by === 'size'
                    ? { shape: 'circle', size: 20, itemStyler: () => ({ size: 80 }) }
                    : { shape: 'circle', size: 80, itemStyler: () => ({ shape: 'heart' }) };
            expect(await placed(restyled)).toEqual(drawn);
        });

        // A marker styled to size 0 is never drawn, so its shape is never traced and cannot throw.
        const throwingShape = () => {
            throw new Error('traced');
        };
        // Validation drops an unknown name from the styler's result, with a warning, before any label sees it.
        const droppedName = [[expect.stringContaining('"no-such-shape"')]];
        it.each([
            ['line', 'an unknown name', 'no-such-shape', droppedName],
            ['line', 'a throwing function', throwingShape, []],
            ['scatter', 'an unknown name', 'no-such-shape', droppedName],
            ['scatter', 'a throwing function', throwingShape, []],
            ['bubble', 'an unknown name', 'no-such-shape', droppedName],
            ['bubble', 'a throwing function', throwingShape, []],
        ] as const)(
            '%s: fits an inside label to a hidden marker styled to %s as to any hidden marker',
            async (type, _by, shape, warnings) => {
                const data = [{ x: 5, y: 5, s: 1, l: 'Alpha' }];
                const placed = async (itemStyler: () => object) => {
                    chart?.destroy();
                    // Kept on a marker too small to hold it, so there is a label to compare.
                    const label = { enabled: true, placement: 'inside', collision: { alwaysShow: true } };
                    const series =
                        type === 'line'
                            ? {
                                  type,
                                  data,
                                  xKey: 'x',
                                  yKey: 'y',
                                  marker: { enabled: true, shape: 'circle', size: 30, itemStyler },
                                  label: { ...label, formatter: ({ datum }: any) => datum.l },
                              }
                            : {
                                  type,
                                  data,
                                  xKey: 'x',
                                  yKey: 'y',
                                  labelKey: 'l',
                                  ...(type === 'bubble' ? { sizeKey: 's', minSize: 30, maxSize: 30 } : { size: 30 }),
                                  shape: 'circle',
                                  itemStyler,
                                  label,
                              };
                    chart = await createChart({ legend: { enabled: false }, series: [series] } as any);
                    return placedBoxes();
                };
                const hidden = await placed(() => ({ size: 0 }));
                expect(await placed(() => ({ shape, size: 0 }))).toEqual(hidden);
                expect(hidden).toHaveLength(1);
                expectWarningsCalls().toEqual(warnings);
            }
        );

        it('treats a styler returning the series own custom shape as no restyle', async () => {
            const shape = ({ path, x, y, size }: any) => {
                path.moveTo(x - size / 2, y - size / 2);
                path.lineTo(x + size / 2, y - size / 2);
                path.lineTo(x, y + size / 2);
                path.closePath();
            };
            const restyled = async (itemStyler: () => object) => {
                chart?.destroy();
                chart = await createChart({
                    legend: { enabled: false },
                    series: [
                        {
                            type: 'scatter',
                            data: [{ x: 1, y: 5, l: 'A' }],
                            xKey: 'x',
                            yKey: 'y',
                            labelKey: 'l',
                            shape,
                            size: 60,
                            itemStyler,
                            label: { enabled: true, placement: 'inside' },
                        },
                    ],
                } as any);
                return getPlacedLabelData(chart).map((l) => l.datum.markerRestyled === true);
            };
            expect(await restyled(() => ({ fill: 'red' }))).toEqual([false]);
            expect(await restyled(() => ({ shape }))).toEqual([false]);
            expect(await restyled(() => ({ shape: (params: any) => shape(params) }))).toEqual([true]);
        });

        // Placement must collide and fit against the path rendering traces, not trace its own copies.
        const countedSquare = (count: () => void) => (params: any) => {
            // A labelled series analyses its shape once at unit size, which is per series, not per datum.
            if (params.size !== 1) count();
            params.path.rect(params.x - params.size / 2, params.y - params.size / 2, params.size, params.size);
        };
        it.each([
            // A styler returning a fresh shape per datum, so no two markers share a path.
            [
                'a styler returns per datum',
                20,
                (count: () => void) => ({ size: 20, itemStyler: () => ({ shape: countedSquare(count) }) }),
            ],
            // One shape drawn at more distinct sizes than the shared path cache holds.
            [
                'drawn at more sizes than the path cache holds',
                1500,
                (count: () => void) => ({
                    type: 'bubble',
                    sizeKey: 's',
                    minSize: 4,
                    maxSize: 30,
                    shape: countedSquare(count),
                }),
            ],
        ] as const)('traces no fresh shape %s beyond what rendering traces', async (_name, length, marker) => {
            const data = Array.from({ length }, (_, i) => ({ x: i, y: i % 3, s: i, l: `L${i}` }));
            const traces = async (labelled: boolean) => {
                let count = 0;
                chart?.destroy();
                chart = await createChart({
                    legend: { enabled: false },
                    series: [
                        {
                            type: 'scatter',
                            data,
                            xKey: 'x',
                            yKey: 'y',
                            labelKey: 'l',
                            ...marker(() => count++),
                            label: { enabled: labelled, placement: ['inside', 'top'], truncate: true },
                        },
                    ],
                } as any);
                return count;
            };
            const rendering = await traces(false);
            expect(rendering).toBeGreaterThanOrEqual(data.length);
            expect(await traces(true)).toBe(rendering);
        });

        // Past the animatable limit a line reuses its node data in place, so nothing a styler stamped may outlive it.
        it('line: places labels as before once a shape-changing styler is removed', async () => {
            const data = Array.from({ length: 1200 }, (_, i) => ({
                x: i,
                y: i % 7,
                l: i % 400 === 200 ? 'Label' : '',
            }));
            const options = (styled: boolean) => ({
                ...prepareTestOptions({
                    animation: { enabled: false },
                    legend: { enabled: false },
                    series: [
                        {
                            type: 'line',
                            data,
                            xKey: 'x',
                            yKey: 'y',
                            label: {
                                enabled: true,
                                placement: ['bottom', 'top'],
                                formatter: ({ datum }: any) => datum.l,
                            },
                            marker: {
                                enabled: true,
                                shape: 'circle',
                                size: 8,
                                ...(styled ? { itemStyler: () => ({ shape: 'pin', size: 30 }) } : {}),
                            },
                        },
                    ],
                } as any),
                // Wide enough that 1200 markers stay above the density cut-off.
                width: 3000,
            });

            // createChart would reset the width.
            const create = async (styled: boolean) => {
                chart = AgCharts.create(options(styled));
                await waitForChartStability(chart);
            };
            await create(false);
            const plain = placedWithMarker();
            chart.destroy();

            await create(true);
            const styled = placedWithMarker();
            await chart.update(options(false));
            await waitForChartStability(chart);
            expect(plain).toHaveLength(3);
            expect(styled.map((l) => l.box)).not.toEqual(plain.map((l) => l.box));
            expect(placedWithMarker()).toEqual(plain);
        });

        // After a transaction a bubble series reuses its node data in place, so nothing a styler stamped may outlive it.
        it('bubble: places labels as before once a shape-changing styler is removed after a transaction', async () => {
            const data = [
                { x: 2, y: 5, s: 1, l: 'Alpha' },
                { x: 5, y: 5, s: 1, l: 'Beta' },
            ];
            const added = { x: 8, y: 5, s: 1, l: 'Gamma' };
            const series = (styled: boolean) => ({
                type: 'bubble',
                xKey: 'x',
                yKey: 'y',
                sizeKey: 's',
                labelKey: 'l',
                shape: 'circle',
                minSize: 8,
                maxSize: 8,
                itemStyler: styled ? () => ({ shape: 'pin', size: 40 }) : undefined,
                label: { enabled: true, placement: 'bottom' },
            });
            const options = (styled: boolean, chartData: object[]): any => ({
                animation: { enabled: false },
                legend: { enabled: false },
                data: chartData,
                axes: {
                    x: { type: 'number', position: 'bottom', min: 0, max: 10 },
                    y: { type: 'number', position: 'left', min: 0, max: 10 },
                },
                series: [series(styled)],
            });

            chart = await createChart(options(false, [...data, added]));
            const plain = placedWithMarker();
            chart.destroy();

            chart = await createChart(options(true, [...data]));
            const styled = placedWithMarker();
            // One update both drops the styler and reuses the styled nodes for the transaction.
            const removed = chart.updateDelta({ series: [series(false)] } as any);
            await Promise.all([removed, chart.applyTransaction({ add: [added] })]);
            await waitForChartStability(chart);
            expect(plain).toHaveLength(3);
            expect(styled.map((l) => l.box)).not.toEqual(plain.slice(0, 2).map((l) => l.box));
            expect(placedWithMarker()).toEqual(plain);
        });
    });

    describe('inside labels over markers of other series', () => {
        type ScatterPoint = { x: number; y: number; name: string };

        // Each line label overlaps the marker of a scatter point just right of it.
        const scatter = (
            points: ScatterPoint[],
            fill: string,
            placement: 'bottom' | 'inside'
        ): AgScatterSeriesOptions => ({
            type: 'scatter',
            xKey: 'x',
            yKey: fill,
            labelKey: placement === 'inside' ? 'name' : 'x',
            data: points.map(({ x, y, name }) => ({ x, [fill]: y, name })),
            size: 28,
            fill,
            label: { enabled: true, placement },
        });
        const points = (xs: number[], prefix: string) => xs.map((x, i) => ({ x, y: 5, name: `${prefix}${i + 1}` }));
        // Series paint in declaration order, so the scatter declared first is under the line. With `inside`
        // scatter labels, each series also gets one point clear of everything else.
        const options = (
            seriesOrder: 'tomato-line-blue' | 'blue-line-tomato',
            scatterPlacement: 'bottom' | 'inside' = 'bottom'
        ): AgCartesianChartOptions => {
            const linePoints = ['A', 'B', 'C', 'D'].map((name, i) => ({ x: i + 1, y: 5, name }));
            const tomatoPoints = points([1.1, 2.1], 'T');
            const bluePoints = points([3.1, 4.1], 'B');
            if (scatterPlacement === 'inside') {
                linePoints.push({ x: 4.8, y: 5, name: 'E' });
                tomatoPoints.push({ x: 1.6, y: 8.5, name: 'T3' });
                bluePoints.push({ x: 3.6, y: 8.5, name: 'B3' });
            }
            const line: AgLineSeriesOptions = {
                type: 'line',
                xKey: 'x',
                yKey: 'y',
                data: linePoints,
                marker: { size: 36, fill: 'gold' },
                label: {
                    enabled: true,
                    color: 'black',
                    formatter: ({ datum }) => datum.name,
                    placement: 'inside',
                    collision: { alwaysShow: false },
                },
            };
            const tomato = scatter(tomatoPoints, 'tomato', scatterPlacement);
            const blue = scatter(bluePoints, 'dodgerblue', scatterPlacement);
            return {
                legend: { enabled: false },
                axes: {
                    x: { type: 'number', position: 'bottom', min: 0, max: 5 },
                    y: { type: 'number', position: 'left', min: 0, max: 10 },
                },
                series: seriesOrder === 'tomato-line-blue' ? [tomato, line, blue] : [blue, line, tomato],
            };
        };

        it.each([
            { seriesOrder: 'tomato-line-blue', shown: ['A', 'B'] },
            { seriesOrder: 'blue-line-tomato', shown: ['C', 'D'] },
        ] as const)(
            'keeps only the labels over markers painted under them, $seriesOrder',
            async ({ seriesOrder, shown }) => {
                chart = await createChart(options(seriesOrder));
                expect(getVisibleLabelTextNodes(chart, 1).map((node) => node.text)).toEqual(shown);
            }
        );

        it('renders labels over markers painted under them, dropping those under markers painted over', async () => {
            await renderAndSnapshot(options('tomato-line-blue'));
        });

        it('keeps scatter inside labels over markers painted under them, dropping those under markers painted over', async () => {
            chart = await createChart(options('tomato-line-blue', 'inside'));
            const visibleTexts = (seriesIndex: number) =>
                getVisibleLabelTextNodes(chart, seriesIndex).map((node) => node.text);
            expect([visibleTexts(0), visibleTexts(1), visibleTexts(2)]).toEqual([
                ['T3'],
                ['A', 'B', 'E'],
                ['B1', 'B2', 'B3'],
            ]);
            await compareImageSnapshot(chart, ctx, IMAGE_SNAPSHOT_DEFAULTS);
        });
    });

    describe('markers of series without labels', () => {
        const markerPoint = [{ x: 'C', y: 5.6 }];
        const markerCases: [string, string, object, string][] = [
            ['moves', 'scatter', { type: 'scatter', size: 30 }, 'bottom'],
            ['moves', 'line', { type: 'line', marker: { size: 30 } }, 'bottom'],
            [
                'moves',
                'scatter itemStyler-enlarged',
                { type: 'scatter', size: 2, itemStyler: () => ({ size: 30 }) },
                'bottom',
            ],
            [
                'moves',
                'line itemStyler-enlarged',
                { type: 'line', marker: { size: 2, itemStyler: () => ({ size: 30 }) } },
                'bottom',
            ],
            [
                'keeps',
                'scatter itemStyler-hidden',
                { type: 'scatter', size: 30, itemStyler: () => ({ size: 0 }) },
                'top',
            ],
        ];
        it.each(markerCases)('%s a label by a %s marker', async (_moves, _name, markerSeries, placement) => {
            chart = await createChart({
                axes: {
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left', min: 0, max: 10 },
                },
                series: [
                    { ...markerSeries, data: markerPoint, xKey: 'x', yKey: 'y' },
                    {
                        type: 'scatter',
                        data: [{ x: 'C', value: 5, label: 'Label' }],
                        xKey: 'x',
                        yKey: 'value',
                        labelKey: 'label',
                        label: { enabled: true, placement: ['top', 'bottom'] },
                    },
                ],
            } as AgCartesianChartOptions);

            expect(getPlacedLabelData(chart, 1).map((placed) => placed.placement)).toEqual([placement]);
        });

        it('renders labels around the markers of each case', async () => {
            const xs = markerCases.map(([, name]) => name);
            await renderAndSnapshot({
                legend: { enabled: false },
                axes: {
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left', min: 0, max: 10 },
                },
                series: [
                    ...markerCases.map(([, , markerSeries], index) => ({
                        ...markerSeries,
                        data: [{ x: xs[index], [`y${index}`]: 5.6 }],
                        xKey: 'x',
                        yKey: `y${index}`,
                    })),
                    {
                        type: 'scatter',
                        data: xs.map((x) => ({ x, value: 5, label: 'Label' })),
                        xKey: 'x',
                        yKey: 'value',
                        labelKey: 'label',
                        label: { enabled: true, placement: ['top', 'bottom'] },
                    },
                ],
            });
        });

        it('drops a bar label colliding with a line marker', async () => {
            chart = await createChart({
                axes: {
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left', min: 0, max: 10 },
                },
                series: [
                    { type: 'line', data: markerPoint, xKey: 'x', yKey: 'y', marker: { size: 30 } },
                    {
                        type: 'bar',
                        data: [{ x: 'C', value: 5 }],
                        xKey: 'x',
                        yKey: 'value',
                        label: {
                            enabled: true,
                            placement: 'outside-end',
                            collision: { alwaysShow: false, collideWith: { seriesArea: true } },
                        },
                    },
                ],
            } as AgCartesianChartOptions);

            expect(getVisibleLabelNodes(chart, 1)).toHaveLength(0);
        });
    });

    describe('scatter series', () => {
        const data = markerData;

        for (const [name, config] of Object.entries(MARKER_LABEL_STRATEGIES)) {
            it(`renders with ${name}`, async () => {
                await renderAndSnapshot(
                    {
                        data,
                        legend: { enabled: false },
                        axes: cartesianAxes,
                        series: [
                            {
                                type: 'scatter',
                                xKey: 'x',
                                yKey: 'y',
                                labelKey: 'label',
                                label: { enabled: true, ...config },
                            },
                        ],
                    },
                    PATTERN_SNAPSHOT_DEFAULTS
                );
            });
        }
    });

    describe('bubble series', () => {
        const data = markerData;

        for (const [name, config] of Object.entries(MARKER_LABEL_STRATEGIES)) {
            it(`renders with ${name}`, async () => {
                await renderAndSnapshot(
                    {
                        data,
                        legend: { enabled: false },
                        axes: cartesianAxes,
                        series: [
                            {
                                type: 'bubble',
                                xKey: 'x',
                                yKey: 'y',
                                sizeKey: 'size',
                                labelKey: 'label',
                                label: { enabled: true, ...config },
                            },
                        ],
                    },
                    PATTERN_SNAPSHOT_DEFAULTS
                );
            });
        }
    });

    // Label box dimensions and marker size feed the collision engine, so placement must stay correct as
    // font size, padding and marker size vary the geometry it resolves against.
    describe('with varied label options and stylers', () => {
        const repositionAllDirections: LabelCollisionConfig = {
            placement: ['top', 'bottom', 'left', 'right', 'top-left', 'top-right', 'bottom-left', 'bottom-right'],
            collision: { alwaysShow: false },
        };

        it('line: large labels with padding repositioned around dense markers', async () => {
            await renderAndSnapshot({
                data: lineData,
                legend: { enabled: false },
                axes: cartesianAxes,
                series: [
                    {
                        type: 'line',
                        xKey: 'x',
                        yKey: 'y',
                        marker: { enabled: true, size: 6 },
                        label: {
                            enabled: true,
                            fontSize: 18,
                            fontWeight: 'bold',
                            padding: 6,
                            formatter: ({ value }: any) => value.toFixed(1),
                            ...repositionAllDirections,
                        },
                    },
                ],
            });
        });

        it('line: large markers widen the placement gap', async () => {
            await renderAndSnapshot({
                data: lineData,
                legend: { enabled: false },
                axes: cartesianAxes,
                series: [
                    {
                        type: 'line',
                        xKey: 'x',
                        yKey: 'y',
                        // Marker size (the marker option, not an itemStyler result) is what the collision
                        // engine reserves, so a large marker widens the placement gap and shifts labels clear.
                        marker: { enabled: true, size: 20 },
                        label: {
                            enabled: true,
                            formatter: ({ value }: any) => value.toFixed(1),
                            placement: ['top', 'bottom'],
                            collision: { alwaysShow: false },
                            truncate: false,
                        },
                    },
                ],
            });
        });

        it('bubble: itemStyler varies marker style with collision avoidance', async () => {
            await renderAndSnapshot(
                {
                    data: markerData,
                    legend: { enabled: false },
                    axes: cartesianAxes,
                    series: [
                        {
                            type: 'bubble',
                            xKey: 'x',
                            yKey: 'y',
                            sizeKey: 'size',
                            labelKey: 'label',
                            itemStyler: ({ datum }: any) => ({ fillOpacity: datum.y % 2 === 0 ? 0.4 : 0.9 }),
                            label: { enabled: true, fontSize: 16 },
                        },
                    ],
                },
                PATTERN_SNAPSHOT_DEFAULTS
            );
        });
    });

    // The collision footprint must be the label's drawn box (text + padding), not the bare text, or
    // a padded/boxed label can visually overlap a neighbour while the engine reports no collision.
    describe('label box footprint (padding reserved, not just text)', () => {
        type Box = { x: number; y: number; width: number; height: number };
        const overlaps = (a: Box, b: Box) =>
            a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

        const visibleLabelBoxes = async (padding: number) => {
            const options: any = {
                data: closeData,
                legend: { enabled: false },
                axes: tightAxes,
                series: [
                    {
                        type: 'line',
                        xKey: 'x',
                        yKey: 'y',
                        marker: { enabled: true, size: 6 },
                        label: {
                            enabled: true,
                            formatter: ({ value }: any) => String(value),
                            placement: 'top',
                            fill: 'white',
                            padding,
                            collision: { alwaysShow: false },
                        },
                    },
                ],
            };
            chart = await createChart(options);
            return getVisibleLabelTextNodes(chart).map((node) => node.getBBox());
        };

        it('drops a colliding label whose padded box overlaps a neighbour though the bare text would not', async () => {
            const boxes = await visibleLabelBoxes(20);
            // Anti-vacuous guard: some labels must actually be dropped for the box footprint to matter.
            expect(boxes.length).toBeLessThan(closeData.length);
            for (let i = 0; i < boxes.length; i++) {
                for (let j = i + 1; j < boxes.length; j++) {
                    expect(overlaps(boxes[i], boxes[j])).toBe(false);
                }
            }
        });

        // A bordered outside label reserves padding plus half the border stroke outward, so the anchor offset
        // must include the border extent for the drawn box to sit exactly `spacing` from the bar.
        it('reserves padding and border in a bordered histogram outside-label offset', async () => {
            const SPACING = 20;
            const PADDING = 12;
            const STROKE = 8;
            const options: any = {
                data: Array.from({ length: 5 }, () => ({ x: 0.5 })),
                legend: { enabled: false },
                padding: { top: 100, right: 10, bottom: 10, left: 10 },
                axes: { x: { type: 'number', min: 0, max: 1 }, y: { type: 'number', min: 0, max: 200 } },
                series: [
                    {
                        type: 'histogram',
                        xKey: 'x',
                        bins: [[0, 1]],
                        label: {
                            enabled: true,
                            placement: 'outside-end',
                            spacing: SPACING,
                            color: 'black',
                            fill: '#ffe08a',
                            padding: PADDING,
                            border: { enabled: true, stroke: 'red', strokeWidth: STROKE },
                            collision: { threshold: 0, alwaysShow: false },
                        },
                    },
                ],
            };
            chart = await createChart(options);
            const { nodeData, labelData } = getSeriesContextNodeData<{ y: number }, { label?: { y: number } }>(chart);
            const barTop = nodeData[0].y;
            const labelY = labelData[0].label!.y;
            // outside-end sits above the bar with baseline 'bottom'; the box extends down toward the bar by
            // padding + half the stroke, so that edge must clear the bar by exactly `spacing`.
            expect(barTop - (labelY + PADDING + STROKE / 2)).toBeCloseTo(SPACING);
        });
    });

    // Bar/histogram contribute their rects as `shape` obstacles; a placing series only routes its labels
    // around them when its label sets collideWith.shapes to false.
    describe('cross-series obstacles (bar + line)', () => {
        const comboData = Array.from({ length: 16 }, (_, i) => ({
            x: `C${i}`,
            bar: 40 + 20 * Math.sin(i / 2),
            line: 52 + 22 * Math.sin(i / 2 + 1),
        }));
        const comboAxes = {
            x: { position: 'bottom', type: 'category' },
            y: { position: 'left', type: 'number' },
        };
        const lineLabel = (config: LabelCollisionConfig) => ({
            type: 'line',
            xKey: 'x',
            yKey: 'line',
            marker: { enabled: true, size: 6 },
            label: { enabled: true, formatter: ({ value }: any) => value.toFixed(0), ...config },
        });
        const series = (config: LabelCollisionConfig) => [{ type: 'bar', xKey: 'x', yKey: 'bar' }, lineLabel(config)];

        it('routes line labels around bars when shapes is false', async () => {
            await renderAndSnapshot({
                data: comboData,
                legend: { enabled: false },
                axes: comboAxes,
                series: series({
                    placement: ['top', 'bottom'],
                    collision: {
                        alwaysShow: false,
                        collideWith: { shapes: false },
                    },
                }),
            });
        });

        it('leaves line labels over the bars by default', async () => {
            await renderAndSnapshot({
                data: comboData,
                legend: { enabled: false },
                axes: comboAxes,
                series: series({
                    placement: ['top', 'bottom'],
                }),
            });
        });
    });

    // A bar's inside label with default `alwaysShow` and a single placement is baked rather than routed
    // through the placement engine, but must still act as a `label` obstacle for other series.
    describe('cross-series obstacles (baked bar inside label vs scatter label)', () => {
        type Box = { x: number; y: number; width: number; height: number };
        const overlaps = (a: Box, b: Box) =>
            a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

        // The B1 scatter point sits inside the first bar (yB 2.4 within the 0..5 bar), so its label
        // collides with the bar's baked inside label; the rest are clear.
        const data = [
            { x: 1, yA: 5, yB: 2.4, nameB: 'B1' },
            { x: 2, yA: 5.2, yB: 6.6, nameB: 'B2' },
            { x: 3, yA: 5.1, yB: 5.5, nameB: 'B3' },
            { x: 4, yA: 8, yB: 8.4, nameB: 'B4' },
            { x: 5, yA: 8.2, yB: 8.6, nameB: 'B5' },
            { x: 6, yA: 8.1, yB: 8.5, nameB: 'B6' },
            { x: 7, yA: 3, yB: 3.4, nameB: 'B7' },
            { x: 8, yA: 3.2, yB: 3.6, nameB: 'B8' },
        ];

        const options = (): any => ({
            data,
            legend: { enabled: false },
            axes: { x: { type: 'number' }, y: { type: 'number' } },
            series: [
                {
                    type: 'bar',
                    xKey: 'x',
                    yKey: 'yA',
                    label: { enabled: true, collision: { alwaysShow: true } },
                },
                {
                    type: 'scatter',
                    xKey: 'x',
                    yKey: 'yB',
                    labelKey: 'nameB',
                    label: {
                        enabled: true,
                        placement: ['top', 'bottom'],
                        collision: { alwaysShow: false },
                    },
                },
            ],
        });

        it('renders with the scatter label cleared off the bar inside label', async () => {
            await renderAndSnapshot(options());
        });

        it('drops a hideable scatter label overlapping a bar inside label', async () => {
            const opts = options();
            chart = await createChart(opts);
            const barBoxes = seriesVisibleLabelBoxes(chart, 0);
            const scatterBoxes = seriesVisibleLabelBoxes(chart, 1);
            // Anti-vacuous guards: both series must render labels for the invariant to mean anything.
            expect(barBoxes.length).toBeGreaterThan(0);
            expect(scatterBoxes.length).toBeGreaterThan(0);
            // A hideable scatter label must never remain visible on top of a bar's inside label.
            for (const barBox of barBoxes) {
                for (const scatterBox of scatterBoxes) {
                    expect(overlaps(barBox, scatterBox)).toBe(false);
                }
            }
        });
    });

    describe('cross-series obstacles (baked histogram inside label vs scatter label)', () => {
        type Box = { x: number; y: number; width: number; height: number };
        const overlaps = (a: Box, b: Box) =>
            a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

        // Six points fall in bin [0, 4), so its inside-centre label sits at y = 3; the HIT scatter point sits
        // just below that centre, so its `top` candidate lands on the baked label.
        const histogramData = [{ x: 1 }, { x: 1 }, { x: 2 }, { x: 2 }, { x: 3 }, { x: 3 }, { x: 5 }, { x: 9 }];
        const scatterData = [
            { x: 2, y: 2.8, name: 'HIT' },
            { x: 6, y: 1, name: 'S1' },
            { x: 10, y: 1, name: 'S2' },
        ];

        const options = (): any => ({
            legend: { enabled: false },
            axes: { x: { type: 'number' }, y: { type: 'number' } },
            series: [
                {
                    type: 'histogram',
                    xKey: 'x',
                    data: histogramData,
                    bins: [
                        [0, 4],
                        [4, 8],
                        [8, 12],
                    ],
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

        it('renders with the scatter label cleared off the histogram inside label', async () => {
            await renderAndSnapshot(options());
        });

        it('drops a hideable scatter label overlapping a histogram inside label', async () => {
            const opts = options();
            chart = await createChart(opts);
            const histogramBoxes = seriesVisibleLabelBoxes(chart, 0);
            const scatterBoxes = seriesVisibleLabelBoxes(chart, 1);
            // Anti-vacuous guards: both series must render labels for the invariant to mean anything.
            expect(histogramBoxes.length).toBeGreaterThan(0);
            expect(scatterBoxes.length).toBeGreaterThan(0);
            // A hideable scatter label must never remain visible on top of a histogram's inside label.
            for (const histogramBox of histogramBoxes) {
                for (const scatterBox of scatterBoxes) {
                    expect(overlaps(histogramBox, scatterBox)).toBe(false);
                }
            }
        });
    });

    describe('histogram placement cascade and own-label hiding', () => {
        // The single bin's `outside-end` label overflows the series area, so a hideable single-placement label
        // is dropped while a placement array cascades to an inside candidate that fits.
        const data = Array.from({ length: 10 }, () => ({ x: 0.5 }));
        const options = (collision: object, placement: string | string[] = 'outside-end'): any => ({
            data,
            legend: { enabled: false },
            padding: { top: 100, right: 10, bottom: 10, left: 10 },
            axes: { x: { type: 'number' }, y: { type: 'number', min: 0, max: 10 } },
            series: [
                {
                    type: 'histogram',
                    xKey: 'x',
                    bins: [[0, 1]],
                    label: { enabled: true, placement, collision },
                },
            ],
        });
        const visibleLabelCount = () => {
            return getVisibleLabelNodes(chart).length;
        };
        const render = async (collision: object, placement?: string | string[]) => {
            const opts = options(collision, placement);
            chart = await createChart(opts);
            return visibleLabelCount();
        };

        it('drops a hideable outside label overflowing the series area', async () => {
            expect(await render({ alwaysShow: false, collideWith: { seriesArea: false } })).toBe(0);
        });

        it('keeps the same label when it is not hideable (alwaysShow: true)', async () => {
            expect(await render({ alwaysShow: true, collideWith: { seriesArea: false } })).toBe(1);
        });

        it('cascades a hideable outside label to an inside placement that fits', async () => {
            // The single `outside-end` label above hides (0); the array falls through to `inside-center`,
            // which fits inside the tall bin, so the label is kept even though `alwaysShow` is false.
            expect(
                await render({ alwaysShow: false, collideWith: { seriesArea: false } }, [
                    'outside-end',
                    'inside-center',
                ])
            ).toBe(1);
        });

        // With a cascade that has a non-inside fallback, a label too large for the bin keeps its full text and
        // cascades outside; only an inside-only placement binds the text to the bar.
        it('keeps full text and cascades an oversized inside-first label to the outside fallback', async () => {
            // A narrow, centred bin whose long label cannot fit inside, so the full text must cascade to the
            // outside fallback rather than being fitted to the tiny inside container.
            const opts: any = {
                data: Array.from({ length: 5 }, () => ({ x: 2 })),
                legend: { enabled: false },
                padding: { top: 100, right: 100, bottom: 10, left: 100 },
                axes: { x: { type: 'number', min: 0, max: 4 }, y: { type: 'number', min: 0, max: 100 } },
                series: [
                    {
                        type: 'histogram',
                        xKey: 'x',
                        bins: [[1.9, 2.1]],
                        label: {
                            enabled: true,
                            formatter: () => 'WWWWWWWWWWWWWWWWWWWW',
                            placement: ['inside-center', 'outside-end'],
                            collision: { alwaysShow: false },
                        },
                    },
                ],
            };
            chart = await createChart(opts);
            const labels = getVisibleLabelNodes<{ label?: { placement?: string } }>(chart);
            expect(labels).toHaveLength(1);
            expect(labels[0].datum?.label?.placement).toBe('outside-end');
        });

        // Three bins: one keeping `outside-end` above the bar, one overflowing the top and cascading to
        // `inside-center`, and one whose label is too wide inside, exercising the overflow policy.
        const multiBinCascade = (label: object) => {
            const binData = [
                ...Array.from({ length: 3 }, () => ({ x: 0.5 })),
                ...Array.from({ length: 6 }, () => ({ x: 1.5 })),
                ...Array.from({ length: 10 }, () => ({ x: 2.5 })),
                ...Array.from({ length: 10 }, () => ({ x: 3.5 })),
            ];
            return {
                data: binData,
                legend: { enabled: false },
                padding: { top: 60, right: 10, bottom: 10, left: 10 },
                axes: { x: { type: 'number' }, y: { type: 'number', min: 0, max: 10 } },
                series: [
                    {
                        type: 'histogram',
                        xKey: 'x',
                        bins: [
                            [0, 1],
                            [1, 2],
                            [2, 3],
                            [3, 4],
                        ],
                        label: {
                            enabled: true,
                            formatter: ({ binIndex, frequency }: any) =>
                                binIndex === 3 ? 'WWWWWWWWWWWWWWWWWWWW' : String(frequency),
                            placement: ['outside-end', 'inside-center'],
                            collision: { alwaysShow: false, collideWith: { seriesArea: false } },
                            ...label,
                        },
                    },
                ],
            };
        };

        // A placement array turns truncation on, so the oversized label is ellipsised into the candidate
        // that keeps the most of it rather than dropped.
        it('renders outside, cascaded-inside and dropped labels across a multi-bin chart', async () => {
            await renderAndSnapshot(multiBinCascade({}));
        });

        // Opting out of truncation leaves nothing to fall back on: every candidate for the oversized
        // label overflows at full text, so it is dropped instead.
        it('drops rather than truncates the oversized label when truncate is off', async () => {
            await renderAndSnapshot(multiBinCascade({ truncate: false }));
        });
    });

    // A `placement` array is an ordered fallback list: the first candidate that clears its obstacles wins,
    // so an array whose first candidate already fits renders identically to that single placement.
    describe('bar-family placement cascade (first fitting candidate wins)', () => {
        const barData = Array.from({ length: 8 }, (_, i) => ({ x: `C${i}`, y: 20 + 10 * Math.sin(i) }));
        const barOptions = (
            placement: AgBarSeriesLabelPlacement | AgBarSeriesLabelPlacement[]
        ): AgCartesianChartOptions => ({
            data: barData,
            legend: { enabled: false },
            axes: { x: { type: 'category', position: 'bottom' }, y: { type: 'number', position: 'left' } },
            series: [{ type: 'bar', xKey: 'x', yKey: 'y', label: { enabled: true, placement } }],
        });

        it('bar renders an array placement identically to its fitting first candidate', async () => {
            await expectPixelIdenticalAcrossUpdate(
                ctx,
                createChart,
                barOptions('inside-end'),
                barOptions(['inside-end', 'outside-end'])
            );
        });

        const histData = Array.from({ length: 8 }, (_, i) => ({ x: 20 + 10 * Math.sin(i) }));
        const histOptions = (
            placement: AgHistogramSeriesLabelPlacement | AgHistogramSeriesLabelPlacement[]
        ): AgCartesianChartOptions => ({
            data: histData,
            legend: { enabled: false },
            axes: { x: { type: 'number', position: 'bottom' }, y: { type: 'number', position: 'left' } },
            series: [{ type: 'histogram', xKey: 'x', label: { enabled: true, placement } }],
        });

        it('histogram renders an array placement identically to its fitting first candidate', async () => {
            await expectPixelIdenticalAcrossUpdate(
                ctx,
                createChart,
                histOptions('inside-center'),
                histOptions(['inside-center', 'outside-end'])
            );
        });
    });

    // An earlier label of the same series holding a label's first choice gives it up when that moves the pair less.
    describe('trading a first-choice slot within a series', () => {
        it('gives a wide column label its outer slot over a narrow neighbour', async () => {
            const wide = 'A much, much wider label';
            await renderAndSnapshot({
                data: [
                    { x: 'a', y: 40, name: 'A' },
                    { x: 'b', y: 41, name: wide },
                    ...Array.from({ length: 10 }, (_, i) => ({ x: `c${i}`, y: 1, name: '' })),
                ],
                legend: { enabled: false },
                axes: { x: { type: 'category', position: 'bottom' }, y: { type: 'number', position: 'left' } },
                series: [
                    {
                        type: 'bar',
                        xKey: 'x',
                        yKey: 'y',
                        fillOpacity: 0.5,
                        label: { placement: ['outside-end', 'inside-end'], formatter: ({ datum }: any) => datum.name },
                    },
                ],
            });
            const [narrow, wideLabel] = getVisibleLabelNodes(chart);
            expect([narrow.text, wideLabel.text]).toEqual(['A', wide]);
            expect(narrow.y).toBeGreaterThan(wideLabel.y);
        });

        it('moves the label that is cheaper to move off a crowded point', async () => {
            const data = [0, 1, 2].flatMap((i) => [
                { x: i * 10, y: 50, label: 'A' },
                { x: i * 10 + 0.6, y: 51, label: 'Second\nlabel' },
            ]);
            await renderAndSnapshot({
                data,
                legend: { enabled: false },
                axes: {
                    x: { type: 'number', position: 'bottom', min: -5, max: 30 },
                    y: { type: 'number', position: 'left', min: 0, max: 100 },
                },
                series: [
                    {
                        type: 'scatter',
                        xKey: 'x',
                        yKey: 'y',
                        labelKey: 'label',
                        label: { enabled: true, placement: ['top', 'bottom'], truncate: false },
                    },
                ],
            });
            expect(placedLabelPlacements().map(({ text, placement }) => [text, placement])).toEqual(
                [0, 1, 2].flatMap(() => [
                    ['A', 'bottom'],
                    ['Second\nlabel', 'top'],
                ])
            );
        });
    });

    // `label.orientation` rotates bar-family labels: `horizontal` upright, the two `vertical` variants a
    // quarter-turn either way. Both a column and a horizontal bar are exercised per orientation.
    describe('bar label orientation', () => {
        const barData = Array.from({ length: 6 }, (_, i) => ({ cat: `Category ${i}`, value: 30 + 10 * Math.sin(i) }));
        const orientations: AgChartLabelOrientation[] = ['horizontal', 'vertical', 'vertical-reversed'];
        const barOrientationOptions = (
            orientation: AgChartLabelOrientation | AgChartLabelOrientation[] | undefined,
            direction: 'vertical' | 'horizontal'
        ): AgCartesianChartOptions => ({
            data: barData,
            legend: { enabled: false },
            axes:
                direction === 'vertical'
                    ? { x: { type: 'category', position: 'bottom' }, y: { type: 'number', position: 'left' } }
                    : { x: { type: 'number', position: 'bottom' }, y: { type: 'category', position: 'left' } },
            series: [
                {
                    type: 'bar',
                    xKey: 'cat',
                    yKey: 'value',
                    direction,
                    label: { enabled: true, ...(orientation != null && { orientation }) },
                },
            ],
        });

        for (const orientation of orientations) {
            it(`renders a column with orientation '${orientation}'`, async () => {
                await renderAndSnapshot(barOrientationOptions(orientation, 'vertical'));
            });

            it(`renders a horizontal bar with orientation '${orientation}'`, async () => {
                await renderAndSnapshot(barOrientationOptions(orientation, 'horizontal'));
            });
        }

        // `horizontal` maps to 0deg (upright), so it must render identically to an unrotated label —
        // pinning the mapping and the unset default.
        it('renders a horizontal label identically to no orientation', async () => {
            await expectPixelIdenticalAcrossUpdate(
                ctx,
                createChart,
                barOrientationOptions(undefined, 'vertical'),
                barOrientationOptions('horizontal', 'vertical')
            );
        });

        // Orientation array fall-through: many thin columns whose long upright (horizontal) label
        // overflows the bar width, forcing every label through to vertical.
        const thinColumns = (
            orientation: AgChartLabelOrientation | AgChartLabelOrientation[]
        ): AgCartesianChartOptions => ({
            data: Array.from({ length: 12 }, (_, i) => ({ cat: `Category ${i}`, value: 50 })),
            legend: { enabled: false },
            axes: { x: { type: 'category', position: 'bottom' }, y: { type: 'number', position: 'left' } },
            series: [
                {
                    type: 'bar',
                    xKey: 'cat',
                    yKey: 'value',
                    direction: 'vertical',
                    label: { enabled: true, orientation, formatter: () => 'WWWWWWWWWW' },
                },
            ],
        });

        // Every horizontal label overflows its thin bar, so the array resolves to vertical for all
        // of them — matching a fixed `vertical` orientation exactly.
        it('falls through to vertical when the horizontal label overflows a thin bar', async () => {
            await expectPixelIdenticalAcrossUpdate(
                ctx,
                createChart,
                thinColumns(['horizontal', 'vertical']),
                thinColumns('vertical')
            );
        });

        // A single-element array has nothing to resolve, so it must render identically to the scalar
        // (the byte-identical fast path that keeps existing charts out of the placement engine).
        it('renders a single-element orientation array identically to the scalar', async () => {
            await expectPixelIdenticalAcrossUpdate(
                ctx,
                createChart,
                barOrientationOptions(['vertical'], 'vertical'),
                barOrientationOptions('vertical', 'vertical')
            );
        });

        // Once a bar is too narrow for horizontal the engine picks vertical, and a bar too narrow for even
        // vertical hides its label; neither may revert to the horizontal bake made at node-data time.
        it('keeps a narrowing bar label vertical instead of reverting to horizontal', async () => {
            const optionsAt = (width: number) => {
                const chartOptions: AgCartesianChartOptions = {
                    data: Array.from({ length: 8 }, (_, i) => ({ cat: `Category ${i}`, value: 100 })),
                    legend: { enabled: false },
                    axes: {
                        x: { type: 'category', position: 'bottom' },
                        y: { type: 'number', position: 'left', max: 100 },
                    },
                    series: [
                        {
                            type: 'bar',
                            xKey: 'cat',
                            yKey: 'value',
                            label: {
                                enabled: true,
                                placement: 'inside-center',
                                orientation: ['horizontal', 'vertical'],
                                formatter: () => 'WWWWWWWWWW',
                            },
                        },
                    ],
                };
                prepareTestOptions(chartOptions);
                chartOptions.width = width;
                return chartOptions;
            };

            // Rotation of the first rendered label, or `undefined` once the bars are too narrow to show
            // any label at all.
            const firstLabelRotation = () => {
                const { labelData } = getSeriesContextNodeData<
                    unknown,
                    { label?: { text?: unknown; rotation?: number; hidden?: boolean } }
                >(chart);
                const labelled = labelData.find(
                    (d) => d.label != null && d.label.text !== '' && d.label.hidden !== true
                );
                return labelled == null ? undefined : (labelled.label?.rotation ?? 0);
            };

            // Bespoke: `optionsAt` applies the width under test after preparation, which the shared factory
            // would overwrite. This applies to every bare create in this suite.
            chart = AgCharts.create(optionsAt(1000));
            await waitForChartStability(chart);

            const rotations: (number | undefined)[] = [];
            for (const width of [1000, 700, 500, 350, 240, 160, 110, 70]) {
                await chart.update(optionsAt(width));
                await waitForChartStability(chart);
                rotations.push(firstLabelRotation());
            }

            // The scenario must actually reach vertical at some width, after which every label that is
            // still rendered stays vertical rather than reverting to the horizontal (0) bake.
            const firstVertical = rotations.findIndex((rotation) => rotation != null && rotation !== 0);
            expect(firstVertical).toBeGreaterThanOrEqual(0);
            for (let i = firstVertical; i < rotations.length; i++) {
                expect(rotations[i]).not.toBe(0);
            }
        });

        // A vertical label pivots on its untransformed glyph-box centre; re-deriving that pivot from an
        // already-rotated box would make it walk on every resize.
        it('keeps a vertical label pivot stable across resizes (no drift)', async () => {
            const optionsAt = (width: number) => {
                const chartOptions: AgCartesianChartOptions = {
                    data: Array.from({ length: 12 }, (_, i) => ({ cat: `Category ${i}`, value: 50 })),
                    legend: { enabled: false },
                    axes: { x: { type: 'category', position: 'bottom' }, y: { type: 'number', position: 'left' } },
                    series: [
                        {
                            type: 'bar',
                            xKey: 'cat',
                            yKey: 'value',
                            label: {
                                enabled: true,
                                placement: 'inside-center',
                                orientation: ['horizontal', 'vertical'],
                                formatter: () => 'WWWWWWWWWW',
                            },
                        },
                    ],
                };
                prepareTestOptions(chartOptions);
                chartOptions.width = width;
                return chartOptions;
            };

            const firstRotatedLabelPivot = () => {
                return getVisibleLabelTextNodes(chart).find((node) => node.rotation !== 0);
            };

            chart = AgCharts.create(optionsAt(900));
            await waitForChartStability(chart);

            const initial = firstRotatedLabelPivot();
            // Anti-vacuous guard: the scenario must actually produce a rotated (vertical) label.
            expect(initial).toBeDefined();
            const { rotationCenterX, rotationCenterY } = initial!;

            for (const width of [900, 700, 500, 700, 900, 500, 900]) {
                await chart.update(optionsAt(width));
                await waitForChartStability(chart);
            }

            const settled = firstRotatedLabelPivot();
            expect(settled).toBeDefined();
            expect(settled!.rotationCenterX).toBeCloseTo(rotationCenterX);
            expect(settled!.rotationCenterY).toBeCloseTo(rotationCenterY);
        });

        // An inside-start/end label rotated to the along-bar orientation pivots on its glyph centre,
        // which sits on the bar's edge, so the engine must slide it flush back inside the rect.
        const thinTallColumns = (placement: AgBarSeriesLabelPlacement): AgCartesianChartOptions => ({
            data: Array.from({ length: 10 }, (_, i) => ({ cat: `Category ${i}`, value: 100 })),
            legend: { enabled: false },
            axes: { x: { type: 'category', position: 'bottom' }, y: { type: 'number', position: 'left', max: 100 } },
            series: [
                {
                    type: 'bar',
                    xKey: 'cat',
                    yKey: 'value',
                    label: {
                        enabled: true,
                        placement,
                        orientation: ['horizontal', 'vertical'],
                        formatter: () => 'WWWWWWWWWW',
                    },
                },
            ],
        });

        const insidePlacements: AgBarSeriesLabelPlacement[] = ['inside-start', 'inside-end'];
        for (const placement of insidePlacements) {
            it(`keeps a resolved '${placement}' label inside the bar rect`, async () => {
                await renderAndSnapshot(thinTallColumns(placement));
            });

            it(`slides a resolved '${placement}' label flush within the bar rect`, async () => {
                const options = thinTallColumns(placement);
                chart = await createChart(options);

                const { nodeData: bars } = getSeriesContextNodeData<LabelBox>(chart);
                const rotatedLabels = getVisibleLabelTextNodes(chart).filter((node) => node.rotation !== 0);

                // Anti-vacuous guard: the scenario must actually resolve to a rotated label per bar.
                expect(rotatedLabels.length).toBe(bars.length);

                for (const node of rotatedLabels) {
                    const bbox = node.getBBox();
                    expect(bbox).toBeDefined();
                    const bar = bars.find(
                        (b) => bbox.x + bbox.width / 2 >= b.x && bbox.x + bbox.width / 2 <= b.x + b.width
                    );
                    expect(bar).toBeDefined();
                    expect(bbox.y).toBeGreaterThanOrEqual(bar!.y - 0.5);
                    expect(bbox.y + bbox.height).toBeLessThanOrEqual(bar!.y + bar!.height + 0.5);
                }
            });
        }
    });

    // A baked bar label (orientation array, single placement, default `alwaysShow`) still needs its
    // orientation resolved, but must never see its own footprint as a `label` obstacle.
    describe('orientation-array bar label is not its own obstacle', () => {
        const barData = Array.from({ length: 8 }, (_, i) => ({ cat: `Category ${i}`, bar: 30 + 10 * Math.sin(i) }));
        const comboData = barData.map((d, i) => ({ ...d, line: 20 + 8 * Math.cos(i) }));
        const plainAxes = {
            x: { type: 'category', position: 'bottom' },
            y: { type: 'number', position: 'left' },
        };

        // `alwaysShow` pins the baked path: an orientation array alone would route the label through positioned
        // candidates, a different mechanism from the self-obstacle behaviour pinned here.
        const barLabel = {
            enabled: true,
            orientation: ['horizontal', 'vertical'] as const,
            placement: 'outside-end',
            collision: { alwaysShow: true },
        };

        const barRotations = () => {
            const visible = getVisibleLabelNodes(chart).length;
            const rotations = getSeriesContextNodeData<unknown, { label?: { rotation?: number } }>(chart).labelData.map(
                (d) => d.label?.rotation ?? 0
            );
            return { visible, rotations };
        };

        it('places every bar label at its single-series orientation alongside a second collision series', async () => {
            const barOnlyOptions: any = {
                data: barData,
                legend: { enabled: false },
                axes: plainAxes,
                series: [{ type: 'bar', xKey: 'cat', yKey: 'bar', label: barLabel }],
            };
            chart = await createChart(barOnlyOptions);
            const baseline = barRotations();
            // Anti-vacuous guard: every bar must actually render a label in the baseline.
            expect(baseline.visible).toBe(barData.length);

            chart.destroy();
            const comboOptions: any = {
                data: comboData,
                legend: { enabled: false },
                axes: plainAxes,
                series: [
                    { type: 'bar', xKey: 'cat', yKey: 'bar', label: barLabel },
                    {
                        type: 'line',
                        xKey: 'cat',
                        yKey: 'line',
                        marker: { enabled: true, size: 6 },
                        label: { enabled: true, placement: 'bottom' },
                    },
                ],
            };
            chart = await createChart(comboOptions);
            const combo = barRotations();

            // A self-obstacle would make the bar wrongly perceive a collision with its own label,
            // potentially hiding it or flipping its orientation once a second series is present.
            expect(combo.visible).toBe(barData.length);
            expect(combo.rotations).toEqual(baseline.rotations);
        });

        it('does not contribute its own routed label as a `label` obstacle for other series to avoid', async () => {
            const options: any = {
                data: comboData,
                legend: { enabled: false },
                axes: { x: { type: 'category', position: 'bottom' }, y: { type: 'number', position: 'left' } },
                series: [
                    { type: 'bar', xKey: 'cat', yKey: 'bar', label: barLabel },
                    {
                        type: 'line',
                        xKey: 'cat',
                        yKey: 'line',
                        marker: { enabled: true, size: 6 },
                        label: { enabled: true, placement: 'bottom' },
                    },
                ],
            };
            chart = await createChart(options);

            const obstacles = getSeriesLabelObstacles(chart);
            // Anti-vacuous guard: the bar still contributes its rects as `shape` obstacles.
            expect(obstacles.length).toBe(barData.length);
            expect(obstacles.every((o) => o.category === 'shape')).toBe(true);
        });
    });

    // Inside-label spacing is a gap from the bar's value end, so it applies along the bar's length axis
    // only; a candidate spanning the bar's full cross-axis width must not be rejected as a collision.
    describe('inside-label spacing applies only along the bar-length axis', () => {
        const labelNodes = () => {
            const { nodeData: bars } = getSeriesContextNodeData<LabelBox>(chart);
            const labels = getVisibleLabelTextNodes(chart);
            return { bars, labels };
        };

        it('vertical bar: keeps the horizontal label spanning the bar width instead of rotating it', async () => {
            const spacing = 35;
            const chartOptions: AgCartesianChartOptions = {
                data: Array.from({ length: 8 }, (_, i) => ({ cat: `Category ${i}`, value: 100 })),
                legend: { enabled: false },
                axes: {
                    x: { type: 'category', position: 'bottom' },
                    y: { type: 'number', position: 'left', max: 100 },
                },
                series: [
                    {
                        type: 'bar',
                        xKey: 'cat',
                        yKey: 'value',
                        label: {
                            enabled: true,
                            placement: 'inside-center',
                            orientation: ['horizontal', 'vertical'],
                            spacing,
                            formatter: () => 'Hello',
                        },
                    },
                ],
            };
            prepareTestOptions(chartOptions);
            // Bespoke: the size under test is applied after preparation, which the shared factory would overwrite.
            // This applies to every bare create in this suite.
            // Thin columns (each narrower than twice the spacing) so an all-sides inset region would reject the
            // horizontal label, while it still fits the bar's full width.
            chartOptions.width = 500;
            chartOptions.height = 400;
            chart = AgCharts.create(chartOptions);
            await waitForChartStability(chart);

            const { bars, labels } = labelNodes();
            expect(labels.length).toBe(bars.length);
            for (const node of labels) {
                const bbox = node.getBBox();
                expect(bbox).toBeDefined();
                const bar = bars.find(
                    (b) => bbox.x + bbox.width / 2 >= b.x && bbox.x + bbox.width / 2 <= b.x + b.width
                );
                expect(bar).toBeDefined();
                // The label stayed horizontal: it fits the bar's full width with no cross-axis spacing.
                expect(node.rotation).toBe(0);
                expect(bbox.width).toBeLessThanOrEqual(bar!.width + 0.5);
                // Anti-vacuous: the label is wider than an all-sides inset region, which would have rejected the
                // horizontal candidate and rotated it to vertical.
                expect(bbox.width).toBeGreaterThan(bar!.width - 2 * spacing);
            }
        });

        it('horizontal bar: keeps the vertical label spanning the bar height instead of rotating it', async () => {
            const spacing = 35;
            const chartOptions: AgCartesianChartOptions = {
                data: Array.from({ length: 8 }, (_, i) => ({ cat: `Category ${i}`, value: 100 })),
                legend: { enabled: false },
                axes: {
                    x: { type: 'number', position: 'bottom', max: 100 },
                    y: { type: 'category', position: 'left' },
                },
                series: [
                    {
                        type: 'bar',
                        direction: 'horizontal',
                        xKey: 'cat',
                        yKey: 'value',
                        label: {
                            enabled: true,
                            placement: 'inside-center',
                            orientation: ['vertical', 'horizontal'],
                            spacing,
                            formatter: () => 'Hello',
                        },
                    },
                ],
            };
            prepareTestOptions(chartOptions);
            // Thin bars (each shorter than twice the spacing) so an all-sides inset region would reject the
            // vertical label, while it still fits the bar's full height.
            chartOptions.width = 400;
            chartOptions.height = 500;
            chart = AgCharts.create(chartOptions);
            await waitForChartStability(chart);

            const { bars, labels } = labelNodes();
            expect(labels.length).toBe(bars.length);
            for (const node of labels) {
                const bbox = node.getBBox();
                expect(bbox).toBeDefined();
                const bar = bars.find(
                    (b) => bbox.y + bbox.height / 2 >= b.y && bbox.y + bbox.height / 2 <= b.y + b.height
                );
                expect(bar).toBeDefined();
                // The label stayed vertical: it fits the bar's full height with no cross-axis spacing.
                expect(node.rotation).not.toBe(0);
                expect(bbox.height).toBeLessThanOrEqual(bar!.height + 0.5);
                // Anti-vacuous: the label is taller than an all-sides inset region.
                expect(bbox.height).toBeGreaterThan(bar!.height - 2 * spacing);
            }
        });
    });

    // `alwaysShow` gates only the terminal hide-vs-keep decision; it is orthogonal to fit and placement
    // cascade, which always apply.
    describe('collision.alwaysShow (acceptance criteria)', () => {
        it('alwaysShow: false hides a label that cannot avoid a collision', async () => {
            // Anti-vacuous guard: some labels must actually collide for the assertion to be meaningful.
            const placed = await renderPlaced({ collision: { alwaysShow: false } });
            expect(placed.length).toBeLessThan(closeData.length);
        });

        it('alwaysShow: true keeps every label visible at its least-overflow candidate', async () => {
            const placed = await renderPlaced({ collision: { alwaysShow: true } });
            expect(placed.length).toBe(closeData.length);
        });

        it('still cascades a placement fallback for a kept label when alwaysShow is true', async () => {
            const placed = await renderPlaced({
                collision: { alwaysShow: true },
                placement: ['top', 'bottom'],
            });
            expect(placed.length).toBe(closeData.length);
            // Anti-vacuous guard: at least one label must have been pushed off the default 'top' candidate.
            expect(placed.some((label) => label.placement === 'bottom')).toBe(true);
        });

        it('still wraps and truncates a kept label when alwaysShow is true', async () => {
            const placed = await renderPlaced({
                collision: { alwaysShow: true },
                maxWidth: 20,
                wrapping: 'on-space',
                truncate: true,
                formatter: () => 'A very long label that must wrap and truncate',
            });
            expect(placed.length).toBe(closeData.length);
            const texts = placed.map((label) => String(label.text ?? ''));
            expect(texts.some((text) => text.includes('\n'))).toBe(true);
            expect(texts.some((text) => text.includes('…'))).toBe(true);
        });
    });

    // `collision.threshold` applies to the label's own box: 0 is a no-op, a negative value tolerates overlap
    // up to `|threshold|` px and must still pass validation.
    describe('collision.threshold (acceptance criteria)', () => {
        it('threshold: 0 keeps the label box unchanged, hiding a colliding label', async () => {
            const placed = await renderPlaced({ collision: { alwaysShow: false, threshold: 0 } });
            // Anti-vacuous guard: labels must actually collide for the tolerance assertions to be meaningful.
            expect(placed.length).toBeLessThan(closeData.length);
        });

        it('a negative threshold tolerates overlap and keeps every label', async () => {
            const placed = await renderPlaced({ collision: { alwaysShow: false, threshold: -1000 } });
            expect(placed.length).toBe(closeData.length);
        });
    });

    // The threshold is a property of the label's own box, so it acts identically on both axes, against
    // obstacles and against the shape the label sits on alike.
    describe('collision.threshold applies on both axes', () => {
        // The top segment is short in the first category and tall in the rest, so only the first
        // label is bound by the value axis — isolating the axis a negative threshold has to relax.
        const stackedOptions = (threshold: number): AgCartesianChartOptions => ({
            data: [
                { cat: 'A', base: 14, top: 6 },
                { cat: 'B', base: 124, top: 20 },
                { cat: 'C', base: 112, top: 20 },
            ],
            legend: { enabled: false },
            series: [
                { type: 'bar', xKey: 'cat', yKey: 'base', stacked: true },
                {
                    type: 'bar',
                    xKey: 'cat',
                    yKey: 'top',
                    stacked: true,
                    label: {
                        enabled: true,
                        placement: 'inside-center',
                        // Binds the label's fit to the segment rect, so the value-axis extent decides
                        // how many lines survive rather than the fit policy alone.
                        truncate: true,
                        formatter: () => 'wwwwwwww w wwwwww wwwwwww wwwwwwwww wwwwwwwwww wwww ww',
                        collision: { alwaysShow: false, threshold },
                    },
                },
            ],
        });

        const shortSegmentLabelBox = async (threshold: number) => {
            chart?.destroy();
            const options = stackedOptions(threshold);
            chart = await createChart(options);
            const [node] = getSeriesSelectionNodes<RotatableText>(chart, 'labelSelection', 1);
            expect(node).toBeDefined();
            expect(node.visible).toBe(true);
            const box = node.getBBox();
            expect(box).toBeDefined();
            return box;
        };

        it('a negative threshold relaxes the value axis, not just the cross axis', async () => {
            const at0 = await shortSegmentLabelBox(0);
            const relaxed = await shortSegmentLabelBox(-50);
            // Cross axis: the label is already allowed to bleed past the bar's sides.
            expect(relaxed.width).toBeGreaterThan(at0.width);
            // Value axis: it must gain the same tolerance and wrap to more lines, rather than staying
            // pinned to the single line the short segment's height allows.
            expect(relaxed.height).toBeGreaterThan(at0.height);
        });

        // Narrow bars of varied height, so a label too big for its bar spills past the sides (cross axis)
        // and past a short bar's ends (value axis) rather than being truncated back inside it.
        const spillOptions = (threshold: number) => ({
            data: [
                { cat: 'A', value: 8 },
                { cat: 'B', value: 60 },
                { cat: 'C', value: 14 },
                { cat: 'D', value: 90 },
                { cat: 'E', value: 22 },
            ],
            legend: { enabled: false },
            series: [
                {
                    type: 'bar',
                    xKey: 'cat',
                    yKey: 'value',
                    label: {
                        enabled: true,
                        placement: 'inside-center',
                        truncate: true,
                        color: 'black',
                        formatter: () => 'Inside label that overflows its bar',
                        collision: { alwaysShow: false, threshold },
                    },
                },
            ],
        });

        it('renders inside labels spilling past their bar on both axes', async () => {
            await renderAndSnapshot(spillOptions(-40));
        });
    });

    // A positive threshold is clearance from other obstacles: it neither blocks a label on its own
    // marker or shape nor takes room off the shape it is fitted to.
    describe("collision.threshold ignores the label's own shape and marker", () => {
        const sparsePoints = [
            { x: 3, y: 20, label: 'Alpha' },
            { x: 9, y: 60, label: 'Beta' },
            { x: 15, y: 40, label: 'Gamma' },
            { x: 21, y: 70, label: 'Delta' },
        ];
        const sparseAxes = {
            x: { position: 'bottom', type: 'number', min: 0, max: 24 },
            y: { position: 'left', type: 'number', min: 0, max: 100 },
        };

        it('keeps directional labels whose threshold exceeds their spacing beside their own markers', async () => {
            chart = await createChart({
                data: sparsePoints,
                legend: { enabled: false },
                axes: sparseAxes,
                series: [
                    {
                        type: 'scatter',
                        xKey: 'x',
                        yKey: 'y',
                        labelKey: 'label',
                        size: 16,
                        label: {
                            enabled: true,
                            placement: 'top',
                            spacing: 5,
                            collision: { alwaysShow: false, threshold: 12 },
                        },
                    },
                ],
            } as AgCartesianChartOptions);
            expect(placedLabelPlacements()).toHaveLength(sparsePoints.length);
            await compareImageSnapshot(chart, ctx, IMAGE_SNAPSHOT_DEFAULTS);
        });

        const insideLabelTexts = async (type: 'line' | 'area' | 'scatter', threshold: number) => {
            chart?.destroy();
            chart = await createChart({
                data: sparsePoints,
                legend: { enabled: false },
                axes: sparseAxes,
                series: [
                    {
                        type,
                        xKey: 'x',
                        yKey: 'y',
                        ...(type === 'scatter'
                            ? { labelKey: 'label', size: 40 }
                            : { marker: { enabled: true, size: 40 } }),
                        label: {
                            enabled: true,
                            placement: 'inside',
                            truncate: true,
                            formatter: ({ datum }: any) => datum.label,
                            collision: { alwaysShow: false, threshold },
                        },
                    },
                ],
            } as any);
            return renderedLabelTexts();
        };

        for (const type of ['line', 'area', 'scatter'] as const) {
            it(`${type}: fits inside labels to the whole marker at a positive threshold`, async () => {
                const unspaced = await insideLabelTexts(type, 0);
                expect(unspaced).toHaveLength(sparsePoints.length);
                expect(await insideLabelTexts(type, 12)).toEqual(unspaced);
            });
        }

        const insideBarOptions = (threshold: number): AgCartesianChartOptions => ({
            data: [
                { cat: 'A', value: 8 },
                { cat: 'B', value: 60 },
                { cat: 'C', value: 14 },
                { cat: 'D', value: 90 },
                { cat: 'E', value: 22 },
            ],
            legend: { enabled: false },
            axes: { y: { type: 'number', position: 'left', min: 0, max: 100 } },
            series: [
                {
                    type: 'bar',
                    xKey: 'cat',
                    yKey: 'value',
                    label: {
                        enabled: true,
                        placement: 'inside-center',
                        truncate: true,
                        wrapping: 'on-space',
                        formatter: () => 'Inside label wrapped and truncated to the whole of its own bar',
                        collision: { threshold },
                    },
                },
            ],
        });

        it('bar: fits inside labels to the whole bar at a positive threshold', async () => {
            chart = await createChart(insideBarOptions(0));
            const unspaced = renderedLabelTexts();
            expect(unspaced.some((text) => text.includes('…'))).toBe(true);
            chart.destroy();
            chart = await createChart(insideBarOptions(4));
            expect(renderedLabelTexts()).toEqual(unspaced);
            await compareImageSnapshot(chart, ctx, IMAGE_SNAPSHOT_DEFAULTS);
        });
    });

    // Each threshold sits between the gap from a label to the neighbouring bar and the gap to the
    // neighbouring label, so only the bar can collide.
    describe('neighbouring-bar threshold', () => {
        const groupedData = [
            { q: 'Q1', a: 40, b: 40, c: 40, d: 40 },
            { q: 'Q2', a: 65, b: 65, c: 65, d: 65 },
            { q: 'Q3', a: 50, b: 50, c: 50, d: 50 },
            { q: 'Q4', a: 30, b: 30, c: 30, d: 30 },
        ];
        const horizontalBars = (yKeys: string[], threshold: number, extra: object = {}) =>
            yKeys.map((yKey) => ({
                type: 'bar',
                direction: 'horizontal',
                xKey: 'q',
                yKey,
                itemPadding: 0,
                ...extra,
                label: { enabled: true, placement: 'inside-end', collision: { threshold } },
            }));
        const visibleLabelCounts = (seriesCount: number) =>
            Array.from({ length: seriesCount }, (_, index) => getVisibleLabelTextNodes(chart, index).length);

        it.each([
            {
                name: 'ignored inside, beside its group',
                options: { data: groupedData, series: horizontalBars(['a', 'b', 'c', 'd'], 5) },
                expected: [4, 4, 4, 4],
            },
            {
                name: 'ignored inside, beside another stack',
                options: {
                    data: groupedData,
                    series: horizontalBars(['a', 'b', 'c', 'd'], 5, { stacked: true }).map((series, index) => ({
                        ...series,
                        stackGroup: `group${index}`,
                    })),
                },
                expected: [4, 4, 4, 4],
            },
            {
                name: 'ignored inside, beside its stack',
                options: {
                    // Each `a` segment fits its label and itemPadding, but not the default threshold as well.
                    data: groupedData.map(({ q }) => ({ q, a: 8.25, b: -50 })),
                    axes: { y: { type: 'number', position: 'left', min: -100, max: 100 } },
                    series: ['a', 'b'].map((yKey) => ({
                        type: 'bar',
                        xKey: 'q',
                        yKey,
                        stacked: true,
                        label: { enabled: true },
                    })),
                },
                expected: [4, 4],
            },
            {
                name: 'ignored inside, beside its next bar',
                options: {
                    data: Array.from({ length: 16 }, (_, index) => ({ q: `Q${index}`, a: 40 + (index % 3) * 10 })),
                    axes: { y: { type: 'category', position: 'left', paddingInner: 0.02 } },
                    series: horizontalBars(['a'], 12),
                },
                expected: [16],
            },
            {
                name: 'ignored inside a histogram bin',
                options: {
                    data: Array.from({ length: 200 }, (_, index) => ({ v: index % 40 })),
                    series: [
                        {
                            type: 'histogram',
                            xKey: 'v',
                            bins: Array.from({ length: 40 }, (_, index) => [index, index + 1]),
                            label: { enabled: true, placement: 'inside-end', collision: { threshold: 7 } },
                        },
                    ],
                },
                expected: [40],
            },
            {
                name: 'kept outside, beside a longer bar',
                title: 'Outside labels',
                options: {
                    data: groupedData.map(({ q, b }) => ({ q, a: b / 2, b, c: b, d: b })),
                    series: horizontalBars(['a', 'b', 'c', 'd'], 5).map((series) => ({
                        ...series,
                        label: { ...series.label, placement: 'outside-end' },
                    })),
                },
                expected: [0, 4, 4, 4],
            },
            {
                name: 'hidden under a bar painted over it',
                options: { data: groupedData, series: horizontalBars(['a', 'b'], 5, { grouped: false }) },
                expected: [0, 4],
            },
        ])('$name', async ({ options, expected, title = 'Inside labels' }) => {
            chart = await createChart({
                width: 460,
                height: 600,
                title: { text: title },
                ...options,
            } as AgCartesianChartOptions);
            expect(visibleLabelCounts(expected.length)).toEqual(expected);
            await compareImageSnapshot(chart, ctx, IMAGE_SNAPSHOT_DEFAULTS);
        });
    });

    // `label.spacing` is the gap in px between a marker-based label and its anchor point; a larger value
    // pushes the label further from the marker along its placement direction.
    describe('label.spacing (acceptance criteria)', () => {
        // A single isolated point, so the label always takes its 'top' candidate with no collision.
        const spacingData = [{ x: 12, y: 50 }];

        const anchorGap = async (spacing: number) => {
            chart?.destroy();
            const options: any = {
                data: spacingData,
                legend: { enabled: false },
                axes: tightAxes,
                series: [
                    {
                        type: 'line',
                        xKey: 'x',
                        yKey: 'y',
                        marker: { enabled: true, size: 6 },
                        label: {
                            enabled: true,
                            formatter: ({ value }: any) => String(value),
                            placement: 'top',
                            spacing,
                        },
                    },
                ],
            };
            chart = await createChart(options);
            return topLabelAnchorGap({ placedLabelData: getPlacedLabelData(chart) });
        };

        it('measures spacing from the marker edge, so the anchor gap is marker radius + spacing', async () => {
            // marker size 6 => radius 3; the label box edge sits radius + spacing from the marker centre.
            const near = await anchorGap(5);
            const far = await anchorGap(40);
            expect(near).toBeCloseTo(3 + 5, 0);
            expect(far).toBeCloseTo(3 + 40, 0);
        });
    });

    // With markers disabled nothing is drawn at the vertex, so the label gap must not depend on the marker size.
    describe('markerless label gap', () => {
        const anchorGap = async (type: 'line' | 'area', markerEnabled: boolean) => {
            chart?.destroy();
            const options: any = {
                // Area draws nothing for a single datum, so use two well-separated points.
                data: [
                    { x: 4, y: 50 },
                    { x: 20, y: 50 },
                ],
                legend: { enabled: false },
                axes: { ...tightAxes, y: { position: 'left', type: 'number', min: 0, max: 100 } },
                series: [
                    {
                        type,
                        xKey: 'x',
                        yKey: 'y',
                        marker: { enabled: markerEnabled, size: 30 },
                        label: {
                            enabled: true,
                            formatter: ({ value }: any) => String(value),
                            placement: 'top',
                            spacing: 0,
                        },
                    },
                ],
            };
            chart = await createChart(options);
            return topLabelAnchorGap({ placedLabelData: getPlacedLabelData(chart) });
        };

        it('area: offsets a label by the same gap as line when markers are disabled', async () => {
            const area = await anchorGap('area', false);
            expect(area).toBeCloseTo(await anchorGap('line', false), 5);
            // Anti-vacuous guard: the same marker, drawn, does widen the gap.
            expect(await anchorGap('area', true)).toBeGreaterThan(area + 10);
        });
    });

    // Placement runs on every SERIES_UPDATE but is only recomputed when its inputs change; an option
    // that affects placement must still take effect across an update on the same chart.
    describe('placement invalidation across updates', () => {
        const denseData = Array.from({ length: 20 }, (_, i) => ({ x: i, y: 50 }));

        const lineOptions = (placement: string): any => ({
            data: denseData,
            legend: { enabled: false },
            axes: cartesianAxes,
            series: [
                {
                    type: 'line',
                    xKey: 'x',
                    yKey: 'y',
                    marker: { enabled: true, size: 6 },
                    label: {
                        enabled: true,
                        formatter: ({ value }: any) => `label-${value}`,
                        placement,
                        collision: { alwaysShow: true },
                    },
                },
            ],
        });

        const visibleLabelYs = () => {
            return getVisibleLabelTextNodes(chart).map((node) => node.getBBox().y);
        };

        it('re-places labels when label.placement changes on an existing chart', async () => {
            chart = await createChart(lineOptions('top'));
            const topYs = visibleLabelYs();
            // Anti-vacuous guard: placement is only observable when labels actually render.
            expect(topYs.length).toBeGreaterThan(0);

            await chart.update(prepareTestOptions(lineOptions('bottom')));
            await waitForChartStability(chart);
            const bottomYs = visibleLabelYs();

            expect(bottomYs.length).toBe(topYs.length);
            // A 'bottom' placement sits the label below each vertex, a 'top' one above it; if the option
            // change had not re-run placement the label positions would be identical.
            expect(bottomYs).not.toEqual(topYs);
        });
    });

    // Placement is greedy, so the order series resolve in decides which label claims a contested
    // candidate. That order must follow the chart's series order, not the order they last became visible.
    describe('placement order across a series visibility toggle', () => {
        const gdpData = [
            { year: 2015, usa: 2.9, china: 7, india: 8 },
            { year: 2016, usa: 1.8, china: 6.9, india: 8.3 },
            { year: 2017, usa: 2, china: 5.9, india: 6 },
            { year: 2018, usa: 3, china: 5.7, india: 5.6 },
            { year: 2019, usa: 3.2, china: 6, india: 3.4 },
            { year: 2020, usa: -2.2, china: 2.2, india: -5.8 },
            { year: 2021, usa: 5.8, china: 8.4, india: 9.7 },
            { year: 2022, usa: 1.9, china: 3, india: 7 },
            { year: 2023, usa: 2.5, china: 5.2, india: 8.2 },
            { year: 2024, usa: 2.8, china: 5, india: 6.5 },
        ];
        const emphasised = ({ datum }: any) => datum.year === 2018;

        // Only the 2018 point of each series carries a label, and its marker is enlarged, exactly as a
        // per-point emphasis styler does: three labels competing over one narrow band of the plot.
        const gdpOptions = (hidden?: string): any => ({
            data: gdpData,
            legend: { enabled: false },
            axes: {
                x: { position: 'bottom', type: 'number' },
                y: { position: 'left', type: 'number' },
            },
            series: ['usa', 'china', 'india'].map((yKey) => ({
                type: 'line',
                id: yKey,
                xKey: 'year',
                yKey,
                visible: yKey !== hidden,
                marker: {
                    enabled: true,
                    size: 7,
                    itemStyler: (params: any) => (emphasised(params) ? { size: 14 } : {}),
                },
                label: {
                    enabled: true,
                    formatter: ({ datum }: any) => `${yKey}-${datum.year}`,
                    placement: ['top', 'bottom', 'left', 'right'],
                    collision: { alwaysShow: true },
                    itemStyler: (params: any) => ({ enabled: emphasised(params) }),
                },
            })),
        });

        /** The placement each drawn label landed at, keyed by its text, across every series. */
        const placementsByText = () => {
            const placements: Record<string, string | undefined> = {};
            for (const seriesIndex of deproxy(chart).series.keys()) {
                for (const placed of getPlacedLabelData(chart, seriesIndex)) {
                    placements[String(placed.text)] = placed.placement;
                }
            }
            return placements;
        };

        it('re-places labels the same way after a series is hidden and shown again', async () => {
            chart = await createChart(gdpOptions());
            const before = placementsByText();
            // Anti-vacuous guard: one label per series, each at a resolved placement.
            expect(Object.keys(before)).toHaveLength(3);

            await chart.update(prepareTestOptions(gdpOptions('china')));
            await waitForChartStability(chart);
            await chart.update(prepareTestOptions(gdpOptions()));
            await waitForChartStability(chart);

            expect(placementsByText()).toEqual(before);
        });
    });

    describe('axis label obstacles', () => {
        // The x axis crosses the series area at y = 0, so a label placed below a point on that line sits on
        // the axis' own tick labels.
        const axisLabelOptions = (collideWith?: object): AgCartesianChartOptions => ({
            data: [
                { x: 0, y: 10 },
                { x: 2, y: 0 },
                { x: 4, y: 0 },
                { x: 6, y: 0 },
                { x: 8, y: -10 },
            ],
            legend: { enabled: false },
            axes: {
                x: { position: 'bottom', type: 'number', crossAt: { value: 0 }, interval: { step: 2 } },
                y: { position: 'left', type: 'number' },
            },
            series: [
                {
                    type: 'line',
                    xKey: 'x',
                    yKey: 'y',
                    marker: { enabled: true, size: 6 },
                    label: {
                        enabled: true,
                        formatter: ({ datum }: any) => `x${datum.x}`,
                        placement: ['bottom', 'top'],
                        collision: { alwaysShow: false, ...(collideWith == null ? {} : { collideWith }) },
                        truncate: false,
                    },
                },
            ],
        });

        const placementsOnAxis = async (collideWith?: object) => {
            chart = await createChart(axisLabelOptions(collideWith));
            return placedLabelPlacements()
                .filter((label: any) => label.datum.datum.y === 0)
                .map((label) => label.placement);
        };

        it('moves labels off the axis labels by default', async () => {
            expect(await placementsOnAxis()).toEqual(['top', 'top', 'top']);
        });

        it('lets labels overlap the axis labels when collideWith.axisLabels is true', async () => {
            expect(await placementsOnAxis({ axisLabels: true })).toEqual(['bottom', 'bottom', 'bottom']);
        });

        type CanvasNode = Parameters<typeof Transformable.toCanvas>[0] & { visible: boolean; text?: unknown };
        const visibleCanvasBoxes = (nodes: Iterable<CanvasNode>) =>
            Array.from(nodes)
                .filter((node) => node.visible && node.text !== '')
                .map((node) => Transformable.toCanvas(node));

        // Renders the chart, then requires every visible series label to clear every axis tick label.
        const expectSeriesLabelsClearAxisLabels = async (options: object) => {
            chart = await createChart(options);

            const { axes, series } = deproxy(chart);
            const axisBoxes = axes.flatMap((axis) =>
                visibleCanvasBoxes(getAxisLabelNodes(chart, axis.id, { visibleOnly: false }))
            );
            const labelBoxes = series.flatMap((_, seriesIndex) =>
                visibleCanvasBoxes(getSeriesSelectionNodes<CanvasNode>(chart, 'labelSelection', seriesIndex))
            );
            expect(axisBoxes.length).toBeGreaterThan(0);
            expect(labelBoxes.length).toBeGreaterThan(0);

            const overlaps = labelBoxes.filter((label) => axisBoxes.some((axis) => boxesOverlap(label, axis)));
            expect(overlaps).toEqual([]);
            await compareImageSnapshot(chart, ctx);
        };

        const boxesOverlap = (a: LabelBox, b: LabelBox) =>
            a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

        const avoidsAxisLabels = { alwaysShow: false, collideWith: { axisLabels: false } };

        it('moves bubble labels off the labels of axes crossing the series area', async () => {
            const bubbleLabel = (placement: string[]) => ({
                enabled: true,
                formatter: ({ datum }: any) => `(${datum.x}, ${datum.y})`,
                placement,
                collision: avoidsAxisLabels,
            });
            // Bubbles at the even ticks label straight onto a tick label; the odd ones fall between them.
            const steps = [-9, -8, -7, -6, -5, -4, -3, -2, 2, 3, 4, 5, 6, 7, 8, 9];
            const onX = steps.map((x) => ({ x, y: 0, size: 1 + (Math.abs(x) % 3) }));
            const onY = steps.map((y) => ({ x: 0, y, size: 1 + (Math.abs(y) % 3) }));
            await expectSeriesLabelsClearAxisLabels({
                legend: { enabled: false },
                axes: {
                    x: {
                        position: 'bottom',
                        type: 'number',
                        crossAt: { value: 0 },
                        min: -10,
                        max: 10,
                        interval: { step: 2 },
                    },
                    y: {
                        position: 'left',
                        type: 'number',
                        crossAt: { value: 0 },
                        min: -10,
                        max: 10,
                        interval: { step: 2 },
                    },
                },
                series: [
                    {
                        type: 'bubble',
                        data: onX,
                        xKey: 'x',
                        yKey: 'y',
                        sizeKey: 'size',
                        labelKey: 'size',
                        maxSize: 14,
                        label: bubbleLabel(['bottom', 'top']),
                    },
                    {
                        type: 'bubble',
                        data: onY,
                        xKey: 'x',
                        yKey: 'y',
                        yName: 'onY',
                        sizeKey: 'size',
                        labelKey: 'size',
                        maxSize: 14,
                        label: bubbleLabel(['left', 'right']),
                    },
                ],
            });
        });

        it('moves line labels off the labels of axes crossing the series area', async () => {
            // Every other point sits on the x axis at a tick, so its bottom label would cover the tick label.
            const zigzag = (amplitude: number) =>
                Array.from({ length: 21 }, (_, i) => ({ x: i - 10, y: i % 2 === 0 ? 0 : amplitude }));
            const lineLabel = (prefix: string) => ({
                enabled: true,
                formatter: ({ datum }: any) => `${prefix}${datum.x}`,
                placement: ['bottom', 'top'],
                collision: avoidsAxisLabels,
                truncate: false,
            });
            await expectSeriesLabelsClearAxisLabels({
                legend: { enabled: false },
                axes: {
                    x: { position: 'bottom', type: 'number', crossAt: { value: 0 }, interval: { step: 2 } },
                    y: { position: 'left', type: 'number', crossAt: { value: 0 }, min: -10, max: 10 },
                },
                series: [
                    { type: 'line', data: zigzag(6), xKey: 'x', yKey: 'y', label: lineLabel('A') },
                    { type: 'line', data: zigzag(-6), xKey: 'x', yKey: 'y', yName: 'B', label: lineLabel('B') },
                ],
            });
        });
    });
});
