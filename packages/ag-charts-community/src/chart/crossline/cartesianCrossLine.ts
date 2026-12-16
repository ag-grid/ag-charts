import {
    BBox,
    Group,
    type LabelFit,
    PointerEvents,
    ROTATION_EPSILON,
    Range,
    type TextMeasurer,
    Transformable,
    TransformableText,
    type TurnedBounds,
    anchorRoom,
    availableExtent,
    bandRangeExpansion,
    cachedTextMeasurer,
    clampArray,
    createId,
    crossLineHitTolerance,
    findMinMax,
    fitKeptLabel,
    fitLabelText,
    fitLabelTextAutoSize,
    fontWithSize,
    freeTurnedRoom,
    hasRealChars,
    insideAnchorInsets,
    insideAnchorRoom,
    isInsideRangeAnchor,
    itemContentInset,
    itemStrokeDepth,
    resolveLabelAvoidance,
    resolveLabelFit,
    resolvePadding,
    toRadians,
    turnedRoom,
    unzoomedPosition,
    validateCrossLineValue,
} from 'ag-charts-core';
import type {
    BoxBounds,
    CanvasPoint,
    CrossLine,
    CrossLineLabelPosition,
    CrossLineType,
    DynamicContext,
    LabelLineLayout,
    NormalisedAxisCrossLineLabelOptions,
    NormalisedAxisCrossLineOptions,
    PointLabelDatum,
    PositionedLabelCandidate,
    RangeLabelAnchor,
    Scale,
} from 'ag-charts-core';
import type { AgCartesianAxisPosition, AgCrossLineListeners } from 'ag-charts-types';

import { rangeAlignment } from '../rangeAlignment';
import { resolveCrossLinePlacements } from './cartesianCrossLinePlacement';
import type { CrossLinesRegistry } from './crossLinesRegistry';

type PaddingSide = 'left' | 'right' | 'top' | 'bottom';
type Anchor = RangeLabelAnchor;

/** Mirrors an anchor across the cross line. Guards match `labelPaddingSide`, so the result cannot pad. */
function realignAnchor(anchor: Anchor, horizontal: boolean): Anchor {
    if (horizontal) {
        if (anchor.rangeH === -1 && anchor.labelH === 1) return { ...anchor, labelH: -1 };
        if (anchor.rangeH === 1 && anchor.labelH === -1) return { ...anchor, labelH: 1 };
    } else {
        if (anchor.rangeV === -1 && anchor.labelV === 1) return { ...anchor, labelV: -1 };
        if (anchor.rangeV === 1 && anchor.labelV === -1) return { ...anchor, labelV: 1 };
    }
    return anchor;
}

type NodeData = [number, number];
/** `rotated` is the band or series-area bound the text was fitted to, if any. */
type FittedLabel = { text: string; fontSize: number; rotated?: TurnedBounds };
type FitCache = FittedLabel & { measurer: TextMeasurer; key: string };

const DEFAULT_RANGE_FILL = '#c16068';

export class CartesianCrossLine implements CrossLine<NormalisedAxisCrossLineLabelOptions> {
    static readonly className = 'CrossLine';
    readonly internalId = createId(this);

    id?: string;
    enabled?: boolean;
    type!: CrossLineType;
    range?: [unknown, unknown];
    value?: unknown;
    fill: string = DEFAULT_RANGE_FILL;
    fillOpacity?: number;
    stroke?: string;
    strokeWidth?: number;
    strokeOpacity?: number;
    lineDash?: number[];
    private padding = 0;
    label!: NormalisedAxisCrossLineLabelOptions;
    listeners?: AgCrossLineListeners<unknown>;

    scale?: Scale<any, number> = undefined; // TODO: this type does not match the interface
    clippedRange: [number, number] = [-Infinity, Infinity];
    gridLength: number = 0;
    gridPadding: number = 0;
    containerBox?: BoxBounds = undefined;

    readonly rangeGroup = new Group({ name: this.internalId });
    readonly lineGroup = new Group({ name: this.internalId });
    readonly labelGroup = new Group({ name: this.internalId });
    private readonly crossLineRange = this.lineGroup.appendChild(new Range());
    private readonly crossLineLabel = this.labelGroup.appendChild(new TransformableText());

    private data: NodeData | undefined = undefined;
    /** Where {@link data} sits with the axis fully zoomed out, which the series-area bound is measured from. */
    private unzoomedData: NodeData | undefined = undefined;
    private startLine: boolean = false;
    private endLine: boolean = false;
    /** The last solve's verdict, which the next layout pads for. */
    private labelHidden = false;
    private paddedSide: PaddingSide | undefined = undefined;
    /** Hidden by a re-layout that padded for it, so later layouts keep that padding rather than flip again. */
    private labelPadsHidden = false;
    private relayingOut = false;
    private labelHeld = false;
    private anchors: Anchor[] | undefined = undefined;
    private anchorsResolvedFor = '';
    /** Index into {@link anchors} of the placement the label is drawn at. */
    private chosen = 0;
    private readonly candidateIndices = new Map<PositionedLabelCandidate, number>();
    private labelBounds: BBox | undefined = undefined;
    private fitted: FitCache | undefined = undefined;
    private heldFitted: FitCache | undefined = undefined;

