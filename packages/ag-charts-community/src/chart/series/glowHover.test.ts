import { describe, expect, it, vi } from 'vitest';

import { Rect, shadowPass } from 'ag-charts-core';
import type { Shape } from 'ag-charts-core';

import type { HighlightNodeDatum } from '../../core/eventsHub';
import type { Chart } from '../chart';
import { Marker } from '../marker/marker';
import { differingBytes } from '../test/expectSamePixels';
import { canvasImage, endHover, hoverDatum, hoverOptions } from '../test/glowRender';
import { useGlowCharts } from '../test/glowRenderSuite';
import {
    getItemsStyledDuring,
    getSeriesAt,
    getSeriesHasChangesOnHighlight,
    getSeriesNodeData,
} from '../test/seriesAccessors';
import { SERIES_GLOW, glowShadow, shapesOf } from '../test/shadowFixtures';
import { SINGLE_HIGHLIGHT_SHARED_TOOLTIP, createChart, deproxy, waitForChartStability } from '../test/utils';

const POINTS = 200;
const SERIES_COUNT = 3;
/** Past the 512 casters that the glows of the overlay are cast in parts of one strength each. */
const PARTS_DATA = Array.from({ length: POINTS }, (_, i) => ({
    x: i + 1,
    y0: (i * 7) % 50,
    y1: (i * 11) % 50,
    y2: (i * 13) % 50,
}));

interface Config {
    name: string;
    glow: object;
    highlight?: object;
}

const CONFIGS: Config[] = [
    { name: 'the default theme', glow: SERIES_GLOW },
    // Needs two cast strengths: one part of all casters is recast whole on a move.
    {
        name: 'unhighlightedItem.opacity: 0.6 and unhighlightedSeries.opacity: 1',
        glow: SERIES_GLOW,
        highlight: { unhighlightedItem: { opacity: 0.6 }, unhighlightedSeries: { opacity: 1 } },
    },
    { name: 'a glow with a gap', glow: { ...SERIES_GLOW, gap: 5 } },
];

/** A hover leaves the glows of most casters as they were, so it draws them from the parts that the casts before it kept. */
describe.each(CONFIGS)('the glows of a hover with many casters, with $name', ({ glow, highlight }) => {
    const charts = useGlowCharts(createChart, { restoreMocks: true });
    let chart: Chart;
    const create = async () => {
        const series = Array.from({ length: SERIES_COUNT }, (_, i) => ({
            type: 'scatter',
            xKey: 'x',
            yKey: `y${i}`,
            size: 6,
            glow,
            highlight,
        }));
        chart = deproxy(await charts.create(series, PARTS_DATA, hoverOptions()));
    };

    const markersOf = (seriesIndex: number): Shape[] => shapesOf(getSeriesAt(chart, seriesIndex).contentGroup, Marker);

    /** The markers whose masks the cast of the overlay draws during `action`, as against those of footprints it erases. */
    const maskedDuring = async (action: () => Promise<void>) => {
        const masked = new Set<unknown>();
        const render = Marker.prototype.isolatedRender;
        vi.spyOn(Marker.prototype, 'isolatedRender').mockImplementation(function (this: Marker, ...args) {
            if (shadowPass.state === 'mask' && shadowPass.erase == null) masked.add(this);
            return render.apply(this, args);
        });
        await action();
        vi.mocked(Marker.prototype.isolatedRender).mockRestore();
        return masked;
    };

    it('should not cast the glow of the series that a move between items of another leaves as it was', async () => {
        await create();
        await hoverDatum(chart, 0, 0);
        await hoverDatum(chart, 0, 5);

        const masked = await maskedDuring(() => hoverDatum(chart, 0, 9));

        for (const marker of [...markersOf(1), ...markersOf(2)]) expect(masked.has(marker)).toBe(false);
        expect(masked.size).toBeGreaterThan(0);
    });

    it('should draw the glows of a hover that moves as a chart hovered there draws them', async () => {
        await create();
        await hoverDatum(chart, 0, 0);
        await hoverDatum(chart, 0, 5);
        await hoverDatum(chart, 0, 9);
        const moved = canvasImage(chart);
        expect(Array.from(moved.data).some((value) => value !== 0)).toBe(true);

        await create();
        await hoverDatum(chart, 0, 9);

        expect(differingBytes(moved, canvasImage(chart))).toBe(0);
    });

    it('should draw the glows of a hover that ends, and that enters another series, as a chart in that state draws them', async () => {
        await create();
        const rest = canvasImage(chart);
        await hoverDatum(chart, 0, 0);
        await hoverDatum(chart, 1, 5);
        const switched = canvasImage(chart);
        await endHover(chart);
        expect(differingBytes(canvasImage(chart), rest)).toBe(0);

        await create();
        await hoverDatum(chart, 1, 5);
        expect(differingBytes(switched, canvasImage(chart))).toBe(0);
    });

    it('should keep one glow object on the series that a hover enters and leaves, whose glow the state leaves as it was', async () => {
        await create();
        const [first] = markersOf(1);
        const before = first.fillGlow;
        expect(before).toMatchObject(glowShadow(glow));

        await hoverDatum(chart, 0, 0);
        const entered = markersOf(1).map((marker) => marker.fillGlow);
        await endHover(chart);
        const left = markersOf(1).map((marker) => marker.fillGlow);

        for (const shape of [...entered, ...left]) expect(shape).toBe(before);
    });
});

