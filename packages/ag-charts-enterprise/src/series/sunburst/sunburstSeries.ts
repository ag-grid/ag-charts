import {
    type AgItemShadowStyle,
    type AgItemShadowStylerParams,
    type AgSunburstHighlightState,
    type AgSunburstSeriesLabelFormatterParams,
    _ModuleSupport,
} from 'ag-charts-community';
import {
    BBox,
    CUT_ONLY_GLOW,
    type CallbackParamRules,
    type DynamicContext,
    type FitRegion,
    type FittedLabelStack,
    Group,
    type LabelStackBlock,
    type NormalisedSunburstInnerLabelOptions,
    type NormalisedSunburstSeriesOwnOptions,
    type NormalisedSunburstSeriesStyle,
    type NormalisedTextOrSegments,
    type OrientationAnchor,
    type PlacedLabel,
    type Point,
    type PointLabelDatum,
    PointerEvents,
    type PositionedLabelCandidate,
    type RequireOptional,
    SOLID_STROKE_STYLE,
    ScalableGroup,
    Sector,
    SectorGlowRing,
    Selection,
    Text,
    TransformableText,
    cycledValue,
    datumKeyReader,
    drawnLineHeight,
    findDiscreteColorBinLabel,
    fontWithSize,
    formatValue,
    insetItemSector,
    isFullSweep,
    isGradientFill,
    measureLabelText,
    readDatumKey,
    sectorEdgeInset,
    setSectorGlowEnds,
    withoutCasts,
} from 'ag-charts-core';
import type { Path, RestingItemStyles } from 'ag-charts-core';
import type {
    AgGlowOptions,
    AgSunburstSeriesItemStylerParams,
    FontStyle,
    FontWeight,
    PaddingOptions,
} from 'ag-charts-types';

import {
    HierarchyHighlightState,
    HierarchyNode,
    HierarchySeries,
    toHierarchyHighlightString,
} from '../hierarchy/hierarchySeries';
import { autoSizedLabelFit, labelPairBlocks, styledLabelFont } from '../util/autoSizedLabelFit';

const { fromToMotion, createDatumId, expandLabelBoxExtent, fitLabelToContainer, getLabelStyles, labelHasBox } =
    _ModuleSupport;

class SunburstNode extends HierarchyNode<SunburstNode> {
    labelText: NormalisedTextOrSegments | undefined = undefined;
    secondaryLabelText: NormalisedTextOrSegments | undefined = undefined;
    ring: SunburstLabelRing | undefined = undefined;
    label: LabelLayout | undefined = undefined;
    secondaryLabel: LabelLayout | undefined = undefined;
    contentHeight: number = 0;
    bbox: BBox | undefined = undefined; // cspell:ignore bbox
    startAngle: number = 0;
    endAngle: number = 0;
}

interface LabelLayout {
    text: NormalisedTextOrSegments;
    fontSize: number;
    lineHeight: number;
    fontStyle: FontStyle;
    fontFamily: string;
    fontWeight: FontWeight;
    color: string;
    labelPlacement: LabelPlacement;
    circleQuarter: number;
    radius: number;
    theta: number;
    width: number;
    height: number;
    boxPadding: Required<PaddingOptions>;
}

/** The annular sector a node's labels are fitted to, centred on the series and held `itemPadding` clear of its edges. */
interface SunburstLabelRing {
    startAngle: number;
    endAngle: number;
    innerRadius: number;
    outerRadius: number;
    /** The outer arc before the item inset, which an unclamped parallel label is centred against. */
    readonly fullOuterRadius: number;
    readonly sweep: number;
    readonly theta: number;
    readonly radiusScale: number;
    /** How far, in pixels, the label's straight edges sit inside the edges at the sector's angles. */
    radialEdgeInset: number;
    /** The depth-0 sector of a sunburst with no hole, which reaches the centre. */
    readonly wedge: boolean;
    /** A sole depth-0 node filling the whole disc. */
    readonly centreCircle: boolean;
}

interface SunburstPlacedLabelDatum extends PointLabelDatum {
    readonly node: SunburstNode;
    readonly tags: readonly TextNodeTag[];
}

interface SunburstLabelCandidate extends PositionedLabelCandidate {
    readonly labelPlacement: LabelPlacement;
}

/** The highlight cache slot (see `HierarchySeries.getHierarchyGlow`). */
const SUNBURST_SLOT = 0;

const NO_PADDING: Required<PaddingOptions> = { top: 0, right: 0, bottom: 0, left: 0 };

/** A region whose width depends only on the height of the stack it holds. */
function heightBoundRegion(widthFor: (height: number) => number): FitRegion {
    return {
        spanAt(top, bottom) {
            const half = widthFor(bottom - top) / 2;
            return half > 0 ? [-half, half] : [0, 0];
        },
        extentAbove: Infinity,
        extentBelow: Infinity,
    };
}

/** How far along the bisector the drawn straight edges of a sector narrower than half a turn are `width` apart. */
function edgeSpanRadius({ sweep, radialEdgeInset }: SunburstLabelRing, width: number) {
    return (width + (2 * radialEdgeInset) / Math.cos(sweep * 0.5)) / (2 * Math.tan(sweep * 0.5));
}

/**
 * How far along the bisector a label `width` across must start to clear a wedge's drawn straight edges. From half a
 * turn up, the cut-out lies behind the centre, so only the label's near side has to clear it.
 */
function wedgeApexRadius(ring: SunburstLabelRing, width: number) {
    return ring.sweep < Math.PI ? edgeSpanRadius(ring, width) : ring.radialEdgeInset;
}

/** How far out the near side of a parallel label may sit: from half a turn up, the drawn straight edges sit in front of the centre. */
function parallelNearSide({ sweep, innerRadius, radialEdgeInset }: SunburstLabelRing) {
    return sweep < Math.PI ? innerRadius : Math.max(innerRadius, radialEdgeInset);
}

/** How far out the near side of a perpendicular label `width` across may sit, clear of the drawn straight edges. */
function perpendicularNearSide(ring: SunburstLabelRing, width: number) {
    return ring.wedge ? wedgeApexRadius(ring, width) : Math.max(ring.innerRadius, edgeSpanRadius(ring, width));
}

/** How far apart the drawn straight edges of a sector narrower than half a turn are at `radius`. */
function edgeSpanAt({ sweep, radialEdgeInset }: SunburstLabelRing, radius: number) {
    return 2 * (radius * Math.tan(sweep * 0.5) - radialEdgeInset / Math.cos(sweep * 0.5));
}

