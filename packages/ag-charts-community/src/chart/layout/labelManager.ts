import {
    BBox,
    type BoxBounds,
    type CandidateStyleResolver,
    type DynamicContext,
    type LabelMarkers,
    type LabelObstacle,
    type NormalisedPaddingOptions,
    type PlacedLabel,
    type PointLabelDatum,
    type PositionedCandidateResolver,
    type SeriesLabelDefaults,
    type SeriesLabels,
    isPointLabelDatum,
    labelsAvoidAxisLabels,
    placeLabels,
    placedLabelObstacle,
    placedLabelsOverlap,
} from 'ag-charts-core';

import type { ChartRegistry } from '../../module/moduleContext';

/**
 * Anything taking part in a label solve. A source contributes obstacles whether or not it places
 * labels of its own, so a module owning fixed, user-authored labels can reserve their space without
 * pretending to be a series.
 *
 * `id` shares a namespace with series ids and keys the placement result, so a registered source must
 * qualify its own (e.g. `crossLines:<axisId>`).
 */
export interface LabelSource {
    readonly id: string;
    readonly usesPlacedLabels: boolean;
    /** Increments on every invalidation of the label inputs; lets placement skip unchanged ones. */
    readonly nodeDataVersion: number;
    /** `seriesRect` is the placement space's canvas origin; series already work in it and ignore it. */
    getLabelObstacles?(seriesRect: BBox): LabelObstacle[] | undefined;
    /** Its obstacles are axis labels, which only opted-in labels avoid, so other solves skip the source. */
    readonly axisLabelObstacles?: boolean;
    /** Registered sources solve in ascending rank, so a lower rank's movable labels claim a placement first; `0` when unset. */
    readonly solveRank?: number;
}

/**
 * A source whose own labels the engine places. `ISeries` satisfies it structurally; a source reaches
 * this path only via {@link LabelSource.usesPlacedLabels}.
 */
export interface PlacedLabelSource<TLabel = unknown> extends LabelSource {
    getLabelData(seriesRect: BBox): PointLabelDatum[];
    getLabelDefaults?(): SeriesLabelDefaults | undefined;
    getLabelCandidateStyler?(): CandidateStyleResolver | undefined;
    getLabelCandidateResolver?(): PositionedCandidateResolver | undefined;
    /** Markers drawn without labels of their own, which other labels avoid. */
    getLabelMarkers?(): LabelMarkers | undefined;
    /**
     * Returns `true` when the placement invalidates the layout it was solved in. Labels arrive out of
     * `getLabelData` order (single-placement kept labels solve first), so match them by `datum`.
     */
    updatePlacedLabelData?(labels: PlacedLabel<TLabel>[], seriesRect: BBox): boolean | void;
    /** Freezes what the re-layout for an invalidating placement must not decide again. */
    holdLabelPlacements?(hold: boolean): void;
}

function placesLabels(source: LabelSource): source is PlacedLabelSource {
    return source.usesPlacedLabels;
}

function bySolveRank(a: LabelSource, b: LabelSource) {
    return (a.solveRank ?? 0) - (b.solveRank ?? 0);
}

function isImmovable(d: PointLabelDatum) {
    return d.neverDrop === true && d.positionedCandidates?.length === 1;
}

const IMMOVABLE_SUFFIX = ':immovable';

function otherLabelObstacles(placed: Map<string, PlacedLabel[]>, sourceId: string): LabelObstacle[] {
    const obstacles: LabelObstacle[] = [];
    for (const [id, labels] of placed) {
        if (id === sourceId) continue;
        for (const label of labels) {
            if (label.datum.obstacle !== false) obstacles.push(placedLabelObstacle(label));
        }
    }
    return obstacles;
}

