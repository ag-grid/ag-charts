import { vi } from 'vitest';

import type { DynamicContext, LabelObstacle, PlacedLabel, PointLabelDatum } from 'ag-charts-core';
import { BBox } from 'ag-charts-core';

import type { ChartRegistry } from '../../module/moduleContext';
import type { ISeries, ISeriesOptions, SeriesNodeDatum } from '../series/seriesTypes';
import { AxisLabelSource } from './axisLabelSource';
import { LabelManager } from './labelManager';

type AnySeries = ISeries<SeriesNodeDatum, ISeriesOptions, unknown>;

const NO_PADDING = { top: 0, right: 0, bottom: 0, left: 0 };
const RECT = new BBox(0, 0, 200, 200);

// The solve reads only the pixel ratio custom marker shapes are traced at.
const createLabelManager = () =>
    new LabelManager({ scene: { pixelRatio: 1 } } as unknown as DynamicContext<ChartRegistry>);

function labelDatum(x: number, y: number, text: string, overrides?: Partial<PointLabelDatum>): PointLabelDatum {
    return {
        point: { x, y, size: 0 },
        label: { text, width: 40, height: 10 },
        anchor: undefined,
        placement: undefined,
        placements: ['top'],
        alwaysShow: false,
        ...overrides,
    };
}

interface FakeSeriesOptions {
    id: string;
    datums?: PointLabelDatum[];
    obstacles?: LabelObstacle[];
    usesPlacedLabels?: boolean;
    invalidatesLayout?: boolean;
}

function fakeSeries({
    id,
    datums = [],
    obstacles,
    usesPlacedLabels = true,
    invalidatesLayout = false,
}: FakeSeriesOptions) {
    const series = {
        id,
        nodeDataVersion: 1,
        usesPlacedLabels,
        getLabelData: vi.fn((): PointLabelDatum[] => datums),
        getLabelObstacles: vi.fn((): LabelObstacle[] | undefined => obstacles),
        updatePlacedLabelData: vi.fn((_labels: PlacedLabel[]) => invalidatesLayout),
        holdLabelPlacements: vi.fn((_hold: boolean) => {}),
    };
    return series as typeof series & AnySeries;
}

function placedTexts(series: ReturnType<typeof fakeSeries>, call = -1): string[] {
    const { calls } = series.updatePlacedLabelData.mock;
    const labels = calls.at(call)?.[0] ?? [];
    return labels.map((label) => label.text as string);
}

