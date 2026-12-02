import type { NormalisedTextOrSegments } from '../options/normalised/normalisedCommonOptions';
import type { Text } from '../scene/shape/text';
import { lineHeightAtSize } from '../text/textUtil';
import { type LabelFit, type RegionAlign, fitLabelTextOrOverflowAutoSize, hasRealChars } from '../text/textWrapper';
import type { FontOptions } from '../types/text';
import { type FitRegion, insetFitRegion } from './fitRegion';
import {
    type ItemLabelFit,
    type ItemLabelRefit,
    type ItemLabelRoom,
    type ItemLabelSource,
    drawnItemInset,
    itemContentInset,
    itemStrokeDepth,
    refitItemLabelRoom,
} from './itemPadding';
import {
    type LabelFitDescriptor,
    type PlacedLabel,
    type PointLabelDatum,
    placedInsideFitPolicy,
} from './labelPlacement';

/** How an item holds its labels in: the padding option and the inset it merged to with the resting stroke. */
export interface ItemLabelInsets {
    readonly padding: number;
    readonly inset: number;
    readonly centred: boolean;
}

/** {@link ItemLabelInsets} for an item drawn with `stroke` at rest; `centred` for a stroke centred on its outline. */
export function itemLabelInsets(
    padding: number,
    stroke: unknown,
    strokeWidth: number | undefined,
    centred = false
): ItemLabelInsets {
    return { padding, inset: itemLabelInset(padding, stroke, strokeWidth, centred), centred };
}

/** The `inset` of {@link itemLabelInsets} alone. */
export function itemLabelInset(padding: number, stroke: unknown, strokeWidth: number | undefined, centred = false) {
    return itemContentInset(padding, itemStrokeDepth(stroke, strokeWidth, centred));
}

/** Which way an anchored label's end moves in: `1` from the low side, `-1` from the high side, `0` when centred. */
function inwardOf(low: boolean, high: boolean): number {
    if (low) return 1;
    return high ? -1 : 0;
}

/** What a room keeps of the label the engine placed: the candidate it chose, its turn and any shrink. */
type PlacedItemLabel = Pick<PlacedLabel<unknown>, 'candidate' | 'rotation' | 'shrunkTo'>;

/**
 * The room the engine fitted an inside label into, capped by any room a collision shrank it into; `undefined`
 * for a candidate with no container. `spacing` is the gap an anchored end keeps from its item's edge.
 */
function placedItemLabelRoom(
    out: ItemLabelSource | undefined,
    insets: ItemLabelInsets,
    fit: LabelFitDescriptor,
    placed: PlacedItemLabel,
    spacing: number
): ItemLabelSource | undefined {
    const fitTo = placed.candidate?.fitTo;
    if (fitTo?.container == null) return undefined;
    const { container, shape } = fitTo;
    const { shrunkTo } = placed;
    // An anchored label faces the end it hangs off, so its alignment says which way that end moves in.
    const { textAlign, textBaseline } = fitTo.anchor;
    const room = out ?? {
        ...insets,
        text: fit.text,
        fit: fit.policy,
        fitOverflow: fit.fitOverflow,
        width: 0,
        height: 0,
        spacing: 0,
        anchorX: 0,
        anchorY: 0,
        shrunkWidth: undefined,
        shrunkHeight: undefined,
    };
    room.text = fit.text;
    room.fit = fit.policy;
    room.fitOverflow = fit.fitOverflow;
    // The room is kept in canvas axes, so a quarter-turned label's glyph width runs along its height.
    const turned = (placed.rotation ?? 0) % 180 !== 0;
    room.width = turned ? container.height : container.width;
    room.height = turned ? container.width : container.height;
    keepItemLabelShrink(room, placed);
    room.padding = insets.padding;
    room.inset = insets.inset;
    room.centred = insets.centred;
    room.spacing = spacing;
    room.anchorX = inwardOf(textAlign === 'left', textAlign === 'right');
    room.anchorY = inwardOf(textBaseline === 'top', textBaseline === 'bottom');
    room.refit =
        shape == null
            ? undefined
            : (inset) =>
                  refitToShape(
                      fit,
                      fit.policy,
                      fitTo.font ?? fit.font,
                      container,
                      shrunkTo,
                      shape,
                      fitTo.shapeAlign,
                      inset - insets.inset
                  );
    return room;
}

/** Caps `room` at the room a collision shrank its placed label into, which no re-fit outgrows. */
export function keepItemLabelShrink(room: ItemLabelRoom, placed: Pick<PlacedLabel<unknown>, 'rotation' | 'shrunkTo'>) {
    const { shrunkTo } = placed;
    // The room is kept in canvas axes, so a quarter-turned label's glyph width runs along its height.
    const turned = (placed.rotation ?? 0) % 180 !== 0;
    room.shrunkWidth = turned ? shrunkTo?.height : shrunkTo?.width;
    room.shrunkHeight = turned ? shrunkTo?.width : shrunkTo?.height;
}