    constructor(private readonly ctx: DynamicContext<CrossLinesRegistry>) {
        this.crossLineRange.pointerEvents = PointerEvents.None;
    }

    get position(): AgCartesianAxisPosition {
        return this.ctx.parent.position ?? 'top';
    }

    applyOptions(options: NormalisedAxisCrossLineOptions) {
        const { id, enabled, type, fill, fillOpacity, stroke, strokeWidth, strokeOpacity, lineDash, listeners } =
            options;
        this.id = id;
        this.enabled = enabled;
        this.type = type;
        this.range = options.type === 'range' ? options.range : undefined;
        this.value = options.type === 'line' ? options.value : undefined;
        this.fill = fill ?? DEFAULT_RANGE_FILL;
        this.fillOpacity = fillOpacity;
        this.stroke = stroke;
        this.strokeWidth = strokeWidth;
        this.strokeOpacity = strokeOpacity;
        this.lineDash = lineDash;
        this.padding = options.type === 'range' ? (options.padding ?? 0) : 0;
        this.listeners = listeners;
        this.label = { ...options.label };
        this.fitted = undefined;
        this.heldFitted = undefined;
        this.anchors = undefined;
        this.chosen = 0;
    }

    /**
     * Hit-tests a canvas-space point against this cross line's rendered line/fill and its label, widened
     * by {@link crossLineHitTolerance}. The `crossLineRange` node holds the geometry for both the `line`
     * (stroke) and `range` (fill) variants; its bbox is transformed into canvas space to match the
     * pointer coordinates carried by pointer events.
     */
    containsPoint(point: CanvasPoint): boolean {
        const bbox = this.getLineHitBox();
        if (bbox == null) {
            return false;
        }

        if (bbox.containsPoint(point.canvasX, point.canvasY)) {
            return true;
        }

        // The label is only rendered under the same conditions `updateNodes` applies, so an
        // unlabelled cross line must not report a hit on its zero-sized label node.
        return this.getLabelBox()?.containsPoint(point.canvasX, point.canvasY) ?? false;
    }

    /** The canvas-space box enclosing both regions {@link containsPoint} tests, for the keyboard focus proxy. */
    computeFocusBounds(): BBox | undefined {
        const lineBox = this.getLineHitBox();
        if (lineBox == null) return;

        const labelBox = this.getLabelBox();
        return labelBox == null ? lineBox : BBox.merge([lineBox, labelBox]);
    }

    /** The rendered line/fill in canvas space, widened by {@link crossLineHitTolerance}. */
    private getLineHitBox(): BBox | undefined {
        const group = this.type === 'range' ? this.rangeGroup : this.lineGroup;
        if (!this.enabled || this.data == null || !group.visible) return;

        const tolerance = crossLineHitTolerance(this.strokeWidth);
        return Transformable.toCanvas(this.crossLineRange).clone().grow(tolerance);
    }

    private _isRange: boolean | undefined = undefined;
    update(visible: boolean) {
        const { enabled, type, data, scale } = this;
        if (!scale || !enabled || !visible || !validateCrossLineValue(this, scale) || data == null) {
            this.rangeGroup.visible = false;
            this.lineGroup.visible = false;
            this.labelGroup.visible = false;
            return;
        }

        this.rangeGroup.visible = visible;
        this.lineGroup.visible = visible;
        this.labelGroup.visible = visible;
        this.updateNodes();

        const isRange = type === 'range';
        if (isRange !== this._isRange) {
            if (isRange) {
                this.rangeGroup.appendChild(this.crossLineRange);
            } else {
                this.lineGroup.appendChild(this.crossLineRange);
            }
        }
        this._isRange = isRange;
    }

