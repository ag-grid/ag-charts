import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AgChartLabelOrientation, AgMarkerShape, AgMarkerShapeFn, PaddingOptions } from 'ag-charts-types';

import { markerShapeAnchor } from '../chart/markerShapes';
import { toPlainText } from '../data/strings';
import type { NormalisedTextOrSegments } from '../options/normalised/normalisedCommonOptions';
import { measureLabelText } from '../rendering/textMeasurer';
import { seedLcgRandom } from '../test/random';
import { stubPath2D } from '../test/stubPath2D';
import type { Point, SizedPoint } from '../types/scene';
import {
    type BarLabelTarget,
    type BarPlacedLabelDatum,
    applyBarLabelOrientation,
    bakedLabelObstacles,
    barLabelResolvesOrientation,
    barLabelResolvesPlacement,
    buildBarLabelDatum,
    buildBarPositionedLabelDatum,
    insideBarContainer,
    insideBarValueInsets,
    labelBoxCentreOffset,
    labelFootprintBox,
    rectLabelObstacles,
    rotatedLabelInset,
    sectorLabelContainer,
} from './barLabelGeometry';
import { type BoxBounds, boxCollides, boxContains } from './boxBounds';
import type { FitRegion } from './fitRegion';
import { ColumnOutline, type ItemOutline, SectorOutline } from './itemOutline';
import { CANDIDATE_LINE_LAYOUT } from './labelLines';
import {
    type CandidateFitTarget,
    type CandidateLabelStyle,
    type CandidateLines,
    type CandidateStyleResolver,
    type LabelAvoidance,
    type LabelFitOptions,
    type LabelObstacle,
    type LabelPlacement,
    type OrientationAnchor,
    type PlacedLabel,
    type PointLabelDatum,
    type PositionedCandidateResolver,
    type PositionedLabelCandidate,
    type SeriesLabelDefaults,
    type SeriesLabels,
    labelGlyphCentre,
    labelsAvoidAxisLabels,
    placeLabels,
    placedLabelsOverlap,
    resolveAlwaysLabelFit,
    resolveLabelFit,
    stampRestingMarker,
    writeLabelBoxCentre,
} from './labelPlacement';
import { type LabelStack, fitLabelStack } from './labelStack';
import { markerOutline, placeMarkerOutline } from './markerOutline';
import { PolygonOutline } from './polygonOutline';
import { getMinOuterRectSize } from './shapeUtil';
import { SpatialIndex } from './spatialIndex';

beforeAll(stubPath2D);

// jsdom has no canvas, so cachedTextMeasurer's real createCanvasContext throws. This stand-in gives
// measureLabelText deterministic metrics, scaled by the measurer's font size.
const { CHAR_WIDTH, BASE_FONT_SIZE } = vi.hoisted(() => ({ CHAR_WIDTH: 10, BASE_FONT_SIZE: 12 }));
vi.mock('../rendering/canvasUtil', () => ({
    createCanvasContext: () => ({
        font: '',
        measureText(text: string) {
            const parsedFontSize = Number.parseFloat(this.font);
            const fontSize = Number.isNaN(parsedFontSize) || parsedFontSize === 0 ? BASE_FONT_SIZE : parsedFontSize;
            const scale = fontSize / BASE_FONT_SIZE;
            return {
                width: [...text].length * CHAR_WIDTH * scale,
                fontBoundingBoxAscent: 16 * scale,
                fontBoundingBoxDescent: 4 * scale,
                emHeightAscent: 16 * scale,
                emHeightDescent: 4 * scale,
            };
        },
    }),
}));

// The fit policy and font are scratch objects the engine refills, so each call is recorded as it happens.
const fitCalls = vi.hoisted(() => [] as { fontSize: number; maxWidth?: number; minimumFontSize?: number }[]);
vi.mock('../text/textWrapper', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../text/textWrapper')>();
    return {
        ...actual,
        fitLabelTextOrOverflowAutoSize: (...args: Parameters<typeof actual.fitLabelTextOrOverflowAutoSize>) => {
            const [, fit, , font] = args;
            fitCalls.push({ fontSize: font.fontSize, maxWidth: fit?.maxWidth, minimumFontSize: fit?.minimumFontSize });
            return actual.fitLabelTextOrOverflowAutoSize(...args);
        },
    };
});

const PLACEMENTS: (LabelPlacement | undefined)[] = [
    undefined,
    'top',
    'bottom',
    'left',
    'right',
    'top-left',
    'top-right',
    'bottom-left',
    'bottom-right',
];

/** Wraps per-series datums (optionally with series-level collision defaults) into the engine carrier. */
function seriesLabels(datums: PointLabelDatum[], defaults?: SeriesLabelDefaults): SeriesLabels {
    return { datums, defaults };
}

// Verbatim reproduction of the pre-index O(n^2) algorithm, used as a parity oracle.
const labelPlacementVectors: Record<LabelPlacement, { x: -1 | 0 | 1; y: -1 | 0 | 1 }> = {
    top: { x: 0, y: -1 },
    bottom: { x: 0, y: 1 },
    left: { x: -1, y: 0 },
    right: { x: 1, y: 0 },
    'top-left': { x: -1, y: -1 },
    'top-right': { x: 1, y: -1 },
    'bottom-left': { x: -1, y: 1 },
    'bottom-right': { x: 1, y: 1 },
};

function circleRectOverlapOracle(
    { point: c, anchor: unitCenter }: PointLabelDatum,
    x: number,
    y: number,
    w: number,
    h: number
): boolean {
    if (c.size === 0) return false;
    let cx = c.x;
    let cy = c.y;
    if (unitCenter != null) {
        cx -= (unitCenter.x - 0.5) * c.size;
        cy -= (unitCenter.y - 0.5) * c.size;
    }
    let edgeX = cx;
    if (cx < x) edgeX = x;
    else if (cx > x + w) edgeX = x + w;
    let edgeY = cy;
    if (cy < y) edgeY = y;
    else if (cy > y + h) edgeY = y + h;
    const dx = cx - edgeX;
    const dy = cy - edgeY;
    return Math.hypot(dx, dy) <= c.size / 2;
}

function placeLabelsOracle(data: Map<string, SeriesLabels>, bounds: BoxBounds, padding = 5) {
    const result = new Map<string, PlacedLabel[]>();
    const previousResults: PlacedLabel[] = [];
    const sortedDataClone = new Map(
        Array.from(data.entries(), ([k, e]) => [k, e.datums.toSorted((a, b) => b.point.size - a.point.size)])
    );
    const dataValues = [...sortedDataClone.values()].flat();
    for (const [seriesId, datums] of sortedDataClone.entries()) {
        const labels: PlacedLabel[] = [];
        if (datums[0]?.label == null) continue;
        for (let index = 0, ln = datums.length; index < ln; index++) {
            const d = datums[index];
            const { point, label, anchor } = d;
            const { text, width, height } = label;
            const r = point.size / 2;
            let dx = 0;
            let dy = 0;
            if (r > 0 && d.placement != null) {
                const placement = labelPlacementVectors[d.placement];
                dx = (width / 2 + r + padding) * placement.x;
                dy = (height / 2 + r + padding) * placement.y;
            }
            let x = point.x - width / 2 + dx;
            let y = point.y - height / 2 + dy;
            if (anchor) {
                x -= (anchor.x - 0.5) * point.size;
                y -= (anchor.y - 0.5) * point.size;
            }
            if (
                boxContains(bounds, x, y, width, height) &&
                !dataValues.some((dd) => circleRectOverlapOracle(dd, x, y, width, height)) &&
                !previousResults.some((pr) => boxCollides(pr, x, y, width, height))
            ) {
                const resultDatum = { index, text, x, y, width, height, datum: d };
                labels.push(resultDatum);
                previousResults.push(resultDatum);
            }
        }
        result.set(seriesId, labels);
    }
    return result;
}

function makeFixture(seriesCount: number, perSeries: number, bounds: BoxBounds, seed0: number) {
    let seed = seed0;
    const next = () => {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        return seed / 0x7fffffff;
    };
    const data = new Map<string, SeriesLabels>();
    for (let s = 0; s < seriesCount; s++) {
        const datums: PointLabelDatum[] = [];
        for (let i = 0; i < perSeries; i++) {
            const size = next() < 0.2 ? 0 : next() * 30;
            const point: SizedPoint = {
                x: bounds.x + next() * bounds.width,
                y: bounds.y + next() * bounds.height,
                size,
            };
            const hasAnchor = next() < 0.4;
            const anchor: Point | undefined = hasAnchor ? { x: next(), y: next() } : undefined;
            datums.push({
                point,
                label: { text: `s${s}-${i}`, width: 10 + next() * 50, height: 8 + next() * 16 },
                anchor,
                placement: PLACEMENTS[Math.floor(next() * PLACEMENTS.length)],
            });
        }
        // The oracle always resolves collisions; opt the whole series in via the series default to
        // match it, exercising the defaults path rather than per-datum stamping.
        data.set(`series-${s}`, seriesLabels(datums, { alwaysShow: false }));
    }
    return data;
}

function shapeObstacle(x: number, y: number, width: number, height: number): LabelObstacle {
    return { kind: 'rect', category: 'shape', box: { x, y, width, height } };
}

function normalise(result: Map<string, PlacedLabel[]>) {
    return [...result.entries()].map(([id, labels]) => [
        id,
        labels.map((l) => ({ index: l.index, x: l.x, y: l.y, width: l.width, height: l.height })),
    ]);
}

