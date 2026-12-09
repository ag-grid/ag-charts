import type { PaddingOptions } from 'ag-charts-types';

import { isArray } from '../data/typeGuards';
import { type FitRegion, ReusableInsetRegion, probedFitRegion, regionTextCapacity } from '../geometry/fitRegion';
import type { LabelFitDescriptor, PlacedFit } from '../geometry/labelPlacement';
import type { NormalisedTextOrSegments } from '../options/normalised/normalisedCommonOptions';
import { cachedTextMeasurer, measureLabelText, resolvePadding } from '../rendering/textMeasurer';
import type { BBox } from '../scene/bbox';
import { Text, type TextBoxingProperties } from '../scene/shape/text';
import {
    type SectorBoundaries,
    SectorPointTester,
    areLineBoxesInSector,
    isBoxInSector,
    sectorColumnTest,
} from '../scene/util/sector';
import { lineHeightAtSize, toTextString } from '../text/textUtil';
import {
    type LabelFit,
    type OverflowPlacement,
    type PreparedRegionWrap,
    drawnLineHeight,
    findLargestFontSizeDescending,
    fontWithSize,
    hasRealChars,
    isErased,
    lostContent,
    placePreparedText,
    prepareTextToRegion,
    resolveMinimumFontSize,
    showsContent,
} from '../text/textWrapper';
import type { Point } from '../types/scene';
import type { FontOptions } from '../types/text';

// Binary-search iterations for the sector edge probes below; ~24 halvings resolves sub-pixel on any radius.
const SECTOR_BISECTION_STEPS = 24;

/** Largest `t` in `[0, limit]` for which `inside(t)` still holds, by binary search (`inside` is monotone false-ward). */
function furthestInside(limit: number, inside: (t: number) => boolean, knownInside = -1, knownOutside = Infinity) {
    let lo = 0;
    let hi = limit;
    for (let i = 0; i < SECTOR_BISECTION_STEPS; i += 1) {
        const t = (lo + hi) / 2;
        // OPTIMIZATION: a probe where the caller already knows the answer skips the test.
        if (t <= knownInside || (t < knownOutside && inside(t))) {
            lo = t;
        } else {
            hi = t;
        }
    }
    return lo;
}

// Vertical centres sectorBandWidths measures the wedge at.
const BAND_STEPS = 48;

/**
 * The wedge's horizontal extent at each of {@link BAND_STEPS} vertical centres, for a band `height` tall:
 * each width spans the extent common to the band's top and bottom edges (convex wedge, so those edges
 * bind) searched outward from the bisector with the wedge's point test. Seeded from the bisector, so an
 * anchor on the chart's centre has no ray to seed from and must be excluded by the caller.
 */
function sectorBandWidths(anchor: Point, sector: SectorBoundaries, height: number) {
    const radius = Math.hypot(anchor.x, anchor.y);
    const midCos = anchor.x / radius;
    const midSin = anchor.y / radius;
    const outer = sector.outerRadius;
    const halfHeight = height / 2;
    const limit = outer * 2;
    const { contains: inWedge, insideUntil, outsideFrom } = bandTester.reset(sector);
    // Furthest the bisector-seed on line `y` can slide along `dir` (±1 in x) while staying in the wedge.
    const edge = (seedX: number, y: number, dir: -1 | 1) =>
        seedX +
        dir *
            furthestInside(
                limit,
                (t) => inWedge(seedX + dir * t, y),
                insideUntil(seedX, y, dir, 0, limit),
                outsideFrom(seedX, y, dir, 0, limit)
            );
    // Seed each line from the point where the bisector ray crosses it, guaranteed inside where the ray reaches.
    const seedAt = (y: number) => (Math.abs(midSin) > 1e-3 ? (y * midCos) / midSin : anchor.x);

    const widths: number[] = [];
    for (let i = 0; i <= BAND_STEPS; i += 1) {
        const centerY = -outer + (2 * outer * i) / BAND_STEPS;
        let left = -Infinity;
        let right = Infinity;
        let fits = true;
        for (const y of [centerY - halfHeight, centerY + halfHeight]) {
            const seedX = seedAt(y);
            if (!inWedge(seedX, y)) {
                fits = false;
                break;
            }
            left = Math.max(left, edge(seedX, y, -1));
            right = Math.min(right, edge(seedX, y, 1));
        }
        if (!fits || right <= left) {
            continue;
        }
        widths.push(right - left);
    }
    return widths;
}

