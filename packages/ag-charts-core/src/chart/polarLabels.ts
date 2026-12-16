import type { PaddingOptions } from 'ag-charts-types';

import type { BoxBounds } from '../geometry/boxBounds';
import type { ItemOutline } from '../geometry/itemOutline';
import { type LabelLineAlign, type LabelLineLayout, labelLineAlign } from '../geometry/labelLines';
import {
    type CandidateFitTarget,
    type CandidateLabelStyle,
    type LabelAvoidance,
    type LabelFitDescriptor,
    type LabelObstacle,
    type OrientationAnchor,
    type PlacedLabel,
    type PointLabelDatum,
    type PositionedLabelCandidate,
    isPointLabelDatum,
} from '../geometry/labelPlacement';
import type { NormalisedTextOrSegments } from '../options/normalised/normalisedCommonOptions';
import { BBox } from '../scene/bbox';
import { Text } from '../scene/shape/text';
import type { SizedPoint } from '../types/scene';
import type { FontOptions } from '../types/text';

/** A polar series label, anchored relative to the series centre. The label solve writes back what it drew. */
export interface PolarLabelDatum {
    readonly x: number;
    readonly y: number;
    readonly text: NormalisedTextOrSegments;
    readonly textAlign: CanvasTextAlign;
    readonly textBaseline: CanvasTextBaseline;
    fittedText?: NormalisedTextOrSegments;
    fittedFontSize?: number;
    /** How far the solve moved the label from `(x, y)` to draw it. */
    offsetX?: number;
    offsetY?: number;
    placed?: boolean;
}

/** How a polar label collides, from its series' `collision` options, and the item it sits in. */
export interface PolarLabelCollision {
    /** What the label avoids; nothing when unset, so it holds its position. */
    readonly avoid?: LabelAvoidance;
    readonly alwaysShow: boolean;
    readonly threshold?: number;
    /** The datum whose sector or column holds the label, which it never avoids. */
    readonly entityIndex: number;
    /** The series area, when the label must stay inside it. */
    readonly region?: BoxBounds;
    /** The node the label's `itemStyler` is resolved for. */
    readonly styleDatum?: unknown;
}

/** The room a fitted polar label fits to: a container, or the outline of its item. */
export type PolarFitTarget = Pick<CandidateFitTarget, 'container' | 'outline' | 'inset' | 'anchored'>;

export interface PolarLabelStyle {
    readonly font: FontOptions;
    readonly boxPadding: Required<PaddingOptions>;
    /** Drawn in a box, which it collides by rather than by its lines. */
    readonly boxed: boolean;
    readonly fit?: (text: NormalisedTextOrSegments) => LabelFitDescriptor | undefined;
}

interface PolarPointLabelDatum extends PointLabelDatum {
    readonly target: PolarLabelDatum;
    /** Where the label is anchored, absolute. */
    readonly origin: OrientationAnchor;
    readonly styleDatum?: unknown;
}

function isPolarPointLabelDatum(datum: unknown): datum is PolarPointLabelDatum {
    return isPointLabelDatum(datum) && 'target' in datum;
}

// Polar labels hold their position: they avoid nothing, yet every other label sees them.
const FIXED_LABEL_COLLISIONS: LabelAvoidance = {
    marker: false,
    label: false,
    shape: false,
    seriesArea: false,
    axisLabel: false,
};

/**
 * Label solve input for labels drawn at `(centreX, centreY)` plus each label's own offset, each in the style
 * `styleOf` resolves for its node; a node without a style draws no label.
 */
export function polarLabelData<
    TNode extends { readonly label?: PolarLabelDatum; readonly point?: Readonly<SizedPoint> },
>(
    nodeData: Iterable<TNode>,
    styleOf: (node: TNode) => PolarLabelStyle | undefined,
    centreX: number,
    centreY: number
): PointLabelDatum[] {
    const data: PointLabelDatum[] = [];
    for (const node of nodeData) {
        const { label, point } = node;
        if (label == null) continue;
        const style = styleOf(node);
        if (style != null) data.push(polarLabelDatum(label, style, centreX, centreY, point));
    }
    return data;
}

/**
 * Label solve input for one label drawn at `(centreX, centreY)` plus its own offset; `fit` overrides the style's.
 * Without a `collision` the label holds its position and avoids nothing.
 */
