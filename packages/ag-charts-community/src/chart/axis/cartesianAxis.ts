import type {
    AxisID,
    AxisPrimaryTickCount,
    ChartAnimationPhase,
    DynamicContext,
    Node,
    NormalisedBaseAxisLabelOptions,
    NormalisedBaseCartesianAxisOptions,
    ResolvedTextAlign,
    Scale,
    ZoomMinMax,
} from 'ag-charts-core';
import {
    BBox,
    ChartAxisDirection,
    ContinuousScale,
    DiscreteTimeScale,
    Line,
    PointerEvents,
    Rect,
    Selection,
    StateMachine,
    Transformable,
    TransformableText,
    TranslatableGroup,
    arraysEqual,
    countLines,
    diffArrays,
    drawnLineHeight,
    findMinMax,
    isPlainObject,
    lineHeightAtSize,
    resolveEdgeLabelOverflow,
    resolveTextAlign,
    tickLabelSpacing,
} from 'ag-charts-core';
import type {
    AgAxisTitleOrientation,
    AgCartesianAxisPosition,
    AgTimeInterval,
    AgTimeIntervalUnit,
    TextAlign,
    VerticalAlign,
} from 'ag-charts-types';

import type { AxisLayout } from '../../core/eventsHub';
import type { AxisContext, AxisValueTickSize } from '../../module/axisContext';
import type { ChartRegistry } from '../../module/moduleContext';
import { type FromToDiff, fromToMotion } from '../../motion/fromToMotion';
import { resetMotion } from '../../motion/resetMotion';
import { Caption } from '../caption';
import type { ChartLayout } from '../chartAxis';
import type { AnimationManager } from '../interaction/animationManager';
import { expandLabelBoxExtent, labelHasBox } from '../label';
import { AxisLabelSource } from '../layout/axisLabelSource';
import type { ScrollbarLayout } from '../layout/layoutManager';
import { Axis, AxisGroupZIndexMap, type AxisPickDatum, type LabelNodeDatum } from './axis';
import {
    type LabelBox,
    type LabelExtent,
    getAxisLabelSideFlag,
    getBandEdgeOffset,
    getRotatedLabelExtent,
    getVerticalBandEdgeOffset,
} from './axisLabelUtil';
import type {
    AxisFillDatum,
    AxisGroupDatumTranslation,
    AxisLabelDatum,
    AxisLineDatum,
    AxisLineDatumCoords,
    TickDatum,
} from './axisUtil';
import {
    NiceMode,
    prepareAxisAnimationContext,
    prepareAxisAnimationFunctions,
    resetAxisFillSelectionFn,
    resetAxisGroupFn,
    resetAxisLabelSelectionFn,
    resetAxisLineSelectionFn,
} from './axisUtil';
import { generateTicks, labelAlongExtent } from './generateTicks';
import { type RoomDemand, createRoomDemand, isLabelFitEnabled, roomDemandMet } from './generateTicksUtils';

type AxisAnimationState = 'empty' | 'ready';
type AxisAnimationEvent = { reset: undefined; resize: undefined; update: FromToDiff };

/** The axis state that calculating a tick layout sets as a side effect. */
interface CartesianLayoutState extends Pick<AxisLayout, 'labelThickness' | 'scrollbar'> {
    pickTickData: AxisPickDatum[];
    titleThickness: number;
}

interface GeneratedTicks {
    ticks: TickDatum[];
    tickLines: AxisLineDatum[];
    gridLines: AxisLineDatum[];
    gridFills: AxisFillDatum[];
    labels: LabelNodeDatum[];
    spacing: number;
    state: CartesianLayoutState;
    /** Set when no label or scrollbar was limited by the room across the axis. */
    roomDemand?: { labels: RoomDemand; scrollbarExtent: number | undefined };
}

export type GridLineStyleTickDatum = Pick<TickDatum, 'index' | 'tickId' | 'translation'>;

interface TitleOrientationLayout {
    rotation: number;
    textAlign: CanvasTextAlign;
    textBaseline: CanvasTextBaseline;
}

/** The orientation that reproduces the default title rendering for an axis position. */
function defaultTitleOrientation(position: AgCartesianAxisPosition): AgAxisTitleOrientation {
    return position === 'left' || position === 'right' ? 'vertical' : 'horizontal';
}

/** True when the title text runs across the axis line rather than along it. */
function isTitleAcrossAxis(position: AgCartesianAxisPosition, orientation: AgAxisTitleOrientation): boolean {
    const axisVertical = position === 'left' || position === 'right';
    return (orientation === 'horizontal') === axisVertical;
}

const OPPOSITE_BASELINE: Record<VerticalAlign, VerticalAlign> = { top: 'bottom', middle: 'middle', bottom: 'top' };

const titleRotations: Record<AgAxisTitleOrientation, number> = {
    horizontal: 0,
    vertical: -Math.PI / 2,
    'vertical-reversed': Math.PI / 2,
};

/**
 * Maps an axis title `orientation` to the rotation, alignment and baseline that place the title on
 * the outer side of the axis line at its midpoint. The rotation is screen-relative; the alignment
 * and baseline keep the title clear of the axis line for the side it sits on.
 */
function getTitleOrientationLayout(
    position: AgCartesianAxisPosition,
    orientation: AgAxisTitleOrientation
): TitleOrientationLayout {
    const rotation = titleRotations[orientation];

    if (isTitleAcrossAxis(position, orientation)) {
        let textAlign: CanvasTextAlign;
        switch (position) {
            case 'left':
                textAlign = 'right';
                break;
            case 'right':
                textAlign = 'left';
                break;
            case 'top':
                textAlign = orientation === 'vertical-reversed' ? 'right' : 'left';
                break;
            case 'bottom':
                textAlign = orientation === 'vertical-reversed' ? 'left' : 'right';
                break;
        }
        return { rotation, textAlign, textBaseline: 'middle' };
    }

    let textBaseline: CanvasTextBaseline;
    switch (position) {
        case 'top':
            textBaseline = 'bottom';
            break;
        case 'bottom':
            textBaseline = 'top';
            break;
        case 'left':
            textBaseline = orientation === 'vertical' ? 'bottom' : 'top';
            break;
        case 'right':
            textBaseline = orientation === 'vertical-reversed' ? 'bottom' : 'top';
            break;
    }
    return { rotation, textAlign: 'center', textBaseline };
}

export abstract class CartesianAxis<
    S extends Scale<D, number, any> = Scale<any, number, any>,
    D = any,
    TOptions extends NormalisedBaseCartesianAxisOptions = NormalisedBaseCartesianAxisOptions,