/** Bounds on the text a wedge can hold, for a caller sizing a label before it lays any text out. */
export interface SectorLabelRoom {
    /** Total room the wedge's bands add up to. */
    readonly area: number;
    /** Widest total advance the wedge could hold at `lineHeight`, stacking as many whole lines as it fits. */
    capacityAt(lineHeight: number): number;
}

/**
 * The room a wedge offers a label, measured band by band for a band `lineHeight` tall. Both bounds are
 * generous — a band is wider than the text centred in it, wrapping on words costs width they do not charge
 * for, and a band measured for a short line is never narrower than a taller line would get — so text
 * exceeding either cannot fit however it wraps, which is what makes them safe to reject a font size on.
 */
export function sectorLabelRoom(anchor: Point, sector: SectorBoundaries, lineHeight: number): SectorLabelRoom {
    if (Math.hypot(anchor.x, anchor.y) < 1e-6) {
        // No bisector to seed the bands from, so the wedge goes unmeasured and no font size is rejected.
        return { area: Infinity, capacityAt: () => Infinity };
    }
    const step = (2 * sector.outerRadius) / BAND_STEPS;
    const widest = sectorBandWidths(anchor, sector, lineHeight).sort((a, b) => b - a);
    return {
        area: widest.reduce((total, width) => total + width * step, 0),
        capacityAt: (height: number) =>
            widest.slice(0, Math.floor((widest.length * step) / height)).reduce((total, width) => total + width, 0),
    };
}

/** Clearance (px) tried in turn, the extra each retry adds for a placement that overruns the wedge once drawn. */
const WEDGE_INSETS = [0, 1, 2, 4, 8];

/** A sector label placed in its wedge: the fitted text, and where the text node has to draw it. */
interface PlacedSectorLabel {
    text: NormalisedTextOrSegments;
    x: number;
    y: number;
    fontSize?: number;
}

type WedgeLabelLayout = (placed: PlacedSectorLabel, font: FontOptions) => readonly BBox[];

// Lays candidates out the way the label's own node will draw them, so the fit reads the boxes the
// visibility gate judges.
let wedgeNode: Text | undefined;

function wedgeLabelLayout(boxing: TextBoxingProperties): WedgeLabelLayout {
    wedgeNode ??= new Text();
    const node = wedgeNode;
    node.setAlign({ textAlign: 'center', textBaseline: 'middle' });
    node.setBoxing(boxing);
    return (placed, font) => {
        node.text = placed.text;
        node.x = placed.x;
        node.y = placed.y;
        node.setFont(font);
        return node.getDrawnBoxes();
    };
}

/**
 * Longest vertical segment the sector could hold, ignoring its hole, as the longest one in the kite of its centre,
 * its arc's ends and the meeting point of their tangents, which holds the sector; `Infinity` past a quarter turn.
 */
function maxVerticalChord({ startAngle, endAngle, innerRadius, outerRadius }: SectorBoundaries) {
    const sweep = Math.abs(endAngle - startAngle);
    if (Number.isNaN(sweep) || sweep > Math.PI / 2) return Infinity;
    const radius = Math.max(0, innerRadius, outerRadius);
    const mid = (startAngle + endAngle) / 2;
    const tip = radius / Math.cos(sweep / 2);
    kiteX[1] = radius * Math.cos(startAngle);
    kiteY[1] = radius * Math.sin(startAngle);
    kiteX[2] = tip * Math.cos(mid);
    kiteY[2] = tip * Math.sin(mid);
    kiteX[3] = radius * Math.cos(endAngle);
    kiteY[3] = radius * Math.sin(endAngle);
    // The chord's length is concave across a convex polygon, so it peaks above a vertex.
    let longest = 0;
    for (let v = 0; v < 4; v += 1) {
        const x = kiteX[v];
        let low = Infinity;
        let high = -Infinity;
        for (let i = 0; i < 4; i += 1) {
            const x0 = kiteX[i];
            const y0 = kiteY[i];
            const x1 = kiteX[(i + 1) % 4];
            const y1 = kiteY[(i + 1) % 4];
            if (x < Math.min(x0, x1) || x > Math.max(x0, x1)) continue;
            const y = x0 === x1 ? y0 : y0 + ((x - x0) * (y1 - y0)) / (x1 - x0);
            low = Math.min(low, y, x0 === x1 ? y1 : y);
            high = Math.max(high, y, x0 === x1 ? y1 : y);
        }
        longest = Math.max(longest, high - low);
    }
    return longest;
}