export function polarLabelDatum(
    label: PolarLabelDatum,
    style: PolarLabelStyle,
    centreX: number,
    centreY: number,
    point?: Readonly<SizedPoint>,
    fitTarget?: PolarFitTarget,
    fit?: LabelFitDescriptor,
    collision?: PolarLabelCollision
): PointLabelDatum {
    const { font, boxPadding: padding, boxed } = style;
    const { text, textAlign, textBaseline } = label;
    const anchor = { x: centreX + label.x, y: centreY + label.y, textAlign, textBaseline };
    const box = polarLabelBox(text, anchor, font, padding);
    const labelFit = fit ?? style.fit?.(text);
    const fitTo = labelFit && { ...fitTarget, anchor, padding, boxed };
    const datum: PolarPointLabelDatum = {
        target: label,
        origin: anchor,
        styleDatum: collision?.styleDatum,
        point: { x: centreX + (point?.x ?? label.x), y: centreY + (point?.y ?? label.y), size: point?.size ?? 0 },
        label: { text, width: box.width, height: box.height },
        fit: labelFit,
        anchor: undefined,
        placement: undefined,
        avoid: collision?.avoid ?? FIXED_LABEL_COLLISIONS,
        alwaysShow: collision?.alwaysShow,
        threshold: collision?.threshold,
        entityIndex: collision?.entityIndex,
        // A never-drop fit refuses a bare ellipsis, which a kept label should still draw.
        neverDrop: labelFit == null && (collision?.alwaysShow ?? true),
        positionedCandidates: [
            collision?.region == null
                ? { box, unbounded: true, fitTo }
                : { box, region: collision.region, flushToRegion: false, fitTo },
        ],
        lineLayout: boxed ? undefined : sharedLineLayout(font, labelLineAlign(textAlign)),
    };
    return datum;
}

function polarLabelBox(
    text: NormalisedTextOrSegments,
    anchor: OrientationAnchor,
    font: FontOptions,
    padding: Required<PaddingOptions>
): BoxBounds {
    const { textAlign, textBaseline } = anchor;
    const glyph = Text.measureBBox(text, anchor.x, anchor.y, { font, textAlign, textBaseline });
    return {
        x: glyph.x - padding.left,
        y: glyph.y - padding.top,
        width: glyph.width + padding.left + padding.right,
        height: glyph.height + padding.top + padding.bottom,
    };
}

/** The node a polar label's `itemStyler` is resolved for, when its series gave one. */
export function polarLabelStyleDatum(datum: PointLabelDatum): unknown {
    return isPolarPointLabelDatum(datum) ? datum.styleDatum : undefined;
}

/** `candidate` measured and fitted in the `style` its label's `itemStyler` resolved, or as it is without one. */
export function restylePolarCandidate(
    datum: PointLabelDatum,
    candidate: PositionedLabelCandidate,
    style: CandidateLabelStyle | undefined
): PositionedLabelCandidate {
    if (style == null || !isPolarPointLabelDatum(datum)) return candidate;
    if (style.hidden === true) return { ...candidate, hidden: true };
    const { font, boxPadding: padding, boxed } = style;
    const box = polarLabelBox(datum.target.text, datum.origin, font, padding);
    const fitTo = candidate.fitTo && { ...candidate.fitTo, font, padding, boxed };
    return { ...candidate, box, size: box, fitTo };
}

/** A polar item's outline as a `shape` obstacle, owned by the datum it draws. */
export function polarOutlineObstacle(outline: ItemOutline, sourceId: string, entityIndex: number): LabelObstacle {
    return { kind: 'outline', box: outline.bounds, outline, category: 'shape', sourceId, entityIndex };
}

// OPTIMIZATION: one layout per style font and alignment, not one per datum.
const lineLayouts = new WeakMap<FontOptions, Partial<Record<LabelLineAlign, LabelLineLayout>>>();
function sharedLineLayout(font: FontOptions, align: LabelLineAlign): LabelLineLayout {
    let byAlign = lineLayouts.get(font);
    if (byAlign == null) {
        byAlign = {};
        lineLayouts.set(font, byAlign);
    }
    byAlign[align] ??= { font, align };
    return byAlign[align];
}

/** Records on each label whether the solve kept it, and the text and size it was fitted at. */
export function writePlacedPolarLabels(
    nodeData: Iterable<{ readonly label?: PolarLabelDatum }>,
    placed: readonly PlacedLabel<unknown>[]
) {
    for (const { label } of nodeData) {
        if (label != null) label.placed = false;
    }
    for (const label of placed) {
        const { datum, text, fontSize, offsetX = 0, offsetY = 0 } = label;
        if (!isPolarPointLabelDatum(datum)) continue;
        const { target } = datum;
        target.placed = true;
        target.fittedText = datum.fit == null ? undefined : text;
        target.fittedFontSize = fontSize;
        target.offsetX = offsetX;
        target.offsetY = offsetY;
    }
}

/** The label to draw for a node, or `undefined` when the solve dropped it. */
export function placedPolarLabel(label: PolarLabelDatum | undefined): PolarLabelDatum | undefined {
    return label?.placed === true ? label : undefined;
}

/** Room the placed labels take, relative to the series centre. */
export function polarLabelsBBox(
    placed: readonly PlacedLabel<unknown>[],
    centreX: number,
    centreY: number
): BBox | null {
    if (placed.length === 0) return null;
    return BBox.merge(placed.map(({ x, y, width, height }) => new BBox(x - centreX, y - centreY, width, height)));
}