    calculateLayout(visible: boolean) {
        this.data = undefined;
        this.unzoomedData = undefined;
        this.labelBounds = undefined;

        if (!visible) return;

        const { type, range, value, scale, clippedRange, strokeWidth = 0 } = this;
        if (!scale) return;

        const { bandwidth, rangePadding } = bandRangeExpansion(scale);

        const [clipMin, clipMax] = findMinMax(clippedRange);

        let yStart: number;
        let yEnd: number;
        let clampedYStart: number;
        let clampedYEnd: number;
        let inView: boolean;
        let inDomain = true;
        if (type === 'line') {
            const offset = bandwidth / 2;
            yStart = scale.convert(value as any) + offset;
            yEnd = Number.NaN;
            clampedYStart = scale.convert(value as any, { clamp: true }) + offset;
            clampedYEnd = Number.NaN;

            inView = !(yStart > clipMax + bandwidth || yStart < clipMin - bandwidth);
            inDomain = yStart === clampedYStart;
        } else if (range) {
            const [r0, r1] = range;
            const [startAlignment, endAlignment] = rangeAlignment(r0, r1);

            yStart = scale.convert(r0 as any, { alignment: startAlignment });
            yEnd = scale.convert(r1 as any, { alignment: endAlignment });
            clampedYStart = scale.convert(r0 as any, { clamp: true, alignment: startAlignment });
            clampedYEnd = scale.convert(r1 as any, { clamp: true, alignment: endAlignment });

            if (clampedYStart > clampedYEnd) {
                [clampedYStart, clampedYEnd] = [clampedYEnd, clampedYStart];
                [yStart, yEnd] = [yEnd, yStart];
            }

            // Both ends clamped onto the same scale bound means the range lies wholly outside the domain.
            const clampedAway = clampedYStart === clampedYEnd && clampedYStart !== yStart && clampedYEnd !== yEnd;
            if (clampedAway) {
                return;
            }

            if (Number.isFinite(yStart)) {
                clampedYStart -= rangePadding;
            }

            if (Number.isFinite(yEnd)) {
                yEnd += bandwidth;
                clampedYEnd += bandwidth + rangePadding;
            }

            inView = !(clampedYStart >= clipMax || clampedYEnd <= clipMin);
        } else {
            return;
        }

        if (!inView && !inDomain) return;
        // Kept out of view too, so a label that reserves its space still pads the chart for it.
        this.unzoomedData = [this.unzoomedPosition(clampedYStart), this.unzoomedPosition(clampedYEnd)];
        if (!inView) return;

        clampedYStart = clampArray(clampedYStart, clippedRange);
        clampedYEnd = clampArray(clampedYEnd, clippedRange);

        if (yStart - rangePadding >= clampedYStart) yStart -= rangePadding;
        if (yEnd + rangePadding <= clampedYEnd) yEnd += rangePadding;

        this.startLine = strokeWidth > 0 && yStart >= clampedYStart && yStart <= clampedYStart + rangePadding;
        this.endLine = strokeWidth > 0 && yEnd >= clampedYEnd - bandwidth - rangePadding && yEnd <= clampedYEnd;

        this.data = [clampedYStart, clampedYEnd];
        // Read by the chart padding, which is collected before the nodes update.
        this.labelBounds = this.bandBounds();
    }

    getLabelBox(): BBox | undefined {
        if (this.crossLineLabel.visible) return this.labelFootprint();
    }

    /** Taken from the drawn node, so whatever `positionLabel` and `clipLabelText` settled on is reserved. */
    private labelFootprint(): BBox | undefined {
        if (!this.hasFittedText() || !this.labelGroup.visible) return;

        return Transformable.toCanvas(this.crossLineLabel);
    }

    get keepsLabel(): boolean {
        return this.label.collision?.alwaysShow ?? true;
    }

    getLabelDatum(seriesRect: BBox): PointLabelDatum | undefined {
        if (this.labelHeld || !this.labelGroup.visible) return;

        const { collision } = this.label;
        const keep = this.keepsLabel;
        // Not themed, as the cross-line theme also reaches polar axes; outer labels sit outside the series area.
        const seriesArea = collision?.collideWith?.seriesArea === false;
        const axisLabel = collision?.collideWith?.axisLabels === false;
        const avoid = {
            ...resolveLabelAvoidance(collision ?? { alwaysShow: true }),
            seriesArea,
            axisLabel,
        };

        // A re-layout settles the placement already chosen rather than choosing again.
        const indices = this.relayingOut ? [this.chosen] : Array.from(this.resolvedAnchors.keys());
        const sole = indices.length === 1;
        const lineLayout = this.labelLineLayout();
        const positionedCandidates: PositionedLabelCandidate[] = [];
        let firstAnchor: Anchor | undefined;
        this.candidateIndices.clear();
        for (const index of indices) {
            const anchor = this.anchorAt(index);
            if (!this.hasFittedText(anchor)) continue;
            const footprint = this.footprintAt(index);
            const candidateBox = {
                x: footprint.x - seriesRect.x,
                y: footprint.y - seriesRect.y,
                width: footprint.width,
                height: footprint.height,
            };
            const fitted = lineLayout == null ? undefined : this.fittedLabel(anchor);
            // Already the rotated footprint, so it carries no rotation for the engine to inflate it by again.
            const candidate: PositionedLabelCandidate = {
                box: candidateBox,
                region: keep && sole ? undefined : this.labelRegion(seriesRect, seriesArea, candidateBox, anchor, sole),
                flushToRegion: false,
                lines: fitted && { text: fitted.text, font: fontWithSize(this.label, fitted.fontSize) },
            };
            this.candidateIndices.set(candidate, index);
            positionedCandidates.push(candidate);
            firstAnchor ??= anchor;
        }

        if (firstAnchor == null) return;
        // The drawn placement may have no text to fit, while a fallback does.
        const drawn = this.labelFootprint();
        const { width, height } = drawn ?? positionedCandidates[0].box;
        const text = drawn == null ? this.fittedLabel(firstAnchor).text : (this.crossLineLabel.text ?? '');
        return {
            point: { x: 0, y: 0, size: 0 },
            label: { text, width, height },
            anchor: undefined,
            placement: undefined,
            alwaysShow: keep ? undefined : false,
            neverDrop: keep,
            obstacleCategory: 'crossLineLabel',
            avoid,
            threshold: collision?.threshold,
            positionedCandidates,
            lineLayout,
        };
    }