// OPTIMIZATION: the kite's corners, the centre first, refilled by each maxVerticalChord call.
const kiteX = new Float64Array(4);
const kiteY = new Float64Array(4);

/**
 * True when no line of `text` in `font` can pass the gate in `sector`, however it is wrapped or placed: every line
 * box is at least the {@link shortestLine} tall, less any negative box padding, and a box whose corners pass the
 * wedge test spans a vertical chord that long, which the sector does not have.
 */
function holdsNoLine(
    sector: SectorBoundaries,
    text: NormalisedTextOrSegments,
    font: FontOptions,
    boxing: TextBoxingProperties
) {
    const { lineHeight } = font;
    // A zero or non-finite line height leaves rows a node draws with no height of their own.
    if (lineHeight != null && !(lineHeight > 0 && Number.isFinite(lineHeight))) return false;
    const line = shortestLine(text, font);
    if (line == null) return false;
    const boxed = boxing.fill != null || (boxing.border?.enabled === true && boxing.border.stroke != null);
    const boxPadding = resolvePadding(boxed ? boxing.padding : undefined);
    const shortest = line + Math.min(0, boxPadding.top) + Math.min(0, boxPadding.bottom);
    // The margin outweighs any rounding in the corners the gate tests.
    const margin = 1e-6 * (Math.max(0, sector.innerRadius, sector.outerRadius) + shortest);
    return maxVerticalChord(sector) < shortest - margin;
}

// OPTIMIZATION: the font a segment is measured in, refilled per segment rather than built for each.
const segmentFont: FontOptions = { fontSize: 0 };

/**
 * Height of the shortest line that can show any of `text` in `font`, or `undefined` where an image, sized by its own
 * box, leaves it unproven. Font metrics belong to the font, not the string, and a row of segments is as tall as its
 * tallest piece, so a row showing a character is no shorter than the line of a segment holding one.
 */
function shortestLine(text: NormalisedTextOrSegments, font: FontOptions): number | undefined {
    if (!isArray(text)) return drawnLineHeight(font);
    let shortest = Infinity;
    for (const segment of text) {
        if (segment.type === 'image') return undefined;
        if (!hasRealChars(segment.text)) continue;
        // Defaulted as measureTextSegments defaults them, so the line is the one the node lays out.
        const { fontSize = font.fontSize, fontStyle = font.fontStyle, fontWeight = font.fontWeight } = segment;
        const { fontFamily = font.fontFamily, lineHeight = lineHeightAtSize(font, fontSize) } = segment;
        segmentFont.fontSize = fontSize;
        segmentFont.fontStyle = fontStyle;
        segmentFont.fontWeight = fontWeight;
        segmentFont.fontFamily = fontFamily;
        segmentFont.lineHeight = lineHeight;
        const height = drawnLineHeight(segmentFont);
        if (!(height > 0 && Number.isFinite(height))) return undefined;
        shortest = Math.min(shortest, height);
    }
    return Number.isFinite(shortest) ? shortest : undefined;
}

/** The wedge's room around the anchor, and the wraps worked out in it at the floor. */
interface WedgeProbe {
    region: FitRegion;
    /** The font the kept wraps were worked out for, the latest wrap's clearance, and the wrap itself. */
    preparedFor?: FontOptions;
    preparedInset?: number;
    prepared?: PreparedRegionWrap;
    /** Every clearance's wrap, once a second one is kept; most labels never retry, so most never need it. */
    preparedByInset?: Map<number, PreparedRegionWrap>;
}

function preparedAt(probe: WedgeProbe, sized: FontOptions, inset: number) {
    if (probe.preparedFor !== sized) return undefined;
    return probe.preparedInset === inset ? probe.prepared : probe.preparedByInset?.get(inset);
}

