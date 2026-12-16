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
    type FittedLabelStack,
    Group,
    ItemOutlines,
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
    SectorOutline,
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

/** How far out the near side of a parallel label may sit: from half a turn up, the drawn straight edges sit in front of the centre. */
function parallelNearSide({ sweep, innerRadius, radialEdgeInset }: SunburstLabelRing) {
    return sweep < Math.PI ? innerRadius : Math.max(innerRadius, radialEdgeInset);
}

/** How far from the centre the middle of a stack of the given size sits, in the form it is drawn in. */
function sectorLabelCentreRadius(
    ring: SunburstLabelRing,
    labelPlacement: LabelPlacement,
    width: number,
    height: number,
    fitted: boolean
) {
    switch (labelPlacement) {
        case LabelPlacement.CenterCircle:
            return 0;
        case LabelPlacement.Parallel:
            // A stack is fitted from the middle of the ring, where it has most room either side, then drawn optically centred.
            return fitted ? parallelCentreRadius(ring, width, height) : (parallelNearSide(ring) + ring.outerRadius) / 2;
        case LabelPlacement.Perpendicular:
            return perpendicularCentreRadius(ring, width, height, fitted);
    }
}

function parallelCentreRadius(ring: SunburstLabelRing, width: number, height: number) {
    const { outerRadius, fullOuterRadius, radiusScale } = ring;
    const opticalCentering = 0.58; // Between 0 and 1 - there's no maths behind this, just what visually looks good
    const idealRadius = fullOuterRadius - (radiusScale - height) * opticalCentering;
    const minimumRadius = parallelNearSide(ring) + height;
    // A label kept by `collision.alwaysShow` can be wider than the sector's outer chord.
    const maximumRadius = Math.sqrt(Math.max(0, outerRadius ** 2 - (width / 2) ** 2));
    // The stack is drawn inwards from its far side.
    return Math.min(Math.max(idealRadius, minimumRadius), maximumRadius) - height / 2;
}

// OPTIMIZATION: scratch for the sector geometry each candidate, and each re-aim of one in a solve, reads.
const radialOutline = new SectorOutline();
const radialSpan: [number, number] = [0, 0];

/**
 * How far out the middle of a perpendicular stack sits: at the ring's middle where the sector holds it there, else
 * against the outer arc. A stack too big for the sector is fitted from where the sector has most room, so it can be
 * cut to that room; once `fitted`, it is still too big, and overflows the ring's middle evenly.
 */
function perpendicularCentreRadius(ring: SunburstLabelRing, width: number, height: number, fitted: boolean) {
    const { innerRadius, outerRadius, radialEdgeInset, sweep } = ring;
    // The sector turned so its bisector runs out along the x-axis.
    radialOutline.set(0, 0, { startAngle: -sweep / 2, endAngle: sweep / 2, innerRadius, outerRadius, radialEdgeInset });
    const middle = (innerRadius + outerRadius) / 2;
    if (!radialOutline.spanAcross(-height / 2, height / 2, middle, 0, radialSpan)) {
        return fitted ? middle : Math.max(middle, outerRadius - width / 2);
    }
    const [near, far] = radialSpan;
    if (ring.wedge) return (near + far) / 2;
    if (width >= far - near) return fitted ? middle : (near + far) / 2;
    return near + width / 2 > middle ? far - width / 2 : Math.min(middle, far - width / 2);
}

/** How wide a stack's widest block is at its natural size. */
function naturalStackWidth(blocks: readonly LabelStackBlock[]) {
    let width = 0;
    for (const { fit } of blocks) {
        const padding = fit.boxPadding ?? NO_PADDING;
        width = Math.max(width, measureLabelText(fit.text, fit.font).width + padding.left + padding.right);
    }
    return width;
}

/**
 * How wide the widest `height` tall stack the sector holds can be in a form: across the sector for a perpendicular
 * stack, and for a parallel one as near the centre as it may sit, where the outer arc is widest.
 */
