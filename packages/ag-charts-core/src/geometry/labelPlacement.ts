import type { AgChartLabelOrientation, AgMarkerShape, PaddingOptions, TextValue, TextWrap } from 'ag-charts-types';

import { markerShapeAnchor } from '../chart/markerShapes';
import { isSupportedMarkerShape } from '../chart/markerUtil';
import { isArray } from '../data/typeGuards';
import type { NormalisedTextOrSegments } from '../options/normalised/normalisedCommonOptions';
import type { NormalisedErrorBarSeriesLabelCollisionOptions } from '../options/normalised/normalisedLabelOptions';
import { type TextMeasurer, cachedTextMeasurer, measureLabelText } from '../rendering/textMeasurer';
import {
    appendEllipsis,
    graphemeSegments,
    lineHeightAtSize,
    splitAtBreakSpaces,
    toTextString,
    trimBreakSpacesEnd,
} from '../text/textUtil';
import {
    type LabelFit,
    type OverflowPlacement,
    type OverflowStrategy,
    type RegionAlign,
    type TurnedBounds,
    drawnLineHeight,
    findLargestFontSizeDescending,
    fitLabelTextOrOverflowAutoSize,
    fitLabelTextToRegionAutoSize,
    fontWithSize,
    hasRealChars,
    isErased,
    labelTextAtShrinkRatio,
    resolveMinimumFontSize,
    showsContent,
} from '../text/textWrapper';
import type { Writeable } from '../types/global';
import type { Point, SizedPoint } from '../types/scene';
import type { FontOptions } from '../types/text';
import { LineSplitter } from '../types/text';
import { toRadians } from './angle';
import { type BoxBounds, boxCollides, boxContains, isFiniteBox } from './boxBounds';
import { type FitRegion, InsetMaskFitRegion } from './fitRegion';
import {
    type ItemOutline,
    OutlineFitRegion,
    forEachOutlineBlock,
    forEachOutlinePoint,
    forEachOutlineSpot,
} from './itemOutline';
import { drawnStrokeWidth, itemContentInset } from './itemPadding';
import {
    LABEL_LINE_STRIDE,
    type LabelLineAlign,
    type LabelLineExtents,
    type LabelLineLayout,
    labelLineAlign,
    lineRectBoundsInto,
    lineRectOverlapsBox,
    lineRectsOverlap,
    writeLabelLineExtents,
    writeLabelLineRect,
} from './labelLines';
import { type FittedLabelStack, type LabelStack, fitLabelStack } from './labelStack';
import {
    type InsideMarkerFit,
    type InsideMarkerPolicyScratch,
    type MarkerShapeAnalysis,
    drawnMarkerShapeAnalysis,
    insideMarkerPolicy,
} from './markerLabelRect';
import {
    type MarkerOutline,
    type PlacedMarkerOutline,
    markerOutline,
    markerOutlineOverlapsRect,
    markerOutlineSpans,
    placeMarkerOutline,
} from './markerOutline';
import {
    type OrientedRect,
    orientedRectOverlapsBox,
    orientedRectOverlapsCircle,
    orientedRectSpans,
    orientedRectsOverlap,
    writeOrientedRect,
} from './orientedRect';
import type { RestingItemStyle } from './restingItemStyles';
import { getMinOuterRectSizeInto } from './shapeUtil';
import { SpatialIndex, gridCellSize } from './spatialIndex';

export type { LabelFit } from '../text/textWrapper';

export type LabelPlacement =
    'inside' | 'top' | 'bottom' | 'left' | 'right' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

export interface MeasuredLabel {
    readonly text: NormalisedTextOrSegments;
    readonly width: number;
    readonly height: number;
    /** Reduced size the text was fitted at; `undefined` at the configured size. */
    readonly fontSize?: number;
}

/**
 * The label-surface fit fields as authored on a series label. `truncate` is the public ellipsis-vs-hide
 * policy; {@link resolveLabelFit} maps it onto the engine's internal {@link LabelFit.overflowStrategy}.
 */
export interface LabelFitOptions {
    readonly maxWidth?: number;
    readonly maxHeight?: number;
    readonly wrapping?: TextWrap;
    readonly truncate?: boolean;
    readonly minimumFontSize?: number;
}

/**
 * Resolves the label-surface fit fields to an engine {@link LabelFit}, mapping the public `truncate`
 * boolean onto the internal overflow strategy:
 *  - `truncate: true` → `'ellipsis'`: the bound is applied and overflow truncates with an ellipsis.
 *  - otherwise, with `hideOnOverflow` → `'hide'`: the bound is applied and the label hides if it overflows.
 *  - otherwise → a fit is produced only when `wrapping` or `minimumFontSize` is set; with none of the
 *    three the full text renders unbounded.
 *
 * `maxWidth`/`maxHeight` alone never activate a fit.
 */
export function resolveLabelFit(fit: LabelFitOptions, hideOnOverflow = false): LabelFit | undefined {
    const overflowStrategy = resolveOverflowStrategy(fit.truncate, hideOnOverflow);
    if (overflowStrategy == null && fit.wrapping == null && fit.minimumFontSize == null) return undefined;
    return toLabelFit(fit, overflowStrategy);
}

/** The {@link resolveLabelFit} policy for a label that is always fitted, whether or not it opted in. */
export function resolveAlwaysLabelFit(fit: LabelFitOptions, hideOnOverflow = false): LabelFit {
    return toLabelFit(fit, resolveOverflowStrategy(fit.truncate, hideOnOverflow));
}

function resolveOverflowStrategy(truncate: boolean | undefined, hideOnOverflow: boolean): OverflowStrategy | undefined {
    if (truncate) return 'ellipsis';
    return hideOnOverflow ? 'hide' : undefined;
}

function toLabelFit(fit: LabelFitOptions, overflowStrategy: OverflowStrategy | undefined): LabelFit {
    const { maxWidth, maxHeight, wrapping, minimumFontSize } = fit;
    return { maxWidth, maxHeight, wrapping, overflowStrategy, minimumFontSize };
}

/**
 * Everything the engine needs to fit a label's text to an individual candidate rather than to one
 * container chosen up front. Set only when the label opted into overflow control; without it every
 * candidate reuses the datum's measured {@link PointLabelDatum.label} and no text is ever re-fitted.
 */
export interface LabelFitDescriptor {
    /** Unfitted source text, so a candidate never inherits the truncation an earlier candidate needed. */
    readonly text: NormalisedTextOrSegments;
    readonly policy: LabelFit;
    readonly font: FontOptions;
    /**
     * Per-side extent of the drawn box around the glyph. The candidate geometry works in box space, so
     * this is subtracted from a container to get the glyph budget and added back to the fitted glyph.
     */
    readonly boxPadding?: Required<PaddingOptions>;
    /** Drawn in a box, which it collides by rather than by its lines. */
    readonly boxed: boolean;
    /**
     * Policy without the series' implicit container, applied when {@link policy} leaves nothing to draw.
     * Mirrors the up-front `fitLabelTextOrOverflow` fallback, so a label bound to a container too small
     * for even an ellipsis overflows it rather than being erased.
     */
    readonly fitOverflow?: LabelFit;
    /** How the series fitted {@link policy} to its marker, re-applied to a restyled marker's shape and size. */
    readonly insideMarker?: InsideMarkerFit;
    /**
     * Bound the text by the datum's {@link PointLabelDatum.region} as well as by {@link policy}. A bar
     * label fits its bar rect, but a point label's region is the plotting area, which contains its
     * labels rather than truncating them.
     */
    readonly boundByRegion: boolean;
}

/**
 * Resolves a label surface's fit policy once, returning the builder that stamps it onto each label's
 * source text. Each candidate refits that text to the room it offers, so a placement or orientation
 * able to hold the whole text is not disqualified by an earlier one's truncation. The builder yields
 * `undefined` for every text when the label opted out of overflow management.
 */
export function resolveLabelFitDescriptors(
    fit: LabelFitOptions & FontOptions,
    boxPadding: Required<PaddingOptions>,
    boxed: boolean,
    hideOnOverflow: boolean
) {
    const policy = resolveLabelFit(fit, hideOnOverflow);
    return (text: NormalisedTextOrSegments): LabelFitDescriptor | undefined =>
        policy == null ? undefined : { text, policy, font: fit, boxPadding, boxed, boundByRegion: true };
}

/**
 * Per-candidate inputs for {@link LabelFitDescriptor} on the positioned-candidate path, where the series
 * owns the geometry: `container` is the glyph budget this candidate offers (its region minus the drawn
 * box, axes swapped when the candidate is rotated) and `anchor`/`padding` rebuild {@link
 * PositionedLabelCandidate.box} around the newly fitted glyph. A candidate that floats free of any region
 * leaves `container` unset, so only the fit policy's own bounds apply to it.
 */
export interface CandidateFitTarget {
    readonly container?: { readonly width: number; readonly height: number };
    /** Whether {@link container} is the label's own shape, which a negative collision threshold lets it spill past. Defaults to `true`. */
    readonly ownShape?: boolean;
    /** Anchor the drawn box hangs off, so its centre can be re-derived when the fitted glyph resizes it. */
    readonly anchor: OrientationAnchor;
    /** Centre of a fitted box for a label whose position depends on its size; replaces {@link anchor} once fitted. */
    readonly centreFor?: (width: number, height: number) => Point;
    /** Per-side extent of the drawn box around the glyph. */
    readonly padding: Required<PaddingOptions>;
    /** Drawn in a box, which it collides by rather than by its lines. */
    readonly boxed: boolean;
    /** Font the text is fitted and measured with; defaults to the descriptor's own when unset. */
    readonly font?: FontOptions;
    /**
     * The item the label is fitted inside: the room, the containment and a search for a clear spot elsewhere
     * in the item all read this one shape. The block is centred on {@link anchor}, or hangs from or stands on
     * it when the anchor's baseline is its top or bottom.
     */
    readonly outline?: ItemOutline;
    /** How far the block keeps inside {@link outline}'s edge, such as the item's padding and stroke. */
    readonly inset?: number;
    /** Fitted to the room at {@link anchor} only: never moved elsewhere in {@link outline}, and overflow is centred. */
    readonly anchored?: boolean;
}

/**
 * A pre-positioned label candidate the engine cascades over without computing any geometry itself.
 * The series that produced it owns the placement maths (bar-family labels use rect-relative geometry
 * the compass-vector engine can't express); the engine only runs generic containment, obstacle, flush
 * and least-overflow logic over the opaque list. `box` is in absolute plot coordinates and already
 * carries the rotated footprint, matching {@link PlacedLabel}'s top-left/`width`/`height` convention.
 */
export interface CandidateLines {
    readonly text: NormalisedTextOrSegments;
    readonly font: FontOptions;
    readonly align?: LabelLineAlign;
}

export interface PositionedLabelCandidate {
    /** Absolute plot coordinates: top-left of the rotated footprint, with `width`/`height` the footprint size. */
    readonly box: BoxBounds;
    /** Per-candidate containment rect; falls back to the shared `bounds` when unset. */
    readonly region?: BoxBounds;
    /**
     * When `false`, {@link region} is a collision boundary only: a box overflowing it is rejected so the
     * cascade falls through to the next candidate, rather than being slid flush inside it. Defaults to
     * flushing (a region-bound `neverDrop` label is clamped into its region).
     */
    readonly flushToRegion?: boolean;
    /**
     * Where the label is visible at all. A kept `neverDrop` fallback spilling out of it ranks below every
     * fallback that only overflows its {@link region}; when unset, all overflow ranks alike.
     */
    readonly visibleRegion?: BoxBounds;
    /** Neither {@link region} nor the shared `bounds` contain the box: a label the series fixes in place wherever it lands. */
    readonly unbounded?: boolean;
    /**
     * Axis the box may move a few pixels along to clear an obstacle without leaving the placement it names;
     * across any other axis it stays on its anchor. Unset moves along neither.
     */
    readonly slideAxis?: 'x' | 'y';
    /** Render rotation in degrees (engine convention, matching {@link PlacedLabel.rotation}); `0`/unset is upright. */
    readonly rotation?: number;
    /** Collides as its rotated rectangle rather than that rectangle's axis-aligned footprint. */
    readonly orientedCollision?: boolean;
    /** Fit inputs for this candidate; used only when the datum carries a {@link PointLabelDatum.fit}. */
    readonly fitTo?: CandidateFitTarget;
    /**
     * Unfitted drawn-box size at this candidate, reported in place of the datum's measured
     * {@link PointLabelDatum.label}. Set by a series whose label styler resizes the box per candidate.
     */
    readonly size?: { readonly width: number; readonly height: number };
    /** The styler disabled this label at this candidate, so the cascade skips it. */
    readonly hidden?: boolean;
    /** How an unfitted label is drawn at this candidate, for its lines; the datum's text and line layout when unset. */
    readonly lines?: CandidateLines;
    /** Ranks a fit that drops text by the text dropped alone, so on equal loss it beats a later candidate's larger font. */
    readonly rankByDroppedText?: boolean;
}

export interface PointLabelDatum {
    readonly point: Readonly<SizedPoint>;
    /**
     * Marker diameter a `marker.itemStyler` resolved for this datum, overriding {@link point}.size
     * everywhere the marker's geometry is consulted. {@link point}.size itself stays the configured size,
     * because it is the input the styler resolved against — overwriting it would double-apply a relative
     * styler (`size: size * 2`).
     */
    readonly markerSize?: number;
    /** A marker styler drew a shape or size other than the series', so `inside` fits that marker instead. */
    readonly markerRestyled?: boolean;
    /** Shape of the marker drawn at {@link point}, whose outline labels avoid; collides as a circle when unset. */
    readonly markerShape?: AgMarkerShape;
    /** Width of the resting stroke centred on the marker's outline, which labels outside the marker clear. */
    readonly markerStrokeWidth?: number;
    /** Width of the stroke a marker `itemStyler` drew, overriding {@link markerStrokeWidth}. */
    readonly styledMarkerStrokeWidth?: number;
    /** Box spanned by marks drawn over the point (error bars), which a directional label sits beyond. */
    readonly overlayBounds?: BoxBounds;
    readonly label: MeasuredLabel;
    /**
     * Re-fits the text to each candidate in turn instead of to one container picked before the cascade,
     * so a candidate that can hold the whole text is not disqualified by an earlier candidate's
     * truncation. The cascade then prefers an untruncated candidate and settles for the least-truncated
     * one. When unset, {@link label} is used as measured and no candidate is ever re-fitted.
     */
    readonly fit?: LabelFitDescriptor;
    readonly anchor: Point | undefined;
    /**
     * Shifts an `inside` label off the marker centre by this fraction of the marker diameter (x, y
     * down), so the label sits at the largest rectangle within a non-centred shape. Applied only for
     * the `inside` placement, leaving directional placements unaffected.
     */
    readonly insideOffset?: Readonly<Point>;
    /**
     * Marker inscribed-rectangle size as a fraction of the marker diameter. When set, an `inside`
     * candidate must fit this rect (scaled by {@link point}.size) to be chosen, so a label too large
     * for the marker fails inside and cascades to the next {@link placements} entry. Left unset when
     * `inside` is the sole placement, where the text is instead fitted to the marker up front.
     */
    readonly insideSize?: Readonly<{ width: number; height: number }>;
    /** The `itemPadding` an {@link insideSize} candidate keeps from the edge of the marker it is drawn as. */
    readonly insidePadding?: number;
    readonly placement: LabelPlacement | undefined;
    /**
     * Ordered fallback placements, tried in turn until one fits; the label is dropped if none do.
     * Takes precedence over {@link placement} when present. A single `placement` is equivalent to a
     * one-element list. Overrides the series {@link SeriesLabelDefaults.placements} when set.
     */
    readonly placements?: readonly LabelPlacement[];
    /**
     * Orientation candidate(s), tried per placement until one fits; falls back to no rotation. A
     * single value is equivalent to a one-element list. The engine maps each orientation to the
     * rotation angle it renders at ({@link PlacedLabel.rotation}).
     */
    readonly orientation?: AgChartLabelOrientation | AgChartLabelOrientation[];
    /**
     * Distance from the point to the nearest label edge when a directional placement applies.
     * Defaults to the marker radius. Lets markerless points (size 0) still offset their labels,
     * e.g. above a line vertex that has no marker.
     */
    readonly gap?: number;
    /**
     * When no candidate fits its region and clears every obstacle: keep the label at its
     * least-overflowing candidate (`true`) or drop it (`false`). Overrides the series
     * {@link SeriesLabelDefaults.alwaysShow} when set; the engine defaults to keeping the label.
     */
    readonly alwaysShow?: boolean;
    /**
     * Distance in px between the label and its anchor point. Overrides the series
     * {@link SeriesLabelDefaults.spacing} when set, else falls back to the `padding` argument of
     * {@link placeLabels}.
     */
    readonly spacing?: number;
    /**
     * Resolved per-category obstacle configuration. Overrides the series
     * {@link SeriesLabelDefaults.avoid} when set.
     */
    readonly avoid?: LabelAvoidance;
    /**
     * Collision clearance for this label's box. Overrides the series
     * {@link SeriesLabelDefaults.threshold} when set — waterfall styles each item type separately, so
     * one series can carry several.
     */
    readonly threshold?: number;
    /**
     * Containment rect for this label's fit test, overriding the shared `bounds`. Bar-family labels
     * constrain to their own bar rect so a candidate that overflows the bar is rejected. Falls back
     * to `bounds` when unset, so existing point-series consumers are unaffected.
     */
    readonly region?: BoxBounds;
    /**
     * The label is always rendered, so it must never be dropped: when no candidate fits its region or
     * clears every obstacle, the least region-overflowing candidate is kept instead. Bar-family labels
     * set this because the engine only chooses their orientation — dropping one would revert it to the
     * baked first orientation and overflow the bar. Droppable point labels leave it unset.
     */
    readonly neverDrop?: boolean;
    /** When `false`, the placed label is not an obstacle for the labels resolved after it. */
    readonly obstacle?: boolean;
    /** The category the placed label takes as an obstacle; `label` when unset. */
    readonly obstacleCategory?: ObstacleCategory;
    /** Placed labels sharing a group never block one another. */
    readonly labelGroup?: string;
    /** Gives way only to placed labels and obstacles that {@link outranks outrank} it. */
    readonly yields?: boolean;
    /** The placed label is an obstacle to {@link yields yielding} labels resolved after it. */
    readonly outranks?: boolean;
    /**
     * Authoritative pre-positioned candidates, tried in order; each carries its own region. When
     * present the engine cascades over these opaque boxes and never computes a placement itself
     * (skipping {@link positionLabelBox} and the `placement`/`orientation` candidate loops). Used by
     * bar-family labels, whose rect-relative candidates the compass-vector engine can't express.
     */
    readonly positionedCandidates?: readonly PositionedLabelCandidate[];
    /** The label's own bar rect; what is drawn under the label there doesn't collide, except other datums' shapes. */
    readonly ownBox?: BoxBounds;
    /** The label's datum: its own shape is the `shape` obstacle with this `entityIndex` and its series' `sourceId`. */
    readonly entityIndex?: number;
    /** The stack the label's bar belongs to: `shape` obstacles with the same `stackId` count as its own. */
    readonly stackId?: number;
    /** Labels fitted as one box on the positioned path; {@link fit} must describe the first block. */
    readonly stack?: LabelStack;
    /** Collides a multi-line label by each of its lines rather than by its box. */
    readonly lineLayout?: LabelLineLayout;
}

/** Obstacles drawn over series shapes: a label sitting on its own shape is not excused from them. */
export type OverlayObstacleCategory = 'errorBar' | 'crossLineLabel' | 'regionLabel';

export type ObstacleCategory = 'marker' | 'label' | 'shape' | 'axisLabel' | OverlayObstacleCategory;

function isOverlayCategory(category: ObstacleCategory): category is OverlayObstacleCategory {
    return category === 'errorBar' || category === 'crossLineLabel' || category === 'regionLabel';
}

/** Per-category toggle: `false` disables avoidance of that obstacle category. */
export interface LabelAvoidance {
    readonly marker?: boolean;
    readonly label?: boolean;
    readonly shape?: boolean;
    /** Whether the label must stay inside the series plotting area; a series attaches its plot region when set. */
    readonly seriesArea?: boolean;
    /** Opt-in, unlike the other categories: only `true` makes axis tick labels obstacles. */
    readonly axisLabel?: boolean;
    readonly errorBar?: boolean;
    readonly crossLineLabel?: boolean;
    readonly regionLabel?: boolean;
}

/**
 * Series-level collision defaults shared by every label in a series, resolved once per render from
 * the series' collision config. A datum's own field ({@link PointLabelDatum.alwaysShow} etc.)
 * overrides the matching default; when unset the engine falls back to these.
 */
export interface SeriesLabelDefaults {
    readonly alwaysShow?: boolean;
    /** Distance in px between each label and its anchor; a datum's own {@link PointLabelDatum.spacing} overrides it. */
    readonly spacing?: number;
    /** Collision-detection threshold applied to the label's own box: positive grows it, negative shrinks it. */
    readonly threshold?: number;
    readonly avoid?: LabelAvoidance;
    readonly placements?: readonly LabelPlacement[];
    /** The series' {@link PointLabelDatum.lineLayout}, which a datum's own overrides. */
    readonly lineLayout?: LabelLineLayout;
}

/**
 * Geometry-affecting label style at one candidate placement/orientation — what a series' `itemStyler`
 * resolves to there. The engine reserves and tests this rather than the configured label, so a styler
 * that grows the label cascades to the next candidate instead of overlapping what it was placed against.
 */
export interface CandidateLabelStyle {
    readonly font: FontOptions;
    /** Per-side extent of the drawn box around the glyph (padding plus any border). */
    readonly boxPadding: Required<PaddingOptions>;
    /** Drawn in a box, which it collides by rather than by its lines. */
    readonly boxed: boolean;
    /** The styler disabled this label; it is neither placed nor treated as an obstacle. */
    readonly hidden?: boolean;
}

/**
 * Resolves the styled geometry of one candidate. Called per `(placement × orientation)` the cascade
 * tries, short-circuited at the first candidate that fits. A datum whose series supplies a resolver must
 * also carry a {@link PointLabelDatum.fit}: it is the engine's only source of unfitted text to re-measure
 * under the styled font.
 */
export type CandidateStyleResolver = (
    datum: PointLabelDatum,
    placement: LabelPlacement | undefined,
    orientation: AgChartLabelOrientation | undefined
) => CandidateLabelStyle | undefined;

/**
 * Resolves one pre-positioned candidate's styled geometry, the positioned-candidate counterpart of
 * {@link CandidateStyleResolver}. Called as the cascade reaches each candidate and never ahead of it, so a
 * label's `itemStyler` runs only for the fallbacks it actually needed. The series owns the placement
 * maths, so this hands back a whole candidate rather than a style; one it cannot restyle comes back
 * unchanged.
 */
export type PositionedCandidateResolver = (
    datum: PointLabelDatum,
    candidate: PositionedLabelCandidate
) => PositionedLabelCandidate;

/** Per-series label placement input: the datums plus the series-level collision defaults. */
export interface SeriesLabels {
    readonly datums: readonly PointLabelDatum[];
    readonly defaults?: SeriesLabelDefaults;
    /** Set only when the series' labels are styled per datum; leaving it unset skips the styled path entirely. */
    readonly resolveCandidateStyle?: CandidateStyleResolver;
    /** The {@link PointLabelDatum.positionedCandidates} counterpart of {@link resolveCandidateStyle}. */
    readonly resolveCandidate?: PositionedCandidateResolver;
    /** Markers the series draws without labels; resolved only when a label queries the obstacle index. */
    readonly markers?: () => LabelMarkers | undefined;
}

/** The marker drawn at a datum, for {@link LabelMarkers}. */
export interface LabelMarkerStyle {
    readonly shape: AgMarkerShape | undefined;
    readonly strokeWidth: number;
    /** The drawn diameter, when an item styler resizes the marker from its `point.size`. */
    readonly size?: number;
}

/** Markers drawn without labels of their own, which other labels avoid. */
export interface LabelMarkers<
    TDatum extends { readonly point: Readonly<SizedPoint> } = { readonly point: Readonly<SizedPoint> },
> {
    readonly datums: readonly TDatum[];
    /** `undefined` when no marker is drawn at the datum; the result may be reused by the next call. */
    styleOf(datum: TDatum): LabelMarkerStyle | undefined;
    /** Labels steer clear of these markers where they can, but are never dropped for want of room clear of them. */
    readonly soft?: boolean;
}

/** Whether any label opts in to avoiding axis labels, so a solve without one can skip gathering them. */
export function labelsAvoidAxisLabels(labelData: ReadonlyMap<string, SeriesLabels>): boolean {
    for (const { datums, defaults } of labelData.values()) {
        // OPTIMIZATION: series share one `avoid` object across their datums, so test each object once.
        let tested: LabelAvoidance | undefined;
        for (const d of datums) {
            const avoid = d.avoid ?? defaults?.avoid;
            if (avoid === tested) continue;
            if (avoid?.axisLabel === true) return true;
            tested = avoid;
        }
    }
    return false;
}

/** Inverts the user-facing `collideWith` flags, where `true` allows overlap, into what a label avoids. */
export function resolveLabelAvoidance(collision: NormalisedErrorBarSeriesLabelCollisionOptions): LabelAvoidance {
    const { markers, labels, shapes, seriesArea, axisLabels, errorBars, crossLineLabels, regionLabels } =
        collision.collideWith ?? {};
    return {
        marker: markers !== true,
        label: labels !== true,
        shape: shapes === false,
        seriesArea: seriesArea !== true,
        axisLabel: axisLabels !== true,
        errorBar: errorBars !== true,
        crossLineLabel: crossLineLabels !== true,
        regionLabel: regionLabels !== true,
    };
}

/** Resolves a series' collision config into the shared {@link SeriesLabelDefaults}. */
export function resolveSeriesLabelDefaults(
    src: NormalisedErrorBarSeriesLabelCollisionOptions,
    placements?: readonly LabelPlacement[],
    spacing?: number
): SeriesLabelDefaults {
    return {
        alwaysShow: src.alwaysShow,
        spacing,
        threshold: src.threshold,
        avoid: resolveLabelAvoidance(src),
        placements,
    };
}

/** Label offset applied at a markerless vertex (size 0), where the marker radius can't supply one. */
export const DEFAULT_MARKERLESS_LABEL_GAP = 2;

export interface PlacedLabel<PLD = PointLabelDatum> extends MeasuredLabel, Readonly<Point> {
    readonly index: number;
    readonly datum: PLD;
    /** Which candidate placement was chosen, or `undefined` for the centred (no-offset) position. */
    readonly placement: LabelPlacement | undefined;
    /** Rotation applied to the label, in degrees, or `undefined` when unrotated. */
    readonly rotation?: number;
    /** Translation (px) applied to slide a region-bound label flush inside its region; `0` otherwise. */
    readonly offsetX?: number;
    readonly offsetY?: number;
    /**
     * Reduced font size the text was fitted at when {@link LabelFit.minimumFontSize} let the label shrink
     * into its candidate; `undefined` when it renders at the configured size.
     */
    readonly fontSize?: number;
    /**
     * The chosen entry when the datum supplied {@link PointLabelDatum.positionedCandidates}. Carries
     * the series' own writeback metadata (a bar candidate's anchor and granular placement); `placement`
     * stays `undefined` on this path since the candidate box, not a compass placement, was resolved.
     */
    readonly candidate?: PositionedLabelCandidate;
    /** How the datum's {@link PointLabelDatum.stack} was fitted to the chosen candidate. */
    readonly stack?: FittedLabelStack;
    /** The glyph budget a collision shrank the label into, in its candidate's container axes; unset when not shrunk. */
    readonly shrunkTo?: { readonly width: number; readonly height: number };
    /** Each line of a multi-line label with a {@link PointLabelDatum.lineLayout}, which it collides by. */
    readonly lines?: LabelLineExtents;
}

/**
 * A single obstacle labels must avoid. `box` is the AABB used to prune candidates in the spatial
 * index; the discriminant selects the exact narrow-phase test. `circle` and `rect` are dispatched
 * inline (no allocation on the hot path); `custom` carries its own predicate for shapes the core
 * engine doesn't model (e.g. pie sectors, whose geometry lives in the community package).
 */
export type LabelObstacle =
    | {
          readonly kind: 'circle';
          readonly box: BoxBounds;
          readonly cx: number;
          readonly cy: number;
          readonly r: number;
          readonly category?: ObstacleCategory;
          readonly sourceId?: string;
          readonly entityIndex?: number;
      }
    | {
          /** A marker of diameter `2r` drawn centred on `(cx, cy)`, colliding by its shape's outline. */
          readonly kind: 'markerOutline';
          readonly box: BoxBounds;
          readonly cx: number;
          readonly cy: number;
          readonly r: number;
          readonly outline: PlacedMarkerOutline;
          readonly category?: ObstacleCategory;
          readonly sourceId?: string;
          readonly entityIndex?: number;
      }
    | {
          readonly kind: 'rect';
          readonly box: BoxBounds;
          readonly category?: ObstacleCategory;
          readonly sourceId?: string;
          readonly entityIndex?: number;
          /** The {@link PointLabelDatum.stackId} of the stacked bar this obstacle stands for. */
          readonly stackId?: number;
          /** The {@link PointLabelDatum.labelGroup} of the placed label this obstacle stands for. */
          readonly labelGroup?: string;
          /** Blocks {@link PointLabelDatum.yields yielding} labels too. */
          readonly outranks?: boolean;
          /** The lines of a multi-line label, which collide in place of {@link box}. */
          readonly lines?: readonly OrientedRect[];
      }
    | {
          readonly kind: 'orientedRect';
          readonly box: BoxBounds;
          readonly rect: OrientedRect;
          readonly category?: ObstacleCategory;
          readonly sourceId?: string;
          readonly entityIndex?: number;
          /** Blocks {@link PointLabelDatum.yields yielding} labels too. */
          readonly outranks?: boolean;
          /** The lines of a multi-line label, which collide in place of {@link rect}. */
          readonly lines?: readonly OrientedRect[];
      }
    | {
          readonly kind: 'custom';
          readonly box: BoxBounds;
          readonly overlaps: (box: BoxBounds) => boolean;
          readonly category?: ObstacleCategory;
          readonly sourceId?: string;
          readonly entityIndex?: number;
      }
    | {
          /** An item colliding by its drawn shape; `box` is the outline's bounds. */
          readonly kind: 'outline';
          readonly box: BoxBounds;
          readonly outline: ItemOutline;
          readonly category?: ObstacleCategory;
          readonly sourceId?: string;
          readonly entityIndex?: number;
      };

/** External obstacles, or a function producing them so a solve that never queries the index skips gathering. */
export type LabelObstacles = readonly LabelObstacle[] | (() => readonly LabelObstacle[]);

