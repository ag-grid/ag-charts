import { type AgItemShadowStyle, _ModuleSupport } from 'ag-charts-community';
import {
    BBox,
    type CallbackParamRules,
    type DynamicContext,
    type LabelAvoidance,
    type LabelLineLayout,
    type NormalisedChordSeriesLinkStyle,
    type NormalisedChordSeriesNodeStyle,
    type NormalisedChordSeriesOwnOptions,
    type PlacedLabel,
    type PointLabelDatum,
    type RequireOptional,
    Sector,
    SectorGlowRing,
    addSectorDatum,
    angleBetween,
    cachedTextMeasurer,
    evaluateBezier,
    fitLabelText,
    getMinOuterRectSize,
    measureLabelText,
    normalizeAngle360,
    resolveLabelFit,
    toDegrees,
    toPlainText,
    wrapText,
} from 'ag-charts-core';
import type { FontOptions, Path, Selection, TransformableText } from 'ag-charts-core';
import type { AgChordSeriesLabelFormatterParams, AgChordSeriesNodeItemStylerParams } from 'ag-charts-types';

import { type FlowLinkDatumIndex, type FlowNodeDatumIndex, toFlowNodeOffset } from '../flow-proportion/flowDatumIndex';
import {
    type FlowProportionLinkDatum,
    type FlowProportionNodeDatum,
    FlowProportionSeries,
    type FlowProportionSeriesContext,
} from '../flow-proportion/flowProportionSeries';
import { FLOW_PART_STYLE_KEYS, type FlowPart } from '../flow-proportion/flowProportionUtil';
import { ChordLink, type ChordLinkNodeEdge, bezierControlPoints } from './chordLink';

const { SeriesNodePickMode, createDatumId, expandLabelBoxExtent, getShapeStyle, getLabelStyles, labelHasBox } =
    _ModuleSupport;

type ChordPartStyle = Required<NormalisedChordSeriesNodeStyle> &
    Pick<Required<NormalisedChordSeriesLinkStyle>, 'tension'>;

interface ChordNodeDatum extends FlowProportionNodeDatum<ChordNodeDatum, ChordLinkDatum> {
    centerX: number;
    centerY: number;
    innerRadius: number;
    outerRadius: number;
    startAngle: number;
    endAngle: number;
}
interface ChordLinkDatum extends FlowProportionLinkDatum<ChordNodeDatum, ChordLinkDatum> {
    centerX: number;
    centerY: number;
    radius: number;
    startAngle1: number;
    endAngle1: number;
    startAngle2: number;
    endAngle2: number;
}

type ChordDatum = ChordLinkDatum | ChordNodeDatum;

interface ChordNodeLabelDatum {
    id: string;
    text: string;
    centerX: number;
    centerY: number;
    angle: number;
    radius: number;
    size: number;
    nodeDatum: ChordNodeDatum;
    datumIndex: _ModuleSupport.DatumIndex;
    hidden: boolean;
}

interface ChordPlacedLabelDatum extends PointLabelDatum {
    readonly target: ChordNodeLabelDatum;
}

function placedLabelTarget(placed: PlacedLabel<unknown>): ChordNodeLabelDatum {
    return (placed.datum as ChordPlacedLabelDatum).target;
}

// Node labels give way only to each other.
const NODE_LABEL_COLLISIONS: LabelAvoidance = {
    marker: false,
    label: true,
    shape: false,
    seriesArea: false,
    axisLabel: false,
};

interface ChordNodeDataContext extends FlowProportionSeriesContext<
    ChordNodeDatum,
    ChordLinkDatum,
    ChordNodeLabelDatum
> {}

const nodeMidAngle = (node: ChordNodeDatum) => node.startAngle + angleBetween(node.startAngle, node.endAngle) / 2;
/** The lines a label collides by, drawn from its anchor outward or inward; a boxed label has none. */
function chordLabelLines(style: Parameters<typeof labelHasBox>[0] & FontOptions, readsOutward: boolean) {
    if (labelHasBox(style)) return undefined;
    const layout: LabelLineLayout = { font: style, align: readsOutward ? 'left' : 'right' };
    return layout;
}