function keepPrepared(probe: WedgeProbe, sized: FontOptions, inset: number, prepared: PreparedRegionWrap) {
    if (probe.preparedFor !== sized) {
        probe.preparedFor = sized;
        probe.preparedByInset = undefined;
    } else if (probe.prepared != null) {
        probe.preparedByInset ??= new Map();
        probe.preparedByInset.set(probe.preparedInset!, probe.prepared);
        probe.preparedByInset.set(inset, prepared);
    }
    probe.preparedInset = inset;
    probe.prepared = prepared;
}

/** Whether two placements of plain text lay out alike; segment arrays are not compared. */
function samePlacement(a: PlacedSectorLabel, b: PlacedSectorLabel) {
    return typeof a.text === 'string' && a.text === b.text && a.x === b.x && a.y === b.y;
}

/** A plain fixed-size label whose padded single line the wedge holds at the anchor, where the full fit settles. */
function placeOnAnchor(
    text: NormalisedTextOrSegments,
    fit: LabelFit,
    font: FontOptions,
    anchor: Point,
    sector: SectorBoundaries,
    wedge: SectorPointTester,
    padding: Required<PaddingOptions>,
    layout: WedgeLabelLayout
): PlacedSectorLabel | undefined {
    // A width or height bound can wrap a line the wedge would hold, so only the wedge may bound an accepted one.
    if (isArray(text) || fit.maxWidth != null || fit.maxHeight != null) return undefined;
    // Past a half turn the wedge is not convex, so the full fit may move a label its anchor holds.
    if (Math.abs(sector.endAngle - sector.startAngle) > Math.PI) return undefined;
    if (resolveMinimumFontSize(fit.minimumFontSize, font.fontSize) < font.fontSize) return undefined;
    const line = toTextString(text);
    // A line break lays out as more than one line, which the anchor never holds.
    if (LINE_BREAK.test(line)) return undefined;
    // OPTIMIZATION: the drawn box holds the line across the anchor, so an end of it clear of the wedge rejects unlaid.
    const half = cachedTextMeasurer(font).measureText(line.trim()).width / 2;
    const scale = Math.abs(anchor.x) + Math.abs(anchor.y) + 2 * half;
    if (wedge.isClear(anchor.x - half, anchor.y, scale) || wedge.isClear(anchor.x + half, anchor.y, scale))
        return undefined;
    const placed = { text, x: anchor.x, y: anchor.y };
    const boxes = layout(placed, font);
    // The gate re-lays the label out at these same coordinates, so its own test on these boxes is what accepts.
    if (boxes.length !== 1 || !areLineBoxesInSector(boxes, sector)) return undefined;
    // The fit insets the wedge by the larger padding of each pair on both sides, so the box is held to that too.
    const box = boxes[0];
    const padX = Math.max(padding.left, padding.right);
    const padY = Math.max(padding.top, padding.bottom);
    // Unpadded, the held box is the laid-out one, which the gate's test has just accepted.
    if (Object.is(padX, 0) && Object.is(padY, 0)) return placed;
    heldBox.x = box.x - padX;
    heldBox.y = box.y - padY;
    heldBox.width = box.width + 2 * padX;
    heldBox.height = box.height + 2 * padY;
    return isBoxInSector(heldBox, sector) ? placed : undefined;
}

// OPTIMIZATION: one point tester per role, reset for each label rather than built afresh.
const wedgeTester = new SectorPointTester();
const bandTester = new SectorPointTester();

// OPTIMIZATION: scratch for placeOnAnchor's padded box, which it tests once per label.
const heldBox = { x: 0, y: 0, width: 0, height: 0 };
// OPTIMIZATION: one inset region per clearance, kept across a label's passes while the region it insets stands,
// so a pass asking for bands another pass worked out reads them; all are released once the label is placed.
const wedgeInsets = new Map<number, { region: ReusableInsetRegion; of?: FitRegion; label: number }>();
// Counts the labels placed, so a region inset for an earlier label is never read as this one's.
let wedgeLabel = 0;
// Whether any pooled region has been reset since the last release; a label its anchor holds touches none.
let wedgeInsetsHeld = false;