function circleOverlapsBox(cx: number, cy: number, r: number, x: number, y: number, w: number, h: number): boolean {
    if (r <= 0) {
        return false;
    }
    // Closest point on the box to the circle centre, clamped per-axis.
    let edgeX = cx;
    if (cx < x) {
        edgeX = x;
    } else if (cx > x + w) {
        edgeX = x + w;
    }
    let edgeY = cy;
    if (cy < y) {
        edgeY = y;
    } else if (cy > y + h) {
        edgeY = y + h;
    }
    const dx = cx - edgeX;
    const dy = cy - edgeY;
    // Squared-distance compare avoids Math.hypot's overflow-safe scaling on this per-obstacle hot path.
    // Strict, matching `boxCollides`: a box merely touching the circle is clear of it, not colliding.
    return dx * dx + dy * dy < r * r;
}

export function isPointLabelDatum(x: any): x is PointLabelDatum {
    return x != null && typeof x.point === 'object' && typeof x.label === 'object';
}

type MarkerGeometry = Pick<
    PointLabelDatum,
    'point' | 'markerSize' | 'markerShape' | 'markerStrokeWidth' | 'styledMarkerStrokeWidth' | 'anchor'
>;

/** The marker diameter a label's geometry is resolved against: the styled size when there is one. */
function markerSizeOf(d: MarkerGeometry): number {
    return d.markerSize ?? d.point.size;
}

/** Stamps a label datum with the marker its item is drawn with at rest, `style`, wherever that differs from the series'. */
export function stampRestingMarker(
    datum: {
        readonly point: Readonly<SizedPoint>;
        readonly markerStrokeWidth?: number;
        markerSize?: number;
        markerShape?: AgMarkerShape;
        markerRestyled?: boolean;
        styledMarkerStrokeWidth?: number;
        anchor?: Point;
    },
    style: { size?: number; shape?: AgMarkerShape; stroke?: unknown; strokeWidth?: number } | undefined,
    seriesShape: AgMarkerShape | undefined,
    itemStyled: boolean
): void {
    // An itemStyler's size supersedes the gap baked from the configured size; any other style's only when it
    // resizes the marker.
    const size = style?.size;
    datum.markerSize = itemStyled || size !== datum.point.size ? size : undefined;
    datum.markerShape = tracedShape(style?.shape, datum.markerSize ?? datum.point.size) ?? seriesShape;
    // The label and the marker obstacle both offset from the point by the anchor of the shape drawn there.
    datum.anchor = markerShapeAnchor(datum.markerShape);
    const strokeWidth = style == null ? undefined : drawnStrokeWidth(style.stroke, style.strokeWidth);
    datum.styledMarkerStrokeWidth = strokeWidth;
    datum.markerRestyled =
        datum.markerShape !== seriesShape ||
        (datum.markerSize != null && datum.markerSize !== datum.point.size) ||
        (strokeWidth != null && strokeWidth !== (datum.markerStrokeWidth ?? 0));
}

/**
 * Markers drawn without labels in the style `seriesStyleOf` gives, or, when the series restyles items, as each is
 * drawn at rest: `restingOf` gives the resting style and `itemStyled` says whether an item styler sized it.
 */
export function labelMarkers<TDatum extends { readonly point: Readonly<SizedPoint> }>(
    datums: readonly TDatum[],
    seriesStyleOf: (datum: TDatum) => LabelMarkerStyle | undefined,
    restingOf?: (datum: TDatum) => RestingItemStyle | undefined,
    itemStyled = false
): LabelMarkers<TDatum> {
    if (restingOf == null) return { datums, styleOf: seriesStyleOf };
    const out: Writeable<LabelMarkerStyle> = { shape: undefined, strokeWidth: 0 };
    return {
        datums,
        styleOf(datum) {
            const series = seriesStyleOf(datum);
            if (series == null) return;
            const style = restingOf(datum);
            if (style == null) return series;
            // As stampRestingMarker resolves a labelled marker.
            out.size = itemStyled || style.size !== datum.point.size ? style.size : undefined;
            out.shape = style.shape ?? series.shape;
            out.strokeWidth = drawnStrokeWidth(style.stroke, style.strokeWidth);
            return out;
        },
    };
}

/** How far a drawn marker's stroke reaches past its outline. */
function markerStrokeOutset(d: MarkerGeometry): number {
    return markerSizeOf(d) > 0 ? (d.styledMarkerStrokeWidth ?? d.markerStrokeWidth ?? 0) / 2 : 0;
}

/** How far an {@link PointLabelDatum.insideSize} candidate is held in from the edge of the marker drawn. */
function insideInsetOf(d: PointLabelDatum): number {
    return d.insidePadding == null ? 0 : itemContentInset(d.insidePadding, markerStrokeOutset(d));
}

/** A styled shape the label may trace: none for a marker that is not drawn or a name with no built-in shape. */
function tracedShape(shape: AgMarkerShape | undefined, size: number): AgMarkerShape | undefined {
    const drawn = size > 0;
    if (!drawn || shape == null) return undefined;
    return typeof shape === 'function' || isSupportedMarkerShape(shape) ? shape : undefined;
}

/**
 * Distance from the marker to its label. A styled marker size supersedes the `gap` node data baked from the
 * configured size, so nothing has to overwrite that baked value and no stale gap can outlive a styler.
 */
function labelGapOf(d: PointLabelDatum): number {
    const outset = markerStrokeOutset(d);
    if (d.markerSize == null) return (d.gap ?? d.point.size / 2) + outset;
    return d.markerSize > 0 ? d.markerSize / 2 + outset : DEFAULT_MARKERLESS_LABEL_GAP;
}

// Rotation angle (degrees) each orientation renders at, relative to a horizontal baseline:
// `horizontal` reads upright, the two `vertical` variants a quarter-turn in either direction.
export const orientationAngles: Record<AgChartLabelOrientation, number> = {
    horizontal: 0,
    vertical: -90,
    'vertical-reversed': 90,
};

export interface OrientationAnchor {
    readonly x: number;
    readonly y: number;
    readonly textAlign: CanvasTextAlign;
    readonly textBaseline: CanvasTextBaseline;
}

/**
 * Centre of the unrotated glyph box for a label at `anchor`. The renderer pivots rotation about this
 * centre, so it is orientation-invariant and seeds the engine's centred candidate box.
 */
export function labelGlyphCentre(anchor: OrientationAnchor, width: number, height: number): Point {
    let { x, y } = anchor;
    if (anchor.textAlign === 'left' || anchor.textAlign === 'start') {
        x += width / 2;
    } else if (anchor.textAlign === 'right' || anchor.textAlign === 'end') {
        x -= width / 2;
    }
    if (anchor.textBaseline === 'top') {
        y += height / 2;
    } else if (anchor.textBaseline === 'bottom') {
        y -= height / 2;
    }
    return { x, y };
}

/**
 * Centre of a bar label's drawn box, written into `out`. The anchor sits on the glyph's edge while the
 * box protrudes `padding[facing]` past it toward the bar, so the centre is pushed back by that padding —
 * otherwise the collision footprint reaches further onto a neighbour than what is rendered and the label
 * collides before its box actually touches.
 */
export function writeLabelBoxCentre(
    out: Point,
    anchor: OrientationAnchor,
    boxWidth: number,
    boxHeight: number,
    padding: Required<PaddingOptions>
): Point {
    const { x, y } = labelGlyphCentre(anchor, boxWidth, boxHeight);
    out.x = x;
    out.y = y;
    if (anchor.textAlign === 'right' || anchor.textAlign === 'end') {
        out.x += padding.right;
    } else if (anchor.textAlign === 'left' || anchor.textAlign === 'start') {
        out.x -= padding.left;
    } else {
        out.x += (padding.right - padding.left) / 2;
    }
    if (anchor.textBaseline === 'bottom') {
        out.y += padding.bottom;
    } else if (anchor.textBaseline === 'top') {
        out.y -= padding.top;
    } else {
        out.y += (padding.bottom - padding.top) / 2;
    }
    return out;
}

const labelPlacements: Record<LabelPlacement, { x: -1 | 0 | 1; y: -1 | 0 | 1 }> = {
    inside: { x: 0, y: 0 },
    top: { x: 0, y: -1 },
    bottom: { x: 0, y: 1 },
    left: { x: -1, y: 0 },
    right: { x: 1, y: 0 },
    'top-left': { x: -1, y: -1 },
    'top-right': { x: 1, y: -1 },
    'bottom-left': { x: -1, y: 1 },
    'bottom-right': { x: 1, y: 1 },
};

// Mutable marker obstacles pooled across passes to keep the per-marker hot path allocation-free. Both kinds
// share one property layout, so the obstacle reads stay monomorphic when circles and outlines mix.
interface PooledCircleObstacle {
    kind: 'circle';
    box: BoxBounds;
    cx: number;
    cy: number;
    r: number;
    outline: undefined;
    category: ObstacleCategory;
    sourceId: string | undefined;
}

interface PooledMarkerOutlineObstacle {
    kind: 'markerOutline';
    box: BoxBounds;
    cx: number;
    cy: number;
    r: number;
    outline: PlacedMarkerOutline;
    category: ObstacleCategory;
    sourceId: string | undefined;
}

// Mutable placed-label obstacle pooled across passes, mirroring markerPool.
interface PooledLabelObstacle {
    kind: 'rect' | 'orientedRect';
    box: BoxBounds;
    rect: OrientedRect;
    category: ObstacleCategory;
    labelGroup: string | undefined;
    outranks: boolean | undefined;
    // Slot-trade fields, by value so the pool holds no label, datum or candidate between solves.
    poolIndex: number;
    insertOrder: number;
    // The latest `insertOrder` when the label resolved: entries up to it are the ones its exclusions were tested on.
    resolvedAt: number;
    seriesOrdinal: number;
    // Where the label sits in its series' result list.
    resultSlot: number;
    memoBase: number;
    // The label has a first-choice baseline and a fallback, so it can give way in a trade.
    tradable: boolean;
    keepPolicy: number;
    baseline: BoxBounds;
    lines: OrientedRect[] | undefined;
    // Backing rects for `lines`, reused across solves.
    lineRects: OrientedRect[];
}

// Scratch state reused across passes (placeLabels is not reentrant in the single-threaded render loop).
const obstacleIndex = new SpatialIndex<LabelObstacle>();
const markerPool: PooledCircleObstacle[] = [];
const markerOutlinePool: PooledMarkerOutlineObstacle[] = [];
// Pooled outline obstacles the current solve placed, whose shapes it lets go of when it ends.
let placedOutlineCount = 0;
let placedCircleCount = 0;
const labelObstaclePool: PooledLabelObstacle[] = [];
const candidateBox: BoxBounds = { x: 0, y: 0, width: 0, height: 0 };
// Broad-phase query box: the candidate inflated by the positive part of the collision threshold, a
// superset of the narrow-phase test box even when the threshold is negative (a shrunk box).
const queryBox: BoxBounds = { x: 0, y: 0, width: 0, height: 0 };
// The marker inscribed rect an `inside` candidate is contained by, co-centred with its label box.
const insideRegionBox: BoxBounds = { x: 0, y: 0, width: 0, height: 0 };
const inflatedBox: BoxBounds = { x: 0, y: 0, width: 0, height: 0 };
// Threshold-adjusted regions, all live at once: the containment region (the datum's own region or the
// shared bounds), the per-candidate marker rect, and the own region as a glyph budget.
const deflatedRegionBox: BoxBounds = { x: 0, y: 0, width: 0, height: 0 };
const deflatedInsideRegionBox: BoxBounds = { x: 0, y: 0, width: 0, height: 0 };
const fitRegionBox: BoxBounds = { x: 0, y: 0, width: 0, height: 0 };
// OPTIMIZATION: scratch for the candidate's rotated rectangle, tested in place of its box when `candidateOriented`.
const candidateRect: OrientedRect = { cx: 0, cy: 0, halfWidth: 0, halfHeight: 0, cos: 1, sin: 0 };
// OPTIMIZATION: scratch for `candidateRect` without a positive threshold, for obstacles the threshold skips.
const unthresholdedRect: OrientedRect = { cx: 0, cy: 0, halfWidth: 0, halfHeight: 0, cos: 1, sin: 0 };
let candidateOriented = false;
// The candidate's lines when it collides by each of them; with none it collides by its box. See `LabelLineExtents`.
const candidateLines: number[] = [];
let candidateLineCount = 0;
// The rotation in degrees the candidate's lines are drawn at; its trig is resolved only when lines are tested.
let candidateLineRotation = 0;
let candidateLineTrigRotation = 0;
let candidateLineCos = 1;
let candidateLineSin = 0;
// The datum's line layout, set for the candidates of one label at a time.
let candidateLineLayout: LabelLineLayout | undefined;
// The text alignment of the positioned candidate's fit anchor, its lines' default alignment.
let candidateAnchorAlign: CanvasTextAlign | undefined;
// The datum's configured fit font, which measures the lines of text the engine did not refit.
let candidateFitFont: FontOptions | undefined;
// OPTIMIZATION: scratch for the line under test and the font a fitted label's lines are measured in.
const candidateLineRect: OrientedRect = { cx: 0, cy: 0, halfWidth: 0, halfHeight: 0, cos: 1, sin: 0 };
const lineBoundsBox: BoxBounds = { x: 0, y: 0, width: 0, height: 0 };
const lineFont: FontOptions = { fontSize: 0 };
// OPTIMIZATION: a cascade sizes one label at every placement and orientation; its lines are measured once.
let measuredText: NormalisedTextOrSegments | undefined;
let measuredAlign: LabelLineAlign | undefined;
const measuredFont: FontOptions = { fontSize: 0 };
let measuredCount = 0;
// The candidate datum's per-category obstacle config, set before each obstacle query.
let candidateAvoid: LabelAvoidance | undefined;
// Collision-detection threshold applied to the candidate's own box: positive grows it (more clearance),
// negative shrinks it (tolerates overlap). Set per label before its obstacle queries.
let candidateThreshold = 0;
// How far the candidate may poke out of its own bar yet lie on it: the overlap a negative threshold allows.
let candidateContainSlack = 0;
// The placement of the candidate being tested.
let candidatePlacement: LabelPlacement | undefined;
// Centre and radius of the candidate datum's own anchor marker, which the threshold never applies against.
// Radius disambiguates a coincident marker of a different size; -1 never matches.
let candidateOwnMarkerCx = 0;
let candidateOwnMarkerCy = 0;
let candidateOwnMarkerR = -1;
// The candidate's own bar rect: obstacles intersecting it are excluded, except foreign shapes.
let candidateOwnBox: BoxBounds | undefined;
// Series id and datum index naming the candidate's own shape and marker among the owned obstacles.
let candidateSourceId: string | undefined;
let candidateEntityIndex: number | undefined;
// The stack of the candidate's bar, whose shapes all count as its own.
let candidateStackId: number | undefined;
// The drawn box of the candidate's own shape, looked up from the index on first need per label.
let candidateOwnShape: BoxBounds | undefined;
let candidateOwnShapeResolved = false;
// Each source's rank in the solve's paint order (higher drawn over lower), and the candidate series' rank.
let solvePaintOrder: ReadonlyMap<string, number> | undefined;
let candidatePaintRank: number | undefined;
// The pixel ratio the solve's markers render at, which a custom marker shape is traced at.
let solvePixelRatio = 1;
// The candidate datum's label group: placed labels in the same group are never obstacles to it.
let candidateLabelGroup: string | undefined;
// The candidate datum gives way only to outranking obstacles.
let candidateYields = false;
// The item the candidate being tested is fitted inside, and how far its box is held clear of that item's edge.
let candidateOutline: ItemOutline | undefined;
let candidateOutlineInset = 0;
const outlineRegion = new OutlineFitRegion();

// A turned candidate's outline is read in the label's own frame: the world turned by the label's rotation about its anchor.
let turnCos = 1;
let turnSin = 0;
let turnPivotX = 0;
let turnPivotY = 0;
let candidateTextAlign: CanvasTextAlign = 'center';
const turnedPoint: Point = { x: 0, y: 0 };
const frameBox: BoxBounds = { x: 0, y: 0, width: 0, height: 0 };

function aimCandidateFrame(c: PositionedLabelCandidate, outline: ItemOutline): ItemOutline {
    const { anchor } = c.fitTo!;
    const angle = toRadians(c.rotation ?? 0);
    turnCos = Math.cos(angle);
    turnSin = Math.sin(angle);
    turnPivotX = anchor.x;
    turnPivotY = anchor.y;
    candidateTextAlign = anchor.textAlign;
    return angle === 0 ? outline : outline.turned(anchor.x, anchor.y, -angle);
}

/** The world point at `(x, y)` in the candidate's own frame, written into {@link turnedPoint}. */
function frameToWorld(x: number, y: number): Point {
    const dx = x - turnPivotX;
    const dy = y - turnPivotY;
    turnedPoint.x = turnPivotX + turnCos * dx - turnSin * dy;
    turnedPoint.y = turnPivotY + turnSin * dx + turnCos * dy;
    return turnedPoint;
}

/** Whether the candidate's outline holds its `width` × `height` box, centred where {@link candidateBox} is. */
function outlineHoldsCandidate(width: number, height: number): boolean {
    const dx = candidateBox.x + candidateBox.width / 2 - turnPivotX;
    const dy = candidateBox.y + candidateBox.height / 2 - turnPivotY;
    frameBox.x = turnPivotX + turnCos * dx + turnSin * dy - width / 2;
    frameBox.y = turnPivotY - turnSin * dx + turnCos * dy - height / 2;
    frameBox.width = width;
    frameBox.height = height;
    if (candidateOutline!.contains(frameBox, candidateOutlineInset)) return true;
    return outlineHoldsLines(width, height);
}

// The font and any reduced size the candidate's text was last fitted at, so a boxless block can be tested line by line.
let candidateLabelFont: FontOptions | undefined;
let candidateLabelFontSize: number | undefined;
// The last font {@link sizedCandidateFont} resized, kept so repeat tests of one fit build it once.
let sizedFontBase: FontOptions | undefined;
let sizedFontSize: number | undefined;
let sizedFont: FontOptions | undefined;
const lineBox: BoxBounds = { x: 0, y: 0, width: 0, height: 0 };

function sizedCandidateFont(font: FontOptions, fontSize: number | undefined): FontOptions {
    if (fontSize == null) return font;
    if (sizedFontBase !== font || sizedFontSize !== fontSize) {
        sizedFontBase = font;
        sizedFontSize = fontSize;
        sizedFont = fontWithSize(font, fontSize);
    }
    return sizedFont!;
}

/**
 * Whether the outline holds each line of the candidate's boxless plain text, laid out in {@link frameBox}: text
 * wrapped to a tapering item is held line by line where the box round the whole block is not. A stack's text is
 * only its first block, so a stack is held by its box alone.
 */
function outlineHoldsLines(width: number, height: number): boolean {
    const { text } = candidateLabel;
    const boxless = width === candidateLabel.glyphWidth && height === candidateLabel.glyphHeight;
    if (
        candidateLabelFont == null ||
        candidateStack != null ||
        !boxless ||
        width !== candidateLabel.width ||
        typeof text !== 'string'
    ) {
        return false;
    }
    let lines = 1;
    for (let at = text.indexOf('\n'); at !== -1; at = text.indexOf('\n', at + 1)) lines++;
    if (lines < 2) return false;
    const font = sizedCandidateFont(candidateLabelFont, candidateLabelFontSize);
    const lineHeight = height / lines;
    const { x, y } = frameBox;
    let start = 0;
    for (let i = 0; i < lines; i++) {
        const end = text.indexOf('\n', start);
        const line = end === -1 ? text.slice(start) : text.slice(start, end);
        start = end + 1;
        const lineWidth = measureLabelText(line, font).width;
        let left = x + (width - lineWidth) / 2;
        if (candidateTextAlign === 'left' || candidateTextAlign === 'start') left = x;
        else if (candidateTextAlign === 'right' || candidateTextAlign === 'end') left = x + width - lineWidth;
        lineBox.x = left;
        lineBox.y = y + i * lineHeight;
        lineBox.width = lineWidth;
        lineBox.height = lineHeight;
        if (!candidateOutline!.contains(lineBox, candidateOutlineInset)) return false;
    }
    return true;
}

/** Re-aims the rotated rect a turned candidate collides by on {@link candidateBox}'s centre. */
function syncCandidateRect(c: PositionedLabelCandidate, width: number, height: number) {
    if (!candidateOriented) return;
    const { x, y, width: cw, height: ch } = candidateBox;
    const grow = 2 * candidateThreshold;
    writeOrientedRect(candidateRect, x + cw / 2, y + ch / 2, width + grow, height + grow, c.rotation ?? 0);
}
// The label's text/box after the fit step, reused per candidate to keep the hot path allocation-free.
// `dropped` is how many characters truncation removed and `shrink` how much of the source text's area the
// glyph gave up, ranking candidates when none holds the full text at full size; `fontSize` is the
// auto-sized reduction. `maxWidth`/`maxHeight` are the glyph budget that produced it (`Infinity` when
// unbounded), which a shrink pass narrows further.
const fittedLabel: {
    text: NormalisedTextOrSegments;
    width: number;
    height: number;
    dropped: number;
    shrink: number;
    fontSize: number | undefined;
    maxWidth: number;
    maxHeight: number;
} = {
    text: '',
    width: 0,
    height: 0,
    dropped: 0,
    shrink: 0,
    fontSize: undefined,
    maxWidth: Infinity,
    maxHeight: Infinity,
};
// The fit policy bounded by the current candidate's container, refilled per candidate.
const boundedFit: {
    maxWidth?: number;
    maxHeight?: number;
    wrapping?: TextWrap;
    overflowStrategy?: OverflowStrategy;
    minimumFontSize?: number;
    region?: FitRegion;
    regionAlign?: RegionAlign;
    boxed?: boolean;
} = {};
// Reduced font size the candidate being tested was fitted at, `undefined` at the configured size. Read
// by `recordBestChoice` rather than threaded through it as one more positional argument.
let candidateFontSize: number | undefined;
// Stands in for a released policy, so the scratch keeps no series' fit between solves.
const releasedPolicy: LabelFit = {};
// Fit policy the candidate being tested was sized under, which its obstacle re-fit keeps.
let candidatePolicy: LabelFit = releasedPolicy;
// The restyled-marker policy, refilled per datum; its copy of the series base is redone only when that changes.
const restyledPolicy: InsideMarkerPolicyScratch = { policy: {}, region: new InsetMaskFitRegion() };
let restyledPolicyBase: LabelFit | undefined;
// Size the collision-shrink search is currently re-running the cascade at, `undefined` outside a trial.
let candidateTrialFontSize: number | undefined;
// The candidate font at the trial size, refilled per candidate while a trial is running.
const trialFont: FontOptions = { fontSize: 0 };
// Largest size the current label's candidates resolved to outside a trial, where its shrink search starts.
let candidateLargestFontSize = 0;

/**
 * `font` resized to the size the collision-shrink search is trialling, or `font` itself outside a trial.
 * A trial above a size an `itemStyler` resolved lower is clamped back to it; only the size is overridden,
 * keeping the family and weight the styler chose.
 */
function candidateFontAt(font: FontOptions): FontOptions {
    if (candidateTrialFontSize == null) {
        candidateLargestFontSize = Math.max(candidateLargestFontSize, font.fontSize);
        return font;
    }
    if (candidateTrialFontSize >= font.fontSize) return font;
    trialFont.fontSize = candidateTrialFontSize;
    trialFont.fontStyle = font.fontStyle;
    trialFont.fontWeight = font.fontWeight;
    trialFont.fontFamily = font.fontFamily;
    trialFont.lineHeight = lineHeightAtSize(font, candidateTrialFontSize);
    return trialFont;
}
// Per-datum inputs to `cascadeCandidates`, refilled by `placeAvoidingLabel` before it runs. Held here
// rather than passed so the cascade can be re-run without allocating a closure or an argument list.
let cascadeDatum: PointLabelDatum | undefined;
let cascadeIndex = 0;
let cascadePlacements: readonly LabelPlacement[] | undefined;
let cascadeOrientations: AgChartLabelOrientation[] | undefined;
let cascadeSingleOrientation: AgChartLabelOrientation | undefined;
let cascadeStyle: CandidateStyleResolver | undefined;
let cascadeFitSource: { width: number; height: number } | undefined;
// Measurer for the configured font, looked up once per label rather than per shrink attempt.
let cascadeMeasurer: TextMeasurer | undefined;
// Narrowest glyph budget a re-fit of the unstyled source text can keep a character in, `undefined` until
// first needed and `Infinity` once it is known that the text has no floor that can be told cheaply.
let cascadeMinRefitWidth: number | undefined;
let cascadeGap = 0;
let cascadeSpacing = 0;
let cascadeInflate = 0;
let cascadeThreshold = 0;
let cascadeContainThreshold = 0;
let cascadeRawRegion: BoxBounds;
let cascadeRegion: BoxBounds;
let cascadeFitRegion: BoxBounds | undefined;
let cascadeFlushToRegion = false;
let cascadeKeepBest = false;
// Glyph budget of the candidate being fitted, refilled per candidate on the compass path.
const candidateContainer = { width: 0, height: 0 };
// The datum's source text measured under one candidate font, keyed by that font, so the common case of one
// font per datum measures once. The key is cleared at the start of each datum's cascade.
const styledSource = { width: 0, height: 0 };
let styledSourceSize = Number.NaN;
let styledSourceStyle: FontOptions['fontStyle'];
let styledSourceWeight: FontOptions['fontWeight'];
let styledSourceFamily: FontOptions['fontFamily'];
let styledSourceLineHeight: FontOptions['lineHeight'];
// Drawn-box centre of a positioned candidate whose box a re-fit resized.
const boxCentre: Point = { x: 0, y: 0 };
const resizeShift: Point = { x: 0, y: 0 };
// Rotated axis-aligned footprint, written per candidate to keep the rotation loop allocation-free.
const rotatedSize = { width: 0, height: 0 };

function inflateBoxInto(dest: BoxBounds, src: BoxBounds, inflate: number) {
    dest.x = src.x - inflate;
    dest.y = src.y - inflate;
    dest.width = src.width + 2 * inflate;
    dest.height = src.height + 2 * inflate;
}

/**
 * How much of the collision threshold a containment region takes: only the negative part, which is spill
 * allowance — the label may overflow the region by that much without counting as a collision. A positive
 * threshold must not inset a containment region, because the label is flushed against that region's raw
 * edge and an inset bound could then only ever reject it. A positive threshold clears other obstacles only.
 */
function containmentThreshold(threshold: number): number {
    return Math.min(threshold, 0);
}

// Insetting the region by the threshold is the same predicate as inflating the box by it, and the
// region form is what the least-overflow ranking can share.
function deflateRegion(dest: BoxBounds, src: BoxBounds, threshold: number): BoxBounds {
    if (threshold === 0) return src;
    dest.x = src.x + threshold;
    dest.y = src.y + threshold;
    dest.width = Math.max(0, src.width - 2 * threshold);
    dest.height = Math.max(0, src.height - 2 * threshold);
    return dest;
}

// A label's own room, widened by the spill allowance of a negative threshold.
function spillContainer(container: { width: number; height: number } | undefined, threshold: number) {
    const spill = containmentThreshold(threshold);
    if (container == null || spill === 0) return container;
    candidateContainer.width = container.width - 2 * spill;
    candidateContainer.height = container.height - 2 * spill;
    return candidateContainer;
}

/** A maximum rather than a sum, so an obstacle spanning several index cells needs no de-duplicating. */
let candidateWorstOverlap = 0;

/** Approximates a circle by its box: this only orders candidates, it does not decide whether they collide. */
function worstObstacleOverlap(o: LabelObstacle): void {
    if (!obstacleOverlapsCandidate(o)) return;
    const { x, y, width, height } = candidateBox;
    const overlapWidth = Math.min(x + width, o.box.x + o.box.width) - Math.max(x, o.box.x);
    const overlapHeight = Math.min(y + height, o.box.y + o.box.height) - Math.max(y, o.box.y);
    if (overlapWidth > 0 && overlapHeight > 0) {
        candidateWorstOverlap = Math.max(candidateWorstOverlap, overlapWidth * overlapHeight);
    }
}

function isOwnMarker(o: LabelObstacle): boolean {
    return (
        (o.kind === 'circle' || o.kind === 'markerOutline') &&
        o.sourceId === candidateSourceId &&
        (o.category ?? 'shape') === 'marker' &&
        o.cx === candidateOwnMarkerCx &&
        o.cy === candidateOwnMarkerCy &&
        o.r === candidateOwnMarkerR
    );
}

/**
 * The box `o` is tested against. A positive threshold never applies against the label's own marker, nor against
 * another bar beside a label lying wholly inside its own bar, whose edge already keeps the two apart.
 */
function obstacleTestBox(o: LabelObstacle): BoxBounds | undefined {
    if (candidateThreshold > 0 && (isOwnMarker(o) || (isOtherDatumShape(o) && candidateWithinOwnShape()))) {
        return candidateBox;
    }
    return candidateTestBox();
}

/** True when `o` is a shape owned by a datum other than the candidate's. */
function isOtherDatumShape(o: LabelObstacle): boolean {
    if (o.kind !== 'rect' || (o.category ?? 'shape') !== 'shape') return false;
    if (o.entityIndex == null || candidateEntityIndex == null) return false;
    return o.entityIndex !== candidateEntityIndex || o.sourceId !== candidateSourceId;
}

/** True when `o` is a shape owned by a datum other than the candidate's, outside the candidate's stack. */
function isForeignShape(o: LabelObstacle): boolean {
    // Stack siblings (and aggregated buckets) overlap one another, so the whole stack is its own.
    return isOtherDatumShape(o) && !inCandidateStack(o);
}

function inCandidateStack(o: LabelObstacle): boolean {
    return o.kind === 'rect' && o.stackId != null && o.stackId === candidateStackId;
}

/** True when `o` is the candidate's own sector or column, whose outline the own-box test cannot excuse. */
function isOwnOutlinedShape(o: LabelObstacle, category: ObstacleCategory): boolean {
    return (
        o.kind !== 'rect' &&
        category === 'shape' &&
        o.entityIndex != null &&
        o.entityIndex === candidateEntityIndex &&
        o.sourceId === candidateSourceId
    );
}

function matchOwnShape(o: LabelObstacle): boolean {
    if (o.kind !== 'rect' || (o.category ?? 'shape') !== 'shape') return false;
    if (o.entityIndex !== candidateEntityIndex || o.sourceId !== candidateSourceId) return false;
    candidateOwnShape = o.box;
    return true;
}

function resolveOwnShape() {
    if (candidateOwnShapeResolved) return;
    candidateOwnShapeResolved = true;
    candidateOwnShape = undefined;
    if (candidateOwnBox != null) queryObstacles(candidateOwnBox, matchOwnShape);
}

// The label's own extent, within the slack a negative threshold allows, written by `measureCandidateExtent`.
const candidateExtent = { x0: 0, y0: 0, x1: 0, y1: 0 };