describe('placeLabels', () => {
    const bounds: BoxBounds = { x: -20, y: -20, width: 600, height: 400 };

    it.each([1, 2, 3])('matches the brute-force oracle (%i series)', (seriesCount) => {
        for (let seed = 1; seed <= 10; seed++) {
            const data = makeFixture(seriesCount, 40, bounds, seed * 7919);
            const actual = placeLabels(data, bounds, 5);
            const expected = placeLabelsOracle(structuredClone(data), bounds, 5);
            expect(normalise(actual)).toEqual(normalise(expected));
        }
    });

    it.each([1, 2, 3])(
        'matches the oracle with markers only (no placed-label collisions) (%i series)',
        (seriesCount) => {
            for (let seed = 1; seed <= 5; seed++) {
                // All datums share one far-apart label position so labels never collide with each other,
                // isolating the marker-circle obstacle path in the merged index.
                const data = makeFixture(seriesCount, 30, bounds, seed * 5101);
                for (const { datums } of data.values()) {
                    for (const d of datums) {
                        (d.label as { width: number; height: number }).width = 1;
                        (d.label as { width: number; height: number }).height = 1;
                    }
                }
                const actual = placeLabels(data, bounds, 5);
                const expected = placeLabelsOracle(structuredClone(data), bounds, 5);
                expect(normalise(actual)).toEqual(normalise(expected));
            }
        }
    );

    it.each([1, 2, 3])('matches the oracle with labels only (no markers) (%i series)', (seriesCount) => {
        for (let seed = 1; seed <= 5; seed++) {
            // Zero-size points emit no marker obstacles, isolating the placed-label rect path.
            const data = makeFixture(seriesCount, 40, bounds, seed * 3299);
            for (const { datums } of data.values()) {
                for (const d of datums) {
                    (d.point as { size: number }).size = 0;
                }
            }
            const actual = placeLabels(data, bounds, 5);
            const expected = placeLabelsOracle(structuredClone(data), bounds, 5);
            expect(normalise(actual)).toEqual(normalise(expected));
        }
    });

    describe('markers of a series without labels', () => {
        const SHAPES: (AgMarkerShape | undefined)[] = [undefined, 'square', 'diamond', 'pin'];
        const markerSeries = (seed: number) => {
            const next = seedLcgRandom(seed);
            return Array.from({ length: 200 }, () => {
                const point = {
                    x: bounds.x + next() * bounds.width * 1.1,
                    y: bounds.y + next() * bounds.height * 1.1,
                    size: next() < 0.1 ? 0 : next() * 30,
                };
                // Some markers are resized as an item styler would, down to not drawn at all.
                const styledSize = next();
                let size: number | undefined;
                if (styledSize < 0.3) size = styledSize < 0.1 ? 0 : styledSize * 100;
                const shape = SHAPES[Math.floor(next() * SHAPES.length)];
                return { point, style: { shape, strokeWidth: next() * 6, size } };
            });
        };
        const placedWith = (seed: number, markers: 'none' | 'labelled' | 'unlabelled') => {
            const data = makeFixture(2, 40, bounds, seed * 7919);
            const datums = markerSeries(seed);
            if (markers === 'labelled') {
                const asDatums = datums.map(({ point, style }) => ({
                    point,
                    label: { text: '', width: 0, height: 0 },
                    anchor: markerShapeAnchor(style.shape),
                    markerShape: style.shape,
                    markerStrokeWidth: style.strokeWidth,
                    markerSize: style.size,
                    placement: undefined,
                }));
                data.set('markers', seriesLabels(asDatums));
            } else if (markers === 'unlabelled') {
                data.set('markers', { datums: [], markers: () => ({ datums, styleOf: (d) => d.style }) });
            }
            const result = placeLabels(data, bounds, 5);
            result.delete('markers');
            return normalise(result);
        };

        it('blocks labels as the same markers drawn by a labelled series do', () => {
            for (let seed = 1; seed <= 5; seed++) {
                const unlabelled = placedWith(seed, 'unlabelled');
                for (const [, labels] of unlabelled) expect(labels.length).toBeGreaterThan(0);
                expect(unlabelled).toEqual(placedWith(seed, 'labelled'));
                expect(unlabelled).not.toEqual(placedWith(seed, 'none'));
            }
        });

        describe('when soft', () => {
            const label: PointLabelDatum = {
                point: { x: 200, y: 200, size: 10 },
                label: { text: 'Label', width: 40, height: 12 },
                anchor: undefined,
                placement: undefined,
                placements: ['top', 'bottom', 'right', 'left'],
                alwaysShow: false,
            };
            const style = { shape: undefined, strokeWidth: 0 };
            // A marker over each candidate but `right`, unless every candidate is covered.
            const placedAmong = (soft: boolean | undefined, coverRight: boolean) => {
                const at = [[200, 182], [200, 218], [170, 200], ...(coverRight ? [[230, 200]] : [])];
                const datums = at.map(([x, y]) => ({ point: { x, y, size: 16 } }));
                const markers = soft == null ? undefined : () => ({ datums, styleOf: () => style, soft });
                const data = new Map([
                    ['labels', seriesLabels([label])],
                    ['markers', { datums: [], markers }],
                ]);
                return placeLabels(data, bounds, 5)
                    .get('labels')!
                    .map((l) => l.placement);
            };

            it('steers a label clear of them where it can', () => {
                expect(placedAmong(true, false)).toEqual(['right']);
            });

            it('keeps a label they leave no room for, placed as if they were not drawn', () => {
                expect(placedAmong(false, true)).toEqual([]);
                expect(placedAmong(true, true)).toEqual(placedAmong(undefined, true));
                expect(placedAmong(true, true)).toHaveLength(1);
            });
        });
    });

    it('produces identical results across consecutive calls (scratch reuse)', () => {
        const data = makeFixture(2, 60, bounds, 12345);
        const first = normalise(placeLabels(structuredClone(data), bounds, 5));
        const second = normalise(placeLabels(structuredClone(data), bounds, 5));
        expect(second).toEqual(first);
    });

    it('falls back to the next placement when the first collides', () => {
        // Two equal markers side by side: the right marker's label, if placed centre/left, would
        // collide with the left marker, so it must fall back to 'right'.
        const left: PointLabelDatum = {
            point: { x: 100, y: 100, size: 20 },
            label: { text: 'L', width: 40, height: 12 },
            anchor: undefined,
            placement: undefined,
            alwaysShow: false,
        };
        const right: PointLabelDatum = {
            point: { x: 130, y: 100, size: 20 },
            label: { text: 'R', width: 40, height: 12 },
            anchor: undefined,
            placement: undefined,
            placements: ['left', 'right'],
            alwaysShow: false,
        };
        const result = placeLabels(new Map([['s', seriesLabels([left, right])]]), bounds, 5);
        const placed = result.get('s')!;
        const rightPlaced = placed.find((l) => l.datum === right);
        expect(rightPlaced).toBeDefined();
        expect(rightPlaced!.placement).toBe('right');
        expect(rightPlaced!.x).toBeGreaterThan(right.point.x);
    });

    it('offsets a markerless label above its point via gap', () => {
        const datum: PointLabelDatum = {
            point: { x: 200, y: 200, size: 0 },
            label: { text: 'L', width: 40, height: 12 },
            anchor: undefined,
            placement: 'top',
            gap: 4,
        };
        const result = placeLabels(new Map([['s', seriesLabels([datum])]]), bounds, 5);
        const placed = result.get('s')![0];
        expect(placed).toBeDefined();
        // box bottom sits gap + padding above the point: y + height = point.y - (gap + padding)
        expect(placed.y + placed.height).toBeCloseTo(200 - (4 + 5));
        expect(placed.x).toBeCloseTo(200 - 40 / 2);
    });

    it('centres an inside label on the point, applying no directional offset', () => {
        const datum: PointLabelDatum = {
            point: { x: 200, y: 200, size: 30 },
            label: { text: 'L', width: 40, height: 12 },
            anchor: { x: 0.5, y: 0.5 },
            placement: 'inside',
        };
        const result = placeLabels(new Map([['s', seriesLabels([datum])]]), bounds, 5);
        const placed = result.get('s')![0];
        expect(placed).toBeDefined();
        expect(placed.placement).toBe('inside');
        // No offset despite the 30px marker and 5px padding: the box is centred on the point.
        expect(placed.x).toBeCloseTo(200 - 40 / 2);
        expect(placed.y).toBeCloseTo(200 - 12 / 2);
    });

    it('recentres an inside label into the marker body for an offset anchor', () => {
        const datum: PointLabelDatum = {
            point: { x: 100, y: 100, size: 20 },
            label: { text: 'L', width: 10, height: 8 },
            anchor: { x: 0.5, y: 1 },
            placement: 'inside',
        };
        const result = placeLabels(new Map([['s', seriesLabels([datum])]]), bounds, 5);
        const placed = result.get('s')![0];
        expect(placed).toBeDefined();
        // A pin anchor (y=1) puts the point at the tip; the label centres on the body, half a diameter up.
        expect(placed.x).toBeCloseTo(100 - 10 / 2);
        expect(placed.y).toBeCloseTo(100 - 8 / 2 - (1 - 0.5) * 20);
    });

    it('lets an inside avoiding label sit over its own marker but not another', () => {
        const own: PointLabelDatum = {
            point: { x: 100, y: 100, size: 20 },
            label: { text: 'I', width: 16, height: 10 },
            anchor: { x: 0.5, y: 0.5 },
            placement: 'inside',
            placements: ['inside'],
            gap: 0,
            alwaysShow: false,
        };
        // Its own marker is the only obstacle: the centred inside label ignores it and is placed.
        const alone = placeLabels(new Map([['s', seriesLabels([own])]]), bounds, 5).get('s')!;
        expect(alone.some((l) => l.datum === own)).toBe(true);

        // A second marker overlapping the centred box is a real obstacle; with no room to move, the
        // inside label drops rather than overlapping a marker that isn't its own.
        const neighbour: PointLabelDatum = {
            point: { x: 108, y: 100, size: 20 },
            label: { text: '', width: 0, height: 0 },
            anchor: undefined,
            placement: undefined,
        };
        const withNeighbour = placeLabels(new Map([['s', seriesLabels([own, neighbour])]]), bounds, 5).get('s')!;
        expect(withNeighbour.some((l) => l.datum === own)).toBe(false);
    });

    describe('an inside label over a marker of another series', () => {
        // The label box spans x 92..108, y 95..105, so a 20px marker centred at x 100 or 108 overlaps it.
        const labelled = (placement: LabelPlacement = 'inside'): PointLabelDatum => ({
            point: { x: 100, y: 100, size: 20 },
            label: { text: 'I', width: 16, height: 10 },
            anchor: { x: 0.5, y: 0.5 },
            placement,
            placements: [placement],
            gap: 0,
            alwaysShow: false,
        });
        const markerAt = (x: number): PointLabelDatum => ({
            point: { x, y: 100, size: 20 },
            label: { text: '', width: 0, height: 0 },
            anchor: { x: 0.5, y: 0.5 },
            placement: undefined,
        });
        const ownRank = new Map([
            ['under', 0],
            ['own', 1],
            ['over', 2],
        ]);
        const placedOwn = (entries: [string, PointLabelDatum[]][], paintOrder?: ReadonlyMap<string, number>) =>
            placeLabels(
                new Map(entries.map(([id, datums]) => [id, seriesLabels(datums)])),
                bounds,
                5,
                [],
                paintOrder
            ).get('own')!;

        it.each([
            { marker: 'offset', x: 108, other: 'under', ranked: true, placed: true },
            { marker: 'offset', x: 108, other: 'over', ranked: true, placed: false },
            { marker: 'offset', x: 108, other: 'under', ranked: false, placed: false },
            { marker: 'coincident', x: 100, other: 'under', ranked: true, placed: true },
            { marker: 'coincident', x: 100, other: 'over', ranked: true, placed: false },
            { marker: 'coincident', x: 100, other: 'under', ranked: false, placed: false },
        ])(
            'over an $marker marker of series $other, paint order known: $ranked, placed: $placed',
            ({ x, other, ranked, placed }) => {
                const own: [string, PointLabelDatum[]] = ['own', [labelled()]];
                const marker: [string, PointLabelDatum[]] = [other, [markerAt(x)]];
                // Placement order is not paint order, so both must give the same answer.
                for (const entries of [
                    [own, marker],
                    [marker, own],
                ]) {
                    expect(placedOwn(entries, ranked ? ownRank : undefined).map((l) => l.placement)).toEqual(
                        placed ? ['inside'] : []
                    );
                }
            }
        );

        it.each([
            { neighbour: 'offset', x: 108, placed: false },
            { neighbour: 'coincident', x: 100, placed: true },
        ])('treats a $neighbour marker of its own series as its neighbour or own, placed: $placed', ({ x, placed }) => {
            const labels = placedOwn(
                [
                    ['under', [markerAt(300)]],
                    ['own', [labelled(), markerAt(x)]],
                ],
                ownRank
            );
            expect(labels.map((l) => l.placement)).toEqual(placed ? ['inside'] : []);
        });

        it('keeps a marker painted under it as an obstacle to a directional label', () => {
            // The `right` box spans x 115..131, which a 20px marker centred at x 125 overlaps.
            const labels = placedOwn(
                [
                    ['under', [markerAt(125)]],
                    ['own', [labelled('right')]],
                ],
                ownRank
            );
            expect(labels).toEqual([]);
        });
    });

    it('drops an avoiding label when no candidate placement fits', () => {
        // A large marker covers every candidate position; the avoiding label has nowhere to go.
        const blocker: PointLabelDatum = {
            point: { x: 100, y: 100, size: 200 },
            label: { text: '', width: 0, height: 0 },
            anchor: undefined,
            placement: undefined,
        };
        const blocked: PointLabelDatum = {
            point: { x: 100, y: 100, size: 0 },
            label: { text: 'X', width: 30, height: 12 },
            anchor: undefined,
            placement: undefined,
            placements: ['top'],
            gap: 0,
        };
        const result = placeLabels(
            new Map([['s', seriesLabels([blocker, blocked], { alwaysShow: false })]]),
            bounds,
            5
        );
        expect(result.get('s')!.some((l) => l.datum === blocked)).toBe(false);
    });

    it('ignores content-less labels so they neither place nor block real labels', () => {
        // Series feed a datum per point; points without label text measure to an empty box.
        // Such boxes must not be placed or treated as obstacles, or they drop real labels.
        const empty: PointLabelDatum = {
            point: { x: 200, y: 185, size: 0 },
            label: { text: '', width: 60, height: 40 },
            anchor: undefined,
            placement: undefined,
        };
        const real: PointLabelDatum = {
            point: { x: 200, y: 200, size: 0 },
            label: { text: 'Real', width: 40, height: 12 },
            anchor: undefined,
            placement: 'top',
            placements: ['top'],
            gap: 2,
        };
        const result = placeLabels(new Map([['s', seriesLabels([empty, real])]]), bounds, 5);
        const placed = result.get('s')!;
        expect(placed.some((l) => l.datum === empty)).toBe(false);
        const realPlaced = placed.find((l) => l.datum === real);
        expect(realPlaced).toBeDefined();
        expect(realPlaced!.placement).toBe('top');
    });

    it('skips series whose first datum has no label, like the oracle', () => {
        const data = new Map<string, SeriesLabels>([
            ['empty', seriesLabels([])],
            [
                'present',
                seriesLabels([
                    {
                        point: { x: 10, y: 10, size: 0 },
                        label: { text: 'a', width: 10, height: 10 },
                        anchor: undefined,
                        placement: undefined,
                    },
                ]),
            ],
        ]);
        const result = placeLabels(data, bounds, 5);
        expect(result.has('empty')).toBe(false);
        expect(result.get('present')?.length).toBe(1);
    });

    it('short-circuits a label-free chart without building the spatial index', () => {
        // placeLabels runs on every chart update; a chart with no labels must not touch the index,
        // whether the map is empty or its series carry only label-less datums.
        const resetSpy = vi.spyOn(SpatialIndex.prototype, 'reset');

        expect(placeLabels(new Map(), bounds, 5).size).toBe(0);

        const labelless = new Map<string, SeriesLabels>([['s', seriesLabels([])]]);
        expect(placeLabels(labelless, bounds, 5).size).toBe(0);

        expect(resetSpy).not.toHaveBeenCalled();
        resetSpy.mockRestore();
    });

    it('takes a sole kept placement unconditionally, ignoring obstacles and each other', () => {
        // A huge marker would block any resolving label, and both labels share one position. Each has
        // a single placement it is kept at (alwaysShow), so it takes it regardless of obstacles.
        const marker: PointLabelDatum = {
            point: { x: 100, y: 100, size: 300 },
            label: { text: '', width: 0, height: 0 },
            anchor: undefined,
            placement: undefined,
        };
        const a: PointLabelDatum = {
            point: { x: 100, y: 100, size: 0 },
            label: { text: 'A', width: 40, height: 12 },
            anchor: undefined,
            placement: 'top',
            placements: ['top'],
            alwaysShow: true,
        };
        const b: PointLabelDatum = {
            point: { x: 100, y: 100, size: 0 },
            label: { text: 'B', width: 40, height: 12 },
            anchor: undefined,
            placement: 'top',
            placements: ['top'],
            alwaysShow: true,
        };
        const placed = placeLabels(new Map([['s', seriesLabels([marker, a, b])]]), bounds, 5).get('s')!;
        expect(placed.some((l) => l.datum === a)).toBe(true);
        expect(placed.some((l) => l.datum === b)).toBe(true);
    });

    it('resolves keep-series before droppable series regardless of declaration order', () => {
        // Fixed obstacles seed the index before droppable labels, so declaration order does not matter.
        const avoiding: PointLabelDatum = {
            point: { x: 200, y: 200, size: 0 },
            label: { text: 'A', width: 40, height: 12 },
            anchor: undefined,
            placement: 'top',
            placements: ['top', 'bottom'],
            gap: 10,
            alwaysShow: false,
        };
        const fixed: PointLabelDatum = {
            point: { x: 200, y: 200, size: 0 },
            label: { text: 'B', width: 40, height: 12 },
            anchor: undefined,
            placement: 'top',
            placements: ['top'],
            gap: 10,
            alwaysShow: true,
        };
        const result = placeLabels(
            new Map([
                ['avoiding', seriesLabels([avoiding])],
                ['fixed', seriesLabels([fixed])],
            ]),
            bounds,
            5
        );
        const fixedPlaced = result.get('fixed')!.find((l) => l.datum === fixed);
        const avoidingPlaced = result.get('avoiding')!.find((l) => l.datum === avoiding);
        expect(fixedPlaced).toBeDefined();
        expect(avoidingPlaced).toBeDefined();
        // The fixed label keeps its first placement above the point; the avoiding label is pushed below it.
        expect(fixedPlaced!.placement).toBe('top');
        expect(avoidingPlaced!.placement).toBe('bottom');
        expect(avoidingPlaced!.y).toBeGreaterThan(fixedPlaced!.y);
    });

    it('resolves a later fallback datum against an earlier one placed in the same series', () => {
        // The obstacle index is always built, so a first datum kept at its sole placement is a fixed
        // obstacle the second datum's fallback list must clear, even with no series `defaults`.
        const first: PointLabelDatum = {
            point: { x: 200, y: 200, size: 0 },
            label: { text: 'A', width: 40, height: 12 },
            anchor: undefined,
            placement: 'top',
            placements: ['top'],
            gap: 10,
        };
        const second: PointLabelDatum = {
            point: { x: 200, y: 200, size: 0 },
            label: { text: 'B', width: 40, height: 12 },
            anchor: undefined,
            placement: 'top',
            placements: ['top', 'bottom'],
            gap: 10,
            alwaysShow: false,
        };
        const placed = placeLabels(new Map([['s', seriesLabels([first, second])]]), bounds, 5).get('s')!;
        const firstPlaced = placed.find((l) => l.datum === first);
        const secondPlaced = placed.find((l) => l.datum === second);
        expect(firstPlaced).toBeDefined();
        expect(secondPlaced).toBeDefined();
        // The non-avoiding first label keeps 'top'; the avoiding second is pushed below it.
        expect(firstPlaced!.placement).toBe('top');
        expect(secondPlaced!.placement).toBe('bottom');
        expect(secondPlaced!.y).toBeGreaterThan(firstPlaced!.y);
    });

    it('places an avoid:false label with no candidate placements rather than dropping it', () => {
        // An empty `placements` list with avoidance off must still place the label (centred),
        // honouring the "avoid:false is never dropped" contract.
        const datum: PointLabelDatum = {
            point: { x: 100, y: 100, size: 0 },
            label: { text: 'X', width: 40, height: 12 },
            anchor: undefined,
            placement: 'top',
            placements: [],
            alwaysShow: true,
        };
        const placed = placeLabels(new Map([['s', seriesLabels([datum])]]), bounds, 5).get('s')!;
        const result = placed.find((l) => l.datum === datum);
        expect(result).toBeDefined();
        expect(result!.placement).toBeUndefined();
        expect(result!.x).toBeCloseTo(100 - 40 / 2);
        expect(result!.y).toBeCloseTo(100 - 12 / 2);
    });

    it('cascades a placement fallback list with avoidance off, mirroring line/area', () => {
        // The list is a directional fallback set, so an overflowing 'top' falls to 'bottom' regardless.
        const datum: PointLabelDatum = {
            point: { x: 100, y: 0, size: 0 },
            label: { text: 'A', width: 40, height: 12 },
            anchor: undefined,
            placement: 'top',
            gap: 10,
        };
        const defaults: SeriesLabelDefaults = { alwaysShow: true, placements: ['top', 'bottom'] };
        const placed = placeLabels(new Map([['s', seriesLabels([datum], defaults)]]), bounds, 5).get('s')!;
        const result = placed.find((l) => l.datum === datum);
        expect(result).toBeDefined();
        expect(result!.placement).toBe('bottom');
        expect(result!.y).toBeGreaterThan(0);
    });

    it('keeps the least-overflowing fallback candidate rather than dropping it when avoidance is off', () => {
        // Nothing fits the tiny region; with avoidance off the label is never dropped, so the
        // engine keeps the best candidate instead of returning undefined.
        const tiny: BoxBounds = { x: 0, y: 0, width: 10, height: 10 };
        const datum: PointLabelDatum = {
            point: { x: 5, y: 5, size: 0 },
            label: { text: 'A', width: 40, height: 12 },
            anchor: undefined,
            placement: 'top',
            placements: ['top', 'bottom'],
            gap: 10,
            alwaysShow: true,
        };
        const placed = placeLabels(new Map([['s', seriesLabels([datum])]]), tiny, 5).get('s')!;
        const result = placed.find((l) => l.datum === datum);
        expect(result).toBeDefined();
        expect(result!.placement === 'top' || result!.placement === 'bottom').toBe(true);
    });

    it('ignores non-finite obstacles and forgets earlier ones', () => {
        const place = (obstacles: LabelObstacle[]) => {
            const datum: PointLabelDatum = {
                point: { x: 300, y: 200, size: 0 },
                label: { text: 'A', width: 100, height: 20 },
                anchor: undefined,
                placement: 'top',
                placements: ['top', 'bottom'],
                gap: 10,
                alwaysShow: true,
            };
            return placeLabels(new Map([['s', seriesLabels([datum])]]), bounds, 5, obstacles).get('s');
        };
        const blocksTop: LabelObstacle = {
            kind: 'rect',
            box: { x: 250, y: 165, width: 100, height: 20 },
            category: 'label',
        };
        const nonFinite: LabelObstacle = {
            kind: 'rect',
            box: { x: 0, y: Number.NaN, width: 10, height: Number.NaN },
            category: 'shape',
        };

        const infinitelyWide: LabelObstacle = {
            kind: 'rect',
            box: { x: 0, y: 165, width: Infinity, height: 20 },
            category: 'shape',
        };

        expect(place([blocksTop])).toMatchObject([{ placement: 'bottom' }]);
        expect(place([nonFinite])).toMatchObject([{ placement: 'top' }]);
        expect(place([nonFinite, blocksTop])).toMatchObject([{ placement: 'bottom' }]);
        expect(place([infinitelyWide])).toMatchObject([{ placement: 'top' }]);
        expect(place([])).toMatchObject([{ placement: 'top' }]);
    });

    describe('kept candidate when every placement collides', () => {
        // The label sits at (300, 200) with a 100x20 box and a 10px gap, so its `top` candidate spans
        // x 250..350 / y 165..185 and its `left` candidate x 185..285 / y 190..210.
        const buriedDatum = (): PointLabelDatum => ({
            point: { x: 300, y: 200, size: 0 },
            label: { text: 'A', width: 100, height: 20 },
            anchor: undefined,
            placement: 'top',
            placements: ['top', 'left'],
            gap: 10,
            alwaysShow: true,
        });

        const keptPlacement = (box: BoxBounds) => {
            const datum = buriedDatum();
            const obstacle: LabelObstacle = { kind: 'rect', box, category: 'label' };
            const placed = placeLabels(new Map([['s', seriesLabels([datum])]]), bounds, 5, [obstacle]).get('s')!;
            const result = placed.find((l) => l.datum === datum);
            expect(result).toBeDefined();
            return result!.placement;
        };

        it('keeps the least buried candidate, not the first one', () => {
            // Buries `top` under the whole 100x20 box while only grazing `left` by 35x1.
            expect(keptPlacement({ x: 250, y: 165, width: 100, height: 26 })).toBe('left');
        });

        it('keeps the first candidate when it is the least buried', () => {
            // The mirror case: `left` is the deeply buried one, so the cascade stays at `top`.
            expect(keptPlacement({ x: 185, y: 184, width: 100, height: 26 })).toBe('top');
        });
    });

    it('takes a single placement unconditionally with avoidance off, even when it overflows', () => {
        // Single-candidate labels keep the fast path: the first (only) placement is used as-is,
        // never bounds-clipped and never cascaded.
        const datum: PointLabelDatum = {
            point: { x: 100, y: 0, size: 0 },
            label: { text: 'A', width: 40, height: 12 },
            anchor: undefined,
            placement: 'top',
            placements: ['top'],
            gap: 10,
            alwaysShow: true,
        };
        const placed = placeLabels(new Map([['s', seriesLabels([datum])]]), bounds, 5).get('s')!;
        const result = placed.find((l) => l.datum === datum);
        expect(result).toBeDefined();
        expect(result!.placement).toBe('top');
        expect(result!.y).toBeLessThan(bounds.y);
    });

    it('skips obstacle categories disabled via avoid', () => {
        const marker: PointLabelDatum = {
            point: { x: 100, y: 100, size: 60 },
            label: { text: '', width: 0, height: 0 },
            anchor: undefined,
            placement: undefined,
        };
        const label = (markerEnabled: boolean): PointLabelDatum => ({
            point: { x: 100, y: 100, size: 0 },
            label: { text: 'X', width: 30, height: 12 },
            anchor: undefined,
            placement: 'top',
            placements: ['top'],
            gap: 0,
            avoid: {
                marker: markerEnabled,
                label: true,
                shape: true,
            },
        });

        const enabled = label(true);
        const disabled = label(false);
        const avoids = { alwaysShow: false };
        const enabledResult = placeLabels(new Map([['s', seriesLabels([marker, enabled], avoids)]]), bounds, 5).get(
            's'
        )!;
        const disabledResult = placeLabels(new Map([['s', seriesLabels([marker, disabled], avoids)]]), bounds, 5).get(
            's'
        )!;
        expect(enabledResult.some((l) => l.datum === enabled)).toBe(false);
        expect(disabledResult.some((l) => l.datum === disabled)).toBe(true);
    });

    describe('axis label obstacles', () => {
        const axisLabel: LabelObstacle = {
            kind: 'rect',
            box: { x: 80, y: 90, width: 40, height: 20 },
            category: 'axisLabel',
        };
        const label = (avoid?: PointLabelDatum['avoid']): PointLabelDatum => ({
            point: { x: 100, y: 100, size: 0 },
            label: { text: 'X', width: 30, height: 12 },
            anchor: undefined,
            placement: 'top',
            placements: ['top'],
            gap: 0,
            avoid,
        });
        const place = (datum: PointLabelDatum) =>
            placeLabels(new Map([['s', seriesLabels([datum], { alwaysShow: false })]]), bounds, 5, [axisLabel]).get(
                's'
            )!;

        it('ignores axis labels unless the label opts in', () => {
            expect(place(label())).toHaveLength(1);
            expect(place(label({ marker: true, label: true, shape: true }))).toHaveLength(1);
        });

        it('avoids axis labels when avoid enables them', () => {
            expect(place(label({ axisLabel: true }))).toHaveLength(0);
        });

        it('reports whether any label opts in, per datum or through its series defaults', () => {
            const avoids = (datums: PointLabelDatum[], defaults?: SeriesLabelDefaults) =>
                labelsAvoidAxisLabels(new Map([['s', seriesLabels(datums, defaults)]]));
            const shared = { marker: true };

            expect(avoids([label(), label(shared), label(shared)])).toBe(false);
            expect(avoids([label(shared), label({ axisLabel: true })])).toBe(true);
            expect(avoids([label()], { avoid: { axisLabel: true } })).toBe(true);
            expect(avoids([label({ axisLabel: false })], { avoid: { axisLabel: true } })).toBe(false);
        });
    });

    // Places `label` (series 's') against `marker` (a separate series) at the given threshold.
    const placeAgainstOtherMarker = (marker: PointLabelDatum, label: PointLabelDatum, threshold: number) =>
        placeLabels(
            new Map([
                ['markers', seriesLabels([marker], { alwaysShow: false })],
                ['s', seriesLabels([label], { alwaysShow: false, threshold })],
            ]),
            bounds,
            5
        ).get('s')!;

    it('grows the collision box against another series marker by a positive threshold', () => {
        const marker: PointLabelDatum = {
            point: { x: 100, y: 140, size: 20 },
            label: { text: '', width: 0, height: 0 },
            anchor: undefined,
            placement: undefined,
        };
        // Sits clear of the other series' marker by default, but collides once the box grows by threshold.
        const label: PointLabelDatum = {
            point: { x: 100, y: 100, size: 0 },
            label: { text: 'X', width: 30, height: 12 },
            anchor: undefined,
            placement: 'bottom',
            placements: ['bottom'],
            gap: 0,
        };

        expect(placeAgainstOtherMarker(marker, label, 0).some((l) => l.datum === label)).toBe(true);
        expect(placeAgainstOtherMarker(marker, label, 30).some((l) => l.datum === label)).toBe(false);
    });

    it('inflates the collision box against a neighbouring same-series marker', () => {
        // A neighbouring point's marker in the same series is a normal obstacle (only the label's own
        // anchor marker is exempt): the threshold grows the box against it, dropping the label.
        const marker: PointLabelDatum = {
            point: { x: 100, y: 140, size: 20 },
            label: { text: '', width: 0, height: 0 },
            anchor: undefined,
            placement: undefined,
        };
        const label: PointLabelDatum = {
            point: { x: 100, y: 100, size: 0 },
            label: { text: 'X', width: 30, height: 12 },
            anchor: undefined,
            placement: 'bottom',
            placements: ['bottom'],
            gap: 0,
        };
        const result = placeLabels(
            new Map([['s', seriesLabels([marker, label], { alwaysShow: false, threshold: 30 })]]),
            bounds,
            5
        ).get('s')!;
        expect(result.some((l) => l.datum === label)).toBe(false);
    });

    // Spacing 10 under a threshold of 30: clearing its own marker by the threshold would drop the label.
    const besideOwnMarker = (placement: LabelPlacement): PointLabelDatum => ({
        point: { x: 100, y: 100, size: 20 },
        label: { text: 'X', width: 30, height: 12 },
        anchor: undefined,
        placement,
        placements: [placement],
        spacing: 10,
    });

    it.each<LabelPlacement>(['top', 'top-right', 'right', 'bottom-left'])(
        'never clears its own marker by the threshold, placed %s',
        (placement) => {
            const d = besideOwnMarker(placement);
            const placed = placeLabels(
                new Map([['s', seriesLabels([d], { alwaysShow: false, threshold: 30 })]]),
                bounds,
                5
            ).get('s')!;
            expect(placed.some((l) => l.datum === d)).toBe(true);
        }
    );

    it.each([
        { threshold: 0, kept: false },
        { threshold: 30, kept: false },
        { threshold: -30, kept: true },
    ])('drawn over its own marker, threshold $threshold, kept $kept', ({ threshold, kept }) => {
        const d: PointLabelDatum = { ...besideOwnMarker('top'), placement: undefined, placements: undefined };
        const placed = placeLabels(
            new Map([['s', seriesLabels([d], { alwaysShow: false, threshold })]]),
            bounds,
            5
        ).get('s')!;
        expect(placed.some((l) => l.datum === d)).toBe(kept);
    });

    it("clears another series' coincident marker by the threshold", () => {
        const label = besideOwnMarker('top');
        const marker: PointLabelDatum = { ...besideOwnMarker('top'), label: { text: '', width: 0, height: 0 } };
        expect(placeAgainstOtherMarker(marker, label, 30).some((l) => l.datum === label)).toBe(false);
    });

    it('keeps a label flush against the shared bounds at a positive threshold', () => {
        // The threshold is clearance from obstacles, not an inset on the bounds.
        const centred = (y: number): PointLabelDatum => ({
            point: { x: 100, y, size: 0 },
            label: { text: 'A', width: 40, height: 12 },
            anchor: undefined,
            placement: undefined,
        });
        const place = (d: PointLabelDatum, threshold: number) =>
            placeLabels(new Map([['s', seriesLabels([d], { alwaysShow: false, threshold })]]), bounds, 5).get('s')!;

        // Centred on its point, so the box's top edge lands exactly on `bounds.y`.
        const flush = centred(bounds.y + 6);
        expect(place(flush, 0).some((l) => l.datum === flush)).toBe(true);
        expect(place(flush, 8).some((l) => l.datum === flush)).toBe(true);
        // One pixel further out leaves the bounds, and no threshold buys it back.
        const outside = centred(bounds.y + 5);
        expect(place(outside, 0).some((l) => l.datum === outside)).toBe(false);
    });

    it('tolerates label overlap within a negative threshold', () => {
        // Two centred labels whose boxes overlap by 5px in x. The second is dropped at threshold 0, but
        // kept once a negative threshold shrinks the first label's obstacle box past the overlap.
        const first: PointLabelDatum = {
            point: { x: 100, y: 100, size: 0 },
            label: { text: 'A', width: 40, height: 12 },
            anchor: undefined,
            placement: undefined,
        };
        const second: PointLabelDatum = {
            point: { x: 135, y: 100, size: 0 },
            label: { text: 'B', width: 40, height: 12 },
            anchor: undefined,
            placement: undefined,
        };
        const place = (threshold: number) =>
            placeLabels(
                new Map([['s', seriesLabels([first, second], { alwaysShow: false, threshold })]]),
                bounds,
                5
            ).get('s')!;

        expect(place(0).some((l) => l.datum === second)).toBe(false);
        expect(place(-5).some((l) => l.datum === second)).toBe(true);
    });

    it('never triggers avoidance when a negative threshold exceeds the maximum overlap', () => {
        // Two labels stacked on the same point overlap completely; a threshold more negative than that
        // overlap shrinks the obstacle box to nothing, so the second label is always kept.
        const stacked = (text: string): PointLabelDatum => ({
            point: { x: 100, y: 100, size: 0 },
            label: { text, width: 40, height: 12 },
            anchor: undefined,
            placement: undefined,
        });
        const first = stacked('A');
        const second = stacked('B');
        const result = placeLabels(
            new Map([['s', seriesLabels([first, second], { alwaysShow: false, threshold: -50 })]]),
            bounds,
            5
        ).get('s')!;

        expect(result.some((l) => l.datum === second)).toBe(true);
    });

    it('tolerates marker overlap when a negative threshold collapses the label box', () => {
        // A negative threshold can collapse the label box, which must then clear the marker, not collide.
        const marker: PointLabelDatum = {
            point: { x: 100, y: 100, size: 16 },
            label: { text: '', width: 0, height: 0 },
            anchor: undefined,
            placement: undefined,
        };
        const label: PointLabelDatum = {
            point: { x: 100, y: 100, size: 0 },
            label: { text: 'X', width: 30, height: 12 },
            anchor: undefined,
            placement: undefined,
        };

        expect(placeAgainstOtherMarker(marker, label, 0).some((l) => l.datum === label)).toBe(false);
        expect(placeAgainstOtherMarker(marker, label, -10).some((l) => l.datum === label)).toBe(true);
    });

    it('routes labels around external shape obstacles only when that category is enabled', () => {
        // A bar-style rect obstacle (category 'shape') sits where the label's only placement lands.
        const obstacle: LabelObstacle = {
            kind: 'rect',
            box: { x: 80, y: 96, width: 60, height: 16 },
            category: 'shape',
        };
        const label = (shapeEnabled: boolean): PointLabelDatum => ({
            point: { x: 100, y: 100, size: 0 },
            label: { text: 'X', width: 30, height: 12 },
            anchor: undefined,
            placement: 'top',
            placements: ['top'],
            gap: 0,
            alwaysShow: false,
            avoid: {
                marker: true,
                label: true,
                shape: shapeEnabled,
            },
        });

        const enabled = label(true);
        const disabled = label(false);
        const enabledResult = placeLabels(new Map([['s', seriesLabels([enabled])]]), bounds, 5, [obstacle]).get('s')!;
        const disabledResult = placeLabels(new Map([['s', seriesLabels([disabled])]]), bounds, 5, [obstacle]).get('s')!;
        expect(enabledResult.some((l) => l.datum === enabled)).toBe(false);
        expect(disabledResult.some((l) => l.datum === disabled)).toBe(true);
    });

    it('disabled-category obstacles do not perturb placement of other categories', () => {
        const data = makeFixture(2, 40, bounds, 12345);
        // Stamp an `avoid` that skips shapes on every datum (matches a series that opts
        // into avoidance but not cross-series geometry).
        for (const { datums } of data.values()) {
            for (const d of datums) {
                (d as { avoid?: unknown }).avoid = {
                    marker: true,
                    label: true,
                    shape: false,
                };
            }
        }
        const shapeObstacles: LabelObstacle[] = Array.from({ length: 30 }, (_, i) => ({
            kind: 'rect',
            box: { x: (i % 6) * 90, y: Math.floor(i / 6) * 70, width: 80, height: 60 },
            category: 'shape',
        }));

        const without = placeLabels(structuredClone(data), bounds, 5);
        const with_ = placeLabels(structuredClone(data), bounds, 5, shapeObstacles);
        expect(normalise(with_)).toEqual(normalise(without));
    });

    it('resolves collisions from series defaults when datums carry no per-datum config', () => {
        // Neither datum sets avoid/placements; both come from the series default. Two labels share a
        // point, so with default avoidance the second must fall through default placements to 'bottom'.
        const first: PointLabelDatum = {
            point: { x: 200, y: 200, size: 0 },
            label: { text: 'A', width: 40, height: 12 },
            anchor: undefined,
            placement: undefined,
            gap: 10,
        };
        const second: PointLabelDatum = {
            point: { x: 200, y: 200, size: 0 },
            label: { text: 'B', width: 40, height: 12 },
            anchor: undefined,
            placement: undefined,
            gap: 10,
        };
        const result = placeLabels(
            new Map([['s', seriesLabels([first, second], { alwaysShow: false, placements: ['top', 'bottom'] })]]),
            bounds,
            5
        );
        const placed = result.get('s')!;
        const firstPlaced = placed.find((l) => l.datum === first);
        const secondPlaced = placed.find((l) => l.datum === second);
        expect(firstPlaced).toBeDefined();
        expect(secondPlaced).toBeDefined();
        expect(firstPlaced!.placement).toBe('top');
        expect(secondPlaced!.placement).toBe('bottom');
    });

    describe('inside placement with a marker-fit fallback list', () => {
        const insideThenDirectional: (LabelPlacement | undefined)[] = ['inside', 'top', 'bottom'];

        it('keeps a label inside when it fits the marker inscribed rect', () => {
            const datum: PointLabelDatum = {
                point: { x: 200, y: 200, size: 100 },
                label: { text: 'L', width: 40, height: 12 },
                anchor: { x: 0.5, y: 0.5 },
                placement: 'inside',
                placements: insideThenDirectional,
                insideSize: { width: 0.7, height: 0.7 },
                alwaysShow: false,
            };
            const result = placeLabels(new Map([['s', seriesLabels([datum])]]), bounds, 5);
            const placed = result.get('s')![0];
            expect(placed).toBeDefined();
            expect(placed.placement).toBe('inside');
        });

        // Capped at 40px, the square fills its box at unit size but only half of it at the 100px it is drawn at.
        it('fits a restyled custom marker inside the room it has at the size it is drawn', () => {
            const capped: AgMarkerShapeFn = ({ path, x, y, size }) => {
                const side = Math.min(size, 40);
                path.rect(x - side / 2, y - side / 2, side, side);
            };
            const datum: PointLabelDatum = {
                point: { x: 200, y: 200, size: 10 },
                label: { text: 'L', width: 60, height: 12 },
                anchor: { x: 0.5, y: 0.5 },
                placement: 'inside',
                placements: insideThenDirectional,
                insideSize: { width: 0.7, height: 0.7 },
                insideOffset: { x: 0, y: 0 },
                markerSize: 100,
                markerShape: capped,
                markerRestyled: true,
                alwaysShow: false,
            };
            const result = placeLabels(new Map([['s', seriesLabels([datum])]]), bounds, 5);
            expect(result.get('s')![0].placement).toBe('top');
        });

        // A large marker pushes the directional candidates clear of the centred inside box, so an
        // inside failure is isolated to the insideSize containment test rather than obstacle overlap.
        it('cascades to top when the label is too large for the marker inscribed rect', () => {
            const datum: PointLabelDatum = {
                point: { x: 200, y: 200, size: 100 },
                label: { text: 'L', width: 40, height: 12 },
                anchor: { x: 0.5, y: 0.5 },
                placement: 'inside',
                placements: insideThenDirectional,
                insideSize: { width: 0.1, height: 0.1 },
                alwaysShow: false,
            };
            const result = placeLabels(new Map([['s', seriesLabels([datum])]]), bounds, 5);
            const placed = result.get('s')![0];
            expect(placed).toBeDefined();
            expect(placed.placement).toBe('top');
            // The top box sits entirely above the point.
            expect(placed.y + placed.height).toBeLessThanOrEqual(200);
        });

        it('cascades to bottom when inside is too small and top is blocked', () => {
            const datum: PointLabelDatum = {
                point: { x: 200, y: 200, size: 100 },
                label: { text: 'L', width: 40, height: 12 },
                anchor: { x: 0.5, y: 0.5 },
                placement: 'inside',
                placements: insideThenDirectional,
                insideSize: { width: 0.1, height: 0.1 },
                alwaysShow: false,
            };
            // A marker over the top candidate box only; it clears the centred inside box and bottom box.
            const blockerAbove: PointLabelDatum = {
                point: { x: 200, y: 139, size: 20 },
                label: { text: '', width: 0, height: 0 },
                anchor: undefined,
                placement: undefined,
            };
            const result = placeLabels(new Map([['s', seriesLabels([datum, blockerAbove])]]), bounds, 5);
            const placed = result.get('s')!.find((l) => l.datum === datum);
            expect(placed).toBeDefined();
            expect(placed!.placement).toBe('bottom');
            expect(placed!.y).toBeGreaterThanOrEqual(200);
        });

        it('drops a droppable label when inside is too small and top and bottom are blocked', () => {
            const datum: PointLabelDatum = {
                point: { x: 200, y: 200, size: 100 },
                label: { text: 'L', width: 40, height: 12 },
                anchor: { x: 0.5, y: 0.5 },
                placement: 'inside',
                placements: insideThenDirectional,
                insideSize: { width: 0.1, height: 0.1 },
                alwaysShow: false,
            };
            const blockerAbove: PointLabelDatum = {
                point: { x: 200, y: 139, size: 20 },
                label: { text: '', width: 0, height: 0 },
                anchor: undefined,
                placement: undefined,
            };
            const blockerBelow: PointLabelDatum = {
                point: { x: 200, y: 261, size: 20 },
                label: { text: '', width: 0, height: 0 },
                anchor: undefined,
                placement: undefined,
            };
            const result = placeLabels(new Map([['s', seriesLabels([datum, blockerAbove, blockerBelow])]]), bounds, 5);
            const placed = result.get('s')!.find((l) => l.datum === datum);
            expect(placed).toBeUndefined();
        });

        it('holds a fitting label inside its marker at a positive threshold, and lets a negative one spill', () => {
            const datum = (width: number): PointLabelDatum => ({
                point: { x: 200, y: 200, size: 100 },
                label: { text: 'L', width, height: 12 },
                anchor: { x: 0.5, y: 0.5 },
                placement: 'inside',
                placements: insideThenDirectional,
                // 70×70 rect: a 40-wide label fits inside it, an 80-wide one overflows by 5 a side.
                insideSize: { width: 0.7, height: 0.7 },
                // Spacing ≥ threshold keeps the top fallback clear of its own marker, so any cascade
                // below is driven by the inside region, not own-marker inflation.
                spacing: 20,
                alwaysShow: false,
            });
            const place = (width: number, threshold: number) =>
                placeLabels(
                    new Map([['s', seriesLabels([datum(width)], { alwaysShow: false, threshold })]]),
                    bounds,
                    5
                ).get('s')![0];

            // A positive threshold constrains the glyph budget, not containment, so it cannot evict a
            // label that geometrically fits the shape it sits on.
            expect(place(40, 0).placement).toBe('inside');
            expect(place(40, 20).placement).toBe('inside');
            // An overflowing label cascades out, unless a negative threshold grants it that much spill.
            expect(place(80, 0).placement).toBe('top');
            expect(place(80, -10).placement).toBe('inside');
        });

        it('tests inside against the shared bounds when no insideSize is given (gating regression)', () => {
            const datum: PointLabelDatum = {
                point: { x: 200, y: 200, size: 20 },
                label: { text: 'L', width: 40, height: 12 },
                anchor: { x: 0.5, y: 0.5 },
                placement: 'inside',
                placements: insideThenDirectional,
                alwaysShow: false,
            };
            const result = placeLabels(new Map([['s', seriesLabels([datum])]]), bounds, 5);
            const placed = result.get('s')![0];
            expect(placed).toBeDefined();
            // Without insideSize the marker-fit test is inert, so inside wins as before.
            expect(placed.placement).toBe('inside');
        });
    });
});

describe('placeLabels orientation candidates', () => {
    const bounds: BoxBounds = { x: 0, y: 0, width: 200, height: 200 };

    const wideLabel = (
        orientation?: AgChartLabelOrientation | AgChartLabelOrientation[],
        alwaysShow = false
    ): PointLabelDatum => ({
        point: { x: 50, y: 50, size: 0 },
        label: { text: 'W', width: 100, height: 10 },
        anchor: undefined,
        placement: undefined,
        orientation,
        gap: 0,
        alwaysShow,
    });

    it('leaves rotation unset when no orientation is supplied', () => {
        const placed = placeLabels(new Map([['s', seriesLabels([wideLabel()])]]), bounds, 5).get('s')![0];
        expect(placed.rotation).toBeUndefined();
    });

    it('rotates a vertical label to fit when the horizontal box overflows the bounds', () => {
        // The 100-wide label overflows the 60-wide bounds when horizontal; when vertical it becomes
        // a 10x100 box that clears them. With no orientation it is dropped.
        const tall: BoxBounds = { x: 0, y: 0, width: 60, height: 200 };
        const overflowing = { ...wideLabel(), point: { x: 50, y: 100, size: 0 } };

        const dropped = placeLabels(new Map([['s', seriesLabels([overflowing])]]), tall, 5).get('s')!;
        expect(dropped.length).toBe(0);

        const rotated = placeLabels(
            new Map([['s', seriesLabels([{ ...overflowing, orientation: 'vertical' }])]]),
            tall,
            5
        ).get('s')![0];
        expect(rotated).toBeDefined();
        expect(rotated.rotation).toBe(-90);
        expect(rotated.width).toBe(100);
        expect(rotated.height).toBe(10);
    });

    it('tries orientations in order, choosing the first that fits', () => {
        const small: PointLabelDatum = {
            point: { x: 100, y: 100, size: 0 },
            label: { text: 'S', width: 20, height: 10 },
            anchor: undefined,
            placement: undefined,
            orientation: ['vertical', 'horizontal'],
            gap: 0,
            alwaysShow: false,
        };
        const placed = placeLabels(new Map([['s', seriesLabels([small])]]), bounds, 5).get('s')![0];
        expect(placed.rotation).toBe(-90);
    });

    it('blocks a later label by the rotated footprint, not the measured box', () => {
        // A vertical 100x10 label occupies a tall 10x100 footprint; a second label overlapping
        // that footprint collides, whereas it would clear the horizontal 100x10 footprint.
        const second: PointLabelDatum = {
            point: { x: 52, y: 20, size: 0 },
            label: { text: 'B', width: 10, height: 10 },
            anchor: undefined,
            placement: undefined,
            gap: 0,
            alwaysShow: false,
        };

        const blocked = placeLabels(new Map([['s', seriesLabels([wideLabel('vertical'), second])]]), bounds, 5).get(
            's'
        )!;
        expect(blocked.some((l) => l.datum === second)).toBe(false);

        const clear = placeLabels(new Map([['s', seriesLabels([wideLabel('horizontal'), second])]]), bounds, 5).get(
            's'
        )!;
        expect(clear.some((l) => l.datum === second)).toBe(true);
    });

    it('adopts the first orientation candidate for an avoid:false label', () => {
        const placed = placeLabels(new Map([['s', seriesLabels([wideLabel('vertical', true)])]]), bounds, 5).get(
            's'
        )![0];
        expect(placed.rotation).toBe(-90);
        expect(placed.width).toBe(100);
        expect(placed.height).toBe(10);
    });

    it('cascades an orientation fallback list with avoidance off, choosing the first that fits', () => {
        // A multi-entry orientation list is a fallback set even when avoidance is off: the 100-wide
        // horizontal box overflows the 60-wide bounds, so the label rotates vertical to fit.
        const tall: BoxBounds = { x: 0, y: 0, width: 60, height: 200 };
        const datum: PointLabelDatum = {
            point: { x: 50, y: 100, size: 0 },
            label: { text: 'W', width: 100, height: 10 },
            anchor: undefined,
            placement: undefined,
            orientation: ['horizontal', 'vertical'],
            gap: 0,
            alwaysShow: true,
        };
        const placed = placeLabels(new Map([['s', seriesLabels([datum])]]), tall, 5).get('s')![0];
        expect(placed).toBeDefined();
        expect(placed.rotation).toBe(-90);
    });

    it('tests containment against a per-label region, falling through when the first orientation overflows it', () => {
        // A 100x10 label in a narrow-tall region: horizontal overflows the 30-wide region, vertical
        // (10x100 footprint) fits. The shared bounds are large enough that only the region forces it.
        const region: BoxBounds = { x: 40, y: 0, width: 30, height: 200 };
        const datum: PointLabelDatum = {
            point: { x: 55, y: 100, size: 0 },
            label: { text: 'W', width: 100, height: 10 },
            anchor: undefined,
            placement: undefined,
            orientation: ['horizontal', 'vertical'],
            gap: 0,
            alwaysShow: false,
            region,
        };

        const constrained = placeLabels(new Map([['s', seriesLabels([datum])]]), bounds, 5).get('s')![0];
        expect(constrained.rotation).toBe(-90);

        // Without a region the horizontal box fits the shared bounds, so it stays unrotated.
        const { region: _omit, ...unconstrained } = datum;
        const free = placeLabels(new Map([['s', seriesLabels([unconstrained])]]), bounds, 5).get('s')![0];
        expect(free.rotation).toBeUndefined();
    });

    it('falls through orientations on collision with another label', () => {
        const labelOnly: LabelAvoidance = {
            label: true,
            marker: false,
            shape: false,
        };
        // A occupies a wide flat band. B's horizontal box reaches into it, but B's vertical
        // (narrow-tall) footprint sits clear to the left, so B rotates to avoid A.
        const a: PointLabelDatum = {
            point: { x: 100, y: 100, size: 0 },
            label: { text: 'A', width: 100, height: 10 },
            anchor: undefined,
            placement: undefined,
            orientation: 'horizontal',
            gap: 0,
            alwaysShow: false,
            avoid: labelOnly,
        };
        const b: PointLabelDatum = {
            point: { x: 30, y: 100, size: 0 },
            label: { text: 'B', width: 60, height: 10 },
            anchor: undefined,
            placement: undefined,
            orientation: ['horizontal', 'vertical'],
            gap: 0,
            alwaysShow: false,
            avoid: labelOnly,
        };

        const placed = placeLabels(new Map([['s', seriesLabels([a, b])]]), bounds, 5).get('s')!;
        const placedB = placed.find((l) => l.datum === b);
        expect(placedB).toBeDefined();
        expect(placedB!.rotation).toBe(-90);
    });
});