function wedgeInset(inset: number, of: FitRegion, dx: number, dy: number) {
    wedgeInsetsHeld = true;
    let entry = wedgeInsets.get(inset);
    if (entry == null) {
        entry = { region: new ReusableInsetRegion(), label: wedgeLabel };
        wedgeInsets.set(inset, entry);
    }
    if (entry.of !== of || entry.label !== wedgeLabel) {
        entry.region.reset(of, dx, dy);
        entry.of = of;
        entry.label = wedgeLabel;
    }
    return entry.region;
}

function releaseWedgeInsets() {
    if (!wedgeInsetsHeld) return;
    wedgeInsetsHeld = false;
    for (const entry of wedgeInsets.values()) {
        entry.region.release();
        entry.of = undefined;
    }
}
const LINE_BREAK = /\r?\n/;
const NOT_IN_WEDGE: { placed: PlacedSectorLabel; inWedge: boolean } = {
    placed: { text: '', x: 0, y: 0 },
    inWedge: false,
};

/**
 * Fits a sector label on its anchor: the position the series was configured with is kept, so the text wraps,
 * truncates or shrinks to the room the wedge has there rather than moving to room elsewhere in it.
 */
function fitSectorLabelToWedge(
    text: NormalisedTextOrSegments,
    fit: LabelFit,
    font: FontOptions,
    anchor: Point,
    sector: SectorBoundaries,
    padding: Required<PaddingOptions>,
    boxing: TextBoxingProperties,
    layout: WedgeLabelLayout,
    drawnAsFitted: boolean
): PlacedSectorLabel {
    // The series hides any placement a wedge this thin gets, so none is made, unless the node may be drawn in
    // another style than the one this proves against.
    let provedFor: FontOptions | undefined;
    let proved = false;
    const holdsNone = (sized: FontOptions) => {
        if (!drawnAsFitted) return false;
        if (sized !== provedFor) {
            provedFor = sized;
            proved = holdsNoLine(sector, text, sized, boxing);
        }
        return proved;
    };
    const floor = resolveMinimumFontSize(fit.minimumFontSize, font.fontSize);
    if (floor >= font.fontSize && holdsNone(font)) return NOT_IN_WEDGE.placed;
    const inSector = wedgeTester.reset(sector).contains;
    const onAnchor = placeOnAnchor(text, fit, font, anchor, sector, wedgeTester, padding, layout);
    if (onAnchor != null) return onAnchor;
    const limit = Math.abs(sector.outerRadius) * 2;
    const probe: WedgeProbe = {
        region: probedFitRegion(anchor, inSector, limit, sectorColumnTest(sector), wedgeTester),
    };
    wedgeLabel += 1;
    const padX = Math.max(padding.left, padding.right);
    const padY = Math.max(padding.top, padding.bottom);
    const place = (sized: FontOptions, atFloor: boolean, overflow: OverflowPlacement, inset: number) => {
        const region = wedgeInset(inset, probe.region, padX + inset, padY + inset);
        // The region bounds the text the same way the wedge does but for the block's own place in it,
        // padding included, so it refuses what the wedge-wide bounds let through — still before any layout.
        if (!atFloor && measureLabelText(text, sized).width > regionTextCapacity(region, drawnLineHeight(sized))) {
            return undefined;
        }
        // Above the floor the text must fit whole, so a truncating size is rejected and the search steps down.
        const policy = atFloor ? fit : { ...fit, overflowStrategy: 'hide' as const };
        // Anchored, so the fit takes no horizontal offset to exploit room on one side of the anchor.
        // At the floor every pass wraps alike and differs only past the wedge, so they share one wrap per clearance.
        let prepared = atFloor ? preparedAt(probe, sized, inset) : undefined;
        if (prepared == null) {
            prepared = prepareTextToRegion(text, policy, region, sized, true);
            if (atFloor) keepPrepared(probe, sized, inset, prepared);
        }
        const fitted = placePreparedText(prepared, overflow);
        return { text: fitted.text, x: anchor.x + fitted.offsetX, y: anchor.y + fitted.offsetY };
    };
    // The region samples the wedge rather than proving it, so each placement is checked on the node and re-placed
    // with more clearance until it is drawn inside the wedge.
    const placeInWedgeAs = (sized: FontOptions, atFloor: boolean, overflow: OverflowPlacement) => {
        let placed: PlacedSectorLabel | undefined;
        let laidBoxes: readonly BBox[] = [];
        for (const inset of WEDGE_INSETS) {
            const next = place(sized, atFloor, overflow, inset);
            if (next == null) break;
            // More clearance often places the same text in the same spot, which lays out as it did before.
            const relaid = placed == null || !samePlacement(placed, next);
            placed = next;
            if (!showsContent(placed.text)) break;
            if (relaid) laidBoxes = layout(placed, sized);
            // Clearance only narrows the room, so the first placement drawn inside the wedge keeps the most text.
            if (areLineBoxesInSector(laidBoxes, sector)) return { placed, inWedge: true };
        }
        if (placed == null) return NOT_IN_WEDGE;
        // A wedge too narrow for one character leaves a bare ellipsis, which reads as an artefact rather
        // than a label, so it is dropped outright instead of appearing and vanishing as the chart resizes.
        return { placed: { ...placed, text: showsContent(placed.text) ? placed.text : '' }, inWedge: false };
    };
    // A preserved label that lost text to the wedge is shown whole instead, centred on its anchor past the wedge.
    const placeInWedge = (sized: FontOptions, atFloor: boolean) => {
        if (holdsNone(sized)) return NOT_IN_WEDGE;
        const placed = placeInWedgeAs(sized, atFloor, 'none');
        if (!atFloor || fit.overflowStrategy != null || !lostContent(text, placed.placed.text)) return placed;
        return placeInWedgeAs(sized, atFloor, 'centre');
    };
    if (floor >= font.fontSize) return placeInWedge(font, true).placed;
    // Measured at the smallest line height in play, so it bounds the room at every size on the ladder.
    const room = sectorLabelRoom(anchor, sector, drawnLineHeight(fontWithSize(font, floor)));
    // The floor rung is always placed, so its placement is the fallback rather than placed twice.
    let atFloorPlaced: PlacedSectorLabel | undefined;
    // A smaller size can reflow into a wider block, so the ladder is scanned down rather than bisected.
    const found = findLargestFontSizeDescending(floor, font.fontSize, (fontSize, atFloor) => {
        const sized = fontWithSize(font, fontSize);
        // The wedge cannot hold more text than it has room for, whether measured by the area the text
        // covers or by the lines the wedge can stack, so an oversized rung goes without being placed.
        const lineHeight = drawnLineHeight(sized);
        const advance = measureLabelText(text, sized).width;
        if (!atFloor && (advance * lineHeight > room.area || advance > room.capacityAt(lineHeight))) {
            return undefined;
        }
        const { placed, inWedge } = placeInWedge(sized, atFloor);
        if (atFloor) atFloorPlaced = placed;
        if (!inWedge || isErased(placed.text)) return undefined;
        return { ...placed, fontSize: fontSize === font.fontSize ? undefined : fontSize };
    });
    return found ?? atFloorPlaced!;
}

