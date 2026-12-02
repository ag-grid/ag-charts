import { afterEach, describe, expect, it, vi } from 'vitest';

import { Transformable } from 'ag-charts-core';
import type { AgChartOptions, AgDropShadowOptions } from 'ag-charts-types';

import type { HighlightNodeDatum } from '../../core/eventsHub';
import type { Chart } from '../chart';
import { Marker } from '../marker/marker';
import { seedRandom } from '../test/random';
import {
    countContentLayerRepaintsDuring,
    getActiveHighlight,
    getItemsStyledDuring,
    getSeriesAt,
    getSeriesNodeData,
} from '../test/seriesAccessors';
import { HIGHLIGHT_SHADOW, SERIES_SHADOW, XY_DATA, shapesOf } from '../test/shadowFixtures';
import {
    MIN_UNHIGHLIGHT_DELAY,
    SINGLE_HIGHLIGHT_SHARED_TOOLTIP,
    chartPixelAt,
    clickAction,
    compareImageSnapshot,
    createChart,
    delay,
    deproxy,
    expectWarningMessages,
    focusIndicatorContainsCanvasPoint,
    getSeriesAggregationInternals,
    hoverAction,
    hoverLegendItem,
    pressKey,
    setupMockCanvas,
    setupMockConsole,
    tabIntoChart,
    waitForChartStability,
} from '../test/utils';

const BUCKETS = ['highlightedItem', 'unhighlightedItem', 'highlightedSeries', 'unhighlightedSeries'] as const;
type Bucket = (typeof BUCKETS)[number];

const BASE_SIZE = 12;
const SIZES: Record<Bucket, number> = {
    highlightedItem: 30,
    unhighlightedItem: 6,
    highlightedSeries: 22,
    unhighlightedSeries: 4,
};

const DATA = XY_DATA.map((datum, i) => ({ ...datum, w: i + 2 }));

/** Marker options merged over a case's own; `size` is the resting size. */
type MarkerOverrides = { size?: number } & Record<string, unknown>;

interface SeriesCase {
    name: string;
    /** The drawing mode of the in-place copies of the hovered series' other items, under the test theme. */
    hoverDrawingMode: 'cutout' | 'overlay';
    series: (yKey: 'y' | 'w', highlight: object, styler?: Styler, marker?: MarkerOverrides) => object;
}

type Styler = (params: { highlightState?: string }) => { size?: number };

const SERIES: SeriesCase[] = [
    {
        name: 'line',
        hoverDrawingMode: 'cutout',
        series: (yKey, highlight, styler, marker) => ({
            type: 'line',
            xKey: 'x',
            yKey,
            marker: { enabled: true, size: BASE_SIZE, itemStyler: styler, ...marker },
            highlight,
        }),
    },
    {
        name: 'area',
        hoverDrawingMode: 'cutout',
        series: (yKey, highlight, styler, marker) => ({
            type: 'area',
            xKey: 'x',
            yKey,
            marker: { enabled: true, size: BASE_SIZE, itemStyler: styler, ...marker },
            highlight,
        }),
    },
    {
        name: 'scatter',
        hoverDrawingMode: 'overlay',
        series: (yKey, highlight, styler, marker) => ({
            type: 'scatter',
            xKey: 'x',
            yKey,
            size: BASE_SIZE,
            itemStyler: styler,
            highlight,
            ...marker,
        }),
    },
    {
        name: 'bubble',
        hoverDrawingMode: 'overlay',
        series: (yKey, highlight, styler, { size = BASE_SIZE, ...marker } = {}) => ({
            type: 'bubble',
            xKey: 'x',
            yKey,
            sizeKey: 'size',
            minSize: size,
            maxSize: size,
            itemStyler: styler,
            highlight,
            ...marker,
        }),
    },
];

const BUBBLE_SIZED = (highlight: object, extra: object = {}) => ({
    type: 'bubble',
    xKey: 'x',
    yKey: 'y',
    sizeKey: 'size',
    minSize: 8,
    maxSize: 24,
    highlight,
    ...extra,
});