    /** A label drawn without a border or fill collides by its lines; their footprint boxes are already turned. */
    private labelLineLayout(): LabelLineLayout | undefined {
        if (this.crossLineLabel.hasBoxing()) return;
        return { align: 'center', rotation: this.label.rotation ?? 0 };
    }

    private labelRegion(
        seriesRect: BBox,
        seriesArea: boolean,
        box: BoxBounds,
        anchor: Anchor,
        sole: boolean
    ): BoxBounds | undefined {
        if (seriesArea) return { x: 0, y: 0, width: seriesRect.width, height: seriesRect.height };
        if (!sole && this.insideBand(anchor)) {
            const band = Transformable.toCanvas(this.crossLineRange);
            const { x, y } = this.bandInsets();
            const { spacing } = this.label;
            const [left, right] = insideAnchorInsets(anchor.rangeH, spacing, x[0], x[1]).map((gap) => Math.max(gap, 0));
            const [top, bottom] = insideAnchorInsets(anchor.rangeV, spacing, y[0], y[1]).map((gap) => Math.max(gap, 0));
            return {
                x: band.x + left - seriesRect.x,
                y: band.y + top - seriesRect.y,
                width: Math.max(0, band.width - left - right),
                height: Math.max(0, band.height - top - bottom),
            };
        }
        const { containerBox } = this;
        const side = this.paddingSideOf(anchor);
        const unpadded = side != null && side !== this.paddedSide;
        if (containerBox == null) return unpadded ? box : undefined;
        const { width, height } = containerBox;
        const region = { x: containerBox.x - seriesRect.x, y: containerBox.y - seriesRect.y, width, height };
        if (!unpadded) return region;

        // Laid out without padding for it, an outer label is tested against the room that padding would give it.
        const extent = this.paddingExtent(side, anchor, true) ?? 0;
        if (side === 'left' || side === 'right') region.width += extent;
        else region.height += extent;
        if (side === 'left') region.x -= extent;
        if (side === 'top') region.y -= extent;
        return region;
    }

    /** A label fitted to the room at its anchor is laid out at another placement to measure it there. */
    private footprintAt(index: number): BoxBounds {
        if (index === this.chosen) return Transformable.toCanvas(this.crossLineLabel);
        if (this.label.overflow !== 'clip-text' && !this.fitsPerAnchor) {
            const box = Transformable.toCanvas(this.crossLineLabel);
            const offset = this.labelOffset(this.anchorAt(index));
            return { x: box.x + offset.x, y: box.y + offset.y, width: box.width, height: box.height };
        }

        const { chosen } = this;
        this.chosen = index;
        this.layoutLabel();
        const footprint = Transformable.toCanvas(this.crossLineLabel);
        this.chosen = chosen;
        this.layoutLabel();
        return footprint;
    }

    /** Canvas offset of the label drawn at `anchor` from where it is drawn now. */
    private labelOffset(anchor: Anchor): { x: number; y: number } {
        const { labelBounds, labelGroup } = this;
        const bbox = this.crossLineLabel.getBBox();
        if (labelBounds == null || bbox == null) return { x: 0, y: 0 };
        const from = this.labelPoint(labelBounds, this.anchor, bbox);
        const to = this.labelPoint(labelBounds, anchor, bbox);
        const start = Transformable.toCanvasPoint(labelGroup, from.x, from.y);
        const end = Transformable.toCanvasPoint(labelGroup, to.x, to.y);
        return { x: end.canvasX - start.canvasX, y: end.canvasY - start.canvasY };
    }