function measureCandidateExtent() {
    if (candidateOriented) {
        // The rect already carries the threshold, so take back any positive part to measure the label itself.
        const { cx, cy, cos, sin } = candidateRect;
        const halfWidth = candidateRect.halfWidth - Math.max(candidateThreshold, 0);
        const halfHeight = candidateRect.halfHeight - Math.max(candidateThreshold, 0);
        const extentX = Math.abs(cos) * halfWidth + Math.abs(sin) * halfHeight;
        const extentY = Math.abs(sin) * halfWidth + Math.abs(cos) * halfHeight;
        candidateExtent.x0 = cx - extentX;
        candidateExtent.y0 = cy - extentY;
        candidateExtent.x1 = cx + extentX;
        candidateExtent.y1 = cy + extentY;
    } else {
        const slack = candidateContainSlack;
        const { x, y, width, height } = candidateBox;
        candidateExtent.x0 = x + slack;
        candidateExtent.y0 = y + slack;
        candidateExtent.x1 = x + width - slack;
        candidateExtent.y1 = y + height - slack;
    }
}

/** True when the candidate's overlap with `under` lies on its own drawn bar, within the slack a negative threshold allows. */
function overlapLiesOnOwnShape(under: BoxBounds): boolean {
    resolveOwnShape();
    const own = candidateOwnShape;
    if (own == null) return false;
    measureCandidateExtent();
    let { x0, y0, x1, y1 } = candidateExtent;
    x0 = Math.max(x0, under.x);
    y0 = Math.max(y0, under.y);
    x1 = Math.min(x1, under.x + under.width);
    y1 = Math.min(y1, under.y + under.height);
    return x0 >= x1 || y0 >= y1 || boxContains(own, x0, y0, x1 - x0, y1 - y0);
}

/** True when series `sourceId` is painted under the candidate's series. */
function paintedUnderCandidate(sourceId: string | undefined): boolean {
    // The candidate's own series shares its paint level, so is never under it.
    if (candidatePaintRank == null || sourceId == null || sourceId === candidateSourceId) return false;
    const rank = solvePaintOrder?.get(sourceId);
    return rank != null && rank < candidatePaintRank;
}

/** True when the label, measured by `measureCandidateExtent`, lies wholly inside `box`. */
function candidateExtentWithin(box: BoxBounds): boolean {
    const { x0, y0, x1, y1 } = candidateExtent;
    return x0 >= box.x && y0 >= box.y && x1 <= box.x + box.width && y1 <= box.y + box.height;
}

function unthresholdedCandidateRect(): OrientedRect {
    const inset = Math.max(candidateThreshold, 0);
    if (inset === 0) return candidateRect;
    Object.assign(unthresholdedRect, candidateRect);
    unthresholdedRect.halfWidth -= inset;
    unthresholdedRect.halfHeight -= inset;
    return unthresholdedRect;
}

function candidateWithinOwnShape(): boolean {
    resolveOwnShape();
    if (candidateOwnShape == null) return false;
    measureCandidateExtent();
    return candidateExtentWithin(candidateOwnShape);
}

/**
 * True when foreign shape `o` does not compete with the label on its own bar: a bar of another series painted under
 * it, or a bar of its own series the label lies wholly inside, whichever is drawn on top, since only crossing a
 * bar's edge makes the label read as that bar's.
 */
function foreignShapeHidden(o: LabelObstacle): boolean {
    if (o.sourceId === candidateSourceId) return overlapLiesOnOwnShape(o.box) && candidateExtentWithin(o.box);
    return paintedUnderCandidate(o.sourceId) && overlapLiesOnOwnShape(o.box);
}

/** True when `o` is one of the obstacles the candidate is allowed to sit on, so no test applies to it. */
function obstacleExcluded(o: LabelObstacle): boolean {
    if (tradeHolderOrder !== Infinity && insertedAfterHolder(o)) return false;
    if (ignoringSoftMarkers && o.category === 'marker' && isSoftMarkerSource(o.sourceId)) return true;
    if (candidateLabelGroup != null && o.kind === 'rect' && o.labelGroup === candidateLabelGroup) {
        return true;
    }
    // Its own item holds the label; how far it may leave that item is the outline's containment.
    if (
        o.kind === 'outline' &&
        o.entityIndex != null &&
        o.entityIndex === candidateEntityIndex &&
        o.sourceId === candidateSourceId
    ) {
        return true;
    }
    if (candidateYields && ((o.kind !== 'rect' && o.kind !== 'orientedRect') || o.outranks !== true)) {
        return true;
    }

    const category = o.category ?? 'shape';
    // An `inside` label is centred on its own marker and drawn over the markers of series painted under it.
    if (
        candidatePlacement === 'inside' &&
        (isOwnMarker(o) || (category === 'marker' && paintedUnderCandidate(o.sourceId)))
    ) {
        return true;
    }

    if (isOwnOutlinedShape(o, category)) return true;

    // Another datum's bar blocks wherever it shows; the own bar hides it only where painted over it.
    if (isForeignShape(o)) {
        if (foreignShapeHidden(o)) return true;
    } else if (
        // The own box excuses what is drawn under the label, never another label or an overlay.
        candidateOwnBox != null &&
        category !== 'label' &&
        !isOverlayCategory(category) &&
        boxCollides(o.box, candidateOwnBox.x, candidateOwnBox.y, candidateOwnBox.width, candidateOwnBox.height)
    ) {
        return true;
    }

    return !avoidsCategory(candidateAvoid, category);
}

/** Whether `avoid` keeps a label clear of `category`; axis labels are opt-in, every other category opt-out. */
function avoidsCategory(avoid: LabelAvoidance | undefined, category: ObstacleCategory): boolean {
    const enabled = avoid?.[category];
    return category === 'axisLabel' ? enabled === true : enabled !== false;
}

/**
 * The box obstacles are tested against: the candidate box grown (positive threshold) or shrunk (negative)
 * by the collision threshold. `undefined` when a negative threshold collapses it past its own extent,
 * meaning the label tolerates any overlap rather than testing an inverted box.
 */
function candidateTestBox(): BoxBounds | undefined {
    // No inflation (the common case, threshold 0): test the candidate box directly.
    if (candidateThreshold === 0) return candidateBox;
    inflateBoxInto(inflatedBox, candidateBox, candidateThreshold);
    if (inflatedBox.width <= 0 || inflatedBox.height <= 0) return undefined;
    return inflatedBox;
}

function obstacleOverlapsBox(o: LabelObstacle, testBox: BoxBounds): boolean {
    if (candidateOriented) return obstacleOverlapsCandidateRect(o, testBox);
    const { x, y, width, height } = testBox;
    switch (o.kind) {
        case 'circle':
            return circleOverlapsBox(o.cx, o.cy, o.r, x, y, width, height);
        case 'markerOutline': {
            const halfWidth = width / 2;
            const halfHeight = height / 2;
            return (
                boxCollides(o.box, x, y, width, height) &&
                markerOutlineOverlapsRect(o.outline, x + halfWidth, y + halfHeight, halfWidth, halfHeight, 1, 0)
            );
        }
        case 'rect':
            return boxCollides(o.box, x, y, width, height) && (o.lines == null || anyLineOverlapsBox(o.lines, testBox));
        case 'orientedRect':
            return (
                orientedRectOverlapsBox(o.rect, testBox) && (o.lines == null || anyLineOverlapsBox(o.lines, testBox))
            );
        case 'custom':
            return o.overlaps(testBox);
        case 'outline':
            return o.outline.overlaps(testBox);
    }
}

function obstacleOverlapsCandidateRect(o: LabelObstacle, testBox: BoxBounds): boolean {
    const rect = testBox === candidateBox ? unthresholdedCandidateRect() : candidateRect;
    if (rect.halfWidth <= 0 || rect.halfHeight <= 0) return false;
    switch (o.kind) {
        case 'circle':
            return orientedRectOverlapsCircle(rect, o.cx, o.cy, o.r);
        case 'markerOutline': {
            const { cx, cy, halfWidth, halfHeight, cos, sin } = rect;
            return (
                orientedRectOverlapsBox(rect, o.box) &&
                markerOutlineOverlapsRect(o.outline, cx, cy, halfWidth, halfHeight, cos, sin)
            );
        }
        case 'rect':
            return orientedRectOverlapsBox(rect, o.box) && (o.lines == null || anyLineOverlapsRect(o.lines, rect));
        case 'orientedRect':
            return orientedRectsOverlap(rect, o.rect) && (o.lines == null || anyLineOverlapsRect(o.lines, rect));
        case 'custom':
            return o.overlaps(testBox);
        case 'outline':
            return o.outline.overlaps(testBox);
    }
}

/** A rotated label fitted inside its own shape, or opting in, collides by its rotated rectangle, not its axis-aligned box. */
function collidesByRotatedRect(candidate: PositionedLabelCandidate | undefined, rotation: number | undefined) {
    if (rotation == null || rotation % 90 === 0) return false;
    const fitTo = candidate?.fitTo;
    return candidate?.orientedCollision === true || fitTo?.outline != null;
}

function obstacleOverlapsCandidate(o: LabelObstacle): boolean {
    if (obstacleExcluded(o)) return false;
    const testBox = obstacleTestBox(o);
    if (testBox == null || !obstacleOverlapsBox(o, testBox)) return false;
    // The lines lie within the box, so only a box that overlaps needs them tested.
    return candidateLineCount === 0 || candidateLinesOverlap(o, testBox === candidateBox ? 0 : candidateThreshold);
}

/** Measures the candidate's drawn lines in its fitted `font` at `fontSize`; a boxed candidate has none. */
function measureCandidateLines(
    text: NormalisedTextOrSegments,
    font: FontOptions | undefined,
    fontSize: number | undefined,
    boxed: boolean | undefined
) {
    candidateLineCount = 0;
    const layout = candidateLineLayout;
    if (layout == null || boxed) return;
    const anchorAlign = candidateAnchorAlign;
    const align = layout.align ?? (anchorAlign == null ? undefined : labelLineAlign(anchorAlign));
    let lineFontAt = font ?? layout.font ?? candidateFitFont;
    if (align == null || lineFontAt == null) return;
    if (fontSize != null && fontSize !== lineFontAt.fontSize) {
        lineFont.fontSize = fontSize;
        lineFont.fontStyle = lineFontAt.fontStyle;
        lineFont.fontWeight = lineFontAt.fontWeight;
        lineFont.fontFamily = lineFontAt.fontFamily;
        lineFont.lineHeight = lineHeightAtSize(lineFontAt, fontSize);
        lineFontAt = lineFont;
    }
    if (text === measuredText && align === measuredAlign && sameFont(lineFontAt, measuredFont)) {
        candidateLineCount = measuredCount;
        return;
    }
    candidateLineCount = writeLabelLineExtents(candidateLines, text, lineFontAt, align);
    measuredText = text;
    measuredAlign = align;
    measuredFont.fontSize = lineFontAt.fontSize;
    measuredFont.fontStyle = lineFontAt.fontStyle;
    measuredFont.fontWeight = lineFontAt.fontWeight;
    measuredFont.fontFamily = lineFontAt.fontFamily;
    measuredFont.lineHeight = lineFontAt.lineHeight;
    measuredCount = candidateLineCount;
}

function sameFont(a: FontOptions, b: FontOptions): boolean {
    return (
        a.fontSize === b.fontSize &&
        a.fontStyle === b.fontStyle &&
        a.fontWeight === b.fontWeight &&
        a.fontFamily === b.fontFamily &&
        a.lineHeight === b.lineHeight
    );
}

/** Turns the candidate's lines by the rotation it is drawn at, unless its layout draws them at its own. */
function setCandidateLineRotation(rotationDeg: number | undefined) {
    candidateLineRotation = candidateLineLayout?.rotation ?? rotationDeg ?? 0;
}

function resolveCandidateLineTrig() {
    const rotation = candidateLineRotation;
    if (rotation === candidateLineTrigRotation) return;
    candidateLineTrigRotation = rotation;
    const angle = (rotation * Math.PI) / 180;
    candidateLineCos = Math.cos(angle);
    candidateLineSin = Math.sin(angle);
}

function candidateLinesSnapshot(): LabelLineExtents | undefined {
    return candidateLineCount === 0 ? undefined : candidateLines.slice();
}

/** Whether any of the candidate's lines, grown by `inflate`, overlaps `o`. */
function candidateLinesOverlap(o: LabelObstacle, inflate: number): boolean {
    const cx = candidateBox.x + candidateBox.width / 2;
    const cy = candidateBox.y + candidateBox.height / 2;
    const rect = candidateLineRect;
    resolveCandidateLineTrig();
    for (let i = 0; i < candidateLineCount; i++) {
        if (!writeLabelLineRect(rect, candidateLines, i, cx, cy, candidateLineCos, candidateLineSin, inflate)) continue;
        if (obstacleOverlapsLineRect(o, rect)) return true;
    }
    return false;
}

function obstacleOverlapsLineRect(o: LabelObstacle, rect: OrientedRect): boolean {
    switch (o.kind) {
        case 'circle':
            return orientedRectOverlapsCircle(rect, o.cx, o.cy, o.r);
        case 'markerOutline':
            return (
                lineRectOverlapsBox(rect, o.box) &&
                markerOutlineOverlapsRect(
                    o.outline,
                    rect.cx,
                    rect.cy,
                    rect.halfWidth,
                    rect.halfHeight,
                    rect.cos,
                    rect.sin
                )
            );
        case 'rect':
            return o.lines == null ? lineRectOverlapsBox(rect, o.box) : anyLineOverlapsRect(o.lines, rect);
        case 'orientedRect':
            return o.lines == null ? orientedRectsOverlap(rect, o.rect) : anyLineOverlapsRect(o.lines, rect);
        case 'custom':
            return o.overlaps(lineRectBoundsInto(lineBoundsBox, rect));
        case 'outline':
            return o.outline.overlaps(lineRectBoundsInto(lineBoundsBox, rect));
    }
}

function anyLineOverlapsRect(lines: readonly OrientedRect[], rect: OrientedRect): boolean {
    for (const line of lines) {
        if (lineRectsOverlap(line, rect)) return true;
    }
    return false;
}

function anyLineOverlapsBox(lines: readonly OrientedRect[], box: BoxBounds): boolean {
    for (const line of lines) {
        if (lineRectOverlapsBox(line, box)) return true;
    }
    return false;
}

/** Side of the candidate box a shrink brings in to clear an obstacle. */
type RetreatSide = 'left' | 'right' | 'top' | 'bottom';

// How far each side of the candidate box has to come in to clear the obstacles it hits, written by
// `measureShrinkReduction`. A shrink spends the sum of an axis' pair on that axis' extent, and slides a
// centred box by half their difference so the room it gives up comes off the side the obstacle is on.
const shrinkIntrusion: Record<RetreatSide, number> = { left: 0, right: 0, top: 0, bottom: 0 };
// Extent reduction and post-recentre translation those intrusions add up to.
const shrinkReduction = { width: 0, height: 0 };
// Intrusion beyond which the re-fit is known to erase the text, so the reduction query can stop early.
let shrinkWidthCap = Infinity;
let shrinkHeightCap = Infinity;
const shrinkSlide: Point = { x: 0, y: 0 };
// Furthest a positioned candidate moves along its slide axis: enough to settle a near miss, not a new placement.
const MAX_NUDGE = 4;
// Furthest a centred box may slide along each axis before it shrinks evenly about its anchor instead.
let shrinkSlideLimitX = Infinity;
let shrinkSlideLimitY = Infinity;
// Which edge of the box the placement pins against its anchor: positive the min edge (left/top), negative
// the max edge (right/bottom), zero neither — a centred box, whose every edge a shrink can move.
let shrinkPinX = 0;
let shrinkPinY = 0;
// Least retreat worth taking off each axis: a re-fit answering obstacles may not shrink the font, so height
// only comes back a whole line at a time and any smaller reduction returns the box unchanged.
let shrinkFloorX = 0;
let shrinkFloorY = 0;
// The obstacle's extent along each axis, across the candidate's own span on the other.
const obstacleSpanX = { min: 0, max: 0 };
const obstacleSpanY = { min: 0, max: 0 };
// The four retreats one obstacle offers, refilled per obstacle: how far each side must come in, or
// `Infinity` for a side the box cannot afford to move that far.
const sideRetreat: Record<RetreatSide, number> = { left: Infinity, right: Infinity, top: Infinity, bottom: Infinity };
const RETREAT_SIDES: readonly RetreatSide[] = ['left', 'right', 'top', 'bottom'];

/** True when a shrink can bring that edge of the box in, rather than the placement pinning it in place. */
function sideRetreats(pin: number, isMinEdge: boolean): boolean {
    return pin === 0 || pin > 0 !== isMinEdge;
}

/** An obstacle's real extent at the label, so the label never retreats from box corners the obstacle leaves empty. */
function writeObstacleSpans(o: LabelObstacle, left: number, top: number, right: number, bottom: number) {
    if (o.kind === 'markerOutline') {
        markerOutlineSpans(obstacleSpanX, obstacleSpanY, o.outline, left, top, right, bottom);
        return;
    }
    if (o.kind === 'orientedRect') {
        orientedRectSpans(obstacleSpanX, obstacleSpanY, o.rect, left, top, right, bottom);
        return;
    }
    if (o.kind === 'custom') {
        probeObstacleSpans(o, left, top, right, bottom);
        return;
    }
    if (o.kind === 'outline') {
        probeObstacleSpans(o.outline, left, top, right, bottom);
        return;
    }
    if (o.kind !== 'circle') {
        obstacleSpanX.min = o.box.x;
        obstacleSpanX.max = o.box.x + o.box.width;
        obstacleSpanY.min = o.box.y;
        obstacleSpanY.max = o.box.y + o.box.height;
        return;
    }
    const dy = Math.max(0, o.cy - bottom, top - o.cy);
    const halfWidth = Math.sqrt(Math.max(0, o.r * o.r - dy * dy));
    obstacleSpanX.min = o.cx - halfWidth;
    obstacleSpanX.max = o.cx + halfWidth;
    const dx = Math.max(0, o.cx - right, left - o.cx);
    const halfHeight = Math.sqrt(Math.max(0, o.r * o.r - dx * dx));
    obstacleSpanY.min = o.cy - halfHeight;
    obstacleSpanY.max = o.cy + halfHeight;
}

/** Anything with an exact overlap test, such as a custom obstacle or an item outline. */
type ProbedShape = { overlaps(box: BoxBounds): boolean };

// Finest retreat the probe resolves; the shrunk box is re-tested against the obstacle either way.
const PROBE_PRECISION = 1 / 16;
// OPTIMIZATION: scratch for the trimmed boxes the probe tests.
const probeBox: BoxBounds = { x: 0, y: 0, width: 0, height: 0 };

/**
 * Spans for an obstacle whose box overstates its shape, such as a neighbouring sector: from the least
 * retreat of each side that clears its own overlap test. A side no retreat clears gets the whole extent.
 */
function probeObstacleSpans(o: ProbedShape, left: number, top: number, right: number, bottom: number) {
    obstacleSpanX.max = left + clearingRetreat(o, 'left', left, top, right, bottom);
    obstacleSpanX.min = right - clearingRetreat(o, 'right', left, top, right, bottom);
    obstacleSpanY.max = top + clearingRetreat(o, 'top', left, top, right, bottom);
    obstacleSpanY.min = bottom - clearingRetreat(o, 'bottom', left, top, right, bottom);
}

/** Binary search over a retreat of `side`: trimming a box never adds overlap, so the clear retreats are contiguous. */
function clearingRetreat(
    o: ProbedShape,
    side: RetreatSide,
    left: number,
    top: number,
    right: number,
    bottom: number
): number {
    const extent = side === 'left' || side === 'right' ? right - left : bottom - top;
    let clear = extent - PROBE_PRECISION;
    if (clear <= 0 || overlapsTrimmed(o, side, clear, left, top, right, bottom)) return extent;
    let blocked = 0;
    while (clear - blocked > PROBE_PRECISION) {
        const mid = (blocked + clear) / 2;
        if (overlapsTrimmed(o, side, mid, left, top, right, bottom)) {
            blocked = mid;
        } else {
            clear = mid;
        }
    }
    return clear;
}

function overlapsTrimmed(
    o: ProbedShape,
    side: RetreatSide,
    retreat: number,
    left: number,
    top: number,
    right: number,
    bottom: number
): boolean {
    probeBox.x = side === 'left' ? left + retreat : left;
    probeBox.y = side === 'top' ? top + retreat : top;
    probeBox.width = right - left - (side === 'left' || side === 'right' ? retreat : 0);
    probeBox.height = bottom - top - (side === 'top' || side === 'bottom' ? retreat : 0);
    return o.overlaps(probeBox);
}

/**
 * A retreat the box can afford, or `Infinity`. A retreat past the whole extent is no candidate at all: a
 * label clipping the edge of a wide bar must not be asked to shrink past the bar's far side. `floor` is the
 * least retreat the re-fit can spend on that axis, below which it hands the same box back.
 */
function affordableRetreat(retreat: number, extent: number, allowed: boolean, floor: number): number {
    return allowed && retreat >= floor && retreat > 0 && retreat < extent ? retreat : Infinity;
}

// Never returns a verdict: the reduction must answer every obstacle, unlike the collision test.
function accumulateObstacleReduction(o: LabelObstacle): boolean | void {
    if (obstacleExcluded(o)) return;
    const testBox = obstacleTestBox(o);
    if (testBox == null || !obstacleOverlapsBox(o, testBox)) return;
    const { x, y, width, height } = testBox;
    const spentWidth = width / retreatSpread(shrinkPinX, shrinkSlideLimitX);
    const spentHeight = height / retreatSpread(shrinkPinY, shrinkSlideLimitY);
    writeObstacleSpans(o, x, y, x + width, y + height);
    sideRetreat.left = affordableRetreat(
        obstacleSpanX.max - x,
        spentWidth,
        sideRetreats(shrinkPinX, true),
        shrinkFloorX
    );
    sideRetreat.right = affordableRetreat(
        x + width - obstacleSpanX.min,
        spentWidth,
        sideRetreats(shrinkPinX, false),
        shrinkFloorX
    );
    sideRetreat.top = affordableRetreat(
        obstacleSpanY.max - y,
        spentHeight,
        sideRetreats(shrinkPinY, true),
        shrinkFloorY
    );
    sideRetreat.bottom = affordableRetreat(
        y + height - obstacleSpanY.min,
        spentHeight,
        sideRetreats(shrinkPinY, false),
        shrinkFloorY
    );
    // Cheapest is a fraction of the extent it comes out of, not a pixel count: an obstacle spanning the
    // label's whole height is cleared by a few px of height and half its width, but those few px are all
    // the height there is.
    let best: RetreatSide | undefined;
    let bestCost = Infinity;
    for (const side of RETREAT_SIDES) {
        const cost = sideRetreat[side] / (side === 'left' || side === 'right' ? spentWidth : spentHeight);
        if (cost < bestCost) {
            bestCost = cost;
            best = side;
        }
    }
    // No affordable retreat: the obstacle is left to the re-test, which fails the shrink rather than
    // letting one unclearable obstacle suppress the reduction the others do have an answer for.
    if (best == null) return;
    shrinkIntrusion[best] = Math.max(shrinkIntrusion[best], sideRetreat[best]);
    return shrinkExceedsCap();
}

/** How many times a retreat is paid out of the extent: twice for a centred box that may not slide. */
function retreatSpread(pin: number, slideLimit: number): number {
    return slideLimit === 0 && pin === 0 ? 2 : 1;
}

/** A centred axis that would slide past its limit shrinks about its anchor by the larger retreat instead. */
function balanceCentredIntrusion() {
    const { left, right, top, bottom } = shrinkIntrusion;
    if (shrinkPinX === 0 && Math.abs(left - right) / 2 > shrinkSlideLimitX) {
        shrinkIntrusion.left = shrinkIntrusion.right = Math.max(left, right);
    }
    if (shrinkPinY === 0 && Math.abs(top - bottom) / 2 > shrinkSlideLimitY) {
        shrinkIntrusion.top = shrinkIntrusion.bottom = Math.max(top, bottom);
    }
}

function shrinkExceedsCap(): boolean {
    return (
        shrinkIntrusion.left + shrinkIntrusion.right > shrinkWidthCap ||
        shrinkIntrusion.top + shrinkIntrusion.bottom > shrinkHeightCap
    );
}

function spendableRetreat(retreat: number, floor: number): number {
    return retreat >= floor ? retreat : 0;
}

/**
 * Seeds the intrusions with the candidate's own overflow of its region, so a box with more text than the
 * room it was given comes in to meet that room. A centred box retreats by the same amount on both sides:
 * taking the whole reduction off the overflowing side alone would carry the label off the anchor it names.
 */
function accumulateRegionIntrusion(region: BoxBounds) {
    const { x, y, width, height } = candidateBox;
    const left = Math.max(0, region.x - x);
    const right = Math.max(0, x + width - (region.x + region.width));
    const top = Math.max(0, region.y - y);
    const bottom = Math.max(0, y + height - (region.y + region.height));
    if (shrinkPinX === 0) {
        shrinkIntrusion.left = shrinkIntrusion.right = spendableRetreat(Math.max(left, right), shrinkFloorX);
    } else {
        shrinkIntrusion.left = sideRetreats(shrinkPinX, true) ? spendableRetreat(left, shrinkFloorX) : 0;
        shrinkIntrusion.right = sideRetreats(shrinkPinX, false) ? spendableRetreat(right, shrinkFloorX) : 0;
    }
    if (shrinkPinY === 0) {
        shrinkIntrusion.top = shrinkIntrusion.bottom = spendableRetreat(Math.max(top, bottom), shrinkFloorY);
    } else {
        shrinkIntrusion.top = sideRetreats(shrinkPinY, true) ? spendableRetreat(top, shrinkFloorY) : 0;
        shrinkIntrusion.bottom = sideRetreats(shrinkPinY, false) ? spendableRetreat(bottom, shrinkFloorY) : 0;
    }
}

/**
 * Measures how far the candidate box has to shrink to clear the obstacles it hits and to come inside
 * `region`, into {@link shrinkReduction} and {@link shrinkSlide}. `false` when nothing it can shrink out
 * of the way intrudes, or when the intrusion passes `widthCap`/`heightCap`: the reduction the text can
 * afford, beyond which the re-fit is known to fail and the remaining obstacles need not be visited.
 */
function measureShrinkReduction(
    pinX: number,
    pinY: number,
    inflate: number,
    floorX: number,
    floorY: number,
    widthCap: number,
    heightCap: number,
    region?: BoxBounds,
    slideLimitX = Infinity,
    slideLimitY = Infinity
): boolean {
    shrinkWidthCap = widthCap;
    shrinkHeightCap = heightCap;
    shrinkSlideLimitX = slideLimitX;
    shrinkSlideLimitY = slideLimitY;
    shrinkIntrusion.left = 0;
    shrinkIntrusion.right = 0;
    shrinkIntrusion.top = 0;
    shrinkIntrusion.bottom = 0;
    shrinkPinX = pinX;
    shrinkPinY = pinY;
    shrinkFloorX = floorX;
    shrinkFloorY = floorY;
    if (region != null) {
        accumulateRegionIntrusion(region);
    }
    inflateBoxInto(queryBox, candidateBox, inflate);
    if (queryObstaclesDistinct(queryBox, accumulateObstacleReduction)) return false;
    balanceCentredIntrusion();
    if (shrinkExceedsCap()) return false;
    shrinkReduction.width = shrinkIntrusion.left + shrinkIntrusion.right;
    shrinkReduction.height = shrinkIntrusion.top + shrinkIntrusion.bottom;
    // Only a centred box is moved: `positionCandidate` already re-hangs a pinned one off the same edge, so
    // its retreat comes out of the free side on its own.
    shrinkSlide.x = pinX === 0 ? (shrinkIntrusion.left - shrinkIntrusion.right) / 2 : 0;
    shrinkSlide.y = pinY === 0 ? (shrinkIntrusion.top - shrinkIntrusion.bottom) / 2 : 0;
    return shrinkReduction.width > 0 || shrinkReduction.height > 0;
}

/** Cell size for the obstacle index, derived from the mean extent of every box it will hold. */
function obstacleGridCellSize(data: Map<string, SeriesLabels>, obstacles: readonly LabelObstacle[]): number {
    let extentSum = 0;
    let extentCount = 0;
    for (const { datums } of data.values()) {
        for (const d of datums) {
            const labelExtent = d.label.width + d.label.height;
            if (Number.isFinite(labelExtent)) {
                extentSum += labelExtent;
                extentCount += 2;
            }
            const markerSize = markerSizeOf(d);
            if (markerSize > 0 && Number.isFinite(markerSize)) {
                extentSum += markerSize;
                extentCount += 1;
            }
        }
    }
    for (const o of obstacles) {
        if (!isFiniteBox(o.box)) continue;
        extentSum += o.box.width + o.box.height;
        extentCount += 2;
    }
    return gridCellSize(extentSum, extentCount);
}

// Anchor-adjusted marker centre and outline, written into the shared scratch (allocation-free). Marker-obstacle
// creation and the `inside` own-marker match both read it, so they cannot drift out of sync.
const markerCentre: { cx: number; cy: number; outline: MarkerOutline | undefined } = {
    cx: 0,
    cy: 0,
    outline: undefined,
};
function markerCentreOf(d: MarkerGeometry) {
    const { x, y } = d.point;
    const size = markerSizeOf(d);
    const { anchor } = d;
    markerCentre.cx = x;
    markerCentre.cy = y;
    // An undrawn marker's shape is never traced, as it is never drawn.
    markerCentre.outline = size > 0 ? markerOutline(d.markerShape, size, solvePixelRatio) : undefined;
    if (anchor != null) {
        markerCentre.cx -= (anchor.x - 0.5) * size;
        markerCentre.cy -= (anchor.y - 0.5) * size;
    }
}

// The solve's resolved {@link SeriesLabels.markers}, by series id.
const unlabelledMarkers: [string, LabelMarkers][] = [];
// The geometry of one unlabelled marker, refilled per marker.
const unlabelledMarker: Writeable<MarkerGeometry> = {
    point: { x: 0, y: 0, size: 0 },
    markerSize: undefined,
    markerShape: undefined,
    markerStrokeWidth: 0,
    anchor: undefined,
};
const reachPoint: SizedPoint = { x: 0, y: 0, size: 0 };
const reachBox: BoxBounds = { x: 0, y: 0, width: 0, height: 0 };

// OPTIMIZATION: unlabelled markers enter the obstacle index lazily, a grid cell's worth at a time, the first
// time a query reaches within `lazyMarkerReach` cells of it. Markers far from every label are never inserted.
let lazyMarkersPending = false;
let lazyMarkerReach = 0;
// Marker ids (offset into the concatenated `datums` of `unlabelledMarkers`) bucketed by the cell holding the point.
let lazyMarkerIds = new Int32Array(0);
let lazyMarkerCells = new Int32Array(0);
let lazyCellStart = new Int32Array(0);
let lazyCellLoaded = new Uint8Array(0);