/** `policy` held within any room a collision shrank `room`'s label into. */
export function withinShrunkRoom(policy: LabelFit, room: ItemLabelRoom): LabelFit {
    const { shrunkWidth, shrunkHeight } = room;
    if (shrunkWidth == null && shrunkHeight == null) return policy;
    return {
        ...policy,
        maxWidth: Math.min(policy.maxWidth ?? Infinity, shrunkWidth ?? Infinity),
        maxHeight: Math.min(policy.maxHeight ?? Infinity, shrunkHeight ?? Infinity),
    };
}

/**
 * Keeps `target`'s room for the label the engine placed while `insets` says its item's states restroke it, and drops
 * it otherwise. Only such a series keeps rooms, so other labels never grow the property.
 */
export function keepPlacedItemLabelRoom(
    target: { itemRoom?: ItemLabelSource },
    insets: ItemLabelInsets | undefined,
    fit: LabelFitDescriptor | undefined,
    placed: PlacedItemLabel,
    spacing: number
): void {
    if (insets == null && target.itemRoom == null) return;
    target.itemRoom =
        insets == null || fit == null ? undefined : placedItemLabelRoom(target.itemRoom, insets, fit, placed, spacing);
}

/** The part of an item's drawn style its in-item label re-fits to. */
export interface DrawnItemStroke {
    readonly stroke?: unknown;
    readonly strokeWidth?: number;
}

/**
 * Whether a series' in-item labels re-fit to the stroke an item styler draws at rest, the insets they keep against the
 * series stroke, and each item's resting style, resolved once until {@link invalidate}. States never move a label.
 */
export class ItemLabelRefitter<TItem extends { readonly datumIndex: number }, TStyle extends DrawnItemStroke> {
    private active: boolean | undefined;
    private readonly restingStyles = new Map<number, TStyle | undefined>();

    /** `resolveActive` says whether labels re-fit and `resolveResting` styles an item at rest, each read once. */
    constructor(
        private readonly resolveActive: () => boolean,
        private readonly resolveResting: (item: TItem) => TStyle | undefined
    ) {}

    /** Re-reads whether labels re-fit, and every resting style, on next use, as after the options or data change. */
    invalidate(): void {
        this.active = undefined;
        this.restingStyles.clear();
    }

    get enabled(): boolean {
        this.active ??= this.resolveActive();
        return this.active;
    }

    /** The insets a label keeps against its item's series stroke; `undefined` while labels do not re-fit. */
    insets(padding: number, stroke: unknown, strokeWidth: number | undefined, centred = false) {
        return this.enabled ? itemLabelInsets(padding, stroke, strokeWidth, centred) : undefined;
    }

    /** Records the style a pass drawing at rest drew `datumIndex` with, so {@link resting} need not resolve it. */
    seed(datumIndex: number, style: TStyle | undefined): void {
        this.restingStyles.set(datumIndex, style);
    }

    /** The style `item` is drawn with at rest. */
    resting(item: TItem): TStyle | undefined {
        const { datumIndex } = item;
        if (this.restingStyles.has(datumIndex)) return this.restingStyles.get(datumIndex);
        const style = this.resolveResting(item);
        this.restingStyles.set(datumIndex, style);
        return style;
    }
}

/**
 * Fits a label as the engine fitted it to its candidate's shape and container, each held `delta` further in, and
 * within any room a collision shrank it into. `limits` are the configured bounds, which the resting room's never
 * stand in for, so a thinner stroke can grow the label.
 */
function refitToShape(
    fit: Pick<LabelFitDescriptor, 'text' | 'policy' | 'fitOverflow'>,
    limits: Pick<LabelFit, 'maxWidth' | 'maxHeight'>,
    font: FontOptions,
    container: { width: number; height: number },
    shrunkTo: { readonly width: number; readonly height: number } | undefined,
    shape: FitRegion,
    shapeAlign: RegionAlign | undefined,
    delta: number
): ItemLabelFit | undefined {
    const { policy } = fit;
    const { text, fontSize } = fitLabelTextOrOverflowAutoSize(
        fit.text,
        {
            ...policy,
            maxWidth: Math.min(
                limits.maxWidth ?? Infinity,
                Math.max(0, container.width - 2 * delta),
                shrunkTo?.width ?? Infinity
            ),
            maxHeight: Math.min(
                limits.maxHeight ?? Infinity,
                Math.max(0, container.height - 2 * delta),
                shrunkTo?.height ?? Infinity
            ),
            region: insetFitRegion(shape, delta, delta),
            regionAlign: shapeAlign,
        },
        fit.fitOverflow,
        font
    );
    return hasRealChars(text) ? { text, fontSize } : undefined;
}

