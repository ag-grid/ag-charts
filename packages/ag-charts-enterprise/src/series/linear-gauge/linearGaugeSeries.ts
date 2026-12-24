import { type AgActiveItemState, type AgLinearGaugeTargetPlacement, _ModuleSupport } from 'ag-charts-community';
import {
    BBox,
    type ChartAnimationPhase,
    type DynamicContext,
    Group,
    LinearScale,
    type NormalisedGaugeSeriesStyle,
    type NormalisedLinearGaugeLabelOptions,
    type NormalisedLinearGaugeSeriesOwnOptions,
    type NormalisedTextOrSegments,
    type PlacedLabel,
    type Point,
    PointerEvents,
    Rect,
    Selection,
    Text,
    TransformableText,
    cachedTextMeasurer,
    easeOut,
    findRangeExtent,
    firstCandidate,
    isArray,
    lineHeightAtSize,
    measureTextSegments,
    mergeDefaults,
    tickFormat,
    toArray,
    toNumberOrUndefined,
    toRadians,
    toTextString,
} from 'ag-charts-core';
import type { AgLinearGaugeLabelPlacement, AgNumericValue } from 'ag-charts-types';

import { formatWithContext } from '../../utils/formatter';
import { type GaugeAnimationStateMachine, createGaugeAnimationState } from '../gauge-util/animationState';
import { gaugeChartAriaLabel } from '../gauge-util/ariaLabel';
import { DatumUnion } from '../gauge-util/datumUnion';
import { getGaugeTooltipInfo } from '../gauge-util/gaugeTooltip';
import { NodeDataType } from '../gauge-util/gaugeTypes';
import { fadeInFns, formatLabel, getLabelText, pickGaugeLabelFont } from '../gauge-util/label';
import {
    type GaugeLabelPlacements,
    type GaugePointLabelDatum,
    type GaugeTargetDatumLabel,
    gaugeLabelPlacements,
    gaugeTargetMarkerObstacles,
    hideDroppedScaleLabels,
    layoutGaugeTargetLabel,
} from '../gauge-util/labelPlacement';
import { LineMarker, lineMarker } from '../gauge-util/lineMarker';
import { findGaugeNodeDatum, pickGaugeFocus, pickGaugeNearestDatum } from '../gauge-util/pick';
import { getGaugeSegments } from '../gauge-util/segmentation';
import { labelsHaveExplicitText, updateGaugeNodeSelection, updateGaugeTargetSelection } from '../gauge-util/selection';
import {
    type GaugeTarget,
    gaugeTargetAndScaleLabelData,
    gaugeTargetNodeStyle,
    resolveGaugeTargets,
    updateGaugeTargetLabelNodes,
} from '../gauge-util/target';
import { formatSingleLabel } from '../util/labelFormatter';
import type { LinearGaugeLabelDatum, LinearGaugeNodeDatum, LinearGaugeTargetDatum } from './linearGaugeTypes';
import {
    formatLinearGaugeLabels,
    getLinearGaugeBarStyle,
    getLinearGaugeScaleStyle,
    linearGaugeLabelDatum,
    prepareLinearGaugeSeriesAnimationFunctions,
    reservedLinearGaugeLabelPlacement,
    resetLinearGaugeSeriesResetRectFunction,
} from './linearGaugeUtil';

const {
    fromToMotion,
    resetMotion,
    SeriesNodePickMode,
    generateTicks,
    NiceMode,
    expandPlacementLabelBoxExtent,
    resolvePlacementLabelStyle,
} = _ModuleSupport;

type SeriesNodeDatum = _ModuleSupport.SeriesNodeDatum;

type Target = GaugeTarget<AgLinearGaugeTargetPlacement>;

/** The gauge's main-axis span as `scale.range` reads it; vertical gauges run `y0` (bottom) to `y1` (top). */
interface GaugeEdges {
    x0: number;
    x1: number;
    y0: number;
    y1: number;
}

type NodeRect = Pick<LinearGaugeNodeDatum, 'x0' | 'y0' | 'x1' | 'y1'>;
type NodeClip = Pick<LinearGaugeNodeDatum, 'clipX0' | 'clipY0' | 'clipX1' | 'clipY1'>;
type NodeCorners = Pick<
    LinearGaugeNodeDatum,
    'topLeftCornerRadius' | 'topRightCornerRadius' | 'bottomRightCornerRadius' | 'bottomLeftCornerRadius'
>;

/** What `createNodeData` works out once and every node it builds shares. */
interface GaugeNodeLayout {
    edges: GaugeEdges;
    barThickness: number;
    mainAxisSize: number;
    insets: Pick<LinearGaugeNodeDatum, 'horizontalInset' | 'verticalInset'>;
    barStyle: Required<NormalisedGaugeSeriesStyle>;
    scaleStyle: Required<NormalisedGaugeSeriesStyle>;
}

const unclipped: NodeClip = { clipX0: undefined, clipY0: undefined, clipX1: undefined, clipY1: undefined };

/** The side of the text to anchor so that it extends in the direction of `component`, or its centre when perpendicular. */
function alignToward<T, C>(component: number, positive: T, negative: T, centre: C): T | C {
    if (Math.abs(component) < 1e-9) return centre;
    return component > 0 ? positive : negative;
}