function overlapsAvoidedLabel(
    label: PlacedLabel,
    placed: Map<string, PlacedLabel[]>,
    sourceId: string,
    defaults: SeriesLabelDefaults | undefined
): boolean {
    const avoid = label.datum.avoid ?? defaults?.avoid;
    const { labelGroup } = label.datum;
    // The engine grows the label's box by the threshold, so a label that close counts as overlapping.
    const threshold = label.datum.threshold ?? defaults?.threshold ?? 0;
    for (const [id, others] of placed) {
        if (id === sourceId) continue;
        for (const other of others) {
            const { datum } = other;
            if (datum.obstacle === false || avoid?.[datum.obstacleCategory ?? 'label'] !== true) continue;
            if (labelGroup != null && datum.labelGroup === labelGroup) continue;
            if (placedLabelsOverlap(label, other, threshold)) return true;
        }
    }
    return false;
}

function seriesLabels(source: PlacedLabelSource, datums: PointLabelDatum[]): SeriesLabels {
    return {
        datums,
        defaults: source.getLabelDefaults?.(),
        resolveCandidateStyle: source.getLabelCandidateStyler?.(),
        resolveCandidate: source.getLabelCandidateResolver?.(),
        markers: source.getLabelMarkers == null ? undefined : () => source.getLabelMarkers?.(),
    };
}

/** Each source's rank in the at-rest paint order, keyed by source id; higher is drawn over lower. */
type PaintOrder = ReadonlyMap<string, number>;

/**
 * Identity of the placement inputs: each source's node-data version (label data and obstacles both
 * derive from node data) and paint rank, the layout bounds and the pixel ratio custom marker shapes are
 * traced at. Unchanged between two updates means placement would produce the same result.
 */
function placementSignature(
    sources: LabelSource[],
    bounds: BoxBounds,
    avoidsAxisLabels: boolean,
    paintOrder: PaintOrder | undefined,
    pixelRatio: number
): string {
    let ids = '';
    for (const source of sources) {
        if (source.axisLabelObstacles === true && !avoidsAxisLabels) continue;
        ids += `${source.id}:${source.nodeDataVersion}:${paintOrder?.get(source.id) ?? ''};`;
    }
    return `${ids}|${bounds.x},${bounds.y},${bounds.width},${bounds.height}|${pixelRatio}`;
}

// A source replaced under the same id can restart at the same node-data version, so the signature alone misses it.
function sameSources(sources: LabelSource[], previous: LabelSource[] | undefined): boolean {
    return previous?.length === sources.length && sources.every((source, index) => source === previous[index]);
}

export class LabelManager {
    private labelData: Map<string, SeriesLabels> = new Map();
    private lastPlacementSignature?: string;
    private lastPlacedLabels?: Map<string, PlacedLabel[]>;
    private lastSources?: LabelSource[];
    private readonly sources = new Map<string, LabelSource>();
    private rankedSources: LabelSource[] = [];
    private holdingPlacements = false;
    private avoidsAxisLabels = false;

    constructor(private readonly ctx: DynamicContext<ChartRegistry>) {}

    registerSource(source: LabelSource) {
        this.sources.set(source.id, source);
        this.rankSources();
    }

    /** A source may only drop its own entry: a mini-chart axis shares its id with the live main-chart one. */
    unregisterSource(id: string, source?: LabelSource) {
        if (source != null && this.sources.get(id) !== source) return;
        this.sources.delete(id);
        this.rankSources();
    }

    private rankSources() {
        this.rankedSources = Array.from(this.sources.values()).toSorted(bySolveRank);
    }