export class ChordSeries extends FlowProportionSeries<
    ChordNodeDatum,
    ChordLinkDatum,
    ChordNodeLabelDatum,
    NormalisedChordSeriesOwnOptions,
    Sector<ChordNodeDatum>,
    ChordLink<ChordLinkDatum>
> {
    static override readonly className = 'ChordSeries';
    static readonly type = 'chord' as const;

    private readonly glowRing = new SectorGlowRing();

    constructor(moduleCtx: DynamicContext<_ModuleSupport.ChartRegistry>) {
        super({
            moduleCtx,
            pickModes: [SeriesNodePickMode.NEAREST_NODE, SeriesNodePickMode.EXACT_SHAPE_MATCH],
            usesPlacedLabels: true,
        });
    }

    private isLabelEnabled() {
        return (this.options.labelKey != null || this.nodes == null) && this.options.label.enabled;
    }

    protected linkFactory() {
        return new ChordLink<ChordLinkDatum>();
    }

    protected nodeFactory() {
        return new Sector<ChordNodeDatum>();
    }

    private readonly nodeStyleView = this.createPartStyleView('node', [...FLOW_PART_STYLE_KEYS, 'cornerRadius']);
    private readonly linkStyleView = this.createPartStyleView('link', [...FLOW_PART_STYLE_KEYS, 'tension']);

    private createPartStyleView(part: FlowPart, styleKeys: ReadonlyArray<keyof ChordPartStyle>) {
        const series = this;
        return this.ctx.optionsGraphService.styleView<ChordPartStyle>({
            get options() {
                return series.options;
            },
            get optionsPath() {
                return ['series', `${series.declarationOrder}`, part];
            },
            get styleOptions() {
                return series.options[part];
            },
            styleKeys,
            series,
        });
    }

    /** The style of one node or link, its palette colours cycled by the source node offset. */
    private partStyle(
        part: FlowPart,
        datumIndex: number | undefined,
        fromNodeDatumIndex: FlowNodeDatumIndex,
        isHighlight: boolean,
        stylerParams?: (style: ChordPartStyle, highlightState: _ModuleSupport.HighlightState) => object
    ) {
        const { fills, strokes, fillGradientDefaults, fillPatternDefaults, fillImageDefaults } = this.options;
        const partOptions = this.options[part];
        const view = part === 'node' ? this.nodeStyleView : this.linkStyleView;

        const nodeOffset = toFlowNodeOffset(fromNodeDatumIndex);
        const activeHighlight = this.ctx.highlightManager?.getActiveHighlight();
        const highlightState = this.getHighlightState(activeHighlight, isHighlight, datumIndex);
        const selectionState = this.getDataSelectionState(datumIndex);
        const candidateState = this.getDataCandidacyState(datumIndex);
        const palette = {
            fill: partOptions.fill ?? fills[nodeOffset % fills.length],
            stroke: partOptions.stroke ?? strokes[nodeOffset % strokes.length],
        };
        const layered = view.itemLayered(
            datumIndex,
            isHighlight,
            highlightState,
            selectionState,
            candidateState,
            undefined,
            palette
        );
        let style = getShapeStyle(view.finish(layered), fillGradientDefaults, fillPatternDefaults, fillImageDefaults);

        const { itemStyler } = partOptions;
        if (itemStyler != null && stylerParams != null && datumIndex != null) {
            const item = view.itemOverrides(
                itemStyler,
                createDatumId(datumIndex, part, isHighlight ? 'highlight' : 'node'),
                () => stylerParams(style, highlightState)
            );
            if (item != null) {
                style = getShapeStyle(
                    view.styleItem(
                        item,
                        layered,
                        datumIndex,
                        isHighlight,
                        highlightState,
                        selectionState,
                        candidateState,
                        palette
                    ),
                    fillGradientDefaults,
                    fillPatternDefaults,
                    fillImageDefaults
                );
            }
        }

        // The palette makes every path a fresh merge, so `style` is this call's own to set opacity on.
        const owned = style as ChordPartStyle & { opacity: number };
        owned.opacity = 1;
        return owned;
    }

    override createNodeData(): ChordNodeDataContext | undefined {
        const {
            id: seriesId,
            _nodeDataDependencies: { seriesRectWidth, seriesRectHeight } = { seriesRectWidth: 0, seriesRectHeight: 0 },
            options,
        } = this;
        const {
            fromKey,
            toKey,
            sizeKey,
            labelKey,
            label: { spacing: labelSpacing, maxWidth: labelMaxWidth },
            node: { width: nodeWidth, spacing: nodeSpacing },
        } = options;
        const centerX = seriesRectWidth / 2;
        const centerY = seriesRectHeight / 2;

        let labelData: ChordNodeLabelDatum[] = [];

        const { nodeGraph, links } = this.getNodeGraph(
            (node) => ({
                ...node,
                centerX,
                centerY,
                innerRadius: Number.NaN,
                outerRadius: Number.NaN,
                startAngle: Number.NaN,
                endAngle: Number.NaN,
            }),
            (link) => ({
                ...link,
                centerX,
                centerY,
                radius: Number.NaN,
                startAngle1: Number.NaN,
                endAngle1: Number.NaN,
                startAngle2: Number.NaN,
                endAngle2: Number.NaN,
            }),
            { includeCircularReferences: true }
        );

        const labelFit = resolveLabelFit(options.label, false);

        let totalSize = 0;
        for (const [id, { datum: node, linksBefore, linksAfter }] of nodeGraph.entries()) {
            const size =
                linksBefore.reduce((acc, { link }) => acc + link.size, 0) +
                linksAfter.reduce((acc, { link }) => acc + link.size, 0);
            if (size === 0) {
                nodeGraph.delete(id);
            } else {
                const { label } = options;
                node.size = size;
                totalSize += node.size;

                let labelText = label.enabled
                    ? this.getLabelText<AgChordSeriesLabelFormatterParams>(
                          node.label,
                          node.datum,
                          labelKey!,
                          'label',
                          [],
                          label,
                          { datum: node.datum, value: node.label, fromKey, toKey, sizeKey, size: node.size }
                      )
                    : undefined;
                if (labelText != null) {
                    labelText = fitLabelText(labelText, labelFit, label);
                }
                node.label = toPlainText(labelText);
            }
        }

        let labelInset = 0;
        if (this.isLabelEnabled()) {
            const measurer = cachedTextMeasurer(options.label);
            let maxMeasuredLabelWidth = 0;
            for (const { datum: node } of nodeGraph.values()) {
                const { id, label } = node;
                if (label == null) continue;

                const text = wrapText(label, {
                    maxWidth: labelMaxWidth,
                    font: options.label,
                    textWrap: 'never',
                });
                const { width } = measurer.measureLines(text);
                maxMeasuredLabelWidth = Math.max(width, maxMeasuredLabelWidth);

                labelData.push({
                    id,
                    text,
                    centerX,
                    centerY,
                    angle: Number.NaN,
                    radius: Number.NaN,
                    size: node.size,
                    datumIndex: node.datumIndex,
                    nodeDatum: node,
                    hidden: false,
                });
            }

            labelInset = maxMeasuredLabelWidth + labelSpacing;
        }

        const nodeCount = nodeGraph.size;
        let radius = Math.min(seriesRectWidth, seriesRectHeight) / 2 - nodeWidth - labelInset;
        let spacingSweep = nodeSpacing / radius;

        if (labelInset !== 0 && (nodeCount * spacingSweep >= 1.5 * Math.PI || radius <= 0)) {
            // Spacing taking up more than 3/4 the circle
            labelData = [];
            radius = Math.min(seriesRectWidth, seriesRectHeight) / 2 - nodeWidth;
            spacingSweep = nodeSpacing / radius;
        }

        if (nodeCount * spacingSweep >= 2 * Math.PI || radius <= 0) {
            this.ctx.logger.warnOnce('There was insufficient space to display the Chord Series.');
            return;
        }

        const innerRadius = radius;
        const outerRadius = radius + nodeWidth;

        const sizeScale = Math.max((2 * Math.PI - nodeCount * spacingSweep) / totalSize, 0);
        let nodeAngle = 0;
        for (const { datum: node } of nodeGraph.values()) {
            node.innerRadius = innerRadius;
            node.outerRadius = outerRadius;
            node.startAngle = nodeAngle;
            node.endAngle = nodeAngle + node.size * sizeScale;
            nodeAngle = node.endAngle + spacingSweep;

            const midR = (node.innerRadius + node.outerRadius) / 2;
            const midAngle = nodeMidAngle(node);
            node.midPoint = {
                x: node.centerX + midR * Math.cos(midAngle),
                y: node.centerY + midR * Math.sin(midAngle),
            };
        }

        const nodeData: ChordDatum[] = [];
        for (const { datum: node, linksBefore, linksAfter } of nodeGraph.values()) {
            const midAngle = nodeMidAngle(node);
            const combinedLinks = [
                ...linksBefore.map((l) => ({
                    link: l.link,
                    distance: angleBetween(nodeMidAngle(l.node.datum), midAngle),
                    after: false,
                })),
                ...linksAfter.map((l) => ({
                    link: l.link,
                    distance: angleBetween(nodeMidAngle(l.node.datum), midAngle),
                    after: true,
                })),
            ];

            let linkAngle = node.startAngle;
            for (const { link, after } of combinedLinks.toSorted((a, b) => a.distance - b.distance)) {
                const linkSweep = link.size * sizeScale;
                if (after) {
                    link.startAngle1 = linkAngle;
                    link.endAngle1 = linkAngle + linkSweep;
                } else {
                    link.startAngle2 = linkAngle;
                    link.endAngle2 = linkAngle + linkSweep;
                }
                linkAngle += link.size * sizeScale;
            }

            nodeData.push(node);
        }
        const { tension } = options.link;
        for (const link of links) {
            link.radius = radius;

            const outer = bezierControlPoints({
                radius,
                startAngle: link.startAngle1,
                endAngle: link.endAngle2,
                tension,
            });
            const inner = bezierControlPoints({
                radius,
                startAngle: link.startAngle2,
                endAngle: link.endAngle1,
                tension,
            });

            const outerX = evaluateBezier(...outer.x, 0.5);
            const outerY = evaluateBezier(...outer.y, 0.5);
            const innerX = evaluateBezier(...inner.x, 0.5);
            const innerY = evaluateBezier(...inner.y, 0.5);

            link.midPoint = {
                x: link.centerX + (outerX + innerX) / 2,
                y: link.centerY + (outerY + innerY) / 2,
            };

            nodeData.push(link);
        }

        for (const label of labelData) {
            const node = nodeGraph.get(label.id)?.datum;
            if (node == null) continue;
            label.radius = outerRadius + labelSpacing;
            label.angle = normalizeAngle360(node.startAngle + angleBetween(node.startAngle, node.endAngle) / 2);
            label.datumIndex = node.datumIndex;
            label.nodeDatum = node;
        }
        labelData.sort((a, b) => a.angle - b.angle);

        return {
            itemId: seriesId,
            nodeData,
            labelData,
        };
    }

    override getLabelData(): PointLabelDatum[] {
        if (!this.isLabelEnabled()) return [];
        const { label } = this.options;
        const params = this.makeLabelFormatterParams();
        const sharedPadding = expandLabelBoxExtent(label);
        const outwardLines = chordLabelLines(label, true);
        const inwardLines = chordLabelLines(label, false);
        const data: ChordPlacedLabelDatum[] = [];
        for (const target of this.contextNodeData?.labelData ?? []) {
            const { text, centerX, centerY, radius, angle } = target;
            params.size = target.size;
            const style = getLabelStyles(this, undefined, params, label, false, undefined);
            if (!style.enabled) continue;
            const shared = style === label;
            const padding = shared ? sharedPadding : expandLabelBoxExtent(style);
            const measured = measureLabelText(text, style);
            const width = measured.width + padding.left + padding.right;
            const height = measured.height + padding.top + padding.bottom;
            const readsOutward = Math.cos(angle) >= 0;
            const sharedLines = readsOutward ? outwardLines : inwardLines;
            const lineLayout = shared ? sharedLines : chordLabelLines(style, readsOutward);
            const rotation = readsOutward ? angle : angle - Math.PI;
            // Box centre from the anchor, along and across the text as it reads.
            const along = readsOutward ? width / 2 - padding.left : padding.right - width / 2;
            const across = (padding.bottom - padding.top) / 2;
            const cos = Math.cos(rotation);
            const sin = Math.sin(rotation);
            const x = centerX + radius * Math.cos(angle);
            const y = centerY + radius * Math.sin(angle);
            const boxX = x + along * cos - across * sin;
            const boxY = y + along * sin + across * cos;
            const rotationDeg = toDegrees(rotation);
            const footprint = getMinOuterRectSize(rotationDeg, width, height);
            const box = {
                x: boxX - footprint.width / 2,
                y: boxY - footprint.height / 2,
                width: footprint.width,
                height: footprint.height,
            };
            data.push({
                point: { x, y, size: 0 },
                label: { text, width, height },
                anchor: undefined,
                placement: undefined,
                alwaysShow: false,
                avoid: NODE_LABEL_COLLISIONS,
                positionedCandidates: [{ box, unbounded: true, rotation: rotationDeg, orientedCollision: true }],
                lineLayout,
                target,
            });
        }
        return data;
    }

    override updatePlacedLabelData(placed: PlacedLabel<unknown>[]) {
        for (const target of this.contextNodeData?.labelData ?? []) {
            target.hidden = true;
        }
        for (const label of placed) {
            placedLabelTarget(label).hidden = false;
        }
        this.updateLabelNodes({ labelSelection: this.labelSelection });
    }

    protected updateLabelSelection(opts: {
        labelData: ChordNodeLabelDatum[];
        labelSelection: Selection<ChordNodeLabelDatum, TransformableText<ChordNodeLabelDatum>>;
    }) {
        const labels = this.isLabelEnabled() ? opts.labelData : [];
        return opts.labelSelection.update(labels);
    }

    protected updateLabelNodes(opts: {
        labelSelection: Selection<ChordNodeLabelDatum, TransformableText<ChordNodeLabelDatum>>;
    }) {
        const params = this.makeLabelFormatterParams();
        const activeHighlightDatum = this.getHighlightedDatum();
        opts.labelSelection.each((label, labelNodeDatum) => {
            const { size, text, centerX, centerY, radius, angle, datumIndex, nodeDatum, hidden } = labelNodeDatum;
            if (hidden) {
                label.visible = false;
                return;
            }
            params.size = size;
            const isHighlight = this.isLabelHighlighted(nodeDatum, activeHighlightDatum);
            const highlightStyle = this.getHighlightStyle(isHighlight, datumIndex);
            const style = getLabelStyles(
                this,
                undefined,
                params,
                this.options.label,
                isHighlight,
                activeHighlightDatum
            );
            if (!style.enabled) {
                label.visible = false;
                return;
            }
            const { fontStyle, fontWeight, fontSize, fontFamily, lineHeight, color: fill } = style;
            label.visible = true;
            label.translationX = centerX + radius * Math.cos(angle);
            label.translationY = centerY + radius * Math.sin(angle);
            label.text = text;
            label.fill = fill;
            label.fontStyle = fontStyle;
            label.fontWeight = fontWeight;
            label.fontSize = fontSize;
            label.fontFamily = fontFamily;
            label.lineHeight = lineHeight;
            label.textBaseline = 'middle';
            if (Math.cos(angle) >= 0) {
                label.textAlign = 'left';
                label.rotation = angle;
            } else {
                label.textAlign = 'right';
                label.rotation = angle - Math.PI;
            }
            const opacity = this.getLabelOpacity(nodeDatum, activeHighlightDatum, isHighlight, highlightStyle.opacity);
            label.opacity = opacity;
            label.fillOpacity = opacity;
            label.setBoxing(style);
        });
    }

    private makeLabelFormatterParams(): AgChordSeriesLabelFormatterParams {
        const { toKey, fromKey, sizeKey } = this.options;
        return {
            toKey,
            fromKey,
            sizeKey,
            size: Number.NaN,
        } satisfies RequireOptional<AgChordSeriesLabelFormatterParams>;
    }

    protected updateNodeSelection(opts: {
        nodeData: ChordNodeDatum[];
        datumSelection: Selection<ChordNodeDatum, Sector<ChordNodeDatum>>;
    }) {
        return opts.datumSelection.update(opts.nodeData, undefined, (datum) => createDatumId(datum.type, datum.id));
    }

    protected override getNodeStyle(
        nodeDatum: Partial<ChordNodeDatum>,
        fromNodeDatumIndex: FlowNodeDatumIndex,
        isHighlight: boolean
    ) {
        const stylerParams =
            this.options.node.itemStyler == null
                ? undefined
                : (partStyle: ChordPartStyle) => this.makeItemStylerParams(nodeDatum, isHighlight, partStyle);
        const style = this.partStyle('node', nodeDatum.datumIndex, fromNodeDatumIndex, isHighlight, stylerParams);
        return style as Required<NormalisedChordSeriesNodeStyle> & { opacity: number } & AgItemShadowStyle;
    }

    private makeItemStylerParams(
        { datum, datumIndex, size = 0, label }: Partial<ChordNodeDatum>,
        isHighlight: boolean,
        style: Required<NormalisedChordSeriesNodeStyle>
    ) {
        const { id: seriesId } = this;
        const { fromKey, toKey, sizeKey } = this.options;

        const activeHighlight = this.ctx.highlightManager?.getActiveHighlight();
        const castState = this.getHighlightState(activeHighlight, isHighlight, datumIndex);
        const selectionState = this.getSelectionStateString(datumIndex);
        const candidateState = this.getCandidateStateString(datumIndex);
        const fill = this.filterItemStylerFillParams(style.fill) ?? style.fill;

        return {
            seriesId,
            datum,
            shadow: this.getStylerShadow(this.options.node.shadow, castState),
            glow: this.getStylerGlow(this.options.node.glow, castState),
            highlightState: _ModuleSupport.toHighlightString(castState),
            selectionState,
            candidateState,
            ...style,
            size,
            label,
            fill,
            fromKey,
            toKey,
            sizeKey,
        } satisfies CallbackParamRules<AgChordSeriesNodeItemStylerParams<unknown, unknown>>;
    }

    protected override getSeriesGlows() {
        const { node, link } = this.options;
        return [node.glow, link.glow];
    }

    protected updateNodeNodes(opts: {
        datumSelection: Selection<ChordNodeDatum, Sector<ChordNodeDatum>>;
        isHighlight: boolean;
        focusedDatum?: ChordNodeDatum | ChordLinkDatum;
    }) {
        const { datumSelection, isHighlight, focusedDatum } = opts;

        const fillBBox = this.getShapeFillBBox();
        const { shadow, glow } = this.options.node;
        const highlightedDatum = this.ctx.highlightManager?.getActiveHighlight();

        let glowing = false;
        datumSelection.each((sector, datum) => {
            const { datumIndex } = datum;
            const style = this.getNodeStyle(datum, datumIndex, isHighlight);

            sector.setStyleProperties(style, fillBBox);
            const castState = this.getItemCastState(highlightedDatum, isHighlight, datumIndex);
            const itemShadow =
                !isHighlight && this.isHoveredInPlace(datumIndex, castState)
                    ? this.getNodeStyle(datum, datumIndex, true).shadow
                    : style.shadow;
            sector.fillShadow =
                focusedDatum == null
                    ? this.resolveItemShadow(shadow, isHighlight, datumIndex, castState, undefined, itemShadow)
                    : undefined;
            sector.fillGlow =
                focusedDatum == null
                    ? this.resolveItemGlow(glow, isHighlight, datumIndex, castState, undefined, style.glow)
                    : undefined;

            sector.centerX = datum.centerX;
            sector.centerY = datum.centerY;
            sector.innerRadius = datum.innerRadius;
            sector.outerRadius = datum.outerRadius;
            sector.startAngle = datum.startAngle;
            sector.endAngle = datum.endAngle;
            sector.inset = sector.strokeWidth / 2;
            sector.cornerRadius = style.cornerRadius;
            glowing ||= !isHighlight && sector.fillGlow?.enabled === true;
        });

        if (glowing) {
            this.glowRing.endGlows(datumSelection, addSectorDatum, true);
        } else {
            this.glowRing.release();
        }
    }

    protected updateLinkSelection(opts: {
        nodeData: ChordLinkDatum[];
        datumSelection: Selection<ChordLinkDatum, ChordLink<ChordLinkDatum>>;
    }) {
        return opts.datumSelection.update(opts.nodeData, undefined, (datum) =>
            createDatumId(datum.type, datum.datumIndex, datum.fromNode.id, datum.toNode.id)
        );
    }

    protected override getLinkStyle(
        datum: ChordLinkDatum['datum'],
        datumIndex: FlowLinkDatumIndex,
        fromNodeDatumIndex: FlowNodeDatumIndex,
        isHighlight: boolean
    ) {
        const { id: seriesId, options } = this;
        const stylerParams =
            options.link.itemStyler == null
                ? undefined
                : (partStyle: ChordPartStyle, highlightState: _ModuleSupport.HighlightState) => ({
                      seriesId,
                      datum,
                      shadow: this.getStylerShadow(options.link.shadow, highlightState),
                      glow: this.getStylerGlow(options.link.glow, highlightState),
                      highlightState: _ModuleSupport.toHighlightString(highlightState),
                      ...partStyle,
                  });
        const style = this.partStyle('link', datumIndex, fromNodeDatumIndex, isHighlight, stylerParams);
        return style as Omit<ChordPartStyle, 'cornerRadius'> & { opacity: number } & AgItemShadowStyle;
    }

    /**
     * The inner outline of a node, with its corner radius resolved to what `Sector` will actually
     * draw. Undefined when the node has no rounding for a link end to follow.
     */
    private nodeEdge(node: ChordNodeDatum, cornerRadius: number): ChordLinkNodeEdge | undefined {
        const { strokeWidth } = this.options.node;
        const inset = strokeWidth / 2;
        const innerRadius = node.innerRadius > 0 ? node.innerRadius + inset : 0;
        const outerRadius = Math.max(node.outerRadius - inset, 0);

        if (cornerRadius <= 0 || innerRadius <= 0) return;

        // Mirrors the inner-corner clamp in scene/shape/sector.ts; sector's later scaling passes
        // cannot reduce it further as all four corner radii here are equal.
        const adjustedSweep = node.endAngle - node.startAngle - (2 * inset) / innerRadius;
        const cornerDistance = adjustedSweep > 0 ? 2 * innerRadius * Math.sin(adjustedSweep / 2) : 0;
        const radius = Math.floor(
            Math.max(0, Math.min(cornerRadius, cornerDistance / 2, (outerRadius - innerRadius) / 2))
        );
        if (radius <= 0) return;

        const centreRadius = innerRadius + radius;
        const cornerSweep = Math.asin(radius / centreRadius);
        const angleOffset = inset / centreRadius;
        return {
            innerRadius,
            cornerRadius: radius,
            startAngle: node.startAngle,
            endAngle: node.endAngle,
            startCentreAngle: node.startAngle + angleOffset + cornerSweep,
            endCentreAngle: node.endAngle - angleOffset - cornerSweep,
            cornerSweep,
        };
    }

    protected updateLinkNodes(opts: {
        datumSelection: Selection<ChordLinkDatum, ChordLink<ChordLinkDatum>>;
        isHighlight: boolean;
        focusedDatum?: ChordNodeDatum | ChordLinkDatum;
    }) {
        const { datumSelection, isHighlight, focusedDatum } = opts;

        const fillBBox = this.getShapeFillBBox();
        const { shadow, glow } = this.options.link;
        const highlightedDatum = this.ctx.highlightManager?.getActiveHighlight();

        // An itemStyler can vary cornerRadius per node, and the link must follow how the node is drawn.
        const nodeEdges = new Map<ChordNodeDatum, ChordLinkNodeEdge | undefined>();
        const nodeEdge = (node: ChordNodeDatum) => {
            if (!nodeEdges.has(node)) {
                const { cornerRadius } = this.getNodeStyle(node, node.datumIndex, false);
                nodeEdges.set(node, this.nodeEdge(node, cornerRadius));
            }
            return nodeEdges.get(node);
        };

        datumSelection.each((link, datum) => {
            const style = this.getLinkStyle(datum.datum, datum.datumIndex, datum.fromNode.datumIndex, isHighlight);

            link.centerX = datum.centerX;
            link.centerY = datum.centerY;
            link.radius = datum.radius;
            link.startAngle1 = datum.startAngle1;
            link.endAngle1 = datum.endAngle1;
            link.startAngle2 = datum.startAngle2;
            link.endAngle2 = datum.endAngle2;

            link.edge1 = nodeEdge(datum.fromNode);
            link.edge2 = nodeEdge(datum.toNode);

            link.tension = style.tension;
            link.setStyleProperties(style, fillBBox);
            const castState = this.getItemCastState(highlightedDatum, isHighlight, datum.datumIndex);
            const itemShadow =
                !isHighlight && this.isHoveredInPlace(datum.datumIndex, castState)
                    ? this.getLinkStyle(datum.datum, datum.datumIndex, datum.fromNode.datumIndex, true).shadow
                    : style.shadow;
            link.fillShadow =
                focusedDatum == null
                    ? this.resolveItemShadow(shadow, isHighlight, datum.datumIndex, castState, undefined, itemShadow)
                    : undefined;
            link.fillGlow =
                focusedDatum == null
                    ? this.resolveItemGlow(glow, isHighlight, datum.datumIndex, castState, undefined, style.glow)
                    : undefined;
        });
    }

    private getShapeFillBBox(): _ModuleSupport.ShapeFillBBox {
        const width = this._nodeDataDependencies?.seriesRectWidth ?? 0;
        const height = this._nodeDataDependencies?.seriesRectHeight ?? 0;
        const size = Math.min(width, height);
        const x = (width - size) / 2;
        const y = (height - size) / 2;
        const bbox = new BBox(x, y, width, height);
        return { series: bbox, axis: bbox };
    }

    protected computeFocusBounds(node: Sector | ChordLink): BBox | Path | undefined {
        return node;
    }

    protected override hasItemStylers(): boolean {
        const { node, link, label } = this.options;
        return (
            this.isSelectionEnabled() || node.itemStyler != null || link.itemStyler != null || label.itemStyler != null
        );
    }
}