function sectorFormRoom(ring: SunburstLabelRing, labelPlacement: LabelPlacement, height: number) {
    const { innerRadius, outerRadius, radialEdgeInset, sweep } = ring;
    const parallel = labelPlacement === LabelPlacement.Parallel;
    // The sector turned so its bisector runs out along the x-axis for a perpendicular stack, or up for a parallel one.
    const bisector = parallel ? -Math.PI / 2 : 0;
    radialOutline.set(0, 0, {
        startAngle: bisector - sweep / 2,
        endAngle: bisector + sweep / 2,
        innerRadius,
        outerRadius,
        radialEdgeInset,
    });
    const nearSide = parallelNearSide(ring);
    const found = parallel
        ? radialOutline.spanAcross(-nearSide - height, -nearSide, 0, 0, radialSpan)
        : radialOutline.spanAcross(-height / 2, height / 2, (innerRadius + outerRadius) / 2, 0, radialSpan);
    return found ? radialSpan[1] - radialSpan[0] : 0;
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
        const layered = styleView.layer(highlightState, selectionState, candidateState, undefined, datumStyle);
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
        return styleView.layerItem(item, layered, highlightState, selectionState, candidateState, datumStyle);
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
        return this.ctx.optionsGraphService.styleView<ItemStyle, HierarchyHighlightState>({
            get options() {
                return series.options;
            },
            get optionsPath() {
                return ['series', `${series.declarationOrder}`];
            },
            styleKeys: ITEM_STYLE_KEYS,
            styleDefaults: { opacity: 1 },
            highlightStyle: (state) =>
                series.getHierarchyHighlightStyles(SUNBURST_SLOT, state, series.options.highlight),
            series,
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
                labelValue = this.getLabelText<AgSunburstSeriesLabelFormatterParams>(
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
                secondaryLabelValue = this.getLabelText<AgSunburstSeriesLabelFormatterParams>(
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
        this.highlightSelection.each((rect, datum) => {
            updateSector(datum, rect, true);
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
        this.labelOutlineCount = 0;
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
        const spacing = label.spacing ?? 0;
        return {
            point: { x: 0, y: 0, size: 0 },
            label: { text: fit.text, width, height },
            fit,
            stack: { blocks, spacing },
            anchor: undefined,
            placement: undefined,
            neverDrop: blocks.some((block) => block.fit.fitOverflow != null),
            positionedCandidates: this.sectorLabelCandidates(
                ring,
                naturalStackWidth(blocks),
                naturalStackHeight(blocks, spacing)
            ),
            node,
            tags,
        };
    }

    // The outline each node's labels are fitted to, one per label datum of the current solve.
    private readonly labelOutlines = new ItemOutlines(() => new SectorOutline());
    private labelOutlineCount = 0;

    /**
     * The forms a sector's labels can take, each centred where a stack of the natural size is drawn in it,
     * the form whose sector holds a wider stack of that height first.
     */
    private sectorLabelCandidates(
        ring: SunburstLabelRing,
        naturalWidth: number,
        naturalHeight: number
    ): SunburstLabelCandidate[] {
        const outline = this.sectorLabelOutline(ring);
        const candidate = (labelPlacement: LabelPlacement) =>
            this.sectorLabelCandidate(ring, labelPlacement, outline, naturalWidth, naturalHeight);
        if (ring.centreCircle) return [candidate(LabelPlacement.CenterCircle)];

        const parallel = candidate(LabelPlacement.Parallel);
        if (!ring.wedge && ring.sweep >= Math.PI / 4) return [parallel];

        const perpendicular = [candidate(LabelPlacement.Perpendicular)];
        if (!ring.wedge) {
            // Tried first and wins ties on dropped text: a label moves outwards only to keep more of it.
            perpendicular.unshift(this.centredPerpendicularCandidate(ring, outline));
        }
        const parallelRoom = sectorFormRoom(ring, LabelPlacement.Parallel, naturalHeight);
        return parallelRoom >= sectorFormRoom(ring, LabelPlacement.Perpendicular, naturalHeight)
            ? [parallel, ...perpendicular]
            : [...perpendicular, parallel];
    }

    /** A perpendicular stack held on the ring's middle radius, fitted to the room symmetric about it there. */
    private centredPerpendicularCandidate(ring: SunburstLabelRing, outline: SectorOutline): SunburstLabelCandidate {
        const { translationX: centreX, translationY: centreY } = this.contentGroup;
        const { theta, innerRadius, outerRadius } = ring;
        const radius = (innerRadius + outerRadius) / 2;
        const x = centreX + Math.cos(theta) * radius;
        const y = centreY + Math.sin(theta) * radius;
        const anchor: OrientationAnchor = { x, y, textAlign: 'center', textBaseline: 'middle' };
        return {
            box: { x, y, width: 0, height: 0 },
            region: { x: 0, y: 0, width: 2 * centreX, height: 2 * centreY },
            flushToRegion: false,
            unbounded: true,
            rotation: (theta * 180) / Math.PI,
            fitTo: { outline, anchor, padding: NO_PADDING, boxed: false, anchored: true },
            labelPlacement: LabelPlacement.Perpendicular,
            rankByDroppedText: true,
        };
    }

    private sectorLabelOutline(ring: SunburstLabelRing): SectorOutline {
        const { translationX: centreX, translationY: centreY } = this.contentGroup;
        // The ring's angles are the node's; drawn sectors are turned so the first starts at 12 o'clock.
        const angleOffset = ring.theta - (ring.startAngle + ring.endAngle) / 2;
        return this.labelOutlines.at(this.labelOutlineCount++).set(centreX, centreY, {
            startAngle: ring.startAngle + angleOffset,
            endAngle: ring.endAngle + angleOffset,
            innerRadius: ring.innerRadius,
            outerRadius: ring.outerRadius,
            radialEdgeInset: ring.radialEdgeInset,
        });
    }

    private sectorLabelCandidate(
        ring: SunburstLabelRing,
        labelPlacement: LabelPlacement,
        outline: SectorOutline,
        naturalWidth: number,
        naturalHeight: number
    ): SunburstLabelCandidate {
        const { translationX: centreX, translationY: centreY } = this.contentGroup;
        const { theta } = ring;
        const cos = Math.cos(theta);
        const sin = Math.sin(theta);
        // The stack is re-aimed where the form draws a stack of its fitted size.
        const centreFor = (width: number, height: number) => {
            const radius = sectorLabelCentreRadius(ring, labelPlacement, width, height, true);
            return { x: centreX + cos * radius, y: centreY + sin * radius };
        };
        const radius = sectorLabelCentreRadius(ring, labelPlacement, naturalWidth, naturalHeight, false);
        const x = centreX + cos * radius;
        const y = centreY + sin * radius;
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
            // A label is drawn on its sector's bisector, so it is neither slid off it nor dropped for leaving the series area.
            flushToRegion: false,
            unbounded: true,
            rotation: (rotation * 180) / Math.PI,
            fitTo: { outline, anchor, centreFor, padding: NO_PADDING, boxed: false },
            labelPlacement,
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
            const candidate = placedLabel.candidate as SunburstLabelCandidate;
            this.writeSectorLabels(placedLabel.datum as SunburstPlacedLabelDatum, candidate, placedLabel);
        }
        this.updateLabelNodes();
    }

    private writeSectorLabels(
        { node, tags, stack: labelStack }: SunburstPlacedLabelDatum,
        candidate: SunburstLabelCandidate,
        placed: PlacedLabel<unknown>
    ) {
        const { ring } = node;
        const stack = placed.stack;
        if (ring == null || stack == null) return;
        const { labelPlacement } = candidate;
        // How far out the stack's middle was placed, along the sector's bisector.
        const { anchor } = candidate.fitTo!;
        const { translationX: centreX, translationY: centreY } = this.contentGroup;
        const dx = anchor.x + (placed.offsetX ?? 0) - centreX;
        const dy = anchor.y + (placed.offsetY ?? 0) - centreY;
        const centreRadius = dx * Math.cos(ring.theta) + dy * Math.sin(ring.theta);
        const radius = labelPlacement === LabelPlacement.Parallel ? centreRadius + stack.height / 2 : centreRadius;
        const layouts = this.sectorLabelLayouts(ring, tags, labelStack, labelPlacement, stack, radius);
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
        stack: FittedLabelStack,
        labelRadius: number
    ): (LabelLayout | undefined)[] {
        const { theta } = ring;

        const top = Math.sin(theta) >= 0;
        const right = Math.cos(theta) >= 0;
        const circleQuarter =
            (top ? CircleQuarter.Top : CircleQuarter.Bottom) & (right ? CircleQuarter.Right : CircleQuarter.Left);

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
        const path = ['series', `${this.declarationOrder}`, key];
        const style = getLabelStyles(this, node, this.labelFormatterParams(node), props, false, undefined, path);
        return autoSizedLabelFit(text, styledLabelFont(props, style), expandLabelBoxExtent(style), labelHasBox(style));
    }

    private updateLabelNodes() {
        const highlightedNode = this.getActiveHighlightNode();
        const labelPath = ['series', `${this.declarationOrder}`, 'label'];
        const secondaryLabelPath = ['series', `${this.declarationOrder}`, 'secondaryLabel'];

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
            const content = formatManager.format(this.callWithContext.bind(this), {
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
            const binLabel = findDiscreteColorBinLabel(
                this.colorScale,
                options.colorScale.fills,
                datumColor,
                formatValue
            );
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