// Set while a label is re-placed as if the {@link LabelMarkers.soft} markers were not drawn.
let ignoringSoftMarkers = false;
let hasSoftMarkers = false;

function isSoftMarkerSource(sourceId: string | undefined): boolean {
    for (const [seriesId, { soft }] of unlabelledMarkers) {
        if (seriesId === sourceId) return soft === true;
    }
    return false;
}

function resolveUnlabelledMarkers(data: Map<string, SeriesLabels>) {
    for (const [seriesId, { markers }] of data) {
        const resolved = markers?.();
        if (resolved == null || resolved.datums.length === 0) continue;
        unlabelledMarkers.push([seriesId, resolved]);
        hasSoftMarkers ||= resolved.soft === true;
    }
}

/** Writes the marker drawn at a bucketed `datum` into {@link unlabelledMarker}; `false` when its style draws none. */
function readUnlabelledMarker(markers: LabelMarkers, datum: LabelMarkers['datums'][number]): boolean {
    const style = markers.styleOf(datum);
    if (style == null) return false;
    writeUnlabelledMarker(datum.point, style);
    return true;
}

function isDrawnAt(point: Readonly<SizedPoint>, size: number): boolean {
    return size > 0 && Number.isFinite(point.x) && Number.isFinite(point.y);
}

function writeUnlabelledMarker(point: Readonly<SizedPoint>, style: LabelMarkerStyle) {
    unlabelledMarker.point = point;
    unlabelledMarker.markerSize = style.size;
    unlabelledMarker.markerShape = tracedShape(style.shape, style.size ?? point.size);
    unlabelledMarker.markerStrokeWidth = style.strokeWidth;
    unlabelledMarker.anchor = markerShapeAnchor(unlabelledMarker.markerShape);
}

/** Inserts a pooled obstacle for every sized labelled marker into the obstacle index, shaped as the marker is drawn. */
function insertMarkerObstacles(data: Map<string, SeriesLabels>) {
    for (const [seriesId, { datums }] of data) {
        for (const d of datums) {
            insertMarkerObstacle(d, seriesId);
        }
    }
}

/** Inserts the obstacle for the marker `d` draws, if any. */
function insertMarkerObstacle(d: MarkerGeometry, sourceId: string) {
    if (markerSizeOf(d) <= 0) return;
    markerCentreOf(d);
    // The obstacle covers the drawn stroke too.
    const size = markerSizeOf(d) + 2 * markerStrokeOutset(d);
    if (markerCentre.outline == null) {
        insertCircleObstacle(placedCircleCount++, size, sourceId);
    } else {
        insertOutlineObstacle(placedOutlineCount++, size, markerCentre.outline, sourceId);
    }
}

/** Writes the obstacle box of a marker of diameter `size` drawn as `outline` at {@link markerCentre}. */
function writeMarkerBox(box: BoxBounds, size: number, outline: MarkerOutline | undefined) {
    const { cx, cy } = markerCentre;
    if (outline == null) {
        const r = size / 2;
        box.x = cx - r;
        box.y = cy - r;
        box.width = size;
        box.height = size;
        return;
    }
    box.x = cx + outline.minX * size + outline.minOffsetX;
    box.y = cy + outline.minY * size + outline.minOffsetY;
    box.width = (outline.maxX - outline.minX) * size + outline.maxOffsetX - outline.minOffsetX;
    box.height = (outline.maxY - outline.minY) * size + outline.maxOffsetY - outline.minOffsetY;
}

/** The furthest the obstacle box of a marker drawn `size` across in `style` reaches from its point. */
function unlabelledMarkerReach(style: LabelMarkerStyle, size: number): number {
    reachPoint.size = size;
    writeUnlabelledMarker(reachPoint, style);
    markerCentreOf(unlabelledMarker);
    writeMarkerBox(reachBox, size + 2 * markerStrokeOutset(unlabelledMarker), markerCentre.outline);
    const { x, y, width, height } = reachBox;
    return Math.max(-x, -y, x + width, y + height);
}

/** Buckets every drawn unlabelled marker by the index cell holding its point, for {@link loadMarkersNear}. */
function bucketUnlabelledMarkers() {
    let total = 0;
    for (const [, { datums }] of unlabelledMarkers) total += datums.length;
    const cellCount = obstacleIndex.columnCount * obstacleIndex.rowCount;
    if (lazyMarkerCells.length < total) {
        lazyMarkerCells = new Int32Array(total);
        lazyMarkerIds = new Int32Array(total);
    }
    if (lazyCellStart.length < cellCount + 1) {
        lazyCellStart = new Int32Array(cellCount + 1);
        lazyCellLoaded = new Uint8Array(cellCount);
    }
    lazyCellStart.fill(0, 0, cellCount + 1);
    lazyCellLoaded.fill(0, 0, cellCount);

    const cols = obstacleIndex.columnCount;
    let reach = 0;
    // The reach is re-measured only for a marker that could reach further than the last one measured.
    let reachShape: AgMarkerShape | undefined | null = null;
    let reachStrokeWidth = 0;
    let reachSize = 0;
    let id = 0;
    for (const [, markers] of unlabelledMarkers) {
        const { datums } = markers;
        for (let i = 0, ln = datums.length; i < ln; i++, id++) {
            const datum = datums[i];
            const style = markers.styleOf(datum);
            const size = style?.size ?? datum.point.size;
            if (style == null || !isDrawnAt(datum.point, size)) {
                lazyMarkerCells[id] = -1;
                continue;
            }
            const cell = obstacleIndex.clampRow(datum.point.y) * cols + obstacleIndex.clampCol(datum.point.x);
            lazyMarkerCells[id] = cell;
            lazyCellStart[cell]++;
            if (style.shape !== reachShape || style.strokeWidth !== reachStrokeWidth || size > reachSize) {
                reach = Math.max(reach, unlabelledMarkerReach(style, size));
                reachShape = style.shape;
                reachStrokeWidth = style.strokeWidth;
                reachSize = size;
            }
        }
    }
    // Counts become each cell's end, then filling backwards walks each down to its start.
    let drawn = 0;
    for (let c = 0; c < cellCount; c++) {
        drawn += lazyCellStart[c];
        lazyCellStart[c] = drawn;
    }
    lazyCellStart[cellCount] = drawn;
    for (let m = total - 1; m >= 0; m--) {
        const cell = lazyMarkerCells[m];
        if (cell >= 0) lazyMarkerIds[--lazyCellStart[cell]] = m;
    }

    lazyMarkerReach = Math.ceil((reach + 1) * obstacleIndex.cellsPerPixel);
    lazyMarkersPending = drawn > 0;
}

/** Inserts every unlabelled marker whose obstacle could reach a cell `box` spans. */
function loadMarkersNear(box: BoxBounds) {
    const cols = obstacleIndex.columnCount;
    const reach = lazyMarkerReach;
    const minCx = Math.max(0, obstacleIndex.clampCol(box.x) - reach);
    const maxCx = Math.min(cols - 1, obstacleIndex.clampCol(box.x + box.width) + reach);
    const minCy = Math.max(0, obstacleIndex.clampRow(box.y) - reach);
    const maxCy = Math.min(obstacleIndex.rowCount - 1, obstacleIndex.clampRow(box.y + box.height) + reach);
    for (let cy = minCy; cy <= maxCy; cy++) {
        for (let cx = minCx; cx <= maxCx; cx++) {
            const cell = cy * cols + cx;
            if (lazyCellLoaded[cell] === 1) continue;
            lazyCellLoaded[cell] = 1;
            for (let k = lazyCellStart[cell], end = lazyCellStart[cell + 1]; k < end; k++) {
                insertUnlabelledMarker(lazyMarkerIds[k]);
            }
        }
    }
}

function insertUnlabelledMarker(id: number) {
    for (const [seriesId, markers] of unlabelledMarkers) {
        const { datums } = markers;
        if (id >= datums.length) {
            id -= datums.length;
            continue;
        }
        if (readUnlabelledMarker(markers, datums[id])) insertMarkerObstacle(unlabelledMarker, seriesId);
        return;
    }
}

/** {@link SpatialIndex.query} on the obstacle index, first inserting the unlabelled markers it could meet. */
function queryObstacles(box: BoxBounds, visitor: (o: LabelObstacle) => boolean | void): boolean {
    if (lazyMarkersPending && !ignoringSoftMarkers && candidateAvoid?.marker !== false) loadMarkersNear(box);
    return obstacleIndex.query(box, visitor);
}

/** {@link SpatialIndex.queryDistinct} counterpart of {@link queryObstacles}. */
function queryObstaclesDistinct(box: BoxBounds, visitor: (o: LabelObstacle) => boolean | void): boolean {
    if (lazyMarkersPending && !ignoringSoftMarkers && candidateAvoid?.marker !== false) loadMarkersNear(box);
    return obstacleIndex.queryDistinct(box, visitor);
}

/** Inserts the pooled circle obstacle at `index` for the marker of diameter `size` at {@link markerCentre}. */
function insertCircleObstacle(index: number, size: number, sourceId: string) {
    const { cx, cy } = markerCentre;
    const r = size / 2;
    let obstacle = markerPool[index];
    if (obstacle == null) {
        const box = { x: 0, y: 0, width: 0, height: 0 };
        obstacle = { kind: 'circle', box, cx, cy, r, outline: undefined, category: 'marker', sourceId };
        markerPool.push(obstacle);
    }
    obstacle.sourceId = sourceId;
    obstacle.cx = cx;
    obstacle.cy = cy;
    obstacle.r = r;
    writeMarkerBox(obstacle.box, size, undefined);
    obstacleIndex.insert(obstacle.box, obstacle);
}

/** {@link insertCircleObstacle} for a marker drawn as `outline`, indexed by the outline's own bounds. */
function insertOutlineObstacle(index: number, size: number, outline: MarkerOutline, sourceId: string) {
    const { cx, cy } = markerCentre;
    const r = size / 2;
    let obstacle = markerOutlinePool[index];
    if (obstacle == null) {
        const box = { x: 0, y: 0, width: 0, height: 0 };
        const placed = placeMarkerOutline(outline, cx, cy, size);
        obstacle = { kind: 'markerOutline', box, cx, cy, r, outline: placed, category: 'marker', sourceId };
        markerOutlinePool.push(obstacle);
    } else {
        placeMarkerOutline(outline, cx, cy, size, obstacle.outline);
    }
    obstacle.sourceId = sourceId;
    obstacle.cx = cx;
    obstacle.cy = cy;
    obstacle.r = r;
    writeMarkerBox(obstacle.box, size, outline);
    obstacleIndex.insert(obstacle.box, obstacle);
}

/** True if any series has labels to place; gates the per-update sort and obstacle-index build. */
function hasAnyLabels(data: Map<string, SeriesLabels>): boolean {
    for (const entry of data.values()) {
        if (entry.datums[0]?.label != null) return true;
    }
    return false;
}

/** True if the series can drop a label on collision: its default hides, or any datum opts in. */
function seriesHides(entry: SeriesLabels): boolean {
    if (entry.defaults?.alwaysShow === false) return true;
    return entry.datums.some((d) => d.alwaysShow === false);
}

const OBSTACLE_CATEGORIES: readonly ObstacleCategory[] = [
    'marker',
    'label',
    'shape',
    'axisLabel',
    'errorBar',
    'crossLineLabel',
    'regionLabel',
];

/** The categories `avoid` keeps a label clear of, a bit per {@link OBSTACLE_CATEGORIES} entry. */
function avoidedCategoryBits(avoid: LabelAvoidance | undefined): number {
    let bits = 0;
    for (let i = 0; i < OBSTACLE_CATEGORIES.length; i++) {
        if (avoidsCategory(avoid, OBSTACLE_CATEGORIES[i])) bits |= 1 << i;
    }
    return bits;
}

/**
 * Series entries in solve order, each group stable: series whose labels avoid no label the other series place
 * first, then keep-series (never dropped), then droppable ones. Each group's labels become fixed obstacles for
 * the groups after it, so labels that avoid others steer clear of them whatever the declaration order.
 */
function orderSeriesForSolve(data: Map<string, SeriesLabels>): [string, SeriesLabels][] {
    const entries = Array.from(data.entries());
    const produced: number[] = [];
    const avoided: number[] = [];
    const producerCount = new Array<number>(OBSTACLE_CATEGORIES.length).fill(0);
    for (const [, { datums, defaults }] of entries) {
        let producedBits = 0;
        let avoidedBits = 0;
        let lastAvoid: LabelAvoidance | undefined | null = null;
        let lastCategory: ObstacleCategory | undefined | null = null;
        for (const d of datums) {
            if (isUnlabelled(d)) continue;
            const category = d.obstacle === false ? undefined : (d.obstacleCategory ?? 'label');
            if (category !== lastCategory && category != null) {
                producedBits |= 1 << OBSTACLE_CATEGORIES.indexOf(category);
            }
            lastCategory = category;
            const avoid = d.avoid ?? defaults?.avoid;
            if (avoid !== lastAvoid) avoidedBits |= avoidedCategoryBits(avoid);
            lastAvoid = avoid;
        }
        produced.push(producedBits);
        avoided.push(avoidedBits);
        for (let i = 0; i < OBSTACLE_CATEGORIES.length; i++) {
            if ((producedBits & (1 << i)) !== 0) producerCount[i]++;
        }
    }

    const overlap: [string, SeriesLabels][] = [];
    const keep: [string, SeriesLabels][] = [];
    const drop: [string, SeriesLabels][] = [];
    for (let e = 0; e < entries.length; e++) {
        let othersProduce = 0;
        for (let i = 0; i < OBSTACLE_CATEGORIES.length; i++) {
            const own = (produced[e] >> i) & 1;
            if (producerCount[i] - own > 0) othersProduce |= 1 << i;
        }
        const entry = entries[e];
        if ((avoided[e] & othersProduce) === 0) overlap.push(entry);
        else (seriesHides(entry[1]) ? drop : keep).push(entry);
    }
    return overlap.concat(keep, drop);
}

/**
 * A label with a single kept placement: the obstacle query could only ever return that same placement,
 * so it takes its placement unconditionally and never touches the index — neither querying it nor
 * seeding it. When every label across every series is sole-candidate, the index is never consulted and
 * building it is wasted work (see {@link placeLabels}). A label that opted into overflow control is not
 * sole-candidate: it has a second answer to an obstacle beyond moving, which is to shrink into the room
 * the obstacle leaves.
 */
function isSoleCandidateKeep(
    d: PointLabelDatum,
    defaults: SeriesLabelDefaults | undefined,
    resolvesCandidates: boolean
): boolean {
    if (d.positionedCandidates != null) return isSolePositionedKeep(d, resolvesCandidates);
    const alwaysShow = d.alwaysShow ?? defaults?.alwaysShow ?? true;
    if (!alwaysShow || d.neverDrop === true || d.fit != null) return false;
    const placements = d.placements ?? defaults?.placements;
    return (placements?.length ?? 1) <= 1 && (orientationsOf(d)?.length ?? 1) <= 1;
}

/**
 * A kept label with one pre-positioned candidate that nothing can move, refit or restyle: the cascade could
 * only settle on that candidate's own box, whether it collides or not.
 */
function isSolePositionedKeep(d: PointLabelDatum, resolvesCandidates: boolean): boolean {
    const candidates = d.positionedCandidates!;
    if (candidates.length !== 1 || d.neverDrop !== true || d.fit != null || resolvesCandidates) return false;
    const [candidate] = candidates;
    return candidate.region == null && candidate.hidden !== true;
}

/** True when no label anywhere will query the obstacle index, so the index need not be built. */
function noLabelQueriesIndex(data: Map<string, SeriesLabels>): boolean {
    for (const { datums, defaults, resolveCandidate } of data.values()) {
        const resolvesCandidates = resolveCandidate != null;
        for (const d of datums) {
            if (isUnlabelled(d)) continue;
            if (!isSoleCandidateKeep(d, defaults, resolvesCandidates)) return false;
        }
    }
    return true;
}

/** Resets the shared obstacle index and populates it with external obstacles and marker circles. */
function buildObstacleIndex(data: Map<string, SeriesLabels>, obstacleSource: LabelObstacles, bounds: BoxBounds) {
    const obstacles = typeof obstacleSource === 'function' ? obstacleSource() : obstacleSource;
    resolveUnlabelledMarkers(data);
    obstacleIndex.reset(bounds, obstacleGridCellSize(data, obstacles));
    for (const o of obstacles) {
        // An invalid datum can yield a NaN or infinite box, which would otherwise block every label in its row.
        if (isFiniteBox(o.box)) obstacleIndex.insert(o.box, o);
    }
    placedCircleCount = 0;
    insertMarkerObstacles(data);
    if (unlabelledMarkers.length > 0) bucketUnlabelledMarkers();
}

/**
 * @param data Points and labels for one or more series, solved in the order {@link orderSeriesForSolve}
 * sets; within each series, larger markers claim their placement first.
 * @param bounds Bounds to fit the labels into. If a label can't be fully contained, it doesn't fit.
 * @param padding
 * @param obstacles External obstacles (e.g. bar rects, pie sectors) every label must avoid, in
 * addition to markers and already-placed labels. All obstacles block all labels, regardless of order.
 * A function is only called when some label will query the obstacle index.
 * @param paintOrder Each source's paint rank by source id, higher drawn over lower.
 * @param pixelRatio The ratio markers render at, so a custom shape is measured on the path rendering traces.
 * @returns Placed labels for all series.
 */
export function placeLabels(
    data: Map<string, SeriesLabels>,
    bounds: BoxBounds,
    padding = 5,
    obstacles: LabelObstacles = [],
    paintOrder?: ReadonlyMap<string, number>,
    pixelRatio = 1
) {
    const result: Map<string, PlacedLabel[]> = new Map();
    measuredText = undefined;
    solvePaintOrder = paintOrder;
    solvePixelRatio = pixelRatio;

    // placeLabels runs on every chart update; a chart with no labels must not touch the index.
    if (!hasAnyLabels(data)) return result;

    // Larger markers claim their placement first, so smaller ones steer clear of them.
    const placementData = new Map(
        Array.from(data.entries(), ([k, entry]) => [
            k,
            {
                datums: entry.datums.toSorted((a, b) => markerSizeOf(b) - markerSizeOf(a)),
                defaults: entry.defaults,
                resolveCandidateStyle: entry.resolveCandidateStyle,
                resolveCandidate: entry.resolveCandidate,
                markers: entry.markers,
            },
        ])
    );

    // Common keep-only case (line/area/bar with a single placement): no label queries the index, so
    // building it and seeding it with obstacles is wasted work.
    const useIndex = !noLabelQueriesIndex(placementData);

    try {
        if (useIndex) {
            buildObstacleIndex(placementData, obstacles, bounds);
        }
        let labelObstacleCount = 0;
        for (const [seriesId, { datums, defaults, resolveCandidateStyle, resolveCandidate }] of orderSeriesForSolve(
            placementData
        )) {
            const labels: PlacedLabel[] = [];
            if (datums[0]?.label == null) continue;
            candidateSourceId = seriesId;
            candidatePaintRank = paintOrder?.get(seriesId);
            solveSeriesOrdinal++;
            seriesTradableCount = 0;
            releaseMemo();
            const resolves = resolveCandidateStyle != null || resolveCandidate != null;
            for (let index = 0, ln = datums.length; index < ln; index++) {
                const d = datums[index];
                // Series emit a datum per point; unlabelled points measure to an empty box. Skip them so
                // they neither occupy a placement nor act as obstacles against labels that do have text.
                if (isUnlabelled(d)) continue;
                const obstacle = useIndex && d.obstacle !== false;
                beginLabelTrade(obstacle ? tradeCandidateCount(d, defaults) : 0, resolves);
                let placed = tryPlaceLabel(
                    d,
                    defaults,
                    index,
                    padding,
                    bounds,
                    resolveCandidateStyle,
                    resolveCandidate
                );
                if (tradeHolder != null) {
                    placed = tryTrade(
                        d,
                        placed,
                        labels,
                        labelObstacleCount,
                        defaults,
                        index,
                        padding,
                        bounds,
                        resolveCandidateStyle,
                        resolveCandidate
                    );
                }
                if (placed == null && hasSoftMarkers && (d.avoid ?? defaults?.avoid)?.marker !== false) {
                    placed = placeOverSoftMarkers(
                        d,
                        defaults,
                        index,
                        padding,
                        bounds,
                        resolveCandidateStyle,
                        resolveCandidate
                    );
                }
                if (placed != null) {
                    labels.push(placed);
                    if (obstacle) {
                        // Every placed label is a fixed obstacle for the labels resolved after it.
                        labelObstacleCount = insertLabelObstacle(placed, labelObstacleCount);
                        stampTradeEntry(labelObstaclePool[labelObstacleCount - 1], labels.length - 1, d, defaults);
                    }
                }
            }

            result.set(seriesId, labels);
        }
    } finally {
        if (useIndex) obstacleIndex.clear();
        releaseSolveReferences();
    }

    return result;
}

/** Places a label that found no room clear of the {@link LabelMarkers.soft} markers as if they were not drawn. */
function placeOverSoftMarkers(
    d: PointLabelDatum,
    defaults: SeriesLabelDefaults | undefined,
    index: number,
    padding: number,
    bounds: BoxBounds,
    resolveCandidateStyle: CandidateStyleResolver | undefined,
    resolveCandidate: PositionedCandidateResolver | undefined
): PlacedLabel | undefined {
    ignoringSoftMarkers = true;
    // Not tradable: a trade would re-resolve it against the soft markers again.
    labelTracksBaseline = false;
    tradeHolder = undefined;
    try {
        return tryPlaceLabel(d, defaults, index, padding, bounds, resolveCandidateStyle, resolveCandidate);
    } finally {
        ignoringSoftMarkers = false;
    }
}

// Stands in for a released region, so the scratch keeps no caller's box between solves.
const releasedRegion: BoxBounds = { x: 0, y: 0, width: 0, height: 0 };
const releasedPoint: SizedPoint = { x: 0, y: 0, size: 0 };

/** Drops the module scratch's hold on the last solve's datums, text, shapes and series callbacks. */
function releaseSolveReferences() {
    cascadeDatum = undefined;
    cascadePlacements = undefined;
    cascadeOrientations = undefined;
    cascadeStyle = undefined;
    cascadeFitSource = undefined;
    cascadeMeasurer = undefined;
    cascadeRawRegion = releasedRegion;
    cascadeRegion = releasedRegion;
    cascadeFitRegion = undefined;
    positionedDatum = undefined;
    positionedBounds = releasedRegion;
    positionedResolve = undefined;
    positionedFitSource = undefined;
    candidateAvoid = undefined;
    candidateOwnBox = undefined;
    candidateOwnShape = undefined;
    candidateStack = undefined;
    solvePaintOrder = undefined;
    candidatePolicy = releasedPolicy;
    restyledPolicyBase = undefined;
    restyledPolicy.policy = releasedPolicy;
    markerCentre.outline = undefined;
    unlabelledMarkers.length = 0;
    lazyMarkersPending = false;
    hasSoftMarkers = false;
    unlabelledMarker.point = releasedPoint;
    unlabelledMarker.markerShape = undefined;
    for (let i = 0; i < placedOutlineCount; i++) {
        markerOutlinePool[i].outline.outline = undefined;
    }
    placedOutlineCount = 0;
    fittedLabel.text = '';
    candidateLabel.text = '';
    candidateLabelFont = undefined;
    sizedFontBase = undefined;
    sizedFont = undefined;
    boundedFit.region = undefined;
    candidateOutline = undefined;
    outlineRegion.release();
    releaseChoice(bestChoice);
    releaseChoice(keptChoiceBackup);
    releaseMemo();
    deferredStyles.length = 0;
    deferredTexts.length = 0;
    releaseRefits();
    tradedChoiceSet = false;
    tradedChoice.text = '';
    tradedChoice.placement = undefined;
    deferredPlacements.length = 0;
    deferredShrinkCount = 0;
    labelMemoBase = -1;
    tradeHolder = undefined;
    tradeReplaying = false;
    tradeHolderOrder = Infinity;
}

function releaseChoice(choice: CandidateChoice) {
    choice.text = '';
    choice.candidate = undefined;
    choice.stack = undefined;
    choice.lines = undefined;
}

/**
 * The box a placed label occupies as an obstacle. Unrotated labels return their own box unchanged
 * (the common path, zero-allocation); rotated labels return their outer axis-aligned footprint so
 * later labels avoid the true rotated extent, not the narrower measured box.
 */
function labelObstacleBoxInto(out: BoxBounds, placed: PlacedLabel): BoxBounds {
    out.x = placed.x;
    out.y = placed.y;
    if (placed.rotation == null) {
        out.width = placed.width;
        out.height = placed.height;
        return out;
    }
    getMinOuterRectSizeInto(out, placed.rotation, placed.width, placed.height);
    return out;
}

/** The obstacle a placed label stands for, for a caller solving more labels against an earlier solve. */
export function placedLabelObstacle(placed: PlacedLabel): LabelObstacle {
    const { labelGroup, outranks, obstacleCategory = 'label' } = placed.datum;
    const box = labelObstacleBoxInto({ x: 0, y: 0, width: 0, height: 0 }, placed);
    const lines = placed.lines == null ? undefined : writePlacedLineRects([], [], placed, box, 0);
    return { kind: 'rect', box, category: obstacleCategory, labelGroup, outranks, lines };
}

/** Whether `label`, grown by `threshold`, overlaps `other`: by their lines where they have them, else by box. */
export function placedLabelsOverlap(label: PlacedLabel, other: PlacedLabel, threshold: number): boolean {
    const ownBox = overlapOwnBox;
    ownBox.x = label.x - threshold;
    ownBox.y = label.y - threshold;
    ownBox.width = label.width + 2 * threshold;
    ownBox.height = label.height + 2 * threshold;
    const otherBox = labelObstacleBoxInto(overlapOtherBox, other);
    if (!boxCollides(otherBox, ownBox.x, ownBox.y, ownBox.width, ownBox.height)) return false;
    if (label.lines == null && other.lines == null) return true;
    const own =
        label.lines == null
            ? undefined
            : writePlacedLineRects(
                  overlapOwnLines,
                  overlapOwnPool,
                  label,
                  labelObstacleBoxInto(overlapLineBox, label),
                  threshold
              );
    const others =
        other.lines == null ? undefined : writePlacedLineRects(overlapOtherLines, overlapOtherPool, other, otherBox, 0);
    if (own == null) return others!.some((rect) => lineRectOverlapsBox(rect, ownBox));
    if (others == null) return own.some((rect) => lineRectOverlapsBox(rect, otherBox));
    return own.some((a) => others.some((b) => lineRectsOverlap(a, b)));
}

const overlapOwnBox: BoxBounds = { x: 0, y: 0, width: 0, height: 0 };
const overlapOtherBox: BoxBounds = { x: 0, y: 0, width: 0, height: 0 };
const overlapLineBox: BoxBounds = { x: 0, y: 0, width: 0, height: 0 };
const overlapOwnLines: OrientedRect[] = [];
const overlapOwnPool: OrientedRect[] = [];
const overlapOtherLines: OrientedRect[] = [];
const overlapOtherPool: OrientedRect[] = [];

/** Writes `placed`'s lines, centred on `box` and grown by `inflate`, into `out` from the rects in `pool`. */
function writePlacedLineRects(
    out: OrientedRect[],
    pool: OrientedRect[],
    placed: PlacedLabel,
    box: BoxBounds,
    inflate: number
): OrientedRect[] {
    const lines = placed.lines!;
    const rotation = placed.datum.lineLayout?.rotation ?? placed.rotation ?? 0;
    const angle = (rotation * Math.PI) / 180;
    const cos = rotation === 0 ? 1 : Math.cos(angle);
    const sin = rotation === 0 ? 0 : Math.sin(angle);
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    out.length = 0;
    for (let i = 0, n = lines.length / LABEL_LINE_STRIDE; i < n; i++) {
        const rect = (pool[i] ??= { cx: 0, cy: 0, halfWidth: 0, halfHeight: 0, cos: 1, sin: 0 });
        if (writeLabelLineRect(rect, lines, i, cx, cy, cos, sin, inflate)) out.push(rect);
    }
    return out;
}

/** Writes the placed label's lines in place into the pooled obstacle, or clears them for a label without. */
function writeObstacleLines(obstacle: PooledLabelObstacle, placed: PlacedLabel) {
    obstacle.lines =
        placed.lines == null
            ? undefined
            : writePlacedLineRects(obstacle.lines ?? [], obstacle.lineRects, placed, obstacle.box, 0);
}

/** Inserts a placed label as a fixed obstacle via a pooled wrapper; returns the next pool index. */
function insertLabelObstacle(placed: PlacedLabel, count: number): number {
    const { labelGroup, outranks, obstacleCategory = 'label' } = placed.datum;
    let obstacle = labelObstaclePool[count];
    if (obstacle == null) {
        obstacle = {
            kind: 'rect',
            box: { x: 0, y: 0, width: 0, height: 0 },
            rect: { cx: 0, cy: 0, halfWidth: 0, halfHeight: 0, cos: 1, sin: 0 },
            category: obstacleCategory,
            labelGroup,
            outranks,
            poolIndex: count,
            insertOrder: 0,
            resolvedAt: 0,
            seriesOrdinal: 0,
            resultSlot: 0,
            memoBase: -1,
            tradable: false,
            keepPolicy: 0,
            baseline: { x: 0, y: 0, width: 0, height: 0 },
            lines: undefined,
            lineRects: [],
        };
        labelObstaclePool.push(obstacle);
    } else {
        obstacle.category = obstacleCategory;
        obstacle.labelGroup = labelGroup;
        obstacle.outranks = outranks;
    }
    // Copied rather than referenced: the pool outlives the solve, and the placed label holds its datum.
    const { box } = obstacle;
    labelObstacleBoxInto(box, placed);
    const { rotation } = placed;
    if (rotation != null && collidesByRotatedRect(placed.candidate, rotation)) {
        obstacle.kind = 'orientedRect';
        const cx = box.x + box.width / 2;
        const cy = box.y + box.height / 2;
        writeOrientedRect(obstacle.rect, cx, cy, placed.width, placed.height, rotation);
    } else {
        obstacle.kind = 'rect';
    }
    writeObstacleLines(obstacle, placed);
    obstacle.insertOrder = ++labelInsertOrder;
    obstacleIndex.insert(box, obstacle);
    return count + 1;
}