    /** Returns whether the last layout padded for a different verdict or placement, so the chart must lay out again. */
    applyLabelPlacement(hidden: boolean, candidate?: PositionedLabelCandidate): boolean {
        const index = candidate == null ? undefined : this.candidateIndices.get(candidate);
        if (index != null && index !== this.chosen) {
            this.chosen = index;
            this.layoutLabel();
        }
        this.labelHidden = hidden;
        this.crossLineLabel.visible = !hidden;
        if (!hidden) {
            this.labelPadsHidden = false;
        } else if (this.relayingOut && this.paddedSide != null) {
            this.labelPadsHidden = true;
        }
        return this.paddedSide !== (this.padsForLabel ? this.labelPaddingSide : undefined);
    }

    private get padsForLabel(): boolean {
        return !this.labelHidden || this.labelPadsHidden;
    }

    /** A held hidden label sits the re-layout out, as it was laid out unpadded. */
    holdLabelPlacement(hold: boolean) {
        this.relayingOut = hold;
        this.labelHeld = hold && this.labelHidden;
    }

    private unzoomedPosition(position: number): number {
        return unzoomedPosition(position, this.scale?.range ?? this.clippedRange, this.clippedRange);
    }

    private bandBounds([r0, r1]: NodeData = this.data ?? [0, 0]): BBox {
        const { position, gridLength, gridPadding } = this;

        const dr = Number.isFinite(r1) ? r1 - r0 : 0;
        // Mirror the grid line padding pattern (see cartesianAxis.ts calculateTickLayout).
        const direction = position === 'bottom' || position === 'right' ? -1 : 1;
        const crossStart = Math.min(direction * gridPadding, direction * (gridLength + gridPadding));

        switch (position) {
            case 'top':
            case 'bottom':
                return new BBox(r0, crossStart, dr, gridLength);
            case 'left':
            case 'right':
                return new BBox(crossStart, r0, gridLength, dr);
        }
    }

    private updateNodes() {
        const bounds = this.bandBounds();
        this.updateRangeNode(bounds);

        this.labelBounds = bounds;
        this.crossLineLabel.visible = !this.labelHidden;
        this.layoutLabel();
    }

    private layoutLabel() {
        const { label, labelBounds } = this;
        if (labelBounds == null || label.enabled === false || label.text == null || label.text === '') return;
        this.updateLabel();
        if (label.overflow === 'clip-text') {
            this.clipLabelText(labelBounds);
        }
        this.positionLabel(labelBounds);
    }

    private updateRangeNode(bounds: BBox) {
        const {
            type,
            position,
            crossLineRange,
            startLine,
            endLine,
            fill,
            fillOpacity,
            stroke,
            strokeWidth,
            strokeOpacity,
            lineDash,
        } = this;

        crossLineRange.x1 = bounds.x;
        crossLineRange.x2 = bounds.x + bounds.width;
        crossLineRange.y1 = bounds.y;
        crossLineRange.y2 = bounds.y + bounds.height;
        crossLineRange.horizontal = position === 'top' || position === 'bottom';

        crossLineRange.startLine = startLine;
        crossLineRange.endLine = endLine;

        crossLineRange.fill = type === 'range' ? fill : undefined;
        crossLineRange.fillOpacity = fillOpacity ?? 1;

        crossLineRange.stroke = stroke;
        crossLineRange.strokeWidth = strokeWidth ?? 1;
        crossLineRange.strokeOpacity = strokeOpacity ?? 1;
        crossLineRange.lineDash = lineDash;
    }

    private updateLabel() {
        const { crossLineLabel, label } = this;

        if (label.text == null || label.text === '') return;

        const { text, fontSize } = this.fittedLabel();
        crossLineLabel.fill = label.color;
        crossLineLabel.text = text;
        crossLineLabel.rotation = toRadians(label.rotation ?? 0);
        crossLineLabel.textAlign = 'center';
        crossLineLabel.textBaseline = 'middle';
        crossLineLabel.setFont(fontWithSize(label, fontSize));
        crossLineLabel.setBoxing(label);
    }

    /**
     * The label fitted at `anchor`. Keyed on the measurer, which a web font load replaces, and on the bounds.
     * `held` fits it to the padding budget rather than the padding reserved, which is what the label pads the chart for.
     */
    private fittedLabel(anchor: Anchor = this.anchor, held = false): FittedLabel {
        const { label } = this;
        const measurer = cachedTextMeasurer(label);
        const policy = resolveLabelFit(label, !this.keepsLabel);
        const fit = policy == null ? undefined : this.boundLabel(policy, anchor, held);
        const key = fit?.rotated == null ? '' : `${fit.rotated.width}:${fit.rotated.height}`;
        const cached = held ? this.heldFitted : this.fitted;
        if (cached?.measurer === measurer && cached.key === key) return cached;

        const text = label.text ?? '';
        const fitted = fitLabelTextAutoSize(text, fit, label);
        const kept =
            fit != null && this.keepsLabel && hasRealChars(text) && !hasRealChars(fitted.text)
                ? fitKeptLabel(text, fit, label)
                : {
                      text: typeof fitted.text === 'string' ? fitted.text : text,
                      fontSize: fitted.fontSize ?? label.fontSize,
                      rotated: fit?.rotated,
                  };
        const entry = { ...kept, measurer, key };
        if (held) this.heldFitted = entry;
        else this.fitted = entry;
        return entry;
    }