describe('bar label placement helpers', () => {
    describe('barLabelResolvesOrientation', () => {
        it.each<[AgChartLabelOrientation | AgChartLabelOrientation[] | undefined, boolean]>([
            [undefined, false],
            ['horizontal', false],
            [['horizontal'], false],
            [['horizontal', 'vertical'], true],
        ])('%o -> %s', (orientation, expected) => {
            expect(barLabelResolvesOrientation(orientation)).toBe(expected);
        });
    });

    describe('barLabelResolvesPlacement', () => {
        it.each([
            [undefined, false],
            ['inside-center' as const, false],
            [['inside-center'] as const, false],
            [['inside-center', 'outside-end'] as const, true],
        ])('%o -> %s', (placement, expected) => {
            expect(barLabelResolvesPlacement(placement)).toBe(expected);
        });
    });

    describe('rotatedLabelInset', () => {
        const zero = { top: 0, right: 0, bottom: 0, left: 0 };

        it('returns the facing padding unchanged when unrotated', () => {
            const padding = { top: 3, right: 4, bottom: 7, left: 9 };
            expect(rotatedLabelInset('top', 0, 20, 10, padding)).toBe(3);
            expect(rotatedLabelInset('bottom', 0, 20, 10, padding)).toBe(7);
            expect(rotatedLabelInset('left', 0, 20, 10, padding)).toBe(9);
            expect(rotatedLabelInset('right', 0, 20, 10, padding)).toBe(4);
        });

        it('reaches by the box cross-axis half-extent when rotated a quarter-turn', () => {
            // Vertical facing at ±90°: bar-facing extent is half the box WIDTH, minus the glyph half-height.
            expect(rotatedLabelInset('bottom', -Math.PI / 2, 20, 10, zero)).toBeCloseTo(5);
            expect(rotatedLabelInset('bottom', Math.PI / 2, 20, 10, zero)).toBeCloseTo(5);
            // Horizontal facing at ±90°: bar-facing extent is half the box HEIGHT, minus the glyph half-width.
            expect(rotatedLabelInset('left', Math.PI / 2, 20, 10, zero)).toBeCloseTo(-5);
        });

        it('folds the cross-axis padding into the reach and shifts by asymmetric facing padding', () => {
            // W = 20 + 8 + 2 = 30; halfExtent = 15; glyphHalf = 5; (padBottom - padTop)/2 = 0.
            expect(
                rotatedLabelInset('bottom', -Math.PI / 2, 20, 10, { top: 0, right: 2, bottom: 0, left: 8 })
            ).toBeCloseTo(10);
            // Facing padding shifts the box centre: (padBottom - padTop)/2 = (6 - 0)/2 = 3 added on.
            expect(
                rotatedLabelInset('bottom', -Math.PI / 2, 20, 10, { top: 0, right: 2, bottom: 6, left: 8 })
            ).toBeCloseTo(13);
        });
    });

    describe('labelBoxCentreOffset', () => {
        it('is zero for symmetric padding', () => {
            expect(labelBoxCentreOffset({ top: 5, right: 7, bottom: 5, left: 7 })).toEqual({ x: 0, y: 0 });
        });

        it('offsets toward the wider padding sides', () => {
            expect(labelBoxCentreOffset({ top: 40, right: 10, bottom: 4, left: 50 })).toEqual({ x: -20, y: -18 });
        });
    });

    describe('writeLabelBoxCentre', () => {
        const padding = { top: 40, right: 10, bottom: 4, left: 50 };

        // Box 100x60 around a 40x16 glyph: each anchor shape must recover the same box centre.
        it.each<[CanvasTextAlign, CanvasTextBaseline, number, number]>([
            ['center', 'middle', 100, 50],
            ['left', 'top', 80, 42],
            ['right', 'bottom', 120, 58],
        ])('recovers the box centre from a %s/%s anchor', (textAlign, textBaseline, x, y) => {
            const centre = writeLabelBoxCentre({ x: 0, y: 0 }, { x, y, textAlign, textBaseline }, 100, 60, padding);
            expect(centre).toEqual({ x: 80, y: 32 });
        });
    });

    describe('labelGlyphCentre', () => {
        // The renderer pivots rotation about this centre, so it must be invariant to text alignment:
        // every alignment of the same box maps back to the same rendered centre.
        const anchorAt = (textAlign: CanvasTextAlign, textBaseline: CanvasTextBaseline): OrientationAnchor => {
            let x = 100;
            if (textAlign === 'left' || textAlign === 'start') x = 80;
            else if (textAlign === 'right' || textAlign === 'end') x = 120;
            let y = 50;
            if (textBaseline === 'top') y = 45;
            else if (textBaseline === 'bottom') y = 55;
            return { x, y, textAlign, textBaseline };
        };

        it.each<[CanvasTextAlign, CanvasTextBaseline]>([
            ['center', 'middle'],
            ['left', 'top'],
            ['start', 'bottom'],
            ['right', 'top'],
            ['end', 'middle'],
        ])('recovers the box centre from a %s/%s anchor', (textAlign, textBaseline) => {
            const centre = labelGlyphCentre(anchorAt(textAlign, textBaseline), 40, 10);
            expect(centre).toEqual({ x: 100, y: 50 });
        });
    });

    describe('labelFootprintBox', () => {
        const anchor: OrientationAnchor = { x: 100, y: 50, textAlign: 'center', textBaseline: 'middle' };
        const padding: Required<PaddingOptions> = { top: 3, bottom: 3, left: 4, right: 4 };

        it('is the exact padded box, centred on the glyph, when unrotated', () => {
            // Glyph 40x10 centred at (100, 50); box grows by padding to 48x16, still centred.
            expect(labelFootprintBox(anchor, 40, 10, padding, 0)).toEqual({ x: 76, y: 42, width: 48, height: 16 });
        });

        it('offsets the centre by asymmetric padding', () => {
            const asym: Required<PaddingOptions> = { top: 0, bottom: 10, left: 0, right: 20 };
            // Box 60x20; centre shifts by ((20-0)/2, (10-0)/2) = (10, 5) to (110, 55).
            expect(labelFootprintBox(anchor, 40, 10, asym, 0)).toEqual({ x: 80, y: 45, width: 60, height: 20 });
        });

        it('returns the rotated outer AABB, swapping extents at a quarter turn', () => {
            // 48x16 box rotated -90deg → 16x48 AABB, centred on the glyph.
            const box = labelFootprintBox(anchor, 40, 10, padding, -Math.PI / 2);
            expect(box.width).toBeCloseTo(16);
            expect(box.height).toBeCloseTo(48);
            expect(box.x + box.width / 2).toBeCloseTo(100);
            expect(box.y + box.height / 2).toBeCloseTo(50);
        });
    });

    describe('bakedLabelObstacles', () => {
        const config = { fontSize: 12, fontFamily: 'sans-serif' };
        const box: Required<PaddingOptions> = { top: 3, bottom: 3, left: 4, right: 4 };
        const anchor: OrientationAnchor = { x: 100, y: 50, textAlign: 'center', textBaseline: 'middle' };
        const bake = (text: string, rotation = 0, hidden?: boolean) => ({
            label: { ...anchor, text, rotation, hidden },
        });

        it('builds one label rect obstacle per element, matching labelFootprintBox', () => {
            const result = bakedLabelObstacles([bake('Hello')], (e) => ({ label: e.label, config, box }));
            expect(result).toHaveLength(1);
            const { width, height } = measureLabelText('Hello', config);
            expect(result![0]).toEqual({
                kind: 'rect',
                box: labelFootprintBox(anchor, width, height, box, 0),
                category: 'label',
            });
        });

        it('skips absent, empty-text and hidden labels', () => {
            const elements = [bake('kept'), { label: undefined }, bake(''), bake('gone', 0, true)];
            const result = bakedLabelObstacles(elements, (e) => ({ label: e.label, config, box }));
            expect(result).toHaveLength(1);
        });

        it('returns undefined when nothing is contributed', () => {
            expect(bakedLabelObstacles(undefined, () => undefined)).toBeUndefined();
            expect(bakedLabelObstacles([bake('')], (e) => ({ label: e.label, config, box }))).toBeUndefined();
        });
    });

    describe('rectLabelObstacles', () => {
        it('maps rect node data to shape rect obstacles owned by their series, datum and stack', () => {
            const result = rectLabelObstacles(
                [
                    { x: 0, y: 10, width: 20, height: 30, datumIndex: 0 },
                    { x: 50, y: 5, width: 15, height: 25, datumIndex: 1 },
                ],
                's',
                2
            );
            const owned = { category: 'shape', sourceId: 's', stackId: 2 } as const;
            expect(result).toEqual([
                { kind: 'rect', box: { x: 0, y: 10, width: 20, height: 30 }, ...owned, entityIndex: 0 },
                { kind: 'rect', box: { x: 50, y: 5, width: 15, height: 25 }, ...owned, entityIndex: 1 },
            ]);
        });

        it('skips phantom nodes', () => {
            const result = rectLabelObstacles(
                [
                    { x: 0, y: 0, width: 10, height: 10, phantom: true },
                    { x: 0, y: 0, width: 10, height: 10, phantom: false },
                ],
                's'
            );
            expect(result).toEqual([
                { kind: 'rect', box: { x: 0, y: 0, width: 10, height: 10 }, category: 'shape', sourceId: 's' },
            ]);
        });

        it('skips zero-area rects', () => {
            const result = rectLabelObstacles(
                [
                    { x: 0, y: 0, width: 0, height: 10 },
                    { x: 0, y: 0, width: 10, height: 0 },
                    { x: 0, y: 0, width: 10, height: 10 },
                ],
                's'
            );
            expect(result).toEqual([
                { kind: 'rect', box: { x: 0, y: 0, width: 10, height: 10 }, category: 'shape', sourceId: 's' },
            ]);
        });

        it('returns undefined when there is nothing to contribute', () => {
            expect(rectLabelObstacles(undefined, 's')).toBeUndefined();
            expect(rectLabelObstacles([], 's')).toBeUndefined();
            expect(rectLabelObstacles([{ x: 0, y: 0, width: 0, height: 0, phantom: true }], 's')).toBeUndefined();
        });
    });

    describe('insideBarValueInsets', () => {
        it('reserves nothing on the value axis for a centred label', () => {
            expect(insideBarValueInsets('center', true, true, 5)).toEqual({ min: 0, max: 0 });
            expect(insideBarValueInsets('center', false, false, 5)).toEqual({ min: 0, max: 0 });
        });

        it('reserves the gap on the value-origin end for inside-start, flipping with bar direction', () => {
            // vertical: the origin sits at the max side for an upward bar, the min side for a downward one.
            expect(insideBarValueInsets('start', true, true, 5)).toEqual({ min: 0, max: 5 });
            expect(insideBarValueInsets('start', false, true, 5)).toEqual({ min: 5, max: 0 });
            // horizontal: the origin sits at the min side for a positive bar, the max side for a negative one.
            expect(insideBarValueInsets('start', true, false, 5)).toEqual({ min: 5, max: 0 });
            expect(insideBarValueInsets('start', false, false, 5)).toEqual({ min: 0, max: 5 });
        });

        it('reserves the gap on the far end for inside-end (opposite of inside-start)', () => {
            expect(insideBarValueInsets('end', true, true, 5)).toEqual({ min: 5, max: 0 });
            expect(insideBarValueInsets('end', true, false, 5)).toEqual({ min: 0, max: 5 });
        });
    });

    describe('insideBarContainer', () => {
        const region: BoxBounds = { x: 12, y: 25, width: 36, height: 192 };
        const box: Required<PaddingOptions> = { top: 1, bottom: 2, left: 3, right: 4 };

        it('shrinks the region by the drawn box on each side', () => {
            expect(insideBarContainer(region, box)).toEqual({ width: 29, height: 189 });
        });

        it('clamps to zero rather than returning negative room', () => {
            const tiny: BoxBounds = { x: 0, y: 0, width: 4, height: 4 };
            expect(insideBarContainer(tiny, box)).toEqual({ width: 0, height: 1 });
        });
    });

    describe('buildBarLabelDatum + applyBarLabelOrientation', () => {
        const region: BoxBounds = { x: 0, y: 0, width: 30, height: 200 };
        const anchor: OrientationAnchor = { x: 15, y: 100, textAlign: 'center', textBaseline: 'middle' };
        const avoid = { marker: true, label: true, shape: true, seriesArea: true };

        it('centres the candidate box, constrains it to the region, and stamps the resolved avoid', () => {
            const target = { rotation: 0 };
            const datum = buildBarLabelDatum(
                anchor,
                'label',
                100,
                10,
                ['horizontal', 'vertical'],
                region,
                avoid,
                0,
                target
            );
            expect(datum.point).toEqual({ x: 15, y: 100, size: 0 });
            expect(datum.region).toBe(region);
            // The region doubles as the own-shape box so an inside label excludes its own bar.
            expect(datum.ownBox).toBe(region);
            expect(datum.neverDrop).toBe(true);
            expect(datum.placement).toBeUndefined();
            expect(datum.orientation).toEqual(['horizontal', 'vertical']);
            expect(datum.avoid).toBe(avoid);
            expect(datum.target).toBe(target);
        });

        it('resolves the orientation through the engine and writes the rotation (radians) back to the target', () => {
            const target = { rotation: 0 };
            const datum = buildBarLabelDatum(
                anchor,
                'label',
                100,
                10,
                ['horizontal', 'vertical'],
                region,
                avoid,
                0,
                target
            );
            const placed = placeLabels(
                new Map([['s', seriesLabels([datum])]]),
                { x: 0, y: 0, width: 200, height: 200 },
                5
            ).get('s') as PlacedLabel<BarPlacedLabelDatum>[];

            applyBarLabelOrientation(placed);
            // Horizontal (100 wide) overflows the 30-wide region, so it falls through to vertical (-90deg).
            expect(target.rotation).toBeCloseTo(-Math.PI / 2);
        });

        it('excludes any-category obstacle overlapping the own box on the compass path', () => {
            // The own-shape exclusion is category-agnostic, so an obstacle inside the own box is ignored.
            const wideRegion: BoxBounds = { x: 0, y: 0, width: 200, height: 200 };
            const centred: OrientationAnchor = { x: 100, y: 100, textAlign: 'center', textBaseline: 'middle' };
            const target = { rotation: 0 };
            const datum = buildBarLabelDatum(
                centred,
                'label',
                100,
                10,
                ['horizontal', 'vertical'],
                wideRegion,
                avoid,
                0,
                target
            );
            const marker: LabelObstacle = {
                kind: 'circle',
                box: { x: 70, y: 70, width: 60, height: 60 },
                cx: 100,
                cy: 100,
                r: 30,
                category: 'marker',
            };
            const placed = placeLabels(
                new Map([['s', seriesLabels([datum])]]),
                { x: 0, y: 0, width: 200, height: 200 },
                5,
                [marker]
            ).get('s') as PlacedLabel<BarPlacedLabelDatum>[];

            applyBarLabelOrientation(placed);
            expect(target.rotation).toBe(0);
        });
    });
});

describe('placeLabels positioned candidates', () => {
    const bounds: BoxBounds = { x: 0, y: 0, width: 200, height: 200 };
    const anchorOf = (x: number, y: number): OrientationAnchor => ({
        x,
        y,
        textAlign: 'center',
        textBaseline: 'middle',
    });
    // A bar-family positioned candidate: the generic engine box plus the anchor/placement written back.
    type BarCandidate = PositionedLabelCandidate & { anchor: OrientationAnchor; placement: string };

    // A zero-size default own box never intersects any obstacle, so the own-bar exclusion is inert
    // unless a test opts in with a real rect.
    const place = (
        candidates: BarCandidate[],
        obstacles: LabelObstacle[] = [],
        ownBox: BoxBounds = { x: 0, y: 0, width: 0, height: 0 },
        alwaysShow = true,
        avoid = { marker: true, label: true, shape: true, seriesArea: true },
        threshold = 0,
        stackId?: number,
        paintOrder?: ReadonlyMap<string, number>
    ) => {
        const target: BarLabelTarget = { rotation: 0 };
        const datum = buildBarPositionedLabelDatum(
            'label',
            20,
            10,
            candidates,
            target,
            ownBox,
            alwaysShow,
            avoid,
            threshold,
            undefined,
            undefined,
            0,
            stackId
        );
        const data = new Map([['s', seriesLabels([datum])]]);
        const placed = placeLabels(data, bounds, 5, obstacles, paintOrder).get('s') as PlacedLabel[];
        return { placed, target };
    };

    const shapeRect = (box: BoxBounds): LabelObstacle => ({ kind: 'rect', box, category: 'shape' });

    it('returns the first candidate that fits its region', () => {
        const first: BarCandidate = {
            box: { x: 10, y: 10, width: 20, height: 10 },
            region: bounds,
            anchor: anchorOf(20, 15),
            placement: 'inside-center',
        };
        const second: BarCandidate = {
            box: { x: 60, y: 60, width: 20, height: 10 },
            region: bounds,
            anchor: anchorOf(70, 65),
            placement: 'outside-end',
        };
        const { placed } = place([first, second]);
        expect(placed).toHaveLength(1);
        expect(placed[0].candidate).toBe(first);
        expect(placed[0].x).toBeCloseTo(10);
        expect(placed[0].y).toBeCloseTo(10);
    });

    it('skips a candidate that overflows its own region and takes the next that fits', () => {
        const tooWide: BarCandidate = {
            box: { x: 10, y: 10, width: 100, height: 10 },
            region: { x: 0, y: 0, width: 40, height: 200 },
            anchor: anchorOf(60, 15),
            placement: 'inside-center',
        };
        const fits: BarCandidate = {
            box: { x: 10, y: 40, width: 20, height: 10 },
            region: bounds,
            anchor: anchorOf(20, 45),
            placement: 'outside-end',
        };
        const { placed } = place([tooWide, fits]);
        expect(placed[0].candidate).toBe(fits);
    });

    it('skips a candidate an obstacle overlaps and takes the next clear one', () => {
        const blocked: BarCandidate = {
            box: { x: 10, y: 10, width: 20, height: 10 },
            region: bounds,
            anchor: anchorOf(20, 15),
            placement: 'inside-center',
        };
        const clear: BarCandidate = {
            box: { x: 100, y: 100, width: 20, height: 10 },
            region: bounds,
            anchor: anchorOf(110, 105),
            placement: 'outside-end',
        };
        // Bar labels avoid other labels only, so the obstacle must be a `label` to block them.
        const obstacle: LabelObstacle = { kind: 'rect', box: { x: 5, y: 5, width: 30, height: 20 }, category: 'label' };
        const { placed } = place([blocked, clear], [obstacle]);
        expect(placed[0].candidate).toBe(clear);
    });

    it('keeps the least region-overflowing candidate when none fits (neverDrop)', () => {
        const bigOverflow: BarCandidate = {
            box: { x: 0, y: 0, width: 100, height: 10 },
            region: { x: 0, y: 0, width: 20, height: 200 },
            anchor: anchorOf(50, 5),
            placement: 'inside-center',
        };
        const smallOverflow: BarCandidate = {
            box: { x: 0, y: 0, width: 30, height: 10 },
            region: { x: 0, y: 0, width: 20, height: 200 },
            anchor: anchorOf(15, 5),
            placement: 'outside-end',
        };
        const { placed } = place([bigOverflow, smallOverflow]);
        expect(placed).toHaveLength(1);
        expect(placed[0].candidate).toBe(smallOverflow);
    });

    it('ranks a fallback spilling out of its visibleRegion below one that only overflows its region (neverDrop)', () => {
        const visibleRegion = { x: 0, y: 0, width: 200, height: 200 };
        const clipped: BarCandidate = {
            box: { x: 190, y: 0, width: 30, height: 10 },
            region: { x: 190, y: 0, width: 25, height: 10 },
            visibleRegion,
            anchor: anchorOf(205, 5),
            placement: 'outside-end',
        };
        const overflowing: BarCandidate = {
            box: { x: 0, y: 0, width: 100, height: 10 },
            region: { x: 0, y: 0, width: 20, height: 200 },
            visibleRegion,
            anchor: anchorOf(50, 5),
            placement: 'inside-center',
        };
        const { placed } = place([clipped, overflowing]);
        expect(placed).toHaveLength(1);
        expect(placed[0].candidate).toBe(overflowing);
    });

    it('never blocks a label with a placed label of the same labelGroup', () => {
        const stacked = (id: string, y: number, labelGroup?: string): PointLabelDatum => {
            const box = { x: 50, y, width: 40, height: 20 };
            return {
                point: { x: 70, y: y + 10, size: 0 },
                label: { text: id, width: box.width, height: box.height },
                anchor: undefined,
                placement: undefined,
                alwaysShow: false,
                avoid: { marker: true, label: true, shape: false, seriesArea: true },
                threshold: 10,
                labelGroup,
                positionedCandidates: [{ box, region: bounds, flushToRegion: false, size: box }],
            };
        };
        const placeStack = (labelGroup?: string) =>
            placeLabels(
                new Map([['s', seriesLabels([stacked('a', 50, labelGroup), stacked('b', 75, labelGroup)])]]),
                bounds,
                5
            ).get('s')!;

        expect(placeStack()).toHaveLength(1);
        expect(placeStack('stack')).toHaveLength(2);
    });

    it('keeps the least buried candidate when every one fits its region but collides (neverDrop)', () => {
        const buried: BarCandidate = {
            box: { x: 10, y: 10, width: 20, height: 10 },
            region: bounds,
            anchor: anchorOf(20, 15),
            placement: 'inside-center',
        };
        const grazed: BarCandidate = {
            box: { x: 100, y: 100, width: 20, height: 10 },
            region: bounds,
            anchor: anchorOf(110, 105),
            placement: 'outside-end',
        };
        const obstacles: LabelObstacle[] = [
            { kind: 'rect', box: { x: 5, y: 5, width: 30, height: 20 }, category: 'label' },
            { kind: 'rect', box: { x: 118, y: 108, width: 10, height: 10 }, category: 'label' },
        ];
        const { placed } = place([buried, grazed], obstacles);
        expect(placed).toHaveLength(1);
        expect(placed[0].candidate).toBe(grazed);
    });

    it('slides a region-bound candidate flush and records the offset; a region-less one floats', () => {
        const inside: BarCandidate = {
            box: { x: -10, y: 50, width: 20, height: 10 },
            region: bounds,
            anchor: anchorOf(0, 55),
            placement: 'inside-center',
        };
        const insideResult = place([inside]);
        expect(insideResult.placed[0].offsetX).toBeCloseTo(10);
        expect(insideResult.placed[0].x).toBeCloseTo(0);

        const outside: BarCandidate = {
            box: { x: -10, y: 50, width: 20, height: 10 },
            anchor: anchorOf(0, 55),
            placement: 'outside-end',
        };
        const outsideResult = place([outside]);
        expect(outsideResult.placed[0].offsetX).toBe(0);
        expect(outsideResult.placed[0].x).toBeCloseTo(-10);
    });

    it('reports the chosen candidate identity and its rotation in degrees', () => {
        const rotated: BarCandidate = {
            box: { x: 10, y: 10, width: 10, height: 20 },
            region: bounds,
            rotation: 90,
            anchor: anchorOf(15, 20),
            placement: 'inside-center',
        };
        const { placed } = place([rotated]);
        expect(placed[0].candidate).toBe(rotated);
        expect(placed[0].rotation).toBe(90);
    });

    it('writes the chosen candidate anchor, placement and rotation (radians) back to the target', () => {
        const chosen: BarCandidate = {
            box: { x: 10, y: 10, width: 20, height: 10 },
            region: bounds,
            rotation: 90,
            anchor: { x: 25, y: 40, textAlign: 'left', textBaseline: 'top' },
            placement: 'outside-end',
        };
        const { placed, target } = place([chosen]);
        applyBarLabelOrientation(placed);
        expect(target.rotation).toBeCloseTo(Math.PI / 2);
        expect(target).toMatchObject({
            x: 25,
            y: 40,
            textAlign: 'left',
            textBaseline: 'top',
            placement: 'outside-end',
        });
    });

    describe('neighbouring-bar collision', () => {
        it('falls through a candidate that lands on a neighbouring bar in another column', () => {
            const ownBar = { x: 40, y: 60, width: 30, height: 80 };
            const neighbourBar = { x: 120, y: 60, width: 30, height: 80 };
            const beside: BarCandidate = {
                box: { x: 118, y: 90, width: 28, height: 16 }, // sits on the neighbour bar
                region: bounds,
                anchor: anchorOf(132, 98),
                placement: 'beside-after-center',
            };
            const inside: BarCandidate = {
                box: { x: 42, y: 90, width: 26, height: 16 }, // inside the own bar
                region: bounds,
                anchor: anchorOf(55, 98),
                placement: 'inside-center',
            };
            const { placed } = place([beside, inside], [shapeRect(ownBar), shapeRect(neighbourBar)], ownBar);
            expect(placed[0].candidate).toBe(inside);
        });

        it('never collides with its own bar or an identical stacked sibling', () => {
            const ownColumn = { x: 40, y: 40, width: 30, height: 120 };
            // A same-sign stacked sibling shares the identical full-column obstacle box.
            const sibling = { ...ownColumn };
            const insideOwn: BarCandidate = {
                box: { x: 44, y: 80, width: 22, height: 16 },
                region: bounds,
                anchor: anchorOf(55, 88),
                placement: 'inside-center',
            };
            const elsewhere: BarCandidate = {
                box: { x: 120, y: 80, width: 22, height: 16 },
                region: bounds,
                anchor: anchorOf(131, 88),
                placement: 'outside-end',
            };
            const { placed } = place([insideOwn, elsewhere], [shapeRect(ownColumn), shapeRect(sibling)], ownColumn);
            expect(placed[0].candidate).toBe(insideOwn);
        });

        it('excludes a grouped:false behind-bar overlapping its own bar (geometric, not exact match)', () => {
            const frontBar = { x: 40, y: 40, width: 30, height: 120 };
            // grouped:false draws a different series in the same band: overlapping in area but a
            // different height, so exact box-value matching would miss it.
            const behindBar = { x: 40, y: 70, width: 30, height: 90 };
            const insideFront: BarCandidate = {
                box: { x: 44, y: 100, width: 22, height: 16 },
                region: bounds,
                anchor: anchorOf(55, 108),
                placement: 'inside-center',
            };
            const elsewhere: BarCandidate = {
                box: { x: 120, y: 100, width: 22, height: 16 },
                region: bounds,
                anchor: anchorOf(131, 108),
                placement: 'outside-end',
            };
            const { placed } = place([insideFront, elsewhere], [shapeRect(frontBar), shapeRect(behindBar)], frontBar);
            expect(placed[0].candidate).toBe(insideFront);
        });

        describe('another bar overlapping its own', () => {
            const ownBar = { x: 40, y: 60, width: 30, height: 100 };
            const insideStart: BarCandidate = {
                box: { x: 44, y: 62, width: 22, height: 16 },
                region: bounds,
                anchor: anchorOf(55, 70),
                placement: 'inside-start',
            };
            const outsideEnd: BarCandidate = {
                box: { x: 44, y: 40, width: 22, height: 16 },
                region: bounds,
                anchor: anchorOf(55, 48),
                placement: 'outside-end',
            };
            // Pokes 2px out of the top of its own bar.
            const poking: BarCandidate = {
                box: { x: 44, y: 58, width: 22, height: 16 },
                region: bounds,
                anchor: anchorOf(55, 66),
                placement: 'inside-end',
            };
            // Pokes 8px out of the top of its own bar.
            const overhangingEnd: BarCandidate = {
                box: { x: 44, y: 52, width: 22, height: 16 },
                region: bounds,
                anchor: anchorOf(55, 60),
                placement: 'inside-end',
            };
            // Turned 45deg about its bar's top edge, so its turned box spans y 49..71.
            const rotatedEnd: BarCandidate = {
                box: { x: 40, y: 45, width: 30, height: 30 },
                region: bounds,
                rotation: 45,
                orientedCollision: true,
                anchor: anchorOf(55, 60),
                placement: 'inside-end',
            };
            const elsewhere: BarCandidate = {
                box: { x: 120, y: 100, width: 22, height: 16 },
                region: bounds,
                anchor: anchorOf(131, 108),
                placement: 'outside-start',
            };
            const marker: LabelObstacle = {
                kind: 'circle',
                cx: 55,
                cy: 62,
                r: 6,
                box: { x: 49, y: 56, width: 12, height: 12 },
                category: 'marker',
            };
            // A 20x10 label turned 45deg spans about 21px each way, inside this looser 30px footprint.
            const rotated: BarCandidate = {
                box: { x: 40, y: 65, width: 30, height: 30 },
                region: bounds,
                rotation: 45,
                orientedCollision: true,
                anchor: anchorOf(55, 80),
                placement: 'inside-start',
            };
            const overhanging: BarCandidate = {
                box: { x: 36, y: 62, width: 38, height: 16 },
                region: bounds,
                anchor: anchorOf(55, 70),
                placement: 'inside-start',
            };
            const shapes = { marker: true, label: true, shape: true, seriesArea: true };
            // The label's series 's' is drawn over series 'under' and under series 'over'; 'unranked' has no rank.
            const paintOrder = new Map([
                ['under', 0],
                ['s', 1],
                ['over', 2],
            ]);
            // The label is datum 0 of series 's'; another datum's bar is owned by datum 1.
            const other = (box: BoxBounds, entityIndex = 1, sourceId = 's', stackId?: number): LabelObstacle => ({
                kind: 'rect',
                box,
                category: 'shape',
                sourceId,
                entityIndex,
                stackId,
            });
            const under = (box: BoxBounds, entityIndex = 1) => other(box, entityIndex, 'under');
            const over = (box: BoxBounds, entityIndex = 1) => other(box, entityIndex, 'over');
            const shorter = { x: 40, y: 70, width: 30, height: 90 };
            const containing = { x: 38, y: 55, width: 34, height: 30 };
            const neighbour = { x: 72, y: 60, width: 30, height: 100 };

            it.each<
                [
                    string,
                    BarCandidate,
                    LabelObstacle,
                    Partial<typeof shapes>,
                    number,
                    BoxBounds | undefined,
                    BarCandidate,
                ]
            >([
                [
                    'stays on its bar across the end of a bar drawn under it',
                    insideStart,
                    under(shorter),
                    {},
                    0,
                    undefined,
                    insideStart,
                ],
                [
                    'stays on its bar wholly inside a bar drawn under it',
                    insideStart,
                    under(containing),
                    {},
                    0,
                    undefined,
                    insideStart,
                ],
                [
                    'stays on its bar across the end of a bar drawn under it with the same datum index',
                    insideStart,
                    under(shorter, 0),
                    {},
                    0,
                    undefined,
                    insideStart,
                ],
                [
                    'stays on its drawn bar when its own box is inset from it, as a heatmap cell gives',
                    insideStart,
                    under(shorter),
                    {},
                    0,
                    { x: 43, y: 63, width: 24, height: 94 },
                    insideStart,
                ],
                [
                    'falls through off its bar across the end of a taller bar drawn under it',
                    outsideEnd,
                    under({ x: 40, y: 50, width: 30, height: 110 }),
                    {},
                    0,
                    undefined,
                    elsewhere,
                ],
                [
                    'falls through off its bar wholly inside a taller bar drawn under it',
                    outsideEnd,
                    under({ x: 40, y: 30, width: 30, height: 130 }),
                    {},
                    0,
                    undefined,
                    elsewhere,
                ],
                [
                    'falls through across the end of a bar drawn over its own',
                    insideStart,
                    over(shorter),
                    {},
                    0,
                    undefined,
                    elsewhere,
                ],
                [
                    'falls through wholly inside a bar drawn over its own',
                    insideStart,
                    over(containing),
                    {},
                    0,
                    undefined,
                    elsewhere,
                ],
                [
                    'falls through across a bar drawn over its own with the same datum index',
                    insideStart,
                    over(shorter, 0),
                    {},
                    0,
                    undefined,
                    elsewhere,
                ],
                [
                    'falls through wholly inside a bar of a series without a paint rank',
                    insideStart,
                    other(containing, 1, 'unranked'),
                    {},
                    0,
                    undefined,
                    elsewhere,
                ],
                [
                    'falls through across the side of a neighbouring bar of its own series',
                    insideStart,
                    other({ x: 60, y: 30, width: 30, height: 130 }),
                    {},
                    0,
                    undefined,
                    elsewhere,
                ],
                [
                    'stays across a bar drawn over its own when allowed to overlap shapes',
                    insideStart,
                    over(shorter),
                    { shape: false },
                    0,
                    undefined,
                    insideStart,
                ],
                [
                    'stays poking out of its bar within a negative threshold, across a taller bar drawn under it',
                    poking,
                    under({ x: 40, y: 50, width: 30, height: 110 }),
                    {},
                    -3,
                    undefined,
                    poking,
                ],
                [
                    'falls through poking out of its bar beyond a negative threshold, across a taller bar drawn under it',
                    poking,
                    under({ x: 40, y: 50, width: 30, height: 110 }),
                    {},
                    -1,
                    undefined,
                    elsewhere,
                ],
                [
                    'stays off its bar where it overlaps a bar drawn under it only on its own bar',
                    overhangingEnd,
                    under({ x: 40, y: 66, width: 30, height: 94 }),
                    {},
                    0,
                    undefined,
                    overhangingEnd,
                ],
                [
                    'falls through off its bar where it overlaps a bar drawn under it beyond its own bar',
                    overhangingEnd,
                    under({ x: 40, y: 56, width: 30, height: 104 }),
                    {},
                    0,
                    undefined,
                    elsewhere,
                ],
                [
                    'stays rotated off its bar where its turned box overlaps a bar drawn under it only on its own bar',
                    rotatedEnd,
                    under({ x: 40, y: 66, width: 30, height: 94 }),
                    {},
                    0,
                    undefined,
                    rotatedEnd,
                ],
                [
                    'falls through rotated where its turned box overlaps a bar drawn under it beyond its own bar',
                    rotatedEnd,
                    under({ x: 40, y: 55, width: 30, height: 105 }),
                    {},
                    0,
                    undefined,
                    elsewhere,
                ],
                [
                    'stays rotated on its bar when the edge of a bar drawn under it crosses its turned box',
                    rotated,
                    under({ x: 40, y: 75, width: 30, height: 85 }),
                    {},
                    0,
                    undefined,
                    rotated,
                ],
                [
                    'falls through rotated when its turned box lies wholly inside a bar drawn over its own',
                    rotated,
                    over({ x: 40, y: 68, width: 30, height: 92 }),
                    {},
                    0,
                    undefined,
                    elsewhere,
                ],
                [
                    'stays across the end of a bar without an owner',
                    insideStart,
                    shapeRect(shorter),
                    {},
                    0,
                    undefined,
                    insideStart,
                ],
                ['stays across a marker overlapping its own bar', insideStart, marker, {}, 0, undefined, insideStart],
                // Stacked siblings share or nest within the column, and aggregated buckets of one series overlap.
                [
                    'stays on its stacked column when it overhangs it and a sibling series shares the column box',
                    overhanging,
                    other({ ...ownBar }, 0, 'over', 0),
                    {},
                    0,
                    undefined,
                    overhanging,
                ],
                [
                    'stays across the end of a sibling drawn over it in its stack',
                    insideStart,
                    other(shorter, 7, 'over', 0),
                    {},
                    0,
                    undefined,
                    insideStart,
                ],
                [
                    'stays across the side of a neighbouring bucket of its own stacked series',
                    insideStart,
                    other({ x: 60, y: 30, width: 30, height: 130 }, 1, 's', 0),
                    {},
                    0,
                    undefined,
                    insideStart,
                ],
                [
                    'falls through across the end of a bar drawn under it in another stack, off its bar',
                    outsideEnd,
                    other({ x: 40, y: 50, width: 30, height: 110 }, 7, 'under', 1),
                    {},
                    0,
                    undefined,
                    elsewhere,
                ],
                // The neighbouring bar sits 6px clear of the label, inside a threshold of 8.
                [
                    'stays rotated wholly inside its bar within the threshold of a neighbouring bar',
                    rotated,
                    other(neighbour),
                    {},
                    8,
                    undefined,
                    rotated,
                ],
                [
                    'stays wholly inside its bar within the threshold of the next sibling in its stack',
                    insideStart,
                    other({ x: 40, y: 20, width: 30, height: 40 }, 0, 'over', 0),
                    {},
                    8,
                    undefined,
                    insideStart,
                ],
                [
                    'falls through rotated poking out of its bar within the threshold of a neighbouring bar',
                    rotatedEnd,
                    other(neighbour),
                    {},
                    8,
                    undefined,
                    elsewhere,
                ],
                [
                    'falls through poking out of its bar within the threshold of a neighbouring bar',
                    poking,
                    other(neighbour),
                    {},
                    8,
                    undefined,
                    elsewhere,
                ],
            ])('%s', (_, candidate, foreign, avoid, threshold, ownBox, expected) => {
                // The label and its own bar sit in stack 0.
                const { placed } = place(
                    [candidate, elsewhere],
                    [other(ownBar, 0, 's', 0), foreign],
                    ownBox ?? ownBar,
                    true,
                    { ...shapes, ...avoid },
                    threshold,
                    0,
                    paintOrder
                );
                expect(placed[0].candidate).toBe(expected);
            });

            // Whichever of two bars of one series is drawn on top, only crossing the other's edge blocks the label.
            it.each([
                ['falls through across the end of another bar of its own series', insideStart, shorter, elsewhere],
                ['stays on its bar wholly inside another bar of its own series', insideStart, containing, insideStart],
                [
                    'falls through wholly inside another bar of its own series, off its bar',
                    outsideEnd,
                    { x: 38, y: 30, width: 34, height: 40 },
                    elsewhere,
                ],
            ])('%s', (_, candidate, otherBar, expected) => {
                const { placed } = place(
                    [candidate, elsewhere],
                    [other(ownBar, 0), other(otherBar, 1)],
                    ownBar,
                    true,
                    shapes,
                    0,
                    undefined,
                    paintOrder
                );
                expect(placed[0].candidate).toBe(expected);
            });

            it.each([
                ['the same box', ownBar],
                ['a box padded inside it, as a heatmap cell gives', { x: 43, y: 63, width: 24, height: 94 }],
            ])('stays on its own bar when it overhangs it, with an own box of %s', (_, ownBox) => {
                const { placed } = place([overhanging, elsewhere], [other({ ...ownBar }, 0)], ownBox);
                expect(placed[0].candidate).toBe(overhanging);
            });

            it.each([
                { drawn: 'under', rotation: -90 },
                { drawn: 'over', rotation: undefined },
            ])(
                'turns an orientation-path label with an inset own box by a bar drawn $drawn its own',
                ({ drawn, rotation }) => {
                    const anchor: OrientationAnchor = { x: 55, y: 80, textAlign: 'center', textBaseline: 'middle' };
                    const region = { x: 40, y: 64, width: 30, height: 92 };
                    const datum = buildBarLabelDatum(
                        anchor,
                        'label',
                        26,
                        10,
                        ['vertical', 'horizontal'],
                        region,
                        shapes,
                        0,
                        { rotation: 0 },
                        undefined,
                        0
                    );
                    // Its top edge crosses the vertical box (y 67..93) but not the horizontal one (y 75..85).
                    const obstacles = [other(ownBar, 0), other({ x: 40, y: 88, width: 30, height: 72 }, 1, drawn)];

                    const [label] = placeLabels(
                        new Map([['s', seriesLabels([datum])]]),
                        bounds,
                        5,
                        obstacles,
                        paintOrder
                    ).get('s')!;

                    expect(label.rotation).toBe(rotation);
                }
            );
        });
    });

    describe('error bar collision', () => {
        const ownBar = { x: 40, y: 40, width: 30, height: 120 };
        const whisker: LabelObstacle = {
            kind: 'rect',
            box: { x: 54, y: 20, width: 2, height: 160 },
            category: 'errorBar',
        };
        const insideOwn: BarCandidate = {
            box: { x: 44, y: 100, width: 22, height: 16 },
            region: bounds,
            anchor: anchorOf(55, 108),
            placement: 'inside-center',
        };
        const elsewhere: BarCandidate = {
            box: { x: 120, y: 100, width: 22, height: 16 },
            region: bounds,
            anchor: anchorOf(131, 108),
            placement: 'outside-end',
        };

        it.each([
            ['avoids a whisker crossing its own bar by default', {}, elsewhere],
            ['avoids the whisker when allowed to overlap shapes', { shape: false }, elsewhere],
            ['overlaps the whisker when allowed to overlap error bars', { errorBar: false }, insideOwn],
        ])('%s', (_, avoid, expected) => {
            const { placed } = place([insideOwn, elsewhere], [shapeRect(ownBar), whisker], ownBar, true, {
                marker: true,
                label: true,
                shape: true,
                seriesArea: true,
                ...avoid,
            });
            expect(placed[0].candidate).toBe(expected);
        });
    });

    describe('hideable (alwaysShow: false)', () => {
        // Wider than its region on the cross axis, so no amount of sliding can contain the padded box.
        const overflowingCandidate = (): BarCandidate => ({
            box: { x: 180, y: 90, width: 40, height: 16 },
            region: { x: 180, y: 80, width: 30, height: 40 },
            anchor: anchorOf(200, 98),
            placement: 'inside-center',
        });

        it('drops a sole candidate whose box overflows its region', () => {
            const { placed } = place([overflowingCandidate()], [], { x: 0, y: 0, width: 0, height: 0 }, false);
            expect(placed).toHaveLength(0);
        });

        it('keeps that same overflowing candidate when not hideable (least overflow)', () => {
            const overflowing = overflowingCandidate();
            const { placed } = place([overflowing]);
            expect(placed).toHaveLength(1);
            expect(placed[0].candidate).toBe(overflowing);
        });

        it('drops a sole candidate landing on a neighbouring bar', () => {
            const ownBar = { x: 40, y: 60, width: 30, height: 80 };
            const neighbourBar = { x: 120, y: 60, width: 30, height: 80 };
            const beside: BarCandidate = {
                box: { x: 118, y: 90, width: 28, height: 16 }, // sits on the neighbour bar
                region: bounds,
                anchor: anchorOf(132, 98),
                placement: 'beside-after-center',
            };
            const { placed } = place([beside], [shapeRect(ownBar), shapeRect(neighbourBar)], ownBar, false);
            expect(placed).toHaveLength(0);
        });

        it('keeps a sole candidate over its own bar (own-box exclusion)', () => {
            const ownBar = { x: 40, y: 60, width: 30, height: 80 };
            const inside: BarCandidate = {
                box: { x: 42, y: 90, width: 26, height: 16 }, // inside the own bar
                region: bounds,
                anchor: anchorOf(55, 98),
                placement: 'inside-center',
            };
            const { placed } = place([inside], [shapeRect(ownBar)], ownBar, false);
            expect(placed).toHaveLength(1);
            expect(placed[0].candidate).toBe(inside);
        });
    });
});