    /** Returns whether the chart must lay out again for a placement that invalidated its layout. */
    updateLabels(
        visibleSources: PlacedLabelSource[],
        padding: NormalisedPaddingOptions,
        seriesRect = BBox.zero,
        seriesAreaPadding: NormalisedPaddingOptions = padding,
        paintOrder?: () => PaintOrder
    ): boolean {
        // A label allowed outside the series area must get at least the room one kept inside it does.
        const left = Math.max(padding.left, seriesAreaPadding.left);
        const top = Math.max(padding.top, seriesAreaPadding.top);
        const bounds = {
            x: -left,
            y: -top,
            width: seriesRect.width + left + Math.max(padding.right, seriesAreaPadding.right),
            height: seriesRect.height + top + Math.max(padding.bottom, seriesAreaPadding.bottom),
        };
        const allSources: LabelSource[] = [...this.rankedSources, ...visibleSources];
        const placedLabelSources = allSources.filter(placesLabels);

        // Nothing places labels, so gathering obstacles and running placement would be wasted work.
        if (placedLabelSources.length === 0) {
            this.labelData.clear();
            this.lastPlacementSignature = undefined;
            this.lastPlacedLabels = undefined;
            this.lastSources = undefined;
            this.holdingPlacements = false;
            this.avoidsAxisLabels = false;
            return false;
        }

        // SERIES_UPDATE also fires on hover/highlight, where the placement inputs are unchanged, so
        // reuse the cached solve; it is still re-applied below to refresh per-datum highlight styling.
        const { avoidsAxisLabels } = this;
        const order = paintOrder?.();
        const { pixelRatio } = this.ctx.scene;
        let signature = placementSignature(allSources, bounds, avoidsAxisLabels, order, pixelRatio);
        let placedLabels = this.lastPlacedLabels;
        const sourcesReplaced = !sameSources(allSources, this.lastSources);
        if (placedLabels == null || sourcesReplaced || signature !== this.lastPlacementSignature) {
            placedLabels = this.computePlacement(placedLabelSources, allSources, bounds, seriesRect, order, pixelRatio);
            if (this.avoidsAxisLabels !== avoidsAxisLabels) {
                signature = placementSignature(allSources, bounds, this.avoidsAxisLabels, order, pixelRatio);
            }
            this.lastPlacementSignature = signature;
            this.lastPlacedLabels = placedLabels;
        }
        this.lastSources = allSources;

        let invalidated = false;
        for (const source of placedLabelSources) {
            invalidated =
                source.updatePlacedLabelData?.(placedLabels.get(source.id) ?? [], seriesRect) === true || invalidated;
        }

        // One re-layout per update, held across every source so that none can invalidate it again.
        const hold = invalidated && !this.holdingPlacements;
        if (hold || this.holdingPlacements) {
            for (const source of placedLabelSources) {
                source.holdLabelPlacements?.(hold);
            }
        }
        this.holdingPlacements = hold;
        return hold;
    }

    /**
     * Solves `source`'s labels on their own, for a layout that must reserve room for them before the
     * chart-wide solve runs. Leaves the cached placement untouched.
     */
    measureLabels(source: PlacedLabelSource, seriesRect: BBox): PlacedLabel[] {
        const labelData = source.getLabelData(seriesRect);
        if (labelData.length === 0 || !labelData.every(isPointLabelDatum)) return [];
        const labels = seriesLabels(source, labelData);
        const bounds = { x: 0, y: 0, width: seriesRect.width, height: seriesRect.height };
        const obstacles = () => source.getLabelObstacles?.(seriesRect) ?? [];
        const { scene, renderDeadline } = this.ctx;
        const data = new Map([[source.id, labels]]);
        return (
            placeLabels(data, bounds, 5, obstacles, undefined, scene.pixelRatio, renderDeadline).get(source.id) ?? []
        );
    }