/** Entering or leaving a series restyles only series whose glow changes, whatever `unhighlightedSeries.opacity` is. */
const RESTYLE_DATA = Array.from({ length: 8 }, (_, i) => ({
    x: i + 1,
    a: ((i * 7) % 5) + 2,
    b: ((i * 3) % 5) + 3,
    c: ((i * 11) % 5) + 4,
}));

const kinds: Record<'scatter' | 'bar', abstract new (...args: any[]) => Shape> = { scatter: Marker, bar: Rect };

describe.each(['scatter', 'bar'] as const)('the series that a hover enters and leaves, %s', (type) => {
    const charts = useGlowCharts(createChart, { restoreMocks: true });
    let chart: Chart;
    const create = async (
        highlight?: object,
        glow: object = SERIES_GLOW,
        itemStyler?: unknown,
        seriesExtra: object = {},
        chartExtra: object = {}
    ) => {
        const series = ['a', 'b', 'c'].map((yKey) => ({
            type,
            xKey: 'x',
            yKey,
            glow,
            highlight,
            itemStyler,
            ...seriesExtra,
        }));
        chart = deproxy(
            await charts.create(
                series,
                RESTYLE_DATA,
                hoverOptions({ ...SINGLE_HIGHLIGHT_SHARED_TOOLTIP, ...chartExtra })
            )
        );
    };

    describe('with highlight.unhighlightedSeries.opacity: 1', () => {
        // Items of the other series may still dim for `unhighlightedItem`, which a series that is not entered doesn't have.
        const highlight = { unhighlightedSeries: { opacity: 1 }, unhighlightedItem: { opacity: 1 } };

        it('should not restyle a series with an unchanged glow when the hover enters another series', async () => {
            await create(highlight);

            const visited = await getItemsStyledDuring(chart, 1, () => hoverDatum(chart, 0, 0));

            expect(visited).toEqual([]);
            expect(getSeriesHasChangesOnHighlight(chart, 1)).toBe(false);
        });

        it('should not restyle a series with an unchanged glow when the hover leaves another series', async () => {
            await create(highlight);
            await hoverDatum(chart, 0, 0);

            const visited = await getItemsStyledDuring(chart, 1, () => endHover(chart));

            expect(visited).toEqual([]);
            expect(getSeriesHasChangesOnHighlight(chart, 1)).toBe(false);
        });

        it('should not restyle a series that a move from one series to another leaves unlit throughout', async () => {
            await create(highlight);
            await hoverDatum(chart, 0, 0);

            const visited = await getItemsStyledDuring(chart, 2, () => hoverDatum(chart, 1, 0));

            expect(visited).toEqual([]);
        });

        it('should still draw a hover as a chart hovered there draws it', async () => {
            await create(highlight);
            await hoverDatum(chart, 0, 0);
            await hoverDatum(chart, 1, 3);
            const moved = canvasImage(chart);
            expect(Array.from(moved.data).some((value) => value !== 0)).toBe(true);

            await create(highlight);
            await hoverDatum(chart, 1, 3);

            expect(differingBytes(moved, canvasImage(chart))).toBe(0);
        });
    });

    describe('where the skip cannot be proved, the series is restyled and draws what its state draws', () => {
        const noDimming = { unhighlightedSeries: { opacity: 1 }, unhighlightedItem: { opacity: 1 } };

        it('with a styler that returns a fill for the state', async () => {
            const styler = ({ highlightState }: { highlightState?: string }) =>
                highlightState === 'unhighlighted-series' ? { fill: '#ff0000' } : {};
            await create(noDimming, SERIES_GLOW, undefined, { styler });

            const entered = await getItemsStyledDuring(chart, 1, () => hoverDatum(chart, 0, 0));
            expect(entered).toHaveLength(RESTYLE_DATA.length);

            const hovered = canvasImage(chart);
            await create(noDimming, SERIES_GLOW, undefined, { styler });
            await hoverDatum(chart, 0, 0);
            expect(differingBytes(hovered, canvasImage(chart))).toBe(0);
        });

        it('with a glow that the state of an unlit series changes', async () => {
            const highlight = { unhighlightedSeries: { opacity: 1, glow: { blur: 13 } } };
            await create(highlight);
            const shapes = () => shapesOf(getSeriesAt(chart, 1).contentGroup, kinds[type]);

            await getItemsStyledDuring(chart, 1, () => hoverDatum(chart, 0, 0));
            for (const shape of shapes())
                expect(shape.fillGlow).toMatchObject(glowShadow({ ...SERIES_GLOW, blur: 13 }));

            await endHover(chart);
            for (const shape of shapes()) expect(shape.fillGlow).toMatchObject(glowShadow(SERIES_GLOW));
        });

        it('with highlight.mode shared', async () => {
            await create(noDimming, SERIES_GLOW, undefined, {}, { highlight: { mode: 'shared' } });

            const entered = await getItemsStyledDuring(chart, 1, () => hoverDatum(chart, 0, 0));

            expect(entered.length).toBeGreaterThan(0);
        });

        it('with a state that sets an opacity other than the one the series draws at', async () => {
            await create({ unhighlightedSeries: { opacity: 0.5 } });

            const entered = await getItemsStyledDuring(chart, 1, () => hoverDatum(chart, 0, 0));

            expect(entered).toHaveLength(RESTYLE_DATA.length);
        });
    });

    describe('with series-level opacities and highlight.unhighlightedSeries.opacity: 1', () => {
        it('should draw the chart at rest again, and the series that was not entered as it was, after the hover', async () => {
            const seriesExtra = { fillOpacity: 0.4, strokeOpacity: 0.7, strokeWidth: 2 };
            await create({ unhighlightedSeries: { opacity: 1 } }, SERIES_GLOW, undefined, seriesExtra);
            const rest = canvasImage(chart);
            const shapes = () => shapesOf(getSeriesAt(chart, 1).contentGroup, kinds[type]);
            const styleOf = () =>
                shapes().map(({ opacity, fillOpacity, strokeOpacity }) => [opacity, fillOpacity, strokeOpacity]);
            const restStyle = styleOf();
            expect(restStyle[0]).toEqual([1, 0.4, 0.7]);

            await hoverDatum(chart, 0, 0);
            expect(styleOf()).toEqual(restStyle);
            await endHover(chart);

            expect(styleOf()).toEqual(restStyle);
            expect(differingBytes(canvasImage(chart), rest)).toBe(0);
        });
    });

    describe('in the default theme', () => {
        it('should restyle the other series for their opacity, and leave their glow object as it was', async () => {
            await create();
            const glows = (index: number) =>
                shapesOf(getSeriesAt(chart, index).contentGroup, kinds[type]).map((s) => s.fillGlow);
            const before = glows(1);
            expect(before[0]).toMatchObject(glowShadow(SERIES_GLOW));

            const visited = await getItemsStyledDuring(chart, 1, () => hoverDatum(chart, 0, 0));

            expect(visited).toHaveLength(RESTYLE_DATA.length);
            const after = glows(1);
            for (const [i, glow] of after.entries()) expect(glow).toBe(before[i]);
        });

        it('should return to the pixels of the chart at rest after the hover ends', async () => {
            await create();
            const rest = canvasImage(chart);

            await hoverDatum(chart, 0, 0);
            await hoverDatum(chart, 1, 2);
            await endHover(chart);

            expect(differingBytes(canvasImage(chart), rest)).toBe(0);
        });
    });

    describe('where the glow depends on the state, the series is restyled and draws the glow of the state', () => {
        it('with an itemStyler that returns a glow per state', async () => {
            const itemStyler = ({ highlightState }: { highlightState?: string }) =>
                highlightState === 'unhighlighted-item' || highlightState === 'unhighlighted-series'
                    ? { glow: { enabled: true, fill: '#00aa00', blur: 4 } }
                    : {};
            await create({ unhighlightedSeries: { opacity: 1 } }, SERIES_GLOW, itemStyler);

            const entered = await getItemsStyledDuring(chart, 1, () => hoverDatum(chart, 0, 0));
            expect(entered.length).toBe(RESTYLE_DATA.length);

            const hovered = canvasImage(chart);
            await create({ unhighlightedSeries: { opacity: 1 } }, SERIES_GLOW, itemStyler);
            await hoverDatum(chart, 0, 0);
            expect(differingBytes(hovered, canvasImage(chart))).toBe(0);
        });

        it('with a glow that has a gap', async () => {
            await create({ unhighlightedSeries: { opacity: 1 } }, { ...SERIES_GLOW, gap: 5 });
            await hoverDatum(chart, 0, 0);
            await hoverDatum(chart, 1, 4);
            const moved = canvasImage(chart);
            expect(Array.from(moved.data).some((value) => value !== 0)).toBe(true);

            await create({ unhighlightedSeries: { opacity: 1 } }, { ...SERIES_GLOW, gap: 5 });
            await hoverDatum(chart, 1, 4);
            expect(differingBytes(moved, canvasImage(chart))).toBe(0);
        });
    });
});