    /** The fit bound differs between placements, so each is laid out to measure it. */
    private get fitsPerAnchor(): boolean {
        return resolveLabelFit(this.label, !this.keepsLabel) != null;
    }

    private boundLabel(fit: LabelFit, anchor: Anchor, held: boolean): LabelFit {
        const rotated = this.insideBand(anchor)
            ? this.bandTurnedBounds(fit, anchor)
            : this.seriesAreaTurnedBounds(fit, anchor, held);
        return rotated == null ? fit : { ...fit, rotated, hideOverflowingEllipsis: true };
    }

    /**
     * The room the series and axis areas leave from the anchor, or the chart can pad on the side the label grows out to.
     * Measured zoomed out and before the label pads the chart, so zoom, pan and padding never rewrap it.
     */
    private seriesAreaTurnedBounds(
        fit: Pick<LabelFit, 'maxWidth'>,
        anchor: Anchor,
        held: boolean
    ): TurnedBounds | undefined {
        const labelRoom = this.ctx.parent.labelRoom;
        const { unzoomedData, label } = this;
        const clipped = label.overflow === 'clip-text';
        if (fit.maxWidth != null || clipped || labelRoom == null || unzoomedData == null) return;

        const band = this.bandBounds(unzoomedData);
        const [areaStart, areaEnd] = findMinMax(this.clippedRange);
        const area = this.bandBounds([areaStart, areaEnd]);
        const { pad, xPaddingDiff, yPaddingDiff } = this.labelAnchorOffsets();
        const side = this.paddingSideOf(anchor);
        const spacing = this.boxed ? pad : 2 * pad;
        // Drawn, the label keeps within the padding it was held to, which the chart reserves for it.
        const heldExtent = side == null || held ? undefined : this.paddingExtent(side, anchor, true);
        const outer = side == null ? 0 : (heldExtent ?? labelRoom.outer[side]) - spacing;
        const { across } = labelRoom;
        const roomX =
            side === 'left' || side === 'right'
                ? outer
                : anchorRoom(
                      anchor.rangeH,
                      anchor.labelH,
                      pad,
                      band.x,
                      band.width,
                      xPaddingDiff,
                      area.x - across.left,
                      area.x + area.width + across.right
                  );
        const roomY =
            side === 'top' || side === 'bottom'
                ? outer
                : anchorRoom(
                      anchor.rangeV,
                      anchor.labelV,
                      pad,
                      band.y,
                      band.height,
                      yPaddingDiff,
                      area.y - across.top,
                      area.y + area.height + across.bottom
                  );

        return this.turnedRoom(roomX, roomY);
    }

    private turnedRoom(roomX: number, roomY: number): TurnedBounds {
        const { label } = this;
        return turnedRoom(roomX, roomY, label.rotation ?? 0, this.boxed ? resolvePadding(label.padding) : undefined);
    }

    /** The room the visible band leaves a turned label inside it; an explicit bound frees that dimension of it. */
    private bandTurnedBounds(fit: Pick<LabelFit, 'maxWidth' | 'maxHeight'>, anchor: Anchor): TurnedBounds | undefined {
        const { labelBounds: band } = this;
        if (band == null) return;

        const { pad, xPaddingDiff, yPaddingDiff } = this.labelAnchorOffsets();
        const { x, y } = this.bandInsets();
        const roomX = insideAnchorRoom(anchor.rangeH, pad, band.x, band.width, xPaddingDiff, x[0], x[1]);
        const roomY = insideAnchorRoom(anchor.rangeV, pad, band.y, band.height, yPaddingDiff, y[0], y[1]);
        return freeTurnedRoom(this.turnedRoom(roomX, roomY), fit.maxWidth != null, fit.maxHeight != null);
    }

    /** False once the fit has erased the text of a label that `collision.alwaysShow: false` lets hide. */
    private hasFittedText(anchor: Anchor = this.anchor, held = false): boolean {
        const { label } = this;
        if (label.enabled === false || label.text == null || label.text === '') return false;
        return this.fittedLabel(anchor, held).text !== '';
    }

    private get horizontal(): boolean {
        return this.position === 'left' || this.position === 'right';
    }