// Slot trade: a label held off its first choice by one earlier same-series label may swap with it.
const TRADE_TOLERANCE = 1e-6;
// Bumped per series, so a memo slot or pool entry stamped by an earlier series or solve never matches.
let solveSeriesOrdinal = 0;
// Stamped on each label entry as it enters the index, so a re-resolved holder knows which labels it never tested.
let labelInsertOrder = 0;
let labelResolvedAt = 0;
// The holder's `resolvedAt` while a trade re-resolves it; labels inserted since must be avoided outright.
let tradeHolderOrder = Infinity;
let seriesTradableCount = 0;
// The label being resolved records its first choice's footprint, and may look for a holder there.
let labelTracksBaseline = false;
let labelMayTrade = false;
let labelBaselineSet = false;
const labelBaseline: BoxBounds = { x: 0, y: 0, width: 0, height: 0 };
let tradeHolder: PooledLabelObstacle | undefined;
let tradeBlockedOtherwise = false;
// A trade re-resolution reads resolved candidates back rather than calling the styler again.
let tradeReplaying = false;
// Every resolved candidate of this series, at `memoBase + candidate index`; valid while its stamp is `solveSeriesOrdinal`.
const memoValues: unknown[] = [];
const memoStamp: number[] = [];
let memoTop = 0;
let labelMemoBase = -1;
// Whether the label the cascade just returned fits its region and clears every obstacle.
let placedClear = false;
// Centres of the two labels a crossing test compares.
const crossingCentreA: Point = { x: 0, y: 0 };
const crossingCentreB: Point = { x: 0, y: 0 };

/** Candidates the label's cascade can reach: its positioned list, or every placement × orientation. */
function tradeCandidateCount(d: PointLabelDatum, defaults: SeriesLabelDefaults | undefined): number {
    if (d.positionedCandidates != null) return d.positionedCandidates.length;
    return ((d.placements ?? defaults?.placements)?.length ?? 1) * (orientationsOf(d)?.length ?? 1);
}

function beginLabelTrade(candidateCount: number, resolves: boolean) {
    tradedChoiceSet = false;
    labelTracksBaseline = candidateCount > 1;
    labelMayTrade = labelTracksBaseline && seriesTradableCount > 0;
    labelBaselineSet = false;
    labelResolvedAt = labelInsertOrder;
    tradeHolder = undefined;
    labelMemoBase = -1;
    if (!labelTracksBaseline || !resolves) return;
    labelMemoBase = memoTop;
    memoTop += candidateCount;
    while (memoStamp.length < memoTop) {
        memoStamp.push(0);
        memoValues.push(undefined);
    }
}

/** Memo slot of the current label's `k`-th candidate when a trade can replay it: resolved already, or `-1`. */
function replayableSlot(k: number): number {
    if (labelMemoBase < 0) return -1;
    const slot = labelMemoBase + k;
    return memoStamp[slot] === solveSeriesOrdinal ? slot : -1;
}

/** Keeps the first resolution of each candidate, so a trade replays what the label's own cascade saw. */
function storeResolution(k: number, value: unknown) {
    if (labelMemoBase < 0) return;
    const slot = labelMemoBase + k;
    if (memoStamp[slot] === solveSeriesOrdinal) return;
    memoValues[slot] = value;
    memoStamp[slot] = solveSeriesOrdinal;
}

/** Trades never cross series, so each series starts the memo afresh and keeps no earlier resolution alive. */
function releaseMemo() {
    for (let i = 0; i < memoTop; i++) memoValues[i] = undefined;
    memoTop = 0;
}

/** The `ci`-th positioned candidate as the series' styler resolves it; outside a trade the styler runs as it always has. */
function resolvePositionedAt(d: PointLabelDatum, ci: number): PositionedLabelCandidate {
    const candidate = d.positionedCandidates![ci];
    if (positionedResolve == null) return candidate;
    if (tradeReplaying) {
        const slot = replayableSlot(ci);
        if (slot >= 0) return memoValues[slot] as PositionedLabelCandidate;
    }
    const resolved = positionedResolve(d, candidate);
    storeResolution(ci, resolved);
    return resolved;
}

/** {@link resolvePositionedAt} for the compass cascade's `k`-th `(placement × orientation)`. */
function resolveStyleAt(
    d: PointLabelDatum,
    placement: LabelPlacement | undefined,
    orientation: AgChartLabelOrientation | undefined,
    k: number
): CandidateLabelStyle | undefined {
    if (cascadeStyle == null) return undefined;
    if (tradeReplaying) {
        const slot = replayableSlot(k);
        if (slot >= 0) return memoValues[slot] as CandidateLabelStyle | undefined;
    }
    const style = cascadeStyle(d, placement, orientation);
    storeResolution(k, style);
    return style;
}

// The compass first choice a trade re-resolution would settle on, recorded instead of re-resolving it.
let tradedChoiceSet = false;
const tradedChoice: {
    text: NormalisedTextOrSegments;
    x: number;
    y: number;
    width: number;
    height: number;
    placement: LabelPlacement | undefined;
    rotation: number;
    offsetX: number;
    offsetY: number;
    fontSize: number | undefined;
    lines: LabelLineExtents | undefined;
} = {
    text: '',
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    placement: undefined,
    rotation: 0,
    offsetX: 0,
    offsetY: 0,
    fontSize: 0,
    lines: undefined,
};

function recordTradedChoice(
    text: NormalisedTextOrSegments,
    x: number,
    y: number,
    width: number,
    height: number,
    placement: LabelPlacement | undefined,
    rotation: number,
    offsetX: number,
    offsetY: number
) {
    tradedChoiceSet = true;
    tradedChoice.text = text;
    tradedChoice.x = x;
    tradedChoice.y = y;
    tradedChoice.width = width;
    tradedChoice.height = height;
    tradedChoice.placement = placement;
    tradedChoice.rotation = rotation;
    tradedChoice.offsetX = offsetX;
    tradedChoice.offsetY = offsetY;
    tradedChoice.fontSize = candidateFontSize;
    tradedChoice.lines = candidateLinesSnapshot();
}

/** The label at {@link tradedChoice}, as `cascadeCandidates` returns an outright winner. */
function placeTradedChoice(d: PointLabelDatum, index: number): PlacedLabel {
    const c = tradedChoice;
    tradedChoiceSet = false;
    placedClear = true;
    const placed: PlacedLabel = {
        index,
        text: c.text,
        x: c.x,
        y: c.y,
        width: c.width,
        height: c.height,
        datum: d,
        placement: c.placement,
        rotation: c.rotation === 0 ? undefined : c.rotation,
        offsetX: c.offsetX,
        offsetY: c.offsetY,
        fontSize: c.fontSize,
        lines: c.lines,
    };
    c.text = '';
    c.placement = undefined;
    c.lines = undefined;
    return placed;
}

/** Records the first candidate's tested footprint and, when only obstacles turned it away, which label holds it. */
function recordTradeBaseline(blocked: boolean) {
    labelBaseline.x = candidateBox.x;
    labelBaseline.y = candidateBox.y;
    labelBaseline.width = candidateBox.width;
    labelBaseline.height = candidateBox.height;
    labelBaselineSet = true;
    if (!blocked || !labelMayTrade) return;
    tradeBlockedOtherwise = false;
    queryObstacles(queryBox, collectTradeHolder);
    if (tradeBlockedOtherwise) tradeHolder = undefined;
}

// Uses the cascade's own collision test, so a holder only inside the threshold gap is found too.
function collectTradeHolder(o: LabelObstacle): boolean | void {
    if (!obstacleOverlapsCandidate(o)) return;
    // An obstacle spanning several cells is visited once per cell.
    if (o === tradeHolder) return;
    if (tradeHolder == null && isTradableEntry(o)) {
        tradeHolder = o;
        return;
    }
    tradeBlockedOtherwise = true;
    return true;
}

function isTradableEntry(o: LabelObstacle): o is PooledLabelObstacle {
    const entry = o as Partial<PooledLabelObstacle>;
    return entry.seriesOrdinal === solveSeriesOrdinal && entry.tradable === true;
}

/** `alwaysShow` and `neverDrop` as one value, so only labels kept or dropped alike trade. */
function keepPolicyOf(d: PointLabelDatum, defaults: SeriesLabelDefaults | undefined): number {
    return ((d.alwaysShow ?? defaults?.alwaysShow ?? true) ? 1 : 0) | (d.neverDrop === true ? 2 : 0);
}

/** Writes the slot-trade fields of the entry just inserted for the current label. */
function stampTradeEntry(
    entry: PooledLabelObstacle,
    resultSlot: number,
    d: PointLabelDatum,
    defaults: SeriesLabelDefaults | undefined
) {
    entry.seriesOrdinal = solveSeriesOrdinal;
    entry.resolvedAt = labelResolvedAt;
    entry.resultSlot = resultSlot;
    entry.memoBase = labelMemoBase;
    entry.tradable = labelTracksBaseline && labelBaselineSet;
    if (!entry.tradable) return;
    entry.keepPolicy = keepPolicyOf(d, defaults);
    const { baseline } = entry;
    baseline.x = labelBaseline.x;
    baseline.y = labelBaseline.y;
    baseline.width = labelBaseline.width;
    baseline.height = labelBaseline.height;
    seriesTradableCount++;
}

/** Re-resolves the label with its holder lifted, then the holder around it; the index is left without the label. */
function tryTrade(
    d: PointLabelDatum,
    placed: PlacedLabel | undefined,
    labels: PlacedLabel[],
    poolSlot: number,
    defaults: SeriesLabelDefaults | undefined,
    index: number,
    padding: number,
    bounds: BoxBounds,
    resolveCandidateStyle: CandidateStyleResolver | undefined,
    resolveCandidate: PositionedCandidateResolver | undefined
): PlacedLabel | undefined {
    const holder = tradeHolder!;
    tradeHolder = undefined;
    const placedCost = footprintCost(placed, labelBaseline);
    if (placedCost <= TRADE_TOLERANCE || holder.keepPolicy !== keepPolicyOf(d, defaults)) return placed;
    const held = labels[holder.resultSlot];
    const before = placedCost + footprintCost(held, holder.baseline);
    const memoBase = labelMemoBase;
    obstacleIndex.remove(holder.box, holder);
    releaseRefits();
    labelTracksBaseline = false;
    tradeReplaying = true;
    let inserted = false;
    let committed = false;
    try {
        const traded = tradedChoiceSet
            ? placeTradedChoice(d, index)
            : tryPlaceLabel(d, defaults, index, padding, bounds, resolveCandidateStyle, resolveCandidate);
        if (traded == null || !placedClear || losesText(traded, placed)) return placed;
        const tradedCost = footprintCost(traded, labelBaseline);
        if (tradedCost > before + TRADE_TOLERANCE) return placed;
        if (holderCannotRecoup(tradedCost, before, placed, held, holder, resolveCandidateStyle ?? resolveCandidate)) {
            return placed;
        }
        insertLabelObstacle(traded, poolSlot);
        inserted = true;
        labelMemoBase = holder.memoBase;
        tradeHolderOrder = holder.resolvedAt;
        const moved = tryPlaceLabel(
            held.datum,
            defaults,
            held.index,
            padding,
            bounds,
            resolveCandidateStyle,
            resolveCandidate
        );
        if (moved == null || !placedClear || losesText(moved, held)) return placed;
        const after = tradedCost + footprintCost(moved, holder.baseline);
        if (!tradeImproves(before, after, placed, held, traded, moved, holder.baseline)) return placed;
        committed = true;
        insertLabelObstacle(moved, holder.poolIndex);
        labels[holder.resultSlot] = moved;
        return traded;
    } finally {
        releaseRefits();
        tradeReplaying = false;
        tradeHolderOrder = Infinity;
        labelTracksBaseline = true;
        labelMemoBase = memoBase;
        if (inserted) obstacleIndex.remove(labelObstaclePool[poolSlot].box, labelObstaclePool[poolSlot]);
        if (!committed) obstacleIndex.insert(holder.box, holder);
    }
}

/** Alone costing `before`, the traded label can only win {@link tradeImproves}'s tie. Unstyled series only. */
function holderCannotRecoup(
    tradedCost: number,
    before: number,
    placed: PlacedLabel | undefined,
    held: PlacedLabel,
    holder: PooledLabelObstacle,
    resolver: unknown
): boolean {
    if (resolver != null || tradedCost < before - TRADE_TOLERANCE) return false;
    return placed == null || !pairCrossed(held, holder.baseline, placed, labelBaseline);
}

function insertedAfterHolder(o: LabelObstacle): boolean {
    return ((o as Partial<PooledLabelObstacle>).insertOrder ?? 0) > tradeHolderOrder;
}

const footprintBox: BoxBounds = { x: 0, y: 0, width: 0, height: 0 };

/** A label's footprint centre distance from its first choice's; a dropped label is as far as can be. */
function footprintCost(placed: PlacedLabel | undefined, baseline: BoxBounds): number {
    if (placed == null) return Infinity;
    const { x, y, width, height } = labelObstacleBoxInto(footprintBox, placed);
    return Math.hypot(
        x + width / 2 - (baseline.x + baseline.width / 2),
        y + height / 2 - (baseline.y + baseline.height / 2)
    );
}

/** Equal displacement trades only to uncross a pair whose labels sit opposite to their first choices' order. */
function tradeImproves(
    before: number,
    after: number,
    placed: PlacedLabel | undefined,
    held: PlacedLabel,
    traded: PlacedLabel,
    moved: PlacedLabel,
    heldBaseline: BoxBounds
): boolean {
    if (after < before - TRADE_TOLERANCE) return true;
    if (after > before + TRADE_TOLERANCE || placed == null) return false;
    return (
        pairCrossed(held, heldBaseline, placed, labelBaseline) &&
        !pairCrossed(moved, heldBaseline, traded, labelBaseline)
    );
}

/** Whether the pair, each at its first choice's size, sits clear of the other in the opposite order to their first choices. */
function pairCrossed(a: PlacedLabel, aBaseline: BoxBounds, b: PlacedLabel, bBaseline: BoxBounds): boolean {
    writeCrossingCentre(crossingCentreA, a, aBaseline);
    writeCrossingCentre(crossingCentreB, b, bBaseline);
    return (
        axisCrossed(
            crossingCentreA.x - crossingCentreB.x,
            aBaseline.x + aBaseline.width / 2 - (bBaseline.x + bBaseline.width / 2),
            (aBaseline.width + bBaseline.width) / 2
        ) ||
        axisCrossed(
            crossingCentreA.y - crossingCentreB.y,
            aBaseline.y + aBaseline.height / 2 - (bBaseline.y + bBaseline.height / 2),
            (aBaseline.height + bBaseline.height) / 2
        )
    );
}

// Boxes overlapping on an axis have no order on it, so slope or overlap noise never reads as a crossing.
function axisCrossed(gap: number, baselineGap: number, extent: number): boolean {
    const clear = Math.max(extent - TRADE_TOLERANCE, TRADE_TOLERANCE);
    return Math.abs(baselineGap) >= clear && gap * Math.sign(baselineGap) <= -clear;
}

/** The centre of a first-choice-sized box anchored where `placed` is, so wrapping or fitting cannot move it. */
function writeCrossingCentre(out: Point, placed: PlacedLabel, baseline: BoxBounds) {
    const { x, y, width, height } = labelObstacleBoxInto(footprintBox, placed);
    // Pinned on the edges a shrink keeps, as `shrinkCompassCandidate` and `shrinkPositionedCandidate` pin them.
    const anchor = placed.candidate?.fitTo?.anchor;
    let pinX = 0;
    let pinY = 0;
    if (anchor != null) {
        pinX = anchorPinX(anchor);
        pinY = anchorPinY(anchor);
    } else if (placed.placement != null && labelGapOf(placed.datum) > 0) {
        pinX = labelPlacements[placed.placement].x;
        pinY = labelPlacements[placed.placement].y;
    }
    out.x = x + width / 2 - (pinX * (width - baseline.width)) / 2;
    out.y = y + height / 2 - (pinY * (height - baseline.height)) / 2;
}

/** Whether `next` drops more characters, renders at a smaller font size or wraps onto more lines than `previous`. */
function losesText(next: PlacedLabel, previous: PlacedLabel | undefined): boolean {
    if (previous == null) return false;
    return (
        droppedCharacters(next) > droppedCharacters(previous) ||
        (next.fontSize ?? Infinity) < (previous.fontSize ?? Infinity) ||
        lineCount(next.text) > lineCount(previous.text)
    );
}

function lineCount(text: NormalisedTextOrSegments): number {
    if (!isArray(text)) return breakCount(text) + 1;
    let count = 1;
    for (const segment of text) {
        if (segment.type !== 'image') count += breakCount(segment.text);
    }
    return count;
}

function breakCount(text: TextValue): number {
    if (typeof text !== 'string') return 0;
    let count = 0;
    for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) count++;
    return count;
}

function droppedCharacters(placed: PlacedLabel): number {
    if (placed.stack != null) return placed.stack.dropped;
    const { fit, label } = placed.datum;
    return Math.max(0, textLength(fit?.text ?? label.text) - textLength(placed.text));
}

/** The gap from `centre` on one axis, widened to clear the overlay on the side `direction` faces. */
function overlayGap(gap: number, direction: number, centre: number, start: number, size: number): number {
    if (direction === 0) return gap;
    return Math.max(gap, direction < 0 ? centre - start : start + size - centre);
}

/** Writes the label box top-left for `placement` into `out`, offset from the point by gap+spacing. */
function positionLabelBox(
    out: BoxBounds,
    d: PointLabelDatum,
    width: number,
    height: number,
    gap: number,
    spacing: number,
    placement: LabelPlacement | undefined
) {
    const { point, anchor } = d;
    const markerSize = markerSizeOf(d);
    const shiftX = anchor ? (anchor.x - 0.5) * markerSize : 0;
    const shiftY = anchor ? (anchor.y - 0.5) * markerSize : 0;
    let dx = 0;
    let dy = 0;
    if (gap > 0 && placement != null) {
        const vec = labelPlacements[placement];
        const overlay = d.overlayBounds;
        // Clear the overlay from the marker's drawn centre, which the label is offset from.
        const gapX = overlay == null ? gap : overlayGap(gap, vec.x, point.x - shiftX, overlay.x, overlay.width);
        const gapY = overlay == null ? gap : overlayGap(gap, vec.y, point.y - shiftY, overlay.y, overlay.height);
        dx = (width / 2 + gapX + spacing) * vec.x;
        dy = (height / 2 + gapY + spacing) * vec.y;
    }
    let x = point.x - width / 2 + dx - shiftX;
    let y = point.y - height / 2 + dy - shiftY;
    const insideOffset = placement === 'inside' ? insideOffsetOf(d) : undefined;
    if (insideOffset) {
        x += insideOffset.x * markerSize;
        y += insideOffset.y * markerSize;
    }
    out.x = x;
    out.y = y;
}

/** The `inside` offset of the marker drawn: the series' shape's, or a restyled marker's own. */
function insideOffsetOf(d: PointLabelDatum): Readonly<Point> | undefined {
    if (d.insideOffset == null || d.markerRestyled !== true) return d.insideOffset;
    return drawnAnalysisOf(d).rect.offset;
}

/** {@link insideOffsetOf} for the inscribed rect an `inside` candidate must fit. */
function insideSizeOf(d: PointLabelDatum): Readonly<{ width: number; height: number }> | undefined {
    if (d.insideSize == null || d.markerRestyled !== true) return d.insideSize;
    return drawnAnalysisOf(d).rect;
}

/** The room a restyled marker offers its `inside` label, as rendering draws it. */
function drawnAnalysisOf(d: PointLabelDatum): MarkerShapeAnalysis {
    return drawnMarkerShapeAnalysis(d.markerShape, markerSizeOf(d), solvePixelRatio);
}

/** A restyled marker's `inside` label is fitted as the series fits its own marker, at the drawn shape, size and stroke. */
function insideFitPolicy(d: PointLabelDatum, fit: LabelFitDescriptor): LabelFit {
    const { insideMarker } = fit;
    if (d.markerRestyled !== true || insideMarker == null) return fit.policy;
    if (restyledPolicyBase !== insideMarker.base) {
        restyledPolicyBase = insideMarker.base;
        restyledPolicy.policy = { ...insideMarker.base };
    }
    return insideMarkerPolicy(
        insideMarker,
        drawnAnalysisOf(d),
        markerSizeOf(d),
        d.styledMarkerStrokeWidth,
        restyledPolicy
    );
}

/** {@link insideFitPolicy} as a fresh object, for a caller that keeps it past the next placement. */
export function placedInsideFitPolicy(d: PointLabelDatum, fit: LabelFitDescriptor): LabelFit {
    const { insideMarker } = fit;
    if (d.markerRestyled !== true || insideMarker == null) return fit.policy;
    return insideMarkerPolicy(insideMarker, drawnAnalysisOf(d), markerSizeOf(d), d.styledMarkerStrokeWidth);
}

/** No text to place; a restyled marker's label is re-fitted from its source, not its series-bound measurement. */
function isUnlabelled(d: PointLabelDatum): boolean {
    if (d.label.text !== '') return false;
    return d.markerRestyled !== true || d.fit?.insideMarker == null || textLength(d.fit.text) === 0;
}

/** Number of characters in a label's text, summed across rich-text segments. */
function textLength(text: NormalisedTextOrSegments): number {
    if (!isArray(text)) return toTextString(text).length;
    let length = 0;
    for (const segment of text) {
        if (segment.type !== 'image') length += toTextString(segment.text).length;
    }
    return length;
}

/**
 * Fit axis of the two-axis model: adapts the label's source text to one candidate's glyph budget,
 * writing the result into the shared {@link fittedLabel} scratch. Returns `false` when the fit policy
 * hid the text outright, which disqualifies the candidate.
 *
 * The source text is measured first and returned untouched when it already fits, so the common case
 * never pays for wrapping; `source` carries that measurement in from the cascade, which reuses it
 * across candidates. `fittedLabel.dropped` counts the characters truncation removed, letting the
 * placement axis prefer the candidate that keeps the most text.
 */
function fitLabelToCandidate(
    fit: LabelFitDescriptor,
    font: FontOptions,
    source: { width: number; height: number } | undefined,
    container: { width: number; height: number } | undefined,
    fontSearch: boolean,
    candidateRegion?: FitRegion,
    candidateRegionAlign?: RegionAlign,
    policy: LabelFit = fit.policy
) {
    const { text } = fit;
    const maxWidth = Math.min(policy.maxWidth ?? Infinity, container?.width ?? Infinity);
    const maxHeight = Math.min(policy.maxHeight ?? Infinity, container?.height ?? Infinity);
    const full = source ?? measureLabelText(text, font);
    fittedLabel.maxWidth = maxWidth;
    fittedLabel.maxHeight = maxHeight;
    // A candidate carrying its own shape overrides the policy's; a datum bounded by a shape (a label
    // inside a marker outline) keeps it across every candidate, so a re-fit is never looser than the
    // up-front measurement was.
    const region = candidateRegion ?? policy.region;
    const regionAlign = candidateRegionAlign ?? policy.regionAlign;
    // A shape can be narrower than its bounding box anywhere the text lands, so the whole-text shortcut
    // is only sound for a rectangular bound.
    if (region == null && full.width <= maxWidth && full.height <= maxHeight) {
        fittedLabel.text = text;
        fittedLabel.width = full.width;
        fittedLabel.height = full.height;
        fittedLabel.dropped = 0;
        fittedLabel.shrink = 0;
        fittedLabel.fontSize = undefined;
        return true;
    }

    boundedFit.maxWidth = maxWidth === Infinity ? undefined : maxWidth;
    boundedFit.maxHeight = maxHeight === Infinity ? undefined : maxHeight;
    boundedFit.wrapping = policy.wrapping;
    boundedFit.overflowStrategy = policy.overflowStrategy;
    boundedFit.minimumFontSize = fontSearch ? policy.minimumFontSize : undefined;
    boundedFit.region = region;
    boundedFit.regionAlign = regionAlign;
    boundedFit.boxed = policy.boxed;
    const { text: fitted, fontSize } = fitLabelTextOrOverflowAutoSize(text, boundedFit, fit.fitOverflow, font);
    // `overflowStrategy: 'hide'` empties the text rather than truncating it; the candidate cannot show
    // this label at all, so the cascade must move on rather than place an empty box.
    if (isErased(fitted)) return false;

    // A shrunk label reserves the box its reduced glyph occupies, which is also what lets it clear an
    // obstacle the full-size one collided with.
    const size = measureLabelText(fitted, fontWithSize(font, fontSize));
    fittedLabel.text = fitted;
    fittedLabel.width = size.width;
    fittedLabel.height = size.height;
    fittedLabel.dropped = Math.max(0, textLength(text) - textLength(fitted));
    fittedLabel.shrink = shrinkRatio(size, full);
    fittedLabel.fontSize = fontSize;
    return true;
}

/**
 * How much of the source text's area a fitted glyph gave up, in `[0, 1)`. Kept below `1` so that any
 * amount of shrinking still ranks ahead of losing a single character (see {@link recordBestChoice}), and
 * `0` for a glyph that wrapping made no smaller — growing taller is not a better fit than staying put.
 */
function shrinkRatio(fitted: { width: number; height: number }, full: { width: number; height: number }): number {
    const fullArea = full.width * full.height;
    if (fullArea <= 0) return 0;
    const ratio = 1 - (fitted.width * fitted.height) / fullArea;
    return ratio <= 0 ? 0 : Math.min(ratio, MAX_SHRINK_SCORE);
}

/**
 * The glyph budget a compass-path candidate offers: the datum's region minus the drawn box, with the
 * axes swapped for a rotated candidate (its glyph width runs along the region's height). `undefined`
 * when the datum has no region, leaving the candidate bound only by the fit policy.
 */
function compassCandidateContainer(
    region: BoxBounds | undefined,
    pad: Required<PaddingOptions> | undefined,
    rotation: number
) {
    if (region == null) return undefined;
    const upright = rotation % 180 === 0;
    const width = upright ? region.width : region.height;
    const height = upright ? region.height : region.width;
    candidateContainer.width = Math.max(0, width - (pad == null ? 0 : pad.left + pad.right));
    candidateContainer.height = Math.max(0, height - (pad == null ? 0 : pad.top + pad.bottom));
    return candidateContainer;
}

/**
 * The glyph budget an `inside` candidate offers: the marker inscribed rect {@link insideRegionFor} contains
 * it by, minus the drawn box. Fitting to it is what lets a label too large for its marker truncate into it
 * as a last resort; the truncation keeps the candidate out of the immediate-return path, so a directional
 * placement that holds the whole text still wins the cascade. `undefined` for every other candidate.
 */
function insideMarkerCandidateContainer(
    d: PointLabelDatum,
    placement: LabelPlacement | undefined,
    pad: Required<PaddingOptions> | undefined,
    rotation: number,
    threshold: number
) {
    const insideSize = placement === 'inside' ? insideSizeOf(d) : undefined;
    if (insideSize == null) return undefined;
    const markerSize = markerSizeOf(d);
    const upright = rotation % 180 === 0;
    const width = (upright ? insideSize.width : insideSize.height) * markerSize;
    const height = (upright ? insideSize.height : insideSize.width) * markerSize;
    // Only a negative threshold reaches the budget, matching how the candidate's containment region is
    // deflated: a positive one is clearance from obstacles, not room taken off the marker.
    const inset = 2 * (containmentThreshold(threshold) + insideInsetOf(d));
    candidateContainer.width = Math.max(0, width - boxWidthOf(pad) - inset);
    candidateContainer.height = Math.max(0, height - boxHeightOf(pad) - inset);
    return candidateContainer;
}

/** The datum's source text measured under `font`; compares fields, as this runs per candidate per trial. */
function styledFitSource(fit: LabelFitDescriptor, font: FontOptions) {
    const { fontSize, fontStyle, fontWeight, fontFamily, lineHeight } = font;
    if (
        fontSize !== styledSourceSize ||
        fontStyle !== styledSourceStyle ||
        fontWeight !== styledSourceWeight ||
        fontFamily !== styledSourceFamily ||
        lineHeight !== styledSourceLineHeight
    ) {
        const { width, height } = measureLabelText(fit.text, font);
        styledSource.width = width;
        styledSource.height = height;
        styledSourceSize = fontSize;
        styledSourceStyle = fontStyle;
        styledSourceWeight = fontWeight;
        styledSourceFamily = fontFamily;
        styledSourceLineHeight = lineHeight;
    }
    return styledSource;
}

function resetStyledSource() {
    // NaN matches no size, so the next lookup measures.
    styledSourceSize = Number.NaN;
}

// Drawn-box size of the candidate being tested, written by `sizeCandidateLabel`. `width`/`height` are the
// drawn box, `glyphWidth`/`glyphHeight` the text inside it and `maxWidth`/`maxHeight` the budget it was
// fitted to, which the obstacle-shrink pass narrows.
const candidateLabel: {
    text: NormalisedTextOrSegments;
    width: number;
    height: number;
    dropped: number;
    shrink: number;
    glyphWidth: number;
    glyphHeight: number;
    maxWidth: number;
    maxHeight: number;
} = {
    text: '',
    width: 0,
    height: 0,
    dropped: 0,
    shrink: 0,
    glyphWidth: 0,
    glyphHeight: 0,
    maxWidth: Infinity,
    maxHeight: Infinity,
};

/**
 * Sizes one candidate's drawn box into {@link candidateLabel}: the source text refitted to the room this
 * candidate offers, inflated by the box drawn around it. A `style` substitutes the font and box extent the
 * series' styler resolved at this candidate for the configured ones, so the reservation matches what will
 * be drawn there. `false` when the fit policy leaves nothing to draw, which disqualifies the candidate.
 */
function sizeCandidateLabel(
    d: PointLabelDatum,
    style: CandidateLabelStyle | undefined,
    placement: LabelPlacement | undefined,
    rotation: number,
    threshold: number,
    fitRegion: BoxBounds | undefined,
    fitSource: { width: number; height: number } | undefined
): boolean {
    const { fit } = d;
    candidateFontSize = undefined;
    if (fit == null) {
        candidateLabel.text = d.label.text;
        candidateLabel.width = d.label.width;
        candidateLabel.height = d.label.height;
        candidateLabel.glyphWidth = d.label.width;
        candidateLabel.glyphHeight = d.label.height;
        candidateLabel.dropped = 0;
        candidateLabel.shrink = 0;
        candidateLabel.maxWidth = Infinity;
        candidateLabel.maxHeight = Infinity;
        measureCandidateLines(d.label.text, undefined, undefined, style?.boxed);
        return true;
    }
    const font = candidateFontAt(style?.font ?? fit.font);
    const boxPadding = style?.boxPadding ?? fit.boxPadding;
    const boxed = style?.boxed ?? fit.boxed;
    const insideMarker = insideMarkerCandidateContainer(d, placement, boxPadding, rotation, threshold);
    const container =
        insideMarker ?? (fit.boundByRegion ? compassCandidateContainer(fitRegion, boxPadding, rotation) : undefined);
    // A styled or trialled candidate re-measures the source under its own font; an unstyled one at the
    // configured size shares the cascade's single measurement.
    const source = style == null && candidateTrialFontSize == null ? fitSource : styledFitSource(fit, font);
    candidatePolicy = placement === 'inside' ? insideFitPolicy(d, fit) : fit.policy;
    const fontSearch = candidateTrialFontSize == null;
    if (!fitLabelToCandidate(fit, font, source, container, fontSearch, undefined, undefined, candidatePolicy)) {
        return false;
    }
    writeCandidateLabel(boxPadding, boxed, font);
    return true;
}