describe('placeLabels sole positioned candidate', () => {
    const bounds: BoxBounds = { x: 0, y: 0, width: 200, height: 200 };
    const fixedBox: BoxBounds = { x: 40, y: 40, width: 20, height: 10 };

    const fixedLabel = (obstacle?: boolean): PointLabelDatum => ({
        point: { x: 0, y: 0, size: 0 },
        label: { text: 'fixed', width: 20, height: 10 },
        anchor: undefined,
        placement: undefined,
        neverDrop: true,
        obstacle,
        positionedCandidates: [{ box: fixedBox }],
    });

    // Droppable, so it queries the index: its first candidate sits on the fixed label, its second is clear.
    const movableLabel = (): PointLabelDatum => ({
        point: { x: 0, y: 0, size: 0 },
        label: { text: 'movable', width: 20, height: 10 },
        anchor: undefined,
        placement: undefined,
        positionedCandidates: [{ box: { ...fixedBox } }, { box: { x: 120, y: 120, width: 20, height: 10 } }],
    });

    it('keeps its own box through an obstacle without gathering obstacles', () => {
        const gather = vi.fn((): LabelObstacle[] => [{ kind: 'rect', category: 'shape', box: bounds }]);
        const placed = placeLabels(new Map([['fixed', seriesLabels([fixedLabel()])]]), bounds, 5, gather).get('fixed');

        expect(gather).not.toHaveBeenCalled();
        expect(placed).toHaveLength(1);
        expect(placed![0]).toMatchObject({ x: fixedBox.x, y: fixedBox.y, width: 20, height: 10 });
    });

    it('is avoided by later labels unless it opts out of being an obstacle', () => {
        const place = (obstacle?: boolean) =>
            placeLabels(
                new Map([
                    ['fixed', seriesLabels([fixedLabel(obstacle)])],
                    ['movable', seriesLabels([movableLabel()], { alwaysShow: false })],
                ]),
                bounds,
                5
            ).get('movable')![0];

        expect(place()).toMatchObject({ x: 120, y: 120 });
        expect(place(false)).toMatchObject({ x: fixedBox.x, y: fixedBox.y });
    });

    it('keeps an unbounded box that the shared bounds do not contain', () => {
        const place = (unbounded?: boolean) => {
            const label: PointLabelDatum = {
                ...movableLabel(),
                positionedCandidates: [{ box: { x: 190, y: -5, width: 20, height: 10 }, unbounded }],
            };
            return placeLabels(new Map([['s', seriesLabels([label], { alwaysShow: false })]]), bounds, 5).get('s');
        };

        expect(place()).toEqual([]);
        expect(place(true)).toMatchObject([{ x: 190, y: -5 }]);
    });

    it.each([
        { edge: 'near', axis: 'y', min: 243.79875896039962, extent: 13.798828125, size: 13.798828125 },
        { edge: 'near', axis: 'x', min: 0.1, extent: 7.7, size: 7.7 },
        { edge: 'far', axis: 'x', min: 321.8701364108688, extent: 78.55700019214163, size: 22.206326980634202 },
        { edge: 'far', axis: 'y', min: -17.3, extent: 7.7, size: 7.6999923 },
    ])(
        'flushes a droppable box inside its region where rounding would push it past the $edge edge ($axis)',
        ({ axis, min, extent, size }) => {
            const wideBounds: BoxBounds = { x: -50, y: -50, width: 500, height: 500 };
            const region =
                axis === 'x'
                    ? { x: min, y: 0, width: extent, height: 20 }
                    : { x: 0, y: min, width: 20, height: extent };
            const contained = [min - extent, min + extent].map((offer) => {
                const box =
                    axis === 'x'
                        ? { x: offer, y: 5, width: size, height: 10 }
                        : { x: 5, y: offer, width: 10, height: size };
                const label: PointLabelDatum = { ...movableLabel(), positionedCandidates: [{ box, region }] };
                const placed = placeLabels(
                    new Map([['s', seriesLabels([label], { alwaysShow: false })]]),
                    wideBounds,
                    5
                );
                const [placedLabel] = placed.get('s') ?? [];
                return placedLabel != null && boxContains(region, placedLabel.x, placedLabel.y, box.width, box.height);
            });

            expect(contained).toEqual([true, true]);
        }
    );
});

describe('placeLabels rotated labels', () => {
    const bounds: BoxBounds = { x: 0, y: 0, width: 200, height: 200 };
    const FONT = { fontSize: 12, fontFamily: 'sans-serif' };
    const padding = { top: 0, right: 0, bottom: 0, left: 0 };
    const unbounded = new PolygonOutline().set([
        [
            [-1000, -1000],
            [1000, -1000],
            [1000, 1000],
            [-1000, 1000],
        ],
    ]);

    /** A 50×20 'WWWWW' label rotated 45° about `(cx, cy)`, fitted inside `outline` when one is given. */
    const rotatedLabel = (
        cx: number,
        cy: number,
        outline?: ItemOutline,
        orientedCollision?: boolean
    ): PointLabelDatum => {
        const footprint = (50 + 20) * Math.SQRT1_2;
        return {
            point: { x: cx, y: cy, size: 0 },
            label: { text: 'WWWWW', width: 50, height: 20 },
            fit: { text: 'WWWWW', policy: { overflowStrategy: 'ellipsis' }, font: FONT },
            anchor: undefined,
            placement: undefined,
            positionedCandidates: [
                {
                    box: { x: cx - footprint / 2, y: cy - footprint / 2, width: footprint, height: footprint },
                    rotation: 45,
                    orientedCollision,
                    fitTo: { outline, anchor: { x: cx, y: cy, textAlign: 'center', textBaseline: 'middle' }, padding },
                },
            ],
        };
    };

    // Side by side across their 20px height, 24px apart: the rotated boxes clear, their footprints overlap.
    const place = (outline?: ItemOutline, orientedCollision?: boolean) =>
        placeLabels(
            new Map([
                ['a', seriesLabels([rotatedLabel(100, 100, outline, orientedCollision)])],
                [
                    'b',
                    seriesLabels(
                        [rotatedLabel(100 - 24 * Math.SQRT1_2, 100 + 24 * Math.SQRT1_2, outline, orientedCollision)],
                        {
                            alwaysShow: false,
                        }
                    ),
                ],
            ]),
            bounds,
            0
        ).get('b');

    it('collides by the rotated box when fitted inside an outline', () => {
        expect(place(unbounded)).toHaveLength(1);
    });

    it('collides by the rotated box when the candidate opts in', () => {
        expect(place(undefined, true)).toHaveLength(1);
    });

    it('collides by the axis-aligned footprint otherwise', () => {
        expect(place()).toHaveLength(0);
    });

    it('still collides when the rotated boxes overlap', () => {
        const placed = placeLabels(
            new Map([
                ['a', seriesLabels([rotatedLabel(100, 100, undefined, true)])],
                ['b', seriesLabels([rotatedLabel(110, 110, undefined, true)], { alwaysShow: false })],
            ]),
            bounds,
            0
        ).get('b');
        expect(placed).toHaveLength(0);
    });
});

describe('fitLabelStack in a shape', () => {
    it('finds the largest size a shape holds when it holds only a middle band of sizes', () => {
        const fit = {
            text: 'AB',
            policy: { overflowStrategy: 'ellipsis' as const, minimumFontSize: 8 },
            font: { fontSize: 16, fontFamily: 'sans-serif' },
        };
        // Line heights of about 21.7px and 23.3px: only the 13px and 14px sizes.
        const band: FitRegion = {
            spanAt: (top, bottom) => (bottom - top >= 21 && bottom - top <= 24 ? [-500, 500] : [0, 0]),
            extentAbove: Infinity,
            extentBelow: Infinity,
        };
        expect(fitLabelStack({ blocks: [{ fit }], spacing: 0 }, undefined, band)?.blocks[0]?.fontSize).toBe(14);
    });
});

describe('placeLabels outline-fitted stacks', () => {
    const bounds: BoxBounds = { x: 0, y: 0, width: 200, height: 200 };
    const padding = { top: 0, right: 0, bottom: 0, left: 0 };
    const anchor: OrientationAnchor = { x: 100, y: 100, textAlign: 'center', textBaseline: 'middle' };

    const stackDatum = (
        text: string,
        fontSize: number,
        minimumFontSize: number,
        outlines: ItemOutline[],
        neverDrop = false
    ): PointLabelDatum => {
        const fit = {
            text,
            policy: { overflowStrategy: 'ellipsis' as const, minimumFontSize },
            font: { fontSize, fontFamily: 'sans-serif' },
            fitOverflow: neverDrop ? { overflowStrategy: 'ellipsis' as const } : undefined,
        };
        return {
            point: { x: 100, y: 100, size: 0 },
            label: { text, width: 10, height: 10 },
            fit,
            stack: { blocks: [{ fit }], spacing: 0 },
            anchor: undefined,
            placement: undefined,
            neverDrop,
            positionedCandidates: outlines.map((outline) => ({
                box: { x: 95, y: 95, width: 10, height: 10 },
                fitTo: { outline, anchor, padding },
            })),
        };
    };

    const placeOne = (datum: PointLabelDatum) =>
        placeLabels(new Map([['s', seriesLabels([datum])]]), bounds, 0).get('s')!;

    it('prefers a truncated fit to an always-shown overflow from an outline with no room', () => {
        const narrow = new PolygonOutline().set([
            [
                [75, 0],
                [125, 0],
                [125, 200],
                [75, 200],
            ],
        ]);
        const datum = stackDatum('ABCDEFGHIJ', 12, 12, [narrow, new PolygonOutline()], true);
        const [placed] = placeOne(datum);
        expect(placed?.candidate).toBe(datum.positionedCandidates![0]);
    });
});

describe('placeLabels turned refit', () => {
    const font = { fontSize: 12, fontFamily: 'sans-serif' };
    const fit = { text: 'ABCDEFGHIJKLMNOP', policy: { overflowStrategy: 'ellipsis' as const }, font };
    const padding = { top: 0, right: 0, bottom: 0, left: 0 };
    const anchor: OrientationAnchor = { x: 200, y: 100, textAlign: 'center', textBaseline: 'top' };

    it.each([-90, 45])('keeps the configured box anchored edge when truncating at %d degrees', (rotation) => {
        const { width, height } = measureLabelText(fit.text, font);
        const footprint = getMinOuterRectSize(rotation, width, height);
        const box = { x: anchor.x - footprint.width / 2, y: anchor.y, ...footprint };
        const datum: PointLabelDatum = {
            point: { x: 0, y: 0, size: 0 },
            label: { text: fit.text, width, height },
            fit,
            anchor: undefined,
            placement: undefined,
            positionedCandidates: [
                { box, rotation, fitTo: { container: { width: width / 3, height }, anchor, padding } },
            ],
        };
        const bounds = { x: 0, y: 0, width: 400, height: 400 };
        const [placed] = placeLabels(new Map([['s', seriesLabels([datum])]]), bounds, 0).get('s') ?? [];

        expect(placed.text).not.toBe(fit.text);
        expect(placed.y).toBeCloseTo(box.y);
    });
});

describe('placeLabels own box', () => {
    const bounds: BoxBounds = { x: 0, y: 0, width: 200, height: 100 };
    const room: BoxBounds = { x: 0, y: 0, width: 200, height: 100 };
    const padding = { top: 0, right: 0, bottom: 0, left: 0 };
    const anchor: OrientationAnchor = { x: 100, y: 50, textAlign: 'center', textBaseline: 'middle' };
    const blockFit = (text: string, fontSize: number, minimumFontSize: number) => ({
        text,
        policy: { overflowStrategy: 'ellipsis' as const, minimumFontSize },
        font: { fontSize, fontFamily: 'sans-serif' },
    });
    // Spans the room's width from `y` down, as a label of a neighbouring item reaching into this one would.
    const intruding = (y: number, category: 'label' | 'shape' = 'label'): LabelObstacle => ({
        kind: 'rect',
        category,
        box: { x: 0, y, width: 200, height: 100 - y },
    });
    const stackDatum = (blocks: LabelStack['blocks'], spacing = 0): PointLabelDatum => ({
        point: { x: 0, y: 0, size: 0 },
        label: { text: blocks[0].fit.text, width: 10, height: 10 },
        fit: blocks[0].fit,
        stack: { blocks, spacing },
        anchor: undefined,
        placement: undefined,
        positionedCandidates: [
            { box: { x: 95, y: 45, width: 10, height: 10 }, region: room, fitTo: { container: room, anchor, padding } },
        ],
        ownBox: room,
    });
    const placeWith = (datum: PointLabelDatum, obstacle: LabelObstacle) =>
        placeLabels(new Map([['s', seriesLabels([datum])]]), bounds, 0, [obstacle]).get('s') ?? [];

    it('excuses a shape under the label but not a label reaching into its own box', () => {
        const datum = stackDatum([{ fit: blockFit('AB', 20, 20) }]);
        expect(placeWith(datum, intruding(52, 'shape'))).toHaveLength(1);
        expect(placeWith(datum, intruding(52))).toEqual([]);
    });

    it('shrinks a stack clear of a label reaching into its own box', () => {
        const datum = stackDatum([{ fit: blockFit('AB', 20, 8) }]);
        const [placed] = placeWith(datum, intruding(59));
        const fontSize = placed?.stack?.blocks[0]?.fontSize ?? 0;
        expect(fontSize).toBeGreaterThanOrEqual(8);
        expect(fontSize).toBeLessThan(20);
        expect(placed.y + placed.height).toBeLessThanOrEqual(59);
    });

    it('drops the optional block of a stack that cannot shrink clear of a label reaching into its own box', () => {
        const datum = stackDatum(
            [{ fit: blockFit('AB', 10, 10) }, { fit: blockFit('CD', 10, 10), optional: true }],
            10
        );
        const [placed] = placeWith(datum, intruding(60));
        expect(placed?.stack?.blocks[0]?.text).toBe('AB');
        expect(placed?.stack?.blocks[1]).toBeUndefined();
        expect(placed.y + placed.height).toBeLessThanOrEqual(60);
    });
});

describe('resolveLabelFit', () => {
    it('returns undefined (show) when there is no overflow strategy and no wrapping', () => {
        expect(resolveLabelFit({})).toBeUndefined();
        // A bound alone does not opt in: without truncate, hide or wrapping the full text renders.
        expect(resolveLabelFit({ maxWidth: 120 })).toBeUndefined();
        expect(resolveLabelFit({ maxWidth: 120, maxHeight: 40 })).toBeUndefined();
    });

    it('activates a fit for wrapping alone, decoupled from any overflow strategy', () => {
        expect(resolveLabelFit({ maxWidth: 120, wrapping: 'on-space' })).toEqual({
            maxWidth: 120,
            maxHeight: undefined,
            wrapping: 'on-space',
            overflowStrategy: undefined,
        });
    });

    it('resolves truncate:true to an ellipsis overflow, honouring the explicit bound', () => {
        expect(resolveLabelFit({ maxWidth: 120, wrapping: 'on-space', truncate: true })).toEqual({
            maxWidth: 120,
            maxHeight: undefined,
            wrapping: 'on-space',
            overflowStrategy: 'ellipsis',
        });
    });

    it('resolves collision avoidance without truncate to a hide overflow', () => {
        expect(resolveLabelFit({ maxWidth: 120 }, true)).toEqual({
            maxWidth: 120,
            maxHeight: undefined,
            wrapping: undefined,
            overflowStrategy: 'hide',
        });
    });

    it('lets truncate:true win over collision avoidance', () => {
        expect(resolveLabelFit({ maxWidth: 120, truncate: true }, true)?.overflowStrategy).toBe('ellipsis');
    });

    it.each([
        [true, false, 'ellipsis'],
        [true, true, 'ellipsis'],
        [false, false, undefined],
        [false, true, 'hide'],
    ] as const)('resolves truncate:%s with collision avoidance %s to %s', (truncate, hideOnOverflow, expected) => {
        const fit = resolveLabelFit({ wrapping: 'on-space', truncate }, hideOnOverflow);
        expect(fit?.overflowStrategy).toBe(expected);
    });
});

describe('resolveAlwaysLabelFit', () => {
    it.each<[string, LabelFitOptions, object]>([
        ['no fit options', {}, {}],
        ['a bound alone', { maxWidth: 120 }, { maxWidth: 120 }],
        ['wrapping', { wrapping: 'on-space' }, { wrapping: 'on-space' }],
        ['truncate', { maxWidth: 120, truncate: true }, { maxWidth: 120, overflowStrategy: 'ellipsis' }],
        ['a minimum font size', { minimumFontSize: 8 }, { minimumFontSize: 8 }],
    ])('returns a policy for %s', (_, fit, policy) => {
        expect(resolveAlwaysLabelFit(fit)).toEqual(policy);
    });

    it.each<[string, LabelFitOptions, string]>([
        ['hides an overflow', {}, 'hide'],
        ['truncates when asked to', { truncate: true }, 'ellipsis'],
    ])('with hideOnOverflow %s', (_, fit, overflowStrategy) => {
        expect(resolveAlwaysLabelFit(fit, true)).toEqual({ overflowStrategy });
    });
});

describe('sectorLabelContainer', () => {
    const anchorAt = (radius: number, angle: number) => ({ x: radius * Math.cos(angle), y: radius * Math.sin(angle) });
    const cornersOf = (anchor: Point, box: { width: number; height: number }) => {
        const hw = box.width / 2;
        const hh = box.height / 2;
        return [
            { x: anchor.x - hw, y: anchor.y - hh },
            { x: anchor.x + hw, y: anchor.y - hh },
            { x: anchor.x + hw, y: anchor.y + hh },
            { x: anchor.x - hw, y: anchor.y + hh },
        ];
    };
    const contained = (
        p: Point,
        s: { startAngle: number; endAngle: number; innerRadius: number; outerRadius: number }
    ) => {
        const r = Math.hypot(p.x, p.y);
        const a = Math.atan2(p.y, p.x);
        return (
            r >= s.innerRadius - 1e-6 && r <= s.outerRadius + 1e-6 && a >= s.startAngle - 1e-6 && a <= s.endAngle + 1e-6
        );
    };

    // The (anchor-centred) box must sit wholly inside the wedge at every orientation, so a fitted label placed
    // within it can never spill past the arc or the straight edges into a neighbouring sector.
    it.each([0, Math.PI / 6, Math.PI / 4, Math.PI / 3, Math.PI / 2 - 0.05])(
        'keeps every corner inside the wedge at mid-angle %f',
        (midAngle) => {
            const halfSpan = Math.PI / 6;
            const sector = {
                startAngle: midAngle - halfSpan,
                endAngle: midAngle + halfSpan,
                innerRadius: 40,
                outerRadius: 120,
            };
            const anchor = anchorAt(85, midAngle);
            const box = sectorLabelContainer(anchor, sector, 14);
            expect(box.width).toBeGreaterThan(0);
            expect(box.height).toBeGreaterThan(0);
            for (const corner of cornersOf(anchor, box)) {
                expect(contained(corner, sector)).toBe(true);
            }
        }
    );

    it('offers a narrower box in a thinner wedge', () => {
        // At mid-angle π/2 the label sits at the top of the circle, so the straight edges bound its width.
        const mid = Math.PI / 2;
        const anchor = anchorAt(85, mid);
        const wide = sectorLabelContainer(
            anchor,
            { startAngle: mid - Math.PI / 4, endAngle: mid + Math.PI / 4, innerRadius: 0, outerRadius: 120 },
            14
        );
        const thin = sectorLabelContainer(
            anchor,
            { startAngle: mid - Math.PI / 12, endAngle: mid + Math.PI / 12, innerRadius: 0, outerRadius: 120 },
            14
        );
        expect(thin.width).toBeLessThan(wide.width);
    });

    it('keeps every corner the radial edge inset clear of both straight edges', () => {
        const inset = 6;
        const mid = Math.PI / 2;
        const sector = {
            startAngle: mid - Math.PI / 6,
            endAngle: mid + Math.PI / 6,
            innerRadius: 40,
            outerRadius: 120,
        };
        const anchor = anchorAt(85, mid);
        const box = sectorLabelContainer(anchor, { ...sector, radialEdgeInset: inset }, 14);

        expect(box.width).toBeLessThan(sectorLabelContainer(anchor, sector, 14).width);
        for (const corner of cornersOf(anchor, box)) {
            for (const angle of [sector.startAngle, sector.endAngle]) {
                const distanceFromEdge = Math.abs(corner.x * Math.sin(angle) - corner.y * Math.cos(angle));
                expect(distanceFromEdge).toBeGreaterThanOrEqual(inset - 1e-6);
            }
        }
    });

    it('returns an empty box at the centre', () => {
        const box = sectorLabelContainer(
            { x: 0, y: 0 },
            { startAngle: 0, endAngle: Math.PI / 2, innerRadius: 0, outerRadius: 120 },
            14
        );
        expect(box).toEqual({ width: 0, height: 0 });
    });
});