    /** The placements to try in order, resolved for the axis the cross line is on and the text direction. */
    private get resolvedAnchors(): Anchor[] {
        const { horizontal, type, label } = this;
        const { domManager, logger } = this.ctx;
        const rtl = domManager.isRtl;
        const key = `${horizontal}:${rtl}`;
        if (this.anchors == null || this.anchorsResolvedFor !== key) {
            this.anchors = resolveCrossLinePlacements(label.placement, {
                type,
                horizontal,
                rtl,
                warn: (message) => logger.warnOnce(message),
            });
            this.anchorsResolvedFor = key;
        }
        return this.anchors;
    }

    private anchorAt(index: number): Anchor {
        const anchors = this.resolvedAnchors;
        const anchor = anchors[index] ?? anchors[0];
        if (this.label.overflow !== 'realign-text') return anchor;
        return realignAnchor(anchor, this.horizontal);
    }

    private get anchor(): Anchor {
        return this.anchorAt(this.chosen);
    }

    private insideBand(anchor: Anchor): boolean {
        return this.type === 'range' && isInsideRangeAnchor(anchor);
    }

    /** How far an inside label is held in from the low and high ends of the band on each axis, clear of its lines. */
    private bandInsets(): { x: [number, number]; y: [number, number] } {
        const { padding, stroke, strokeWidth, startLine, endLine } = this;
        const depth = itemStrokeDepth(stroke, strokeWidth, true);
        const across = itemContentInset(padding, 0);
        const along: [number, number] = [
            itemContentInset(padding, startLine ? depth : 0),
            itemContentInset(padding, endLine ? depth : 0),
        ];
        return this.horizontal ? { x: [across, across], y: along } : { x: along, y: [across, across] };
    }

    /** The gap the label keeps from the point it is pinned to on each axis: inside the band, at least its inset. */
    private anchorGaps(anchor: Anchor): { x: number; y: number } {
        const { spacing } = this.label;
        if (!this.insideBand(anchor)) return { x: spacing, y: spacing };
        const { x, y } = this.bandInsets();
        const [left, right] = insideAnchorInsets(anchor.rangeH, spacing, x[0], x[1]);
        const [top, bottom] = insideAnchorInsets(anchor.rangeV, spacing, y[0], y[1]);
        return { x: anchor.rangeH === -1 ? left : right, y: anchor.rangeV === -1 ? top : bottom };
    }

    /** Matches `Text.setBoxing`, but readable before the label has been laid out. */
    private get boxed() {
        const { fill, border } = this.label;
        return fill != null || (border?.enabled === true && border.stroke != null);
    }

    /** Offsets `positionLabel` applies to the anchor point, shared so both agree on where the box sits. */
    private labelAnchorOffsets() {
        const { padding, spacing } = this.label;
        // Asymmetric box insets shift the text within its box, so the anchor is corrected to keep the box in place.
        const insets = typeof padding === 'number' || !this.boxed ? undefined : padding;
        return {
            pad: spacing,
            xPaddingDiff: insets == null ? 0 : (insets.right ?? 0) - (insets.left ?? 0),
            yPaddingDiff: insets == null ? 0 : (insets.bottom ?? 0) - (insets.top ?? 0),
        };
    }

    /**
     * Ellipsises a `'clip-text'` label to the chart container. Bounded from the anchor point, not the drawn
     * box: a box-relative bound moves as the text shortens, so it would never settle.
     */
    private clipLabelText(bounds: BBox) {
        const { crossLineLabel, containerBox, label, anchor } = this;
        const { text } = label;
        if (containerBox == null || text == null || text === '') return;

        let bbox = crossLineLabel.getBBox();
        if (bbox == null) return;

        const { x, y, width, height } = containerBox;
        const container = Transformable.fromCanvas(this.labelGroup, new BBox(x, y, width, height));
        const { xPaddingDiff, yPaddingDiff } = this.labelAnchorOffsets();
        const gaps = this.anchorGaps(anchor);
        const anchorX = bounds.x + (bounds.width * (anchor.rangeH + 1)) / 2 - xPaddingDiff / 2;
        const anchorY = bounds.y + (bounds.height * (anchor.rangeV + 1)) / 2 - yPaddingDiff / 2;
        const availableX = availableExtent(anchorX, anchor.labelH, gaps.x, container.x, container.x + container.width);
        const availableY = availableExtent(anchorY, anchor.labelV, gaps.y, container.y, container.y + container.height);

        // The rotated footprint is affine in the text width, which keeps the boxing padding out of the solve.
        // It cannot bound the lines wrapping adds, so an overflowing wrapped label collapses to one line first.
        const { text: fittedText, fontSize, rotated } = this.fittedLabel();
        const font = fontWithSize(label, fontSize);
        const oneLine = (maxWidth: number | undefined) => {
            const fitted = fitLabelText(
                text,
                { maxWidth, wrapping: 'never', overflowStrategy: 'ellipsis', rotated },
                font
            );
            return typeof fitted === 'string' ? fitted : text;
        };
        let lineText = fittedText;
        if (fittedText.includes('\n') && (bbox.width > availableX || bbox.height > availableY)) {
            lineText = oneLine(label.maxWidth);
            crossLineLabel.text = lineText;
            bbox = crossLineLabel.getBBox();
            if (bbox == null) return;
        }

        const textWidth = cachedTextMeasurer(font).measureLines(lineText).width;
        const cos = Math.abs(Math.cos(crossLineLabel.rotation));
        const sin = Math.abs(Math.sin(crossLineLabel.rotation));
        // Only a direction the text actually extends along can bound it; the bound is not floored before
        // the minimum, so shrinking room keeps shortening the text instead of jumping back to full length.
        let maxWidth = Infinity;
        if (cos > ROTATION_EPSILON) {
            maxWidth = Math.min(maxWidth, (availableX - (bbox.width - textWidth * cos)) / cos);
        }
        if (sin > ROTATION_EPSILON) {
            maxWidth = Math.min(maxWidth, (availableY - (bbox.height - textWidth * sin)) / sin);
        }
        if (maxWidth >= textWidth) return;

        crossLineLabel.text = oneLine(Math.max(maxWidth, 0));
    }