/**
 * Copies the fit result into {@link candidateLabel}, inflated by the box drawn around the glyph, and into
 * {@link candidateFontSize} for {@link recordBestChoice} to read back.
 */
function writeCandidateLabel(
    boxPadding: Required<PaddingOptions> | undefined,
    boxed: boolean | undefined,
    font: FontOptions
) {
    candidateLabel.text = fittedLabel.text;
    candidateLabel.glyphWidth = fittedLabel.width;
    candidateLabel.glyphHeight = fittedLabel.height;
    candidateLabel.width = fittedLabel.width + boxWidthOf(boxPadding);
    candidateLabel.height = fittedLabel.height + boxHeightOf(boxPadding);
    candidateLabel.dropped = fittedLabel.dropped;
    candidateLabel.shrink = fittedLabel.shrink;
    candidateLabel.maxWidth = fittedLabel.maxWidth;
    candidateLabel.maxHeight = fittedLabel.maxHeight;
    candidateLabelFont = font;
    candidateLabelFontSize = fittedLabel.fontSize;
    // Text that already fits reports no size of its own, so a trial's size comes from the font it ran at
    // — which is the trial size, or the styler-resolved one when the trial was clamped back to it.
    candidateFontSize = fittedLabel.fontSize ?? (candidateTrialFontSize == null ? undefined : font.fontSize);
    measureCandidateLines(fittedLabel.text, font, fittedLabel.fontSize, boxed);
}

// Glyph budget of the candidate being re-fitted to the room its obstacles leave.
const shrunkContainer = { width: 0, height: 0 };
// Flush offset a shrink pass' repositioning produced, read back by the cascade that records the candidate.
const shrunkOffset: Point = { x: 0, y: 0 };

function reduceAxis(budget: number, extent: number, reduce: number): number {
    return reduce > 0 ? Math.max(0, Math.min(budget, extent - reduce)) : budget;
}

/**
 * Re-fits the candidate's text into its own glyph budget reduced by {@link shrinkReduction}, writing the
 * result into {@link candidateLabel}. `false` when the reduced budget leaves no real character to draw, so
 * the label falls back to overlapping or hiding rather than rendering a bare ellipsis.
 */
function refitCandidateShrunk(
    fit: LabelFitDescriptor,
    font: FontOptions,
    source: { width: number; height: number } | undefined,
    boxPadding: Required<PaddingOptions> | undefined,
    boxed: boolean | undefined,
    reduceWidth: number,
    reduceHeight: number,
    policy: LabelFit,
    room?: FitRegion,
    align?: RegionAlign
): boolean {
    // Only the reduced axis is bound to what the glyph currently occupies: pinning the other to its current
    // extent as well would forbid the wrap that trades width for height.
    shrunkContainer.width = reduceAxis(candidateLabel.maxWidth, candidateLabel.glyphWidth, reduceWidth);
    shrunkContainer.height = reduceAxis(candidateLabel.maxHeight, candidateLabel.glyphHeight, reduceHeight);
    // The obstacle re-fit answers a collision with text, never with a smaller font: reducing the size is
    // the ladder's job, which runs once per label over every candidate rather than per candidate.
    const refit = tradeReplaying ? refitRemembered : refitText;
    if (!refit(fit, font, source, policy, room, align)) {
        return false;
    }
    writeCandidateLabel(boxPadding, boxed, font);
    return true;
}

function refitText(
    fit: LabelFitDescriptor,
    font: FontOptions,
    source: { width: number; height: number } | undefined,
    policy: LabelFit,
    room: FitRegion | undefined,
    align: RegionAlign | undefined
): boolean {
    return (
        fitLabelToCandidate(fit, font, source, shrunkContainer, false, room, align, policy) &&
        hasRealChars(fittedLabel.text)
    );
}

// Shrink re-fits of the label a trade is re-resolving: a pure function of these inputs, so a repeat is read back.
const REFIT_STRIDE = 13;
const REFIT_REF_STRIDE = 7;
const REFIT_CAPACITY = 16;
const refitNumbers: number[] = [];
const refitRefs: unknown[] = [];
let refitCount = 0;

function refitRemembered(
    fit: LabelFitDescriptor,
    font: FontOptions,
    source: { width: number; height: number } | undefined,
    policy: LabelFit,
    room: FitRegion | undefined,
    align: RegionAlign | undefined
): boolean {
    const sw = source?.width ?? Number.NaN;
    const sh = source?.height ?? Number.NaN;
    const { width: cw, height: ch } = shrunkContainer;
    // An outline's room is a scratch region re-aimed per candidate, so its re-fits are not remembered.
    if (room != null) return refitText(fit, font, source, policy, room, align);
    for (let i = 0; i < refitCount; i++) {
        const o = i * REFIT_STRIDE;
        const r = i * REFIT_REF_STRIDE;
        if (
            refitRefs[r] !== fit ||
            refitRefs[r + 6] !== policy ||
            refitRefs[r + 1] !== font.fontFamily ||
            refitRefs[r + 2] !== font.fontStyle ||
            refitRefs[r + 3] !== font.fontWeight ||
            !Object.is(refitNumbers[o], font.fontSize) ||
            !Object.is(refitNumbers[o + 1], font.lineHeight ?? Number.NaN) ||
            !Object.is(refitNumbers[o + 2], sw) ||
            !Object.is(refitNumbers[o + 3], sh) ||
            refitNumbers[o + 4] !== cw ||
            refitNumbers[o + 5] !== ch
        ) {
            continue;
        }
        if (refitNumbers[o + 6] === 0) return false;
        fittedLabel.text = refitRefs[r + 4] as NormalisedTextOrSegments;
        fittedLabel.fontSize = refitRefs[r + 5] as number | undefined;
        fittedLabel.width = refitNumbers[o + 7];
        fittedLabel.height = refitNumbers[o + 8];
        fittedLabel.dropped = refitNumbers[o + 9];
        fittedLabel.shrink = refitNumbers[o + 10];
        fittedLabel.maxWidth = refitNumbers[o + 11];
        fittedLabel.maxHeight = refitNumbers[o + 12];
        return true;
    }
    const ok = refitText(fit, font, source, policy, room, align);
    if (refitCount === REFIT_CAPACITY) return ok;
    const i = refitCount++;
    const o = i * REFIT_STRIDE;
    const r = i * REFIT_REF_STRIDE;
    refitRefs[r] = fit;
    refitRefs[r + 1] = font.fontFamily;
    refitRefs[r + 2] = font.fontStyle;
    refitRefs[r + 3] = font.fontWeight;
    refitRefs[r + 4] = fittedLabel.text;
    refitRefs[r + 5] = fittedLabel.fontSize;
    refitRefs[r + 6] = policy;
    refitNumbers[o] = font.fontSize;
    refitNumbers[o + 1] = font.lineHeight ?? Number.NaN;
    refitNumbers[o + 2] = sw;
    refitNumbers[o + 3] = sh;
    refitNumbers[o + 4] = cw;
    refitNumbers[o + 5] = ch;
    refitNumbers[o + 6] = ok ? 1 : 0;
    refitNumbers[o + 7] = fittedLabel.width;
    refitNumbers[o + 8] = fittedLabel.height;
    refitNumbers[o + 9] = fittedLabel.dropped;
    refitNumbers[o + 10] = fittedLabel.shrink;
    refitNumbers[o + 11] = fittedLabel.maxWidth;
    refitNumbers[o + 12] = fittedLabel.maxHeight;
    return ok;
}

function releaseRefits() {
    refitRefs.length = 0;
    refitCount = 0;
}

/**
 * Moves the shrunk candidate off the obstacles it retreated from by {@link shrinkSlide}, then flush inside
 * `rawRegion` when its placement is region-bound. The total translation lands in {@link shrunkOffset} for
 * the caller to hand back to a series that draws from the anchor rather than from the box.
 */
function slideShrunkCandidate(rawRegion: BoxBounds, flush: boolean) {
    const { x, y, width, height } = candidateBox;
    candidateBox.x = x + shrinkSlide.x;
    candidateBox.y = y + shrinkSlide.y;
    if (flush) {
        candidateBox.x = clampAxis(candidateBox.x, width, rawRegion.x, rawRegion.width);
        candidateBox.y = clampAxis(candidateBox.y, height, rawRegion.y, rawRegion.height);
    }
    shrunkOffset.x = candidateBox.x - x;
    shrunkOffset.y = candidateBox.y - y;
}

/** Translation {@link flushCandidateBox} applied, so a caller can report the candidate's own offset. */
const flushOffset: Point = { x: 0, y: 0 };

/** Slides the candidate box flush inside `rawRegion`, leaving the translation in {@link flushOffset}. */
function flushCandidateBox(rawRegion: BoxBounds, flush: boolean) {
    flushOffset.x = 0;
    flushOffset.y = 0;
    if (!flush) return;
    const { x, y, width, height } = candidateBox;
    candidateBox.x = clampAxis(x, width, rawRegion.x, rawRegion.width);
    candidateBox.y = clampAxis(y, height, rawRegion.y, rawRegion.height);
    flushOffset.x = candidateBox.x - x;
    flushOffset.y = candidateBox.y - y;
}

/** Containment and obstacle re-test of the candidate a shrink pass just resized and repositioned. */
function shrunkCandidateIsClear(region: BoxBounds, inflate: number): boolean {
    const { x, y, width, height } = candidateBox;
    if (!boxContains(region, x, y, width, height)) return false;
    if (candidateOutline != null && !candidateOutline.contains(candidateBox, candidateOutlineInset)) return false;
    inflateBoxInto(queryBox, candidateBox, inflate);
    return !queryObstacles(queryBox, obstacleOverlapsCandidate);
}

/**
 * The narrowest glyph budget a re-fit of the label's text can leave a character in, or `Infinity` when
 * that cannot be told cheaply. `textWrap` breaks on the per-grapheme estimate and then confirms against the
 * measured width, so the smaller of the two is what a budget has to reach. Under `'hide'` any text lost
 * erases the label, whether a word is broken by the budget or a line is dropped without an ellipsis, so the
 * widest word on any line (the widest line, when wrapping is off) is the floor. Under `'ellipsis'` a
 * truncation keeps a prefix of the line, so a character survives only when a line's first word fits whole
 * or its first grapheme fits ahead of the ellipsis, and the cheapest line is the floor. Only an unstyled
 * plain string at the configured font qualifies: a segmented or shape-bound label wraps by other rules and
 * a hyphenating one can break inside a word.
 */
function minRefitWidth(fit: LabelFitDescriptor): number {
    if (cascadeMinRefitWidth != null) return cascadeMinRefitWidth;
    const { policy, text } = fit;
    const { wrapping, overflowStrategy } = policy;
    const hide = overflowStrategy === 'hide';
    let floor = Infinity;
    if (
        (hide || overflowStrategy === 'ellipsis') &&
        fit.fitOverflow == null &&
        policy.region == null &&
        !isArray(text) &&
        (wrapping == null || wrapping === 'on-space' || wrapping === 'never')
    ) {
        const lines = toTextString(text).split(LineSplitter);
        floor = hide ? widestWordWidth(lines, wrapping) : narrowestLeadWidth(lines, wrapping);
    }
    cascadeMinRefitWidth = floor;
    return floor;
}

type FitWrapping = LabelFitDescriptor['policy']['wrapping'];

/** Width of the widest word on any of `lines`, or of the widest line when wrapping is off; see {@link minRefitWidth}. */
function widestWordWidth(lines: string[], wrapping: FitWrapping): number {
    const measurer = cascadeMeasurer!;
    let widest = 0;
    for (const line of lines) {
        for (const unit of wrapping === 'never' ? [trimBreakSpacesEnd(line)] : splitAtBreakSpaces(line)) {
            if (unit !== '') {
                widest = Math.max(widest, measurer.textWidth(unit));
            }
        }
    }
    return widest;
}

/**
 * The cheapest budget any of `lines` keeps a character in ahead of an ellipsis, or `Infinity` when none
 * has a word; see {@link minRefitWidth}.
 */
function narrowestLeadWidth(lines: string[], wrapping: FitWrapping): number {
    const measurer = cascadeMeasurer!;
    let narrowest = Infinity;
    for (const line of lines) {
        // Only the line's leading word can survive a truncation, so the rest of the line is moot.
        const lead = (wrapping === 'never' ? [trimBreakSpacesEnd(line)] : splitAtBreakSpaces(line)).find(
            (unit) => unit !== ''
        );
        if (lead == null) continue;
        const first = measurer.textWidth(appendEllipsis(graphemeSegments(lead)[0]));
        narrowest = Math.min(narrowest, measurer.textWidth(lead), first);
    }
    return narrowest;
}

/**
 * Whether losing a line of height is certain to erase the label's text. A height reduction only counts
 * from a whole line up, text re-wrapped no wider never needs fewer lines than the current fit, and
 * `'hide'` erases the text once any of it is lost, clipped or dropped; so for a plain string with no
 * overflow fallback the re-fit can be failed without wrapping anything.
 */
function erasesOnLostLine(fit: LabelFitDescriptor): boolean {
    const { policy, text } = fit;
    return policy.overflowStrategy === 'hide' && fit.fitOverflow == null && policy.region == null && !isArray(text);
}

/**
 * Second chance for a compass candidate that fits its region but hits an obstacle: the text is re-fitted to
 * the room the obstacles leave, and the candidate repositioned and re-tested. `true` leaves the shrunk
 * candidate in {@link candidateLabel}/{@link candidateBox} for the caller to record — a candidate that only
 * clears its obstacles by giving up text or size is a fallback, never the cascade's outright answer, so
 * a later placement that needs no compromise still wins.
 *
 * One attempt only: wrapping trades width for height, so the reduction is a budget rather than a solution,
 * and the re-test is what keeps an approximate budget safe.
 */
function shrinkCompassCandidate(
    d: PointLabelDatum,
    style: CandidateLabelStyle | undefined,
    placement: LabelPlacement | undefined,
    rotation: number
): boolean {
    const fit = d.fit;
    if (fit == null) return false;
    // Which edges the box keeps as it shrinks, mirroring how `positionLabelBox` hangs it off the point: a
    // directional candidate is pinned to the edge facing the point, a gapless or `inside` one stays centred.
    const vec = cascadeGap > 0 && placement != null ? labelPlacements[placement] : undefined;
    // The reduction is measured on the rotated footprint, whose axes are the glyph's swapped for a
    // quarter-turned candidate.
    const upright = rotation % 180 === 0;
    const font = candidateFontAt(style?.font ?? fit.font);
    const unstyled = style == null && candidateTrialFontSize == null;
    const lineHeight = font.lineHeight ?? (unstyled ? cascadeMeasurer! : cachedTextMeasurer(font)).lineHeight();
    const floorX = upright ? 0 : lineHeight;
    const floorY = upright ? lineHeight : 0;
    // Most re-fits fail by breaking a word the budget cannot hold, so the reduction the text can afford
    // caps the query and rejects the candidate before any text is wrapped. A floor that cannot be told
    // leaves the reduction uncapped: a preserving policy hands back its text however little room is left.
    const floor = unstyled ? minRefitWidth(fit) : Infinity;
    const affordableWidth = floor === Infinity ? Infinity : candidateLabel.glyphWidth - floor;
    const affordableHeight = unstyled && erasesOnLostLine(fit) ? 0 : Infinity;
    const widthCap = upright ? affordableWidth : affordableHeight;
    const heightCap = upright ? affordableHeight : affordableWidth;
    // Neither axis can give anything up, so no reduction the obstacles ask for is worth measuring.
    if (widthCap <= 0 && heightCap <= 0) return false;
    if (!measureShrinkReduction(vec?.x ?? 0, vec?.y ?? 0, cascadeInflate, floorX, floorY, widthCap, heightCap)) {
        return false;
    }
    const source = unstyled ? cascadeFitSource : styledFitSource(fit, font);
    const reduceWidth = upright ? shrinkReduction.width : shrinkReduction.height;
    const reduceHeight = upright ? shrinkReduction.height : shrinkReduction.width;
    const boxPadding = style?.boxPadding ?? fit.boxPadding;
    const boxed = style?.boxed ?? fit.boxed;
    if (!refitCandidateShrunk(fit, font, source, boxPadding, boxed, reduceWidth, reduceHeight, candidatePolicy)) {
        return false;
    }
    positionCandidate(d, placement, rotation, candidateLabel.width, candidateLabel.height, cascadeGap, cascadeSpacing);
    slideShrunkCandidate(cascadeRawRegion, cascadeFlushToRegion);
    const { x, y, width, height } = candidateBox;
    const insideRegion = insideRegionFor(d, placement, x, y, width, height);
    const containRegion =
        insideRegion == null
            ? cascadeRegion
            : deflateRegion(deflatedInsideRegionBox, insideRegion, cascadeContainThreshold);
    return shrunkCandidateIsClear(containRegion, cascadeInflate);
}

/** Which edge of a positioned candidate's box stays put as it shrinks; see {@link sideRetreats}. */
function anchorPinX(anchor: OrientationAnchor): number {
    if (anchor.textAlign === 'left' || anchor.textAlign === 'start') return 1;
    if (anchor.textAlign === 'right' || anchor.textAlign === 'end') return -1;
    return 0;
}

function anchorPinY(anchor: OrientationAnchor): number {
    if (anchor.textBaseline === 'top') return 1;
    if (anchor.textBaseline === 'bottom') return -1;
    return 0;
}

/**
 * {@link shrinkCompassCandidate} for the positioned-candidate path, where the box hangs off `fitTo.anchor`
 * rather than off a placement vector. Skips a rotated candidate: its anchor pins the glyph box, whose axes
 * a rotation does not share with the footprint the obstacles were measured against. A stack re-fits as one
 * to the reduced room, so its blocks shrink together and an optional one drops before the label is hidden.
 */
function shrinkPositionedCandidate(
    d: PointLabelDatum,
    c: PositionedLabelCandidate,
    fitSource: { width: number; height: number } | undefined,
    rawRegion: BoxBounds,
    region: BoxBounds,
    inflate: number
): boolean {
    const fit = d.fit;
    const fitTo = c.fitTo;
    if (fit == null || fitTo == null || (c.rotation ?? 0) % 360 !== 0) return false;
    const { stack } = d;
    // A stack steps down its font sizes as the room shrinks, so any retreat changes its fit.
    const floorY = stack == null ? drawnLineHeight(fitTo.font ?? fit.font) : 0;
    if (
        !measureShrinkReduction(
            anchorPinX(fitTo.anchor),
            anchorPinY(fitTo.anchor),
            inflate,
            0,
            floorY,
            Infinity,
            Infinity,
            region,
            c.slideAxis === 'x' ? MAX_NUDGE : 0,
            c.slideAxis === 'y' ? MAX_NUDGE : 0
        )
    ) {
        return false;
    }
    const { width, height } = shrinkReduction;
    if (stack != null) {
        if (!fitShrunkStack(stack, fitTo, fit.font, width, height)) return false;
        resizeCandidateBox(c, candidateLabel.width, candidateLabel.height);
        slideShrunkCandidate(rawRegion, c.region != null && c.flushToRegion !== false);
        return shrunkCandidateIsClear(region, inflate);
    }
    const { font: styledFont, padding, boxed } = fitTo;
    const room = candidateShape(fitTo);
    const align = candidateAlign;
    // Truncated at the floor size, never above it: a label only gives up text once it can shrink no further.
    const font = styledFont ?? fit.font;
    const floor =
        fit.policy.minimumFontSize == null
            ? font.fontSize
            : resolveMinimumFontSize(fit.policy.minimumFontSize, font.fontSize);
    if (floor < font.fontSize) {
        const floorFont = fontWithSize(font, floor);
        const floorFit = { ...fit, text: labelTextAtShrinkRatio(fit.text, fit.policy.minimumFontSize, font, 0).text };
        if (
            !refitCandidateShrunk(
                floorFit,
                floorFont,
                undefined,
                padding,
                boxed,
                width,
                height,
                fit.policy,
                room,
                align
            )
        ) {
            return false;
        }
        candidateFontSize = floor;
    } else {
        const source = styledFont == null ? fitSource : styledFitSource(fit, styledFont);
        if (!refitCandidateShrunk(fit, font, source, padding, boxed, width, height, fit.policy, room, align)) {
            return false;
        }
    }
    resizeCandidateBox(c, candidateLabel.width, candidateLabel.height);
    slideShrunkCandidate(rawRegion, c.region != null && c.flushToRegion !== false);
    return shrunkCandidateIsClear(region, inflate);
}

/**
 * Placement axis of the two-axis model: tries each candidate region for `d` in order — and, within
 * each, each candidate rotation — and returns the first whose fitted label fits within `bounds` and
 * clears every obstacle already in the index, or `undefined` if none do. Candidate placements resolve
 * from `d.placements`, then the series `defaults.placements`, then the single `d.placement`; orientation
 * from `d.orientation`. The reported box keeps the label's measured `width`/`height`; the rotated
 * footprint is used only for containment and obstacle tests. A sole-candidate label kept on overflow
 * takes its placement unconditionally — never bounds-clipped, and dropped only when its own fit policy
 * hides the text outright, which no placement can satisfy. A multi-candidate
 * placement or orientation list is a directional fallback set that cascades over obstacles; when none
 * clears them, `alwaysShow` decides whether the least-overflow candidate is kept or the label dropped.
 */
function tryPlaceLabel(
    d: PointLabelDatum,
    defaults: SeriesLabelDefaults | undefined,
    index: number,
    padding: number,
    bounds: BoxBounds,
    resolveCandidateStyle: CandidateStyleResolver | undefined,
    resolveCandidate: PositionedCandidateResolver | undefined
): PlacedLabel | undefined {
    // A datum's own field overrides the series default; when neither is set the label is kept.
    const alwaysShow = d.alwaysShow ?? defaults?.alwaysShow ?? true;
    const placements = d.placements ?? defaults?.placements;
    const avoid = d.avoid ?? defaults?.avoid;
    const gap = labelGapOf(d);
    const spacing = d.spacing ?? defaults?.spacing ?? padding;
    const threshold = d.threshold ?? defaults?.threshold ?? 0;
    // A stack's blocks are drawn in fonts of their own, so it collides by its box.
    candidateLineLayout = d.stack == null ? (d.lineLayout ?? defaults?.lineLayout) : undefined;
    candidateLineCount = 0;
    setCandidateLineRotation(undefined);
    candidateAnchorAlign = undefined;
    candidateFitFont = d.fit?.font;

    // Sole-candidate keep-forever: one placement, kept on overflow, never dropped. The obstacle query
    // could only ever return this same placement, so skip it and take the placement unconditionally.
    if (isSoleCandidateKeep(d, defaults, resolveCandidate != null)) {
        if (d.positionedCandidates != null) return placeSolePositioned(d, index);
        const placement = candidateAt(placements, d.placement, 0);
        const orientation = candidateAt(orientationsOf(d), singleOrientationOf(d), 0);
        const rotation = orientation == null ? 0 : orientationAngles[orientation];
        resetStyledSource();
        const style = resolveCandidateStyle?.(d, placement, orientation);
        if (style?.hidden === true) return undefined;
        if (!sizeCandidateLabel(d, style, placement, rotation, threshold, d.region, undefined)) return undefined;
        const { text, width, height } = candidateLabel;
        positionCandidate(d, placement, rotation, width, height, gap, spacing);
        const { x, y } = candidateBox;
        return {
            index,
            text,
            x,
            y,
            width,
            height,
            datum: d,
            placement,
            rotation: rotation === 0 ? undefined : rotation,
            fontSize: candidateFontSize,
            lines: candidateLinesSnapshot(),
        };
    }

    return placeAvoidingLabel(
        d,
        placements,
        avoid,
        alwaysShow,
        index,
        bounds,
        gap,
        spacing,
        threshold,
        resolveCandidateStyle,
        resolveCandidate
    );
}

function placeSolePositioned(d: PointLabelDatum, index: number): PlacedLabel {
    const candidate = d.positionedCandidates![0];
    const { width, height } = candidate.size ?? d.label;
    const { lines } = candidate;
    candidateAnchorAlign = lines?.align ?? candidate.fitTo?.anchor.textAlign;
    const lineText = lines?.text ?? d.label.text;
    measureCandidateLines(lineText, lines?.font ?? candidate.fitTo?.font, undefined, candidate.fitTo?.boxed);
    return {
        index,
        text: d.label.text,
        x: candidate.box.x,
        y: candidate.box.y,
        width,
        height,
        datum: d,
        placement: undefined,
        rotation: candidate.rotation,
        offsetX: 0,
        offsetY: 0,
        candidate,
        lines: candidateLinesSnapshot(),
    };
}

/** Total horizontal extent the drawn box adds around the glyph. */
function boxWidthOf(pad: Required<PaddingOptions> | undefined): number {
    return pad == null ? 0 : pad.left + pad.right;
}

/** Total vertical extent the drawn box adds around the glyph. */
function boxHeightOf(pad: Required<PaddingOptions> | undefined): number {
    return pad == null ? 0 : pad.top + pad.bottom;
}

/**
 * The candidate the cascade settles on when no candidate both holds the whole text and clears its
 * obstacles. Ranked by {@link CandidateChoice.tier} first — a truncated candidate that fits its region
 * always beats one that overflows it — then by `score` within the tier.
 */
interface CandidateChoice {
    tier: number;
    score: number;
    text: NormalisedTextOrSegments;
    x: number;
    y: number;
    width: number;
    height: number;
    rotation: number;
    offsetX: number;
    offsetY: number;
    placement: LabelPlacement | undefined;
    candidate: PositionedLabelCandidate | undefined;
    fontSize: number | undefined;
    stack: FittedLabelStack | undefined;
    /** The glyph budget a shrink fitted the candidate into; `NaN` when it was not shrunk. */
    shrunkWidth: number;
    shrunkHeight: number;
    ordinal: number;
    lines: LabelLineExtents | undefined;
}

/**
 * Tier of a candidate that fits its region and clears every obstacle, but only by wrapping, shrinking or
 * truncating its text. Scored `dropped + shrink`: every character lost costs a whole point and shrinking
 * less than one, so the least-truncated candidate wins and, among equally truncated ones, the least shrunk.
 */
const TIER_FIT = 0;
/** Tier of a candidate that fits its region but hits an obstacle, scored by how much of it is buried. */
const TIER_COLLIDING = 1;
/** Tier of a candidate that overflows its region; kept only to avoid dropping the label. */
const TIER_OVERFLOWING = 2;
/** Tier of a candidate partly outside its {@link PositionedLabelCandidate.visibleRegion}. */
const TIER_CLIPPED = 3;
/** Upper bound on {@link shrinkRatio}, keeping any amount of shrinking cheaper than losing one character. */
const MAX_SHRINK_SCORE = 0.999;

// Best candidate seen so far in the current cascade, reused across passes to keep the loop allocation-free.
const bestChoice: CandidateChoice = {
    tier: Infinity,
    score: Infinity,
    text: '',
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    rotation: 0,
    offsetX: 0,
    offsetY: 0,
    placement: undefined,
    candidate: undefined,
    fontSize: undefined,
    stack: undefined,
    shrunkWidth: Number.NaN,
    shrunkHeight: Number.NaN,
    ordinal: 0,
    lines: undefined,
};

// Stack fitted to the candidate being tested, read back by `recordBestChoice`.
let candidateStack: FittedLabelStack | undefined;

/**
 * Records the candidate currently in {@link candidateBox} as the cascade's best, if it outranks the incumbent;
 * `true` when it did.
 */
function recordBestChoice(
    tier: number,
    score: number,
    text: NormalisedTextOrSegments,
    width: number,
    height: number,
    rotation: number,
    offsetX: number,
    offsetY: number,
    placement: LabelPlacement | undefined,
    candidate: PositionedLabelCandidate | undefined
): boolean {
    if (tier > bestChoice.tier || (tier === bestChoice.tier && score >= bestChoice.score && !deferredOutranks(score))) {
        return false;
    }
    bestChoice.tier = tier;
    bestChoice.ordinal = recordOrdinal;
    bestChoice.score = score;
    bestChoice.text = text;
    bestChoice.x = candidateBox.x;
    bestChoice.y = candidateBox.y;
    bestChoice.width = width;
    bestChoice.height = height;
    bestChoice.rotation = rotation;
    bestChoice.offsetX = offsetX;
    bestChoice.offsetY = offsetY;
    bestChoice.placement = placement;
    bestChoice.candidate = candidate;
    bestChoice.fontSize = candidateFontSize;
    bestChoice.stack = candidateStack;
    bestChoice.shrunkWidth = Number.NaN;
    bestChoice.shrunkHeight = Number.NaN;
    bestChoice.lines = candidateLinesSnapshot();
    return true;
}

/** A deferred shrink tying the incumbent still wins when the cascade would have reached it first. */
function deferredOutranks(score: number): boolean {
    return recordingDeferred && score === bestChoice.score && recordOrdinal < bestChoice.ordinal;
}

/** Materialises {@link bestChoice} as the cascade's result, or `undefined` when no candidate was recorded. */
function placeBestChoice(index: number, d: PointLabelDatum): PlacedLabel | undefined {
    placedClear = bestChoice.tier === TIER_FIT;
    if (bestChoice.tier === Infinity) return undefined;
    return {
        index,
        text: bestChoice.text,
        x: bestChoice.x,
        y: bestChoice.y,
        width: bestChoice.width,
        height: bestChoice.height,
        datum: d,
        placement: bestChoice.placement,
        rotation: bestChoice.rotation === 0 ? undefined : bestChoice.rotation,
        offsetX: bestChoice.offsetX,
        offsetY: bestChoice.offsetY,
        candidate: bestChoice.candidate,
        fontSize: bestChoice.fontSize,
        stack: bestChoice.stack,
        shrunkTo: Number.isNaN(bestChoice.shrunkWidth)
            ? undefined
            : { width: bestChoice.shrunkWidth, height: bestChoice.shrunkHeight },
        lines: bestChoice.lines,
    };
}

// A kept label that overflows or collides at every size is kept at its floor; this holds its configured-size
// choice in case the floor trial records nothing.
const keptChoiceBackup: CandidateChoice = { ...bestChoice };
let floorRecordsKept = false;

function beginFloorFallback() {
    if (bestChoice.tier < TIER_COLLIDING || bestChoice.tier === Infinity) return;
    Object.assign(keptChoiceBackup, bestChoice);
    bestChoice.tier = Infinity;
    bestChoice.score = Infinity;
    floorRecordsKept = true;
}

function endFloorFallback() {
    if (floorRecordsKept && bestChoice.tier === Infinity) {
        Object.assign(bestChoice, keptChoiceBackup);
    }
    floorRecordsKept = false;
}

/**
 * One pass over the `(placement × orientation)` candidates set up on the `cascade*` scratch, returning the
 * first whose rotated box holds the whole text, fits its region and clears every obstacle in the index.
 * Candidates that only fit by truncating, and (for a kept label) those that overflow or collide, are
 * recorded against {@link bestChoice} instead, leaving `undefined` for the caller to resolve.
 */