> extends Axis<S, D, GeneratedTicks, TOptions> {
    static is(value: unknown): value is CartesianAxis<any> {
        return value instanceof CartesianAxis;
    }

    get position(): AgCartesianAxisPosition {
        return this.options.position!;
    }

    readonly crossAxisTranslation: { x: number; y: number } = { x: 0, y: 0 };

    private titleThickness = 0;

    minimumTimeGranularity: AgTimeIntervalUnit | undefined = undefined;

    // Used to define the range the axis line will occupy, e.g. when bandAlignment is not 'justify'.
    lineRange?: [number, number];

    // Axis-local zoom. Managed by ZoomManager via setZoom(). Defaults to the full range; diverges
    // from the direction primary only in independent-axes mode.
    private zoom: ZoomMinMax = { min: 0, max: 1 };

    public getZoom(): ZoomMinMax {
        return this.zoom;
    }

    public setZoom(zoom: ZoomMinMax): void {
        this.zoom = { min: zoom.min, max: zoom.max };
    }

    /** The share of the series area length the axis is laid out in, or `undefined` for all of it. */
    get lengthRatio(): number | undefined {
        return undefined;
    }

    // Zoom gestures map onto the whole series area, so an axis laid out along part of it cannot zoom.
    get zoomable(): boolean {
        return this.lengthRatio == null;
    }

    protected animationManager: AnimationManager;

    protected readonly headingLabelGroup = this.axisGroup.appendChild(
        new TranslatableGroup<AxisGroupDatumTranslation>({ name: `${this.id}-Axis-heading` })
    );
    protected readonly lineNodeGroup = this.axisGroup.appendChild(
        new TranslatableGroup<AxisGroupDatumTranslation>({ name: `${this.id}-Axis-line` })
    );
    protected readonly lineNode = this.lineNodeGroup.appendChild(
        new Line<AxisLineDatumCoords>({ zIndex: AxisGroupZIndexMap.AxisLine })
    );

    protected tickLineGroupSelection = Selection.select<Line<AxisLineDatum>>(this.tickLineGroup, Line, false);
    protected gridLineGroupSelection = Selection.select<Line<AxisLineDatum>>(this.gridLineGroup, Line, false);
    protected gridFillGroupSelection = Selection.select<Rect<AxisFillDatum>>(this.gridFillGroup, Rect, false);

    private readonly tempText = new TransformableText({ debugDirty: false });
    readonly labelSource = new AxisLabelSource(`axisLabels:${this.id}`, (seriesRect) =>
        this.getTickLabelBoxes(seriesRect)
    );
    private readonly tempCaption = new Caption();

    protected readonly animationState: StateMachine<AxisAnimationState, AxisAnimationEvent>;

    protected get horizontal() {
        return this.position === 'top' || this.position === 'bottom';
    }

    constructor(moduleCtx: DynamicContext<ChartRegistry>, id: AxisID, scale: S, options: TOptions) {
        super(moduleCtx, id, scale, options);

        this.animationManager = moduleCtx.animationManager;

        this.animationState = new StateMachine<AxisAnimationState, AxisAnimationEvent>('empty', {
            empty: {
                update: {
                    target: 'ready',
                    action: () => this.resetSelectionNodes(),
                },
                reset: 'empty',
            },
            ready: {
                update: (data: FromToDiff) => this.animateReadyUpdate(data),
                resize: () => this.resetSelectionNodes(),
                reset: 'empty',
            },
        });

        this.headingLabelGroup.appendChild(this.caption.node);

        let previousSize: readonly [number, number] | undefined = undefined;
        this.cleanup.register(
            moduleCtx.eventsHub.on('layout:complete', (e) => {
                // Fire resize animation action if chart canvas size changes.
                const size = [e.chart.width, e.chart.height] as const;
                if (previousSize != null && !arraysEqual(size, previousSize)) {
                    this.animationState.transition('resize');
                }
                previousSize = size;
                this.caption.updateA11yText(this.moduleCtx, this.id);
            }),
            () => {
                this.caption.destroy();
                moduleCtx.labelManager.unregisterSource(this.labelSource.id, this.labelSource);
            }
        );
    }

    /**
     * Canvas-space alignment for a configured `label.textAlign`. Nullish means the axis's own
     * computed alignment, which is not the resolver's concern, so it passes straight through.
     */
    private resolveLabelTextAlign(textAlign: TextAlign | undefined): ResolvedTextAlign | undefined {
        return textAlign == null ? undefined : resolveTextAlign(textAlign, this.moduleCtx.domManager.isRtl);
    }

    protected override onGridVisibilityChange(): void {
        // Do nothing, the grid lines and fills are updated in the update method.
    }

    override resetAnimation(phase: ChartAnimationPhase): void {
        if (phase === 'initial') {
            this.animationState.transition('reset');
        }
    }

    get direction() {
        return this.position === 'top' || this.position === 'bottom' ? ChartAxisDirection.X : ChartAxisDirection.Y;
    }

    protected override get userListeners() {
        return this.options.listeners;
    }

    /** The granularity of the data on a time axis, which other axes leave unset. */
    protected override valueTickSize(): AxisValueTickSize | undefined {
        return this.minimumTimeGranularity;
    }

    override createAxisContext(): AxisContext {
        // Mutate rather than spread so the live getters defined on the base context
        // (`range`, `gridLength`, `mirrored`, etc.) are preserved.
        const ctx = super.createAxisContext();
        Object.defineProperty(ctx, 'position', { get: () => this.position, enumerable: true });
        return ctx;
    }

    protected updateDirection() {
        switch (this.position) {
            case 'top':
                this.mirrored = true;
                this.parallel = true;
                break;
            case 'right':
                this.mirrored = true;
                this.parallel = false;
                break;
            case 'bottom':
                this.mirrored = false;
                this.parallel = true;
                break;
            case 'left':
                this.mirrored = false;
                this.parallel = false;
                break;
        }

        if (this.axisContext) {
            this.axisContext.direction = this.direction;
        }
    }

    override calculateLayout(primaryTickCount?: AxisPrimaryTickCount, chartLayout?: ChartLayout) {
        this.updateDirection();
        return super.calculateLayout(primaryTickCount, chartLayout);
    }

    override calculateTickLayout(
        domain: D[],
        niceMode: NiceMode[],
        visibleRange: [number, number],
        initialPrimaryTickCount?: AxisPrimaryTickCount
    ): {
        niceDomain: D[];
        tickDomain: D[];
        ticks: D[];
        rawTickCount: number | undefined;
        fractionDigits: number;
        timeInterval: AgTimeInterval | AgTimeIntervalUnit | undefined;
        bbox: BBox;
        layout: GeneratedTicks;
    } {
        const sideFlag = getAxisLabelSideFlag(this.mirrored);
        const label = this.options.label;
        const labelX = sideFlag * (this.getTickSize() + this.getTickSpacing() + label.spacing + this.seriesAreaPadding);
        const scrollbar = this.chartLayout?.scrollbars?.[this.id];
        const scrollbarThickness = this.getScrollbarThickness(scrollbar);

        if (
            niceMode[0] === NiceMode.Off &&
            niceMode[1] === NiceMode.Off &&
            !label.enabled &&
            !(this.primaryLabel?.enabled ?? false) &&
            this.options.tick.enabled === false &&
            !(this.primaryTick?.enabled ?? false) &&
            this.options.gridLine.enabled === false &&
            !this.isPickComputationEnabled()
        ) {
            const { bbox, spacing } = this.measureAxisLayout(domain, [], [], scrollbar, scrollbarThickness);
            // Performance optimization: if ticks have no effect, don't generate them
            this.setPickTickData([]);
            const layout: GeneratedTicks = {
                ticks: [],
                tickLines: [],
                gridLines: [],
                gridFills: [],
                labels: [],
                spacing,
                state: this.captureLayoutState(),
            };
            return {
                ticks: [],
                rawTickCount: 0,
                tickDomain: domain,
                niceDomain: domain,
                fractionDigits: 0,
                timeInterval: undefined,
                bbox,
                layout,
            };
        }

        const { primaryLabel, scale, range, defaultTickMinSpacing, minimumTimeGranularity } = this;
        const { interval, reverse } = this.options;
        const labelTextAlign = this.resolveLabelTextAlign(label.textAlign);

        const roomDemand = createRoomDemand();
        const tickGenerationResult = generateTicks({
            label,
            parallel: this.parallel,
            scale,
            interval,
            primaryLabel,
            domain,
            range,
            reverse,
            niceMode,
            visibleRange,
            defaultTickMinSpacing,
            minimumTimeGranularity,
            sideFlag,
            labelOffset: labelX,
            primaryTickCount: initialPrimaryTickCount,
            axisRotation: this.horizontal ? Math.PI / -2 : 0,
            isVertical: this.direction === ChartAxisDirection.Y,
            sizeLimit: this.chartLayout?.sizeLimit,
            alongBounds: this.chartLayout?.alongBounds,
            labelRoom: this.getLabelRoom(scrollbar, scrollbarThickness),
            roomDemand,
            labelStyle:
                isLabelFitEnabled(label) && label.itemStyler != null
                    ? (value, formattedValue) => ({
                          ...label,
                          ...this.getLabelStyles({ value, formattedValue }, undefined, label),
                      })
                    : undefined,
            labelBoxed:
                label.itemStyler == null
                    ? undefined
                    : ({ tick, tickLabel, fitSource }) =>
                          labelHasBox(
                              this.getLabelStyles(
                                  { value: tick, formattedValue: fitSource ?? tickLabel },
                                  undefined,
                                  label
                              )
                          ),
            inRange: (translation: number) => this.inRange(translation, 0.001),
            labelBaseline: this.resolveLabelBaseline(label.verticalAlign),
            labelTextAlign,
            labelAnchorOffset: this.horizontal
                ? getBandEdgeOffset(scale.bandwidth ?? 0, labelTextAlign)
                : getVerticalBandEdgeOffset(scale.bandwidth ?? 0, label.verticalAlign),
            labelBandOffsets: (ticks, rotation, textAlign, textBaseline) =>
                this.measureLabelBandOffsets(ticks, { rotation, textAlign, textBaseline }, scrollbarThickness),
            tickFormatter: (...args) => this.tickFormatter(...args),
        });

        const { tickData } = tickGenerationResult;
        const removeOverflowLabels =
            label?.collision.alwaysShow !== true &&
            this.horizontal &&
            tickData.ticks.length > 2 &&
            (ContinuousScale.is(this.scale) || DiscreteTimeScale.is(this.scale));

        if (removeOverflowLabels) {
            // A banded scale anchors an aligned label on the band edge rather than the tick, so the
            // edges the overflow test measures move with it.
            const bandEdgeOffset = getBandEdgeOffset(this.scale.bandwidth ?? 0, labelTextAlign);
            const box = expandLabelBoxExtent(label);
            const { rotation } = tickGenerationResult;
            const textAlign = labelTextAlign ?? tickGenerationResult.textAlign;
            const textBaseline = this.resolveLabelBaseline(label.verticalAlign) ?? tickGenerationResult.textBaseline;
            const padding = this.chartLayout?.padding;
            const { ticks } = tickData;
            const lastTick = ticks.at(-1);
            const firstTick = ticks[0];
            const start = range[0] - (padding?.left ?? 0);
            const end = range[1] + (padding?.right ?? 0);
            // Labels slide within the padding but are only hidden once they leave the chart.
            const [hideStart, hideEnd] = this.chartLayout?.alongBounds ?? [start, end];
            const extentOf = (tick: TickDatum) =>
                labelAlongExtent(
                    tick,
                    bandEdgeOffset + (tick.labelShift ?? 0),
                    rotation,
                    false,
                    box,
                    textBaseline,
                    textAlign
                );
            const labelled = ticks.filter((tick) => tick.tickLabel != null && tick.tickLabel !== '');
            // An overflowing end label slides back inside while it stays clear of its neighbour, rather than being hidden.
            const slides = Math.abs(Math.cos(rotation)) > 1 - 1e-6;
            const spacing = tickLabelSpacing(label.collision.threshold, rotation);
            const slideInside = (tick: TickDatum | undefined, neighbour: TickDatum | undefined) => {
                if (!slides || tick?.tickLabel == null) return;
                const [min, max] = extentOf(tick);
                const shift = Math.max(0, start - min) - Math.max(0, max - end);
                if (shift === 0) return;
                if (neighbour != null && neighbour !== tick) {
                    const [otherMin, otherMax] = extentOf(neighbour);
                    if (otherMin < max + shift + spacing && otherMax > min + shift - spacing) return;
                }
                tick.labelShift = (tick.labelShift ?? 0) + shift;
            };
            slideInside(lastTick, labelled.at(-2));
            slideInside(firstTick, labelled[1]);
            const { hideFirst, hideLast } = resolveEdgeLabelOverflow({
                firstStart: firstTick?.tickLabel == null ? undefined : extentOf(firstTick)[0],
                lastEnd: lastTick?.tickLabel == null ? undefined : extentOf(lastTick)[1],
                start: hideStart,
                end: hideEnd,
                pairEnds: visibleRange[0] === 0 && visibleRange[1] === 1,
            });
            if (hideFirst) {
                firstTick.tickLabel = undefined;
            }
            if (hideLast && lastTick != null) {
                lastTick.tickLabel = undefined;
            }
        }

        const {
            ticks,
            tickDomain,
            rawTicks,
            rawTickCount,
            fractionDigits,
            timeInterval,
            niceDomain,
            rawFirstTickIndex,
        } = tickData;

        this.setPickTickData(ticks, rawFirstTickIndex);

        const labels = ticks.map((d) => this.getTickLabelProps(d, tickGenerationResult, scrollbarThickness));

        this.alignLabelBands(ticks, labels, tickGenerationResult);

        const direction = this.position === 'bottom' || this.position === 'right' ? -1 : 1;
        const { gridLines, gridFills } = this.calculateGrid(ticks);
        const tickLines = this.calculateTickLines(ticks, direction, scrollbarThickness);
        const { bbox, spacing, labelThickness } = this.measureAxisLayout(
            tickDomain,
            ticks,
            labels,
            scrollbar,
            scrollbarThickness
        );
        const state = this.captureLayoutState();
        const scrollbarExtent = this.outerScrollbarExtent(scrollbar, labelThickness);
        const layout: GeneratedTicks = {
            ticks,
            gridLines,
            gridFills,
            tickLines,
            labels,
            spacing,
            state,
            roomDemand:
                roomDemand.roomLimited || !this.outerScrollbarFits(scrollbar, scrollbarExtent)
                    ? undefined
                    : { labels: roomDemand, scrollbarExtent },
        };

        return { ticks: rawTicks, rawTickCount, tickDomain, niceDomain, fractionDigits, timeInterval, bbox, layout };
    }

    private calculateGrid(ticks: GridLineStyleTickDatum[]) {
        const { position, gridPadding, gridLength } = this;
        const direction = position === 'bottom' || position === 'right' ? -1 : 1;
        const p1 = direction * gridPadding;
        const p2 = direction * (gridLength + gridPadding);
        return { gridLines: this.calculateGridLines(ticks, p1, p2), gridFills: this.calculateGridFills(ticks, p1, p2) };
    }

    protected override reuseTickLayoutForRoom(layout: GeneratedTicks): GeneratedTicks | undefined {
        const { roomDemand } = layout;
        if (roomDemand == null) return;
        const scrollbar = this.chartLayout?.scrollbars?.[this.id];
        const room = this.getLabelRoom(scrollbar, this.getScrollbarThickness(scrollbar));
        if (!roomDemandMet(roomDemand.labels, room)) return;
        if (!this.outerScrollbarFits(scrollbar, roomDemand.scrollbarExtent)) return;
        return { ...layout, ...this.calculateGrid(layout.ticks) };
    }

    private captureLayoutState(): CartesianLayoutState {
        const { pickTickData, titleThickness } = this;
        const { labelThickness, scrollbar } = this.layout;
        return { pickTickData, titleThickness, labelThickness, scrollbar };
    }

    protected override restoreTickLayoutState({ state }: GeneratedTicks) {
        this.pickTickData = state.pickTickData;
        this.titleThickness = state.titleThickness;
        this.layout.labelThickness = state.labelThickness;
        this.layout.scrollbar = state.scrollbar;
    }

    protected override refreshTickDatums(layout: GeneratedTicks): GeneratedTicks {
        const copy = <T extends object>(datums: T[]) => datums.map((datum) => ({ ...datum }));
        const { tickLines, gridLines, gridFills, labels } = layout;
        return {
            ...layout,
            tickLines: copy(tickLines),
            gridLines: copy(gridLines),
            gridFills: copy(gridFills),
            labels: copy(labels),
        };
    }

    protected calculateGridLines(ticks: GridLineStyleTickDatum[], p1: number, p2: number) {
        return ticks.map((tick, index) => this.calculateGridLine(tick, index, p1, p2, ticks));
    }

    protected calculateGridLine(
        { index: tickIndex, tickId, translation: offset }: GridLineStyleTickDatum,
        _index: number,
        p1: number,
        p2: number,
        _ticks: GridLineStyleTickDatum[]
    ): AxisLineDatum {
        const { horizontal } = this;
        const gridLine = this.options.gridLine;

        const [x1, y1, x2, y2] = horizontal ? [offset, p1, offset, p2] : [p1, offset, p2, offset];
        const { style } = gridLine;
        const { stroke, strokeWidth = 0, lineDash } = style[tickIndex % style.length] ?? {};

        return { tickId, offset, x1, y1, x2, y2, stroke, strokeWidth, lineDash };
    }

    protected calculateGridFills(ticks: GridLineStyleTickDatum[], p1: number, p2: number) {
        const { horizontal, range, type } = this;

        const gridFills: AxisFillDatum[] = [];
        if (ticks.length == 0) return gridFills;

        let gridFillIndexOffset = 0;
        const isVerticalUnitTime = !horizontal && type === 'unit-time';
        const firstFillOffCanvas =
            (isVerticalUnitTime && ticks[0].translation < range[0]) ||
            (!isVerticalUnitTime && ticks[0].translation > range[0]);

        if (firstFillOffCanvas) {
            const injectedTick = { tickId: `before:${ticks[0].tickId}`, translation: range[0] };
            gridFills.push(this.calculateGridFill(injectedTick, -1, ticks[0].index, p1, p2, ticks));
            gridFillIndexOffset = 1;
        }

        gridFills.push(
            ...ticks.map((tick, index) =>
                this.calculateGridFill(tick, index, tick.index + gridFillIndexOffset, p1, p2, ticks)
            )
        );

        return gridFills;
    }

    protected calculateGridFill(
        { tickId, translation }: Pick<GridLineStyleTickDatum, 'tickId' | 'translation'>,
        index: number,
        gridFillIndex: number,
        p1: number,
        p2: number,
        ticks: GridLineStyleTickDatum[]
    ): AxisFillDatum {
        const { horizontal, range } = this;
        const gridLine = this.options.gridLine;

        const nextTick = ticks[index + 1];
        const startOffset = translation;
        const endOffset = nextTick == null ? range[1] : nextTick.translation;

        const [x1, y1, x2, y2] = horizontal
            ? [startOffset, Math.max(p1, p2), endOffset, Math.min(p1, p2)]
            : [Math.min(p1, p2), Math.min(startOffset, endOffset), Math.max(p1, p2), Math.max(startOffset, endOffset)];
        const { fill, fillOpacity } = gridLine.style[gridFillIndex % gridLine.style.length] ?? {};

        return { tickId, x1, y1, x2, y2, fill, fillOpacity };
    }

    protected calculateTickLines(
        ticks: TickDatum[],
        direction: number,
        scrollbarThickness: number = 0
    ): AxisLineDatum[] {
        return ticks.map((tick) => this.calculateTickLine(tick, tick.index, direction, ticks, scrollbarThickness));
    }

    protected calculateTickLine(
        { isPrimary, tickId, translation: offset }: Pick<TickDatum, 'isPrimary' | 'tickId' | 'translation'>,
        _index: number,
        direction: number,
        _ticks: TickDatum[],
        scrollbarThickness: number = 0
    ): AxisLineDatum {
        const { horizontal, primaryTick } = this;
        const tick = this.options.tick;

        const datumTick = isPrimary && primaryTick ? primaryTick : tick;
        const tickSize = this.getTickSize(datumTick);
        const tickSpacing = this.getTickSpacing(datumTick);
        const tickOffset = -direction * (scrollbarThickness + tickSpacing);
        const h = -direction * tickSize;
        const [x1, y1, x2, y2] = horizontal
            ? [offset, tickOffset, offset, tickOffset + h]
            : [tickOffset, offset, tickOffset + h, offset];
        const { stroke, width: strokeWidth } = datumTick;
        const lineDash = undefined;

        return { tickId, offset, x1, y1, x2, y2, stroke, strokeWidth, lineDash };
    }

    override update() {
        this.updateDirection();
        this.labelSource.nodeDataVersion++;

        const previousTicksIds = Array.from(this.tickLabelGroupSelection.nodes(), (node) => node.unsafeDatum.tickId);

        super.update();

        const { tickLayout } = this;
        this.updateTitle(this.scale.domain, this.resolveTitleSpacing(tickLayout?.spacing ?? 0));

        if (!this.animatable) {
            this.moduleCtx.animationManager.skipCurrentBatch();
        }

        if (tickLayout) {
            const { ticks } = tickLayout;

            if (this.animationManager.isSkipped()) {
                this.resetSelectionNodes();
            } else {
                const tickIds = ticks.map((datum) => datum.tickId);
                const diff = diffArrays(previousTicksIds, tickIds);
                this.animationState.transition('update', diff);
            }
        }

        const { enabled, stroke, strokeWidth, strokeOpacity, lineDash } = this.options.line;
        // Without this the layout isn't consistent when enabling/disabling the line, padding configurations are not respected.
        this.lineNode.setProperties({ stroke, strokeWidth: enabled ? strokeWidth : 0, strokeOpacity, lineDash });

        this.updateTickLines();
        this.updateGridLines();
        this.updateGridFills();
    }

    private getAxisTransform() {
        return {
            completeTransform: {
                translationX: Math.floor(this.translation.x + this.crossAxisTranslation.x),
                translationY: Math.floor(this.translation.y + this.crossAxisTranslation.y),
            },
            positionOnlyTransform: {
                translationX: Math.floor(this.translation.x),
                translationY: Math.floor(this.translation.y),
            },
        };
    }

    protected override getLayoutTranslation(): { x: number; y: number } {
        const {
            completeTransform: { translationX, translationY },
        } = this.getAxisTransform();
        return { x: translationX, y: translationY };
    }

    override getLayoutState() {
        const layout = super.getLayoutState();
        const crosshairOffset = this.isCrosshairLabelAtEdge() ? { x: 0, y: 0 } : { ...this.crossAxisTranslation };
        return { ...layout, position: this.position, crosshairOffset };
    }

    protected override updatePosition(): void {
        super.updatePosition();

        const { completeTransform, positionOnlyTransform } = this.getAxisTransform();
        const labelsTransform = this.isLabelsAtEdge() ? positionOnlyTransform : completeTransform;
        this.tickLineGroup.datum = labelsTransform;
        this.tickLabelGroup.datum = labelsTransform;
        this.lineNodeGroup.datum = completeTransform;
        this.headingLabelGroup.datum = this.isTitleAtEdge() ? positionOnlyTransform : completeTransform;
    }

    protected override getCanvasBounds(): BBox {
        const labelsAtEdge = this.isLabelsAtEdge();

        if (!labelsAtEdge && !this.isTitleAtEdge()) return super.getCanvasBounds();

        // Interaction follows the ticks and labels, so a group drawn at the other location is left out
        // instead of merged in — everything between the two belongs to the series.
        const groups: Node[] = [this.tickLineGroup, this.tickLabelGroup];
        if (!labelsAtEdge) groups.push(this.lineNodeGroup);
        if (this.titleRendersWithLabels()) groups.push(this.headingLabelGroup);

        return BBox.merge(groups.map((group) => Transformable.toCanvas(group)));
    }

    setAxisVisible(visible: boolean) {
        this.labelSource.nodeDataVersion++;
        this.tickLineGroup.visible = visible && (this.options.tick.enabled || (this.primaryTick?.enabled ?? false));
        this.tickLabelGroup.visible = visible && (this.options.label.enabled || (this.primaryTick?.enabled ?? false));
        this.lineNodeGroup.visible = visible;
        this.headingLabelGroup.visible = visible;
    }

    private getAxisLineCoordinates() {
        const { horizontal } = this;
        const [c1, c2] = findMinMax(this.lineRange ?? this.range);

        return horizontal ? { x1: c1, x2: c2, y1: 0, y2: 0 } : { x1: 0, x2: 0, y1: c1, y2: c2 };
    }

    private getTickLineBBox(datum: TickDatum, scrollbarThickness: number) {
        const { translation } = datum;
        const { position, primaryTick } = this;
        let tickSize = this.getTickSize();
        if (primaryTick?.enabled) {
            tickSize = Math.max(tickSize, this.getTickSize(primaryTick));
        }
        const direction = position === 'bottom' || position === 'right' ? -1 : 1;
        const tickSpacing = this.getTickSpacing(this.options.tick);
        const tickOffset = -direction * (scrollbarThickness + tickSpacing);
        const start = tickOffset;
        const end = tickOffset - direction * (tickSize + tickSpacing);
        const min = Math.min(start, end);
        const max = Math.max(start, end);
        switch (position) {
            case 'top':
                return new BBox(translation, min, 0, max - min);
            case 'bottom':
                return new BBox(translation, min, 0, max - min);
            case 'left':
                return new BBox(min, translation, max - min, 0);
            case 'right':
                return new BBox(min, translation, max - min, 0);
        }
    }

    protected lineNodeBBox() {
        const { position, seriesAreaPadding } = this;
        const { y1, y2 } = this.getAxisLineCoordinates();
        const dy = y2 - y1;
        switch (position) {
            case 'top':
                return new BBox(y1, -seriesAreaPadding, dy, seriesAreaPadding);
            case 'bottom':
                return new BBox(y1, 0, dy, seriesAreaPadding);
            case 'left':
                return new BBox(-seriesAreaPadding, y1, seriesAreaPadding, dy);
            case 'right':
                return new BBox(0, y1, seriesAreaPadding, dy);
        }
    }

    protected titleBBox(domain: D[], spacing: number) {
        const { tempCaption } = this;
        tempCaption.node.setProperties(this.titleProps(tempCaption, domain, spacing));
        this.wrapTitleText(tempCaption);
        return tempCaption.node.getBBox();
    }

    private wrapTitleText(caption: Caption) {
        const rangeLength = Math.abs(this.range[1] - this.range[0]);
        const axisLength = rangeLength === 0 || Number.isNaN(rangeLength) ? Infinity : rangeLength;
        const thickness = this.options.thickness ?? Infinity;
        const orientation = this.options.title.orientation ?? defaultTitleOrientation(this.position);
        if (isTitleAcrossAxis(this.position, orientation)) {
            caption.computeTextWrap(thickness, axisLength);
        } else {
            caption.computeTextWrap(axisLength, thickness);
        }
    }

    /** Room an outer scrollbar takes from the axis cap; an inner one is counted by `getScrollbarThickness()`. */
    protected getOuterScrollbarSize(scrollbar: ScrollbarLayout | undefined): number {
        return scrollbar?.enabled && scrollbar.placement !== 'inner' ? scrollbar.spacing + scrollbar.thickness : 0;
    }

    private getLabelRoom(scrollbar: ScrollbarLayout | undefined, scrollbarThickness: number) {
        const room =
            (this.chartLayout?.sizeLimit ?? Infinity) -
            this.getTickSize() -
            this.getTickSpacing() -
            this.seriesAreaPadding -
            scrollbarThickness -
            this.getOuterScrollbarSize(scrollbar);
        return Math.max(0, Math.floor(room));
    }

    protected getScrollbarThickness(scrollbar?: ScrollbarLayout): number {
        if (!scrollbar?.enabled) return 0;
        return scrollbar.placement === 'inner' ? scrollbar.spacing + scrollbar.thickness : 0;
    }

    protected resolveScrollbarLayout(
        scrollbar: ScrollbarLayout | undefined,
        labelThickness: number
    ): (ScrollbarLayout & { offset: number }) | undefined {
        if (!scrollbar) return;

        const { position } = this;
        const direction = position === 'top' || position === 'left' ? -1 : 1;

        if (scrollbar.placement === 'inner') {
            const offset = direction === 1 ? scrollbar.spacing : -scrollbar.spacing - scrollbar.thickness;
            return { ...scrollbar, offset };
        }

        const naturalExtent = labelThickness + scrollbar.spacing + scrollbar.thickness;
        const extent = Math.min(naturalExtent, this.maxOuterScrollbarExtent(scrollbar));
        const offset = direction === 1 ? extent - scrollbar.thickness : -extent;

        return { ...scrollbar, offset };
    }

    /** Keeps the track within the axis width granted by the chart, but never inside the series area. */
    private maxOuterScrollbarExtent(scrollbar: ScrollbarLayout) {
        return Math.max((this.chartLayout?.sizeLimit ?? Infinity) + this.options.label.spacing, scrollbar.thickness);
    }

    private outerScrollbarExtent(scrollbar: ScrollbarLayout | undefined, labelThickness: number) {
        if (scrollbar == null || scrollbar.placement === 'inner') return;
        return labelThickness + scrollbar.spacing + scrollbar.thickness;
    }

    private outerScrollbarFits(scrollbar: ScrollbarLayout | undefined, extent: number | undefined) {
        return scrollbar == null || extent == null || extent <= this.maxOuterScrollbarExtent(scrollbar);
    }

    protected applyScrollbarLayout(
        boxes: BBox[],
        labelThickness: number,
        scrollbar: ScrollbarLayout | undefined
    ): { spacing: number; scrollbarLayout: (ScrollbarLayout & { offset: number }) | undefined } {
        const scrollbarLayout = this.resolveScrollbarLayout(scrollbar, labelThickness);

        let spacing = labelThickness;
        if (scrollbarLayout) {
            const { offset, thickness, placement } = scrollbarLayout;
            if (placement === 'outer') {
                // Distance from the series edge to the far side of the track, whichever side it is on.
                spacing = Math.max(offset + thickness, -offset);
            }
            if (this.horizontal) {
                boxes.push(new BBox(0, offset, 0, thickness));
            } else {
                boxes.push(new BBox(offset, 0, thickness, 0));
            }
        }

        return { spacing, scrollbarLayout };
    }

    /** The tick labels this axis draws, or `undefined` when it draws none. */
    protected getDrawnTickLabels(): readonly LabelNodeDatum[] | undefined {
        const labelsEnabled = this.options.label.enabled || (this.primaryLabel?.enabled ?? false);
        return labelsEnabled ? this.tickLayout?.labels : undefined;
    }

    private getTickLabelBoxes(seriesRect: BBox): BBox[] {
        const { tickLabelGroup } = this;
        const translation = tickLabelGroup.datum;
        const labels = this.getDrawnTickLabels();
        if (!tickLabelGroup.visible || labels == null || translation == null) {
            return [];
        }

        const boxes: BBox[] = [];
        this.measureTickLabels(
            labels,
            boxes,
            translation.translationX - seriesRect.x,
            translation.translationY - seriesRect.y
        );
        return boxes;
    }

    private measureTickLabels(labels: readonly LabelNodeDatum[], boxes: BBox[], offsetX = 0, offsetY = 0) {
        const { tempText } = this;
        for (const datum of labels) {
            if (!datum.visible) continue;

            tempText.setProperties(datum);

            const box = tempText.getBBox();
            if (box != null) {
                boxes.push(offsetX === 0 && offsetY === 0 ? box : box.clone().translate(offsetX, offsetY));
            }
        }
    }

    private measureAxisLayout(
        domain: D[],
        ticks: TickDatum[],
        labels: LabelNodeDatum[],
        scrollbar: ScrollbarLayout | undefined,
        scrollbarThickness: number
    ) {
        const { primaryTick, primaryLabel, position, horizontal, seriesAreaPadding } = this;
        const tick = this.options.tick;
        const label = this.options.label;
        const title = this.options.title;
        const boxes: BBox[] = [];

        boxes.push(this.lineNodeBBox());

        if (tick.enabled || primaryTick?.enabled) {
            for (const datum of ticks) {
                boxes.push(this.getTickLineBBox(datum, scrollbarThickness));
            }
        }

        if (label.enabled) {
            this.measureTickLabels(labels, boxes);
        }

        if (primaryLabel?.enabled && position === 'bottom') {
            const inexactMeasurementPadding = 2;

            // Force base min-height
            boxes.push(
                new BBox(
                    0,
                    drawnLineHeight(label) + inexactMeasurementPadding,
                    1,
                    this.getTickSize(tick) + this.getTickSpacing(tick) + label.spacing + seriesAreaPadding
                )
            );

            if (primaryLabel.format != null) {
                const { format } = primaryLabel;
                const formats = isPlainObject(format) ? Object.values(format) : [format];
                const maxLines = formats.reduce((m, f) => Math.max(m, countLines(f)), 0);
                boxes.push(
                    new BBox(
                        0,
                        this.getTickSize(primaryTick ?? tick) +
                            this.getTickSpacing(primaryTick ?? tick) +
                            primaryLabel.spacing +
                            seriesAreaPadding,
                        1,
                        maxLines * drawnLineHeight(primaryLabel) + inexactMeasurementPadding
                    )
                );
            }
        }

        const combined = BBox.merge(boxes);
        const labelThickness = horizontal ? combined.height : combined.width;
        const { spacing, scrollbarLayout } = this.applyScrollbarLayout(boxes, labelThickness, scrollbar);
        this.layout.labelThickness = labelThickness;
        this.layout.scrollbar = scrollbarLayout;

        this.titleThickness = 0;
        if (title.enabled) {
            const titleBox = this.titleBBox(domain, this.resolveTitleSpacing(spacing));
            boxes.push(titleBox);

            const titleExtent = BBox.merge([this.lineNodeBBox(), titleBox]);
            this.titleThickness = horizontal ? titleExtent.height : titleExtent.width;
        }

        const bbox = BBox.merge(boxes);
        return { bbox, spacing, labelThickness };
    }

    isTitleAtEdge() {
        const { crossAt, title } = this.options;
        if (crossAt == null) return false;
        // An omitted placement on a title-less axis must keep the crossing width path in `calculateCrossAtAxisWidth`.
        return (crossAt.titlePlacement ?? (title.enabled ? 'edge' : 'crossing')) === 'edge';
    }

    isLabelsAtEdge() {
        return this.options.crossAt?.labelPlacement === 'edge';
    }

    private isCrosshairLabelAtEdge() {
        return (this.options.crossAt?.crosshairLabelPlacement ?? 'edge') === 'edge';
    }

    crosshairLabelNeedsEdgeSpace(): boolean {
        if (!this.isCrosshairLabelAtEdge()) return false;
        return this.getModuleMap().getModule<{ labelEnabled: boolean }>('crosshair')?.labelEnabled === true;
    }

    /** The title and labels render in the same place unless exactly one of them is at the edge. */
    private titleRendersWithLabels() {
        return this.isTitleAtEdge() === this.isLabelsAtEdge();
    }

    /** The title has to clear the labels, or the crosshair label band, wherever they share its location. */
    private resolveTitleSpacing(spacing: number) {
        const clearsEdgeCrosshairLabel = this.isTitleAtEdge() && this.crosshairLabelNeedsEdgeSpace();
        return this.titleRendersWithLabels() || clearsEdgeCrosshairLabel ? spacing : 0;
    }

    /** Thickness occupied at the `position` edge and at the crossing point, which `crossAt` can split apart. */
    getCrossAtThicknesses(): { atEdge: number; atCrossing: number } {
        const titleAtEdge = this.isTitleAtEdge();
        const labelsAtEdge = this.isLabelsAtEdge();
        const crosshairLabelAtEdge = this.crosshairLabelNeedsEdgeSpace();

        const title = this.titleThickness;
        const labels = this.layout.labelThickness ?? 0;

        return {
            atEdge: Math.max(titleAtEdge ? title : 0, labelsAtEdge || crosshairLabelAtEdge ? labels : 0),
            atCrossing: Math.max(titleAtEdge ? 0 : title, labelsAtEdge ? 0 : labels),
        };
    }

    protected titleProps(caption: Caption, domain: D[], spacing: number) {
        const title = this.options.title;

        caption.applyTitle(title);
        if (!title.enabled) {
            return {
                visible: false,
                text: '',
                textAlign: 'center' as const,
                textBaseline: 'bottom' as const,
                x: 0,
                y: 0,
                rotationCenterX: 0,
                rotationCenterY: 0,
                rotation: 0,
            };
        }

        const { range } = this;
        const midOffset = (range[0] + range[1]) / 2;
        const padding = title.spacing + spacing;

        let x: number;
        let y: number;
        switch (this.position) {
            case 'top':
                x = midOffset;
                y = -padding;
                break;
            case 'bottom':
                x = midOffset;
                y = padding;
                break;
            case 'left':
                x = -padding;
                y = midOffset;
                break;
            case 'right':
                x = padding;
                y = midOffset;
                break;
        }

        const { rotation, textAlign, textBaseline } = getTitleOrientationLayout(
            this.position,
            title.orientation ?? defaultTitleOrientation(this.position)
        );

        const { formatter = (p) => p.defaultValue } = title;
        const text = this.cachedCallWithContext(formatter, this.getTitleFormatterParams(domain));
        caption.setText(text);

        return {
            visible: true,
            text,
            textAlign,
            textBaseline,
            x,
            y,
            rotationCenterX: x,
            rotationCenterY: y,
            rotation,
        };
    }

    /** See {@link AxisLayout.label.boxOffset}, which this is reported through. */
    private labelBoxOffset(label: NormalisedBaseAxisLabelOptions): number {
        return -getAxisLabelSideFlag(this.mirrored) * expandLabelBoxExtent(label)[this.position];
    }

    protected override getLabelBoxOffset(): number {
        return this.labelBoxOffset(this.options.label);
    }

    private getTickLabelProps(
        datum: TickDatum,
        tickGenerationResult: { rotation: number; textAlign: ResolvedTextAlign; textBaseline: VerticalAlign },
        scrollbarThickness: number
    ): LabelNodeDatum {
        const { horizontal, primaryLabel, primaryTick, seriesAreaPadding, scale } = this;
        const { tickId, tickLabel: text = '', isPrimary, textUntruncated, fitSource } = datum;
        const translation = datum.translation + (datum.labelShift ?? 0);
        const label = isPrimary && primaryLabel?.enabled ? primaryLabel : this.options.label;
        const tick = isPrimary && primaryTick?.enabled ? primaryTick : this.options.tick;
        const { rotation } = tickGenerationResult;
        // A configured `label.textAlign` overrides the alignment derived from the axis side and the
        // label rotation. Unset (the default) leaves the computed value untouched.
        const labelTextAlign = this.resolveLabelTextAlign(label.textAlign);
        const textAlign = labelTextAlign ?? tickGenerationResult.textAlign;
        const textBaseline = this.resolveLabelBaseline(label.verticalAlign) ?? tickGenerationResult.textBaseline;
        const { range } = scale;
        const sideFlag = getAxisLabelSideFlag(this.mirrored);
        let labelOffset =
            sideFlag *
            (this.getTickSize(tick) +
                this.getTickSpacing(tick) +
                label.spacing +
                seriesAreaPadding +
                this.labelBoxOffset(label));

        if (scrollbarThickness !== 0) {
            labelOffset += sideFlag * scrollbarThickness;
        }
        const visible = text !== '';

        // A band scale ticks the middle of each band, but a configured alignment aligns against the
        // band edge; only the horizontal axis needs the correction (`alignLabelBands` covers vertical).
        const bandEdgeOffset = horizontal ? getBandEdgeOffset(scale.bandwidth ?? 0, labelTextAlign) : 0;
        // The transpose: `verticalAlign` acts along a vertical axis, so it is that axis that needs
        // the band-edge correction (`alignLabelBands` covers the horizontal one).
        const bandEdgeOffsetY = horizontal ? 0 : getVerticalBandEdgeOffset(scale.bandwidth ?? 0, label.verticalAlign);

        const x = horizontal ? translation + bandEdgeOffset : labelOffset;
        const y = horizontal ? -labelOffset : translation + bandEdgeOffsetY;

        // A fitted label was styled from its formatter output, so the styler sees that here too.
        const style = this.getLabelStyles({ value: datum.tick, formattedValue: fitSource ?? text }, undefined, label);
        return {
            ...(datum.fontSize == null
                ? style
                : { ...style, fontSize: datum.fontSize, lineHeight: lineHeightAtSize(style, datum.fontSize) }),
            tickId,
            rotation,
            text,
            textAlign,
            textBaseline,
            textUntruncated,
            visible,
            x,
            y,
            rotationCenterX: x,
            rotationCenterY: y,
            range,
        };
    }

    // A continuous vertical axis has no band to align within, so `'top'` means above the tick.
    private resolveLabelBaseline(verticalAlign: VerticalAlign | undefined): VerticalAlign | undefined {
        if (verticalAlign == null || this.horizontal || this.scale.bandwidth != null) return verticalAlign;
        return OPPOSITE_BASELINE[verticalAlign];
    }

    /**
     * Whether a configured `label.verticalAlign` will band-flush this axis's labels across the axis
     * line. Only a horizontal axis flushes on `verticalAlign`; on a vertical one the option acts
     * along the axis, where it cannot change the separation collision avoidance measures.
     */
    private bandFlushesLabels() {
        return (
            this.horizontal && (this.options.label.verticalAlign != null || this.primaryLabel?.verticalAlign != null)
        );
    }

    /**
     * How far `alignLabelBands` will move each label across the axis, run on a throwaway copy of the
     * label data so collision avoidance can measure the geometry it will actually render. Shares
     * `alignLabelBands` rather than restating its band maths, so the two cannot drift apart.
     */
    private measureLabelBandOffsets(
        ticks: TickDatum[],
        tickGenerationResult: { rotation: number; textAlign: ResolvedTextAlign; textBaseline: VerticalAlign },
        scrollbarThickness: number
    ): number[] | undefined {
        if (tickGenerationResult.rotation === 0 && !this.bandFlushesLabels()) {
            return undefined;
        }
        const labels = ticks.map((d) => this.getTickLabelProps(d, tickGenerationResult, scrollbarThickness));
        // `getTickLabelProps` places the label offset at `-y` on a horizontal axis and at `x` on a vertical one.
        const crossOffset = this.horizontal ? (l: LabelNodeDatum) => -l.y : (l: LabelNodeDatum) => l.x;
        const before = labels.map(crossOffset);
        this.alignLabelBands(ticks, labels, tickGenerationResult);
        return labels.map((l, i) => crossOffset(l) - before[i]);
    }

    /**
     * Re-anchor labels across the axis line: a configured cross-axis alignment flushes each tier within
     * its reserved band, otherwise a rotated label's box is pinned to the anchor to keep the unrotated gap.
     */
    private alignLabelBands(
        ticks: TickDatum[],
        labels: LabelNodeDatum[],
        tickGenerationResult: { rotation: number; textAlign: ResolvedTextAlign; textBaseline: VerticalAlign }
    ) {
        const leafLabel = this.options.label;
        const { primaryLabel } = this;
        const { rotation } = tickGenerationResult;
        const anchorRotated = rotation !== 0;

        if (
            !anchorRotated &&
            leafLabel.textAlign == null &&
            primaryLabel?.textAlign == null &&
            leafLabel.verticalAlign == null &&
            primaryLabel?.verticalAlign == null
        ) {
            return;
        }

        const { horizontal, tempText } = this;
        // `getTickLabelProps` negates the label offset on `y`, flipping outward on a horizontal axis.
        const outward = horizontal ? -getAxisLabelSideFlag(this.mirrored) : getAxisLabelSideFlag(this.mirrored);
        const primaryEnabled = primaryLabel?.enabled ?? false;

        for (const primaryTier of [false, true]) {
            const tierLabel = primaryTier ? primaryLabel : leafLabel;
            const textAlign = this.resolveLabelTextAlign(tierLabel?.textAlign);
            const verticalAlign = tierLabel?.verticalAlign;

            // Decided before anything is measured: this runs twice per layout per axis, so a tier the
            // anchor already places correctly must not pay for a measurement pass it cannot use.
            const alignment = horizontal ? verticalAlign : textAlign;
            if (alignment == null && !anchorRotated) continue;

            const measured: { datum: LabelNodeDatum; extent: LabelExtent; innerPadding: number }[] = [];
            let maxLabelExtent = 0;
            for (let i = 0; i < labels.length; i += 1) {
                if ((ticks[i].isPrimary && primaryEnabled) !== primaryTier) continue;

                const datum = labels[i];
                if (!datum.visible) continue;

                tempText.setProperties(datum);
                // The transformed box already carries the label's rotation, which the extents below
                // apply themselves.
                const box = tempText.computeBBoxWithoutTransforms();
                if (box == null) continue;

                // `tempText` measures unboxed glyphs, which is what the alignments anchor; the pin grows
                // them by the label's own resolved padding, which an `itemStyler` can set.
                let measuredBox: LabelBox = box;
                let innerPadding = 0;
                if (alignment == null) {
                    const padding = expandLabelBoxExtent(datum);
                    measuredBox = {
                        x: box.x - padding.left,
                        y: box.y - padding.top,
                        width: box.width + padding.left + padding.right,
                        height: box.height + padding.top + padding.bottom,
                    };
                    if (horizontal) {
                        innerPadding = outward > 0 ? padding.top : padding.bottom;
                    } else {
                        innerPadding = outward > 0 ? padding.left : padding.right;
                    }
                }
                const extent = getRotatedLabelExtent(measuredBox, datum.x, datum.y, rotation);
                measured.push({ datum, extent, innerPadding });
                // The band runs across the axis, so its depth is the deepest label in that direction.
                const labelExtent = horizontal ? extent.y1 - extent.y0 : extent.x1 - extent.x0;
                maxLabelExtent = Math.max(maxLabelExtent, labelExtent);
            }

            if (maxLabelExtent <= 0) continue;

            for (const { datum, extent, innerPadding } of measured) {
                // `inner` is the band edge nearest the axis line - the anchor, taken verbatim so the
                // tick, padding and scrollbar terms are inherited rather than re-derived.
                const inner = horizontal ? datum.y : datum.x;
                const outer = inner + outward * maxLabelExtent;
                const bandStart = Math.min(inner, outer);
                const bandEnd = Math.max(inner, outer);
                const lo = horizontal ? extent.y0 : extent.x0;
                const hi = horizontal ? extent.y1 : extent.x1;

                let position;
                if (alignment == null) {
                    position = inner - outward * innerPadding - (outward > 0 ? lo : hi);
                } else if (alignment === 'top' || alignment === 'left') {
                    position = bandStart - lo;
                } else if (alignment === 'bottom' || alignment === 'right') {
                    position = bandEnd - hi;
                } else {
                    position = (bandStart + bandEnd) / 2 - (lo + hi) / 2;
                }

                if (horizontal) {
                    datum.y = position;
                    datum.rotationCenterY = position;
                } else {
                    datum.x = position;
                    datum.rotationCenterX = position;
                }
            }
        }
    }

    protected updateSelections() {
        if (!this.tickLayout) return;

        const lineData = this.getAxisLineCoordinates();
        const { tickLines, gridLines, gridFills, labels } = this.tickLayout;

        const getDatumId = (datum: AxisLabelDatum | AxisLineDatum | AxisFillDatum) => datum.tickId;

        this.lineNode.datum = lineData;
        this.gridLineGroupSelection.update(this.options.gridLine.enabled ? gridLines : [], undefined, getDatumId);
        this.gridFillGroupSelection.update(this.options.gridLine.enabled ? gridFills : [], undefined, getDatumId);
        this.tickLineGroupSelection.update(tickLines, undefined, getDatumId);
        const labelsEnabled = this.options.label.enabled || (this.primaryLabel?.enabled ?? false);
        this.tickLabelGroupSelection.update(labelsEnabled ? labels : [], undefined, getDatumId);
    }

    protected updateGridLines() {
        this.gridLineGroupSelection.each((line, datum) => {
            line.stroke = datum.stroke;
            line.strokeWidth = datum.strokeWidth;
            line.lineDash = datum.lineDash;
        });
    }

    protected updateGridFills() {
        this.gridFillGroupSelection.each((rect, datum) => {
            rect.fill = datum.fill;
            rect.fillOpacity = datum.fillOpacity ?? 1;
        });
    }

    protected updateTickLines() {
        this.tickLineGroupSelection.each((line, datum) => {
            line.stroke = datum.stroke;
            line.strokeWidth = datum.strokeWidth;
            line.lineDash = datum.lineDash;
        });
    }

    protected override getA11YTitleBounds(): BBox | undefined {
        const { node } = this.caption;
        const { datum } = node;
        if (!node.visible || datum == null) return undefined;

        // Measured from the datum, not the node, which may still be animating towards it.
        const { a11yTempText } = this;
        const { x, y, rotation, rotationCenterX, rotationCenterY } = datum;
        a11yTempText.setProperties({ x, y, rotation, rotationCenterX, rotationCenterY });
        a11yTempText.text = node.text;
        a11yTempText.textAlign = node.textAlign;
        a11yTempText.textBaseline = node.textBaseline;
        a11yTempText.setFont(node);
        a11yTempText.setBoxing({});
        const bbox = a11yTempText.getBBox();
        return bbox == null ? undefined : Transformable.toCanvas(this.headingLabelGroup, bbox);
    }

    protected updateTitle(domain: D[], spacing: number): void {
        const { caption } = this;
        const titleProps = this.titleProps(caption, domain, spacing);
        caption.node.visible = titleProps.visible;
        caption.node.text = titleProps.text;
        caption.node.textAlign = titleProps.textAlign;
        caption.node.textBaseline = titleProps.textBaseline;
        caption.node.datum = titleProps;

        if (titleProps.visible) {
            this.wrapTitleText(caption);
        }
    }

    protected updateLabels() {
        const labelsEnabled = this.options.label.enabled || (this.primaryLabel?.enabled ?? false);
        if (!labelsEnabled) return;

        // Apply label option values
        this.tickLabelGroupSelection.each((node, datum) => {
            node.fill = datum.color;
            node.text = datum.text;
            node.textBaseline = datum.textBaseline;
            node.textAlign = datum.textAlign ?? 'center';
            node.pointerEvents = datum.textUntruncated == null ? PointerEvents.None : PointerEvents.All;
            node.setFont(datum);
            node.setBoxing(datum);
        });
    }

    private animateReadyUpdate(diff: FromToDiff) {
        const { animationManager } = this.moduleCtx;
        const selectionCtx = prepareAxisAnimationContext(this);
        const fns = prepareAxisAnimationFunctions(selectionCtx);

        fromToMotion(
            this.id,
            'axis-group',
            animationManager,
            [this.lineNodeGroup, this.tickLabelGroup, this.tickLineGroup, this.headingLabelGroup],
            fns.group
        );
        fromToMotion(this.id, 'line', animationManager, [this.lineNode], fns.line);
        fromToMotion(
            this.id,
            'line-paths',
            animationManager,
            [this.gridLineGroupSelection, this.tickLineGroupSelection],
            fns.tick,
            (_, d) => d.tickId,
            diff
        );
        fromToMotion(
            this.id,
            'tick-labels',
            animationManager,
            [this.tickLabelGroupSelection],
            fns.label,
            (node) => node.unsafeDatum.tickId,
            diff
        );
        fromToMotion(
            this.id,
            'title',
            animationManager,
            [this.caption.node],
            fns.label,
            (node) => node.unsafeDatum.tickId,
            diff
        );
    }

    protected resetSelectionNodes() {
        resetMotion(
            [this.lineNodeGroup, this.tickLabelGroup, this.tickLineGroup, this.headingLabelGroup],
            resetAxisGroupFn()
        );
        resetMotion([this.gridLineGroupSelection, this.tickLineGroupSelection], resetAxisLineSelectionFn());
        resetMotion([this.gridFillGroupSelection], resetAxisFillSelectionFn());
        resetMotion([this.tickLabelGroupSelection], resetAxisLabelSelectionFn());
        resetMotion([this.caption.node], resetAxisLabelSelectionFn());
        resetMotion([this.lineNode], resetAxisLineSelectionFn());
    }
}