// Text is refitted per candidate, so an earlier candidate's truncation cannot disqualify a later one.
// The mocked measurer makes each character 10px wide and every line 20px tall.
describe('placeLabels per-candidate fit', () => {
    const bounds: BoxBounds = { x: 0, y: 0, width: 400, height: 400 };
    const FONT = { fontSize: 12, fontFamily: 'sans-serif' };
    const TEXT = 'WWWWW';

    /** A `TEXT` label centred in `region`, cascading through `orientation`, refitted per candidate. */
    const fittedLabel = (region: BoxBounds, overrides: Partial<PointLabelDatum> = {}): PointLabelDatum => ({
        point: { x: region.x + region.width / 2, y: region.y + region.height / 2, size: 0 },
        label: { text: TEXT, width: 50, height: 20 },
        fit: { text: TEXT, policy: { overflowStrategy: 'ellipsis' }, font: FONT, boundByRegion: true },
        anchor: undefined,
        placement: undefined,
        orientation: ['horizontal', 'vertical'],
        gap: 0,
        region,
        alwaysShow: true,
        ...overrides,
    });

    const placeOne = (datum: PointLabelDatum, obstacles: LabelObstacle[] = []) =>
        placeLabels(new Map([['s', seriesLabels([datum])]]), bounds, 0, obstacles).get('s')![0];

    it('prefers a later untruncated candidate over an earlier truncated one', () => {
        // 34px of width truncates the horizontal candidate to 'WW…'; rotated, the label measures against
        // the region's 200px height instead and holds the whole text.
        const placed = placeOne(fittedLabel({ x: 0, y: 0, width: 34, height: 200 }));
        expect(placed.text).toBe(TEXT);
        expect(placed.rotation).toBe(-90);
    });

    it('keeps the least-truncated candidate when every candidate truncates', () => {
        // Horizontal fits 34px of text ('WW…'), vertical 44px ('WWW…'); neither holds all five characters.
        const placed = placeOne(fittedLabel({ x: 0, y: 0, width: 34, height: 44 }));
        expect(placed.text).toBe('WWW…');
        expect(placed.rotation).toBe(-90);
    });

    it('resolves equally-truncated candidates in cascade order', () => {
        const placed = placeOne(fittedLabel({ x: 0, y: 0, width: 34, height: 34 }));
        expect(placed.text).toBe('WW…');
        expect(placed.rotation).toBeUndefined();
    });

    it('does not let an obstacle-blocked untruncated candidate pre-empt a clear truncated one', () => {
        // 60px of width holds the whole text horizontally, so that candidate wins outright. An obstacle over
        // its box costs it text: shrinking clear of this one leaves 'WW…', the same as rotating into the
        // 34px height does, so the horizontal candidate keeps the cascade on a tie — but only shrunk clear
        // of the obstacle, never returned overlapping it at full width.
        const region = { x: 0, y: 0, width: 60, height: 34 };
        const blocker: LabelObstacle = { kind: 'rect', box: { x: 0, y: 7, width: 20, height: 20 }, category: 'label' };
        expect(placeOne(fittedLabel(region)).rotation).toBeUndefined();

        const blocked = placeOne(fittedLabel(region), [blocker]);
        expect(blocked.text).toBe('WW…');
        expect(blocked.x).toBeGreaterThanOrEqual(20);
    });

    it.each([0, 6])('fits the whole of its own region at threshold %i', (threshold) => {
        const region = { x: 0, y: 0, width: 50, height: 20 };
        const placed = placeOne(fittedLabel(region, { ownBox: region, threshold }));
        expect(placed.text).toBe(TEXT);
        expect(placed.rotation).toBeUndefined();
    });

    it('leaves the text unfitted when the datum carries no fit descriptor', () => {
        const region = { x: 0, y: 0, width: 34, height: 200 };
        const placed = placeOne(fittedLabel(region, { fit: undefined }));
        expect(placed.text).toBe(TEXT);
        expect(placed.width).toBe(50);
        expect(placed.height).toBe(20);
    });

    it('bounds an unregioned label by the fit policy alone', () => {
        const placed = placeOne(
            fittedLabel(
                { x: 0, y: 0, width: 400, height: 400 },
                {
                    region: undefined,
                    fit: {
                        text: TEXT,
                        policy: { maxWidth: 34, overflowStrategy: 'ellipsis' },
                        font: FONT,
                        boundByRegion: true,
                    },
                }
            )
        );
        expect(placed.text).toBe('WW…');
    });

    it('drops a sole-candidate label whose fit policy hides the text', () => {
        // `overflowStrategy: 'hide'` empties the text instead of truncating it, and one placement leaves
        // nowhere else to try; rendering the unfitted text would defeat the policy.
        const placed = placeOne(
            fittedLabel(
                { x: 0, y: 0, width: 34, height: 34 },
                {
                    orientation: 'horizontal',
                    fit: { text: TEXT, policy: { overflowStrategy: 'hide' }, font: FONT, boundByRegion: true },
                }
            )
        );
        expect(placed).toBeUndefined();
    });

    describe('positioned candidates', () => {
        const target = (): BarLabelTarget => ({ rotation: 0 });
        const anchor: OrientationAnchor = { x: 50, y: 50, textAlign: 'center', textBaseline: 'middle' };
        const padding = { top: 0, right: 0, bottom: 0, left: 0 };

        /** Two candidates at the same anchor: a narrow first one and an unbounded (floating) fallback. */
        const candidates = (firstContainerWidth: number): PositionedLabelCandidate[] => [
            {
                box: { x: 25, y: 40, width: 50, height: 20 },
                region: { x: 20, y: 20, width: 60, height: 60 },
                fitTo: { container: { width: firstContainerWidth, height: 60 }, anchor, padding },
            },
            {
                box: { x: 25, y: 140, width: 50, height: 20 },
                fitTo: { anchor: { ...anchor, y: 150 }, padding },
            },
        ];

        const placePositioned = (firstContainerWidth: number) =>
            placeLabels(
                new Map([
                    [
                        's',
                        seriesLabels([
                            buildBarPositionedLabelDatum(
                                TEXT,
                                50,
                                20,
                                candidates(firstContainerWidth),
                                target(),
                                { x: 20, y: 20, width: 60, height: 60 },
                                true,
                                {},
                                0,
                                { text: TEXT, policy: { overflowStrategy: 'ellipsis' }, font: FONT }
                            ),
                        ]),
                    ],
                ]),
                bounds,
                0
            ).get('s')![0];

        it('takes the first candidate whole when its container holds the text', () => {
            const placed = placePositioned(60);
            expect(placed.text).toBe(TEXT);
            expect(placed.y).toBe(40);
        });

        it('falls through to the unbounded candidate rather than truncating into the first', () => {
            const placed = placePositioned(34);
            expect(placed.text).toBe(TEXT);
            expect(placed.y).toBe(140);
        });

        it('shrinks a floating candidate to the room a neighbouring label leaves', () => {
            // The fallback candidate offers no container, so only an obstacle can bound its text. Shrinking
            // clear of the neighbour costs it one character, where truncating into the first candidate's
            // 34px container costs two.
            const blocker: LabelObstacle = {
                kind: 'rect',
                box: { x: 70, y: 140, width: 40, height: 20 },
                category: 'label',
            };
            const placed = placeLabels(
                new Map([
                    [
                        's',
                        seriesLabels([
                            buildBarPositionedLabelDatum(
                                TEXT,
                                50,
                                20,
                                candidates(34),
                                target(),
                                { x: 20, y: 20, width: 60, height: 60 },
                                false,
                                {},
                                0,
                                { text: TEXT, policy: { overflowStrategy: 'ellipsis' }, font: FONT }
                            ),
                        ]),
                    ],
                ]),
                bounds,
                0,
                [blocker]
            ).get('s')![0];
            expect(placed.text).toBe('WWW…');
            expect(placed.width).toBe(40);
            expect(placed.y).toBe(140);
        });

        /** A one-candidate 'WW WW' label in a 60px container, with a label reaching 10px into its right. */
        const placeBlocked = (
            fitTo: Partial<CandidateFitTarget>,
            blocker: LabelObstacle = { kind: 'rect', box: { x: 65, y: 40, width: 40, height: 20 }, category: 'label' }
        ) => {
            const text = 'WW WW';
            const box = { x: 25, y: 40, width: 50, height: 20 };
            const region = { x: 0, y: 0, width: 100, height: 100 };
            // Clear of the blocker, so the label's own item does not excuse it.
            const ownBox = { x: 25, y: 40, width: 30, height: 20 };
            const candidate = {
                box,
                region,
                fitTo: { container: { width: 60, height: 60 }, anchor, padding, ...fitTo },
            };
            const policy = { wrapping: 'on-space', overflowStrategy: 'ellipsis' } as const;
            const datum = buildBarPositionedLabelDatum(text, 50, 20, [candidate], target(), ownBox, false, {}, 0, {
                text,
                policy,
                font: FONT,
            });
            return placeLabels(new Map([['s', seriesLabels([datum])]]), bounds, 0, [blocker]).get('s')![0];
        };

        it.each([
            { name: 'its container', outline: undefined, expected: { text: 'WW\nWW', height: 40 } },
            {
                name: 'its outline',
                outline: new PolygonOutline().set([
                    [
                        [20, 40],
                        [80, 40],
                        [80, 60],
                        [20, 60],
                    ],
                ]),
                expected: { text: 'WW…', height: 20 },
            },
        ])('re-fits a candidate shrinking clear of a neighbour within $name', ({ outline, expected }) => {
            expect(placeBlocked({ outline })).toMatchObject(expected);
        });

        it('keeps a boxless block wrapped to a tapering outline where each of its lines fits', () => {
            // The two lines fit the rows of the taper they sit in, though the box round both reaches past its top.
            const text = 'WW WWWW';
            const triangle = new PolygonOutline().set([
                [
                    [50, 0],
                    [100, 100],
                    [0, 100],
                ],
            ]);
            const candidate = {
                box: { x: 15, y: 40, width: 70, height: 20 },
                fitTo: { anchor, padding, outline: triangle },
            };
            const policy = { wrapping: 'on-space', overflowStrategy: 'ellipsis' } as const;
            const datum = buildBarPositionedLabelDatum(text, 70, 20, [candidate], target(), undefined, false, {}, 0, {
                text,
                policy,
                font: FONT,
            });
            const placed = placeLabels(new Map([['s', seriesLabels([datum])]]), bounds, 0).get('s')![0];
            expect(placed).toMatchObject({ text: 'WW\nWWWW', x: 30, y: 30, width: 40, height: 40 });
        });

        it.each([undefined, 30])(
            'keeps one truncated line in a container shorter than it (lineHeight %s)',
            (lineHeight) => {
                const font = { ...FONT, lineHeight };
                const container = { width: 34, height: 10 };
                const placed = placeLabels(
                    new Map([
                        [
                            's',
                            seriesLabels([
                                buildBarPositionedLabelDatum(
                                    TEXT,
                                    50,
                                    20,
                                    [
                                        {
                                            box: { x: 25, y: 45, width: 50, height: 10 },
                                            fitTo: { container, anchor, padding },
                                        },
                                    ],
                                    target(),
                                    { x: 33, y: 45, width: 34, height: 10 },
                                    true,
                                    {},
                                    0,
                                    { text: TEXT, policy: { overflowStrategy: 'ellipsis' }, font }
                                ),
                            ]),
                        ],
                    ]),
                    bounds,
                    0
                ).get('s')![0];
                expect(placed.text).toBe('WW…');
            }
        );

        // The 50px container holds the whole text exactly, so any clearance taken off it truncates.
        const ownShapeFit = { text: TEXT, policy: { overflowStrategy: 'ellipsis' as const }, font: FONT };
        it.each([
            { stacked: false, threshold: 0 },
            { stacked: false, threshold: 6 },
            { stacked: true, threshold: 0 },
            { stacked: true, threshold: 6 },
        ])('fits the whole of its own shape, stacked $stacked, threshold $threshold', ({ stacked, threshold }) => {
            const datum = buildBarPositionedLabelDatum(
                TEXT,
                50,
                20,
                [
                    {
                        box: { x: 25, y: 30, width: 50, height: 40 },
                        fitTo: { container: { width: 50, height: 40 }, anchor, padding },
                    },
                ],
                target(),
                { x: 25, y: 30, width: 50, height: 40 },
                true,
                {},
                threshold,
                ownShapeFit
            );
            const placed = placeLabels(
                new Map([
                    [
                        's',
                        seriesLabels([
                            stacked ? { ...datum, stack: { blocks: [{ fit: ownShapeFit }], spacing: 0 } } : datum,
                        ]),
                    ],
                ]),
                bounds,
                0
            ).get('s')![0];
            expect(placed.text).toBe(TEXT);
        });

        describe('nudging along the bar', () => {
            const region = { x: 20, y: 20, width: 60, height: 60 };
            const placeNudged = (obstacle: LabelObstacle) =>
                placeLabels(
                    new Map([
                        [
                            's',
                            seriesLabels([
                                buildBarPositionedLabelDatum(
                                    TEXT,
                                    50,
                                    20,
                                    [
                                        {
                                            box: { x: 25, y: 40, width: 50, height: 20 },
                                            region,
                                            slideAxis: 'y',
                                            fitTo: { container: { width: 60, height: 60 }, anchor, padding },
                                        },
                                    ],
                                    target(),
                                    region,
                                    false,
                                    {},
                                    0,
                                    { text: TEXT, policy: { overflowStrategy: 'ellipsis' }, font: FONT }
                                ),
                            ]),
                        ],
                    ]),
                    bounds,
                    0,
                    [obstacle]
                ).get('s')!;
            const obstacle = (x: number, y: number, width: number, height: number): LabelObstacle => ({
                kind: 'rect',
                box: { x, y, width, height },
                category: 'label',
            });

            it('nudges a label clear of an obstacle a few pixels along the bar', () => {
                const [placed] = placeNudged(obstacle(0, 30, 100, 13));
                expect(placed.text).toBe(TEXT);
                expect(placed.x).toBe(25);
                expect(placed.y).toBe(43);
            });

            it('hides a label that would need more than the nudge allowance', () => {
                expect(placeNudged(obstacle(0, 30, 100, 16))).toEqual([]);
            });

            it('truncates in place rather than nudging a label across the bar', () => {
                const [placed] = placeNudged(obstacle(0, 40, 27, 20));
                expect(placed.text).toBe('WWW…');
                expect(placed.x + placed.width / 2).toBe(50);
                expect(placed.y).toBe(40);
            });
        });
    });
});

describe('placeLabels obstacle-driven shrink', () => {
    const bounds: BoxBounds = { x: 0, y: 0, width: 400, height: 400 };
    const FONT = { fontSize: 12, fontFamily: 'sans-serif' };
    const TEXT = 'WWWWW';
    const POINT = { x: 200, y: 200, size: 0 };

    /** A `TEXT` label offset 10px off `POINT`, refitted per candidate, bound only by its obstacles. */
    const shrinkableLabel = (overrides: Partial<PointLabelDatum> = {}): PointLabelDatum => ({
        point: POINT,
        label: { text: TEXT, width: 50, height: 20 },
        fit: { text: TEXT, policy: { overflowStrategy: 'ellipsis' }, font: FONT, boundByRegion: true },
        anchor: undefined,
        placement: 'top',
        placements: ['top'],
        orientation: 'horizontal',
        gap: 10,
        spacing: 0,
        alwaysShow: false,
        ...overrides,
    });

    const placeOne = (datum: PointLabelDatum, obstacles: LabelObstacle[] = []) =>
        placeLabels(new Map([['s', seriesLabels([datum])]]), bounds, 0, obstacles).get('s')![0];

    // The `top` candidate box: 50x20 centred on x, sitting gap+height above the point.
    const TOP_BOX: BoxBounds = { x: 175, y: 170, width: 50, height: 20 };
    /** A label obstacle reaching `depth` px into the right of {@link TOP_BOX}. */
    const fromTheRight = (depth: number): LabelObstacle => ({
        kind: 'rect',
        box: { x: TOP_BOX.x + TOP_BOX.width - depth, y: TOP_BOX.y, width: 60, height: TOP_BOX.height },
        category: 'label',
    });

    // A `top` label is centred over its point, so it gives up the intrusion once and slides off the
    // obstacle by half of it: 10px of intrusion costs 10px of width, leaving 'WWW…'.
    it('truncates a colliding label into the room the obstacle leaves rather than hiding it', () => {
        expect(placeOne(shrinkableLabel(), [fromTheRight(10)])).toMatchObject({ text: 'WWW…', width: 40 });
    });

    // The room it gives up comes off the side the obstacle is on, so the far edge stays where it was.
    it('takes the reduction out of the side the obstacle intrudes from', () => {
        const placed = placeOne(shrinkableLabel(), [fromTheRight(10)]);
        expect(placed.x).toBe(TOP_BOX.x);
        expect(placed.x + placed.width).toBe(TOP_BOX.x + TOP_BOX.width - 10);
    });

    it('truncates rather than overlapping when the label may not be hidden', () => {
        const placed = placeOne(shrinkableLabel({ alwaysShow: true }), [fromTheRight(10)]);
        expect(placed.text).toBe('WWW…');
        expect(placed.x + placed.width).toBeLessThanOrEqual(215);
    });

    it('wraps into the room the obstacle leaves rather than dropping characters', () => {
        const text = 'WW WW';
        const placed = placeOne(
            shrinkableLabel({
                label: { text, width: 50, height: 20 },
                fit: { text, policy: { wrapping: 'on-space', overflowStrategy: 'ellipsis' }, font: FONT },
            }),
            [fromTheRight(10)]
        );
        expect(placed.text).toBe('WW\nWW');
        expect(placed.width).toBe(20);
        expect(placed.height).toBe(40);
    });

    it('wraps at a zero-width space into the room the obstacle leaves when lost text hides the label', () => {
        const text = 'WW\u200BWW';
        const placed = placeOne(
            shrinkableLabel({
                label: { text, width: 40, height: 20 },
                fit: { text, policy: { wrapping: 'on-space', overflowStrategy: 'hide' }, font: FONT },
            }),
            [fromTheRight(10)]
        );
        expect(placed).toMatchObject({ text: 'WW\nWW', width: 20, height: 40 });
    });

    it('prefers a placement that needs no shrinking at all', () => {
        const placed = placeOne(shrinkableLabel({ placements: ['top', 'bottom'] }), [fromTheRight(10)]);
        expect(placed.text).toBe(TEXT);
        expect(placed.placement).toBe('bottom');
    });

    it('prefers the colliding placement that loses the least text', () => {
        // Both candidates collide; the bottom obstacle leaves room for two more characters than the top one.
        const below = fromTheRight(10);
        const placed = placeOne(shrinkableLabel({ placements: ['top', 'bottom'] }), [
            fromTheRight(25),
            { ...below, box: { ...below.box, y: 210 } },
        ]);
        expect(placed.text).toBe('WWW…');
        expect(placed.placement).toBe('bottom');
    });

    it('does not shrink away from an obstacle on the edge the label is pinned to', () => {
        // A `left` label hangs off its right edge, so shrinking walks that edge no further from the obstacle
        // sitting against it: the reduction that would clear it is the whole label, and it hides instead.
        const placed = placeOne(shrinkableLabel({ placement: 'left', placements: ['left'] }), [
            { kind: 'rect', box: { x: 180, y: 185, width: 30, height: 30 }, category: 'label' },
        ]);
        expect(placed).toBeUndefined();
    });

    it('hides a label the obstacles leave no real character of', () => {
        // 45px of intrusion leaves 5px of the 50px box: room for the ellipsis alone, which is not a label.
        expect(placeOne(shrinkableLabel(), [fromTheRight(45)])).toBeUndefined();
    });

    // A round obstacle is cleared at the width it really has where the label sits, not at its bounding
    // box's corner: the marker's box reaches the label's whole span, its outline barely reaches it at all.
    it('measures a circular obstacle at its true width across the label, not by its box', () => {
        const cx = TOP_BOX.x + TOP_BOX.width;
        const cy = TOP_BOX.y + TOP_BOX.height + 18;
        const circle: LabelObstacle = {
            kind: 'circle',
            cx,
            cy,
            r: 20,
            box: { x: cx - 20, y: cy - 20, width: 40, height: 40 },
            category: 'marker',
        };
        // Its box intrudes 20px into the label and would leave 'WW…'; the outline reaches only 9px in,
        // because the label sits near the top of the circle where it is far narrower than its box.
        expect(placeOne(shrinkableLabel(), [circle]).text).toBe('WWW…');
    });

    it('measures a marker outline at its true width across the label, not by its box', () => {
        const cx = TOP_BOX.x + TOP_BOX.width;
        const cy = TOP_BOX.y + TOP_BOX.height + 10;
        const diamond: LabelObstacle = {
            kind: 'markerOutline',
            cx,
            cy,
            r: 20,
            outline: placeMarkerOutline(markerOutline('diamond', 40)!, cx, cy, 40),
            box: { x: cx - 20, y: cy - 20, width: 40, height: 40 },
            category: 'marker',
        };
        // Its box intrudes 20px into the label and would leave 'WW…'; the diamond is 10px wide at the label's
        // bottom edge, so it reaches only 10px in.
        expect(placeOne(shrinkableLabel(), [diamond]).text).toBe('WWW…');
    });

    it('measures an item outline at its true width across the label, not by its bounds', () => {
        // A 30px square turned 45°, as the oriented rect.
        const turn = Math.PI / 4;
        const cx = TOP_BOX.x + TOP_BOX.width + 10 - 15 * Math.cos(turn);
        const cy = TOP_BOX.y + TOP_BOX.height + 10 - 15 * Math.sin(turn);
        const diamond = new ColumnOutline().set(cx, cy, turn, turn, 30, 0, 30, 0, 30, false);
        const obstacle: LabelObstacle = { kind: 'outline', box: diamond.bounds, outline: diamond, category: 'label' };
        const byBounds: LabelObstacle = { kind: 'rect', box: diamond.bounds, category: 'label' };
        expect(placeOne(shrinkableLabel(), [byBounds]).text).toBe('WW…');
        expect(placeOne(shrinkableLabel(), [obstacle]).text).toBe('WWW…');
    });

    it('measures a custom obstacle by its own overlap test, not by its box', () => {
        const reach = TOP_BOX.x + TOP_BOX.width - 9;
        // Its box covers the whole label, which no retreat could clear; its outline reaches only 9px in.
        const wedge: LabelObstacle = {
            kind: 'custom',
            box: { x: 0, y: 0, width: 400, height: 400 },
            overlaps: (box) => box.x + box.width > reach && boxCollides(TOP_BOX, box.x, box.y, box.width, box.height),
            category: 'label',
        };
        expect(placeOne(shrinkableLabel(), [wedge]).text).toBe('WWW…');
    });

    // A label inside its own sector or column overlaps that item's outline wherever it sits, so only another
    // item's outline is in its way.
    it.each([
        { owner: 'its own item', entityIndex: 0, text: TEXT },
        { owner: 'another item', entityIndex: 1, text: undefined },
    ])('avoids an outlined shape only when it belongs to $owner', ({ entityIndex, text }) => {
        const sector: LabelObstacle = {
            kind: 'custom',
            box: { x: 0, y: 0, width: 400, height: 400 },
            overlaps: () => true,
            category: 'shape',
            sourceId: 's',
            entityIndex,
        };
        const placed = placeOne(shrinkableLabel({ avoid: { shape: true }, entityIndex: 0 }), [sector]);
        expect(placed?.text).toBe(text);
    });

    it('measures an oriented rect at its true width across the label, not by its box', () => {
        const cx = TOP_BOX.x + TOP_BOX.width + 10;
        const cy = TOP_BOX.y + TOP_BOX.height + 10;
        const halfSide = 30 / Math.SQRT2;
        const diamond: LabelObstacle = {
            kind: 'orientedRect',
            rect: { cx, cy, halfWidth: halfSide, halfHeight: halfSide, cos: Math.SQRT1_2, sin: Math.SQRT1_2 },
            box: { x: cx - 30, y: cy - 30, width: 60, height: 60 },
            category: 'label',
        };
        // Its box intrudes 20px into the label and would leave 'WW…'; the rotated square is 10px in at the
        // label's bottom edge.
        expect(placeOne(shrinkableLabel(), [diamond]).text).toBe('WWW…');
    });

    // A label clipping the edge of a shape far larger than itself must give up the overlap, not the whole
    // box: the retreat that would clear the shape's far side is no retreat the label can afford.
    it('shrinks off the near edge of an obstacle wider than the label', () => {
        const wide: LabelObstacle = {
            kind: 'rect',
            box: { x: TOP_BOX.x + TOP_BOX.width - 10, y: TOP_BOX.y, width: 400, height: TOP_BOX.height },
            category: 'shape',
        };
        const placed = placeOne(shrinkableLabel({ avoid: { shape: true } }), [wide]);
        expect(placed.text).toBe('WWW…');
        expect(placed.x + placed.width).toBeLessThanOrEqual(wide.box.x);
    });

    it('leaves a label with no fit policy overlapping its obstacle', () => {
        const placed = placeOne(shrinkableLabel({ fit: undefined, alwaysShow: true }), [fromTheRight(10)]);
        expect(placed.text).toBe(TEXT);
        expect(placed.width).toBe(50);
    });

    it('truncates an inside label into its marker rather than dropping it', () => {
        // The obstacle spans the whole `top` candidate, which no shrinking can clear: it is only as tall as
        // the room it leaves above, and clearing it sideways costs the whole label. The marker rect is left.
        const placed = placeOne(
            shrinkableLabel({
                point: { x: 200, y: 200, size: 100 },
                anchor: { x: 0.5, y: 0.5 },
                placement: 'inside',
                placements: ['inside', 'top'],
                insideSize: { width: 0.3, height: 0.3 },
            }),
            [{ kind: 'rect', box: { x: 150, y: 168, width: 100, height: 16 }, category: 'label' }]
        );
        expect(placed.placement).toBe('inside');
        expect(placed.text).toBe('WW…');
    });

    // A positive threshold is clearance the label keeps from obstacles, not room taken off its own marker,
    // so it must not narrow the inside budget — only a negative one, which widens it, reaches the text.
    it('does not spend a positive collision threshold on the inside marker budget', () => {
        const insideLabel = (overrides: Partial<PointLabelDatum> = {}) =>
            shrinkableLabel({
                point: { x: 200, y: 200, size: 100 },
                anchor: { x: 0.5, y: 0.5 },
                placement: 'inside',
                placements: ['inside'],
                insideSize: { width: 0.3, height: 0.3 },
                alwaysShow: true,
                ...overrides,
            });
        const textAt = (datum: PointLabelDatum) =>
            placeLabels(new Map([['s', seriesLabels([datum])]]), bounds, 0, []).get('s')![0].text;
        expect(textAt(insideLabel({ threshold: 6 }))).toBe(textAt(insideLabel()));
    });

    // With no `overflowStrategy` the re-fit hands back drawable text however little room is left, so
    // the reduction must stay uncapped for such a policy however narrow the glyph already is.
    it('keeps a label with no overflow strategy that an obstacle clips by more than its glyph width', () => {
        const text = 'WW WW';
        // `maxWidth` wraps this to 'WW\nWW' up front: a 20px glyph inside a 28px box.
        const preserving: PointLabelDatum = {
            point: { x: 200, y: 200, size: 1 },
            label: { text, width: 50, height: 20 },
            fit: {
                text,
                policy: { maxWidth: 30 },
                font: FONT,
                boxPadding: { top: 2, right: 4, bottom: 2, left: 4 },
                boundByRegion: false,
            },
            anchor: undefined,
            placement: 'inside',
            placements: ['inside'],
            gap: 1,
            spacing: 0,
            alwaysShow: false,
        };
        // Reaches 26px in: past the 20px glyph, but not past the box, so the retreat is affordable.
        const clipping: LabelObstacle = {
            kind: 'rect',
            box: { x: 180, y: 217, width: 33, height: 35 },
            category: 'label',
        };

        const placed = placeLabels(new Map([['s', seriesLabels([preserving])]]), bounds, 0, [clipping]).get('s')!;

        expect(placed).toHaveLength(1);
    });
});

describe('placeLabels candidate styles', () => {
    const bounds: BoxBounds = { x: 0, y: 0, width: 400, height: 400 };
    const FONT = { fontSize: 12, fontFamily: 'sans-serif' };
    const NO_PADDING: Required<PaddingOptions> = { top: 0, right: 0, bottom: 0, left: 0 };
    const PADDING: Required<PaddingOptions> = { top: 10, right: 10, bottom: 10, left: 10 };
    const TEXT = 'WW';

    /** A 20×20 `TEXT` label cascading top-then-bottom, 10px off its point, styled per candidate. */
    const styledDatum = (overrides: Partial<PointLabelDatum> = {}): PointLabelDatum => ({
        point: { x: 200, y: 200, size: 0 },
        label: { text: TEXT, width: 20, height: 20 },
        fit: { text: TEXT, policy: {}, font: FONT, boxPadding: NO_PADDING, boundByRegion: false },
        anchor: undefined,
        placement: undefined,
        placements: ['top', 'bottom'],
        gap: 10,
        ...overrides,
    });

    /** Records every candidate the engine resolved a style for, in the order it tried them. */
    function recordingResolver(style: (placement: LabelPlacement | undefined) => CandidateLabelStyle) {
        const calls: (LabelPlacement | undefined)[] = [];
        const resolve: CandidateStyleResolver = (_datum, placement) => {
            calls.push(placement);
            return style(placement);
        };
        return { calls, resolve };
    }

    const place = (
        datums: PointLabelDatum[],
        resolveCandidateStyle: CandidateStyleResolver,
        obstacles: LabelObstacle[] = []
    ) => placeLabels(new Map([['s', { datums, resolveCandidateStyle }]]), bounds, 0, obstacles).get('s')!;

    it('resolves the styles of only the candidates it needs, in cascade order', () => {
        const { calls, resolve } = recordingResolver(() => ({ font: FONT, boxPadding: NO_PADDING }));
        const placed = place([styledDatum()], resolve);
        expect(placed[0].placement).toBe('top');
        expect(calls).toEqual(['top']);
    });

    it('cascades past a placement the styled box cannot fit', () => {
        // The unstyled 20×20 box spans y 170–190 above the point and clears the obstacle; the styled box
        // is 40×40 (10px padding a side), reaches y 150 and collides, so `top` is abandoned.
        const blocker: LabelObstacle = {
            kind: 'rect',
            box: { x: 180, y: 150, width: 40, height: 10 },
            category: 'label',
        };
        const unstyled = recordingResolver(() => ({ font: FONT, boxPadding: NO_PADDING }));
        expect(place([styledDatum()], unstyled.resolve, [blocker])[0].placement).toBe('top');

        const styled = recordingResolver(() => ({ font: FONT, boxPadding: PADDING }));
        const placed = place([styledDatum()], styled.resolve, [blocker]);
        expect(placed[0].placement).toBe('bottom');
        expect(placed[0].height).toBe(40);
        expect(styled.calls).toEqual(['top', 'bottom']);
    });

    it('reserves the styled box so a later label avoids what is drawn', () => {
        // Without the styled padding the two labels' `top` boxes (y 170–190 and 185–205) already overlap,
        // so this asserts the second label is pushed to `bottom` by the first label's *drawn* footprint.
        const near = styledDatum({ point: { x: 200, y: 215, size: 0 } });
        const { resolve } = recordingResolver(() => ({ font: FONT, boxPadding: PADDING }));
        const placed = place([styledDatum(), near], resolve);
        expect(placed.map((p) => p.placement)).toEqual(['top', 'bottom']);
    });

    it('drops a label the styler disabled and leaves the space to its neighbour', () => {
        const near = styledDatum({ point: { x: 200, y: 215, size: 0 } });
        const hidden = (datum: PointLabelDatum): CandidateLabelStyle => ({
            font: FONT,
            boxPadding: NO_PADDING,
            hidden: datum !== near,
        });
        const placed = place([styledDatum(), near], hidden);
        expect(placed).toHaveLength(1);
        expect(placed[0].datum).toBe(near);
        // The dropped label reserved nothing and never entered the obstacle index, so `top` is still free.
        expect(placed[0].placement).toBe('top');
    });

    it('keeps the disabled label out of the obstacle index only when it is disabled', () => {
        const near = styledDatum({ point: { x: 200, y: 215, size: 0 } });
        const { resolve } = recordingResolver(() => ({ font: FONT, boxPadding: NO_PADDING }));
        expect(place([styledDatum(), near], resolve).map((p) => p.placement)).toEqual(['top', 'bottom']);
    });

    it('re-fits the text to the styled font', () => {
        // 'WWW' measures 30px at the configured 12px font and 60px at the styler's 24px one, so only the
        // styled label overruns the 45px bound and has to ellipsise.
        const bounded = styledDatum({
            label: { text: 'WWW', width: 30, height: 20 },
            fit: {
                text: 'WWW',
                policy: { maxWidth: 45, overflowStrategy: 'ellipsis' },
                font: FONT,
                boxPadding: NO_PADDING,
                boundByRegion: false,
            },
        });
        const unstyled = recordingResolver(() => ({ font: FONT, boxPadding: NO_PADDING }));
        expect(place([bounded], unstyled.resolve)[0].text).toBe('WWW');

        const styled = recordingResolver(() => ({ font: { ...FONT, fontSize: 24 }, boxPadding: NO_PADDING }));
        const placed = place([bounded], styled.resolve)[0];
        expect(placed.text).toBe('W…');
        expect(placed.width).toBe(40);
    });
});