function gaugeEdgesBBox({ x0, x1, y0, y1 }: GaugeEdges) {
    return new BBox(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
}

interface LinearGaugeNodeDataContext extends _ModuleSupport.SeriesNodeDataContext<
    LinearGaugeNodeDatum,
    LinearGaugeLabelDatum
> {
    tickData: _ModuleSupport.TickDatum[];
    targetData: LinearGaugeTargetDatum[];
    scaleData: LinearGaugeNodeDatum[];
}

const horizontalTargetPlacementRotation: Record<AgLinearGaugeTargetPlacement, number> = {
    before: 180,
    middle: 0,
    after: 0,
};
const verticalTargetPlacementRotation: Record<AgLinearGaugeTargetPlacement, number> = {
    before: 90,
    middle: 0,
    after: -90,
};

export class LinearGaugeSeries extends _ModuleSupport.Series<
    LinearGaugeNodeDatum,
    NormalisedLinearGaugeSeriesOwnOptions,
    LinearGaugeLabelDatum,
    LinearGaugeNodeDataContext
> {
    static override readonly className = 'LinearGaugeSeries';
    static readonly type = 'linear-gauge' as const;

    override readonly navigatesWithinSeries = true;

    private seriesRect = BBox.NaN;
    private gaugeRect = BBox.NaN;

    public scale = new LinearScale();

    public get range(): [number, number] {
        return this.horizontal ? [0, this.gaugeRect.width] : [0, this.gaugeRect.height];
    }
    public originX = 0;
    public originY = 0;
    get horizontal() {
        return this.options.direction === 'horizontal';
    }

    private readonly scaleGroup = this.contentGroup.appendChild(new Group({ name: 'scaleGroup' }));
    private readonly itemGroup = this.contentGroup.appendChild(new Group({ name: 'itemGroup' }));
    private readonly itemTargetGroup = this.contentGroup.appendChild(new Group({ name: 'itemTargetGroup' }));
    private readonly itemTargetLabelGroup = this.contentGroup.appendChild(new Group({ name: 'itemTargetLabelGroup' }));
    private readonly itemLabelGroup = this.contentGroup.appendChild(new Group({ name: 'itemLabelGroup' }));
    private readonly highlightTargetGroup = this.highlightGroup.appendChild(
        new Group({ name: 'itemTargetLabelGroup' })
    );
    private readonly tickGroup = this.contentGroup.appendChild(new Group({ name: 'tickGroup' }));

    private scaleSelection = Selection.select<Rect<LinearGaugeNodeDatum>>(this.scaleGroup, () => this.nodeFactory());
    private datumSelection = Selection.select<Rect<LinearGaugeNodeDatum>>(this.itemGroup, () => this.nodeFactory());
    public targetSelection = Selection.select<_ModuleSupport.Marker<LinearGaugeTargetDatum>>(this.itemTargetGroup, () =>
        this.markerFactory()
    );
    private targetLabelSelection = Selection.select<Text<LinearGaugeTargetDatum>>(this.itemTargetLabelGroup, Text);
    private labelSelection = Selection.select<Text<LinearGaugeLabelDatum>>(this.itemLabelGroup, Text);
    private highlightTargetSelection = Selection.select<_ModuleSupport.Marker<LinearGaugeTargetDatum>>(
        this.highlightTargetGroup,
        () => this.markerFactory()
    );
    private tickSelection = Selection.select<TransformableText<_ModuleSupport.TickDatum>>(
        this.tickGroup,
        TransformableText
    );

    public datumUnion: DatumUnion<Rect<LinearGaugeNodeDatum>> = new DatumUnion();
    private readonly animationState: GaugeAnimationStateMachine;

    public contextNodeData?: LinearGaugeNodeDataContext;

    private labelPlacements: GaugeLabelPlacements = new Map();
    private labelFrame?: { label: AgNumericValue };
    private labelText?: NormalisedTextOrSegments;
    private finalLabelText?: { labelDatum: LinearGaugeLabelDatum; text: NormalisedTextOrSegments | undefined };

    constructor(moduleCtx: DynamicContext<_ModuleSupport.ChartRegistry>) {
        super({
            moduleCtx,
            pickModes: [SeriesNodePickMode.EXACT_SHAPE_MATCH, SeriesNodePickMode.NEAREST_NODE],
            usesPlacedLabels: true,
        });
        this.animationState = createGaugeAnimationState(this, () => this.animateReadyResize());

        this.scaleGroup.pointerEvents = PointerEvents.None;
        this.tickGroup.pointerEvents = PointerEvents.None;
    }

    override get hasData(): boolean {
        return true;
    }

    private nodeFactory(): Rect<LinearGaugeNodeDatum> {
        const rect = new Rect<LinearGaugeNodeDatum>();
        rect.crisp = true;
        return rect;
    }

    private markerFactory(): _ModuleSupport.Marker<LinearGaugeTargetDatum> {
        return new LineMarker<LinearGaugeTargetDatum>();
    }

    override processData() {
        this.nodeDataRefresh = true;

        this.animationState.transition('updateData');
    }

    public formatLabel(value: AgNumericValue) {
        return formatLabel(value, this.options.scale);
    }

    protected getShapeFillBBox(): _ModuleSupport.ShapeFillBBox {
        const { options, originX, originY, horizontal, scale } = this;
        const { thickness } = options;

        const length = findRangeExtent(scale.range);
        const bbox = new BBox(originX, originY, horizontal ? length : thickness, horizontal ? thickness : length);

        return {
            axis: bbox,
            series: bbox,
        };
    }

    private getTargetPoint(target: Target) {
        const { options, originX, originY, horizontal, scale, gaugeRect } = this;
        const { thickness } = options;
        const { value, placement, spacing, size } = target;

        const mainOffset = scale.convert(value);

        let crossOffset: number;
        switch (placement) {
            case 'before':
                crossOffset = -(spacing + size / 2);
                break;
            case 'after':
                crossOffset = thickness + spacing + size / 2;
                break;
            default:
                crossOffset = thickness / 2;
                break;
        }

        return {
            x: originX + gaugeRect.x + (horizontal ? mainOffset : crossOffset),
            y: originY + gaugeRect.y + (horizontal ? crossOffset : mainOffset),
        };
    }

    private getTargetLabel(target: Target): GaugeTargetDatumLabel {
        const { size, placement, label } = target;
        const { spacing, color: fill } = label;

        const offset = size / 2 + spacing;

        let textAlign: CanvasTextAlign;
        let textBaseline: CanvasTextBaseline;
        let offsetX: number = 0;
        let offsetY: number = 0;
        if (this.horizontal) {
            textAlign = 'center';

            if (placement === 'after') {
                textBaseline = 'top';
                offsetY = offset;
            } else {
                textBaseline = 'bottom';
                offsetY = -offset;
            }
        } else {
            textBaseline = 'middle';

            if (placement === 'before') {
                textAlign = 'right';
                offsetX = -offset;
            } else {
                textAlign = 'left';
                offsetX = offset;
            }
        }

        return {
            offsetX,
            offsetY,
            fill,
            textAlign,
            textBaseline,
            ...layoutGaugeTargetLabel(target.text, label),
        };
    }

    labelDatum(label: NormalisedLinearGaugeLabelOptions, value: AgNumericValue): LinearGaugeLabelDatum {
        const {
            placement,
            spacing,
            maxWidth,
            maxHeight,
            insideStyle,
            outsideStyle,
            text,
            wrapping,
            formatter = (params) => this.formatLabel(params.value),
        } = label;
        return {
            series: this,
            datum: undefined,
            datumIndex: 0,
            placements: toArray(placement),
            spacing,
            maxWidth,
            maxHeight,
            insideStyle: resolvePlacementLabelStyle(label, insideStyle),
            outsideStyle: resolvePlacementLabelStyle(label, outsideStyle),
            boxExtent: expandPlacementLabelBoxExtent(label),
            text,
            value,
            ...pickGaugeLabelFont(label),
            wrapping,
            formatter,
        };
    }

    private verticalLabelInset() {
        const { label } = this.options;
        const { text, maxWidth, maxHeight } = label;
        const measurer = cachedTextMeasurer(label);
        const lines = text?.split('\n');
        let labelSize = (label.lineHeight ?? measurer.lineHeight()) * (lines?.length ?? 1);

        if (text != null && maxWidth != null) {
            const wrapped = formatSingleLabel(text, { ...label, collision: undefined }, { padding: 0 }, () => ({
                width: maxWidth,
                height: Infinity,
                meta: null,
            }))?.[0];
            labelSize = wrapped?.height ?? labelSize;
        }

        const { top, bottom } = expandPlacementLabelBoxExtent(label);
        return label.spacing + Math.min(labelSize, maxHeight ?? Infinity) + top + bottom;
    }

    private horizontalLabelInset() {
        const { scale, options } = this;
        const { scale: scaleOptions, label } = options;

        const lines = label.text?.split('\n');

        const measurer = cachedTextMeasurer(label);
        const ticks =
            scaleOptions.interval?.values ??
            scale.ticks(
                {
                    nice: [false, false],
                    interval: toNumberOrUndefined(scaleOptions.interval?.step),
                    minTickCount: 0,
                    maxTickCount: 6,
                    tickCount: 5,
                },
                [scaleOptions.min, scaleOptions.max]
            )?.ticks ??
            [];
        const linesOrTicks =
            lines ?? ticks?.map((tick) => getLabelText(this.id, this.ctx, this.labelDatum(label, tick)) ?? '');

        const labelSize = linesOrTicks.reduce<number>((accum, text) => {
            const { width } = isArray(text)
                ? measureTextSegments(text, label)
                : measurer.measureLines(toTextString(text));
            return Math.max(accum, width);
        }, 0);

        const { left, right } = expandPlacementLabelBoxExtent(label);
        return label.spacing + Math.min(labelSize, label.maxWidth ?? Infinity) + left + right;
    }

    private tickFormatter(
        domain: AgNumericValue[],
        ticks: AgNumericValue[]
    ): (value: AgNumericValue, index: number) => NormalisedTextOrSegments {
        const { format, formatter } = this.options.scale.label;
        let tickFormatter: ((value: AgNumericValue) => NormalisedTextOrSegments) | undefined;
        if (format != null) {
            tickFormatter = tickFormat(ticks, typeof format === 'string' ? format : undefined);
        }

        return (value: AgNumericValue, index: number): NormalisedTextOrSegments => {
            let r: NormalisedTextOrSegments | undefined = undefined;
            if (formatter) {
                r ??= formatWithContext(this.ctx, formatter, {
                    type: 'number',
                    value,
                    index,
                    domain,
                    boundSeries: undefined!,
                });
            }
            r ??= tickFormatter?.(value);
            return r ?? this.formatLabel(value);
        };
    }

    override createNodeData() {
        const { id: seriesId, options, horizontal, scale, seriesRect } = this;
        const {
            value,
            segmentation,
            thickness,
            cornerMode,
            bar,
            scale: scaleOptions,
            label,
            defaultColorRange,
        } = options;

        scale.domain = [scaleOptions.min, scaleOptions.max];
        // Required to generate ticks in horizontalLabelInset
        scale.range = horizontal ? [0, seriesRect.width] : [seriesRect.height, 0];

        const valueLabel = label.enabled ? this.labelDatum(label, value) : undefined;
        const edges = this.resolveGaugeEdges(valueLabel);
        const { x0, x1, y0, y1 } = edges;

        this.gaugeRect = gaugeEdgesBBox(edges);

        scale.domain = [scaleOptions.min, scaleOptions.max];
        scale.range = horizontal ? [x0, x1] : [y0, y1];

        const tickData = this.generateScaleTicks();
        const targets = resolveGaugeTargets(options.targets, options.defaultTarget);

        const [m0, m1] = scale.range;
        const mainAxisSize = Math.abs(m1 - m0);

        const inset = segmentation.enabled ? segmentation.spacing / 2 : 0;

        const maxTicks = Math.ceil(mainAxisSize);
        const segments = segmentation.enabled
            ? getGaugeSegments(segmentation.interval, scale, maxTicks, this.ctx.logger)
            : undefined;

        const layout: GaugeNodeLayout = {
            edges,
            barThickness: Math.min(bar.thickness ?? Math.round(bar.thicknessRatio * thickness), thickness),
            mainAxisSize,
            insets: { horizontalInset: horizontal ? inset : 0, verticalInset: horizontal ? 0 : inset },
            barStyle: getLinearGaugeBarStyle(bar, defaultColorRange, horizontal, scale),
            scaleStyle: getLinearGaugeScaleStyle(scaleOptions, bar.enabled, defaultColorRange, horizontal, scale),
        };

        const { nodeData, scaleData } =
            segments == null && cornerMode === 'item'
                ? this.createValueSizedNodes(layout)
                : this.createClippedNodes(layout, segments ?? scale.domain);
        this.assignMidPoints(scaleData, nodeData);

        const labelData: LinearGaugeLabelDatum[] = valueLabel == null ? [] : [valueLabel];
        const targetData = this.createTargetData(targets);

        return {
            itemId: seriesId,
            nodeData,
            tickData,
            targetData,
            labelData,
            scaleData,
        };
    }

    /** Sizes the gauge across the series area, then makes room for a value label placed outside it. */
    private resolveGaugeEdges(valueLabel: LinearGaugeLabelDatum | undefined): GaugeEdges {
        const { horizontal, seriesRect } = this;
        const { thickness } = this.options;

        let x0: number;
        let x1: number;
        let y0: number;
        let y1: number;
        if (horizontal) {
            x0 = 0;
            x1 = seriesRect.width;
            y0 = (seriesRect.height - thickness) / 2;
            y1 = y0 + thickness;
        } else {
            x0 = (seriesRect.width - thickness) / 2;
            x1 = x0 + thickness;
            // Reversed
            y1 = 0;
            y0 = seriesRect.height;
        }

        const unreserved = { x0, x1, y0, y1 };
        const reservedPlacement = this.reservedLabelPlacement(valueLabel, (placement) =>
            gaugeEdgesBBox(this.reserveLabelRoom(placement, unreserved))
        );
        return this.reserveLabelRoom(reservedPlacement, unreserved);
    }

    private generateScaleTicks() {
        const { options, horizontal, scale, seriesRect } = this;
        const { scale: scaleOptions, defaultScale } = options;

        const axisRotation = horizontal ? Math.PI / -2 : 0;
        const sideFlag = horizontal || scaleOptions.label.placement === 'before' ? 1 : -1;

        const scaleLabel = mergeDefaults(scaleOptions.label, defaultScale.label);
        const { width: sceneWidth, height: sceneHeight } = this.ctx.scene;
        const { fitTextAlign, textBaseline } = this.scaleLabelAlignment();
        const {
            tickData: { ticks },
        } = generateTicks({
            scale,
            // Fitting lets `alongBounds` slide end labels inside the chart, as it does for cartesian axes.
            label: { ...scaleLabel, truncate: true },
            parallel: horizontal,
            interval: { values: scaleOptions.interval?.values, step: toNumberOrUndefined(scaleOptions.interval?.step) },
            tickFormatter: (domain: AgNumericValue[], values: AgNumericValue[]) => this.tickFormatter(domain, values),
            domain: [scaleOptions.min, scaleOptions.max],
            range: this.range,
            reverse: false,
            primaryTickCount: undefined,
            defaultTickMinSpacing: 0,
            visibleRange: [0, 1],
            niceMode: [NiceMode.Off, NiceMode.Off],
            labelOffset: 0,
            axisRotation,
            isVertical: !horizontal,
            sideFlag,
            labelTextAlign: fitTextAlign,
            labelBaseline: textBaseline,
            alongBounds: horizontal
                ? [-seriesRect.x, sceneWidth - seriesRect.x]
                : [-seriesRect.y, sceneHeight - seriesRect.y],
            slideAcrossLabels: true,
        });
        return ticks;
    }

    /** One rect for the scale and one sized to the value, each with its own rounded ends. */
    private createValueSizedNodes(layout: GaugeNodeLayout) {
        const { originX, originY, scale } = this;
        const { value, thickness, cornerRadius, bar } = this.options;
        const { edges, barThickness, mainAxisSize, barStyle, scaleStyle } = layout;
        const { x0, x1, y0, y1 } = edges;

        const nodeData: LinearGaugeNodeDatum[] = [];
        const scaleData: LinearGaugeNodeDatum[] = [];

        // convert() maps these whole-domain endpoints to the range ends, so a Number-narrow is precision-safe.
        const segmentStart = Number(scale.domainMin);
        const segmentEnd = Number(scale.domainMax);
        const datum = { value, segmentStart, segmentEnd };
        const corners: NodeCorners = {
            topLeftCornerRadius: cornerRadius,
            topRightCornerRadius: cornerRadius,
            bottomRightCornerRadius: cornerRadius,
            bottomLeftCornerRadius: cornerRadius,
        };

        if (bar.enabled) {
            const overhang = this.cornerOverhang(barThickness, mainAxisSize);
            const inset = this.barCrossInsets(barThickness);
            const end = this.valuePoint(edges);
            const rect = {
                x0: originX + x0 - overhang.x - inset.x,
                y0: originY + y0 - overhang.y - inset.y,
                x1: originX + end.x + overhang.x + inset.x,
                y1: originY + end.y + overhang.y + inset.y,
            };
            nodeData.push(this.gaugeNode(layout, `value`, datum, rect, unclipped, corners, barStyle));
        }

        const overhang = this.cornerOverhang(thickness, mainAxisSize);
        const rect = {
            x0: originX + x0 - overhang.x,
            y0: originY + y0 - overhang.y,
            x1: originX + x1 + overhang.x,
            y1: originY + y1 + overhang.y,
        };
        scaleData.push(this.gaugeNode(layout, `scale`, datum, rect, unclipped, corners, scaleStyle));

        return { nodeData, scaleData };
    }

    /** How far a rounded rect extends past each end of the main axis. */
    private cornerOverhang(crossSize: number, mainAxisSize: number) {
        const overhang = Math.min(this.options.cornerRadius, crossSize / 2, mainAxisSize / 2);
        return { x: this.horizontal ? overhang : 0, y: this.horizontal ? 0 : overhang };
    }

    /** How far a bar thinner than the gauge is inset across it; negative, as it is subtracted from the near edge. */
    private barCrossInsets(barThickness: number) {
        const barInset = -(this.options.thickness - barThickness) / 2;
        return { x: this.horizontal ? 0 : barInset, y: this.horizontal ? barInset : 0 };
    }

    /** The point the value bar ends at, along the main axis and at the far edge across it. */
    private valuePoint({ x1, y1 }: GaugeEdges) {
        const { horizontal, scale } = this;
        const { value } = this.options;
        return {
            x: horizontal ? scale.convert(value) : x1,
            y: horizontal ? y1 : scale.convert(value),
        };
    }

    private gaugeNode(
        { insets }: GaugeNodeLayout,
        itemId: LinearGaugeNodeDatum['itemId'],
        datum: LinearGaugeNodeDatum['datum'],
        rect: NodeRect,
        clip: NodeClip,
        corners: NodeCorners,
        style: Required<NormalisedGaugeSeriesStyle>
    ): LinearGaugeNodeDatum {
        return {
            series: this,
            itemId,
            datum,
            datumIndex: 0,
            type: NodeDataType.Node,
            ...rect,
            ...clip,
            ...corners,
            ...insets,
            style,
        };
    }

    /** A scale rect and a full-length bar rect per segment, with the bar rects clipped to the value. */
    private createClippedNodes(layout: GaugeNodeLayout, segments: AgNumericValue[]) {
        const { originX, originY, scale } = this;
        const { value, cornerRadius, cornerMode, bar } = this.options;
        const { edges, barThickness, barStyle, scaleStyle } = layout;
        const cornersOnAllItems = cornerMode === 'item';

        const nodeData: LinearGaugeNodeDatum[] = [];
        const scaleData: LinearGaugeNodeDatum[] = [];

        const inset = this.barCrossInsets(barThickness);
        const end = this.valuePoint(edges);
        const clip: NodeClip = {
            clipX0: originX + edges.x0 - inset.x,
            clipY0: originY + edges.y0 - inset.y,
            clipX1: originX + end.x + inset.x,
            clipY1: originY + end.y + inset.y,
        };

        for (let i = 0; i < segments.length - 1; i += 1) {
            const segmentStart = segments[i + 0];
            const segmentEnd = segments[i + 1];
            const datum = { value, segmentStart, segmentEnd };

            const isStart = i === 0;
            const isEnd = i === segments.length - 2;

            const rect = this.segmentRect(edges, scale.convert(segmentStart), scale.convert(segmentEnd));

            const startCornerRadius = cornersOnAllItems || isStart ? cornerRadius : 0;
            const endCornerRadius = cornersOnAllItems || isEnd ? cornerRadius : 0;
            const corners = this.segmentCorners(startCornerRadius, endCornerRadius);

            if (bar.enabled) {
                nodeData.push(this.gaugeNode(layout, `value-${i}`, datum, rect, clip, corners, barStyle));
            }

            scaleData.push(this.gaugeNode(layout, `scale-${i}`, datum, rect, unclipped, corners, scaleStyle));
        }

        return { nodeData, scaleData };
    }

    private segmentRect({ x0, x1, y0, y1 }: GaugeEdges, start: number, end: number): NodeRect {
        const { originX, originY, horizontal } = this;
        return {
            x0: originX + (horizontal ? start : x0),
            y0: originY + (horizontal ? y0 : start),
            x1: originX + (horizontal ? end : x1),
            y1: originY + (horizontal ? y1 : end),
        };
    }

    private segmentCorners(startRadius: number, endRadius: number): NodeCorners {
        const { horizontal } = this;
        return {
            topLeftCornerRadius: horizontal ? startRadius : endRadius,
            topRightCornerRadius: endRadius,
            bottomRightCornerRadius: horizontal ? endRadius : startRadius,
            bottomLeftCornerRadius: startRadius,
        };
    }

    private assignMidPoints(...dataArrays: LinearGaugeNodeDatum[][]) {
        for (const dataArray of dataArrays) {
            for (const datum of dataArray) {
                const dx0 = datum.clipX0 ?? datum.x0;
                const dx1 = datum.clipX1 ?? datum.x1;
                const dy0 = datum.clipY0 ?? datum.y0;
                const dy1 = datum.clipY1 ?? datum.y1;
                datum.midPoint = { x: (dx0 + dx1) / 2, y: (dy0 + dy1) / 2 };
            }
        }
    }

    private createTargetData(targets: Target[]): LinearGaugeTargetDatum[] {
        const targetPlacementRotation = this.horizontal
            ? horizontalTargetPlacementRotation
            : verticalTargetPlacementRotation;

        return targets.map((target, i) => {
            const { value: targetValue, text, shape, size, style } = target;

            const targetPoint = this.getTargetPoint(target);
            const targetRotation = toRadians(target.rotation + targetPlacementRotation[target.placement]);

            return {
                series: this,
                itemId: `target-${i}`,
                midPoint: targetPoint,
                datum: { value: targetValue },
                datumIndex: i + 1,
                type: NodeDataType.Target,
                value: targetValue,
                text,
                x: targetPoint.x,
                y: targetPoint.y,
                shape,
                size,
                rotation: targetRotation,
                label: this.getTargetLabel(target),
                style,
            };
        });
    }

    override findNodeDatum(itemId: AgActiveItemState['itemId']): SeriesNodeDatum | undefined {
        return findGaugeNodeDatum(this, itemId);
    }

    updateSelections(resize: boolean) {
        if (this.nodeDataRefresh || resize) {
            this.contextNodeData = this.createNodeData();
            this.nodeDataRefresh = false;
        }
    }

    private highlightDatum(node: _ModuleSupport.HighlightNodeDatum | undefined): LinearGaugeTargetDatum | undefined {
        if (node?.series === this && (node as LinearGaugeTargetDatum).type === NodeDataType.Target) {
            return node as LinearGaugeTargetDatum;
        }
    }

    override update({ seriesRect }: { seriesRect?: BBox }) {
        const {
            datumSelection,
            labelSelection,
            targetSelection,
            targetLabelSelection,
            scaleSelection,
            highlightTargetSelection,
            tickSelection,
        } = this;

        this.seriesRect = seriesRect ?? BBox.NaN;

        const resize = this.checkResize(seriesRect);
        this.updateSelections(resize);

        this.contentGroup.visible = this.visible;
        this.contentGroup.opacity = this.getOpacity();

        const nodeData = this.contextNodeData?.nodeData ?? [];
        const labelData = this.contextNodeData?.labelData ?? [];
        const targetData = this.contextNodeData?.targetData ?? [];
        const scaleData = this.contextNodeData?.scaleData ?? [];
        const tickData = this.contextNodeData?.tickData ?? [];

        const highlightTargetDatum = this.highlightDatum(this.ctx.highlightManager.getActiveHighlight());

        this.scaleSelection = updateGaugeNodeSelection(scaleSelection, scaleData);
        this.updateScaleNodes({ scaleSelection });

        this.targetSelection = updateGaugeTargetSelection(targetSelection, targetData);
        this.updateTargetNodes({ targetSelection, isHighlight: false });

        this.targetLabelSelection = this.updateTargetLabelSelection({ targetData, targetLabelSelection });

        this.tickSelection = this.updateTickSelection({ tickData, tickSelection });
        this.updateTickNodes({ tickSelection });

        this.datumSelection = updateGaugeNodeSelection(datumSelection, nodeData);
        this.updateDatumNodes({ datumSelection });

        this.labelSelection = this.updateLabelSelection({ labelData, labelSelection });
        this.updateLabelNodes({ labelSelection });

        this.highlightTargetSelection = updateGaugeTargetSelection(
            highlightTargetSelection,
            highlightTargetDatum == null ? [] : [highlightTargetDatum]
        );
        this.updateTargetNodes({ targetSelection: highlightTargetSelection, isHighlight: true });

        updateGaugeTargetLabelNodes(this.targetLabelSelection, this.labelPlacements);

        if (resize) {
            this.animationState.transition('resize');
        }
        this.animationState.transition('update');
    }

    private updateDatumNodes(opts: { datumSelection: Selection<LinearGaugeNodeDatum, Rect<LinearGaugeNodeDatum>> }) {
        const { datumSelection } = opts;
        const { ctx } = this;
        const animationDisabled = ctx.animationManager.isSkipped();
        const barEnabled = this.options.bar.enabled;
        const fillBBox = this.getShapeFillBBox();
        datumSelection.each((rect, datum) => {
            const { topLeftCornerRadius, topRightCornerRadius, bottomRightCornerRadius, bottomLeftCornerRadius } =
                datum;

            rect.setStyleProperties(datum.style, fillBBox);
            rect.topLeftCornerRadius = topLeftCornerRadius;
            rect.topRightCornerRadius = topRightCornerRadius;
            rect.bottomRightCornerRadius = bottomRightCornerRadius;
            rect.bottomLeftCornerRadius = bottomLeftCornerRadius;
            rect.pointerEvents = barEnabled ? PointerEvents.All : PointerEvents.None;

            if (animationDisabled || rect.previousDatum == null) {
                rect.setProperties(resetLinearGaugeSeriesResetRectFunction(rect, datum));
            }
        });

        const { horizontal } = this;
        this.datumUnion.update(datumSelection, this.itemGroup, Rect, (node, first, last) => {
            const left = Math.min(first.x, last.x);
            const right = Math.max(first.x + first.width, last.x + last.width);
            const top = Math.min(first.y, last.y);
            const bottom = Math.max(first.y + first.height, last.y + last.height);
            const width = right - left;
            const height = bottom - top;

            node.pointerEvents = PointerEvents.None;
            node.x = left;
            node.y = top;
            node.width = width;
            node.height = height;
            node.topLeftCornerRadius = horizontal ? first.topLeftCornerRadius : last.topLeftCornerRadius;
            node.topRightCornerRadius = last.topRightCornerRadius;
            node.bottomRightCornerRadius = horizontal ? last.bottomRightCornerRadius : first.bottomRightCornerRadius;
            node.bottomLeftCornerRadius = first.bottomLeftCornerRadius;

            const firstClipBBox = first.clipBBox;
            const lastClipBBox = last.clipBBox ?? firstClipBBox;
            if (firstClipBBox && lastClipBBox) {
                node.clipBBox = BBox.merge([firstClipBBox, lastClipBBox]).intersection(
                    horizontal ? new BBox(left, -Infinity, width, Infinity) : new BBox(-Infinity, top, Infinity, height)
                );
            } else {
                node.clipBBox = undefined;
            }
        });
    }

    private updateScaleNodes(opts: { scaleSelection: Selection<LinearGaugeNodeDatum, Rect<LinearGaugeNodeDatum>> }) {
        const { scaleSelection } = opts;

        const fillBBox = this.getShapeFillBBox();

        scaleSelection.each((rect, datum) => {
            const { topLeftCornerRadius, topRightCornerRadius, bottomRightCornerRadius, bottomLeftCornerRadius } =
                datum;

            rect.setStyleProperties(datum.style, fillBBox);

            rect.setProperties(resetLinearGaugeSeriesResetRectFunction(rect, datum));
            rect.topLeftCornerRadius = topLeftCornerRadius;
            rect.topRightCornerRadius = topRightCornerRadius;
            rect.bottomRightCornerRadius = bottomRightCornerRadius;
            rect.bottomLeftCornerRadius = bottomLeftCornerRadius;

            rect.setProperties(resetLinearGaugeSeriesResetRectFunction(rect, datum));
        });
    }

    private updateTargetNodes(opts: {
        targetSelection: Selection<LinearGaugeTargetDatum, _ModuleSupport.Marker<LinearGaugeTargetDatum>>;
        isHighlight: boolean;
    }) {
        const { targetSelection, isHighlight } = opts;

        targetSelection.each((target, datum) => {
            const { x, y, shape, size, rotation } = datum;

            const style = gaugeTargetNodeStyle(this, isHighlight, datum);
            target.setStyleProperties(style);

            target.size = size;
            target.shape = shape === 'line' ? lineMarker : shape;
            target.translationX = x;
            target.translationY = y;
            target.rotation = rotation;
        });
    }

    private updateTargetLabelSelection(opts: {
        targetData: LinearGaugeTargetDatum[];
        targetLabelSelection: Selection<LinearGaugeTargetDatum, Text<LinearGaugeTargetDatum>>;
    }) {
        return opts.targetLabelSelection.update(opts.targetData);
    }

    private updateTickSelection(opts: {
        tickData: _ModuleSupport.TickDatum[];
        tickSelection: Selection<_ModuleSupport.TickDatum, TransformableText<_ModuleSupport.TickDatum>>;
    }) {
        return opts.tickSelection.update(opts.tickData, undefined, (datum) => datum.tickId);
    }

    private scaleLabelAlignment() {
        const { horizontal } = this;
        const { placement, rotation = 0 } = this.options.scale.label;
        const before = (placement ?? (horizontal ? 'after' : 'before')) === 'before';
        const angle = toRadians(rotation);
        if (Math.cos(angle) < 1 - 1e-9) {
            // A turned label hangs from its corner nearest the scale, so the whole label falls on the far side of it.
            const outward = before ? -1 : 1;
            const along = (horizontal ? Math.sin(angle) : Math.cos(angle)) * outward;
            const across = (horizontal ? Math.cos(angle) : -Math.sin(angle)) * outward;
            const textAlign = alignToward(along, 'left' as const, 'right' as const, 'center' as const);
            const textBaseline = alignToward(across, 'top' as const, 'bottom' as const, 'middle' as const);
            return { before, textAlign, fitTextAlign: textAlign, textBaseline };
        }
        if (horizontal) {
            const textBaseline = before ? 'bottom' : 'top';
            return { before, textAlign: 'center', fitTextAlign: 'center', textBaseline } as const;
        }
        if (before) {
            return { before, textAlign: 'end', fitTextAlign: 'right', textBaseline: 'middle' } as const;
        }
        return { before, textAlign: 'start', fitTextAlign: 'left', textBaseline: 'middle' } as const;
    }

    private updateTickNodes(opts: {
        tickSelection: Selection<_ModuleSupport.TickDatum, TransformableText<_ModuleSupport.TickDatum>>;
    }) {
        const { gaugeRect, options } = this;
        const { defaultScale } = options;
        const {
            enabled,
            color = defaultScale.label.color,
            fontFamily = defaultScale.label.fontFamily,
            fontSize = defaultScale.label.fontSize,
            fontStyle,
            fontWeight = defaultScale.label.fontWeight,
            lineHeight = lineHeightAtSize(defaultScale.label, fontSize),
            spacing,
        } = options.scale.label;
        const rotation = toRadians(options.scale.label.rotation ?? 0);
        const { before, textAlign, textBaseline } = this.scaleLabelAlignment();

        let textX: number | undefined;
        let textY: number | undefined;
        if (this.horizontal) {
            textY = this.originY + gaugeRect.y + (before ? -spacing : gaugeRect.height + spacing);
        } else {
            textX = this.originX + gaugeRect.x + (before ? -spacing : gaugeRect.width + spacing);
        }

        opts.tickSelection.each((label, datum) => {
            if (!enabled) {
                label.visible = false;
                return;
            }

            const along = datum.translation + (datum.labelShift ?? 0);
            const x = textX ?? along;
            const y = textY ?? along;
            label.visible = true;

            label.text = datum.tickLabel;
            label.fill = color;
            label.fontFamily = fontFamily;
            label.fontSize = fontSize;
            label.fontStyle = fontStyle;
            label.fontWeight = fontWeight;
            label.lineHeight = lineHeight;
            label.textBaseline = textBaseline;
            label.textAlign = textAlign;
            label.x = x;
            label.y = y;
            label.rotationCenterX = x;
            label.rotationCenterY = y;
            label.rotation = rotation;
        });
    }

    private updateLabelSelection(opts: {
        labelData: LinearGaugeLabelDatum[];
        labelSelection: Selection<LinearGaugeLabelDatum, Text<LinearGaugeLabelDatum>>;
    }) {
        return opts.labelSelection.update(opts.labelData, undefined, (_datum) => 'primary');
    }

    private updateLabelNodes(opts: { labelSelection: Selection<LinearGaugeLabelDatum, Text<LinearGaugeLabelDatum>> }) {
        const { labelSelection } = opts;
        const animationDisabled = this.ctx.animationManager.isSkipped();

        labelSelection.each((label, datum) => {
            label.fontStyle = datum.fontStyle;
            label.fontWeight = datum.fontWeight;
            label.fontFamily = datum.fontFamily;
        });

        if (animationDisabled || labelsHaveExplicitText(this.labelSelection)) {
            this.formatLabelText();
        }
    }

    private reservedLabelPlacement(
        labelDatum: LinearGaugeLabelDatum | undefined,
        gaugeRect: (reserved: AgLinearGaugeLabelPlacement | undefined) => BBox
    ) {
        if (labelDatum == null) {
            return firstCandidate(this.options.label.placement);
        }
        return reservedLinearGaugeLabelPlacement(
            labelDatum,
            () => this.finalText(labelDatum),
            this.labelLayoutOptions(),
            (reserved) => this.labelBBoxes(this.options.value, gaugeRect(reserved))
        );
    }

    private reserveLabelRoom(placement: AgLinearGaugeLabelPlacement | undefined, edges: GaugeEdges): GaugeEdges {
        let { x0, x1, y0, y1 } = edges;
        if (this.horizontal) {
            if (placement === 'outside-start') {
                x0 += this.horizontalLabelInset();
            } else if (placement === 'outside-end') {
                x1 -= this.horizontalLabelInset();
            }
        } else if (placement === 'outside-start') {
            y0 -= this.verticalLabelInset();
        } else if (placement === 'outside-end') {
            y1 += this.verticalLabelInset();
        }
        return { x0, x1, y0, y1 };
    }

    private labelBBoxes(value: AgNumericValue, gaugeRect = this.gaugeRect) {
        const { horizontal, scale, seriesRect } = this;
        const { x, y, width, height } = gaugeRect;

        let barRect: BBox;
        if (horizontal) {
            const xValue = scale.convert(value);
            barRect = new BBox(x, y, xValue - x, height);
        } else {
            const yValue = scale.convert(value);
            barRect = new BBox(x, yValue, width, y + height - yValue);
        }

        return { seriesRect, gaugeRect, visibleGaugeRect: this.visibleGaugeRect(gaugeRect), barRect };
    }

    private visibleGaugeRect(gaugeRect: BBox) {
        const { horizontal, seriesRect } = this;
        const { width, height } = this.ctx.scene;
        const { x, y } = gaugeRect;
        if (horizontal) {
            const y0 = Math.max(y, -seriesRect.y);
            const y1 = Math.min(y + gaugeRect.height, height - seriesRect.y);
            return new BBox(x, y0, gaugeRect.width, Math.max(0, y1 - y0));
        }
        const x0 = Math.max(x, -seriesRect.x);
        const x1 = Math.min(x + gaugeRect.width, width - seriesRect.x);
        return new BBox(x0, y, Math.max(0, x1 - x0), gaugeRect.height);
    }

    private labelLayoutOptions() {
        const { margin: padding, bar } = this.options;
        return { padding, horizontal: this.horizontal, barEnabled: bar.enabled };
    }

    formatLabelText(datum?: { label: AgNumericValue }) {
        const labelDatum = this.contextNodeData?.labelData[0];
        let text: NormalisedTextOrSegments | undefined;
        if (labelDatum == null) {
            text = undefined;
        } else if (datum == null) {
            text = getLabelText(this.id, this.ctx, labelDatum);
            this.finalLabelText = { labelDatum, text };
        } else if (datum.label === labelDatum.value) {
            text = this.finalText(labelDatum);
        } else {
            text = getLabelText(this.id, this.ctx, labelDatum, datum.label);
        }
        this.labelFrame = datum;
        this.labelText = text;
        this.layoutLabels();
    }

    private finalText(labelDatum: LinearGaugeLabelDatum) {
        const { finalLabelText } = this;
        if (finalLabelText?.labelDatum === labelDatum) {
            return finalLabelText.text;
        }
        const text = getLabelText(this.id, this.ctx, labelDatum);
        this.finalLabelText = { labelDatum, text };
        return text;
    }

    private layoutLabels() {
        formatLinearGaugeLabels(
            this.labelSelection,
            this.labelText,
            this.labelLayoutOptions(),
            this.labelBBoxes(this.labelFrame?.label ?? this.options.value),
            this.labelPlacements
        );
    }

    override getLabelData(): GaugePointLabelDatum[] {
        const { seriesRect } = this;
        const seriesArea = { x: 0, y: 0, width: seriesRect.width, height: seriesRect.height };
        const labels: GaugePointLabelDatum[] = [];

        const labelDatum = this.contextNodeData?.labelData[0];
        const text = labelDatum == null ? undefined : this.finalText(labelDatum);
        if (labelDatum != null && text != null) {
            const bboxes = this.labelBBoxes(this.options.value);
            const label = linearGaugeLabelDatum(labelDatum, text, this.labelLayoutOptions(), bboxes);
            if (label != null) {
                labels.push(label);
            }
        }

        return labels.concat(
            gaugeTargetAndScaleLabelData(
                this.contextNodeData?.targetData,
                seriesArea,
                this.tickSelection,
                this.options.scale.label
            )
        );
    }

    getLabelObstacles() {
        return gaugeTargetMarkerObstacles(this.targetSelection);
    }

    override updatePlacedLabelData(placed: PlacedLabel<unknown>[]) {
        this.labelPlacements = gaugeLabelPlacements(placed);
        this.layoutLabels();
        updateGaugeTargetLabelNodes(this.targetLabelSelection, this.labelPlacements);
        hideDroppedScaleLabels(this.tickSelection, this.labelPlacements);
    }

    protected resetAllAnimation() {
        this.ctx.animationManager.stopByAnimationGroupId(this.id);

        resetMotion([this.datumSelection], resetLinearGaugeSeriesResetRectFunction);
        this.formatLabelText();
    }

    resetAnimation(phase: ChartAnimationPhase) {
        if (phase === 'initial') {
            this.animationState.transition('reset');
        } else if (phase === 'ready') {
            this.animationState.transition('skip');
        }
    }

    private animateLabelText(params: { from?: number; phase?: _ModuleSupport.AnimationPhase } = {}) {
        const { animationManager } = this.ctx;

        let labelFrom: AgNumericValue = 0;
        let labelTo: AgNumericValue = 0;
        this.labelSelection.each((label, datum) => {
            // Reset animation
            label.opacity = 1;

            labelFrom = label.previousDatum?.value ?? params.from ?? datum.value;
            labelTo = datum.value;
        });

        if (labelsHaveExplicitText(this.labelSelection)) {
            // Ignore
        } else if (Number(labelFrom) === Number(labelTo)) {
            // Number() compare so a value type change (`5n === 5` is false) doesn't force a no-op animation.
            this.formatLabelText({ label: labelTo });
        } else {
            const animationId = `${this.id}_labels`;

            // The count-up tween narrows to Number; onStop re-formats from the full-precision label value.
            animationManager.animate({
                id: animationId,
                groupId: 'label',
                from: { label: Number(labelFrom) },
                to: { label: Number(labelTo) },
                phase: params.phase ?? 'update',
                ease: easeOut,
                onUpdate: (datum) => this.formatLabelText(datum),
                onStop: () => this.formatLabelText({ label: labelTo }),
            });
        }
    }

    private animateNodes(initialLoad: boolean) {
        const { node } = prepareLinearGaugeSeriesAnimationFunctions(initialLoad, this.horizontal);
        fromToMotion(
            this.id,
            'node',
            this.ctx.animationManager,
            [this.datumSelection],
            node,
            // eslint-disable-next-line sonarjs/deprecation
            (sector) => sector.unsafeDatum.itemId
        );
    }

    animateEmptyUpdateReady() {
        this.animateNodes(true);
        fromToMotion(this.id, 'label', this.ctx.animationManager, [this.labelSelection], fadeInFns, () => 'primary');

        this.animateLabelText({ from: 0, phase: 'initial' });
    }

    animateWaitingUpdateReady() {
        this.animateNodes(false);
        this.animateLabelText();
    }

    protected animateReadyResize() {
        this.resetAllAnimation();
    }

    override getSeriesDomain() {
        // Not used - required to be set to a finite for animations
        return { domain: [0, 1] };
    }

    override dataCount(): number {
        return Number.NaN; // Not used
    }

    override getSeriesRange(): [number, number] {
        return [Number.NaN, Number.NaN];
    }

    override getLegendData(): _ModuleSupport.ChartLegendDatum<_ModuleSupport.ChartLegendType>[] {
        return [];
    }

    override getTooltipContent(
        datumIndex: _ModuleSupport.DatumIndex | undefined
    ): _ModuleSupport.TooltipContent | undefined {
        const { id: seriesId, options } = this;
        const { tooltip } = options;
        if (datumIndex == null) return;

        const { value, text, fallbackLabel } = getGaugeTooltipInfo(this, datumIndex);
        if (value == null) return;

        return this.formatTooltipWithContext(
            tooltip,
            {
                data: [{ label: text, fallbackLabel, value: this.formatLabel(value) }],
            },
            { seriesId, title: undefined, datum: undefined, value }
        );
    }

    override pickNodeClosestDatum(point: Point): _ModuleSupport.SeriesNodePickMatch | undefined {
        return pickGaugeNearestDatum(this, point);
    }

    override pickFocus(opts: _ModuleSupport.PickFocusInputs): _ModuleSupport.PickFocusOutputs | undefined {
        return pickGaugeFocus(this, opts);
    }

    override getChartAriaLabel(caption: string, series: readonly _ModuleSupport.UnknownSeries[]) {
        return gaugeChartAriaLabel(this.ctx.localeManager, caption, series);
    }

    getCaptionText(): string {
        return this.formatLabel(this.options.value);
    }

    getCategoryValue(_datumIndex: _ModuleSupport.DatumIndex) {
        return;
    }

    datumIndexForCategoryValue(_categoryValue: any): _ModuleSupport.DatumIndex | undefined {
        return;
    }

    protected override hasItemStylers(): boolean {
        return this.isSelectionEnabled() || this.options.label.itemStyler != null;
    }
}