/**
 * What a hover costs a chart with a series `glow`: a node whose glow does not change is neither given another glow object
 * nor marked dirty, and a move between items restyles only the two items involved. The tests pin that mechanism and never
 * a timing. Whatever the skip cannot prove unchanged must still render the glow the state casts.
 */
const COST_DATA = Array.from({ length: 6 }, (_, i) => ({ x: i + 1, v: ((i * 7) % 5) + 2, w: i + 2 }));

interface SeriesCase {
    name: string;
    series: (key: 'v' | 'w', glow: object | undefined, opts?: { highlight?: object; itemStyler?: unknown }) => object;
    kind: abstract new (...args: any[]) => Shape;
    /** Whether `highlight.mode: 'shared'` lights the item that shares the hovered category in the other series. */
    sharesCategory: boolean;
}

const sortedIndices = (indices: number[]) => [...indices].sort((a, b) => a - b);

const COST_SERIES: SeriesCase[] = [
    {
        name: 'bar',
        kind: Rect,
        sharesCategory: true,
        series: (key, glow, opts) => ({ type: 'bar', xKey: 'x', yKey: key, glow, ...opts }),
    },
    {
        name: 'scatter',
        kind: Marker,
        sharesCategory: false,
        series: (key, glow, opts) => ({ type: 'scatter', xKey: 'x', yKey: key, glow, ...opts }),
    },
];