describe('placeLabels collision shrink', () => {
    const bounds: BoxBounds = { x: 0, y: 0, width: 400, height: 400 };
    const FONT = { fontSize: 12, fontFamily: 'sans-serif' };
    const TEXT = 'WWWWW';
    const NO_PADDING = { top: 0, right: 0, bottom: 0, left: 0 };

    /** A `TEXT` label anchored above `x`, free to shrink to `minimumFontSize` to clear an obstacle. */
    const shrinkable = (x: number, overrides: Partial<PointLabelDatum> = {}): PointLabelDatum => ({
        point: { x, y: 200, size: 0 },
        label: { text: TEXT, width: 50, height: 20 },
        fit: {
            text: TEXT,
            policy: { minimumFontSize: 6 },
            font: FONT,
            boxPadding: NO_PADDING,
            boundByRegion: false,
        },
        anchor: undefined,
        placement: 'top',
        gap: 0,
        alwaysShow: false,
        ...overrides,
    });

    const place = (datums: PointLabelDatum[], obstacles: LabelObstacle[] = []) =>
        placeLabels(new Map([['s', seriesLabels(datums)]]), bounds, 0, obstacles).get('s')!;

    // Blocks everything left of x=180, so a 50px-wide label centred on x=200 overlaps it and a narrow
    // enough one does not.
    const leftBlocker: LabelObstacle = {
        kind: 'rect',
        box: { x: 100, y: 180, width: 80, height: 20 },
        category: 'label',
    };

    it('shrinks a colliding label to the largest size that clears its obstacle', () => {
        const [placed] = place([shrinkable(200)], [leftBlocker]);
        // 10px still measures 41.7px wide and overlaps; 9px measures 37.5px and clears.
        expect(placed.fontSize).toBe(9);
        expect(placed.width).toBeCloseTo(37.5);
        expect(placed.text).toBe(TEXT);
    });

    it('drops the label when it would still collide at minimumFontSize', () => {
        const wide: LabelObstacle = {
            kind: 'rect',
            box: { x: 100, y: 180, width: 105, height: 20 },
            category: 'label',
        };
        expect(place([shrinkable(200)], [wide])).toEqual([]);
    });

    it('does not shrink a label that places cleanly at its configured size', () => {
        const [placed] = place([shrinkable(200)]);
        expect(placed.fontSize).toBeUndefined();
        expect(placed.width).toBe(50);
    });

    it('does not shrink a label whose fit carries no minimumFontSize', () => {
        const datum = shrinkable(200, {
            fit: { text: TEXT, policy: {}, font: FONT, boxPadding: NO_PADDING, boundByRegion: false },
        });
        expect(place([datum], [leftBlocker])).toEqual([]);
    });

    it('does not shrink a label carrying no fit descriptor at all', () => {
        expect(place([shrinkable(200, { fit: undefined })], [leftBlocker])).toEqual([]);
    });

    describe('when no size clears and the label is kept', () => {
        const wide: LabelObstacle = {
            kind: 'rect',
            box: { x: 100, y: 180, width: 105, height: 20 },
            category: 'label',
        };

        it('keeps the fallback at minimumFontSize', () => {
            const [placed] = place([shrinkable(200, { alwaysShow: true })], [wide]);
            expect(placed.fontSize).toBe(6);
            expect(placed.width).toBeCloseTo(25);
            expect(placed.text).toBe(TEXT);
        });

        it('keeps the fallback at its configured size without a minimumFontSize', () => {
            const datum = shrinkable(200, {
                alwaysShow: true,
                fit: { text: TEXT, policy: {}, font: FONT, boxPadding: NO_PADDING, boundByRegion: false },
            });
            const [placed] = place([datum], [wide]);
            expect(placed.fontSize).toBeUndefined();
            expect(placed.width).toBe(50);
        });
    });

    describe('when the itemStyler resolves a larger font', () => {
        // 'WWWWW' centred on x=200 measures 100px at 24px, so it clears an obstacle ending at x=157 from 20px
        // down (83.3px wide, left edge 158.3) but not at 21px (87.5px wide, left edge 156.25).
        const blocker: LabelObstacle = {
            kind: 'rect',
            box: { x: 100, y: 180, width: 57, height: 20 },
            category: 'label',
        };
        const STYLED = { ...FONT, fontSize: 24 };
        const datum = () =>
            shrinkable(200, {
                fit: {
                    text: TEXT,
                    policy: { minimumFontSize: 8 },
                    font: FONT,
                    boxPadding: NO_PADDING,
                    boundByRegion: false,
                },
            });

        it('compass path: shrinks from the styled size to the largest that clears', () => {
            const resolveCandidateStyle: CandidateStyleResolver = () => ({ font: STYLED, boxPadding: NO_PADDING });
            const [placed] = placeLabels(new Map([['s', { datums: [datum()], resolveCandidateStyle }]]), bounds, 0, [
                blocker,
            ]).get('s')!;
            expect(placed.fontSize).toBe(20);
        });

        it('control: unblocked styled labels draw at the styled size', () => {
            const resolveCandidateStyle: CandidateStyleResolver = () => ({ font: STYLED, boxPadding: NO_PADDING });
            const [placed] = placeLabels(new Map([['s', { datums: [datum()], resolveCandidateStyle }]]), bounds, 0).get(
                's'
            )!;
            expect(placed.width).toBe(100);
        });

        it('positioned path: shrinks from the styled size to the largest that clears', () => {
            const anchor: OrientationAnchor = { x: 200, y: 190, textAlign: 'center', textBaseline: 'middle' };
            const padding = NO_PADDING;
            const d = buildBarPositionedLabelDatum(
                TEXT,
                50,
                20,
                [{ box: { x: 175, y: 180, width: 50, height: 20 }, fitTo: { anchor, padding } }],
                { rotation: 0 },
                { x: 0, y: 300, width: 10, height: 10 },
                false,
                {},
                0,
                { text: TEXT, policy: { minimumFontSize: 8 }, font: FONT, boxPadding: NO_PADDING }
            );
            const resolveCandidate: PositionedCandidateResolver = (_d, c) => ({
                ...c,
                fitTo: { ...c.fitTo!, font: STYLED },
            });
            const [placed] = placeLabels(new Map([['s', { datums: [d], resolveCandidate }]]), bounds, 0, [blocker]).get(
                's'
            )!;
            expect(placed.fontSize).toBe(20);
        });
    });

    it('blocks a later label by the shrunken box rather than the full-size one', () => {
        // The first label shrinks to 37.5px wide, so its box ends at x=218.75. A second label whose own
        // box starts at x=220 clears that, where the unshrunk 50px box (ending at x=225) would not.
        const placed = place([shrinkable(200), shrinkable(245)], [leftBlocker]);
        expect(placed).toHaveLength(2);
        expect(placed[0].fontSize).toBe(9);
        expect(placed[1].fontSize).toBeUndefined();
        expect(placed[1].x).toBeCloseTo(220);
    });
});

describe('placeLabels positioned shrink ladder', () => {
    const bounds: BoxBounds = { x: 0, y: 0, width: 400, height: 400 };
    const FONT = { fontSize: 12, fontFamily: 'sans-serif' };
    const TEXT = 'WWWWW';
    const NO_PADDING = { top: 0, right: 0, bottom: 0, left: 0 };
    const OWN_BOX: BoxBounds = { x: 0, y: 390, width: 5, height: 5 };
    // Covers every candidate's box at full size; one at x <= 85 clears only once the text is narrow enough.
    const WALL: LabelObstacle = { kind: 'rect', box: { x: 50, y: 0, width: 100, height: 300 }, category: 'label' };
    const EDGE: LabelObstacle = { kind: 'rect', box: { x: 0, y: 0, width: 85, height: 300 }, category: 'label' };

    type Container = { width: number; height: number };
    const candidate = (y: number, container?: Container, region?: BoxBounds): PositionedLabelCandidate => ({
        box: { x: 75, y: y - 10, width: 50, height: 20 },
        region,
        fitTo: {
            container,
            anchor: { x: 100, y, textAlign: 'center', textBaseline: 'middle' },
            padding: NO_PADDING,
        },
    });

    const place = (
        candidates: PositionedLabelCandidate[],
        obstacles: LabelObstacle[],
        {
            alwaysShow = false,
            resolveCandidate,
            fitText = TEXT,
            overflowStrategy = 'ellipsis',
        }: {
            alwaysShow?: boolean;
            resolveCandidate?: PositionedCandidateResolver;
            fitText?: NormalisedTextOrSegments;
            overflowStrategy?: 'ellipsis' | 'hide';
        } = {}
    ) => {
        const datum = buildBarPositionedLabelDatum(
            TEXT,
            50,
            20,
            candidates,
            { rotation: 0 },
            OWN_BOX,
            alwaysShow,
            {},
            0,
            {
                text: fitText,
                policy: { minimumFontSize: 6, overflowStrategy },
                font: FONT,
                boxPadding: NO_PADDING,
            }
        );
        const placed = placeLabels(new Map([['s', { datums: [datum], resolveCandidate }]]), bounds, 0, obstacles).get(
            's'
        )!;
        return placed.map(({ text, fontSize, x, y, width, height }) => ({ text, fontSize, x, y, width, height }));
    };

    /** The fits a ladder trial ran, as `[font size, max width]`: a trial fits with no `minimumFontSize` of its own. */
    const trialFits = () =>
        fitCalls.filter((call) => call.minimumFontSize == null).map((call) => [call.fontSize, call.maxWidth] as const);

    beforeEach(() => {
        fitCalls.length = 0;
    });

    describe('result', () => {
        // Expected values are the base ladder's output, except in the three `lineHeight` cases (this describe's
        // 'is sized from the source measured under its own candidate font, including line height' and the two
        // 'line height of a later candidate in the same font as an erased one' cases). There `styledFitSource`
        // now compares `lineHeight`, so a candidate is sized under its own line height where base reused another's.
        const AT_SEVEN = {
            text: TEXT,
            fontSize: 7,
            x: 85.41666666666667,
            y: 94.16666666666667,
            width: 29.166666666666668,
            height: 11.666666666666668,
        };
        const shared = { width: 30, height: 60 };

        it('is the largest size that clears when candidates share a container', () => {
            expect(place([candidate(100, shared), candidate(140, shared)], [EDGE])).toEqual([AT_SEVEN]);
        });

        it('is the largest size that clears when candidates have their own containers', () => {
            const placed = place(
                [candidate(100, { width: 40, height: 60 }), candidate(140, { width: 25, height: 60 })],
                [EDGE]
            );
            expect(placed).toEqual([{ text: TEXT, fontSize: 6, x: 87.5, y: 135, width: 25, height: 10 }]);
        });

        it('is the largest size that clears when candidates have no container', () => {
            expect(place([candidate(100), candidate(140)], [EDGE])).toEqual([AT_SEVEN]);
        });

        it('is the largest size that clears when a candidate carries its own font', () => {
            const resolveCandidate: PositionedCandidateResolver = (_d, c) =>
                c.box.y === 90 ? { ...c, fitTo: { ...c.fitTo!, font: { fontSize: 16, fontFamily: 'serif' } } } : c;
            const placed = place([candidate(100, shared), candidate(140, shared)], [EDGE], { resolveCandidate });
            expect(placed).toEqual([AT_SEVEN]);
        });

        it('is sized from the source measured under its own candidate font, including line height', () => {
            // Only the last candidate clears, and the fit of the first, in the same font, must not stand in for it.
            const serif = (lineHeight: number) => ({ fontSize: 12, fontFamily: 'serif', lineHeight });
            const fonts = new Map([
                [90, serif(16)],
                [130, { fontSize: 12, fontFamily: 'monospace' }],
                [170, serif(8)],
                [210, serif(16)],
            ]);
            const resolveCandidate: PositionedCandidateResolver = (_d, c) => ({
                ...c,
                fitTo: { ...c.fitTo!, font: fonts.get(c.box.y) },
            });
            const blocksFirstThree: LabelObstacle = {
                kind: 'rect',
                box: { x: 0, y: 80, width: 200, height: 120 },
                category: 'label',
            };
            const wide = { width: 40, height: 60 };
            const candidates = [100, 140, 180, 220].map((y) => candidate(y, wide));
            const placed = place(candidates, [EDGE, blocksFirstThree], { resolveCandidate });
            expect(placed).toEqual([
                {
                    text: TEXT,
                    fontSize: 7,
                    x: 85.41666666666667,
                    y: 215.33333333333334,
                    width: 29.166666666666668,
                    height: 9.333333333333334,
                },
            ]);
        });

        it('is the label at its floor when it is kept and no size clears', () => {
            const placed = place([candidate(100, shared), candidate(140, shared)], [WALL], { alwaysShow: true });
            expect(placed).toEqual([{ text: TEXT, fontSize: 6, x: 87.5, y: 95, width: 25, height: 10 }]);
        });

        it('is no label when it is hideable and no size clears', () => {
            expect(place([candidate(100, shared), candidate(140, shared)], [WALL])).toEqual([]);
        });
    });

    describe('shared fit targets', () => {
        it('fits candidates sharing a container once per trial size', () => {
            const shared = { width: 30, height: 60 };
            place([candidate(100, shared), candidate(140, shared), candidate(180, shared)], [WALL]);
            const fits = trialFits();
            expect(fits.length).toBeGreaterThan(0);
            expect(new Set(fits.map(([size]) => size)).size).toBe(fits.length);
        });

        it('fits candidates with different containers separately', () => {
            place([candidate(100, { width: 30, height: 60 }), candidate(140, { width: 31, height: 60 })], [WALL]);
            const fits = trialFits();
            expect(fits.filter(([size]) => size === 12)).toHaveLength(2);
        });

        it('fits candidates with different fonts separately', () => {
            const shared = { width: 30, height: 60 };
            const resolveCandidate: PositionedCandidateResolver = (_d, c) =>
                c.box.y === 130 ? { ...c, fitTo: { ...c.fitTo!, font: { ...FONT, fontFamily: 'serif' } } } : c;
            place([candidate(100, shared), candidate(140, shared)], [WALL], { resolveCandidate });
            expect(trialFits().filter(([size]) => size === 12)).toHaveLength(2);
        });
    });

    describe('hopeless candidates', () => {
        it('never refits a candidate whose text the configured-size fit erased', () => {
            const sliver = { width: 2, height: 60 };
            place([candidate(100, sliver), candidate(140, { width: 30, height: 60 })], [WALL]);
            const fits = trialFits();
            expect(fits.length).toBeGreaterThan(0);
            expect(fits.filter(([, maxWidth]) => maxWidth === 2)).toEqual([]);
        });

        describe('line height of a later candidate in the same font as an erased one', () => {
            const serif = (lineHeight: number) => ({ fontSize: 12, fontFamily: 'serif', lineHeight });
            const resolveCandidate: PositionedCandidateResolver = (_d, c) => ({
                ...c,
                fitTo: { ...c.fitTo!, font: serif(c.box.y === 90 ? 4 : 16) },
            });
            const erased = candidate(100, { width: 2, height: 60 });

            it('is its own when the label places at the configured size', () => {
                const viable = candidate(140, { width: 60, height: 60 });
                const alone = place([viable], [], { resolveCandidate });
                expect(place([erased, viable], [], { resolveCandidate })).toEqual(alone);
                expect(alone).toEqual([{ text: TEXT, fontSize: undefined, x: 75, y: 132, width: 50, height: 16 }]);
            });

            it('is its own when the label places on the ladder', () => {
                const viable = candidate(140, { width: 40, height: 60 });
                const alone = place([viable], [EDGE], { resolveCandidate });
                expect(place([erased, viable], [EDGE], { resolveCandidate })).toEqual(alone);
                expect(alone).toEqual([
                    {
                        text: TEXT,
                        fontSize: 7,
                        x: 85.41666666666667,
                        y: 135.33333333333334,
                        width: 29.166666666666668,
                        height: 9.333333333333334,
                    },
                ]);
            });
        });

        it('still tries a candidate whose segment holds its own minimum font size at the configured size', () => {
            // The configured-size fit holds the segment at 10px, which a 32px container cannot take; a trial fits
            // it at the trial size instead, so the first candidate places at 7px on the ladder.
            const fitText: NormalisedTextOrSegments = [{ type: 'text', text: TEXT, minimumFontSize: 10 }];
            const first = candidate(100, { width: 32, height: 60 });
            const placed = place([first, candidate(140)], [EDGE], { fitText, overflowStrategy: 'hide' });
            expect(placed).toEqual([
                {
                    text: fitText,
                    fontSize: 7,
                    x: 85.41666666666667,
                    y: 94.16666666666667,
                    width: 29.166666666666668,
                    height: 11.666666666666668,
                },
            ]);
        });

        it('still tries a candidate whose box only fits its region at a smaller size', () => {
            // 50px of text fits the container at 12px but not its 30px region; it holds from 7px (29.2px) down.
            const region = { x: 75, y: 90, width: 30, height: 20 };
            const [placed] = place([candidate(100, { width: 60, height: 60 }, region)], []);
            expect(placed.fontSize).toBe(7);
            expect(placed.text).toBe(TEXT);
        });
    });
});

// Brute-force reference for the positioned-candidate path (bar family): the engine owns only the
// generic containment/obstacle/flush/least-overflow logic there, so it can be restated directly.
// Deliberately covers the no-fit case only — a datum without `fit` skips every shrink and re-fit
// branch, leaving the candidate cascade itself as the thing under test.
// Only labels meet an own box here (callers assert no shape does), and an own box never excuses a label;
// 'another bar overlapping its own' covers shapes.
function obstacleExcludedOracle(o: LabelObstacle, d: PointLabelDatum): boolean {
    const category = o.category ?? 'shape';
    const enabled = d.avoid?.[category];
    return category === 'axisLabel' ? enabled !== true : enabled === false;
}

function clampAxisOracle(pos: number, size: number, min: number, extent: number): number {
    if (size > extent) return pos;
    let far = min + extent - size;
    while (far > min && far + size > min + extent) far = nextDownOracle(far);
    return Math.min(Math.max(pos, min), Math.max(min, far));
}

function nextDownOracle(value: number): number {
    if (value === 0) return -Number.MIN_VALUE;
    const bits = new BigInt64Array(new Float64Array([value]).buffer);
    bits[0] += value > 0 ? -1n : 1n;
    return new Float64Array(bits.buffer)[0];
}

function worstOverlapOracle(
    obstacles: readonly LabelObstacle[],
    d: PointLabelDatum,
    x: number,
    y: number,
    w: number,
    h: number
): number {
    let worst = 0;
    for (const o of obstacles) {
        if (obstacleExcludedOracle(o, d)) continue;
        const overlapWidth = Math.min(x + w, o.box.x + o.box.width) - Math.max(x, o.box.x);
        const overlapHeight = Math.min(y + h, o.box.y + o.box.height) - Math.max(y, o.box.y);
        if (overlapWidth > 0 && overlapHeight > 0) worst = Math.max(worst, overlapWidth * overlapHeight);
    }
    return worst;
}

function regionOverflowOracle(region: BoxBounds, x: number, y: number, w: number, h: number): number {
    return (
        Math.max(0, region.x - x) +
        Math.max(0, x + w - (region.x + region.width)) +
        Math.max(0, region.y - y) +
        Math.max(0, y + h - (region.y + region.height))
    );
}

function orderKeepFirstOracle(data: Map<string, SeriesLabels>): [string, SeriesLabels][] {
    const hides = (e: SeriesLabels) => e.defaults?.alwaysShow === false || e.datums.some((d) => d.alwaysShow === false);
    const entries = [...data.entries()];
    return entries.filter(([, e]) => !hides(e)).concat(entries.filter(([, e]) => hides(e)));
}

function placePositionedLabelsOracle(
    data: Map<string, SeriesLabels>,
    bounds: BoxBounds,
    externalObstacles: readonly LabelObstacle[] = []
) {
    const result = new Map<string, PlacedLabel[]>();
    const obstacles: LabelObstacle[] = [...externalObstacles];
    for (const [seriesId, entry] of orderKeepFirstOracle(data)) {
        const labels: PlacedLabel[] = [];
        if (entry.datums[0]?.label == null) continue;
        for (let index = 0, ln = entry.datums.length; index < ln; index++) {
            const d = entry.datums[index];
            if (d.label.text === '') continue;
            const { width, height } = d.label;
            let winner: { x: number; y: number } | undefined;
            let best: { x: number; y: number; tier: number; score: number } | undefined;
            const candidates = d.positionedCandidates ?? [];
            for (const c of candidates) {
                if (c.hidden === true) continue;
                const region = c.region ?? bounds;
                let { x, y } = c.box;
                const { width: cw, height: ch } = c.box;
                if (c.region != null && c.flushToRegion !== false) {
                    x = clampAxisOracle(x, cw, region.x, region.width);
                    y = clampAxisOracle(y, ch, region.y, region.height);
                }
                const contained = boxContains(region, x, y, cw, ch);
                const blocked = obstacles.some(
                    (o) => !obstacleExcludedOracle(o, d) && boxCollides(o.box, x, y, cw, ch)
                );
                if (contained && !blocked) {
                    winner = { x, y };
                    break;
                }
                if (d.neverDrop === true) {
                    // A contained candidate ranks by how buried it is, above any that overflows its region.
                    const overflow = regionOverflowOracle(region, x, y, cw, ch);
                    const colliding = overflow === 0 && candidates.length > 1;
                    const tier = colliding ? 0 : 1;
                    const score = colliding ? worstOverlapOracle(obstacles, d, x, y, cw, ch) : overflow;
                    if (best == null || tier < best.tier || (tier === best.tier && score < best.score)) {
                        best = { x, y, tier, score };
                    }
                }
            }
            const chosen = winner ?? best;
            if (chosen == null) continue;
            const placed = { index, text: d.label.text, x: chosen.x, y: chosen.y, width, height, datum: d };
            labels.push(placed);
            obstacles.push({ kind: 'rect', box: placed, category: 'label' });
        }
        result.set(seriesId, labels);
    }
    return result;
}

function makePositionedFixture(seriesCount: number, perSeries: number, bounds: BoxBounds, seed0: number) {
    let seed = seed0;
    const next = () => {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        return seed / 0x7fffffff;
    };
    const data = new Map<string, SeriesLabels>();
    for (let s = 0; s < seriesCount; s++) {
        const datums: PointLabelDatum[] = [];
        const barWidth = bounds.width / perSeries;
        for (let i = 0; i < perSeries; i++) {
            // A bar rect, its label box, and the candidates a bar series would offer around it.
            const barHeight = 20 + next() * 200;
            const ownBox: BoxBounds = {
                x: bounds.x + i * barWidth + 2,
                y: bounds.y + bounds.height - barHeight,
                width: barWidth - 4,
                height: barHeight,
            };
            const width = 20 + next() * 60;
            const height = 10 + next() * 10;
            const cx = ownBox.x + ownBox.width / 2 - width / 2;
            const candidates: PositionedLabelCandidate[] = [
                // inside-start, region-bound and flushed
                { box: { x: cx, y: ownBox.y + 2, width, height }, region: ownBox },
                // inside-center, collision boundary only
                {
                    box: { x: cx, y: ownBox.y + ownBox.height / 2 - height / 2, width, height },
                    region: ownBox,
                    flushToRegion: false,
                },
                // outside-start, unbounded
                { box: { x: cx, y: ownBox.y - height - 2, width, height } },
            ];
            if (next() < 0.25) candidates[1] = { ...candidates[1], hidden: true };
            const alwaysShow = next() < 0.5;
            datums.push(
                buildBarPositionedLabelDatum(
                    `s${s}-${i}`,
                    width,
                    height,
                    candidates,
                    {} as BarLabelTarget,
                    ownBox,
                    alwaysShow,
                    { marker: true, label: true, shape: true },
                    0
                )
            );
        }
        data.set(`series-${s}`, seriesLabels(datums));
    }
    return data;
}

describe('placeLabels (positioned candidates)', () => {
    const bounds: BoxBounds = { x: 0, y: 0, width: 600, height: 400 };

    it.each([1, 2, 3])('matches the brute-force oracle (%i series)', (seriesCount) => {
        let placedCount = 0;
        let droppedCount = 0;
        for (let seed = 1; seed <= 12; seed++) {
            const data = makePositionedFixture(seriesCount, 9, bounds, seed);
            const placed = placeLabels(data, bounds, 5);
            expect(normalise(placed)).toEqual(normalise(placePositionedLabelsOracle(data, bounds)));
            for (const [id, labels] of placed) {
                placedCount += labels.length;
                droppedCount += (data.get(id)?.datums.length ?? 0) - labels.length;
            }
        }
        // Parity is only worth asserting over a fixture that exercises both outcomes.
        expect(placedCount).toBeGreaterThan(0);
        expect(droppedCount).toBeGreaterThan(0);
    });

    it('matches the brute-force oracle with cross-series obstacles', () => {
        const obstacles: LabelObstacle[] = [
            // In the gap between the second and third bars, so it blocks labels wider than their bar but overlaps none.
            { kind: 'rect', category: 'shape', box: { x: 132, y: 0, width: 2.5, height: 400 } },
            { kind: 'rect', category: 'label', box: { x: 380, y: 60, width: 90, height: 40 } },
        ];
        let shapeBlocked = false;
        for (let seed = 1; seed <= 12; seed++) {
            const data = makePositionedFixture(2, 9, bounds, seed);
            const ownBoxesUnderShapes = [...data.values()]
                .flatMap(({ datums }) => datums.map(({ ownBox }) => ownBox!))
                .filter((own) =>
                    obstacles.some(
                        (o) => o.category === 'shape' && boxCollides(o.box, own.x, own.y, own.width, own.height)
                    )
                );
            expect(ownBoxesUnderShapes).toEqual([]);
            const placed = normalise(placeLabels(data, bounds, 5, obstacles));
            expect(placed).toEqual(normalise(placePositionedLabelsOracle(data, bounds, obstacles)));
            const withoutShape = normalise(placeLabels(data, bounds, 5, obstacles.slice(1)));
            shapeBlocked ||= JSON.stringify(placed) !== JSON.stringify(withoutShape);
        }
        expect(shapeBlocked).toBe(true);
    });
});