function cascadeCandidates(): PlacedLabel | undefined {
    const d = cascadeDatum!;
    const candidateCount = cascadePlacements?.length ?? 1;
    const orientationCount = cascadeOrientations?.length ?? 1;
    // A trial can only win outright, so it records nothing, except the floor trial of a kept label.
    const recordBest = candidateTrialFontSize == null || floorRecordsKept;
    // An outright winner leaves its pass's deferred candidates behind.
    if (deferredShrinkCount > 0) releaseDeferredShrinks();
    for (let pi = 0; pi < candidateCount; pi++) {
        const placement = candidateAt(cascadePlacements, d.placement, pi);
        for (let oi = 0; oi < orientationCount; oi++) {
            const orientation = candidateAt(cascadeOrientations, cascadeSingleOrientation, oi);
            const rotation = orientation == null ? 0 : orientationAngles[orientation];
            // A label disabled at every candidate is dropped entirely: unplaced, it never enters the
            // obstacle index, so it reserves no space from its neighbours.
            recordOrdinal = pi * orientationCount + oi;
            const style = resolveStyleAt(d, placement, orientation, recordOrdinal);
            if (style?.hidden === true) continue;
            if (
                !sizeCandidateLabel(d, style, placement, rotation, cascadeThreshold, cascadeFitRegion, cascadeFitSource)
            ) {
                continue;
            }
            const { text, width, height, dropped, shrink } = candidateLabel;
            positionCandidate(d, placement, rotation, width, height, cascadeGap, cascadeSpacing);
            flushCandidateBox(cascadeRawRegion, cascadeFlushToRegion);
            const { x, y, width: cw, height: ch } = candidateBox;
            const { x: offsetX, y: offsetY } = flushOffset;
            candidatePlacement = placement;
            const insideRegion = insideRegionFor(d, placement, x, y, cw, ch);
            const containRegion =
                insideRegion == null
                    ? cascadeRegion
                    : deflateRegion(deflatedInsideRegionBox, insideRegion, cascadeContainThreshold);
            inflateBoxInto(queryBox, candidateBox, cascadeInflate);
            const contained = boxContains(containRegion, x, y, cw, ch);
            const clear = contained && !queryObstacles(queryBox, obstacleOverlapsCandidate);
            if (pi === 0 && oi === 0 && labelTracksBaseline && candidateTrialFontSize == null) {
                recordTradeBaseline(contained && !clear);
                // Its holder lifted, this candidate clears and wins the label's re-resolution outright.
                if (tradeHolder != null && dropped === 0) {
                    recordTradedChoice(text, x, y, width, height, placement, rotation, offsetX, offsetY);
                }
            }
            if (clear) {
                if (dropped === 0) {
                    return {
                        index: cascadeIndex,
                        text,
                        x,
                        y,
                        width,
                        height,
                        datum: d,
                        placement,
                        rotation: rotation === 0 ? undefined : rotation,
                        offsetX,
                        offsetY,
                        fontSize: candidateFontSize,
                        lines: candidateLinesSnapshot(),
                    };
                }
                if (recordBest) {
                    recordBestChoice(
                        TIER_FIT,
                        dropped + shrink,
                        text,
                        width,
                        height,
                        rotation,
                        offsetX,
                        offsetY,
                        placement,
                        undefined
                    );
                }
                continue;
            }
            if (cascadeKeepBest && recordBest) {
                const overflow = regionOverflow(containRegion, x, y, cw, ch);
                let tier = TIER_OVERFLOWING;
                let score = overflow;
                if (overflow === 0) {
                    candidateWorstOverlap = 0;
                    queryObstacles(queryBox, worstObstacleOverlap);
                    tier = TIER_COLLIDING;
                    score = candidateWorstOverlap;
                }
                recordBestChoice(tier, score, text, width, height, rotation, offsetX, offsetY, placement, undefined);
            }
            // Obstacle-only failure: the candidate has the room, an obstacle is taking part of it. Shrinking
            // is tried last so a failed attempt can clobber the shared candidate scratch freely, and only
            // outside a trial, whose candidates can win outright but record nothing.
            if (!contained || candidateTrialFontSize != null) continue;
            if (tradeReplaying) {
                // An outright winner later in the cascade discards every shrunk choice, so a trade defers them.
                deferShrink(style);
            } else if (shrinkCompassCandidate(d, style, placement, rotation)) {
                recordShrunkChoice(rotation, placement, undefined);
            }
        }
    }
    if (deferredShrinkCount > 0) shrinkDeferredCandidates();
    return undefined;
}

// Candidates a trade re-resolution left to shrink, in cascade order, with the scratch each shrink reads.
const DEFERRED_STRIDE = 13;
const deferredScratch: number[] = [];
const deferredStyles: (CandidateLabelStyle | undefined)[] = [];
const deferredTexts: NormalisedTextOrSegments[] = [];
const deferredPlacements: (LabelPlacement | undefined)[] = [];
let deferredShrinkCount = 0;
// The cascade position of the candidate being recorded; deferred shrinks rank against earlier records by it.
let recordOrdinal = 0;
let recordingDeferred = false;

function deferShrink(style: CandidateLabelStyle | undefined) {
    const i = deferredShrinkCount++;
    const o = i * DEFERRED_STRIDE;
    const l = candidateLabel;
    deferredScratch[o] = recordOrdinal;
    deferredScratch[o + 1] = l.width;
    deferredScratch[o + 2] = l.height;
    deferredScratch[o + 3] = l.dropped;
    deferredScratch[o + 4] = l.shrink;
    deferredScratch[o + 5] = l.glyphWidth;
    deferredScratch[o + 6] = l.glyphHeight;
    deferredScratch[o + 7] = l.maxWidth;
    deferredScratch[o + 8] = l.maxHeight;
    deferredScratch[o + 9] = candidateBox.x;
    deferredScratch[o + 10] = candidateBox.y;
    deferredScratch[o + 11] = candidateBox.width;
    deferredScratch[o + 12] = candidateBox.height;
    deferredStyles[i] = style;
    deferredTexts[i] = l.text;
    deferredPlacements[i] = candidatePlacement;
}

function releaseDeferredShrinks() {
    for (let i = 0; i < deferredShrinkCount; i++) {
        deferredStyles[i] = undefined;
        deferredTexts[i] = '';
    }
    deferredShrinkCount = 0;
}

/** Shrinks the deferred candidates in cascade order, each from the scratch the cascade left it with. */
function shrinkDeferredCandidates() {
    const d = cascadeDatum!;
    const count = deferredShrinkCount;
    recordingDeferred = true;
    try {
        for (let i = 0; i < count; i++) {
            const o = i * DEFERRED_STRIDE;
            const l = candidateLabel;
            recordOrdinal = deferredScratch[o];
            l.text = deferredTexts[i];
            l.width = deferredScratch[o + 1];
            l.height = deferredScratch[o + 2];
            l.dropped = deferredScratch[o + 3];
            l.shrink = deferredScratch[o + 4];
            l.glyphWidth = deferredScratch[o + 5];
            l.glyphHeight = deferredScratch[o + 6];
            l.maxWidth = deferredScratch[o + 7];
            l.maxHeight = deferredScratch[o + 8];
            candidateBox.x = deferredScratch[o + 9];
            candidateBox.y = deferredScratch[o + 10];
            candidateBox.width = deferredScratch[o + 11];
            candidateBox.height = deferredScratch[o + 12];
            const placement = deferredPlacements[i];
            candidatePlacement = placement;
            const rotation = cascadeRotationAt(recordOrdinal);
            if (shrinkCompassCandidate(d, deferredStyles[i], placement, rotation)) {
                recordShrunkChoice(rotation, placement, undefined);
            }
        }
    } finally {
        recordingDeferred = false;
        releaseDeferredShrinks();
    }
}

function cascadeRotationAt(k: number): number {
    const orientationCount = cascadeOrientations?.length ?? 1;
    const orientation = candidateAt(cascadeOrientations, cascadeSingleOrientation, k % orientationCount);
    return orientation == null ? 0 : orientationAngles[orientation];
}

/** Records the candidate a shrink pass left on the scratch, scored by the text and glyph area it gave up. */
function recordShrunkChoice(
    rotation: number,
    placement: LabelPlacement | undefined,
    candidate: PositionedLabelCandidate | undefined
) {
    const recorded = recordBestChoice(
        TIER_FIT,
        candidateLabel.dropped + candidateLabel.shrink,
        candidateLabel.text,
        candidateLabel.width,
        candidateLabel.height,
        rotation,
        shrunkOffset.x,
        shrunkOffset.y,
        placement,
        candidate
    );
    if (!recorded) return;
    bestChoice.shrunkWidth = shrunkContainer.width;
    bestChoice.shrunkHeight = shrunkContainer.height;
}

/**
 * Re-runs the cascade at reduced font sizes, returning the largest at which some candidate places
 * cleanly. Reached only once every placement has failed at the configured size, so a label shrinks after
 * exhausting its placement fallbacks and before it is hidden or falls back to a colliding candidate.
 * `undefined` when the label cannot shrink or no size clears.
 */
function shrinkToClear(d: PointLabelDatum, pass: () => PlacedLabel | undefined): PlacedLabel | undefined {
    const { fit } = d;
    const minimumFontSize = fit?.policy.minimumFontSize;
    if (fit == null || minimumFontSize == null) return undefined;
    const fontSize = candidateLargestFontSize > 0 ? candidateLargestFontSize : fit.font.fontSize;
    const floor = resolveMinimumFontSize(minimumFontSize, fontSize);
    if (floor >= fontSize) return undefined;

    try {
        // A smaller font can reflow the text into a wider box, so clearance is not monotonic in the size
        // and the ladder has to be walked down rather than bisected.
        return findLargestFontSizeDescending(floor, fontSize, function trialFontSize(size, atFloor) {
            candidateTrialFontSize = size;
            trialFitCount = 0;
            if (atFloor) beginFloorFallback();
            return pass();
        });
    } finally {
        // A styler throwing mid-trial would otherwise leave every later label sized at the trial size.
        candidateTrialFontSize = undefined;
        releaseTrialFits();
        endFloorFallback();
    }
}

/**
 * Tries each `(placement × orientation)` candidate in order, returning the first whose rotated box holds
 * the whole text, fits `d.region ?? bounds` and clears every obstacle in the index. A candidate that
 * only fits by truncating is remembered and the cascade continues, so the least-truncated candidate wins
 * over an earlier heavily-truncated one. When no candidate fits at all: a {@link
 * PointLabelDatum.neverDrop} label, or one with `alwaysShow` set, keeps the best candidate by tier —
 * least truncated, then least buried by an obstacle, then least region-overflowing — and any other
 * label is dropped (`undefined`). A `neverDrop` label is always rendered
 * (dropping it would revert its orientation to the baked first one), so it is kept regardless of
 * `alwaysShow`.
 */
function placeAvoidingLabel(
    d: PointLabelDatum,
    placements: readonly LabelPlacement[] | undefined,
    avoid: LabelAvoidance | undefined,
    alwaysShow: boolean,
    index: number,
    bounds: BoxBounds,
    gap: number,
    spacing: number,
    threshold: number,
    resolveCandidateStyle: CandidateStyleResolver | undefined,
    resolveCandidate: PositionedCandidateResolver | undefined
): PlacedLabel | undefined {
    bestChoice.tier = Infinity;
    bestChoice.score = Infinity;
    candidateStack = undefined;
    placedClear = true;
    if (d.positionedCandidates != null) {
        return placeFromPositionedCandidates(d, avoid, threshold, index, bounds, resolveCandidate);
    }
    const { fit } = d;
    // Measured once here rather than per candidate: every candidate refits the same source text. A styled
    // label instead re-measures whenever its resolved font changes (see `styledFitSource`).
    const styled = resolveCandidateStyle != null;
    cascadeFitSource = fit == null || styled ? undefined : measureLabelText(fit.text, fit.font);
    resetStyledSource();
    cascadeMinRefitWidth = undefined;
    cascadeMeasurer = fit == null ? undefined : cachedTextMeasurer(fit.font);
    cascadeDatum = d;
    cascadeIndex = index;
    candidateLargestFontSize = 0;
    cascadePlacements = placements;
    cascadeOrientations = orientationsOf(d);
    cascadeSingleOrientation = singleOrientationOf(d);
    cascadeStyle = resolveCandidateStyle;
    cascadeGap = gap;
    cascadeSpacing = spacing;
    cascadeInflate = Math.max(threshold, 0);
    cascadeThreshold = threshold;
    candidateAvoid = avoid;
    candidateThreshold = threshold;
    markerCentreOf(d);
    candidateOwnMarkerCx = markerCentre.cx;
    candidateOwnMarkerCy = markerCentre.cy;
    candidateOwnMarkerR = markerSizeOf(d) / 2 + markerStrokeOutset(d);
    // Bar labels carry their own bar rect here so an inside label excludes its own shape; marker series
    // leave it unset (their own marker is handled by the own-marker circle gate above).
    candidateOwnBox = d.ownBox;
    candidateLabelGroup = d.labelGroup;
    candidateEntityIndex = d.entityIndex;
    candidateStackId = d.stackId;
    candidateOwnShapeResolved = false;
    candidateYields = d.yields === true;
    cascadeRawRegion = d.region ?? bounds;
    cascadeContainThreshold = containmentThreshold(threshold);
    candidateContainSlack = -cascadeContainThreshold;
    cascadeRegion = deflateRegion(deflatedRegionBox, cascadeRawRegion, cascadeContainThreshold);
    // A positive threshold takes no room off the label's own shape.
    const fitThreshold = d.ownBox == null ? threshold : cascadeContainThreshold;
    cascadeFitRegion = d.region == null ? undefined : deflateRegion(fitRegionBox, d.region, fitThreshold);
    // inside-start/inside-end centre on the bar's end, so a candidate rotated along the bar would
    // straddle it; slide it flush inside its own bar rect instead.
    cascadeFlushToRegion = d.region != null && d.neverDrop === true;
    cascadeKeepBest = d.neverDrop === true || alwaysShow;

    const placed = cascadeCandidates();
    if (placed != null) return placed;

    const shrunk = shrinkToClear(d, cascadeCandidates);
    if (shrunk != null) return shrunk;

    return placeBestChoice(index, d);
}

// Per-datum inputs to `positionedCandidatesPass`, so the font ladder can re-run it without allocating.
let positionedDatum: PointLabelDatum | undefined;
let positionedIndex = 0;
let positionedBounds: BoxBounds;
let positionedResolve: PositionedCandidateResolver | undefined;
let positionedFitSource: { width: number; height: number } | undefined;
// A candidate turned away by an obstacle or its region: the only failure a smaller font can answer.
let positionedBlocked = false;
// Candidates (by index) whose text the fit erased at the configured size.
const positionedFitFailed: boolean[] = [];
// Glyph budget of a never-drop label's last resort: its container, at least one line tall at its floor size.
const keptLineContainer = { width: 0, height: 0 };

/**
 * Cascades over {@link PointLabelDatum.positionedCandidates} in order, returning the first candidate
 * that holds the whole text, fits its own `region` (or the shared `bounds`) and clears every obstacle.
 * Runs only the generic containment/obstacle/flush/least-overflow logic — the series pre-computed each
 * candidate's geometry, so no placement maths happens here beyond resizing a candidate's box around
 * text it had to truncate. A truncated-but-fitting candidate is remembered and the cascade continues, so
 * the least-truncated one wins. When no candidate places cleanly at the configured size, the label shrinks
 * towards its minimum font size on its own anchor before falling back: a {@link PointLabelDatum.neverDrop}
 * datum keeps the least buried candidate, then the least region-overflowing one, and any other is dropped.
 */
function placeFromPositionedCandidates(
    d: PointLabelDatum,
    avoid: LabelAvoidance | undefined,
    threshold: number,
    index: number,
    bounds: BoxBounds,
    resolveCandidate: PositionedCandidateResolver | undefined
): PlacedLabel | undefined {
    candidateAvoid = avoid;
    candidateThreshold = threshold;
    // No compass placement and no own marker on this path (bars): the own-marker gate in
    // obstacleOverlapsCandidate must stay inert, so no obstacle centre can match.
    candidatePlacement = undefined;
    candidateOwnMarkerCx = Number.NaN;
    candidateOwnMarkerCy = Number.NaN;
    candidateOwnMarkerR = -1;
    candidateContainSlack = -containmentThreshold(threshold);
    candidateOwnBox = d.ownBox;
    candidateLabelGroup = d.labelGroup;
    candidateEntityIndex = d.entityIndex;
    candidateStackId = d.stackId;
    candidateOwnShapeResolved = false;
    candidateYields = d.yields === true;

    const { fit } = d;
    // Measured once here rather than per candidate: every candidate refits the same source text. A
    // candidate carrying its own styled font re-measures under it instead (see `styledFitSource`).
    positionedFitSource = fit == null ? undefined : measureLabelText(fit.text, fit.font);
    resetStyledSource();
    positionedDatum = d;
    positionedIndex = index;
    candidateLargestFontSize = 0;
    positionedBounds = bounds;
    positionedResolve = resolveCandidate;
    positionedBlocked = false;
    positionedFitFailed.length = 0;

    const placed = positionedCandidatesPass();
    if (placed != null) return placed;

    if (positionedBlocked) {
        const shrunk = shrinkToClear(d, positionedCandidatesPass);
        if (shrunk != null) return shrunk;
    }

    return placeBestChoice(index, d);
}

/** One pass of {@link placeFromPositionedCandidates}; a trial records nothing except at a kept label's floor. */
function positionedCandidatesPass(): PlacedLabel | undefined {
    const d = positionedDatum!;
    const candidates = d.positionedCandidates!;
    const { fit } = d;
    const threshold = candidateThreshold;
    const inflate = Math.max(threshold, 0);
    const containThreshold = containmentThreshold(threshold);
    const trial = candidateTrialFontSize != null;
    const recordBest = !trial || floorRecordsKept;
    for (let ci = 0, ln = candidates.length; ci < ln; ci++) {
        // The configured-size fit also tried the floor, which no trial goes below, so a candidate it erased fits
        // at no trial size: a fit only improves as the font shrinks. Plain text only (see where this is set).
        if (trial && positionedFitFailed[ci] === true) continue;
        // Resolved here rather than when the list was built: the styler runs for the candidates the
        // cascade reaches and no others, so a fallback the label never needed never invokes it.
        const c = resolvePositionedAt(d, ci);
        // A candidate the styler disabled is skipped, so a label disabled at every candidate is dropped.
        if (c.hidden === true) continue;
        candidateAnchorAlign = c.lines?.align ?? c.fitTo?.anchor.textAlign;
        if (trial && (fit == null || c.fitTo == null)) continue;
        const rawRegion = c.region ?? positionedBounds;
        const region = deflateRegion(deflatedRegionBox, rawRegion, containThreshold);
        let { text } = d.label;
        let { width, height } = c.size ?? d.label;
        let dropped = 0;
        let shrink = 0;
        candidateFontSize = undefined;
        candidateLabelFont = undefined;
        candidateBox.x = c.box.x;
        candidateBox.y = c.box.y;
        candidateBox.width = c.box.width;
        candidateBox.height = c.box.height;
        candidateStack = undefined;
        const outline = fit == null ? undefined : c.fitTo?.outline;
        candidateOutline = outline == null ? undefined : aimCandidateFrame(c, outline);
        candidateOutlineInset = containThreshold + (c.fitTo?.inset ?? 0);
        // Set before any fit, as a spot search tests a turned candidate by its rotated rect.
        candidateOriented = collidesByRotatedRect(c, c.rotation);
        let overflowing = false;
        let placedDX = 0;
        let placedDY = 0;
        let atSpot = false;
        if (d.stack != null && fit != null && c.fitTo != null) {
            // A stack steps through its own sizes, so a trial size has nothing to add.
            if (trial || !fitStackWhereDrawn(d.stack, c, fit.font, spillContainer(c.fitTo.container, threshold)))
                continue;
            ({ text, dropped, shrink } = fittedLabel);
            overflowing = candidateStack!.overflows;
            ({ width, height } = candidateLabel);
            placedDX = resizeShift.x;
            placedDY = resizeShift.y;
        } else if (fit != null && c.fitTo != null) {
            const font = candidateFontAt(c.fitTo.font ?? fit.font);
            const source = c.fitTo.font == null && !trial ? positionedFitSource : styledFitSource(fit, font);
            if (fitPositionedCandidate(d, fit, c.fitTo, font, source, threshold)) {
                ({ text, dropped, shrink } = fittedLabel);
                writeCandidateLabel(c.fitTo.padding, c.fitTo.boxed, font);
                ({ width, height } = candidateLabel);
                resizeCandidateBox(c, width, height);
                placedDX = resizeShift.x;
                placedDY = resizeShift.y;
            } else if (
                candidateOutline != null &&
                ((c.fitTo.anchored !== true && seekOutline(d, c, fit, region, inflate, threshold, Infinity)) ||
                    (!trial && placeInRoom(c, fit, region, inflate)))
            ) {
                atSpot = true;
            } else {
                // Segments are not recorded: a segment with its own `minimumFontSize` is held at that size by the
                // configured-size fit, but a trial fits it at the trial size, which can be smaller than anything
                // that fit tried, so an erasure there does not carry over to the trials.
                if (!trial && !isArray(fit.text) && candidateOutline == null) positionedFitFailed[ci] = true;
                continue;
            }
        } else {
            measureCandidateLines(c.lines?.text ?? text, c.lines?.font ?? c.fitTo?.font, undefined, c.fitTo?.boxed);
        }
        // Region-bound candidates are slid flush inside their region; a collision-only region is not
        // flushed, so an overflowing box is left to fail containment below.
        flushCandidateBox(rawRegion, c.region != null && c.flushToRegion !== false);
        let { x, y } = candidateBox;
        const { width: cw, height: ch } = candidateBox;
        let offsetX = flushOffset.x + placedDX;
        let offsetY = flushOffset.y + placedDY;
        inflateBoxInto(queryBox, candidateBox, inflate);
        const rotation = c.rotation ?? 0;
        setCandidateLineRotation(rotation);
        candidateOriented = collidesByRotatedRect(c, rotation);
        if (candidateOriented) {
            const grow = 2 * threshold;
            writeOrientedRect(candidateRect, x + cw / 2, y + ch / 2, width + grow, height + grow, rotation);
        }
        const inRegion = c.unbounded === true || boxContains(region, x, y, cw, ch);
        const inOutline = candidateOutline == null || outlineHoldsCandidate(width, height);
        const contained = inRegion && inOutline;
        // An overflowing stack ranks with the overflowing candidates, below any that fit truncated.
        const placeable = contained && !overflowing;
        let clear = placeable && !queryObstacles(queryBox, obstacleOverlapsCandidate);
        if (ci === 0 && labelTracksBaseline && !trial) recordTradeBaseline(placeable && !clear);
        if (placeable && !clear && nudgeCandidate(c.slideAxis, region, inflate)) {
            clear = true;
            offsetX += candidateBox.x - x;
            offsetY += candidateBox.y - y;
            ({ x, y } = candidateBox);
        }
        // Text the item cut short, or a box it does not hold or that collides, moves to a clear spot in it.
        if (
            !atSpot &&
            candidateOutline != null &&
            candidateStack == null &&
            c.fitTo?.anchored !== true &&
            (dropped > 0 || !placeable || !clear) &&
            seekOutline(d, c, fit!, region, inflate, threshold, placeable && clear ? dropped : Infinity)
        ) {
            atSpot = true;
        }
        // A block its item holds nowhere centred takes the whole room round the anchor: preserved text kept whole
        // overflows the item there, as text overflowing a bar does, and other text must fit inside it.
        if (
            !atSpot &&
            !trial &&
            candidateOutline != null &&
            candidateStack == null &&
            inRegion &&
            (fit!.policy.overflowStrategy == null ? dropped === 0 && !inOutline : !placeable) &&
            placeInRoom(c, fit!, region, inflate)
        ) {
            atSpot = true;
        }
        if (atSpot) {
            ({ text, dropped, shrink } = fittedLabel);
            ({ width, height } = candidateLabel);
            ({ x, y } = candidateBox);
            offsetX = spotOffset.x;
            offsetY = spotOffset.y;
            clear = true;
        }
        if (clear) {
            if (dropped === 0) {
                candidateOriented = false;
                candidateOutline = undefined;
                return {
                    index: positionedIndex,
                    text,
                    x,
                    y,
                    width,
                    height,
                    datum: d,
                    placement: undefined,
                    rotation: c.rotation,
                    offsetX,
                    offsetY,
                    candidate: c,
                    fontSize: candidateFontSize,
                    stack: candidateStack,
                    lines: candidateLinesSnapshot(),
                };
            }
            if (recordBest) {
                recordBestChoice(
                    TIER_FIT,
                    c.rankByDroppedText === true ? dropped : dropped + shrink,
                    text,
                    width,
                    height,
                    rotation,
                    offsetX,
                    offsetY,
                    undefined,
                    c
                );
            }
            continue;
        }
        positionedBlocked = true;
        if (!recordBest) continue;
        if (d.neverDrop === true) {
            // An unbounded candidate is not held to its region, so leaving it costs nothing.
            const overflow = c.unbounded === true ? 0 : regionOverflow(region, x, y, cw, ch);
            const clipped = c.visibleRegion == null ? 0 : regionOverflow(c.visibleRegion, x, y, cw, ch);
            let tier = clipped > 0 ? TIER_CLIPPED : TIER_OVERFLOWING;
            let score = clipped > 0 ? clipped : overflow;
            // Ranking colliding candidates by how buried they are only matters when there is one to choose.
            if (overflow === 0 && clipped === 0 && ln > 1) {
                candidateWorstOverlap = 0;
                queryObstacles(queryBox, worstObstacleOverlap);
                tier = TIER_COLLIDING;
                score = candidateWorstOverlap;
            }
            recordBestChoice(tier, score, text, width, height, rotation, offsetX, offsetY, undefined, c);
        }
        // Ungated on containment, unlike the compass path: `measureShrinkReduction` seeds the region's own
        // overflow here, so a candidate carrying more text than its region holds is still recoverable.
        if (!trial && shrinkPositionedCandidate(d, c, positionedFitSource, rawRegion, region, inflate)) {
            recordShrunkChoice(rotation, undefined, c);
        }
    }
    candidateOriented = false;
    candidateOutline = undefined;
    return undefined;
}

// Shift towards the min edge (negative) and towards the max edge (positive) that clears every obstacle hit.
let nudgeBefore = 0;
let nudgeAfter = 0;
let nudgeAlongY = false;

function measureNudge(o: LabelObstacle): void {
    if (!obstacleOverlapsCandidate(o)) return;
    const { x, y, width, height } = obstacleTestBox(o)!;
    writeObstacleSpans(o, x, y, x + width, y + height);
    if (nudgeAlongY) {
        nudgeBefore = Math.min(nudgeBefore, obstacleSpanY.min - (y + height));
        nudgeAfter = Math.max(nudgeAfter, obstacleSpanY.max - y);
    } else {
        nudgeBefore = Math.min(nudgeBefore, obstacleSpanX.min - (x + width));
        nudgeAfter = Math.max(nudgeAfter, obstacleSpanX.max - x);
    }
}

/**
 * Moves a contained but colliding candidate up to {@link MAX_NUDGE} along `axis`, the smaller shift first.
 * `false` leaves {@link candidateBox} and {@link queryBox} as they were.
 */
function nudgeCandidate(axis: 'x' | 'y' | undefined, region: BoxBounds, inflate: number): boolean {
    if (axis == null) return false;
    nudgeAlongY = axis === 'y';
    nudgeBefore = 0;
    nudgeAfter = 0;
    queryObstaclesDistinct(queryBox, measureNudge);
    return -nudgeBefore <= nudgeAfter
        ? tryNudge(nudgeBefore, region, inflate) || tryNudge(nudgeAfter, region, inflate)
        : tryNudge(nudgeAfter, region, inflate) || tryNudge(nudgeBefore, region, inflate);
}

function tryNudge(shift: number, region: BoxBounds, inflate: number): boolean {
    if (shift === 0 || Math.abs(shift) > MAX_NUDGE) return false;
    const { x, y } = candidateBox;
    if (nudgeAlongY) {
        candidateBox.y = y + shift;
    } else {
        candidateBox.x = x + shift;
    }
    if (shrunkCandidateIsClear(region, inflate)) return true;
    candidateBox.x = x;
    candidateBox.y = y;
    inflateBoxInto(queryBox, candidateBox, inflate);
    return false;
}

interface TrialFit {
    fontSize: number;
    fontStyle: FontOptions['fontStyle'];
    fontWeight: FontOptions['fontWeight'];
    fontFamily: FontOptions['fontFamily'];
    lineHeight: number | undefined;
    hasContainer: boolean;
    containerWidth: number;
    containerHeight: number;
    ownShape: boolean;
    fitted: boolean;
    text: NormalisedTextOrSegments;
    width: number;
    height: number;
    dropped: number;
    shrink: number;
    sizedTo: number | undefined;
    maxWidth: number;
    maxHeight: number;
}

// Fits at the current trial size, so candidates sharing a fit target are fitted once. Keyed by font, container
// and shape: the datum, fit policy and threshold are fixed within a ladder, and a trial's source measurement is
// `styledFitSource(fit, font)`, which the font already determines.
const trialFits: TrialFit[] = [];
let trialFitCount = 0;

/** Empties the cache, dropping every pooled entry's reference to the ladder's text and shape. */
function releaseTrialFits() {
    for (const t of trialFits) {
        t.text = '';
    }
    trialFitCount = 0;
}

function newTrialFit(): TrialFit {
    return {
        fontSize: 0,
        fontStyle: undefined,
        fontWeight: undefined,
        fontFamily: undefined,
        lineHeight: undefined,
        hasContainer: false,
        containerWidth: 0,
        containerHeight: 0,
        ownShape: true,
        fitted: false,
        text: '',
        width: 0,
        height: 0,
        dropped: 0,
        shrink: 0,
        sizedTo: undefined,
        maxWidth: Infinity,
        maxHeight: Infinity,
    };
}

function findTrialFit(font: FontOptions, fitTo: CandidateFitTarget): TrialFit | undefined {
    const { container } = fitTo;
    const ownShape = fitTo.ownShape !== false;
    for (let i = 0; i < trialFitCount; i++) {
        const t = trialFits[i];
        if (
            t.fontSize === font.fontSize &&
            t.fontFamily === font.fontFamily &&
            t.fontWeight === font.fontWeight &&
            t.fontStyle === font.fontStyle &&
            t.lineHeight === font.lineHeight &&
            t.hasContainer === (container != null) &&
            t.containerWidth === (container?.width ?? 0) &&
            t.containerHeight === (container?.height ?? 0) &&
            t.ownShape === ownShape
        ) {
            return t;
        }
    }
    return undefined;
}