describe('highlight marker size', () => {
    setupMockConsole();
    const ctx = setupMockCanvas();

    let chart: Chart;
    afterEach(() => chart?.destroy());

    const create = async (series: object[], extra: object = {}) => {
        chart = deproxy(
            await createChart({
                data: DATA,
                animation: { enabled: false },
                legend: { enabled: false },
                ...SINGLE_HIGHLIGHT_SHARED_TOOLTIP,
                series,
                ...extra,
            } as AgChartOptions)
        );
    };

    const hoverDatum = async (seriesIndex: number, datumIndex: number) => {
        const marker = shapesOf(getSeriesAt(chart, seriesIndex).contentGroup, Marker)[datumIndex];
        const { x, y } = Transformable.toCanvas(marker).computeCenter();
        await hoverAction(x, y)(chart);
        await waitForChartStability(chart);
    };

    const endHover = async () => {
        await hoverAction(2, 2)(chart);
        await delay(MIN_UNHIGHLIGHT_DELAY);
        await waitForChartStability(chart);
    };

    const inPlaceSizes = (seriesIndex: number) =>
        shapesOf(getSeriesAt(chart, seriesIndex).contentGroup, Marker).map((marker) => marker.size);

    const highlightedSizes = (seriesIndex: number) =>
        shapesOf(getSeriesAt(chart, seriesIndex).highlightNodeGroup, Marker)
            .filter((marker) => marker.visible)
            .map((marker) => marker.size);

    const allVisibleMarkers = () =>
        [0, 1].flatMap((i) => {
            const series = getSeriesAt(chart, i);
            return [...shapesOf(series.contentGroup, Marker), ...shapesOf(series.highlightNodeGroup, Marker)].filter(
                (marker) => marker.visible
            );
        });

    describe.each(SERIES)('$name', ({ series }) => {
        const twoSeries = (highlight: object, styler?: Styler) =>
            create([series('y', highlight, styler), series('w', highlight, styler)]);

        it.each(BUCKETS)('draws markers in the %s state at that size', async (bucket) => {
            await twoSeries({ [bucket]: { size: SIZES[bucket] } });
            await hoverDatum(0, 0);

            const size = SIZES[bucket];
            const base = BASE_SIZE;
            const expected = {
                highlightedItem: { hovered: [size], others: [base, base], otherSeries: [base, base, base] },
                unhighlightedItem: { hovered: [base], others: [size, size], otherSeries: [base, base, base] },
                highlightedSeries: { hovered: [size], others: [size, size], otherSeries: [base, base, base] },
                unhighlightedSeries: { hovered: [base], others: [base, base], otherSeries: [size, size, size] },
            }[bucket];

            expect({
                hovered: highlightedSizes(0),
                others: inPlaceSizes(0).slice(1),
                otherSeries: inPlaceSizes(1),
            }).toEqual(expected);
        });

        it('restores the configured size when the highlight ends', async () => {
            await twoSeries(Object.fromEntries(BUCKETS.map((bucket) => [bucket, { size: SIZES[bucket] }])));
            await hoverDatum(0, 0);
            expect(inPlaceSizes(1)).toEqual([
                SIZES.unhighlightedSeries,
                SIZES.unhighlightedSeries,
                SIZES.unhighlightedSeries,
            ]);

            await endHover();

            expect(inPlaceSizes(0)).toEqual([BASE_SIZE, BASE_SIZE, BASE_SIZE]);
            expect(inPlaceSizes(1)).toEqual([BASE_SIZE, BASE_SIZE, BASE_SIZE]);
        });

        it('leaves sizes unchanged during a highlight that sets no size', async () => {
            await twoSeries({ highlightedItem: { fill: 'orange' }, unhighlightedSeries: { opacity: 0.5 } });
            await hoverDatum(0, 0);

            expect(inPlaceSizes(0)).toEqual([BASE_SIZE, BASE_SIZE, BASE_SIZE]);
            expect(inPlaceSizes(1)).toEqual([BASE_SIZE, BASE_SIZE, BASE_SIZE]);
            expect(highlightedSizes(0)).toEqual([BASE_SIZE]);
        });

        it('lets the itemStyler size beat every highlight size', async () => {
            const styled = 25;
            await twoSeries(Object.fromEntries(BUCKETS.map((bucket) => [bucket, { size: SIZES[bucket] }])), () => ({
                size: styled,
            }));
            await hoverDatum(0, 0);

            expect(highlightedSizes(0)).toEqual([styled]);
            expect(inPlaceSizes(0)).toEqual([styled, styled, styled]);
            expect(inPlaceSizes(1)).toEqual([styled, styled, styled]);
        });

        it('cascades highlightedSeries.size to the items, and lets highlightedItem.size win', async () => {
            await twoSeries({ highlightedSeries: { size: SIZES.highlightedSeries } });
            await hoverDatum(0, 0);
            expect(highlightedSizes(0)).toEqual([SIZES.highlightedSeries]);
            expect(inPlaceSizes(0).slice(1)).toEqual([SIZES.highlightedSeries, SIZES.highlightedSeries]);
            await endHover();
            chart.destroy();

            await twoSeries({
                highlightedSeries: { size: SIZES.highlightedSeries },
                highlightedItem: { size: SIZES.highlightedItem },
            });
            await hoverDatum(0, 0);
            expect(highlightedSizes(0)).toEqual([SIZES.highlightedItem]);
            expect(inPlaceSizes(0).slice(1)).toEqual([SIZES.highlightedSeries, SIZES.highlightedSeries]);
        });

        it('sizes the series states when the legend item is hovered', async () => {
            await create(
                [
                    series('y', { highlightedSeries: { size: SIZES.highlightedSeries } }),
                    series('w', { unhighlightedSeries: { size: SIZES.unhighlightedSeries } }),
                ],
                { legend: { enabled: true } }
            );
            await hoverLegendItem(chart, 0);

            expect(inPlaceSizes(0)).toEqual([
                SIZES.highlightedSeries,
                SIZES.highlightedSeries,
                SIZES.highlightedSeries,
            ]);
            expect(inPlaceSizes(1)).toEqual([
                SIZES.unhighlightedSeries,
                SIZES.unhighlightedSeries,
                SIZES.unhighlightedSeries,
            ]);
        });
    });

    describe.each(SERIES.slice(0, 2))('$name with markers disabled', ({ series }) => {
        it('draws no markers in any highlight state', async () => {
            const disabled = (yKey: 'y' | 'w') => {
                const options = series(yKey, {
                    highlightedItem: { size: SIZES.highlightedItem },
                    unhighlightedItem: { size: SIZES.unhighlightedItem },
                    highlightedSeries: { size: SIZES.highlightedSeries },
                    unhighlightedSeries: { size: SIZES.unhighlightedSeries },
                }) as { marker: object };
                return { ...options, marker: { ...options.marker, enabled: false } };
            };
            await create([disabled('y'), disabled('w')]);
            expect(allVisibleMarkers()).toHaveLength(0);

            // A markerless series has no node to point at, so the highlight is raised for its datum directly.
            chart.ctx.highlightManager.updateHighlight(chart.id, getSeriesNodeData<HighlightNodeDatum>(chart)[0]);
            await waitForChartStability(chart);

            expect(allVisibleMarkers()).toHaveLength(0);
        });
    });

    describe('bubble with sizeKey and no itemStyler', () => {
        const dataDriven = async () => {
            await create([BUBBLE_SIZED({})]);
            return inPlaceSizes(0);
        };

        it('keeps the data-driven sizes during a highlight that sets no size', async () => {
            const baseline = await dataDriven();
            expect(new Set(baseline).size).toBe(3);
            chart.destroy();

            await create([BUBBLE_SIZED({ highlightedItem: { fill: 'orange' } })]);
            await hoverDatum(0, 1);

            expect(inPlaceSizes(0)).toEqual(baseline);
            expect(highlightedSizes(0)).toEqual([baseline[1]]);
        });

        it('replaces the data-driven size with the highlight size of each state', async () => {
            const baseline = await dataDriven();
            chart.destroy();

            await create([
                BUBBLE_SIZED({
                    highlightedItem: { size: SIZES.highlightedItem },
                    unhighlightedItem: { size: SIZES.unhighlightedItem },
                }),
            ]);
            await hoverDatum(0, 1);

            expect(highlightedSizes(0)).toEqual([SIZES.highlightedItem]);
            expect(inPlaceSizes(0)[0]).toBe(SIZES.unhighlightedItem);
            expect(inPlaceSizes(0)[2]).toBe(SIZES.unhighlightedItem);
            expect(baseline[0]).not.toBe(SIZES.unhighlightedItem);

            await endHover();
            expect(inPlaceSizes(0)).toEqual(baseline);
        });
    });

    describe('keyboard focus indicator', () => {
        const FOCUSED_SIZE = 60;

        describe.each(SERIES.slice(2))('$name', ({ series }) => {
            it.each([
                ['follows highlightedItem.size', { highlightedItem: { size: FOCUSED_SIZE } }, true],
                ['keeps the marker size without it', {}, false],
            ])('%s', async (_name, highlight, reachesOutside) => {
                await create([series('y', highlight)]);
                await tabIntoChart(chart);

                const centre = Transformable.toCanvas(
                    shapesOf(getSeriesAt(chart).contentGroup, Marker)[0]
                ).computeCenter();
                const outside = { canvasX: centre.x + FOCUSED_SIZE / 2 - 4, canvasY: centre.y };

                expect(focusIndicatorContainsCanvasPoint(chart, { canvasX: centre.x, canvasY: centre.y })).toBe(true);
                expect(focusIndicatorContainsCanvasPoint(chart, outside)).toBe(reachesOutside);
            });
        });
    });

    describe('exact hit testing of an enlarged highlighted marker', () => {
        const ENLARGED = 60;
        // Inside the enlarged marker, outside the in-place copy of BASE_SIZE.
        const OFFSET = 20;

        const activeDatumIndex = () => chart.ctx.highlightManager.getActiveHighlight()?.datumIndex;

        const pointAboveLastDatum = () => {
            const marker = shapesOf(getSeriesAt(chart).contentGroup, Marker)[2];
            const { x, y } = Transformable.toCanvas(marker).computeCenter();
            return { x, y: y - OFFSET };
        };

        describe.each(SERIES)('$name', ({ series }) => {
            it.each([
                ['keeps the item highlighted inside the enlarged marker', { highlightedItem: { size: ENLARGED } }, 2],
                ['drops the highlight at that point without a highlight size', {}, undefined],
            ])('%s', async (_name, highlight, highlightedIndex) => {
                await create([{ ...series('y', highlight), tooltip: { range: 'exact' } }]);
                await hoverDatum(0, 2);
                expect(activeDatumIndex()).toBe(2);

                const { x, y } = pointAboveLastDatum();
                await hoverAction(x, y)(chart);
                await delay(MIN_UNHIGHLIGHT_DELAY);
                await waitForChartStability(chart);

                expect(activeDatumIndex()).toBe(highlightedIndex);
            });
        });

        it.each([
            ['fires a node click inside the enlarged marker', { highlightedItem: { size: ENLARGED } }, 1],
            ['fires no node click at that point without a highlight size', {}, 0],
        ])('%s', async (_name, highlight, clickCount) => {
            const seriesNodeClick = vi.fn();
            await create([{ ...SERIES[2].series('y', highlight), listeners: { seriesNodeClick } }]);
            await hoverDatum(0, 2);

            const { x, y } = pointAboveLastDatum();
            await hoverAction(x, y)(chart);
            await clickAction(x, y)(chart);
            await waitForChartStability(chart);

            expect(seriesNodeClick).toHaveBeenCalledTimes(clickCount);
        });
    });

    describe('the in-place copy of an item highlighted at a smaller size', () => {
        const SMALLER = { highlightedItem: { size: 6 } };
        const HIDDEN = { fillOpacity: 0, strokeOpacity: 0, visible: true };

        const inPlace = (seriesIndex = 0) => shapesOf(getSeriesAt(chart, seriesIndex).contentGroup, Marker);
        const drawnStates = (seriesIndex = 0) =>
            inPlace(seriesIndex).map(({ fillOpacity, strokeOpacity, visible }) => ({
                fillOpacity,
                strokeOpacity,
                visible,
            }));
        const withHidden = (states: ReturnType<typeof drawnStates>, index: number) =>
            states.map((state, i) => (i === index ? HIDDEN : state));
        const activeDatumIndex = () => getActiveHighlight(chart)?.datumIndex;
        const copies = () => {
            const { highlightGroup, highlightNodeGroup } = getSeriesAt(chart, 0);
            return highlightGroup.visible
                ? shapesOf(highlightNodeGroup, Marker).filter((marker) => marker.visible)
                : [];
        };
        /** Which copies of the item at `index` cast a shadow. */
        const casters = (index: number) => [
            ...(inPlace()[index].fillShadow == null ? [] : ['in-place']),
            ...copies()
                .filter((marker) => marker.datum?.datumIndex === index && marker.fillShadow != null)
                .map(() => 'highlight'),
        ];
        const castFields = (shadow: AgDropShadowOptions | undefined) => {
            const { fill, xOffset, yOffset, blur } = shadow ?? {};
            return { fill, xOffset, yOffset, blur };
        };

        describe.each(SERIES)('$name', ({ series, hoverDrawingMode }) => {
            it('hides the hovered item, drawn over the series with no shadow, and leaves the others', async () => {
                await create([series('y', SMALLER, undefined, { shadow: { enabled: true } })]);
                const atRest = drawnStates();
                expect(inPlace()[1].fillShadow).toBeDefined();

                await hoverDatum(0, 1);

                expect(drawnStates()).toEqual(withHidden(atRest, 1));
                expect(inPlace().map((marker) => marker.drawingMode)).toEqual([
                    hoverDrawingMode,
                    'overlay',
                    hoverDrawingMode,
                ]);
                expect(inPlace().map((marker) => marker.fillShadow != null)).toEqual([true, false, true]);
            });

            it.each([
                ['larger', SIZES.highlightedItem],
                ['equal', BASE_SIZE],
            ])('keeps the hovered item under a %s highlight size', async (_name, size) => {
                await create([series('y', { highlightedItem: { size } })]);
                const atRest = drawnStates();

                await hoverDatum(0, 1);

                expect(activeDatumIndex()).toBe(1);
                expect(drawnStates()).toEqual(atRest);
            });

            it.each([
                ['smaller, with no highlight size', {}, SMALLER.highlightedItem.size, true],
                ['smaller, over a larger highlight size', { highlightedItem: { size: 20 } }, 8, true],
                ['equal, over a smaller highlight size', SMALLER, BASE_SIZE, false],
                ['larger, over a smaller highlight size', SMALLER, 20, false],
                ['larger, with no highlight size', {}, 20, false],
            ])(
                'compares the hovered item with its highlight copy drawn by an itemStyler %s',
                async (_name, highlight, copySize, hides) => {
                    const styler: Styler = ({ highlightState }) =>
                        highlightState === 'highlighted-item' ? { size: copySize } : {};
                    await create([series('y', highlight, styler, { shadow: SERIES_SHADOW })]);
                    const atRest = drawnStates();

                    await hoverDatum(0, 1);

                    expect(copies().map((marker) => marker.size)).toEqual([copySize]);
                    expect(inPlace()[1].size).toBe(BASE_SIZE);
                    expect(drawnStates()).toEqual(hides ? withHidden(atRest, 1) : atRest);
                    expect(casters(1)).toEqual([hides ? 'highlight' : 'in-place']);
                }
            );

            it('restores the item when the hover moves on, and when it ends', async () => {
                await create([series('y', SMALLER)]);
                const atRest = drawnStates();

                await hoverDatum(0, 0);
                expect(drawnStates()).toEqual(withHidden(atRest, 0));

                await hoverDatum(0, 2);
                expect(drawnStates()).toEqual(withHidden(atRest, 2));

                await endHover();
                expect(drawnStates()).toEqual(atRest);
            });

            it('hides nothing when the series highlight is disabled', async () => {
                await create([series('y', { ...SMALLER, enabled: false })]);
                const atRest = drawnStates();

                await hoverDatum(0, 1);

                expect(activeDatumIndex()).toBe(1);
                expect(drawnStates()).toEqual(atRest);
            });

            it('hides only the hovered item of the hovered series in shared mode', async () => {
                await create([series('y', SMALLER), series('w', SMALLER)], { highlight: { mode: 'shared' } });

                await hoverDatum(0, 1);

                const isHidden = ({ fillOpacity, strokeOpacity }: { fillOpacity: number; strokeOpacity: number }) =>
                    fillOpacity === 0 && strokeOpacity === 0;
                expect(drawnStates(0).map(isHidden)).toEqual([false, true, false]);
                expect(drawnStates(1).map(isHidden)).toEqual([false, false, false]);
            });

            it('keeps an exact-range highlight on the item with the pointer between the two copies', async () => {
                const resting = 40;
                const ring = 14;
                await create([
                    {
                        ...series('y', { highlightedItem: { size: 10 } }, undefined, { size: resting }),
                        tooltip: { range: 'exact' },
                    },
                ]);
                await hoverDatum(0, 1);
                const { x, y } = Transformable.toCanvas(inPlace()[1]).computeCenter();

                for (const offset of [ring, ring + 1, ring]) {
                    await hoverAction(x + offset, y)(chart);
                    await delay(MIN_UNHIGHLIGHT_DELAY);
                    await waitForChartStability(chart);

                    expect(activeDatumIndex()).toBe(1);
                    expect(drawnStates()[1]).toEqual(HIDDEN);
                }
            });

            it('hides the item again when a series hidden while hovered is shown, and restores it after', async () => {
                const options = series('y', SMALLER);
                await create([options]);
                const atRest = drawnStates();
                await hoverDatum(0, 1);

                for (const visible of [false, true]) {
                    await chart.publicApi!.updateDelta({ series: [{ ...options, visible }] } as AgChartOptions);
                    await waitForChartStability(chart);
                }

                expect(activeDatumIndex()).toBe(1);
                expect(drawnStates()).toEqual(withHidden(atRest, 1));
                await endHover();
                expect(drawnStates()).toEqual(atRest);
            });

            it('hides the item that keyboard focus highlights', async () => {
                await create([series('y', SMALLER)]);
                const atRest = drawnStates();

                await tabIntoChart(chart);
                await pressKey(chart, 'ArrowRight');

                expect(activeDatumIndex()).toBe(1);
                expect(drawnStates()).toEqual(withHidden(atRest, 1));
            });

            it.each([
                ['restyles no item without a highlight size', {}, false],
                ['restyles only the previous and next hovered items under a smaller size', SMALLER, true],
            ])('%s', async (_name, highlight, restylesHovered) => {
                await create([series('y', highlight)]);
                await hoverDatum(0, 0);
                const previous = activeDatumIndex();

                const styled = await getItemsStyledDuring(chart, 0, () => hoverDatum(0, 2));

                const next = activeDatumIndex();
                expect([previous, next]).toEqual([0, 2]);
                expect(new Set(styled)).toEqual(new Set(restylesHovered ? [previous, next] : []));
            });

            it.each([
                ['the series shadow', {}, SERIES_SHADOW],
                ['the highlightedItem shadow merged over it', { shadow: HIGHLIGHT_SHADOW }, HIGHLIGHT_SHADOW],
            ])('casts %s from the highlight copy of a hidden item', async (_name, bucket, expected) => {
                const highlight = { highlightedItem: { ...SMALLER.highlightedItem, ...bucket } };
                await create([series('y', highlight, undefined, { shadow: SERIES_SHADOW })]);

                await hoverDatum(0, 1);

                expect(drawnStates()[1]).toEqual(HIDDEN);
                expect(casters(1)).toEqual(['highlight']);
                expect(castFields(copies()[0].fillShadow)).toEqual(castFields(expected));
            });

            it.each([
                ['smaller', SMALLER, undefined, 'highlight'],
                ['equal', { highlightedItem: { size: BASE_SIZE } }, undefined, 'in-place'],
                ['larger', { highlightedItem: { size: SIZES.highlightedItem } }, undefined, 'in-place'],
                ['smaller but itemStyler-overridden', SMALLER, () => ({ size: SIZES.highlightedItem }), 'in-place'],
                [
                    'larger than an unhighlightedItem size',
                    { ...SMALLER, unhighlightedItem: { size: 4 } },
                    undefined,
                    'in-place',
                ],
            ])(
                'casts the hovered item shadow from one copy under a %s highlight size',
                async (_name, highlight, styler, caster) => {
                    await create([series('y', highlight, styler, { shadow: SERIES_SHADOW })]);

                    await hoverDatum(0, 1);
                    expect(casters(1)).toEqual([caster]);

                    await hoverDatum(0, 2);
                    expect(casters(1)).toEqual(['in-place']);
                    expect(casters(2)).toEqual([caster]);

                    await chart.publicApi!.updateDelta({ data: DATA.map((datum) => ({ ...datum, y: datum.y + 1 })) });
                    await waitForChartStability(chart);
                    expect(activeDatumIndex()).toBe(2);
                    expect(casters(2)).toEqual([caster]);

                    await endHover();
                    expect(inPlace().map((marker) => marker.fillShadow != null)).toEqual([true, true, true]);
                    expect(copies()).toEqual([]);
                }
            );
        });

        it('casts the shadow of each data-sized bubble from one copy', async () => {
            await create([BUBBLE_SIZED({ highlightedItem: { size: 16 } }, { shadow: SERIES_SHADOW })]);
            const restingSizes = inPlace().map((marker) => marker.size);
            expect(Math.min(...restingSizes)).toBeLessThan(16);
            expect(Math.max(...restingSizes)).toBeGreaterThan(16);

            for (const [index, size] of restingSizes.entries()) {
                await hoverDatum(0, index);
                expect(activeDatumIndex()).toBe(index);
                expect(casters(index)).toEqual([size > 16 ? 'highlight' : 'in-place']);
            }
        });

        describe('content-layer repaints of a scatter series of many items', () => {
            const COUNT = 400;
            const LARGER = { highlightedItem: { size: 60 } };
            const random = seedRandom(19565);
            const data = Array.from({ length: COUNT }, () => ({ x: random() * 100, y: random() * 100 }));

            it.each([
                ['none without a highlight size', {}, {}, false],
                ['none under a larger highlight size', LARGER, {}, false],
                ['none under a larger highlight size with a shadow', LARGER, { shadow: SERIES_SHADOW }, false],
                ['none under a larger highlight size while aggregated', LARGER, { maxRenderedItems: COUNT / 2 }, false],
                ['some under a smaller highlight size', SMALLER, {}, true],
            ])('%s', async (_name, highlight, extra, repaints) => {
                await create([SERIES[2].series('y', highlight, undefined, extra)], { data });
                const aggregated = 'maxRenderedItems' in extra;
                expect(getSeriesAggregationInternals(chart).dataAggregation != null).toBe(aggregated);
                expect(getSeriesNodeData(chart).length).toBeGreaterThan(100);
                expect(Math.max(...inPlace().map((marker) => marker.size))).toBeLessThan(LARGER.highlightedItem.size);

                await hoverDatum(0, 0);
                const hovered = [activeDatumIndex()];
                let styled: number[] = [];
                const count = await countContentLayerRepaintsDuring(chart, 0, async () => {
                    for (const marker of [20, 40, 60, 80]) {
                        styled = styled.concat(await getItemsStyledDuring(chart, 0, () => hoverDatum(0, marker)));
                        hovered.push(activeDatumIndex());
                    }
                });

                expect(new Set(hovered).size).toBe(hovered.length);
                expect(styled.length > 0).toBe('highlightedItem' in highlight);
                expect(count > 0).toBe(repaints);
            });
        });

        it('shows the line through the ring of a hovered line marker', async () => {
            const resting = 40;
            await create(
                [
                    {
                        ...SERIES[0].series('y', { highlightedItem: { size: 10 } }, undefined, {
                            size: resting,
                            fill: '#ff0000',
                            stroke: '#ff0000',
                        }),
                        stroke: '#0000ff',
                    },
                ],
                { data: DATA.map((datum) => ({ ...datum, y: 5 })) }
            );

            await hoverDatum(0, 1);

            expect(inPlace()[0].drawingMode).toBe('cutout');
            const hovered = Transformable.toCanvas(inPlace()[1]).computeCenter();
            const next = Transformable.toCanvas(inPlace()[2]).computeCenter();
            const midway = (hovered.x + next.x) / 2;
            const line = chartPixelAt(chart, midway, hovered.y);
            expect(line).not.toEqual(chartPixelAt(chart, midway, hovered.y - resting));
            expect(chartPixelAt(chart, hovered.x + 14, hovered.y)).toEqual(line);
        });

        it('draws only the smaller marker of the hovered scatter item', async () => {
            await create(
                [
                    {
                        type: 'scatter',
                        xKey: 'x',
                        yKey: 'y',
                        size: 100,
                        tooltip: { enabled: false },
                        label: { enabled: false },
                        highlight: { highlightedItem: { size: 60 } },
                    },
                ],
                {
                    data: [
                        { x: 1, y: 20 },
                        { x: 2, y: 45 },
                        { x: 3, y: 30 },
                    ],
                    axes: { x: { type: 'number', min: 0, max: 4 }, y: { type: 'number', min: 0, max: 60 } },
                }
            );

            await hoverDatum(0, 0);

            await compareImageSnapshot(chart, ctx);
        });

        it.each([
            ['a shadow', { shadow: SERIES_SHADOW }],
            ['a spread shadow', { shadow: { ...SERIES_SHADOW, spread: 8 } }],
            ['a shadow at its own fillOpacity', { fillOpacity: 0.4, shadow: { ...SERIES_SHADOW, fillOpacity: 0.9 } }],
        ])('casts %s from the smaller marker of the hovered scatter item', async (_name, marker) => {
            await create(
                [
                    {
                        type: 'scatter',
                        xKey: 'x',
                        yKey: 'y',
                        size: 100,
                        fill: '#ff0000',
                        tooltip: { enabled: false },
                        label: { enabled: false },
                        highlight: { highlightedItem: { size: 60, fill: '#0000ff' } },
                        ...marker,
                    },
                ],
                {
                    data: [
                        { x: 1, y: 20 },
                        { x: 1.6, y: 30 },
                        { x: 3, y: 30 },
                    ],
                    axes: { x: { type: 'number', min: 0, max: 4 }, y: { type: 'number', min: 0, max: 60 } },
                }
            );

            await hoverDatum(0, 0);

            await compareImageSnapshot(chart, ctx);
        });
    });

    describe('theme overrides', () => {
        it('applies a highlight size set in the theme without warnings', async () => {
            await create([SERIES[0].series('y', {})], {
                theme: {
                    overrides: {
                        line: { series: { highlight: { highlightedItem: { size: SIZES.highlightedItem } } } },
                    },
                },
            });
            await hoverDatum(0, 0);

            expect(highlightedSizes(0)).toEqual([SIZES.highlightedItem]);
        });
    });

    describe('validation', () => {
        it('still rejects the size of a selected item', async () => {
            await create([
                {
                    type: 'scatter',
                    xKey: 'x',
                    yKey: 'y',
                    selection: { enabled: true, selectedItem: { size: 20 } },
                },
            ]);

            expectWarningMessages(['AG Charts - Unknown option `series[0].selection.selectedItem.size`, ignoring.']);
        });

        it('still rejects a highlight size on a series without markers', async () => {
            await create([
                {
                    type: 'bar',
                    xKey: 'x',
                    yKey: 'y',
                    highlight: { highlightedItem: { size: 20 } },
                },
            ]);

            expectWarningMessages(['AG Charts - Unknown option `series[0].highlight.highlightedItem.size`, ignoring.']);
        });
    });
});