describe('LabelManager', () => {
    describe('placement caching', () => {
        it('reuses the cached solve while the placement inputs are unchanged', () => {
            const manager = createLabelManager();
            const series = fakeSeries({ id: 'a', datums: [labelDatum(50, 50, 'one')] });

            manager.updateLabels([series], NO_PADDING, RECT);
            manager.updateLabels([series], NO_PADDING, RECT);

            // The solve runs once, but is re-applied on both updates: SERIES_UPDATE also fires on
            // hover, where the labels still have to be rebuilt to pick up highlight styling.
            expect(series.getLabelData).toHaveBeenCalledTimes(1);
            expect(series.updatePlacedLabelData).toHaveBeenCalledTimes(2);
            expect(placedTexts(series)).toEqual(['one']);
        });

        it('re-solves when a series bumps its node-data version', () => {
            const manager = createLabelManager();
            const series = fakeSeries({ id: 'a', datums: [labelDatum(50, 50, 'one')] });

            manager.updateLabels([series], NO_PADDING, RECT);
            series.nodeDataVersion += 1;
            manager.updateLabels([series], NO_PADDING, RECT);

            expect(series.getLabelData).toHaveBeenCalledTimes(2);
        });

        it('re-solves when the layout bounds change', () => {
            const manager = createLabelManager();
            const series = fakeSeries({ id: 'a', datums: [labelDatum(50, 50, 'one')] });

            manager.updateLabels([series], NO_PADDING, RECT);
            manager.updateLabels([series], NO_PADDING, new BBox(0, 0, 300, 200));

            expect(series.getLabelData).toHaveBeenCalledTimes(2);
        });

        it('re-solves when the chart padding changes the bounds', () => {
            const manager = createLabelManager();
            const series = fakeSeries({ id: 'a', datums: [labelDatum(50, 50, 'one')] });

            manager.updateLabels([series], NO_PADDING, RECT);
            manager.updateLabels([series], { ...NO_PADDING, left: 10 }, RECT);

            expect(series.getLabelData).toHaveBeenCalledTimes(2);
        });

        it('re-solves when the set of visible series changes', () => {
            const manager = createLabelManager();
            const first = fakeSeries({ id: 'a', datums: [labelDatum(50, 50, 'one')] });
            const second = fakeSeries({ id: 'b', datums: [labelDatum(150, 50, 'two')] });

            manager.updateLabels([first], NO_PADDING, RECT);
            manager.updateLabels([first, second], NO_PADDING, RECT);

            expect(first.getLabelData).toHaveBeenCalledTimes(2);
            expect(second.getLabelData).toHaveBeenCalledTimes(1);
        });

        it('re-solves when a series is replaced under the same id and node-data version', () => {
            const manager = createLabelManager();
            const original = fakeSeries({ id: 'a', datums: [labelDatum(50, 50, 'one')] });
            const replacement = fakeSeries({ id: 'a', datums: [labelDatum(50, 50, 'two')] });

            manager.updateLabels([original], NO_PADDING, RECT);
            manager.updateLabels([replacement], NO_PADDING, RECT);

            expect(replacement.getLabelData).toHaveBeenCalledTimes(1);
            expect(placedTexts(replacement)).toEqual(['two']);
        });

        it.each([
            { case: 're-solves when the paint order changes', next: 1, solves: 2 },
            { case: 'reuses the cached solve while the paint order is unchanged', next: 0, solves: 1 },
        ])('$case', ({ next, solves }) => {
            const manager = createLabelManager();
            const series = fakeSeries({ id: 'a', datums: [labelDatum(50, 50, 'one')] });

            manager.updateLabels([series], NO_PADDING, RECT, NO_PADDING, () => new Map([['a', 0]]));
            manager.updateLabels([series], NO_PADDING, RECT, NO_PADDING, () => new Map([['a', next]]));

            expect(series.getLabelData).toHaveBeenCalledTimes(solves);
        });

        it.each([
            { drawn: 'under', rank: 0, placed: ['I'] },
            { drawn: 'over', rank: 2, placed: [] },
        ])('places a bar label lying on its bar over another bar drawn $drawn it: $placed', ({ rank, placed }) => {
            const manager = createLabelManager();
            const ownBar = { x: 80, y: 80, width: 40, height: 100 };
            const own = fakeSeries({
                id: 'own',
                datums: [
                    {
                        ...labelDatum(100, 90, 'I'),
                        positionedCandidates: [{ box: { x: 90, y: 85, width: 20, height: 10 }, region: ownBar }],
                        ownBox: ownBar,
                        entityIndex: 0,
                        avoid: { marker: true, label: true, shape: true, seriesArea: true },
                    },
                ],
                obstacles: [{ kind: 'rect', box: ownBar, category: 'shape', sourceId: 'own', entityIndex: 0 }],
            });
            const other = fakeSeries({
                id: 'other',
                obstacles: [
                    {
                        kind: 'rect',
                        box: { x: 80, y: 60, width: 40, height: 120 },
                        category: 'shape',
                        sourceId: 'other',
                        entityIndex: 0,
                    },
                ],
            });

            const paintOrder = new Map([
                ['own', 1],
                ['other', rank],
            ]);
            manager.updateLabels([own, other], NO_PADDING, RECT, NO_PADDING, () => paintOrder);

            expect(placedTexts(own)).toEqual(placed);
        });
    });

    describe('no placed-label series', () => {
        it('places nothing and clears the cached solve', () => {
            const manager = createLabelManager();
            const series = fakeSeries({ id: 'a', datums: [labelDatum(50, 50, 'one')] });
            const plain = fakeSeries({ id: 'b', usesPlacedLabels: false });

            manager.updateLabels([series], NO_PADDING, RECT);
            manager.updateLabels([plain], NO_PADDING, RECT);
            expect(plain.getLabelData).not.toHaveBeenCalled();
            expect(plain.updatePlacedLabelData).not.toHaveBeenCalled();

            // The cache was cleared, so the identical inputs of the first update re-solve rather
            // than replaying a solve taken while a different series set was visible.
            manager.updateLabels([series], NO_PADDING, RECT);
            expect(series.getLabelData).toHaveBeenCalledTimes(2);
        });
    });

    describe('label data carry-forward', () => {
        it('keeps the previous label data for a series that reports non-point data', () => {
            const manager = createLabelManager();
            const series = fakeSeries({ id: 'a', datums: [labelDatum(50, 50, 'one')] });

            manager.updateLabels([series], NO_PADDING, RECT);
            expect(placedTexts(series)).toEqual(['one']);

            // Bar-family series report baked label data between placement passes; the manager has to
            // carry the last point-label solve forward rather than drop the series' labels.
            series.getLabelData.mockReturnValue([{ notALabelDatum: true }] as unknown as PointLabelDatum[]);
            series.nodeDataVersion += 1;
            manager.updateLabels([series], NO_PADDING, RECT);

            expect(placedTexts(series)).toEqual(['one']);
        });

        it('places nothing for a series that has never reported point data', () => {
            const manager = createLabelManager();
            const series = fakeSeries({ id: 'a' });
            series.getLabelData.mockReturnValue([{ notALabelDatum: true }] as unknown as PointLabelDatum[]);

            manager.updateLabels([series], NO_PADDING, RECT);

            expect(placedTexts(series)).toEqual([]);
        });
    });

    describe('obstacles', () => {
        it('gathers obstacles from every visible series, including those placing no labels', () => {
            const manager = createLabelManager();
            const series = fakeSeries({ id: 'a', datums: [labelDatum(50, 50, 'one')] });
            const blocker = fakeSeries({
                id: 'b',
                usesPlacedLabels: false,
                obstacles: [{ kind: 'rect', category: 'shape', box: new BBox(0, 0, 200, 200) }],
            });

            manager.updateLabels([series, blocker], NO_PADDING, RECT);

            expect(blocker.getLabelObstacles).toHaveBeenCalled();
            // The blanket obstacle leaves the droppable label nowhere to go.
            expect(placedTexts(series)).toEqual([]);
        });
    });

    describe('resolution order', () => {
        it('resolves series in declaration order, and restores it after a hide and show', () => {
            const manager = createLabelManager();
            // Both labels want the same spot; placement is greedy, so the first series declared wins.
            const first = fakeSeries({ id: 'a', datums: [labelDatum(100, 100, 'first')] });
            const second = fakeSeries({ id: 'b', datums: [labelDatum(100, 100, 'second')] });

            manager.updateLabels([first, second], NO_PADDING, RECT);
            expect(placedTexts(first)).toEqual(['first']);
            expect(placedTexts(second)).toEqual([]);

            manager.updateLabels([first], NO_PADDING, RECT);
            manager.updateLabels([first, second], NO_PADDING, RECT);

            expect(placedTexts(first)).toEqual(['first']);
            expect(placedTexts(second)).toEqual([]);
        });

        it('places both series when their labels do not compete', () => {
            const manager = createLabelManager();
            const first = fakeSeries({ id: 'a', datums: [labelDatum(50, 50, 'first')] });
            const second = fakeSeries({ id: 'b', datums: [labelDatum(150, 150, 'second')] });

            manager.updateLabels([first, second], NO_PADDING, RECT);

            expect(placedTexts(first)).toEqual(['first']);
            expect(placedTexts(second)).toEqual(['second']);
        });
    });

    describe('measuring', () => {
        it('solves one source on its own, leaving the cached solve in place', () => {
            const manager = createLabelManager();
            // Both labels want the same spot, so the chart-wide solve drops the second.
            const first = fakeSeries({ id: 'a', datums: [labelDatum(100, 100, 'first')] });
            const second = fakeSeries({ id: 'b', datums: [labelDatum(100, 100, 'second')] });
            manager.updateLabels([first, second], NO_PADDING, RECT);
            expect(placedTexts(second)).toEqual([]);

            expect(manager.measureLabels(second, RECT).map((label) => label.text)).toEqual(['second']);

            manager.updateLabels([first, second], NO_PADDING, RECT);
            expect(first.getLabelData).toHaveBeenCalledTimes(1);
            expect(placedTexts(second)).toEqual([]);
        });
    });

    describe('registered sources', () => {
        function registered(id: string, datums: PointLabelDatum[] = [], obstacles?: LabelObstacle[]) {
            return fakeSeries({ id, datums, obstacles });
        }

        it('places a registered source with no label-placing series present', () => {
            const manager = createLabelManager();
            const crossLines = registered('crossLines:x', [labelDatum(100, 100, 'A')]);
            manager.registerSource(crossLines);

            manager.updateLabels([], NO_PADDING, RECT);

            expect(placedTexts(crossLines)).toEqual(['A']);
        });

        it('drops a registered source from the solve once it is unregistered', () => {
            const manager = createLabelManager();
            const crossLines = registered('crossLines:x', [labelDatum(100, 100, 'crossLine')]);
            const line = fakeSeries({ id: 'line', datums: [labelDatum(50, 50, 'series')] });
            manager.registerSource(crossLines);
            manager.updateLabels([line], NO_PADDING, RECT);

            expect(crossLines.getLabelData).toHaveBeenCalledTimes(1);

            manager.unregisterSource('crossLines:x');
            line.nodeDataVersion += 1;
            manager.updateLabels([line], NO_PADDING, RECT);

            expect(crossLines.getLabelData).toHaveBeenCalledTimes(1);
            expect(placedTexts(line)).toEqual(['series']);
        });

        it('keeps a replacement registered under an id its predecessor then unregisters', () => {
            const manager = createLabelManager();
            const first = registered('crossLines:x', [labelDatum(100, 100, 'first')]);
            const second = registered('crossLines:x', [labelDatum(100, 100, 'second')]);

            // A recreated axis registers its replacement before the old instance is destroyed.
            manager.registerSource(first);
            manager.registerSource(second);
            manager.unregisterSource('crossLines:x', first);

            manager.updateLabels([], NO_PADDING, RECT);

            expect(placedTexts(second)).toEqual(['second']);
            expect(first.updatePlacedLabelData).not.toHaveBeenCalled();
        });

        it('re-solves when a registered source bumps its node-data version', () => {
            const manager = createLabelManager();
            const crossLines = registered('crossLines:x', [labelDatum(100, 100, 'crossLine')]);
            const line = fakeSeries({ id: 'line', datums: [labelDatum(50, 50, 'series')] });
            manager.registerSource(crossLines);
            manager.updateLabels([line], NO_PADDING, RECT);
            manager.updateLabels([line], NO_PADDING, RECT);

            expect(crossLines.getLabelData).toHaveBeenCalledTimes(1);

            crossLines.nodeDataVersion += 1;
            manager.updateLabels([line], NO_PADDING, RECT);

            expect(crossLines.getLabelData).toHaveBeenCalledTimes(2);
        });

        it('stops reading a source that no longer places labels', () => {
            const manager = createLabelManager();
            const crossLines = registered('crossLines:x', [labelDatum(100, 100, 'crossLine')]);
            const line = fakeSeries({ id: 'line', datums: [labelDatum(50, 50, 'series')] });
            manager.registerSource(crossLines);
            manager.updateLabels([line], NO_PADDING, RECT);

            expect(crossLines.getLabelData).toHaveBeenCalledTimes(1);

            crossLines.usesPlacedLabels = false;
            crossLines.nodeDataVersion += 1;
            manager.updateLabels([line], NO_PADDING, RECT);

            expect(crossLines.getLabelData).toHaveBeenCalledTimes(1);
            expect(placedTexts(line)).toEqual(['series']);
        });

        it('applies a registered source obstacle to series labels', () => {
            const manager = createLabelManager();
            const line = fakeSeries({
                id: 'line',
                datums: [labelDatum(50, 50, 'series', { avoid: { label: true } })],
            });
            manager.updateLabels([line], NO_PADDING, RECT);

            // Guards the assertion below: the label must be placeable when nothing blocks it.
            expect(placedTexts(line)).toEqual(['series']);

            const blocker = registered(
                'axisLabels:x',
                [],
                [{ kind: 'rect', category: 'label', box: new BBox(0, 0, 200, 200) }]
            );
            blocker.usesPlacedLabels = false;
            manager.registerSource(blocker);
            line.nodeDataVersion += 1;
            manager.updateLabels([line], NO_PADDING, RECT);

            expect(placedTexts(line)).toEqual([]);
        });

        // Every candidate claims the same box, so whichever datum is solved first takes it.
        function contested(text: string, candidates: number, neverDrop = false) {
            const box = { x: 80, y: 80, width: 40, height: 10 };
            const positionedCandidates = Array.from({ length: candidates }, () => ({ box }));
            return labelDatum(100, 100, text, { positionedCandidates, neverDrop });
        }

        it('solves a kept registered label with a single placement before movable ones', () => {
            const manager = createLabelManager();
            const movable = registered('crossLines:x', [contested('movable', 2)]);
            const sole = registered('crossLines:y', [contested('sole', 1, true)]);
            manager.registerSource(movable);
            manager.registerSource(sole);

            manager.updateLabels([], NO_PADDING, RECT);

            expect(placedTexts(sole)).toEqual(['sole']);
            expect(placedTexts(movable)).toEqual([]);
        });

        it('solves movable registered labels in ascending solve rank', () => {
            const manager = createLabelManager();
            const unranked = registered('crossLines:x', [contested('unranked', 2)]);
            const ranked = Object.assign(registered('regions', [contested('ranked', 2)]), { solveRank: -1 });
            manager.registerSource(unranked);
            manager.registerSource(ranked);

            manager.updateLabels([], NO_PADDING, RECT);

            expect(placedTexts(ranked)).toEqual(['ranked']);
            expect(placedTexts(unranked)).toEqual([]);
        });
    });

    describe('layout invalidation', () => {
        it('asks for one re-layout per update, holding every source through it', () => {
            const manager = createLabelManager();
            const x = fakeSeries({ id: 'crossLines:x', datums: [labelDatum(50, 50, 'x')], invalidatesLayout: true });
            const y = fakeSeries({ id: 'crossLines:y', datums: [labelDatum(150, 150, 'y')] });
            manager.registerSource(x);
            manager.registerSource(y);

            expect(manager.updateLabels([], NO_PADDING, RECT)).toBe(true);
            expect(x.holdLabelPlacements).toHaveBeenLastCalledWith(true);
            expect(y.holdLabelPlacements).toHaveBeenLastCalledWith(true);

            // The redo invalidates again, and must not be allowed to request another.
            x.nodeDataVersion += 1;
            expect(manager.updateLabels([], NO_PADDING, RECT)).toBe(false);
            expect(x.holdLabelPlacements).toHaveBeenLastCalledWith(false);
            expect(y.holdLabelPlacements).toHaveBeenLastCalledWith(false);
        });

        it('asks for no re-layout while every placement matches its layout', () => {
            const manager = createLabelManager();
            const series = fakeSeries({ id: 'a', datums: [labelDatum(50, 50, 'one')] });

            expect(manager.updateLabels([series], NO_PADDING, RECT)).toBe(false);
            expect(series.holdLabelPlacements).not.toHaveBeenCalled();
        });
    });

    describe('axis label sources', () => {
        const OPTED_IN = { marker: true, label: true, shape: true, seriesArea: false, axisLabel: true };

        function axisSource() {
            const boxes = vi.fn(() => [{ box: new BBox(30, 40, 40, 20) }]);
            return { source: new AxisLabelSource('axisLabels:x', boxes), boxes };
        }

        it('skips axis labels, and their invalidations, while no label avoids them', () => {
            const manager = createLabelManager();
            const { source, boxes } = axisSource();
            const series = fakeSeries({ id: 'a', datums: [labelDatum(50, 50, 'one')] });
            manager.registerSource(source);

            manager.updateLabels([series], NO_PADDING, RECT);
            source.nodeDataVersion++;
            manager.updateLabels([series], NO_PADDING, RECT);

            expect(boxes).not.toHaveBeenCalled();
            expect(series.getLabelData).toHaveBeenCalledTimes(1);
            expect(placedTexts(series)).toEqual(['one']);
        });

        it('gathers axis labels, and re-solves on their invalidation, once a label avoids them', () => {
            const manager = createLabelManager();
            const { source, boxes } = axisSource();
            const series = fakeSeries({ id: 'a', datums: [labelDatum(50, 50, 'one', { avoid: OPTED_IN })] });
            manager.registerSource(source);

            manager.updateLabels([series], NO_PADDING, RECT);
            expect(boxes).toHaveBeenCalled();
            expect(placedTexts(series)).toEqual([]);

            manager.updateLabels([series], NO_PADDING, RECT);
            expect(series.getLabelData).toHaveBeenCalledTimes(1);

            source.nodeDataVersion++;
            manager.updateLabels([series], NO_PADDING, RECT);
            expect(series.getLabelData).toHaveBeenCalledTimes(2);
        });
    });
});