function storeTrialFit(font: FontOptions, fitTo: CandidateFitTarget, fitted: boolean) {
    const { container } = fitTo;
    let t = trialFits[trialFitCount++];
    if (t == null) {
        t = newTrialFit();
        trialFits.push(t);
    }
    t.fontSize = font.fontSize;
    t.fontStyle = font.fontStyle;
    t.fontWeight = font.fontWeight;
    t.fontFamily = font.fontFamily;
    t.lineHeight = font.lineHeight;
    t.hasContainer = container != null;
    t.containerWidth = container?.width ?? 0;
    t.containerHeight = container?.height ?? 0;
    t.ownShape = fitTo.ownShape !== false;
    t.fitted = fitted;
    t.text = fittedLabel.text;
    t.width = fittedLabel.width;
    t.height = fittedLabel.height;
    t.dropped = fittedLabel.dropped;
    t.shrink = fittedLabel.shrink;
    t.sizedTo = fittedLabel.fontSize;
    t.maxWidth = fittedLabel.maxWidth;
    t.maxHeight = fittedLabel.maxHeight;
}

// Where the block sits against its anchor in the room {@link candidateShape} last offered.
let candidateAlign: RegionAlign = 'center';

/** Where a block hangs off its anchor, read from the baseline the anchor draws it on. */
function regionAlignOf(textBaseline: CanvasTextBaseline): RegionAlign {
    if (textBaseline === 'top' || textBaseline === 'hanging') return 'start';
    if (textBaseline === 'bottom' || textBaseline === 'alphabetic') return 'end';
    return 'center';
}

/** The room a candidate's text is fitted to: its item's, about the anchor, aligned as {@link candidateAlign} says. */
function candidateShape(fitTo: CandidateFitTarget): FitRegion | undefined {
    const { anchor, padding } = fitTo;
    const outline = fitTo.outline == null ? undefined : candidateOutline;
    candidateAlign = 'center';
    if (outline == null) return undefined;
    const padX = Math.max(padding.left, padding.right);
    const padY = Math.max(padding.top, padding.bottom);
    if (outlineFitAt == null) {
        candidateAlign = regionAlignOf(anchor.textBaseline);
        const centred = candidateAlign === 'center';
        const symmetric = fitTo.anchored === true;
        return outlineRegion.set(
            outline,
            anchor.x,
            anchor.y,
            padX,
            padY,
            candidateOutlineInset,
            centred,
            Infinity,
            symmetric
        );
    }
    const { x, y } = outlineFitAt;
    return outlineRegion.set(outline, x, y, padX, padY, candidateOutlineInset, true, outlineFitReach);
}

/** Fits into {@link fittedLabel}; `false` when nothing is left to draw, after a never-drop label's floor fallback. */
function fitPositionedCandidate(
    d: PointLabelDatum,
    fit: LabelFitDescriptor,
    fitTo: CandidateFitTarget,
    font: FontOptions,
    source: { width: number; height: number } | undefined,
    threshold: number
): boolean {
    // An outline's room depends on the anchor, which the trial cache does not key on.
    if (candidateTrialFontSize == null || fitTo.outline != null) {
        return fitPositionedCandidateAt(d, fit, fitTo, font, source, threshold);
    }
    const hit = findTrialFit(font, fitTo);
    if (hit == null) {
        const fitted = fitPositionedCandidateAt(d, fit, fitTo, font, source, threshold);
        storeTrialFit(font, fitTo, fitted);
        return fitted;
    }
    fittedLabel.text = hit.text;
    fittedLabel.width = hit.width;
    fittedLabel.height = hit.height;
    fittedLabel.dropped = hit.dropped;
    fittedLabel.shrink = hit.shrink;
    fittedLabel.fontSize = hit.sizedTo;
    fittedLabel.maxWidth = hit.maxWidth;
    fittedLabel.maxHeight = hit.maxHeight;
    return hit.fitted;
}

function fitPositionedCandidateAt(
    d: PointLabelDatum,
    fit: LabelFitDescriptor,
    fitTo: CandidateFitTarget,
    font: FontOptions,
    source: { width: number; height: number } | undefined,
    threshold: number
): boolean {
    const fontSearch = candidateTrialFontSize == null;
    const container = fitTo.ownShape === false ? fitTo.container : spillContainer(fitTo.container, threshold);
    const shape = candidateShape(fitTo);
    const fitted = fitLabelToCandidate(fit, font, source, container, fontSearch, shape, candidateAlign);
    if (fitted && (d.neverDrop !== true || hasRealChars(fittedLabel.text))) return true;
    if (d.neverDrop !== true || !fontSearch || fitTo.container == null) return false;
    const floor = resolveMinimumFontSize(fit.policy.minimumFontSize, font.fontSize);
    const floorFont = fontWithSize(font, floor);
    keptLineContainer.width = fitTo.container.width;
    keptLineContainer.height = Math.max(fitTo.container.height, drawnLineHeight(floorFont));
    // Every segment at its own floor too, so no part of the label grows back as its container shrinks.
    const floorFit = { ...fit, text: labelTextAtShrinkRatio(fit.text, fit.policy.minimumFontSize, font, 0).text };
    // Too narrow for even one character: overflow by the least a truncated label can show.
    if (!fitKeptAtFloor(floorFit, floorFont)) {
        keptLineContainer.width = Math.max(keptLineContainer.width, leadCharacterWidth(floorFit.text, floorFont));
        if (
            !fitKeptAtFloor(floorFit, floorFont) &&
            !fitLabelToCandidate(floorFit, floorFont, undefined, undefined, false)
        ) {
            return false;
        }
    }
    if (floor < font.fontSize) {
        fittedLabel.fontSize = floor;
    }
    return true;
}

function fitKeptAtFloor(fit: LabelFitDescriptor, floorFont: FontOptions): boolean {
    return fitLabelToCandidate(fit, floorFont, undefined, keptLineContainer, false) && hasRealChars(fittedLabel.text);
}

/** Width of the text's first character drawn with an ellipsis, in the font that character is drawn in. */
export function leadCharacterWidth(text: NormalisedTextOrSegments, font: FontOptions): number {
    if (!isArray(text)) {
        const lead = leadCharacter(toTextString(text));
        return lead == null ? 0 : measureLabelText(appendEllipsis(lead), font).width;
    }
    for (const segment of text) {
        if (segment.type === 'image') continue;
        const lead = leadCharacter(toTextString(segment.text));
        if (lead != null) return measureLabelText([{ ...segment, text: appendEllipsis(lead) }], font).width;
    }
    return 0;
}

function leadCharacter(text: string): string | undefined {
    return graphemeSegments(text.trimStart())[0];
}

/** Fits a stack into {@link candidateStack} and {@link candidateLabel}, within the room the obstacles leave. */
function fitShrunkStack(
    stack: LabelStack,
    fitTo: CandidateFitTarget,
    font: FontOptions,
    width: number,
    height: number
): boolean {
    const container = spillContainer(fitTo.container, candidateThreshold);
    if (container == null) return false;
    // As for a single label, only the reduced axis is bound to what the stack occupies now.
    shrunkContainer.width = reduceAxis(container.width, candidateLabel.glyphWidth, width);
    shrunkContainer.height = reduceAxis(container.height, candidateLabel.glyphHeight, height);
    // An overrunning stack is no answer to its obstacles.
    if (!fitStackToCandidate(stack, fitTo, shrunkContainer) || candidateStack!.overflows) return false;
    writeCandidateLabel(fitTo.padding, fitTo.boxed, font);
    return true;
}

// How many times a re-aimed stack is refitted, before it is left to the containment test.
const STACK_REFITS = 3;
const stackFitAt: Point = { x: 0, y: 0 };
const stackRowSpan: [number, number] = [0, 0];

/**
 * Fits a stack into {@link candidateStack}, {@link candidateLabel} and {@link candidateBox}. A stack its candidate
 * re-aims at the size it fits is refitted across the middle of the room its rows have, then where it is drawn,
 * until its outline holds it there.
 */
function fitStackWhereDrawn(
    stack: LabelStack,
    c: PositionedLabelCandidate,
    font: FontOptions,
    container: { width: number; height: number } | undefined
): boolean {
    const fitTo = c.fitTo!;
    const refit = fitTo.centreFor != null && candidateOutline != null;
    stackFitAt.x = fitTo.anchor.x;
    stackFitAt.y = fitTo.anchor.y;
    let fitted = false;
    for (let pass = 0; ; pass++) {
        fitted = fitStackToCandidate(stack, fitTo, container);
        if (!fitted) break;
        writeCandidateLabel(fitTo.padding, fitTo.boxed, font);
        const { width, height } = candidateLabel;
        if (refit && pass < STACK_REFITS && !candidateStack!.overflows) {
            const { y } = stackFitAt;
            const found = candidateOutline!.spanAcross(y - height / 2, y + height / 2, stackFitAt.x, 0, stackRowSpan);
            const middle = (stackRowSpan[0] + stackRowSpan[1]) / 2;
            if (found && Math.abs(middle - stackFitAt.x) > 0.5) {
                stackFitAt.x = middle;
                outlineFitAt = stackFitAt;
                continue;
            }
        }
        resizeCandidateBox(c, width, height);
        if (!refit || candidateStack!.overflows || pass >= STACK_REFITS) break;
        if (outlineHoldsCandidate(width, height)) break;
        // `outlineHoldsCandidate` left the drawn box in the candidate's frame.
        stackFitAt.x = frameBox.x + width / 2;
        stackFitAt.y = frameBox.y + height / 2;
        outlineFitAt = stackFitAt;
    }
    outlineFitAt = undefined;
    return fitted;
}

/** Fits a stack into {@link candidateStack}. */
function fitStackToCandidate(
    stack: LabelStack,
    fitTo: CandidateFitTarget,
    container: { width: number; height: number } | undefined
): boolean {
    const shape = candidateShape(fitTo);
    const fitted = fitLabelStack(stack, container, shape, candidateAlign);
    if (fitted == null) return false;
    const first = fitted.blocks.find((block) => block != null);
    candidateStack = fitted;
    fittedLabel.text = first?.text ?? '';
    fittedLabel.width = fitted.width;
    fittedLabel.height = fitted.height;
    fittedLabel.dropped = fitted.dropped;
    fittedLabel.shrink = fitted.shrink;
    fittedLabel.fontSize = first?.fontSize;
    fittedLabel.maxWidth = fitTo.container?.width ?? Infinity;
    fittedLabel.maxHeight = fitTo.container?.height ?? Infinity;
    return true;
}

// A point the candidate is fitted at in place of its anchor, carrying the anchor's alignment.
const placedFitAnchor: { x: number; y: number; textAlign: CanvasTextAlign; textBaseline: CanvasTextBaseline } = {
    x: 0,
    y: 0,
    textAlign: 'center',
    textBaseline: 'middle',
};

// Where the outline candidate's whole text moved to, from where its anchor would put it.
const spotOffset: Point = { x: 0, y: 0 };
// The candidate's box before a spot search, restored when no spot is found.
const unsoughtBox: BoxBounds = { x: 0, y: 0, width: 0, height: 0 };
let spotRegion: BoxBounds = releasedRegion;
let spotUnbounded = false;
let spotInflate = 0;
let spotWidth = 0;
let spotHeight = 0;

// Where an outline candidate is fitted in place of its anchor, while a spot search tries it there.
let outlineFitAt: Point | undefined;
// How far above and below that spot its room reaches, so the text is wrapped to the room the spot was chosen for.
let outlineFitReach = Infinity;
let bestOutlineReach = Infinity;
const outlineFitPoint: Point = { x: 0, y: 0 };
const bestOutlineFit: Point = { x: 0, y: 0 };
const roomAt: Point = { x: 0, y: 0 };
let outlineFitDatum: PointLabelDatum | undefined;
let outlineFitCandidate: PositionedLabelCandidate | undefined;
let outlineFitDescriptor: LabelFitDescriptor | undefined;
let outlineFitFont: FontOptions | undefined;
let outlineFitSource: { width: number; height: number } | undefined;
let outlineFitThreshold = 0;
let outlineFitBest = Infinity;

/**
 * Moves an outline candidate to a clear spot in its item: its whole text on one line where that fits, else the
 * spot whose fit loses fewer than `beat` characters, nearest the anchor among equals. Writes {@link candidateBox},
 * {@link candidateLabel}, {@link fittedLabel} and {@link spotOffset}; `false` leaves the box as it was.
 */
function seekOutline(
    d: PointLabelDatum,
    c: PositionedLabelCandidate,
    fit: LabelFitDescriptor,
    region: BoxBounds,
    inflate: number,
    threshold: number,
    beat: number
): boolean {
    return seekOutlineSpot(c, fit, region, inflate) || seekOutlineFit(d, c, fit, region, inflate, threshold, beat);
}

/** Re-fits the wrapped block at spots across its item, keeping the clear one that loses the least text. */
function seekOutlineFit(
    d: PointLabelDatum,
    c: PositionedLabelCandidate,
    fit: LabelFitDescriptor,
    region: BoxBounds,
    inflate: number,
    threshold: number,
    beat: number
): boolean {
    const fitTo = c.fitTo!;
    const font = candidateFontAt(fitTo.font ?? fit.font);
    const source =
        fitTo.font == null && candidateTrialFontSize == null ? positionedFitSource : styledFitSource(fit, font);
    keepUnsoughtBox();
    spotRegion = region;
    spotUnbounded = c.unbounded === true;
    spotInflate = inflate;
    outlineFitDatum = d;
    outlineFitCandidate = c;
    outlineFitDescriptor = fit;
    outlineFitFont = font;
    outlineFitSource = source;
    outlineFitThreshold = threshold;
    outlineFitBest = beat;
    const { anchor, padding } = fitTo;
    const lineHeight = drawnLineHeight(font);
    const inset = candidateOutlineInset;
    // Each band's middle, nearest the anchor, then the widest room for each block height, for text a band loses.
    if (!forEachOutlinePoint(candidateOutline!, lineHeight, anchor.x, anchor.y, inset, visitOutlineFit)) {
        const padY = Math.max(padding.top, padding.bottom);
        forEachOutlineBlock(candidateOutline!, lineHeight, padY, anchor.x, anchor.y, inset, visitOutlineFit);
    }
    const found = outlineFitBest < beat;
    // Each spot tried overwrites the fit, so the best is fitted again.
    if (found) {
        outlineFitAt = bestOutlineFit;
        outlineFitReach = bestOutlineReach;
        fitPositionedCandidateAt(d, fit, fitTo, font, source, threshold);
        outlineFitAt = undefined;
        outlineFitReach = Infinity;
        writeCandidateLabel(fitTo.padding, fitTo.boxed, font);
        const at = frameToWorld(bestOutlineFit.x, bestOutlineFit.y);
        resizeCandidateBox(c, candidateLabel.width, candidateLabel.height, at);
        spotOffset.x = at.x - anchor.x;
        spotOffset.y = at.y - anchor.y;
    } else {
        restoreUnsoughtBox();
    }
    inflateBoxInto(queryBox, candidateBox, inflate);
    spotRegion = releasedRegion;
    outlineFitDatum = undefined;
    outlineFitCandidate = undefined;
    outlineFitDescriptor = undefined;
    outlineFitFont = undefined;
    outlineFitSource = undefined;
    return found;
}

function visitOutlineFit(x: number, y: number, reach = Infinity): boolean {
    const c = outlineFitCandidate!;
    const fitTo = c.fitTo!;
    outlineFitPoint.x = x;
    outlineFitPoint.y = y;
    outlineFitAt = outlineFitPoint;
    outlineFitReach = reach;
    const fitted = fitPositionedCandidateAt(
        outlineFitDatum!,
        outlineFitDescriptor!,
        fitTo,
        outlineFitFont!,
        outlineFitSource,
        outlineFitThreshold
    );
    outlineFitAt = undefined;
    outlineFitReach = Infinity;
    if (!fitted || fittedLabel.dropped >= outlineFitBest) return false;
    writeCandidateLabel(fitTo.padding, fitTo.boxed, outlineFitFont!);
    resizeCandidateBox(c, candidateLabel.width, candidateLabel.height, frameToWorld(x, y));
    if (!candidateClearAt(c, spotRegion, spotUnbounded, spotInflate)) return false;
    outlineFitBest = fittedLabel.dropped;
    bestOutlineFit.x = x;
    bestOutlineFit.y = y;
    bestOutlineReach = reach;
    return outlineFitBest === 0;
}

/** Whether {@link candidateBox} lies in `region` and its item, clear of every obstacle; writes {@link queryBox}. */
function candidateClearAt(
    c: PositionedLabelCandidate,
    region: BoxBounds,
    unbounded: boolean,
    inflate: number
): boolean {
    const { x, y, width, height } = candidateBox;
    if (!unbounded && !boxContains(region, x, y, width, height)) return false;
    if (candidateOutline != null && !outlineHoldsCandidate(candidateLabel.width, candidateLabel.height)) return false;
    syncCandidateRect(c, candidateLabel.width, candidateLabel.height);
    inflateBoxInto(queryBox, candidateBox, inflate);
    return !queryObstacles(queryBox, obstacleOverlapsCandidate);
}

const ROOM_PLACEMENTS: readonly OverflowPlacement[] = ['hang', 'centre'];
const ANCHORED_ROOM_PLACEMENTS: readonly OverflowPlacement[] = ['centre'];
// The label's policy held to the room round its anchor, refilled per call.
const roomFit: {
    maxWidth?: number;
    maxHeight?: number;
    wrapping?: TextWrap;
    overflowStrategy?: OverflowStrategy;
    minimumFontSize?: number;
    region?: FitRegion;
    regionAlign?: RegionAlign;
    boxed?: boolean;
    clipLineBreaks?: boolean;
    hideOverflowingEllipsis?: boolean;
    rotated?: TurnedBounds;
} = {};

function fillRoomFit(policy: LabelFit, region: FitRegion | undefined) {
    roomFit.maxWidth = policy.maxWidth;
    roomFit.maxHeight = policy.maxHeight;
    roomFit.wrapping = policy.wrapping;
    roomFit.overflowStrategy = policy.overflowStrategy;
    roomFit.minimumFontSize = policy.minimumFontSize;
    roomFit.region = region;
    roomFit.regionAlign = policy.regionAlign;
    roomFit.boxed = policy.boxed;
    roomFit.clipLineBreaks = policy.clipLineBreaks;
    roomFit.hideOverflowingEllipsis = policy.hideOverflowingEllipsis;
    roomFit.rotated = policy.rotated;
}

/**
 * Lays out the block in the room its item has round the anchor, hung from the top, else centred; an anchored block is
 * only centred. Preserved text may overflow the item, other text must not. `false` leaves the box as it was.
 */
function placeInRoom(
    c: PositionedLabelCandidate,
    fit: LabelFitDescriptor,
    region: BoxBounds,
    inflate: number
): boolean {
    const fitTo = c.fitTo!;
    const { anchor, padding } = fitTo;
    const font = fitTo.font ?? fit.font;
    const padX = Math.max(padding.left, padding.right);
    const padY = Math.max(padding.top, padding.bottom);
    const anchored = fitTo.anchored === true;
    const room = outlineRegion.set(
        candidateOutline!,
        anchor.x,
        anchor.y,
        padX,
        padY,
        candidateOutlineInset,
        anchored,
        Infinity,
        anchored
    );
    fillRoomFit(fit.policy, room);
    const overflows = fit.policy.overflowStrategy == null;
    const outline = candidateOutline;
    keepUnsoughtBox();
    for (const placement of anchored ? ANCHORED_ROOM_PLACEMENTS : ROOM_PLACEMENTS) {
        const placed = fitLabelTextToRegionAutoSize(fit.text, roomFit, font, true, placement);
        if (!showsContent(placed.text)) continue;
        const sized = sizedCandidateFont(font, placed.fontSize);
        const size = measureLabelText(placed.text, sized);
        fittedLabel.text = placed.text;
        fittedLabel.width = size.width;
        fittedLabel.height = size.height;
        fittedLabel.dropped = Math.max(0, textLength(fit.text) - textLength(placed.text));
        fittedLabel.shrink = shrinkRatio(size, positionedFitSource ?? measureLabelText(fit.text, fit.font));
        fittedLabel.fontSize = placed.fontSize;
        fittedLabel.maxWidth = Infinity;
        fittedLabel.maxHeight = Infinity;
        writeCandidateLabel(padding, fitTo.boxed, sized);
        const at = frameToWorld(anchor.x + placed.offsetX, anchor.y + placed.offsetY);
        roomAt.x = at.x;
        roomAt.y = at.y;
        resizeCandidateBox(c, candidateLabel.width, candidateLabel.height, roomAt);
        spotOffset.x = roomAt.x - anchor.x;
        spotOffset.y = roomAt.y - anchor.y;
        if (overflows) candidateOutline = undefined;
        const clear = candidateClearAt(c, region, c.unbounded === true, inflate);
        candidateOutline = outline;
        if (clear) {
            fillRoomFit(releasedPolicy, undefined);
            return true;
        }
    }
    fillRoomFit(releasedPolicy, undefined);
    restoreUnsoughtBox();
    inflateBoxInto(queryBox, candidateBox, inflate);
    return false;
}

function keepUnsoughtBox() {
    unsoughtBox.x = candidateBox.x;
    unsoughtBox.y = candidateBox.y;
    unsoughtBox.width = candidateBox.width;
    unsoughtBox.height = candidateBox.height;
}

function restoreUnsoughtBox() {
    candidateBox.x = unsoughtBox.x;
    candidateBox.y = unsoughtBox.y;
    candidateBox.width = unsoughtBox.width;
    candidateBox.height = unsoughtBox.height;
}

/**
 * Moves the candidate's whole text to the clear spot in its item nearest where the anchor puts it, writing
 * {@link candidateBox}, {@link candidateLabel} and {@link spotOffset}. `false` leaves the box as it was.
 */
function seekOutlineSpot(
    c: PositionedLabelCandidate,
    fit: LabelFitDescriptor,
    region: BoxBounds,
    inflate: number
): boolean {
    const fitTo = c.fitTo!;
    const font = candidateFontAt(fitTo.font ?? fit.font);
    const unstyled = fitTo.font == null && candidateTrialFontSize == null && positionedFitSource != null;
    const source = unstyled ? positionedFitSource! : styledFitSource(fit, font);
    const { maxWidth = Infinity, maxHeight = Infinity } = fit.policy;
    if (source.width > maxWidth || source.height > maxHeight) return false;
    const width = source.width + boxWidthOf(fitTo.padding);
    const height = source.height + boxHeightOf(fitTo.padding);
    writeLabelBoxCentre(boxCentre, fitTo.anchor, width, height, fitTo.padding);
    const nearX = boxCentre.x;
    const nearY = boxCentre.y;
    unsoughtBox.x = candidateBox.x;
    unsoughtBox.y = candidateBox.y;
    unsoughtBox.width = candidateBox.width;
    unsoughtBox.height = candidateBox.height;
    spotRegion = region;
    spotUnbounded = c.unbounded === true;
    spotInflate = inflate;
    spotWidth = width;
    spotHeight = height;
    spotCandidate = c;
    const found = forEachOutlineSpot(
        candidateOutline!,
        width,
        height,
        nearX,
        nearY,
        candidateOutlineInset,
        visitOutlineSpot
    );
    spotRegion = releasedRegion;
    spotCandidate = undefined;
    if (!found) {
        candidateBox.x = unsoughtBox.x;
        candidateBox.y = unsoughtBox.y;
        candidateBox.width = unsoughtBox.width;
        candidateBox.height = unsoughtBox.height;
        inflateBoxInto(queryBox, candidateBox, inflate);
        return false;
    }
    fittedLabel.text = fit.text;
    fittedLabel.width = source.width;
    fittedLabel.height = source.height;
    fittedLabel.dropped = 0;
    fittedLabel.shrink = 0;
    fittedLabel.fontSize = undefined;
    fittedLabel.maxWidth = Infinity;
    fittedLabel.maxHeight = Infinity;
    writeCandidateLabel(fitTo.padding, fitTo.boxed, font);
    const near = frameToWorld(nearX, nearY);
    spotOffset.x = candidateBox.x + candidateBox.width / 2 - near.x;
    spotOffset.y = candidateBox.y + candidateBox.height / 2 - near.y;
    return true;
}

let spotCandidate: PositionedLabelCandidate | undefined;

function visitOutlineSpot(x: number, y: number): boolean {
    const c = spotCandidate!;
    const at = frameToWorld(x, y);
    getMinOuterRectSizeInto(rotatedSize, c.rotation ?? 0, spotWidth, spotHeight);
    const { width, height } = rotatedSize;
    candidateBox.x = at.x - width / 2;
    candidateBox.y = at.y - height / 2;
    candidateBox.width = width;
    candidateBox.height = height;
    if (!spotUnbounded && !boxContains(spotRegion, candidateBox.x, candidateBox.y, width, height)) return false;
    syncCandidateRect(c, spotWidth, spotHeight);
    inflateBoxInto(queryBox, candidateBox, spotInflate);
    return !queryObstacles(queryBox, obstacleOverlapsCandidate);
}

/**
 * Rebuilds {@link candidateBox} as the rotated footprint of a re-fitted box, recentred on its anchor, or on
 * `at` aligned as the anchor is when the candidate moved there.
 */
function resizeCandidateBox(c: PositionedLabelCandidate, boxWidth: number, boxHeight: number, at?: Point) {
    const { anchor, padding, centreFor } = c.fitTo!;
    resizeShift.x = 0;
    resizeShift.y = 0;
    if (at != null) {
        placedFitAnchor.x = at.x;
        placedFitAnchor.y = at.y;
        placedFitAnchor.textAlign = anchor.textAlign;
        placedFitAnchor.textBaseline = anchor.textBaseline;
        writeLabelBoxCentre(boxCentre, placedFitAnchor, boxWidth, boxHeight, padding);
    } else if (centreFor == null) {
        writeLabelBoxCentre(boxCentre, anchor, boxWidth, boxHeight, padding);
        if ((c.rotation ?? 0) % 180 !== 0) pinTurnedBoxCentre(c, anchor, boxWidth, boxHeight);
    } else {
        // The shift is from where the anchor alone would centre the box, so a placed label reports how far it moved.
        writeLabelBoxCentre(boxCentre, anchor, boxWidth, boxHeight, padding);
        const centre = centreFor(boxWidth, boxHeight);
        resizeShift.x = centre.x - boxCentre.x;
        resizeShift.y = centre.y - boxCentre.y;
        boxCentre.x = centre.x;
        boxCentre.y = centre.y;
    }
    getMinOuterRectSizeInto(rotatedSize, c.rotation ?? 0, boxWidth, boxHeight);
    candidateBox.x = boxCentre.x - rotatedSize.width / 2;
    candidateBox.y = boxCentre.y - rotatedSize.height / 2;
    candidateBox.width = rotatedSize.width;
    candidateBox.height = rotatedSize.height;
}

// A turned anchor's inset is taken from the configured glyph, so a refit keeps the configured box's facing edges instead.
function pinTurnedBoxCentre(
    c: PositionedLabelCandidate,
    anchor: OrientationAnchor,
    boxWidth: number,
    boxHeight: number
) {
    getMinOuterRectSizeInto(rotatedSize, c.rotation!, boxWidth, boxHeight);
    const { box } = c;
    const x = box.x + box.width / 2 - (anchorPinX(anchor) * (box.width - rotatedSize.width)) / 2;
    const y = box.y + box.height / 2 - (anchorPinY(anchor) * (box.height - rotatedSize.height)) / 2;
    resizeShift.x = x - boxCentre.x;
    resizeShift.y = y - boxCentre.y;
    boxCentre.x = x;
    boxCentre.y = y;
}

function orientationsOf(d: PointLabelDatum): AgChartLabelOrientation[] | undefined {
    return Array.isArray(d.orientation) ? d.orientation : undefined;
}

function singleOrientationOf(d: PointLabelDatum): AgChartLabelOrientation | undefined {
    return Array.isArray(d.orientation) ? undefined : d.orientation;
}

/** Slides a `size`-long span starting at `pos` flush inside `[min, min+extent]`; unchanged when it is too big to fit. */
function clampAxis(pos: number, size: number, min: number, extent: number): number {
    if (size > extent) return pos;
    const end = min + extent;
    let far = end - size;
    if (far + size > end) {
        // A step no finer than the operands' precision clears the rounding overshoot in one or two.
        const step = Math.max((Math.abs(end) + size) * Number.EPSILON, Number.MIN_VALUE);
        while (far + size > end && far > min) far -= step;
    }
    return Math.min(Math.max(pos, min), Math.max(min, far));
}

/** Total px a `w`×`h` box at `(x, y)` extends beyond `region` across all four sides; `0` when contained. */
function regionOverflow(region: BoxBounds, x: number, y: number, w: number, h: number): number {
    return (
        Math.max(0, region.x - x) +
        Math.max(0, x + w - (region.x + region.width)) +
        Math.max(0, region.y - y) +
        Math.max(0, y + h - (region.y + region.height))
    );
}

/** The `i`-th candidate: `list[i]` when a candidate list is present, else the lone `single` value. */
function candidateAt<T>(list: readonly T[] | undefined, single: T | undefined, i: number): T | undefined {
    return list ? list[i] : single;
}

/**
 * The marker inscribed rect an `inside` candidate must fit, co-centred with the candidate box (which
 * `insideOffset` already placed at that rect's centre), written into the shared {@link insideRegionBox}.
 * Returns `undefined` for directional candidates or when the datum carries no
 * {@link PointLabelDatum.insideSize}, so the caller falls back to the shared region.
 */
function insideRegionFor(
    d: PointLabelDatum,
    placement: LabelPlacement | undefined,
    x: number,
    y: number,
    boxWidth: number,
    boxHeight: number
): BoxBounds | undefined {
    const insideSize = placement === 'inside' ? insideSizeOf(d) : undefined;
    if (insideSize == null) return undefined;
    const markerSize = markerSizeOf(d);
    const inset = 2 * insideInsetOf(d);
    const rw = Math.max(0, insideSize.width * markerSize - inset);
    const rh = Math.max(0, insideSize.height * markerSize - inset);
    insideRegionBox.x = x + boxWidth / 2 - rw / 2;
    insideRegionBox.y = y + boxHeight / 2 - rh / 2;
    insideRegionBox.width = rw;
    insideRegionBox.height = rh;
    return insideRegionBox;
}

/**
 * Positions one (placement, rotation) candidate into the shared {@link candidateBox} — its top-left
 * offset and its rotated footprint as width/height.
 */
function positionCandidate(
    d: PointLabelDatum,
    placement: LabelPlacement | undefined,
    rotation: number,
    width: number,
    height: number,
    gap: number,
    spacing: number
) {
    getMinOuterRectSizeInto(rotatedSize, rotation, width, height);
    positionLabelBox(candidateBox, d, rotatedSize.width, rotatedSize.height, gap, spacing, placement);
    candidateBox.width = rotatedSize.width;
    candidateBox.height = rotatedSize.height;
    setCandidateLineRotation(rotation);
}