describe('placeLabels slot trade', () => {
    const bounds: BoxBounds = { x: 0, y: 0, width: 600, height: 400 };
    const FONT = { fontSize: 12, fontFamily: 'sans-serif' };
    const NO_PADDING: Required<PaddingOptions> = { top: 0, right: 0, bottom: 0, left: 0 };

    type Placed = { text: NormalisedTextOrSegments; x?: number; y: number; fontSize?: number };
    const solve = (
        series: Record<string, PointLabelDatum[]>,
        obstacles: LabelObstacle[] = [],
        resolve: { resolveCandidate?: PositionedCandidateResolver; resolveCandidateStyle?: CandidateStyleResolver } = {}
    ) =>
        placeLabels(
            new Map(Object.entries(series).map(([id, datums]) => [id, { datums, ...resolve }])),
            bounds,
            0,
            obstacles
        );
    const ysOf = (result: Map<string, PlacedLabel[]>): Placed[] =>
        [...result.values()].flat().map(({ text, y }) => ({ text, y }));

    describe('positioned candidates', () => {
        const avoid = { marker: true, label: true, shape: true };
        const barDatum = (
            text: string,
            ownBox: BoxBounds,
            candidates: PositionedLabelCandidate[],
            {
                neverDrop = false,
                threshold = 0,
                obstacle,
            }: { neverDrop?: boolean; threshold?: number; obstacle?: boolean } = {}
        ): PointLabelDatum => ({
            ...buildBarPositionedLabelDatum(
                text,
                30,
                16,
                candidates,
                {} as BarLabelTarget,
                ownBox,
                neverDrop,
                avoid,
                threshold
            ),
            obstacle,
        });
        // The first candidate is bound to the bar, the fallbacks to the shared bounds.
        const stacked = (ownBox: BoxBounds, ys: number[], offset = 0): PositionedLabelCandidate[] =>
            ys.map((y, i) => ({
                box: { x: 10, y: y + offset, width: 30, height: 16 },
                region: i === 0 ? ownBox : undefined,
            }));
        const heldBox = { x: 0, y: 100, width: 50, height: 160 };
        const blockedBox = { x: 0, y: 150, width: 50, height: 102 };
        const held = (ys: number[], options?: { neverDrop?: boolean }) =>
            barDatum('held', heldBox, stacked(heldBox, ys), options);
        const blocked = (ys: number[], options?: { neverDrop?: boolean; obstacle?: boolean }) =>
            barDatum('blocked', blockedBox, stacked(blockedBox, ys), options);
        const placedYs = (datums: PointLabelDatum[], obstacles?: LabelObstacle[], later: PointLabelDatum[] = []) =>
            ysOf(solve({ s: datums, later }, obstacles));
        const logResolutions =
            (calls: string[]): PositionedCandidateResolver =>
            (d, c) => {
                calls.push(`${toPlainText(d.label.text)}@${c.box.y}`);
                return c;
            };

        it.each([
            ['', 0],
            [' at fractional pixel positions', 8.083],
        ])(
            'trades with the one earlier label holding its first choice when that displaces the pair equally and uncrosses it%s',
            (_, offset) => {
                const at = (y: number): PositionedLabelCandidate => ({
                    box: { x: 10, y: y + offset, width: 30, height: 16 },
                });
                // The holder's first choice is taken by the obstacle; the pair's first choices clear each other by 4px.
                const obstacle: LabelObstacle = {
                    kind: 'rect',
                    category: 'label',
                    box: { x: 0, y: 200 + offset, width: 50, height: 8 },
                };
                const heldDatum = barDatum('held', heldBox, [at(200), at(230), at(160)]);
                const blockedDatum = barDatum('blocked', blockedBox, [at(220), at(210)]);

                expect(placedYs([heldDatum, blockedDatum], [obstacle])).toEqual([
                    { text: 'held', y: 160 + offset },
                    { text: 'blocked', y: 220 + offset },
                ]);
            }
        );

        it('keeps a pair displaced equally either way when their first choices overlap', () => {
            expect(placedYs([held([240, 262]), blocked([234, 256])])).toEqual([
                { text: 'held', y: 240 },
                { text: 'blocked', y: 256 },
            ]);
        });

        it('keeps a pair that crosses only by the extra line of a wrapped label', () => {
            const box = (cx: number, cy: number) => ({ x: cx - 15, y: cy - 10, width: 30, height: 20 });
            const obstacle: LabelObstacle = {
                kind: 'rect',
                category: 'label',
                box: { x: 0, y: 90, width: 50, height: 8 },
            };
            const heldDatum: PointLabelDatum = {
                point: { x: 25, y: 100, size: 0 },
                label: { text: 'held', width: 30, height: 20 },
                anchor: undefined,
                placement: undefined,
                positionedCandidates: [{ box: box(25, 100) }, { box: box(25, 140) }, { box: box(25, 19) }],
                avoid: { label: true },
            };
            // Hung from its bottom edge, the wrapped fallback reaches 24px above the holder's centre; one line would reach 14px.
            const wrappedDatum: PointLabelDatum = {
                point: { x: 25, y: 125, size: 0 },
                label: { text: 'ab cd', width: 30, height: 20 },
                fit: { text: 'ab cd', policy: { overflowStrategy: 'ellipsis', wrapping: 'on-space' }, font: FONT },
                anchor: undefined,
                placement: undefined,
                positionedCandidates: [
                    { box: box(25, 125) },
                    {
                        box: box(65, 126),
                        fitTo: {
                            container: { width: 30, height: 40 },
                            anchor: { x: 65, y: 136, textAlign: 'center', textBaseline: 'bottom' },
                            padding: NO_PADDING,
                        },
                    },
                ],
                avoid: { label: true },
            };

            expect(
                [...solve({ s: [heldDatum, wrappedDatum] }, [obstacle]).values()]
                    .flat()
                    .map(({ text, x, y }) => ({ text, x, y }))
            ).toEqual([
                { text: 'held', x: 10, y: 130 },
                { text: 'ab\ncd', x: 55, y: 96 },
            ]);
        });

        it.each([
            ['displaces the pair less', [234, 254, 280], 0],
            ['displaces the pair less at fractional pixel positions', [234, 254, 280], 8.083],
        ])('trades with the one earlier label holding its first choice when that %s', (_, blockedYs, offset) => {
            const shift = (b: BoxBounds) => ({ ...b, y: b.y + offset });
            const heldDatum = barDatum('held', shift(heldBox), stacked(shift(heldBox), [240, 262], offset));
            const blockedDatum = barDatum('blocked', shift(blockedBox), stacked(shift(blockedBox), blockedYs, offset));

            expect(placedYs([heldDatum, blockedDatum])).toEqual([
                { text: 'held', y: 262 + offset },
                { text: 'blocked', y: 234 + offset },
            ]);
        });

        it('settles on the same placements whichever label resolves first', () => {
            expect(placedYs([blocked([234, 254, 280]), held([240, 262])])).toEqual([
                { text: 'blocked', y: 234 },
                { text: 'held', y: 262 },
            ]);
        });

        describe('trading places', () => {
            const bar = (text: string, ownBox: BoxBounds, candidates: PositionedLabelCandidate[]) =>
                barDatum(text, ownBox, candidates);
            const at = (y: number, region?: BoxBounds): PositionedLabelCandidate => ({
                box: { x: 10, y, width: 30, height: 16 },
                region,
            });

            it('trades when neither label lands on the bar of the other', () => {
                const heldBar = { x: 0, y: 258, width: 50, height: 100 };
                const blockedBar = { x: 0, y: 257, width: 50, height: 100 };

                expect(
                    placedYs([
                        bar('held', heldBar, [at(240), at(262, heldBar)]),
                        bar('blocked', blockedBar, [at(234), at(280, blockedBar)]),
                    ])
                ).toEqual([
                    { text: 'held', y: 262 },
                    { text: 'blocked', y: 234 },
                ]);
            });

            // The traded label lands on the holder's bar, which would excuse it while the holder re-resolves.
            it('keeps the pair when the trade would leave the two labels overlapping', () => {
                const heldBar = { x: 0, y: 100, width: 50, height: 160 };
                const blockedBar = { x: 60, y: 150, width: 50, height: 102 };

                expect(
                    placedYs([bar('held', heldBar, [at(240), at(236)]), bar('blocked', blockedBar, [at(234), at(280)])])
                ).toEqual([
                    { text: 'held', y: 240 },
                    { text: 'blocked', y: 280 },
                ]);
            });

            // The holder's fallback lands on a label resolved after it that touches the holder's bar.
            it('keeps the pair when the holder would land on a label resolved after it', () => {
                const heldBar = { x: 0, y: 257, width: 50, height: 100 };
                const betweenBar = { x: 200, y: 300, width: 50, height: 50 };
                const between = bar('between', betweenBar, [
                    { box: { x: 30, y: 262, width: 30, height: 16 } },
                    { box: { x: 300, y: 10, width: 30, height: 16 } },
                ]);
                const blockedBar = { x: 400, y: 300, width: 50, height: 50 };

                expect(
                    placedYs([
                        bar('held', heldBar, [at(240), at(262)]),
                        between,
                        bar('blocked', blockedBar, [at(234), at(280)]),
                    ])
                ).toEqual([
                    { text: 'held', y: 240 },
                    { text: 'between', y: 262 },
                    { text: 'blocked', y: 280 },
                ]);
            });
        });

        const looseBar = (text: string, ownBox: BoxBounds, ...xys: number[]) =>
            barDatum(
                text,
                ownBox,
                xys.flatMap((x, i) => (i % 2 === 0 ? [{ box: { x, y: xys[i + 1], width: 30, height: 16 } }] : []))
            );
        const smallBar = (x: number): BoxBounds => ({ x, y: 300, width: 50, height: 50 });
        const tallBar: BoxBounds = { x: 0, y: 100, width: 50, height: 200 };
        it.each([
            [
                'a holder that already traded once trades again',
                () => [
                    looseBar('C', tallBar, 10, 100, 10, 140, 10, 180),
                    looseBar('X', smallBar(300), 30, 180, 300, 360),
                    looseBar('D', smallBar(100), 10, 100, 500, 10),
                    looseBar('G', smallBar(200), 10, 140, 500, 60),
                ],
                'C@10,140 X@30,180 D@10,100 G@500,60',
            ],
            [
                'a label placed before the holder was moved by a trade',
                () => [
                    looseBar('Z', smallBar(300), 100, 10, 30, 180),
                    looseBar('A', tallBar, 10, 100, 10, 180),
                    looseBar('W', smallBar(400), 100, 10, 500, 10),
                    looseBar('V', smallBar(200), 10, 100, 500, 60),
                ],
                'Z@30,180 A@10,100 W@100,10 V@500,60',
            ],
        ])('never moves a holder onto a label it did not resolve against when %s', (_, datums, expected) => {
            const placed = solve({ s: datums() }).get('s')!;

            expect(placed.map(({ text, x, y }) => `${toPlainText(text)}@${x},${y}`).join(' ')).toBe(expected);
            const overlapping = placed.flatMap((a, i) =>
                placed.slice(i + 1).filter((b) => boxCollides(a, b.x, b.y, b.width, b.height))
            );
            expect(overlapping).toEqual([]);
        });

        it.each([
            ['the pair would be displaced equally and is not crossed', [240, 256], [234, 218], 218],
            ['the pair would be displaced equally and stay crossed', [240, 218], [234, 256], 256],
        ])('keeps the earlier label in place when %s', (_, heldYs, blockedYs, blockedY) => {
            expect(placedYs([held(heldYs), blocked(blockedYs)])).toEqual([
                { text: 'held', y: 240 },
                { text: 'blocked', y: blockedY },
            ]);
        });

        const secondHolderBox = { x: 0, y: 200, width: 50, height: 40 };
        it.each<[string, () => Record<string, PointLabelDatum[]>, LabelObstacle[]?]>([
            [
                'two earlier labels of its series hold its first choice',
                () => ({
                    s: [
                        held([240, 262]),
                        barDatum('other', secondHolderBox, [
                            { box: { x: 10, y: 222, width: 30, height: 14 }, unbounded: true },
                            { box: { x: 10, y: 350, width: 30, height: 14 } },
                        ]),
                        blocked([234, 254, 280]),
                    ],
                }),
            ],
            [
                'a marker holds its first choice too',
                // Without its own bar, which would excuse a marker on it.
                () => ({ s: [held([240, 262]), { ...blocked([234, 254, 280]), ownBox: undefined }] }),
                [
                    {
                        kind: 'circle',
                        category: 'marker',
                        cx: 25,
                        cy: 236,
                        r: 1.5,
                        box: { x: 23.5, y: 234.5, width: 3, height: 3 },
                    },
                ],
            ],
            [
                'an external label holds its first choice too',
                () => ({ s: [held([240, 262]), blocked([234, 254, 280])] }),
                [{ kind: 'rect', category: 'label', box: { x: 10, y: 234, width: 30, height: 2 } }],
            ],
            ['the holder belongs to another series', () => ({ a: [held([240, 262])], s: [blocked([234, 254, 280])] })],
            [
                'the first choice of the holder is hidden',
                () => ({
                    s: [
                        barDatum('held', heldBox, [
                            { box: { x: 10, y: 200, width: 30, height: 16 }, region: heldBox, hidden: true },
                            { box: { x: 10, y: 240, width: 30, height: 16 } },
                        ]),
                        blocked([234, 254, 280]),
                    ],
                }),
            ],
            ['the holder has no fallback', () => ({ s: [held([240]), blocked([234, 254, 280])] })],
            [
                'the holder would end colliding',
                () => ({ s: [held([240, 236], { neverDrop: true }), blocked([234, 280], { neverDrop: true })] }),
            ],
            ['the holder would be dropped', () => ({ s: [held([240, 236]), blocked([234, 280])] })],
            [
                'the blocked label is no obstacle itself',
                () => ({ s: [held([240, 262]), blocked([234, 254, 280], { obstacle: false })] }),
            ],
            [
                'the pair is kept and dropped under different policies',
                () => ({ s: [held([240, 262]), blocked([234, 254, 280], { neverDrop: true })] }),
            ],
        ])('keeps the earlier label in place when %s', (_, series, obstacles) => {
            const placed = ysOf(solve(series(), obstacles));
            expect(placed[0]).toEqual({ text: 'held', y: 240 });
            expect(placed.at(-1)).toEqual({ text: 'blocked', y: 280 });
        });

        it('keeps a kept label left colliding on its first choice where it is, resolving nothing more', () => {
            const calls: string[] = [];
            const datums = [held([240, 262], { neverDrop: true }), blocked([230, 232], { neverDrop: true })];

            // Both blocked candidates collide; the first is the less buried, so it is kept there, undisplaced.
            expect(ysOf(solve({ s: datums }, [], { resolveCandidate: logResolutions(calls) }))).toEqual([
                { text: 'held', y: 240 },
                { text: 'blocked', y: 230 },
            ]);
            expect(calls).toEqual(['held@240', 'blocked@230', 'blocked@232']);
        });

        it('finds an earlier label holding the first choice within the collision threshold', () => {
            // 2px apart, inside the 4px threshold, so the boxes themselves never overlap.
            const tallBlockedBox = { x: 0, y: 150, width: 50, height: 130 };
            const heldDatum = barDatum('held', heldBox, stacked(heldBox, [240, 220]), { threshold: 4 });
            const blockedDatum = barDatum('blocked', tallBlockedBox, stacked(tallBlockedBox, [258, 280]), {
                threshold: 4,
            });

            expect(placedYs([heldDatum, blockedDatum])).toEqual([
                { text: 'held', y: 220 },
                { text: 'blocked', y: 258 },
            ]);
        });

        it('counts the nudge that cleared an earlier label from its first choice', () => {
            const tallHeldBox = { x: 0, y: 100, width: 50, height: 200 };
            const shortBlockedBox = { x: 0, y: 150, width: 50, height: 100 };
            // Nudged 3px up by the fixed label, then displaced 22px by the trade: 22 < 3 + 20 only counting the nudge.
            const heldDatum = barDatum('held', tallHeldBox, [
                { box: { x: 10, y: 240, width: 30, height: 16 }, region: tallHeldBox, slideAxis: 'y' },
                { box: { x: 10, y: 262, width: 30, height: 16 } },
            ]);
            const blockedDatum = barDatum('blocked', shortBlockedBox, stacked(shortBlockedBox, [222, 202]));
            const fixedLabel: LabelObstacle = {
                kind: 'rect',
                category: 'label',
                box: { x: 0, y: 253, width: 50, height: 9 },
            };

            expect(placedYs([heldDatum, blockedDatum], [fixedLabel])).toEqual([
                { text: 'held', y: 262 },
                { text: 'blocked', y: 222 },
            ]);
        });

        describe('a label giving up text or size', () => {
            const shrinkable = (
                text: string,
                candidates: PositionedLabelCandidate[],
                minimumFontSize: number | undefined = 6
            ): PointLabelDatum => ({
                point: { x: 0, y: 0, size: 0 },
                label: { text, width: text.length * 10, height: 20 },
                fit: {
                    text,
                    policy: { minimumFontSize, overflowStrategy: 'ellipsis' },
                    font: FONT,
                    boxPadding: NO_PADDING,
                    boundByRegion: false,
                },
                anchor: undefined,
                placement: undefined,
                avoid,
                positionedCandidates: candidates,
            });
            const plain = (text: string, boxes: BoxBounds[]): PointLabelDatum => ({
                point: { x: 0, y: 0, size: 0 },
                label: { text, width: boxes[0].width, height: boxes[0].height },
                anchor: undefined,
                placement: undefined,
                avoid,
                positionedCandidates: boxes.map((box) => ({ box })),
            });
            // Pinned at its top-left corner, so a smaller font moves its centre up and left.
            const topLeft = (
                x: number,
                y: number,
                width: number,
                container?: { width: number; height: number }
            ): PositionedLabelCandidate => ({
                box: { x, y, width, height: 20 },
                fitTo: { container, anchor: { x, y, textAlign: 'left', textBaseline: 'top' }, padding: NO_PADDING },
            });
            const placedAt = (result: Map<string, PlacedLabel[]>) =>
                [...result.values()].flat().map(({ text, x, y, fontSize }) => ({ text, x, y, fontSize }));

            it.each([
                ['drop characters', undefined],
                ['shrink its font', 6],
            ])('keeps the pair in place when trading would make the holder %s', (_, minimumFontSize) => {
                // The holder's fallback only holds 20px of text; trading would otherwise move the pair 30px, not 195px.
                const holder = shrinkable(
                    'WWW',
                    [topLeft(100, 100, 30), topLeft(100, 130, 30, { width: 20, height: 20 })],
                    minimumFontSize
                );
                const blockedDatum = plain('B', [
                    { x: 90, y: 105, width: 20, height: 20 },
                    { x: 90, y: 300, width: 20, height: 20 },
                ]);

                expect(placedAt(solve({ s: [holder, blockedDatum] }))).toEqual([
                    { text: 'WWW', x: 100, y: 100, fontSize: undefined },
                    { text: 'B', x: 90, y: 300, fontSize: undefined },
                ]);
            });

            it('counts the shrink of the holder', () => {
                // Shrunk to 8px in place the holder moves hypot(5, 10/3); trading moves it hypot(5, 110/3) against 34px.
                const holder = shrinkable('WWW', [topLeft(100, 100, 30), topLeft(300, 100, 30), topLeft(100, 140, 30)]);
                const blockedDatum = plain('B', [
                    { x: 90, y: 105, width: 20, height: 20 },
                    { x: 90, y: 139, width: 20, height: 20 },
                ]);
                const obstacles = [
                    shapeObstacle(120, 100, 20, 20),
                    shapeObstacle(300, 100, 30, 20),
                    shapeObstacle(120, 140, 20, 20),
                ];

                expect(placedAt(solve({ s: [holder, blockedDatum] }, obstacles))).toEqual([
                    { text: 'WWW', x: 100, y: 140, fontSize: 8 },
                    { text: 'B', x: 90, y: 105, fontSize: undefined },
                ]);
            });

            it('counts the shrink of the blocked label', () => {
                // The blocked label clears only at 10px, moved hypot(25/3, 5/3); trading moves the holder 5px.
                const holder = plain('A', [
                    { x: 200, y: 115, width: 30, height: 20 },
                    { x: 200, y: 120, width: 30, height: 20 },
                ]);
                const text = 'WWWWWWWWWW';
                const blockedDatum = shrinkable(text, [topLeft(110, 100, 100), topLeft(110, 300, 100)]);

                expect(placedAt(solve({ s: [holder, blockedDatum] }, [shapeObstacle(100, 290, 300, 60)]))).toEqual([
                    { text: 'A', x: 200, y: 120, fontSize: undefined },
                    { text, x: 110, y: 100, fontSize: undefined },
                ]);
            });
        });

        describe('resolving candidates', () => {
            it('resolves each candidate it reaches once, and trades on the resolved boxes', () => {
                const calls: string[] = [];
                const datums = [held([240, 262]), blocked([234, 254, 280])];

                expect(ysOf(solve({ s: datums }, [], { resolveCandidate: logResolutions(calls) }))).toEqual([
                    { text: 'held', y: 262 },
                    { text: 'blocked', y: 234 },
                ]);
                expect(calls).toEqual(['held@240', 'blocked@234', 'blocked@254', 'blocked@280', 'held@262']);
            });

            it('replays no resolution of an earlier series', () => {
                const calls: string[] = [];
                const otherBar = { x: 300, y: 0, width: 50, height: 400 };
                const other = barDatum('other', otherBar, [
                    { box: { x: 310, y: 100, width: 30, height: 16 } },
                    { box: { x: 310, y: 150, width: 30, height: 16 } },
                ]);
                const wall: LabelObstacle = {
                    kind: 'rect',
                    category: 'label',
                    box: { x: 310, y: 100, width: 30, height: 16 },
                };
                const series = { a: [other], s: [held([240, 262]), blocked([234, 254, 280])] };

                expect(ysOf(solve(series, [wall], { resolveCandidate: logResolutions(calls) }))).toEqual([
                    { text: 'other', y: 150 },
                    { text: 'held', y: 262 },
                    { text: 'blocked', y: 234 },
                ]);
                expect(calls.at(-1)).toBe('held@262');
            });

            it('trades on what the styler first resolved, however it answers when called again', () => {
                const seen = new Set<PositionedLabelCandidate>();
                // A second call for any candidate answers with a box far from the first.
                const stateful: PositionedCandidateResolver = (_d, c) => {
                    if (!seen.has(c)) {
                        seen.add(c);
                        return c;
                    }
                    return { ...c, box: { ...c.box, y: c.box.y + 1000 } };
                };
                const datums = [held([240, 262]), blocked([234, 254, 280])];

                expect(ysOf(solve({ s: datums }, [], { resolveCandidate: stateful }))).toEqual([
                    { text: 'held', y: 262 },
                    { text: 'blocked', y: 234 },
                ]);
            });

            it('calls the styler as often as before when no trade fires, once per candidate per font size', () => {
                const calls: string[] = [];
                // Centred, so at every size its first candidate stays under two labels and its second under the wall.
                const centred = (y: number): PositionedLabelCandidate => ({
                    box: { x: 10, y: y - 8, width: 30, height: 16 },
                    fitTo: { anchor: { x: 25, y, textAlign: 'center', textBaseline: 'middle' }, padding: NO_PADDING },
                });
                const fitted: PointLabelDatum = {
                    ...blocked([]),
                    positionedCandidates: [centred(242), centred(310)],
                    fit: {
                        text: 'WWW',
                        policy: { minimumFontSize: 6, overflowStrategy: 'ellipsis' },
                        font: FONT,
                        boxPadding: NO_PADDING,
                        boundByRegion: false,
                    },
                };
                const obstacles: LabelObstacle[] = [
                    { kind: 'rect', category: 'label', box: { x: 20, y: 236, width: 10, height: 4 } },
                    { kind: 'rect', category: 'label', box: { x: 0, y: 290, width: 50, height: 40 } },
                ];

                expect(
                    ysOf(
                        solve({ s: [held([240, 262]), fitted] }, obstacles, { resolveCandidate: logResolutions(calls) })
                    )
                ).toEqual([{ text: 'held', y: 240 }]);
                // The configured size, then the ladder from 12px down to its 6px floor.
                const ladder = [12, 12, 11, 10, 9, 8, 7, 6].flatMap(() => ['blocked@234', 'blocked@302']);
                expect(calls).toEqual(['held@240', ...ladder]);
            });
        });

        it.each([
            ['costs as much as before and uncrosses the pair', 121],
            ['costs less than before', 120],
        ])('trades with a holder that stays put when the traded label %s', (_, tradedY) => {
            const at = (cx: number, cy: number, container?: { width: number; height: number }, width = 30) => ({
                box: { x: cx - width / 2, y: cy - 10, width, height: 20 },
                fitTo: {
                    container,
                    anchor: { x: cx, y: cy, textAlign: 'center', textBaseline: 'middle' } as OrientationAnchor,
                    padding: NO_PADDING,
                },
            });
            const pointAvoid = { label: true };
            const holder: PointLabelDatum = {
                point: { x: 100, y: 126, size: 0 },
                label: { text: 'abc', width: 100, height: 20 },
                anchor: undefined,
                placement: undefined,
                positionedCandidates: [at(100, 126, undefined, 100), at(300, 300)],
                avoid: pointAvoid,
            };
            // The first choice truncates, the threshold turns the second away, and the third crosses below the holder.
            const traded: PointLabelDatum = {
                point: { x: 100, y: 100, size: 0 },
                label: { text: 'abc', width: 30, height: 20 },
                fit: { text: 'abc', policy: { overflowStrategy: 'ellipsis' }, font: FONT },
                anchor: undefined,
                placement: undefined,
                positionedCandidates: [at(100, 100, { width: 20, height: 20 }), at(172, tradedY), at(100, 175)],
                avoid: pointAvoid,
                threshold: 10,
            };

            expect([...solve({ s: [holder, traded] }).values()].flat().map(({ x, y }) => ({ x, y }))).toEqual([
                { x: 50, y: 116 },
                { x: 157, y: tradedY - 10 },
            ]);
        });

        describe('the obstacle index after a trade', () => {
            const later = (ys: number[], height = 16): PointLabelDatum => ({
                ...barDatum(
                    'later',
                    { x: 0, y: 0, width: 50, height: 400 },
                    ys.map((y) => ({ box: { x: 10, y, width: 30, height } }))
                ),
                label: { text: 'later', width: 30, height },
            });

            /** Solves, counting per obstacle how often it went into the index less how often it came out. */
            const placedWithIndexEntries = (datums: PointLabelDatum[], laterDatums: PointLabelDatum[]) => {
                const insert = vi.spyOn(SpatialIndex.prototype, 'insert');
                const remove = vi.spyOn(SpatialIndex.prototype, 'remove');
                try {
                    const placed = placedYs(datums, [], laterDatums);
                    const entries = new Map<unknown, number>();
                    for (const [, ref] of insert.mock.calls) entries.set(ref, (entries.get(ref) ?? 0) + 1);
                    for (const [, ref] of remove.mock.calls) entries.set(ref, (entries.get(ref) ?? 0) - 1);
                    return { placed, entries: [...entries.values()] };
                } finally {
                    insert.mockRestore();
                    remove.mockRestore();
                }
            };

            it('holds no trial placement once a trade is turned down', () => {
                // The trial put the blocked label at 234..250; a later label there is clear, one at the holder's is not.
                expect(
                    placedWithIndexEntries([held([240, 236]), blocked([234, 280])], [later([224]), later([240, 330])])
                ).toEqual({
                    placed: [
                        { text: 'held', y: 240 },
                        { text: 'blocked', y: 280 },
                        { text: 'later', y: 224 },
                        { text: 'later', y: 330 },
                    ],
                    entries: [1, 1, 1, 1],
                });
            });

            it('holds the traded placements alone once a trade is made', () => {
                // Between the two traded labels, and inside the holder's old slot.
                expect(
                    placedWithIndexEntries([held([240, 262]), blocked([234, 254, 280])], [later([250], 12)])
                ).toEqual({
                    placed: [
                        { text: 'held', y: 262 },
                        { text: 'blocked', y: 234 },
                        { text: 'later', y: 250 },
                    ],
                    entries: [1, 1, 1],
                });
            });
        });

        it('trades identically on consecutive solves', () => {
            const datums = [held([240, 262]), blocked([234, 254, 280])];
            const first = placedYs(datums);
            expect(placedYs(datums)).toEqual(first);
            expect(first).toEqual([
                { text: 'held', y: 262 },
                { text: 'blocked', y: 234 },
            ]);
        });
    });

    describe('compass placements', () => {
        // Markerless points 22px apart, with 2px of gap: each label's first choice faces the other point.
        const pointLabel = (
            text: string,
            y: number,
            height: number,
            placements: LabelPlacement[]
        ): PointLabelDatum => ({
            point: { x: 100, y, size: 0 },
            label: { text, width: 30, height },
            anchor: undefined,
            placement: undefined,
            placements,
            gap: 2,
            avoid: { label: true },
        });
        const upper = () => pointLabel('upper', 100, 10, ['bottom', 'top']);
        const lower = () => pointLabel('lower', 122, 20, ['top', 'bottom']);

        it.each([
            ['the upper label resolves first', () => [upper(), lower()]],
            ['the lower label resolves first', () => [lower(), upper()]],
        ])('gives the pair the arrangement that displaces it less when %s', (_, datums) => {
            // Lower held at its fallback moves 24px; trading moves upper 14px.
            const placed = ysOf(solve({ s: datums() }));
            expect(placed.toSorted((a, b) => a.y - b.y)).toEqual([
                { text: 'upper', y: 88 },
                { text: 'lower', y: 100 },
            ]);
        });

        it('styles each placement it reaches once', () => {
            const calls: string[] = [];
            const resolveCandidateStyle: CandidateStyleResolver = (d, placement) => {
                calls.push(`${toPlainText(d.label.text)}@${placement}`);
                return undefined;
            };

            expect(ysOf(solve({ s: [upper(), lower()] }, [], { resolveCandidateStyle }))).toEqual([
                { text: 'upper', y: 88 },
                { text: 'lower', y: 100 },
            ]);
            expect(calls).toEqual(['upper@bottom', 'lower@top', 'lower@bottom', 'upper@top']);
        });

        // Labels wider than the 60px between their points, on points 5px apart in height.
        const slopeLabel = (text: string, x: number, y: number): PointLabelDatum => ({
            point: { x, y, size: 0 },
            label: { text, width: 140, height: 20 },
            anchor: undefined,
            placement: undefined,
            placements: ['top', 'bottom'],
            gap: 3,
            avoid: { label: true },
        });

        it.each([
            ['right', 220],
            ['left', 100],
        ])('keeps a top/bottom alternation whose higher point is on the %s', (_, x) => {
            expect(ysOf(solve({ s: [slopeLabel('held', 160, 100), slopeLabel('blocked', x, 95)] }))).toEqual([
                { text: 'held', y: 77 },
                { text: 'blocked', y: 98 },
            ]);
        });

        it('keeps the pair when the re-resolved holder would wrap onto another line', () => {
            const fitOf = (text: string) => ({
                text,
                policy: { overflowStrategy: 'hide' as const, wrapping: 'on-space' as const },
                font: FONT,
                boxPadding: NO_PADDING,
                boundByRegion: false,
            });
            const region = { x: 0, y: 0, width: 200, height: 200 };
            const wrapped: PointLabelDatum = {
                point: { x: 92, y: 76, size: 20 },
                label: { text: 'hello there', width: 110, height: 20 },
                fit: fitOf('hello there'),
                anchor: undefined,
                placement: undefined,
                placements: ['right', 'bottom-left', 'top-left', 'inside'],
                gap: 4,
                avoid: { marker: true, label: true, shape: true },
                region,
                insideOffset: { x: 0, y: 0 },
            };
            const other: PointLabelDatum = {
                point: { x: 80, y: 64, size: 0 },
                label: { text: 'abc', width: 30, height: 20 },
                fit: fitOf('abc'),
                anchor: undefined,
                placement: undefined,
                placements: ['top-right', 'top-left', 'bottom-left'],
                gap: 0,
                avoid: { marker: false, label: true, shape: true },
                region,
                insideSize: { width: 0.5, height: 0.8 },
            };
            const result = placeLabels(
                new Map([['s', { datums: [wrapped, other], defaults: { alwaysShow: false } }]]),
                bounds,
                0
            );
            // Wrapping the holder inside would free room for the other label, but costs it a line.
            expect([...result.values()].flat().map(({ text, placement }) => ({ text, placement }))).toEqual([
                { text: 'hello there', placement: 'inside' },
            ]);
        });

        it('re-fits a re-resolved label into containers that differ only in height', () => {
            const region = { x: 0, y: 0, width: 286, height: 286 };
            const truncating = (x: number, y: number, placements: LabelPlacement[], boundByRegion: boolean) => ({
                point: { x, y, size: 0 },
                label: { text: 'abcdef', width: 60, height: 20 },
                fit: {
                    text: 'abcdef',
                    policy: { overflowStrategy: 'ellipsis' as const, maxWidth: 57 },
                    font: FONT,
                    boxPadding: NO_PADDING,
                    boundByRegion,
                },
                anchor: undefined,
                placement: undefined,
                placements,
                gap: 6,
                avoid: { marker: false, label: true, shape: true },
                region,
            });
            const obstacle: LabelObstacle = {
                kind: 'rect',
                category: 'label',
                box: { x: 114, y: 91, width: 23, height: 29 },
            };
            const result = placeLabels(
                new Map([
                    [
                        's',
                        {
                            datums: [
                                { ...truncating(154, 114, ['bottom', 'top'], false), threshold: 3 },
                                truncating(160, 149, ['top', 'bottom-right'], true),
                            ],
                            defaults: { alwaysShow: false },
                        },
                    ],
                ]),
                bounds,
                0,
                [obstacle]
            );

            expect([...result.values()].flat().map(({ text, y, placement }) => ({ text, y, placement }))).toEqual([
                { text: 'ab…', y: 88, placement: 'top' },
                { text: 'abcd…', y: 123, placement: 'top' },
            ]);
        });

        it('keeps the earlier of two equally shrunk candidates when a trade re-resolves the label', () => {
            const region = { x: 0, y: 0, width: 286, height: 286 };
            const fit = {
                text: 'abc',
                policy: { overflowStrategy: 'ellipsis' as const },
                font: FONT,
                boxPadding: NO_PADDING,
                boundByRegion: true,
            };
            // Re-resolved as the holder, vertical inside shrinks to the 'a…' horizontal inside truncates to; vertical is first.
            const turned: PointLabelDatum = {
                point: { x: 109, y: 103, size: 40 },
                label: { text: 'abc', width: 30, height: 20 },
                fit,
                anchor: undefined,
                placement: undefined,
                placements: ['inside'],
                orientation: ['vertical', 'horizontal'],
                insideSize: { width: 0.5, height: 0.8 },
                gap: 0,
                avoid: { marker: true, label: false, shape: true },
                threshold: -3,
                region,
            };
            const traded: PointLabelDatum = {
                point: { x: 131, y: 86, size: 34 },
                label: { text: 'abc', width: 30, height: 20 },
                fit,
                anchor: undefined,
                placement: undefined,
                placements: ['bottom', 'inside'],
                gap: 0,
                avoid: { marker: false, label: true, shape: true },
                region,
            };
            const result = placeLabels(
                new Map([['s', { datums: [turned, traded], defaults: { alwaysShow: false } }]]),
                bounds,
                0
            );

            expect([...result.values()].flat().map(({ text, y, rotation }) => ({ text, y, rotation }))).toEqual([
                { text: 'a…', y: 94.5, rotation: -90 },
                { text: 'abc', y: 76, rotation: undefined },
            ]);
        });
    });
});