/**
 * The room a label was fitted into by `fit`, `width` by `height`, which it re-fits to as its item's edges move;
 * `anchorX` and `anchorY` say which edge, if any, it is aligned to (see {@link inwardOf}).
 */
export function itemLabelRoom(
    insets: ItemLabelInsets,
    text: NormalisedTextOrSegments,
    fit: LabelFit,
    width: number,
    height: number,
    anchorX = 0,
    anchorY = 0
): ItemLabelSource {
    const { padding, inset, centred } = insets;
    return { padding, inset, centred, text, fit, width, height, spacing: 0, anchorX, anchorY };
}

/**
 * The room the engine fitted an `inside` label of a marker into, fitted as the series fits the marker it is drawn
 * as and within any room a collision shrank it into; `undefined` for a label placed elsewhere or without `insets`.
 */
export function placedInsideMarkerLabelRoom(
    insets: ItemLabelInsets | undefined,
    placed: PlacedLabel<PointLabelDatum>
): ItemLabelSource | undefined {
    const { fit } = placed.datum;
    const base = fit?.insideMarker?.base;
    if (insets == null || fit == null || base == null || placed.placement !== 'inside') return undefined;
    const policy = placedInsideFitPolicy(placed.datum, fit);
    const { text, font, fitOverflow } = fit;
    const { shrunkTo } = placed;
    const { region, maxWidth = Infinity, maxHeight = Infinity } = policy;
    const room = itemLabelRoom(insets, text, base, maxWidth, maxHeight);
    room.fitOverflow = fitOverflow;
    room.shrunkWidth = shrunkTo?.width;
    room.shrunkHeight = shrunkTo?.height;
    if (region != null) {
        const container = { width: maxWidth, height: maxHeight };
        room.refit = (inset) =>
            refitToShape(
                { text, policy, fitOverflow },
                base,
                font,
                container,
                shrunkTo,
                region,
                policy.regionAlign,
                inset - insets.inset
            );
    }
    return room;
}

/** A label fitted by `fit` within a `width` by `height` room as well as its own bounds. */
export function fitItemLabelToRect(
    text: NormalisedTextOrSegments,
    fit: LabelFit,
    fitOverflow: LabelFit | undefined,
    font: FontOptions,
    width: number,
    height: number
): { text: NormalisedTextOrSegments; fontSize: number } {
    const bounded = {
        ...fit,
        maxWidth: Math.min(fit.maxWidth ?? Infinity, width),
        maxHeight: Math.min(fit.maxHeight ?? Infinity, height),
    };
    const { text: fitted, fontSize = font.fontSize } = fitLabelTextOrOverflowAutoSize(text, bounded, fitOverflow, font);
    return { text: fitted, fontSize };
}

type RefitTextNode = Pick<Text, 'text' | 'fontSize' | 'lineHeight' | 'x' | 'y' | 'getTextMeasureBBox'>;

/**
 * How a label node sits on its room: `aligned` when its text alignment faces the room's anchored ends, `free` when
 * it is drawn from a fixed corner, and `turned` when it is also quarter-turned about its glyph-box centre.
 */
export type ItemLabelLayout = 'aligned' | 'free' | 'turned';

const itemLabelRefit: ItemLabelRefit = { width: 0, height: 0, shiftX: 0, shiftY: 0 };
/** The last fit each shaped re-fit gave, so a label re-fits only when its item's drawn stroke changes depth. */
const shapedRefits = new WeakMap<object, { inset: number; fit: ItemLabelFit | undefined }>();
/** The last fit each rect room gave, kept on the same terms as {@link shapedRefits}. */
const rectRefits = new WeakMap<
    ItemLabelSource,
    {
        text: NormalisedTextOrSegments;
        fit: LabelFit;
        fitOverflow: LabelFit | undefined;
        font: FontOptions;
        width: number;
        height: number;
        fitted: { text: NormalisedTextOrSegments; fontSize: number };
    }
>();
const turnedLabelRoom = { width: 0, height: 0 };

/**
 * Re-fits a label node drawn at its resting fit to the room its item's drawn stroke leaves, when that stroke moves
 * an edge of the room. A label not `aligned` to its room is moved by what its drawn extent changed.
 */