describe.each(COST_SERIES)('the cost of a hover with a series glow ($name)', ({ series, kind, sharesCategory }) => {
    const charts = useGlowCharts(createChart, { restoreMocks: true });
    let chart: Chart;
    const create = async (seriesOptions: object[], options?: object) => {
        chart = deproxy(await charts.create(seriesOptions, COST_DATA, hoverOptions(options)));
    };

    const inPlace = (seriesIndex = 0) => shapesOf(getSeriesAt(chart, seriesIndex).contentGroup, kind);

    const hover = (seriesIndex: number, datumIndex: number) => hoverDatum(chart, seriesIndex, datumIndex);

    /** Raises the highlight on an item of the first series without waiting for the chart to draw, as a pointer moving faster than the frames does. */
    const raiseHighlight = (datumIndex: number) => {
        const { ctx, id } = chart;
        ctx.highlightManager.updateHighlight(id, getSeriesNodeData<HighlightNodeDatum>(chart)[datumIndex]);
    };

    /** The glows that the items of the first series cast in a chart hovered at `datumIndex`, which replaces the chart. */
    const glowsOfFreshChartHoveredAt = async (seriesOptions: object[], datumIndex: number) => {
        await create(seriesOptions);
        await hover(0, datumIndex);
        return inPlace().map((shape) => shape.fillGlow);
    };

    const visitedDuring = (seriesIndex: number, action: () => Promise<void>) =>
        getItemsStyledDuring(chart, seriesIndex, action);

    describe('a glow that a state leaves as the series casts it', () => {
        // The theme dims the other items and series, so those nodes are restyled for their opacity. What a state that casts
        // the series glow must not do is hand them another glow object, which `fillGlow` compares by identity.
        it('keeps one glow object on the items that the hover leaves lit as before', async () => {
            await create([series('v', SERIES_GLOW, { highlight: {} }), series('w', SERIES_GLOW, { highlight: {} })]);
            const [, ...others] = inPlace();
            const otherSeries = inPlace(1);
            const before = [...others, ...otherSeries].map((shape) => shape.fillGlow);
            expect(before[0]).toMatchObject(glowShadow(SERIES_GLOW));

            await hover(0, 0);

            for (const [i, shape] of [...others, ...otherSeries].entries()) expect(shape.fillGlow).toBe(before[i]);
        });

        it('keeps one glow object where a state sets the glow equal to the series glow', async () => {
            const highlight = {
                unhighlightedItem: { glow: { ...SERIES_GLOW } },
                highlightedSeries: { glow: { enabled: true } },
                unhighlightedSeries: { glow: { ...SERIES_GLOW } },
            };
            await create([series('v', SERIES_GLOW, { highlight }), series('w', SERIES_GLOW, { highlight })]);
            const shapes = [...inPlace().slice(1), ...inPlace(1)];
            const before = shapes.map((shape) => shape.fillGlow);

            await hover(0, 0);
            for (const [i, shape] of shapes.entries()) expect(shape.fillGlow).toBe(before[i]);

            await endHover(chart);
            for (const [i, shape] of shapes.entries()) expect(shape.fillGlow).toBe(before[i]);
        });

        it('shares one glow object between the items of the series at rest', async () => {
            await create([series('v', SERIES_GLOW, { highlight: {} })]);

            const [first, ...rest] = inPlace();
            for (const shape of rest) expect(shape.fillGlow).toBe(first.fillGlow);
        });

        it('gives the items another glow object, with its glow, where the state casts a different glow', async () => {
            // Guards the checks above against passing because the glow is never replaced.
            await create([series('v', SERIES_GLOW, { highlight: { unhighlightedItem: { glow: { blur: 11 } } } })]);
            const [, ...others] = inPlace();
            const before = others.map((shape) => shape.fillGlow);

            await hover(0, 0);

            for (const [i, shape] of others.entries()) expect(shape.fillGlow).not.toBe(before[i]);
            for (const shape of others) expect(shape.fillGlow).toMatchObject(glowShadow({ ...SERIES_GLOW, blur: 11 }));
        });
    });

    describe('moving between items of one series', () => {
        const highlight = { unhighlightedItem: { glow: { blur: 11 } } };

        it('asks for no redraw of the whole series, with a glow that differs for the other items', async () => {
            await create([series('v', SERIES_GLOW, { highlight })]);
            await hover(0, 0);
            await hover(0, 1);

            expect(getSeriesHasChangesOnHighlight(chart, 0)).toBe(false);
        });

        it('restyles the item left and the item reached, and no other', async () => {
            await create([series('v', SERIES_GLOW, { highlight })]);
            await hover(0, 0);

            const visited = await visitedDuring(0, () => hover(0, 1));

            expect(COST_DATA.length).toBeGreaterThan(2);
            expect(sortedIndices(visited)).toEqual([0, 1]);
        });

        it('restyles every item where the hover ends, which the check above would otherwise not tell from no visit', async () => {
            await create([series('v', SERIES_GLOW, { highlight })]);
            await hover(0, 0);

            const visited = await visitedDuring(0, () => endHover(chart));

            expect(sortedIndices(visited)).toEqual(COST_DATA.map((_, i) => i));
        });

        it('casts the glows of the states after the move, as a chart hovered at that item does', async () => {
            await create([series('v', SERIES_GLOW, { highlight })]);
            await hover(0, 0);
            await hover(0, 1);
            await hover(0, 3);
            const moved = inPlace().map((shape) => shape.fillGlow);

            await create([series('v', SERIES_GLOW, { highlight })]);
            await hover(0, 3);

            expect(moved).toHaveLength(COST_DATA.length);
            expect(moved).toEqual(inPlace().map((shape) => shape.fillGlow));
            // Item 3 is the hovered one, which casts no glow in place; the others cast the state glow.
            expect(moved[3]?.enabled).not.toBe(true);
            for (const glow of moved.toSpliced(3, 1))
                expect(glow).toMatchObject(glowShadow({ ...SERIES_GLOW, blur: 11 }));
        });

        it('restyles the items of every move that one frame draws, not only those of the last', async () => {
            const options = [series('v', SERIES_GLOW, { highlight })];
            await create(options);
            await hover(0, 0);

            const visited = await visitedDuring(0, async () => {
                raiseHighlight(1);
                raiseHighlight(2);
                await waitForChartStability(chart);
            });
            const moved = inPlace().map((shape) => shape.fillGlow);

            // Items 0 and 1 are left behind, and 2 is reached.
            expect(sortedIndices(visited)).toEqual([0, 1, 2]);
            expect(await glowsOfFreshChartHoveredAt(options, 2)).toEqual(moved);
            expect(moved[0]).toMatchObject(glowShadow({ ...SERIES_GLOW, blur: 11 }));
            expect(moved[1]).toMatchObject(glowShadow({ ...SERIES_GLOW, blur: 11 }));
        });

        it('redraws the whole series when the move follows, in the same frame, a hover that entered it', async () => {
            const options = [series('v', SERIES_GLOW, { highlight })];
            await create(options);

            const visited = await visitedDuring(0, async () => {
                raiseHighlight(0);
                raiseHighlight(1);
                await waitForChartStability(chart);
            });
            const moved = inPlace().map((shape) => shape.fillGlow);

            expect(sortedIndices(visited)).toEqual(COST_DATA.map((_, i) => i));
            expect(await glowsOfFreshChartHoveredAt(options, 1)).toEqual(moved);
            for (const glow of moved.toSpliced(1, 1))
                expect(glow).toMatchObject(glowShadow({ ...SERIES_GLOW, blur: 11 }));
        });

        it('returns every item to the series glow when the hover ends after moves', async () => {
            await create([series('v', SERIES_GLOW, { highlight })]);
            await hover(0, 0);
            await hover(0, 1);
            await hover(0, 2);
            await endHover(chart);

            for (const shape of inPlace()) expect(shape.fillGlow).toMatchObject(glowShadow(SERIES_GLOW));
        });
    });

    describe('moving the hover between series', () => {
        const create3 = (highlight: object) =>
            create(['v', 'w', 'x'].map((key) => series(key as 'v', SERIES_GLOW, { highlight })));

        // Under the default theme a series that is entered or left is dimmed or lit, so it is restyled for its opacity.
        it('does redraw the series entered and left, with the glow that its state casts', async () => {
            await create3({ unhighlightedSeries: { glow: { blur: 13 } } });
            await hover(0, 0);
            await hover(1, 0);

            expect(getSeriesHasChangesOnHighlight(chart, 0)).toBe(true);
            expect(getSeriesHasChangesOnHighlight(chart, 1)).toBe(true);
            for (const shape of inPlace(0))
                expect(shape.fillGlow).toMatchObject(glowShadow({ ...SERIES_GLOW, blur: 13 }));
        });

        it('casts the glow of each state after the hover enters and leaves a series', async () => {
            const highlight = { unhighlightedSeries: { glow: { blur: 13 } } };
            await create3(highlight);
            await hover(0, 0);
            for (const shape of inPlace(1))
                expect(shape.fillGlow).toMatchObject(glowShadow({ ...SERIES_GLOW, blur: 13 }));

            await endHover(chart);
            for (const index of [0, 1, 2]) {
                for (const shape of inPlace(index)) expect(shape.fillGlow).toMatchObject(glowShadow(SERIES_GLOW));
            }
        });
    });

    describe('where the skip cannot be proved, the series redraws', () => {
        it('with an itemStyler that returns a glow for the state, still casts the glow of each state after a move', async () => {
            const itemStyler = ({ highlightState }: { highlightState?: string }) =>
                highlightState === 'unhighlighted-item' ? { glow: { blur: 17 } } : {};
            await create([series('v', SERIES_GLOW, { highlight: {}, itemStyler })]);

            await hover(0, 0);
            await hover(0, 1);

            expect(getSeriesHasChangesOnHighlight(chart, 0)).toBe(true);
            const shapes = inPlace();
            expect(shapes[1].fillGlow?.enabled).not.toBe(true);
            for (const shape of shapes.toSpliced(1, 1))
                expect(shape.fillGlow).toMatchObject(glowShadow({ ...SERIES_GLOW, blur: 17 }));

            await endHover(chart);
            for (const shape of inPlace()) expect(shape.fillGlow).toMatchObject(glowShadow(SERIES_GLOW));
        });

        // A scatter series lights no item for a category that the hover shares with it, so only a bar has one to check.
        it.runIf(sharesCategory)(
            'with highlight.mode shared, still casts the highlighted glow on the item that shares the hovered category',
            async () => {
                const highlight = { highlightedItem: { glow: { blur: 9 } }, unhighlightedItem: { glow: { blur: 11 } } };
                await create([series('v', SERIES_GLOW, { highlight }), series('w', SERIES_GLOW, { highlight })], {
                    highlight: { mode: 'shared' },
                });
                const lit = glowShadow({ ...SERIES_GLOW, blur: 9 });
                const atRest = glowShadow(SERIES_GLOW);

                // The other series casts the highlighted glow on the item of the hovered category only.
                await hover(0, 0);
                expect(inPlace(1)[0].fillGlow).toMatchObject(lit);
                for (const shape of inPlace(1).slice(1)) expect(shape.fillGlow).toMatchObject(atRest);

                // The glow moves with the hover to the next category, and the item left returns to its glow at rest.
                await hover(0, 1);
                expect(inPlace(1)[1].fillGlow).toMatchObject(lit);
                for (const shape of inPlace(1).toSpliced(1, 1)) expect(shape.fillGlow).toMatchObject(atRest);

                await endHover(chart);
                for (const shape of inPlace(1)) expect(shape.fillGlow).toMatchObject(atRest);
            }
        );
    });
});