describe('placeLabels solve references', () => {
    const FONT = { fontSize: 12, fontFamily: 'sans-serif' };
    const NO_PADDING: Required<PaddingOptions> = { top: 0, right: 0, bottom: 0, left: 0 };
    const CENTRE: OrientationAnchor = { x: 200, y: 200, textAlign: 'center', textBaseline: 'middle' };

    type Track = <T extends object>(name: string, value: T) => T;
    type Solve = (track: Track) => Map<string, PlacedLabel[]>;

    const boundsOf = (track: Track) => track('bounds', { x: 0, y: 0, width: 400, height: 400 });
    const wideShape = (): FitRegion => ({ spanAt: () => [-500, 500], extentAbove: Infinity, extentBelow: Infinity });
    const wideOutline = () =>
        new PolygonOutline().set([
            [
                [-1000, -1000],
                [2000, -1000],
                [2000, 2000],
                [-1000, 2000],
            ],
        ]);
    // Covers every candidate around the centre, so a label it blocks walks its shrink ladder before it settles.
    const wall = (track: Track): LabelObstacle =>
        track('obstacle', {
            kind: 'rect',
            box: track('obstacle box', { x: 150, y: 150, width: 100, height: 100 }),
            category: 'label',
        });
    const fitOf = (track: Track, region?: FitRegion) =>
        track('fit', {
            text: track('fit text', [
                { type: 'text' as const, text: 'WWWWW' },
                { type: 'image' as const, url: 'icon.png', width: 10, height: 10, padding: track('image padding', {}) },
            ]),
            policy: track('fit policy', { overflowStrategy: 'ellipsis' as const, minimumFontSize: 6, region }),
            font: FONT,
            boxPadding: NO_PADDING,
            boundByRegion: true,
        });
    const ownDatum = (track: Track) => ({
        point: track('point', { x: 200, y: 200, size: 10 }),
        label: track('label', { text: 'WWWWW', width: 50, height: 20 }),
        anchor: undefined,
        placement: undefined,
        // Clear of the wall, which an own box it touched would exclude.
        ownBox: track('own box', { x: 0, y: 0, width: 10, height: 10 }),
    });
    const markerSeries = (track: Track): SeriesLabels =>
        seriesLabels([
            track('marker datum', {
                point: { x: 50, y: 50, size: 10 },
                label: { text: 'M', width: 10, height: 20 },
                anchor: undefined,
                placement: 'bottom',
            }),
        ]);

    const diamondShape: AgMarkerShapeFn = ({ path, x, y, size }) => {
        path.moveTo(x, y - size / 2);
        path.lineTo(x + size / 2, y);
        path.lineTo(x, y + size / 2);
        path.lineTo(x - size / 2, y);
        path.closePath();
    };

    const compassCascade =
        (styled: boolean, shaped = false): Solve =>
        (track) => {
            const markerShape = shaped ? track('marker shape', diamondShape.bind(null)) : undefined;
            // Its outline is cached against the shape, so outlives the solve only if the engine still holds it.
            if (markerShape != null) track('marker outline', markerOutline(markerShape, 10)!);
            const datum: PointLabelDatum = track('datum', {
                ...ownDatum(track),
                markerShape,
                fit: fitOf(track, track('fit shape', wideShape())),
                placements: track('placements', ['top', 'bottom'] as LabelPlacement[]),
                orientation: track('orientations', ['horizontal', 'vertical'] as AgChartLabelOrientation[]),
                gap: 5,
                region: track('region', { x: 0, y: 0, width: 400, height: 400 }),
                alwaysShow: true,
            });
            const compass: SeriesLabels = {
                datums: [datum],
                defaults: track('defaults', { avoid: track('avoid', { label: true, marker: true }) }),
                resolveCandidateStyle: styled
                    ? track('style resolver', () => ({ font: FONT, boxPadding: NO_PADDING }))
                    : undefined,
            };
            const data = new Map([
                ['markers', markerSeries(track)],
                ['compass', compass],
            ]);
            return placeLabels(data, boundsOf(track), 0, [wall(track)]);
        };

    // A restyled marker refits its `inside` label from the series' base policy, so the solve copies that base.
    const restyledInside: Solve = (track) => {
        const base = track('inside base', {
            overflowStrategy: 'ellipsis' as const,
            minimumFontSize: 6,
            rotated: track('inside base turn', { rotation: 0, width: Infinity, height: Infinity }),
        });
        const datum: PointLabelDatum = track('datum', {
            ...ownDatum(track),
            fit: {
                ...fitOf(track),
                insideMarker: track('inside marker fit', {
                    base,
                    threshold: 0,
                    masked: false,
                    padding: 0,
                    strokeWidth: 0,
                    box: track('inside marker box', { x: 2, y: 2 }),
                }),
            },
            markerSize: 60,
            markerShape: 'square',
            markerRestyled: true,
            placements: track('placements', ['inside'] as LabelPlacement[]),
            alwaysShow: true,
        });
        const data = new Map([
            ['markers', markerSeries(track)],
            ['restyled', seriesLabels([datum])],
        ]);
        return placeLabels(data, boundsOf(track), 0);
    };

    const positionedCandidates: Solve = (track) => {
        const candidate = track('candidate', {
            box: track('candidate box', { x: 175, y: 190, width: 50, height: 20 }),
            region: track('candidate region', { x: 0, y: 0, width: 400, height: 400 }),
            fitTo: track('fit target', {
                container: { width: 60, height: 30 },
                outline: track('candidate outline', wideOutline()),
                anchor: CENTRE,
                padding: NO_PADDING,
            }),
        });
        const datum: PointLabelDatum = track('datum', {
            ...ownDatum(track),
            fit: fitOf(track),
            positionedCandidates: track('candidates', [candidate]),
            neverDrop: true,
        });
        const resolveCandidate: PositionedCandidateResolver = track('candidate resolver', (_d, c) => c);
        const data = new Map<string, SeriesLabels>([
            ['markers', markerSeries(track)],
            ['positioned', { datums: [datum], resolveCandidate }],
        ]);
        const paintOrder = track(
            'paint order',
            new Map([
                ['markers', 0],
                ['positioned', 1],
            ])
        );
        return placeLabels(data, boundsOf(track), 0, [wall(track)], paintOrder);
    };

    const shapeFittedStack =
        (blocked: boolean): Solve =>
        (track) => {
            const fit = fitOf(track);
            const datum: PointLabelDatum = track('datum', {
                ...ownDatum(track),
                // Markerless, so only the wall can block it.
                point: track('point', { x: 200, y: 200, size: 0 }),
                fit,
                stack: track('stack', { blocks: track('stack blocks', [track('stack block', { fit })]), spacing: 0 }),
                positionedCandidates: [
                    {
                        box: { x: 175, y: 190, width: 50, height: 20 },
                        fitTo: { outline: track('stack outline', wideOutline()), anchor: CENTRE, padding: NO_PADDING },
                    },
                ],
                neverDrop: true,
            });
            const data = new Map([
                ['markers', markerSeries(track)],
                ['stacked', seriesLabels([datum])],
            ]);
            return placeLabels(data, boundsOf(track), 0, blocked ? [wall(track)] : []);
        };

    // A same-series pair whose later label is held off its first choice; rejected when the holder would drop.
    const slotTrade =
        (rejected: boolean): Solve =>
        (track) => {
            const bar = (name: string, ys: number[]): PointLabelDatum =>
                track(`${name} datum`, {
                    point: { x: 0, y: 0, size: 0 },
                    label: track(`${name} label`, { text: name, width: 30, height: 16 }),
                    anchor: undefined,
                    placement: undefined,
                    avoid: track(`${name} avoid`, { label: true }),
                    positionedCandidates: track(
                        `${name} candidates`,
                        ys.map((y, i) =>
                            track(`${name} candidate ${i}`, {
                                box: track(`${name} box ${i}`, { x: 10, y, width: 30, height: 16 }),
                            })
                        )
                    ),
                });
            const datums = rejected
                ? [bar('held', [240, 236]), bar('blocked', [234, 280])]
                : [bar('held', [240, 262]), bar('blocked', [234, 254, 280])];
            const resolveCandidate: PositionedCandidateResolver = track('candidate resolver', (_d, c) => c);
            return placeLabels(new Map([['s', { datums, resolveCandidate }]]), boundsOf(track), 0);
        };

    // Synchronous, so no suspended async frame can keep the solve's objects alive across the await below.
    function solveTracked(solve: Solve, track: Track): number {
        let placedCount = 0;
        for (const [seriesId, labels] of solve(track)) {
            for (const label of labels) {
                placedCount++;
                track(`placed ${seriesId}`, label);
                if (typeof label.text === 'object') track(`placed ${seriesId} text`, label.text);
                if (label.stack != null) track(`placed ${seriesId} stack`, label.stack);
            }
        }
        return placedCount;
    }

    /** Runs `solve` and names every object it tracked or placed that is still reachable once it returns. */
    async function retainedAfter(solve: Solve) {
        const { gc } = globalThis;
        if (gc == null) throw new Error('Run with --expose-gc');
        const refs = new Map<string, WeakRef<object>>();
        const placedCount = solveTracked(solve, (name, value) => {
            refs.set(name, new WeakRef(value));
            return value;
        });
        // A WeakRef keeps its target alive until the job that created it ends.
        await new Promise((resolve) => setTimeout(resolve, 0));
        gc();
        const retained = [...refs].filter(([, ref]) => ref.deref() != null).map(([name]) => name);
        return { placedCount, retained };
    }

    it.each([
        { path: 'a compass cascade', solve: compassCascade(false) },
        { path: 'a styled compass cascade', solve: compassCascade(true) },
        { path: 'a compass cascade from a custom-shaped marker', solve: compassCascade(false, true) },
        { path: 'an inside label on a restyled marker', solve: restyledInside },
        { path: 'positioned candidates', solve: positionedCandidates },
        { path: 'a shape-fitted stack', solve: shapeFittedStack(false) },
        { path: 'a blocked shape-fitted stack', solve: shapeFittedStack(true) },
    ])('keeps no reference to the labels, datums or callbacks of $path once it returns', async ({ solve }) => {
        expect(await retainedAfter(solve)).toEqual({ placedCount: 2, retained: [] });
    });

    it.each([
        { path: 'a slot trade', solve: slotTrade(false), ys: [262, 234] },
        { path: 'a rejected slot trade', solve: slotTrade(true), ys: [240, 280] },
    ])('keeps no reference to the labels, datums or callbacks of $path once it returns', async ({ solve, ys }) => {
        expect([...solve((_name, value) => value).values()].flat().map(({ y }) => y)).toEqual(ys);
        expect(await retainedAfter(solve)).toEqual({ placedCount: 2, retained: [] });
    });
});

describe('placeLabels marker outlines', () => {
    const bounds: BoxBounds = { x: 0, y: 0, width: 200, height: 200 };
    const wide: AgMarkerShapeFn = ({ path, x, y, size }) => {
        path.moveTo(x - size, y - size / 4);
        path.lineTo(x + size, y - size / 4);
        path.lineTo(x + size, y + size / 4);
        path.lineTo(x - size, y + size / 4);
        path.closePath();
    };

    const marker = (markerShape: AgMarkerShape | undefined, x = 100, y = 100): PointLabelDatum => ({
        point: { x, y, size: 20 },
        markerShape,
        label: { text: '', width: 0, height: 0 },
        anchor: markerShapeAnchor(markerShape),
        placement: undefined,
    });

    /** A markerless label centred on `(cx, cy)`, dropped when it collides with the other series' marker. */
    const label = (cx: number, cy: number, size: number): PointLabelDatum => ({
        point: { x: cx, y: cy, size: 0 },
        label: { text: 'X', width: size, height: size },
        anchor: undefined,
        placement: undefined,
    });

    const placesLabel = (markerDatum: PointLabelDatum, labelDatum: PointLabelDatum) =>
        placeLabels(
            new Map([
                ['markers', seriesLabels([markerDatum])],
                ['s', seriesLabels([labelDatum], { alwaysShow: false })],
            ]),
            bounds,
            5
        )
            .get('s')!
            .some((l) => l.datum === labelDatum);

    it.each([
        // Over a square's corner, which its nominal circle leaves empty.
        ['square', [113, 113, 10], false],
        // In the corner of a diamond's box, which its nominal circle covers.
        ['diamond', [106.75, 106.75, 2.5], true],
        // Under the arm of a custom shape twice as wide as its size, by its path's bounding box.
        ['wide custom', [116, 100, 4], false],
        // Over the body of a pin, drawn above the point its tip marks.
        ['pin', [100, 85, 6], false],
        // Below the pin's tip, where a circle centred on the point would reach.
        ['pin', [100, 107, 4], true],
    ] as const)('tests a label against the outline of a %s marker', (shape, [cx, cy, size], placed) => {
        const markerShape = shape === 'wide custom' ? wide : shape;
        expect(placesLabel(marker(markerShape), label(cx, cy, size))).toBe(placed);
        // The nominal circle decides the other way, so each case is one only the outline gets right.
        expect(placesLabel(marker(undefined), label(cx, cy, size))).toBe(!placed);
    });

    // Drawn 40px wide at size 40, though its bounds at other sizes, taken as linear in size, would make it 20px.
    it('collides with a custom shape at the bounds it is drawn with at its size', () => {
        const capped: AgMarkerShapeFn = ({ path, x, y, size }) => {
            const side = Math.min(size, 40);
            path.rect(x - side / 2, y - side / 2, side, side);
        };
        const cappedMarker: PointLabelDatum = { ...marker(capped), point: { x: 100, y: 100, size: 40 } };
        expect(placesLabel(cappedMarker, label(115, 100, 4))).toBe(false);
    });

    it('tests a rotated label against the outline in its own frame', () => {
        // A 45° label parallel to a diamond's edge 18.5px away: clear of the edge, inside its nominal circle.
        const offset = 18.5 * Math.SQRT1_2;
        const rotated = (): PointLabelDatum => ({
            point: { x: 100, y: 100, size: 0 },
            label: { text: 'WWWWW', width: 50, height: 20 },
            anchor: undefined,
            placement: undefined,
            positionedCandidates: [
                { box: { x: 75, y: 75, width: 50, height: 50 }, rotation: 45, orientedCollision: true },
            ],
        });
        expect(placesLabel(marker('diamond', 100 - offset, 100 + offset), rotated())).toBe(true);
        expect(placesLabel(marker(undefined, 100 - offset, 100 + offset), rotated())).toBe(false);
    });

    // The label must hang off the marker the obstacle models, or it lands on its own marker.
    it.each([
        ['pin', 'circle', 'bottom'],
        ['circle', 'pin', 'top'],
    ] as const)('places the own label of a %s marker styled to a %s at %s', (seriesShape, shape, placement) => {
        const datum: PointLabelDatum = {
            point: { x: 100, y: 100, size: 20 },
            label: { text: 'X', width: 10, height: 10 },
            anchor: markerShapeAnchor(seriesShape),
            markerShape: seriesShape,
            placement,
        };
        stampRestingMarker(datum, { size: 20, shape }, seriesShape, true);
        const placed = placeLabels(new Map([['s', seriesLabels([datum], { alwaysShow: false })]]), bounds, 5);
        expect(placed.get('s')!.map((l) => l.datum)).toEqual([datum]);
    });

    // Neither is drawn, so the label keeps the series' shape rather than tracing the styled one.
    it.each([
        ['an unknown name', 'no-such-shape', 20],
        ['a shape on an undrawn marker', 'square', 0],
    ])('keeps the series shape for %s', (_name, shape, size) => {
        const datum: PointLabelDatum = {
            point: { x: 100, y: 100, size: 20 },
            label: { text: 'X', width: 10, height: 10 },
            markerShape: 'pin',
            placement: 'bottom',
        };
        stampRestingMarker(datum, { size, shape }, 'pin', true);
        expect(datum.markerShape).toBe('pin');
        expect(datum.anchor).toBe(markerShapeAnchor('pin'));
    });
});

describe('placeLabels outline candidates', () => {
    const bounds: BoxBounds = { x: 0, y: 0, width: 400, height: 400 };
    const padding = { top: 0, right: 0, bottom: 0, left: 0 };
    const FONT = { fontSize: 12, fontFamily: 'sans-serif' };
    const UP = -Math.PI / 2;

    /** A column pointing straight up from `(cx, cy)`, `width` across and running from `inner` to `outer` above it. */
    const upright = (cx: number, cy: number, width: number, inner: number, outer: number) =>
        new ColumnOutline().set(cx, cy, UP - 0.01, UP + 0.01, width, inner, outer, 0, 1000);

    // 60px across, from y = 50 to y = 250.
    const item = upright(100, 300, 60, 50, 250);

    const outlineDatum = (text: string, x: number, y: number, outline: ItemOutline): PointLabelDatum => {
        const width = text.length * 10;
        return {
            point: { x, y, size: 0 },
            label: { text, width, height: 20 },
            fit: { text, policy: { overflowStrategy: 'ellipsis' }, font: FONT },
            anchor: undefined,
            placement: undefined,
            entityIndex: 0,
            positionedCandidates: [
                {
                    box: { x: x - width / 2, y: y - 10, width, height: 20 },
                    unbounded: true,
                    fitTo: { anchor: { x, y, textAlign: 'center', textBaseline: 'middle' }, padding, outline },
                },
            ],
        };
    };

    const placeOne = (datum: PointLabelDatum, obstacles: LabelObstacle[] = []) =>
        placeLabels(new Map([['s', seriesLabels([datum], { alwaysShow: false })]]), bounds, 0, obstacles).get('s')!;

    const outlineObstacle = (outline: ItemOutline, sourceId: string, entityIndex: number): LabelObstacle => ({
        kind: 'outline',
        box: outline.bounds,
        outline,
        category: 'shape',
        sourceId,
        entityIndex,
    });

    it('fits the text to the room its item has at the anchor', () => {
        const [placed] = placeOne(outlineDatum('WWWWWWWWWW', 100, 150, item));
        expect(placed.text).toBe('WWWWW…');
        expect(placed.x).toBeGreaterThanOrEqual(70);
        expect(placed.x + placed.width).toBeLessThanOrEqual(130);
    });

    it('moves the whole text to the clear spot in its item nearest the anchor', () => {
        const blocker: LabelObstacle = { kind: 'rect', box: { x: 85, y: 140, width: 30, height: 20 } };
        const [placed] = placeOne(outlineDatum('WWW', 100, 150, item), [blocker]);
        expect(placed).toMatchObject({ text: 'WWW', x: 85, y: 120, offsetX: 0, offsetY: -20 });
    });

    it('moves no more of the text than its maxWidth allows', () => {
        const blocker: LabelObstacle = { kind: 'rect', box: { x: 85, y: 140, width: 30, height: 20 } };
        const datum = outlineDatum('WWW', 100, 150, item);
        const policy = { overflowStrategy: 'ellipsis', maxWidth: 20 } as const;
        const [placed] = placeOne({ ...datum, fit: { ...datum.fit!, policy } }, [blocker]);
        expect(placed.width).toBeLessThanOrEqual(20);
    });

    it('moves a box its item does not hold inside it', () => {
        const [placed] = placeOne(outlineDatum('WW', 100, 55, item));
        expect(placed).toMatchObject({ text: 'WW', y: 50, offsetY: 5 });
    });

    it('is never blocked by its own item', () => {
        const [placed] = placeOne(outlineDatum('WWW', 100, 150, item), [outlineObstacle(item, 's', 0)]);
        expect(placed).toMatchObject({ text: 'WWW', offsetX: 0, offsetY: 0 });
    });

    it('collides with another item by its drawn shape, not its bounds', () => {
        // A column leaning across the label's bounds, whose drawn shape passes to one side of it.
        const leaning = new ColumnOutline().set(100, 300, -1.88, -1.78, 10, 50, 250, 0, 1000);
        const [placed] = placeOne(outlineDatum('WWW', 100, 150, item), [outlineObstacle(leaning, 'other', 0)]);
        expect(boxCollides(leaning.bounds, placed.x, placed.y, placed.width, placed.height)).toBe(true);
        expect(placed).toMatchObject({ offsetX: 0, offsetY: 0 });
    });

    it('fits a boxed block to the narrowest band it spans, so the box it draws fits too', () => {
        // Each line fits the band it sits in, but the box round the block reaches past the disc unless every
        // line is held to the block's narrowest band, as only that whole block fits.
        const disc = new SectorOutline().set(200, 200, {
            startAngle: 0,
            endAngle: 2 * Math.PI,
            innerRadius: 0,
            outerRadius: 42,
        });
        const datum = outlineDatum('WW WWWWW WW', 200, 200, disc);
        const policy = { wrapping: 'on-space', overflowStrategy: 'ellipsis', boxed: true } as const;
        const [placed] = placeOne({ ...datum, fit: { ...datum.fit!, policy } });
        expect(placed.text).toBe('WW\nWWWWW\nWW');
        expect(disc.contains(placed, 0)).toBe(true);
    });

    // 30px across, from y = 50 to y = 250.
    const narrow = upright(100, 300, 30, 50, 250);

    it('moves the wrapped text whole to the spot in its item nearest the anchor that holds it', () => {
        // Too narrow for 'WW WW' on one line anywhere, and 5px from the end at the anchor, too short for any line.
        const datum = outlineDatum('WW WW', 100, 245, narrow);
        const policy = { wrapping: 'on-space', overflowStrategy: 'ellipsis' } as const;
        const [placed] = placeOne({ ...datum, fit: { ...datum.fit!, policy } });
        expect(placed).toMatchObject({ text: 'WW\nWW', y: 200, height: 40, offsetX: 0, offsetY: -25 });
        expect(narrow.contains(placed, 0)).toBe(true);
    });

    it('keeps preserved text its item holds nowhere, overflowing the item but clear of other items', () => {
        const datum = outlineDatum('WWWWWW', 100, 150, narrow);
        const preserved = { ...datum, fit: { ...datum.fit!, policy: {} } };
        expect(placeOne(preserved)).toMatchObject([{ text: 'WWWWWW', x: 70, width: 60, offsetY: 0 }]);
        const beside = upright(125, 300, 20, 50, 250);
        expect(placeOne(preserved, [outlineObstacle(beside, 'other', 0)])).toEqual([]);
    });

    it('gives up text to clear another item it cannot move away from', () => {
        // A strip covering the right of the item along its whole height.
        const strip = upright(130, 400, 20, 100, 400);
        const [placed] = placeOne(outlineDatum('WWWWWW', 100, 150, item), [outlineObstacle(strip, 'other', 0)]);
        expect(placed.text).toMatch(/…$/);
        expect(placed.x + placed.width).toBeLessThanOrEqual(120);
    });
});

describe('placeLabels multi-line labels', () => {
    const bounds: BoxBounds = { x: 0, y: 0, width: 400, height: 400 };
    const font = { fontSize: 12, fontFamily: 'sans-serif' };
    // Two centred lines, 60px then 20px wide and 20px tall each, in a 60 × 40 box at (100, 100).
    const box: BoxBounds = { x: 100, y: 100, width: 60, height: 40 };
    const twoLines = (lineLayout?: PointLabelDatum['lineLayout'], at = box): PointLabelDatum => ({
        point: { x: 0, y: 0, size: 0 },
        label: { text: 'abcdef\nab', width: at.width, height: at.height },
        anchor: undefined,
        placement: undefined,
        alwaysShow: false,
        positionedCandidates: [{ box: at }],
        lineLayout,
    });
    const centred = { font, align: 'center' } as const;
    // Inside the box beside the short second line, clear of both lines.
    const besideShortLine = shapeObstacle(102, 125, 15, 10);
    const place = (datum: PointLabelDatum, obstacles: LabelObstacle[]) =>
        placeLabels(new Map([['s', seriesLabels([datum])]]), bounds, 5, obstacles).get('s')!;

    it('collides by its box without a line layout', () => {
        expect(place(twoLines(), [besideShortLine])).toHaveLength(0);
    });

    it('collides by each line with a line layout', () => {
        const [placed] = place(twoLines(centred), [besideShortLine]);
        expect(placed.lines).toEqual([0, -10, 30, 10, 0, 10, 10, 10]);
    });

    it('still collides where a line overlaps', () => {
        expect(place(twoLines(centred), [shapeObstacle(125, 125, 10, 10)])).toHaveLength(0);
    });

    it('turns its lines by the layout rotation', () => {
        // A quarter turn stands the lines side by side, leaving the box's top-left corner empty.
        const turned: BoxBounds = { x: 110, y: 90, width: 40, height: 60 };
        const nearTopLeft = shapeObstacle(112, 102, 6, 6);
        expect(place(twoLines({ ...centred, rotation: 90 }, turned), [nearTopLeft])).toHaveLength(1);
        expect(place(twoLines(centred, turned), [nearTopLeft])).toHaveLength(0);
    });

    it('blocks later labels by its lines once placed', () => {
        const later: PointLabelDatum = {
            point: { x: 0, y: 0, size: 0 },
            label: { text: 'x', width: 15, height: 10 },
            anchor: undefined,
            placement: undefined,
            alwaysShow: false,
            positionedCandidates: [{ box: besideShortLine.box }],
        };
        const placeAfter = (first: PointLabelDatum) =>
            placeLabels(
                new Map([
                    ['first', seriesLabels([first])],
                    ['later', seriesLabels([later])],
                ]),
                bounds,
                5,
                []
            ).get('later')!;

        expect(placeAfter(twoLines())).toHaveLength(0);
        expect(placeAfter(twoLines(centred))).toHaveLength(1);
    });

    it('overlaps another placed label by its lines', () => {
        const [boxed] = place(twoLines(), []);
        const [lined] = place(twoLines(centred), []);
        const [beside] = place(
            {
                ...twoLines(),
                label: { text: 'x', width: 15, height: 10 },
                positionedCandidates: [{ box: besideShortLine.box }],
            },
            []
        );
        expect(placedLabelsOverlap(beside, boxed, 0)).toBe(true);
        expect(placedLabelsOverlap(beside, lined, 0)).toBe(false);
        expect(placedLabelsOverlap(lined, beside, 0)).toBe(false);
        expect(placedLabelsOverlap(boxed, lined, 0)).toBe(true);
    });

    it('collides by the lines a candidate draws in place of the label text', () => {
        const refitted = (lines?: CandidateLines): PointLabelDatum => ({
            ...twoLines(CANDIDATE_LINE_LAYOUT),
            label: { text: 'abcdefab', width: box.width, height: box.height },
            positionedCandidates: [{ box, lines }],
        });
        expect(place(refitted(), [besideShortLine])).toHaveLength(0);
        expect(place(refitted({ text: 'abcdef\nab', font, align: 'center' }), [besideShortLine])).toHaveLength(1);
    });

    it.each([
        ['box', true, 0],
        ['lines', false, 1],
    ] as const)('collides a fitted label without padding by its %s when boxed is %s', (_, boxed, count) => {
        const padding = { top: 0, right: 0, bottom: 0, left: 0 };
        const anchor = { x: 130, y: 120, textAlign: 'center', textBaseline: 'middle' } as const;
        const fitted: PointLabelDatum = {
            ...twoLines(CANDIDATE_LINE_LAYOUT),
            fit: { text: 'abcdef\nab', policy: {}, font, boxPadding: padding, boxed, boundByRegion: false },
            positionedCandidates: [{ box, fitTo: { anchor, padding, boxed, font } }],
        };
        expect(place(fitted, [besideShortLine])).toHaveLength(count);
    });

    describe('on the compass path', () => {
        // Centred on its point: the same 60 × 40 box at (100, 100), placed without positioned candidates.
        const atPoint = (lineLayout?: PointLabelDatum['lineLayout']): PointLabelDatum => ({
            ...twoLines(lineLayout),
            point: { x: 130, y: 120, size: 0 },
            positionedCandidates: undefined,
        });
        // Right of centre beside the short line: clear of it left-aligned (100–120), on it right-aligned (140–160).
        const rightOfShortLine = shapeObstacle(142, 125, 10, 10);

        it.each([
            ['left', 1],
            ['right', 0],
        ] as const)('collides by lines aligned %s', (align, count) => {
            expect(place(atPoint({ font, align }), [rightOfShortLine])).toHaveLength(count);
        });

        it('collides by its box without a line layout', () => {
            expect(place(atPoint(), [rightOfShortLine])).toHaveLength(0);
        });
    });

    describe('turned 60°', () => {
        // The 60 × 40 box turned 60° about (130, 120); the right-aligned short line centres at (+1.34, +22.32),
        // outside both upright lines and outside the left-aligned short line at (−18.66, −12.32).
        const footprint: BoxBounds = { x: 97.68, y: 84.02, width: 64.64, height: 71.96 };
        const onTurnedRightAlignedLine = shapeObstacle(130.34, 141.32, 2, 2);

        it.each([
            ['right', 0],
            ['left', 1],
        ] as const)('collides by lines aligned %s where they are turned to', (align, count) => {
            const turned = twoLines({ font, align, rotation: 60 }, footprint);
            expect(place(turned, [onTurnedRightAlignedLine])).toHaveLength(count);
        });

        it('control: upright lines aligned right leave the point clear', () => {
            const upright = twoLines({ font, align: 'right' }, footprint);
            expect(place(upright, [onTurnedRightAlignedLine])).toHaveLength(1);
        });
    });

    it('collides a single-line label by its box, with a line layout or without', () => {
        const oneLine = (lineLayout?: PointLabelDatum['lineLayout']): PointLabelDatum => ({
            ...twoLines(lineLayout, { x: 100, y: 100, width: 60, height: 20 }),
            label: { text: 'abcdef', width: 60, height: 20 },
        });
        const cornerOverlap = shapeObstacle(158, 118, 10, 10);
        const corner = shapeObstacle(161, 121, 10, 10);
        expect(place(oneLine(centred), [cornerOverlap])).toEqual(place(oneLine(), [cornerOverlap]));
        expect(place(oneLine(centred), [cornerOverlap])).toHaveLength(0);
        const [placed] = place(oneLine(centred), [corner]);
        expect(placed.lines).toBeUndefined();
    });

    it('collides lines a shrink wraps by the rotation they are drawn at, not an earlier label’s', () => {
        const padding = { top: 0, right: 0, bottom: 0, left: 0 };
        const text = 'WW WW';
        const anchor = { x: 200, y: 190, textAlign: 'center', textBaseline: 'middle' } as const;
        // Two lines turned a quarter, placed first and clear of everything.
        const turnedEarlier = twoLines({ ...centred, rotation: 90 }, { x: 20, y: 20, width: 40, height: 60 });
        // One line that the obstacle on its right shrinks into two upright lines, 20 × 40 at (190, 170).
        const wrapped: PointLabelDatum = {
            point: { x: 0, y: 0, size: 0 },
            label: { text, width: 50, height: 20 },
            anchor: undefined,
            placement: undefined,
            alwaysShow: false,
            lineLayout: CANDIDATE_LINE_LAYOUT,
            fit: {
                text,
                policy: { wrapping: 'on-space', overflowStrategy: 'ellipsis' },
                font,
                boxPadding: padding,
                boundByRegion: false,
            },
            positionedCandidates: [{ box: { x: 175, y: 180, width: 50, height: 20 }, fitTo: { anchor, padding } }],
        };
        const fromTheRight = shapeObstacle(215, 180, 30, 20);
        // On the drawn first line, clear of the lines turned a quarter.
        const onFirstLine = shapeObstacle(196, 171, 8, 6);
        const placeBoth = (obstacles: LabelObstacle[]) =>
            placeLabels(new Map([['s', seriesLabels([turnedEarlier, wrapped])]]), bounds, 0, obstacles).get('s')!;

        expect(placeBoth([fromTheRight]).map((placed) => placed.text)).toEqual(['abcdef\nab', 'WW\nWW']);
        expect(placeBoth([fromTheRight, onFirstLine]).map((placed) => placed.text)).toEqual(['abcdef\nab']);
    });
});