export function refitItemLabelNode(
    textNode: RefitTextNode,
    room: ItemLabelSource,
    stroke: unknown,
    strokeWidth: number | undefined,
    font: FontOptions,
    layout: ItemLabelLayout = 'aligned'
): void {
    if (!refitItemLabelRoom(room, stroke, strokeWidth, itemLabelRefit)) return;
    if (room.refit != null) {
        refitShapedItemLabelNode(textNode, room, room.refit, drawnItemInset(room, stroke, strokeWidth), font);
        return;
    }
    const turned = layout === 'turned';
    let glyphRoom: { width: number; height: number } = itemLabelRefit;
    if (turned) {
        turnedLabelRoom.width = itemLabelRefit.height;
        turnedLabelRoom.height = itemLabelRefit.width;
        glyphRoom = turnedLabelRoom;
    }
    const before = layout === 'aligned' ? undefined : textNode.getTextMeasureBBox();
    const { text, fontSize } = rectRefit(room, glyphRoom, font);
    textNode.text = text;
    textNode.fontSize = fontSize;
    textNode.lineHeight = lineHeightAtSize(font, fontSize);
    let { shiftX, shiftY } = itemLabelRefit;
    if (before != null) {
        const after = textNode.getTextMeasureBBox();
        const acrossX0 = turned ? before.height : before.width;
        const acrossX1 = turned ? after.height : after.width;
        const acrossY0 = turned ? before.width : before.height;
        const acrossY1 = turned ? after.width : after.height;
        shiftX += drawnEdgeShift(room.anchorX, before.x, before.width, acrossX0, after.x, after.width, acrossX1);
        shiftY += drawnEdgeShift(room.anchorY, before.y, before.height, acrossY0, after.y, after.height, acrossY1);
    }
    textNode.x += shiftX;
    textNode.y += shiftY;
}

/** `room`'s label fitted to `glyphRoom`, from the last fit when nothing it was fitted from has changed. */
function rectRefit(room: ItemLabelSource, glyphRoom: { width: number; height: number }, font: FontOptions) {
    const { width, height } = glyphRoom;
    let last = rectRefits.get(room);
    if (
        last?.text !== room.text ||
        last.fit !== room.fit ||
        last.fitOverflow !== room.fitOverflow ||
        last.width !== width ||
        last.height !== height ||
        !sameFont(last.font, font)
    ) {
        const { text, fit, fitOverflow } = room;
        const fitted = fitItemLabelToRect(text, fit, fitOverflow, font, width, height);
        const { fontStyle, fontWeight, fontFamily, lineHeight } = font;
        const fontKey = { fontSize: font.fontSize, fontStyle, fontWeight, fontFamily, lineHeight };
        last = { text, fit, fitOverflow, font: fontKey, width, height, fitted };
        rectRefits.set(room, last);
    }
    return last.fitted;
}

function sameFont(a: FontOptions, b: FontOptions): boolean {
    return (
        a.fontSize === b.fontSize &&
        a.fontFamily === b.fontFamily &&
        a.fontStyle === b.fontStyle &&
        a.fontWeight === b.fontWeight &&
        a.lineHeight === b.lineHeight
    );
}

/**
 * Re-fits a label to its item's own shape at the inset the drawn stroke leaves. A fit that does not place the label
 * keeps its centre, or its anchored edge moved in with the item's.
 */
function refitShapedItemLabelNode(
    textNode: RefitTextNode,
    room: ItemLabelSource,
    refit: (inset: number) => ItemLabelFit | undefined,
    inset: number,
    font: FontOptions
): void {
    let last = shapedRefits.get(refit);
    if (last?.inset !== inset) {
        last = { inset, fit: refit(inset) };
        shapedRefits.set(refit, last);
    }
    const { fit } = last;
    if (fit == null) {
        textNode.text = '';
        return;
    }
    const before = fit.x == null || fit.y == null ? textNode.getTextMeasureBBox() : undefined;
    const fontSize = fit.fontSize ?? font.fontSize;
    textNode.text = fit.text;
    textNode.fontSize = fontSize;
    textNode.lineHeight = lineHeightAtSize(font, fontSize);
    if (before != null) {
        const after = textNode.getTextMeasureBBox();
        const { anchorX, anchorY } = room;
        const { shiftX, shiftY } = itemLabelRefit;
        textNode.x +=
            shiftX + drawnEdgeShift(anchorX, before.x, before.width, before.width, after.x, after.width, after.width);
        textNode.y +=
            shiftY +
            drawnEdgeShift(anchorY, before.y, before.height, before.height, after.y, after.height, after.height);
    }
    if (fit.x != null) textNode.x = fit.x;
    if (fit.y != null) textNode.y = fit.y;
}

/**
 * How far a label moves along one canvas axis to keep its drawn anchored edge, or its centre, where it was: its glyph
 * box spans `start` and `size` on that axis, and draws `extent` along it once any turn is applied.
 */
function drawnEdgeShift(
    anchor: number,
    start0: number,
    size0: number,
    extent0: number,
    start1: number,
    size1: number,
    extent1: number
): number {
    return start0 + size0 / 2 - (start1 + size1 / 2) - (anchor * (extent0 - extent1)) / 2;
}