/**
 * Places a fitted sector label in its wedge, as a candidate fit target's `place`: `anchor` and `sector` are
 * relative to the series centre at `(centreX, centreY)`, and the label is drawn centred on the point it reports.
 * `drawnAsFitted` is true when the label's node is always drawn in the font and boxing it is fitted in, as it is
 * without a state-dependent style.
 */
export function sectorLabelPlacer(
    anchor: Point,
    sector: SectorBoundaries,
    padding: Required<PaddingOptions>,
    boxing: TextBoxingProperties,
    centreX: number,
    centreY: number,
    drawnAsFitted = false
): (fit: LabelFitDescriptor) => PlacedFit | undefined {
    return (fit) => {
        const layout = wedgeLabelLayout(boxing);
        let placed: PlacedSectorLabel;
        try {
            placed = fitSectorLabelToWedge(
                fit.text,
                fit.policy,
                fit.font,
                anchor,
                sector,
                padding,
                boxing,
                layout,
                drawnAsFitted
            );
        } finally {
            releaseWedgeInsets();
            // Segments hold the label's objects; a string holds none, and resetting it fires change detection.
            if (isArray(wedgeNode!.text)) wedgeNode!.text = '';
        }
        if (!showsContent(placed.text)) return undefined;
        return { text: placed.text, x: centreX + placed.x, y: centreY + placed.y, fontSize: placed.fontSize };
    };
}