/** How far from the centre a sector's labels are drawn, for a stack of the given size. */
function sectorLabelRadius(
    ring: SunburstLabelRing,
    labelPlacement: LabelPlacement,
    width: number,
    height: number
): number {
    const { innerRadius, outerRadius, fullOuterRadius, radiusScale, wedge } = ring;
    switch (labelPlacement) {
        case LabelPlacement.CenterCircle:
            return 0;
        case LabelPlacement.Parallel: {
            const opticalCentering = 0.58; // Between 0 and 1 - there's no maths behind this, just what visually looks good
            const idealRadius = fullOuterRadius - (radiusScale - height) * opticalCentering;
            const minimumRadius = parallelNearSide(ring) + height;
            // A label kept by `collision.alwaysShow` can be wider than the sector's outer chord.
            const maximumRadius = Math.sqrt(Math.max(0, outerRadius ** 2 - (width / 2) ** 2));
            return Math.min(Math.max(idealRadius, minimumRadius), maximumRadius);
        }
        case LabelPlacement.Perpendicular: {
            const minimumRadius = perpendicularNearSide(ring, height) + width * 0.5;
            const maximumRadius = Math.sqrt(Math.max(0, outerRadius ** 2 - (height * 0.5) ** 2)) - width * 0.5;
            if (wedge) return (minimumRadius + maximumRadius) * 0.5;
            const middle = (innerRadius + outerRadius) * 0.5;
            if (minimumRadius > maximumRadius) return middle;
            // A sector too thin at its middle holds the label against the outer arc.
            return minimumRadius > middle ? maximumRadius : Math.min(middle, maximumRadius);
        }
    }
}

const chordIn =
    ({ outerRadius }: SunburstLabelRing) =>
    (offset: number) =>
        Math.sqrt(Math.max(0, outerRadius ** 2 - offset ** 2));

/** How wide a parallel stack `height` tall can be in the ring. */
function parallelWidthIn(ring: SunburstLabelRing) {
    const chordAt = chordIn(ring);
    const straightEdges = ring.sweep < Math.PI ? edgeSpanAt(ring, ring.innerRadius) : Infinity;
    const nearSide = parallelNearSide(ring);
    return (height: number) => Math.min(2 * chordAt(nearSide + height), straightEdges);
}

/** How wide a perpendicular stack `height` tall can be in the ring. */
function perpendicularWidthIn(ring: SunburstLabelRing) {
    const chordAt = chordIn(ring);
    return (height: number) => chordAt(height * 0.5) - perpendicularNearSide(ring, height);
}

/** How wide a perpendicular stack `height` tall can be centred on the ring's middle radius. */
function centredPerpendicularWidthIn(ring: SunburstLabelRing) {
    const chordAt = chordIn(ring);
    const middle = (ring.innerRadius + ring.outerRadius) * 0.5;
    return (height: number) =>
        2 * Math.min(middle - perpendicularNearSide(ring, height), chordAt(height * 0.5) - middle);
}

/** The whole room the ring offers a stack in one form, whichever form it favours at each height. */
function sectorFormShape(ring: SunburstLabelRing, labelPlacement: LabelPlacement): FitRegion {
    switch (labelPlacement) {
        case LabelPlacement.CenterCircle: {
            const chordAt = chordIn(ring);
            return heightBoundRegion((height) => 2 * chordAt(height * 0.5));
        }
        case LabelPlacement.Parallel:
            return heightBoundRegion(parallelWidthIn(ring));
        case LabelPlacement.Perpendicular:
            return heightBoundRegion(perpendicularWidthIn(ring));
    }
}

function naturalStackHeight(blocks: readonly LabelStackBlock[], spacing: number) {
    let height = spacing * (blocks.length - 1);
    for (const { fit } of blocks) {
        const padding = fit.boxPadding ?? NO_PADDING;
        height += measureLabelText(fit.text, fit.font).height + padding.top + padding.bottom;
    }
    return height;
}

function setAngleData(node: SunburstNode, startAngle = 0, angleScale = (2 * Math.PI) / node.sumSize) {
    for (const child of node.children) {
        const endAngle = startAngle + child.sumSize * angleScale;
        child.startAngle = startAngle;
        child.endAngle = endAngle;
        setAngleData(child, startAngle, angleScale);
        startAngle = endAngle;
    }
}

enum CircleQuarter {
    TopLeft = 0b0001,
    TopRight = 0b0010,
    BottomRight = 0b0100,
    BottomLeft = 0b1000,
    Top = 0b0011,
    Right = 0b0110,
    Bottom = 0b1100,
    Left = 0b1001,
}

enum LabelPlacement {
    CenterCircle,
    Parallel,
    Perpendicular,
}

enum TextNodeTag {
    Primary,
    Secondary,
}

/** Where and how a label's text node is drawn on its sector. */
type LabelFrame = Pick<TransformableText, 'textAlign' | 'textBaseline' | 'translationX' | 'translationY' | 'rotation'>;

/** Translates `text` by `radial` along the direction `(cos, sin)` and `tangential` along its normal towards increasing angle. */
function setPolarTranslation(text: LabelFrame, cos: number, sin: number, radial: number, tangential: number) {
    text.translationX = cos * radial - sin * tangential;
    text.translationY = sin * radial + cos * tangential;
}

/** Positions and rotates `text` on its sector for the layout's placement. */
function placeLabelText(text: LabelFrame, label: LabelLayout, primary: boolean, contentHeight: number) {
    const { labelPlacement, circleQuarter, radius: textRadius, theta } = label;
    // Uneven padding grows the box off its fitted footprint; each case shifts the text back along its own axes.
    const { top, right, bottom, left } = label.boxPadding;
    const boxOffsetX = (left - right) * 0.5;
    switch (labelPlacement) {
        case LabelPlacement.CenterCircle:
            // No precedence to arbitrate against the inner labels: this placement is only
            // chosen when no hole is carved, which is exactly when no centre circle resolves.
            text.textAlign = 'center';
            text.textBaseline = 'top';
            text.translationX = boxOffsetX;
            text.translationY = (primary ? 0 : contentHeight - label.height) - contentHeight * 0.5 + top;
            text.rotation = 0;
            break;
        case LabelPlacement.Parallel: {
            const topHalf = (circleQuarter & CircleQuarter.Top) !== 0;
            const outerEdge = primary === !topHalf ? textRadius : textRadius - (contentHeight - label.height);
            const translationRadius = outerEdge - (topHalf ? bottom : top);
            // The text's x-axis runs against the tangent in the top half and along it in the bottom half.
            const tangential = topHalf ? -boxOffsetX : boxOffsetX;
            text.textAlign = 'center';
            text.textBaseline = topHalf ? 'bottom' : 'top';
            setPolarTranslation(text, Math.cos(theta), Math.sin(theta), translationRadius, tangential);
            text.rotation = topHalf ? theta - Math.PI * 0.5 : theta + Math.PI * 0.5;
            break;
        }
        case LabelPlacement.Perpendicular: {
            const rightHalf = (circleQuarter & CircleQuarter.Right) !== 0;
            const stackOffset =
                primary === !rightHalf ? (contentHeight - label.height) * 0.5 : (label.height - contentHeight) * 0.5;
            // The text's axes are the radial and tangent in the right half, both reversed in the left half.
            const direction = rightHalf ? 1 : -1;
            const radial = textRadius + direction * boxOffsetX;
            const tangential = stackOffset + direction * (top - bottom) * 0.5;
            text.textAlign = 'center';
            text.textBaseline = 'middle';
            setPolarTranslation(text, Math.cos(theta), Math.sin(theta), radial, tangential);
            text.rotation = rightHalf ? theta : theta + Math.PI;
            break;
        }
    }
}