    private computePlacement(
        placedLabelSources: PlacedLabelSource[],
        allSources: LabelSource[],
        bounds: BoxBounds,
        seriesRect: BBox,
        paintOrder: PaintOrder | undefined,
        pixelRatio: number
    ): Map<string, PlacedLabel[]> {
        // Placement is greedy in iteration order, so the map must be rebuilt in source order rather
        // than mutated: a re-shown series has to reclaim its original slot, not land at the end.
        const previous = this.labelData;
        // A registered source's kept label with one placement cannot move, so it is solved before any label that can.
        const immovable = new Map<string, SeriesLabels>();
        const rest = new Map<string, SeriesLabels>();
        for (const source of placedLabelSources) {
            const labelData = source.getLabelData(seriesRect);
            if (!labelData.every(isPointLabelDatum)) {
                const carried = previous.get(source.id);
                if (carried != null) {
                    rest.set(source.id, carried);
                }
            } else if (this.sources.get(source.id) === source && labelData.some(isImmovable)) {
                immovable.set(source.id + IMMOVABLE_SUFFIX, seriesLabels(source, labelData.filter(isImmovable)));
                const movable = labelData.filter((d) => !isImmovable(d));
                rest.set(source.id, seriesLabels(source, movable));
            } else {
                rest.set(source.id, seriesLabels(source, labelData));
            }
        }
        this.labelData = new Map([...immovable, ...rest]);

        const avoidsAxisLabels = labelsAvoidAxisLabels(this.labelData);
        this.avoidsAxisLabels = avoidsAxisLabels;

        // Every visible series can contribute entity obstacles (bar rects, sectors, markers) that
        // any labels must avoid, even series that don't place labels of their own.
        function gatherObstacles() {
            const obstacles: LabelObstacle[] = [];
            for (const source of allSources) {
                if (source.axisLabelObstacles === true && !avoidsAxisLabels) continue;
                const sourceObstacles = source.getLabelObstacles?.(seriesRect);
                if (sourceObstacles == null) continue;
                for (const obstacle of sourceObstacles) {
                    obstacles.push(obstacle);
                }
            }
            return obstacles;
        }

        const placed = placeLabels(
            this.labelData,
            bounds,
            5,
            gatherObstacles,
            paintOrder,
            pixelRatio,
            this.ctx.renderDeadline
        );
        for (const immovableId of immovable.keys()) {
            const labels = placed.get(immovableId);
            placed.delete(immovableId);
            if (labels == null) continue;
            const id = immovableId.slice(0, -IMMOVABLE_SUFFIX.length);
            placed.set(id, [...labels, ...(placed.get(id) ?? [])]);
        }
        this.resolveAgainstLaterLabels(placedLabelSources, placed, bounds, gatherObstacles, paintOrder, pixelRatio);
        return placed;
    }

    /**
     * Registered sources solve before series, so their labels chose without the labels placed after them.
     * Re-solves each source with a label overlapping one it avoids, against every other label as placed.
     */
    private resolveAgainstLaterLabels(
        placedLabelSources: PlacedLabelSource[],
        placed: Map<string, PlacedLabel[]>,
        bounds: BoxBounds,
        gatherObstacles: () => LabelObstacle[],
        paintOrder: PaintOrder | undefined,
        pixelRatio: number
    ) {
        for (const source of placedLabelSources) {
            if (this.sources.get(source.id) !== source) continue;
            const labels = placed.get(source.id);
            if (labels == null || labels.length === 0) continue;
            const defaults = source.getLabelDefaults?.();
            if (!labels.some((label) => overlapsAvoidedLabel(label, placed, source.id, defaults))) continue;

            const datums = labels.map((label) => label.datum);
            const obstacles = () => [...gatherObstacles(), ...otherLabelObstacles(placed, source.id)];
            const data = new Map([[source.id, seriesLabels(source, datums)]]);
            // The other sources' markers drawn without labels block the re-solve as they did the solve.
            for (const other of placedLabelSources) {
                if (other === source || other.getLabelMarkers == null) continue;
                data.set(other.id, { datums: [], markers: () => other.getLabelMarkers?.() });
            }
            const { renderDeadline } = this.ctx;
            const resolved = placeLabels(data, bounds, 5, obstacles, paintOrder, pixelRatio, renderDeadline).get(
                source.id
            );
            if (resolved != null) placed.set(source.id, resolved);
        }
    }
}