    private labelPoint(bounds: BBox, anchor: Anchor, { width, height }: { width: number; height: number }) {
        const { xPaddingDiff, yPaddingDiff } = this.labelAnchorOffsets();
        const gaps = this.anchorGaps(anchor);
        const xOffset = width / 2 + gaps.x;
        const yOffset = height / 2 + gaps.y;
        return {
            x: bounds.x + (bounds.width * (anchor.rangeH + 1)) / 2 - xOffset * anchor.labelH - xPaddingDiff / 2,
            y: bounds.y + (bounds.height * (anchor.rangeV + 1)) / 2 - yOffset * anchor.labelV - yPaddingDiff / 2,
        };
    }

    private positionLabel(bounds: BBox) {
        const { crossLineLabel } = this;

        const bbox = crossLineLabel.getBBox();
        if (bbox == null) return;

        const { x, y } = this.labelPoint(bounds, this.anchor, bbox);
        crossLineLabel.x = x;
        crossLineLabel.y = y;
        crossLineLabel.rotationCenterX = x;
        crossLineLabel.rotationCenterY = y;
    }

    private computeLabelSize(anchor: Anchor, held: boolean): { width: number; height: number } | undefined {
        if (!this.hasFittedText(anchor, held)) return;
        const { label } = this;
        const { text, fontSize } = this.fittedLabel(anchor, held);
        const tempText = new TransformableText();
        tempText.setFont(fontWithSize(label, fontSize));
        tempText.text = text;
        tempText.rotation = toRadians(label.rotation ?? 0);
        tempText.textBaseline = 'middle';
        tempText.textAlign = 'center';
        tempText.setBoxing(label);

        const bbox = tempText.getBBox();
        if (bbox == null) return;

        const { width, height } = bbox;
        return { width, height };
    }

    private get labelPaddingSide(): PaddingSide | undefined {
        return this.paddingSideOf(this.anchor);
    }

    private paddingSideOf(anchor: Anchor): PaddingSide | undefined {
        // The theme supplies the default, but a cross line built without one must still pad as it always did.
        if ((this.label.overflow ?? 'pad-chart') !== 'pad-chart') return undefined;

        if (this.horizontal) {
            if (anchor.rangeH === -1 && anchor.labelH === 1) return 'left';
            if (anchor.rangeH === 1 && anchor.labelH === -1) return 'right';
        } else {
            if (anchor.rangeV === -1 && anchor.labelV === 1) return 'top';
            if (anchor.rangeV === 1 && anchor.labelV === -1) return 'bottom';
        }
        return undefined;
    }

    calculatePadding(into: Partial<Record<CrossLineLabelPosition, number>>) {
        this.paddedSide = undefined;
        const placed = this.label.reserveSpace ? this.unzoomedData : this.labelBounds;
        if (!this.padsForLabel || placed == null) return;

        const side = this.labelPaddingSide;
        if (side == null) return;

        const offset = this.paddingExtent(side, this.anchor, true);
        if (offset == null) return;

        into[side] = Math.max(into[side] ?? 0, offset);
        this.paddedSide = side;
    }

    private paddingExtent(side: PaddingSide, anchor: Anchor, held: boolean): number | undefined {
        const size = this.computeLabelSize(anchor, held);
        if (!size) return;

        const { spacing } = this.label;
        const horizontalSide = side === 'left' || side === 'right';
        const labelSize = horizontalSide ? size.width : size.height;
        // An unboxed label keeps its spacing clear on both sides; a boxed one is measured with its box.
        return Math.max(0, (this.boxed ? spacing : 2 * spacing) + labelSize);
    }
}