type ItemStyle = Required<NormalisedSunburstSeriesStyle> & { opacity: number };

const ITEM_STYLE_KEYS = ['fillOpacity', 'strokeWidth', 'strokeOpacity'] as const satisfies ReadonlyArray<
    keyof ItemStyle
>;

export class SunburstSeries extends HierarchySeries<
    SunburstNode,
    Sector<SunburstNode>,
    NormalisedSunburstSeriesOwnOptions
> {
    static override readonly className = 'SunburstSeries';
    static readonly type = 'sunburst' as const;

    private readonly glowRings = new Map<number, SectorGlowRing>();

    NodeClass = SunburstNode;

    private readonly scalingGroup = this.contentGroup.appendChild(new ScalableGroup());
    private readonly sectorGroup = this.scalingGroup.appendChild(new Group<SunburstNode>({ batchShadows: 'by-layer' }));
    private readonly highlightSectorGroup = this.scalingGroup.appendChild(
        new Group<SunburstNode>({ batchShadows: 'by-layer' })
    );
    /** Casts the glow of the highlight copy above every fill, in depth order: its sectors paint nothing. */
    private readonly highlightGlowGroup = this.scalingGroup.appendChild(
        new Group<SunburstNode>({ batchShadows: 'by-layer', castsHoveredGlows: true })
    );
    // Above every sector fill so the centre reads as chrome, and below the labels so no sector label
    // is painted over. Inside `scalingGroup`, so it takes the series' entry animation.
    private readonly innerCircleGroup = this.scalingGroup.appendChild(new Group());
    private readonly sectorLabelGroup = this.scalingGroup.appendChild(new Group<SunburstNode>());
    // Last in `scalingGroup`, so the inner labels paint above both the inner circle and the sector
    // labels, and named so the scene sampler cannot renumber the unnamed groups around it.
    private readonly innerLabelsGroup = this.scalingGroup.appendChild(new Group({ name: 'innerLabels' }));

    readonly datumSelection = Selection.select<Sector<SunburstNode>>(this.sectorGroup, Sector<SunburstNode>);
    private readonly labelSelection = Selection.select<Group<SunburstNode>>(this.sectorLabelGroup, Group);
    private readonly highlightSelection = Selection.select<Sector<SunburstNode>>(this.highlightSectorGroup, Sector);
    private readonly highlightGlowSelection = Selection.select<Sector<SunburstNode>>(this.highlightGlowGroup, Sector);
    private readonly innerCircleSelection = Selection.select<Sector<{ radius: number }>>(
        this.innerCircleGroup,
        Sector<{ radius: number }>
    );
    readonly innerLabelsSelection = Selection.select<Text<NormalisedSunburstInnerLabelOptions>>(
        this.innerLabelsGroup,
        Text
    );

    /** Resolved once per layout pass; read back by `resolveCentreCircle()`. */
    private centreCircle: { radius: number } | null = null;

    constructor(moduleCtx: DynamicContext<_ModuleSupport.ChartRegistry>) {
        super(moduleCtx);

        this.sectorLabelGroup.pointerEvents = PointerEvents.None;
        // Load-bearing: `pickNodesExactShape` walks `contentGroup` and accepts any non-missing object
        // datum, so without this the painted circle would show a tooltip and reach `itemStyler`.
        this.innerCircleGroup.pointerEvents = PointerEvents.None;
        this.innerLabelsGroup.pointerEvents = PointerEvents.None;
    }

    override processData() {
        super.processData();

        setAngleData(this.rootNode!);
    }

    updateSelections() {
        const { label, secondaryLabel } = this.options;
        this.usesPlacedLabels = label.enabled || secondaryLabel.enabled;
        const highlightedNode = this.getActiveHighlightNode();
        const getDatumId = (node: SunburstNode) => node.datumIndex;
        this.highlightSelection.update(highlightedNode == null ? [] : [highlightedNode], undefined, getDatumId);

        if (!this.nodeDataRefresh) return;
        this.nodeDataRefresh = false;

        const { chart } = this;
        if (chart == null) return;

        const seriesRect = chart.seriesRect;
        if (seriesRect == null) return;

        const descendants = Array.from(this.rootNode!);

        const updateLabelGroup = (group: Group) => {
            group.append([
                new TransformableText({ tag: TextNodeTag.Primary }),
                new TransformableText({ tag: TextNodeTag.Secondary }),
            ]);
        };

        this.datumSelection.update(descendants, undefined, (node) => node.datumIndex);
        this.labelSelection.update(descendants, updateLabelGroup, (node) => node.datumIndex);
    }

    protected override itemStyleResolver() {
        const series = this;
        return function sunburstStyleAtRest(node: SunburstNode) {
            return series.getItemStyle(node, false);
        };
    }

    declare protected readonly restingStyles: RestingItemStyles<
        SunburstNode,
        ReturnType<SunburstSeries['getItemStyle']>
    >;

    protected getItemStyle(nodeDatum: SunburstNode, isHighlight: boolean): ItemStyle & AgItemShadowStyle {
        const { styleView, options } = this;
        const { itemStyler } = options;

        const highlightedNode = this.getActiveHighlightNode();
        const highlightState = this.getHierarchyHighlightState(isHighlight, highlightedNode, nodeDatum);
        const selectionState = this.getDataSelectionState(nodeDatum.datumIndex);
        const candidateState = this.getDataCandidacyState(nodeDatum.datumIndex);
        const datumStyle = this.datumStyle(nodeDatum);
        const states = this.itemStates(highlightState, selectionState, candidateState);
        const layered = styleView.itemLayered(states, datumStyle);
        if (itemStyler == null) return layered;

        const item = styleView.itemOverrides(
            itemStyler,
            createDatumId(nodeDatum.datumIndex, isHighlight ? 'highlight' : 'node'),
            () =>
                this.makeItemStylerParams(
                    nodeDatum,
                    layered,
                    toHierarchyHighlightString(highlightState),
                    this.getHierarchyStylerShadow(options.shadow),
                    this.getNodeStylerGlow(highlightState)
                )
        );
        return styleView.layerItem(item, layered, states, datumStyle);
    }

    /** A node's fill and stroke: its colour scale fill, else its root's palette colours. */
    private datumStyle(nodeDatum: SunburstNode): Pick<ItemStyle, 'fill' | 'stroke'> {
        const { options, colorScale } = this;
        const rootIndex = nodeDatum.path?.[0] ?? 0;
        let colorFill: ItemStyle['fill'] | undefined;
        if (nodeDatum.colorValue != null) {
            colorFill = colorScale.convert(nodeDatum.colorValue);
        } else if (options.colorKey != null) {
            colorFill = options.colorScale.missingDataFill;
        }
        return {
            fill: colorFill ?? cycledValue(options.fills, rootIndex),
            stroke: cycledValue(options.strokes, rootIndex),
        };
    }

    private readonly styleView = this.createStyleView();

    private createStyleView() {
        const series = this;
        return this.createSeriesStyleView<ItemStyle, HierarchyHighlightState>({
            styleKeys: ITEM_STYLE_KEYS,
            styleDefaults: { opacity: 1 },
            highlightStyle: (state) =>
                series.getHierarchyHighlightStyles(SUNBURST_SLOT, state, series.options.highlight),
        });
    }

    private readonly resolveGlow = (highlightState: HierarchyHighlightState) =>
        this.getHierarchyHighlightGlow(highlightState, this.options.highlight, this.options.glow);

    /** The glow a node casts without an item styler in `highlightState`, as {@link getNodeGlow} selects it. */
    private getNodeStylerGlow(highlightState: HierarchyHighlightState) {
        if (!this.options.highlight.enabled && this.options.glow?.enabled !== true) return;
        return this.getHierarchyStylerGlow(SUNBURST_SLOT, highlightState, this.resolveGlow);
    }

    /** The node's glow as a shadow, which the cache resolves from the highlight styles once per highlight state. */
    private getNodeGlow(
        nodeDatum: SunburstNode,
        isHighlight: boolean,
        highlightedNode: SunburstNode | undefined,
        itemGlow?: AgGlowOptions
    ) {
        // A series-level glow, or one from an item styler, casts whether or not the highlight is on.
        if (!this.options.highlight.enabled && itemGlow == null && this.options.glow?.enabled !== true) return;

        const highlightState = this.getHierarchyHighlightState(isHighlight, highlightedNode, nodeDatum);
        return this.getHierarchyGlow(SUNBURST_SLOT, highlightState, this.resolveGlow, itemGlow);
    }

    private makeItemStylerParams(
        nodeDatum: SunburstNode,
        style: ItemStyle,
        highlightState: AgSunburstHighlightState,
        shadow: AgItemShadowStylerParams['shadow'],
        glow: AgItemShadowStylerParams['glow']
    ) {
        const { id: seriesId } = this;
        const { colorKey, childrenKey, sizeKey, labelKey, secondaryLabelKey } = this.options;
        // `style` is the resolved item style, so its `fill` never carries unresolved colour refs.
        const fill = this.filterItemStylerFillParams(style.fill) ?? style.fill;

        return {
            seriesId,
            datum: nodeDatum.datum,
            depth: nodeDatum.depth ?? 0,
            colorKey,
            childrenKey,
            sizeKey,
            labelKey,
            secondaryLabelKey,
            shadow,
            glow,
            highlightState,
            selectionState: this.getSelectionStateString(nodeDatum.datumIndex),
            candidateState: this.getCandidateStateString(nodeDatum.datumIndex),
            ...style,
            fill,
        } satisfies CallbackParamRules<AgSunburstSeriesItemStylerParams<unknown, unknown>>;
    }

    updateNodes() {
        // Reset before the early return, so a layout pass that cannot run leaves no stale centre.
        this.centreCircle = null;

        const { chart, data, maxDepth } = this;

        if (chart == null || data == null) {
            return;
        }

        const { width, height } = chart.seriesRect!;
        const {
            gap,
            cornerRadius,
            shadow,
            childrenKey,
            colorKey,
            colorName,
            labelKey,
            secondaryLabelKey,
            sizeKey,
            sizeName,
            innerRadiusRatio,
            innerRadiusSize,
            innerCircle,
            itemPadding,
            strokes,
            strokeWidth,
        } = this.options;

        this.contentGroup.translationX = width / 2;
        this.contentGroup.translationY = height / 2;

        const radius = Math.min(width, height) / 2;
        // No hole unless one of the inner-radius options is explicitly set - the short-circuit keeps an
        // unconfigured sunburst identical to before.
        const requestedHole =
            innerRadiusRatio == null && innerRadiusSize == null
                ? 0
                : radius * (innerRadiusRatio ?? 0) + (innerRadiusSize ?? 0);
        // The hole is measured outwards from the centre and is deliberately NOT capped at the series
        // radius: a hole larger than the radius leaves the sectors no room, which renders an empty
        // chart rather than silently snapping back to a full sunburst.
        const hole = Math.max(requestedHole, 0);
        const radiusScale = Math.max(radius - hole, 0) / (maxDepth + 1);
        const angleOffset = -Math.PI / 2;

        const seriesFillBBox: _ModuleSupport.ShapeFillBBox = {
            series: new BBox(-radius, -radius, 2 * radius, 2 * radius),
            axis: new BBox(-radius, -radius, 2 * radius, 2 * radius),
        };

        const { rootNode } = this;
        // The centre region is the carved hole and nothing else. Without an inner-radius option the
        // series renders exactly as it did before the inner circle existed - including a sole 100%
        // root node, whose depth-0 disc keeps its own centre label rather than becoming a container.
        // A hole that swallows the whole radius leaves no chart at all, centre included.
        if (hole > 0 && hole < radius) {
            this.centreCircle = { radius: hole };
        }

        let outerRingDepth = 0;
        rootNode?.walk((node) => {
            const { startAngle, endAngle } = node;
            if (node.depth != null) {
                if (node.sumSize > 0) outerRingDepth = Math.max(outerRingDepth, node.depth);
                const midAngle = (startAngle + endAngle) / 2 + angleOffset;
                const midRadius = hole + (node.depth + 0.5) * radiusScale;
                node.midPoint.x = Math.cos(midAngle) * midRadius;
                node.midPoint.y = Math.sin(midAngle) * midRadius;
            }
        });

        const innerArcGap = (depth: number, strokeInset: number) => sectorEdgeInset(gap, strokeInset, depth > 0);
        const outerArcGap = (depth: number, strokeInset: number) =>
            sectorEdgeInset(gap, strokeInset, depth < outerRingDepth);
        const sideGap = ({ startAngle, endAngle }: SunburstNode, strokeInset: number) =>
            sectorEdgeInset(gap, strokeInset, !isFullSweep(startAngle, endAngle));

        const suppressFieldDotNotation = this.data?.suppressFieldDotNotation ?? false;
        const readLabel = labelKey == null ? undefined : datumKeyReader(labelKey, suppressFieldDotNotation);
        const readSecondaryLabel =
            secondaryLabelKey == null ? undefined : datumKeyReader(secondaryLabelKey, suppressFieldDotNotation);
        rootNode?.walk((node) => {
            const { datum, depth, startAngle, endAngle, parent, sumSize } = node;

            let labelValue: NormalisedTextOrSegments | undefined;
            if (datum != null && depth != null && labelKey != null) {
                const value = readLabel?.(datum);
                labelValue = this.isInvalidColor(labelKey, value)
                    ? String(value)
                    : this.getLabelText<AgSunburstSeriesLabelFormatterParams>(
                          value,
                          datum,
                          labelKey,
                          'label',
                          [],
                          this.options.label,
                          {
                              depth,
                              datum,
                              childrenKey,
                              colorKey,
                              colorName,
                              labelKey,
                              secondaryLabelKey,
                              sizeKey,
                              sizeName,
                              value,
                          }
                      );
            }
            if (labelValue === '') {
                labelValue = undefined;
            }

            let secondaryLabelValue: NormalisedTextOrSegments | undefined;
            if (datum != null && depth != null && secondaryLabelKey != null) {
                const value = readSecondaryLabel?.(datum);
                secondaryLabelValue = this.isInvalidColor(secondaryLabelKey, value)
                    ? String(value)
                    : this.getLabelText<AgSunburstSeriesLabelFormatterParams>(
                          value,
                          datum,
                          secondaryLabelKey,
                          'secondaryLabel',
                          [],
                          this.options.secondaryLabel,
                          {
                              depth,
                              datum,
                              childrenKey,
                              colorKey,
                              colorName,
                              labelKey,
                              secondaryLabelKey,
                              sizeKey,
                              sizeName,
                              value,
                          }
                      );
            }
            if (secondaryLabelValue === '') {
                secondaryLabelValue = undefined;
            }

            node.labelText = labelValue;
            node.secondaryLabelText = secondaryLabelValue;
            node.ring = undefined;
            if (depth == null) return;
            // An oversized hole collapses every sector to zero thickness, and fitting a label to a
            // zero-height annulus only yields non-finite geometry.
            if (radiusScale <= 0) return;

            const innerRadius = hole + depth * radiusScale + innerArcGap(depth, 0);
            const outerRadius = hole + (depth + 1) * radiusScale - outerArcGap(depth, 0);
            // A sector is drawn inset by half its stroke, so the whole stroke lies inside these edges.
            const stroke = cycledValue(strokes, node.path?.[0] ?? 0);
            node.ring = insetItemSector(
                {
                    startAngle,
                    endAngle,
                    innerRadius,
                    outerRadius,
                    fullOuterRadius: outerRadius,
                    sweep: endAngle - startAngle,
                    theta: angleOffset + (startAngle + endAngle) / 2,
                    radiusScale,
                    radialEdgeInset: sideGap(node, 0),
                    // With a hole carved, depth 0 is a genuine annulus rather than a disc, so the
                    // centre-circle and wedge-from-centre label forms do not apply to it.
                    wedge: depth === 0 && hole === 0,
                    centreCircle: depth === 0 && hole === 0 && parent?.sumSize === sumSize,
                },
                this.restingStyles.labelInset(node, itemPadding, stroke, strokeWidth)
            );
        });

        // Placed labels are written back once the label manager has fitted them to this layout.
        if (!this.usesPlacedLabels) {
            rootNode?.walk((node) => {
                node.label = undefined;
                node.secondaryLabel = undefined;
                node.contentHeight = 0;
            });
        }

        const highlightedNode = this.getActiveHighlightNode();
        const atRest = this.drawsAtRest(false) ? this.restingStyles : undefined;
        const updateSector = (nodeDatum: SunburstNode, sector: Sector, highlighted: boolean, glowOnly = false) => {
            const { depth, startAngle, endAngle } = nodeDatum;
            if (depth == null) {
                sector.visible = false;
                return;
            }

            sector.visible = true;

            const style =
                (highlighted ? undefined : atRest?.of(nodeDatum)) ?? this.getItemStyle(nodeDatum, highlighted);
            const glow = this.getNodeGlow(nodeDatum, highlighted, highlightedNode, style.glow);

            const fill = style.fill;
            const strokeInset = style.stroke == null ? 0 : style.strokeWidth * 0.5;

            const fillBBox = isGradientFill(fill) && fill.bounds !== 'item' ? seriesFillBBox : undefined;
            sector.setStyleProperties(style, fillBBox);
            const hoveredInPlace = !highlighted && highlightedNode?.datumIndex === nodeDatum.datumIndex;
            const hoveredStyle = hoveredInPlace ? this.getItemStyle(nodeDatum, true) : undefined;
            sector.fillShadow = this.resolveNodeShadow(
                shadow,
                highlighted || glowOnly,
                hoveredStyle == null ? style.shadow : hoveredStyle.shadow
            );
            sector.fillGlow = this.resolveNodeGlow(
                glow,
                highlighted,
                hoveredInPlace,
                hoveredStyle != null && this.getNodeGlow(nodeDatum, true, highlightedNode, hoveredStyle.glow) != null,
                glowOnly
            );
            sector.glowOnly = glowOnly;
            if (glowOnly) sector.pointerEvents = PointerEvents.None;
            // Outer rings draw after inner ones, so a later inner-ring sector's shadow cannot cut across an
            // earlier branch's outer ring. Glow-only copies share one cut layer, as rings don't overlap; the hovered one's casts last.
            if (glowOnly) {
                sector.zIndex = highlighted ? 1 : 0;
            } else {
                sector.zIndex = depth;
            }
            sector.centerX = 0;
            sector.centerY = 0;
            sector.innerRadius = hole + depth * radiusScale;
            sector.outerRadius = hole + (depth + 1) * radiusScale;
            sector.startAngle = startAngle + angleOffset;
            sector.endAngle = endAngle + angleOffset;
            sector.innerEdgeInset = innerArcGap(depth, strokeInset);
            sector.outerEdgeInset = outerArcGap(depth, strokeInset);
            sector.radialEdgeInset = sideGap(nodeDatum, strokeInset);
            sector.cornerRadius = cornerRadius;
        };

        // The glow of the hovered node and of each node of its branch that glows is cast by a glow-only copy, which is in the
        // hovered layer: so the in-place copy of a branch node only cuts its footprint out of the overlay.
        const glowCopies: SunburstNode[] = highlightedNode == null ? [] : [highlightedNode];
        const branchSectors: Sector[] = [];
        let glowing = false;
        this.datumSelection.each((sector, datum) => {
            updateSector(datum, sector, false);
            if (this.castsBranchGlow(datum, sector.fillGlow, highlightedNode)) {
                glowCopies.push(datum);
                branchSectors.push(sector);
            } else {
                // A branch sector becomes cut-only below, so only the rest stay overlay casters.
                glowing ||= sector.fillGlow?.enabled === true && sector.fillGlow.cutOnly !== true;
            }
        });
        for (const sector of branchSectors) sector.fillGlow = CUT_ONLY_GLOW;
        // The highlight copy erases the in-place copy beneath it, so a translucent sector is not painted twice.
        const highlightDrawingMode = this.getChartHighlightDrawingMode();
        this.highlightSelection.each((rect, datum) => {
            updateSector(datum, rect, true);
            rect.drawingMode = highlightDrawingMode;
        });
        this.highlightGlowSelection.update(glowCopies, undefined, (node) => node.datumIndex);
        this.highlightGlowSelection.each((rect, datum) => {
            updateSector(datum, rect, datum.datumIndex === highlightedNode?.datumIndex, true);
        });
        if (glowing) {
            this.updateGlowEnds(angleOffset);
        } else {
            this.glowRings.clear();
        }

        const { innerLabels = [] } = this.options;
        const centre = this.resolveCentreCircle();
        this.innerCircleSelection.update(innerCircle == null || centre == null ? [] : [centre]);
        this.innerLabelsSelection.update(centre == null ? [] : innerLabels, (node) => {
            node.pointerEvents = PointerEvents.None;
        });
        // Gate the warning on whether the inner-radius options are set, not on the hole they compute:
        // a deliberate `innerRadiusRatio: 0` is a configured series, not a misconfigured one, so it
        // renders without a hole and says nothing.
        if ((innerCircle != null || innerLabels.length > 0) && innerRadiusRatio == null && innerRadiusSize == null) {
            this.ctx.logger.warnOnce(
                'Options [series.innerCircle] and [series.innerLabels] have no effect unless either [series.innerRadiusRatio] or [series.innerRadiusSize] is set.'
            );
        } else if (innerCircle != null) {
            const { fill, fillOpacity = 1 } = innerCircle;
            const fillBBox = isGradientFill(fill) && fill.bounds !== 'item' ? seriesFillBBox : undefined;
            this.innerCircleSelection.each((sector, { radius: circleRadius }) => {
                sector.setStyleProperties({ fill, fillOpacity }, fillBBox);
                sector.centerX = 0;
                sector.centerY = 0;
                sector.innerRadius = 0;
                sector.outerRadius = circleRadius;
                sector.startAngle = 0;
                sector.endAngle = 2 * Math.PI;
            });
        }

        if (!this.usesPlacedLabels) this.updateLabelNodes();

        if (centre != null && innerLabels.length > 0) {
            this.updateInnerLabelNodes(centre);
        }
    }

    /** Ends the glow of each sector on the line between it and the sector beside it in its ring, where both glow. */
    private updateGlowEnds(angleOffset: number) {
        const { glowRings } = this;
        for (const ring of glowRings.values()) ring.clear();
        this.datumSelection.each((sector, { depth, startAngle, endAngle }) => {
            if (depth == null) return;

            let ring = glowRings.get(depth);
            if (ring == null) {
                ring = new SectorGlowRing();
                glowRings.set(depth, ring);
            }
            ring.add(sector, startAngle + angleOffset, endAngle + angleOffset, sector.innerRadius, sector.outerRadius);
        });
        for (const ring of glowRings.values()) setSectorGlowEnds(ring);
    }

    override getLabelData(): PointLabelDatum[] {
        if (!this.usesPlacedLabels) return [];
        const data: SunburstPlacedLabelDatum[] = [];
        this.rootNode?.walk((node) => {
            const datum = this.sectorLabelDatum(node);
            if (datum != null) data.push(datum);
        });
        return data;
    }

    private sectorLabelDatum(node: SunburstNode): SunburstPlacedLabelDatum | undefined {
        const { ring, labelText, secondaryLabelText } = node;
        if (ring == null) return;
        const { label, secondaryLabel } = this.options;
        const primary =
            label.enabled && labelText != null ? this.styledLabelFit(node, labelText, label, 'label') : undefined;
        const secondary =
            secondaryLabel.enabled && secondaryLabelText != null
                ? this.styledLabelFit(node, secondaryLabelText, secondaryLabel, 'secondaryLabel')
                : undefined;
        const fit = primary ?? secondary;
        if (fit == null) return;
        const blocks = labelPairBlocks(primary, secondary);
        const tags: TextNodeTag[] = [];
        if (primary != null) tags.push(TextNodeTag.Primary);
        if (secondary != null) tags.push(TextNodeTag.Secondary);

        const { width, height } = measureLabelText(fit.text, fit.font);
        return {
            point: { x: 0, y: 0, size: 0 },
            label: { text: fit.text, width, height },
            fit,
            stack: { blocks, spacing: label.spacing ?? 0 },
            anchor: undefined,
            placement: undefined,
            neverDrop: blocks.some((block) => block.fit.fitOverflow != null),
            positionedCandidates: this.sectorLabelCandidates(ring, naturalStackHeight(blocks, label.spacing ?? 0)),
            node,
            tags,
        };
    }

    /**
     * The forms a sector's labels can take. Each holds only the heights at which it is the wider, so a stack
     * takes the form the sector favours at the size it is fitted at; the form favoured at full size is first.
     */
    private sectorLabelCandidates(ring: SunburstLabelRing, naturalHeight: number): SunburstLabelCandidate[] {
        const { sweep, wedge } = ring;
        if (ring.centreCircle) {
            const shape = sectorFormShape(ring, LabelPlacement.CenterCircle);
            return [this.sectorLabelCandidate(ring, LabelPlacement.CenterCircle, shape)];
        }

        const parallelWidth = parallelWidthIn(ring);
        if (!wedge && sweep >= Math.PI / 4) {
            return [this.sectorLabelCandidate(ring, LabelPlacement.Parallel, heightBoundRegion(parallelWidth))];
        }

        const widthAcross = perpendicularWidthIn(ring);
        const parallelWins = (height: number) => parallelWidth(height) >= widthAcross(height);
        const parallel = heightBoundRegion((height) => (parallelWins(height) ? parallelWidth(height) : 0));
        const perpendicular = heightBoundRegion((height) => (parallelWins(height) ? 0 : widthAcross(height)));
        const perpendicularCandidates = [this.sectorLabelCandidate(ring, LabelPlacement.Perpendicular, perpendicular)];
        if (!wedge) {
            // Tried first and wins ties on dropped text: a label moves outwards only to keep more of it.
            const centredWidth = centredPerpendicularWidthIn(ring);
            const centred = heightBoundRegion((height) => (parallelWins(height) ? 0 : centredWidth(height)));
            perpendicularCandidates.unshift(
                this.sectorLabelCandidate(ring, LabelPlacement.Perpendicular, centred, true)
            );
        }
        const parallelCandidate = this.sectorLabelCandidate(ring, LabelPlacement.Parallel, parallel);
        return parallelWins(naturalHeight)
            ? [parallelCandidate, ...perpendicularCandidates]
            : [...perpendicularCandidates, parallelCandidate];
    }

    private sectorLabelCandidate(
        ring: SunburstLabelRing,
        labelPlacement: LabelPlacement,
        shape: FitRegion,
        rankByDroppedText = false
    ): SunburstLabelCandidate {
        const { translationX: centreX, translationY: centreY } = this.contentGroup;
        const { theta } = ring;
        const cos = Math.cos(theta);
        const sin = Math.sin(theta);
        const centreFor = (width: number, height: number) => {
            // A parallel stack is drawn inwards from this radius, so its centre lies half its height further in.
            const edge = sectorLabelRadius(ring, labelPlacement, width, height);
            const radius = labelPlacement === LabelPlacement.Parallel ? edge - height / 2 : edge;
            return { x: centreX + cos * radius, y: centreY + sin * radius };
        };
        const { x, y } = centreFor(0, 0);
        const anchor: OrientationAnchor = { x, y, textAlign: 'center', textBaseline: 'middle' };
        let rotation = 0;
        if (labelPlacement === LabelPlacement.Parallel) {
            rotation = theta + Math.PI * 0.5;
        } else if (labelPlacement === LabelPlacement.Perpendicular) {
            rotation = theta;
        }
        return {
            box: { x, y, width: 0, height: 0 },
            region: { x: 0, y: 0, width: 2 * centreX, height: 2 * centreY },
            rotation: (rotation * 180) / Math.PI,
            fitTo: { shape, anchor, centreFor, padding: NO_PADDING, boxed: false },
            labelPlacement,
            rankByDroppedText,
        };
    }

    override updatePlacedLabelData(placed: PlacedLabel<SunburstNode>[]) {
        this.rootNode?.walk((node) => {
            node.label = undefined;
            node.secondaryLabel = undefined;
            node.contentHeight = 0;
        });
        for (const placedLabel of placed as PlacedLabel<unknown>[]) {
            if (placedLabel.stack == null) continue;
            const { labelPlacement } = placedLabel.candidate as SunburstLabelCandidate;
            this.writeSectorLabels(placedLabel.datum as SunburstPlacedLabelDatum, labelPlacement, placedLabel.stack);
        }
        this.updateLabelNodes();
    }

    private writeSectorLabels(
        { node, tags, stack: labelStack }: SunburstPlacedLabelDatum,
        labelPlacement: LabelPlacement,
        stack: FittedLabelStack
    ) {
        const { ring } = node;
        if (ring == null) return;
        const layouts = this.sectorLabelLayouts(ring, tags, labelStack, labelPlacement, stack);
        for (let index = 0; index < tags.length; index++) {
            if (tags[index] === TextNodeTag.Primary) {
                node.label = layouts[index];
            } else {
                node.secondaryLabel = layouts[index];
            }
        }
        node.contentHeight = stack.height;
    }

    /** Each block of a stack fitted to `ring`, laid out in the placement it was fitted for. */
    private sectorLabelLayouts(
        ring: SunburstLabelRing,
        tags: readonly TextNodeTag[],
        labelStack: SunburstPlacedLabelDatum['stack'],
        labelPlacement: LabelPlacement,
        stack: FittedLabelStack
    ): (LabelLayout | undefined)[] {
        const { theta } = ring;
        const { width: labelWidth, height: labelHeight } = stack;

        const top = Math.sin(theta) >= 0;
        const right = Math.cos(theta) >= 0;
        const circleQuarter =
            (top ? CircleQuarter.Top : CircleQuarter.Bottom) & (right ? CircleQuarter.Right : CircleQuarter.Left);

        const labelRadius = sectorLabelRadius(ring, labelPlacement, labelWidth, labelHeight);

        return tags.map((tag, index) => {
            const fitted = stack.blocks[index];
            if (fitted == null) return undefined;
            const props = tag === TextNodeTag.Primary ? this.options.label : this.options.secondaryLabel;
            const blockFit = labelStack?.blocks[index].fit;
            const font = blockFit?.font ?? props;
            const box = blockFit?.boxPadding ?? expandLabelBoxExtent(props);
            const { fontStyle = 'normal', fontFamily = props.fontFamily, fontWeight = 'normal' } = font;
            const { color = 'black' } = props;
            const fittedFont = fontWithSize(font, fitted.fontSize);
            return {
                text: fitted.text,
                fontSize: fitted.fontSize,
                lineHeight: drawnLineHeight(fittedFont),
                fontStyle,
                fontFamily,
                fontWeight,
                color,
                labelPlacement,
                circleQuarter,
                radius: labelRadius,
                theta,
                width: fitted.width,
                height: fitted.height + box.top + box.bottom,
                boxPadding: box,
            };
        });
    }

    private labelFormatterParams(node: SunburstNode): RequireOptional<AgSunburstSeriesLabelFormatterParams> {
        const { childrenKey, colorKey, colorName, labelKey, secondaryLabelKey, sizeKey, sizeName } = this.options;
        return {
            childrenKey,
            colorKey,
            colorName: colorName ?? this.optionalKeyName(colorKey),
            depth: node.depth ?? Number.NaN,
            labelKey,
            secondaryLabelKey,
            sizeKey,
            sizeName: sizeName ?? this.optionalKeyName(sizeKey),
        };
    }

    /** Fits the label at rest in its `itemStyler`'s font and box, so restyled text keeps its room. */
    private styledLabelFit(
        node: SunburstNode,
        text: NormalisedTextOrSegments,
        props: NormalisedSunburstSeriesOwnOptions['label'] | NormalisedSunburstSeriesOwnOptions['secondaryLabel'],
        key: 'label' | 'secondaryLabel'
    ) {
        if (props.itemStyler == null)
            return autoSizedLabelFit(text, props, expandLabelBoxExtent(props), labelHasBox(props));
        const path = [...this.optionsPath, key];
        const style = getLabelStyles(this, node, this.labelFormatterParams(node), props, false, undefined, path);
        return autoSizedLabelFit(text, styledLabelFont(props, style), expandLabelBoxExtent(style), labelHasBox(style));
    }

    private updateLabelNodes() {
        const highlightedNode = this.getActiveHighlightNode();
        const labelPath = [...this.optionsPath, 'label'];
        const secondaryLabelPath = [...this.optionsPath, 'secondaryLabel'];

        const updateText = (node: SunburstNode, text: TransformableText, tag: TextNodeTag, highlighted: boolean) => {
            const { depth, contentHeight } = node;
            const primary = tag === TextNodeTag.Primary;
            const label = primary ? node.label : node.secondaryLabel;
            if (depth == null || label == null) {
                text.visible = false;
                return;
            }

            const highlightState = this.getHierarchyHighlightState(highlighted, highlightedNode, node);

            const { opacity: highlightOpacity } =
                this.getHierarchyHighlightStyles(SUNBURST_SLOT, highlightState, this.options.highlight) ?? {};

            const baseLabelStyle = primary ? this.options.label : this.options.secondaryLabel;
            const activeHighlight = this.ctx.highlightManager?.getActiveHighlight();
            const params = this.labelFormatterParams(node);
            const style = getLabelStyles(
                this,
                node,
                params,
                baseLabelStyle,
                highlighted,
                activeHighlight,
                primary ? labelPath : secondaryLabelPath
            );
            text.text = label.text;
            text.fontSize = label.fontSize;
            text.lineHeight = label.lineHeight;
            text.fontStyle = label.fontStyle;
            text.fontFamily = label.fontFamily;
            text.fontWeight = label.fontWeight;
            text.fillOpacity = highlightOpacity ?? 1;
            text.fill = style.color;
            text.setBoxing(style);

            placeLabelText(text, label, primary, contentHeight);
            text.x = 0;
            text.y = 0;
            text.visible = true;
        };
        for (const text of this.labelSelection.selectByClass(TransformableText)) {
            // eslint-disable-next-line sonarjs/deprecation
            const datum = text.unsafeClosestDatum();
            updateText(datum, text, text.tag, datum === highlightedNode);
        }
    }

    private updateInnerLabelNodes(centre: { radius: number }) {
        const { radius } = centre;
        const textBBoxes: BBox[] = [];
        const margins: number[] = [];
        // The inner labels fit the square inscribed in the centre circle (diagonal 2·r ⇒ side r·√2).
        const extent = radius * Math.SQRT2;
        const box = { width: extent, height: extent };
        this.innerLabelsSelection.each((text, datum) => {
            const { fontStyle, fontWeight, fontSize, fontFamily, lineHeight, color } = datum;
            text.fontStyle = fontStyle;
            text.fontWeight = fontWeight;
            text.fontSize = fontSize;
            text.fontFamily = fontFamily;
            text.lineHeight = lineHeight;
            text.text = fitLabelToContainer(datum.text, undefined, datum, box);
            text.x = 0;
            text.y = 0;
            text.fill = color;
            text.textAlign = 'center';
            // `textBottoms` below positions each line by the bottom of its box, so the node must
            // measure and paint from that edge too - the default `alphabetic` baseline would drop
            // every line by one text descent.
            text.textBaseline = 'bottom';
            textBBoxes.push(text.getBBox());
            margins.push(datum.spacing);
        });
        const getMarginTop = (index: number) => (index === 0 ? 0 : margins[index]);
        const getMarginBottom = (index: number) => (index === margins.length - 1 ? 0 : margins[index]);
        const totalWidth = textBBoxes.reduce((max, bbox) => Math.max(max, bbox.width), 0);
        const totalHeight = textBBoxes.reduce(
            (sum, bbox, i) => sum + bbox.height + getMarginTop(i) + getMarginBottom(i),
            0
        );
        const labelRadius = Math.sqrt(Math.pow(totalWidth / 2, 2) + Math.pow(totalHeight / 2, 2));
        const labelsVisible = labelRadius <= radius;

        const textBottoms: number[] = [];
        for (let i = 0, prev = -totalHeight / 2; i < textBBoxes.length; i++) {
            const bbox = textBBoxes[i];
            const bottom = bbox.height + prev + getMarginTop(i);
            textBottoms.push(bottom);
            prev = bottom + getMarginBottom(i);
        }
        this.innerLabelsSelection.each((text, _datum, index) => {
            text.visible = labelsVisible;
            text.y = textBottoms[index];
        });
    }

    override getTooltipContent(datumIndex: _ModuleSupport.DatumIndex): _ModuleSupport.TooltipContent | undefined {
        const { id: seriesId, options, ctx } = this;
        const { labelKey, secondaryLabelKey, childrenKey, sizeKey, sizeName, colorKey, colorName, tooltip } = options;
        const { formatManager } = ctx;
        const nodeDatum = this.dfsFind(datumIndex);
        if (nodeDatum == null) return;
        const { datum, depth } = nodeDatum;
        if (datum == null || depth == null) return;

        const data: _ModuleSupport.TooltipContentDataRow[] = [];
        const suppressFieldDotNotation = this.data?.suppressFieldDotNotation ?? false;

        const datumSize = sizeKey == null ? undefined : readDatumKey(datum, sizeKey, suppressFieldDotNotation);
        if (datumSize != null) {
            const sizeDomain = [0, this.rootNode?.sumSize ?? 0];
            const content = formatManager.format(this.callWithContext.bind(this), {
                type: 'number',
                value: datumSize,
                datum,
                seriesId,
                legendItemName: undefined,
                key: sizeKey,
                source: 'tooltip',
                property: 'size',
                boundSeries: this.getFormatterContext('size'),
                domain: sizeDomain,
                fractionDigits: undefined,
                visibleDomain: undefined,
            });
            data.push({
                label: sizeName,
                fallbackLabel: this.keyName(sizeKey!),
                value: content ?? formatValue(datumSize),
            });
        }

        const datumColor = colorKey == null ? undefined : readDatumKey(datum, colorKey, suppressFieldDotNotation);
        if (datumColor != null) {
            const { colorDomain } = this;
            let content: string | undefined;
            let binLabel: string | undefined;
            if (!this.isInvalidColor(colorKey!, datumColor)) {
                content = formatManager.format(this.callWithContext.bind(this), {
                    type: 'number',
                    value: datumColor,
                    datum,
                    seriesId,
                    legendItemName: undefined,
                    key: colorKey,
                    source: 'tooltip',
                    property: 'color',
                    boundSeries: this.getFormatterContext('color'),
                    domain: colorDomain,
                    fractionDigits: undefined,
                    visibleDomain: undefined,
                });
                binLabel = findDiscreteColorBinLabel(
                    this.colorScale,
                    options.colorScale.fills,
                    datumColor,
                    formatValue
                );
            }
            data.push({
                label: colorName,
                fallbackLabel: this.keyName(colorKey!),
                value: content ?? binLabel ?? formatValue(datumColor),
            });
        }

        const format: Required<NormalisedSunburstSeriesStyle> = this.getItemStyle(
            { ...nodeDatum, colorValue: datumColor ?? nodeDatum.colorValue } as SunburstNode,
            false
        );

        const color = format.fill;

        const markerStyle = {
            shape: 'square' as const,
            fill: color,
            fillOpacity: 1,
            stroke: undefined,
            strokeWidth: 0,
            ...SOLID_STROKE_STYLE,
        };

        if (isGradientFill(markerStyle.fill)) {
            markerStyle.fill = { ...markerStyle.fill, gradient: 'linear', rotation: 0, reverse: false };
        }

        return this.formatTooltipWithContext(
            tooltip,
            {
                title: labelKey == null ? undefined : readDatumKey(datum, labelKey, suppressFieldDotNotation),
                symbol: {
                    marker: markerStyle,
                },
                data,
            },
            {
                seriesId,
                datum,
                title: undefined,
                depth,
                labelKey,
                secondaryLabelKey,
                childrenKey,
                sizeKey,
                sizeName,
                colorKey,
                colorName,
                ...withoutCasts(format),
            }
        );
    }

    override createNodeData() {
        return undefined;
    }

    /**
     * The centre region of the series, resolved by the last layout pass: the hole carved by
     * `innerRadiusRatio`/`innerRadiusSize`, or `null` when neither carves one.
     */
    resolveCentreCircle(): { radius: number } | null {
        return this.centreCircle;
    }

    protected override pickNodeClosestDatum(point: Point): _ModuleSupport.SeriesNodePickMatch | undefined {
        return this.pickNodeNearestDistantObject(point, this.datumSelection.nodes());
    }

    protected override pickNodesInBBoxPredicate() {
        return _ModuleSupport.pickSectorsInBBoxPredicate(this);
    }

    protected override animateEmptyUpdateReady() {
        fromToMotion<SunburstNode, ScalableGroup<SunburstNode>, Pick<ScalableGroup, 'scalingX' | 'scalingY'>>(
            this.id,
            'nodes',
            this.ctx.animationManager,
            [this.scalingGroup] as any,
            {
                toFn() {
                    return { scalingX: 1, scalingY: 1 };
                },
                fromFn() {
                    return { scalingX: 0, scalingY: 0 };
                },
            }
        );
    }

    protected override computeFocusBounds(node: Sector): Path | undefined {
        return node;
    }

    protected override hasItemLabels(): boolean {
        const { label, secondaryLabel } = this.options;
        return label.enabled || secondaryLabel.enabled;
    }

    protected override hasItemStylers(): boolean {
        return this.isSelectionEnabled() || this.options.itemStyler != null || this.options.label.itemStyler != null;
    }
}
