import type { AgAxisClickEvent } from 'ag-charts-community';
import { _ModuleSupport } from 'ag-charts-community';
import type {
    AxisID,
    AxisWidget,
    CallbackParamRules,
    CanvasPoint,
    ClickWidgetEvent,
    DblClickWidgetEvent,
    DragWidgetEvent,
    DynamicContext,
    MouseWidgetEvent,
} from 'ag-charts-core';
import {
    AbstractModuleInstance,
    BBox,
    ButtonWidget,
    ChartAxisDirection,
    GestureDeferredRefresh,
    boxEmpty,
    boxesEqual,
    callWithContext,
    rotatePoint,
} from 'ag-charts-core';

type AxisContext = _ModuleSupport.AxisContext;
type AxisA11YTickData = ReturnType<_ModuleSupport.AxisContext['getA11YTickData']>[number];
type AxisInteractionUpdateEvent = _ModuleSupport.AxisInteractionUpdateEvent;
type ChartRegistry = _ModuleSupport.ChartRegistry;
type ChartService = _ModuleSupport.ChartService;
type LayoutCompleteEvent = _ModuleSupport.LayoutCompleteEvent;
type SeriesAreaClickEvent = _ModuleSupport.SeriesAreaClickEvent;
type SeriesAreaContextMenuEvent = _ModuleSupport.SeriesAreaContextMenuEvent;
type SeriesAreaHoverEvent = _ModuleSupport.SeriesAreaHoverEvent;

type PartialAxisClickEvent = CallbackParamRules<Omit<AgAxisClickEvent<string>, 'type'>> & { type?: never };

type AxisHit = { axisId: AxisID; direction: ChartAxisDirection };

type FocusedTick = { axisId: AxisID; index: number };

type ProxyAxis = {
    axisId: AxisID;
    direction: ChartAxisDirection;
    div: AxisWidget;
    a11yTickData: AxisA11YTickData[];
    bounds?: BBox;
};

function hasAxisListener(chartService: ChartService, axisCtx: AxisContext, isDoubleClick: boolean): boolean {
    return isDoubleClick
        ? chartService.listeners.axisDoubleClick != null || axisCtx.listeners?.doubleClick != null
        : chartService.listeners.axisClick != null || axisCtx.listeners?.click != null;
}

function hasAxisClickListener(chartService: ChartService, axisCtx: AxisContext): boolean {
    return hasAxisListener(chartService, axisCtx, false) || hasAxisListener(chartService, axisCtx, true);
}

function hasDraggableAxes(ctx: DynamicContext<ChartRegistry>): boolean {
    const options = ctx.chartState.getValue('options');
    return !!(options?.zoom?.enabled && options.zoom.enableAxisDragging);
}

/** The axis-aligned box a tick's focus outline covers once its rotation is applied. */
function rotatedFocusBounds({ focusBounds, focusRotation }: AxisA11YTickData): BBox {
    if (focusRotation == null) return focusBounds;
    const { angle, originX, originY } = focusRotation;
    const { x, y, width, height } = focusBounds;
    const corners = [
        rotatePoint(x, y, angle, originX, originY),
        rotatePoint(x + width, y, angle, originX, originY),
        rotatePoint(x + width, y + height, angle, originX, originY),
        rotatePoint(x, y + height, angle, originX, originY),
    ];
    return BBox.merge(corners.map((corner) => ({ ...corner, width: 0, height: 0 })));
}

function needsTabStop(chartService: ChartService, axisCtx: AxisContext): boolean {
    return hasAxisListener(chartService, axisCtx, false);
}

/**
 * The AxisInteraction module handles interactions with the axes. In most cases it does this via the dom events on proxy
 * axis elements. However, in circumstances where the axes overlap the series area, such as when using the `crossAt`
 * option, we disable pointer events so we do not block other interactions, such as highlight. So it also listen to
 * events on the series area dom proxy and delegates them to the axes where appropriate. It does not handle any
 * effects of these interactions, those are expected to be handled by other modules.
 */
export class AxisInteraction extends AbstractModuleInstance {
    private readonly enabled = new Map<string, boolean>();
    private readonly enableDoubleClick = new Map<string, boolean>();
    private readonly enableDragging = new Map<string, boolean>();
    private readonly enableScrolling = new Map<string, boolean>();
    private readonly enableContextMenu = new Map<string, boolean>();

    private axes: ProxyAxis[] = [];

    // Tracks the axes that overlap with the series area.
    private readonly overlappingAxisIds = new Set<string>();

    private hoveredAxisId: string | undefined;
    private draggingAxisId: string | undefined;

    private seriesRect: BBox | undefined;

    // Each tick-button rewrite makes the next canvas text render restyle the document, so bursts and gestures defer it
    private readonly tickRefresh = new GestureDeferredRefresh(() => this.syncStaleTicks());

    constructor(readonly ctx: DynamicContext<ChartRegistry>) {
        super();

        const seriesDragInterpreter = ctx.widgets.seriesWidget.dragInterpreter;
        if (seriesDragInterpreter) {
            this.cleanup.register(
                seriesDragInterpreter.events.on('dblclick', (event) => this.onSeriesAreaDoubleClick(event)),
                seriesDragInterpreter.events.on('drag-start', (event) => this.onSeriesAreaDragStart(event)),
                seriesDragInterpreter.events.on('drag-move', (event) => this.onSeriesAreaDragMove(event)),
                seriesDragInterpreter.events.on('drag-end', (event) => this.onSeriesAreaDragEnd(event))
            );
        }
        this.cleanup.register(
            ctx.widgets.seriesWidget.addListener('wheel', () => this.tickRefresh.wheel()),
            ctx.eventsHub.on('scrollbar:wheel', () => this.tickRefresh.wheel())
        );

        this.cleanup.register(
            ctx.eventsHub.on('layout:complete', (event) => this.onLayoutComplete(event)),
            ctx.animationManager.addListener('animation-stop', () => this.onAnimationStop()),
            ctx.eventsHub.on('axis-interaction:update', (event) => this.onUpdate(event)),
            ctx.eventsHub.on('series-area:hover', (event) => this.onSeriesAreaHover(event)),
            ctx.eventsHub.on('series-area:click', (event) => this.onSeriesAreaClick(event)),
            ctx.eventsHub.on('series-area:contextmenu', (event) => this.onSeriesAreaContextMenu(event)),
            () => this.tickRefresh.destroy(),
            () => this.teardown()
        );
    }

    private teardown() {
        for (const a of this.axes) {
            a.div.releaseInteractions();
        }
        this.axes.length = 0;
    }

    private onLayoutComplete(event: LayoutCompleteEvent) {
        this.seriesRect = event.series.rect;
        this.refresh();
    }

    // Axes reach their new layout after `layout:complete`, so re-measure once they settle.
    // Unchanged proxies must not be rewritten: DOM writes outside an update force a reflow on the next one.
    private onAnimationStop() {
        if (this.needsProxies() && this.axes.some((axis) => this.hasAxisMoved(axis))) {
            // Animations end in a settled layout, so the tick buttons follow it unless a gesture is in progress.
            this.tickRefresh.settle();
            this.refresh();
        }
    }

    private hasAxisMoved(axis: ProxyAxis): boolean {
        const axisCtx = this.ctx.axisManager.getAxisIdContext(axis.axisId);
        if (axisCtx == null) return false;
        if (!boxesEqual(axisCtx.getCanvasBounds(), axis.bounds)) return true;

        const tickData = axisCtx.getA11YTickData();
        return (
            tickData.length !== axis.a11yTickData.length ||
            tickData.some(
                (tick, i) =>
                    !boxesEqual(tick.focusBounds, axis.a11yTickData[i].focusBounds) ||
                    tick.focusRotation?.angle !== axis.a11yTickData[i].focusRotation?.angle
            )
        );
    }

    private onUpdate(event: AxisInteractionUpdateEvent) {
        const { enabled, enableDoubleClick, enableDragging, enableScrolling, enableContextMenu, source } = event;

        this.enabled.set(source, enabled);
        this.enableDoubleClick.set(source, enableDoubleClick);
        this.enableDragging.set(source, enableDragging);
        this.enableScrolling.set(source, enableScrolling);
        this.enableContextMenu.set(source, enableContextMenu);

        this.refresh();
    }

    private needsProxies() {
        return (
            (this.isEnabled() &&
                (this.isEnabledDoubleClick() ||
                    this.isEnabledDragging() ||
                    this.isEnabledScrolling() ||
                    this.isEnabledContextMenu())) ||
            this.hasClickListeners()
        );
    }

    private refresh() {
        const focusedTick = this.findFocusedTick();

        const isEnabled = this.needsProxies();

        for (const axis of this.axes) {
            axis.div.setHidden(!isEnabled);
        }
        if (isEnabled) {
            this.processAxisDiff(focusedTick != null);
            this.updateOverlappingAxisPointerEvents();
        }

        if (focusedTick != null) {
            this.restoreTickFocus(focusedTick, isEnabled);
        }
    }

    private processAxisDiff(hasFocusedTick: boolean) {
        const { axisManager } = this.ctx;

        const axesCtx = [
            ...axisManager.getAxisContext(ChartAxisDirection.X),
            ...axisManager.getAxisContext(ChartAxisDirection.Y),
        ];

        const { removed, added } = this.diffAxisIds(axesCtx);

        if (removed.length > 0) {
            this.axes = this.axes.filter((entry) => {
                if (!removed.includes(entry.axisId)) return true;

                entry.div.releaseInteractions();
                this.overlappingAxisIds.delete(entry.axisId);

                if (this.hoveredAxisId === entry.axisId) this.hoveredAxisId = undefined;
                if (this.draggingAxisId === entry.axisId) this.draggingAxisId = undefined;

                return false;
            });
        }

        for (const newAxisCtx of added) {
            const { axisId, direction } = newAxisCtx;
            const proxyAxis = this.createAxisInteraction(axisId, direction);
            this.axes.push(proxyAxis);
        }

        const syncTicks = this.tickRefresh.request(hasFocusedTick);
        for (const axis of this.axes) {
            const axisCtx = axesCtx.find((ac) => ac.axisId === axis.axisId)!;
            this.updateAxisInteraction(axis, axisCtx);
            if (syncTicks) this.updateTickButtons(axis, axisCtx);
        }
    }

    private syncStaleTicks() {
        if (!this.needsProxies()) return;
        const focusedTick = this.findFocusedTick();
        for (const axis of this.axes) {
            const axisCtx = this.ctx.axisManager.getAxisIdContext(axis.axisId);
            if (axisCtx == null) continue;
            // Tick buttons are positioned relative to the axis bounds, so both must come from the same layout.
            this.updateAxisInteraction(axis, axisCtx);
            this.updateTickButtons(axis, axisCtx);
        }
        if (focusedTick != null) {
            this.restoreTickFocus(focusedTick, true);
        }
    }

    private findFocusedTick(): FocusedTick | undefined {
        for (const { axisId, div } of this.axes) {
            for (const button of div.acquireInteractions().tickButtons.iterateChildren()) {
                if (button.isFocused()) return { axisId, index: button.index };
            }
        }
    }

    /** Matches series item focus; with no tick to land on, focus goes to the series area rather than the document body. */
    private restoreTickFocus({ axisId, index }: FocusedTick, isEnabled: boolean) {
        const axis = this.axes.find((a) => a.axisId === axisId);
        const axisCtx = this.ctx.axisManager.getAxisIdContext(axisId);
        const canHoldFocus =
            isEnabled &&
            axis != null &&
            axisCtx != null &&
            needsTabStop(this.ctx.chartService, axisCtx) &&
            !boxEmpty(axisCtx.getCanvasBounds());
        if (canHoldFocus) {
            const buttons = [...axis.div.acquireInteractions().tickButtons.iterateChildren()];
            const target = buttons.at(Math.min(index, buttons.length - 1));
            if (target != null) {
                if (!target.isFocused()) target.focus();
                return;
            }
        }
        this.ctx.widgets.seriesWidget.focus({ preventScroll: true });
    }

    private onSeriesAreaHover(event: SeriesAreaHoverEvent) {
        // Ignore events that have already been consumed elsewhere.
        if (event.consumed) {
            if (this.hoveredAxisId != null) {
                this.hoveredAxisId = undefined;
                this.ctx.eventsHub.emit('axis-interaction:mouseleave', { event });
            }

            return;
        }

        // Only continue if we know we have axes that overlap the series area.
        if (!this.hasOverlappingAxes()) return;

        const axis = this.pickAxisAtPoint(event);
        if (axis) {
            this.hoveredAxisId = axis.axisId;
            this.ctx.eventsHub.emit('axis-interaction:mouseenter', {
                axisId: axis.axisId,
                direction: axis.direction,
                event,
            });
        } else {
            if (this.hoveredAxisId != null) {
                this.ctx.eventsHub.emit('axis-interaction:mouseleave', { event });
            }
            this.hoveredAxisId = undefined;
        }
    }

    private onSeriesAreaClick(event: SeriesAreaClickEvent) {
        if (event.sourceEvent.type !== 'dblclick') return;

        // Ignore events that have already been consumed elsewhere.
        if (event.consumed) return;

        // Only continue if we know we have axes that overlap the series area.
        if (!this.hasOverlappingAxes()) return;

        // Since the axis has already been hovered, we do not need to pick it.
        const axis = this.getAxis(this.hoveredAxisId);
        if (!axis) return;

        this.ctx.eventsHub.emit('axis-interaction:dblclick', {
            event,
            axisId: axis.axisId,
            direction: axis.direction,
        });
    }

    private onSeriesAreaContextMenu(event: SeriesAreaContextMenuEvent) {
        if (!this.isEnabled() || !this.isEnabledContextMenu()) return;

        // Only continue if we know we have axes that overlap the series area.
        if (!this.hasOverlappingAxes()) return;

        const axis = this.pickAxisAtPoint(event);
        if (!axis) return;

        // Annotate the overlapping axis so the series-area dispatch offers it as an additional region,
        // rather than dispatching a competing axis-only menu. This lets a node and an axis co-exist.
        event.regions.axis = this.pickAxisValue(axis.axisId, event);
    }

    private onSeriesAreaDoubleClick(event: DblClickWidgetEvent) {
        if (!this.isEnabled() || !this.isEnabledDoubleClick()) return;

        // Only continue if we know we have axes that overlap the series area.
        if (!this.hasOverlappingAxes()) return;

        // Since the axis has already been hovered, we do not need to pick it.
        const axis = this.getAxis(this.hoveredAxisId);
        if (!axis) return;

        this.ctx.eventsHub.emit('axis-interaction:dblclick', {
            event,
            axisId: axis.axisId,
            direction: axis.direction,
        });
    }

    private onSeriesAreaDragStart(event: DragWidgetEvent<'drag-start'>) {
        this.tickRefresh.dragStart();
        if (!this.isEnabled() || !this.isEnabledDragging()) return;

        // Since the axis has already been hovered, we do not need to pick it.
        const hoveredAxis = this.getAxis(this.hoveredAxisId);
        if (!hoveredAxis) return;

        // Check if the hovered axis is overlapping the series area, since it may have been set by hovering on the
        // axis dom element.
        if (!this.overlappingAxisIds.has(hoveredAxis.axisId)) return;

        this.draggingAxisId = hoveredAxis.axisId;

        this.ctx.eventsHub.emit('axis-interaction:drag-start', {
            axisId: hoveredAxis.axisId,
            direction: hoveredAxis.direction,
            event,
        });

        if (event.device === 'touch') {
            event.sourceEvent.preventDefault();
        }
    }

    private onSeriesAreaDragMove(event: DragWidgetEvent<'drag-move'>) {
        if (!this.isEnabled() || !this.isEnabledDragging() || this.draggingAxisId == null) return;

        // Check if the active axis is overlapping the series area, since it may have been set by dragging on the
        // axis dom element.
        if (!this.overlappingAxisIds.has(this.draggingAxisId)) return;

        // Since the axis has already been hovered, we do not need to pick it.
        const draggingAxis = this.getAxis(this.draggingAxisId);
        if (!draggingAxis) return;

        this.ctx.eventsHub.emit('axis-interaction:drag-move', {
            axisId: draggingAxis.axisId,
            direction: draggingAxis.direction,
            event,
        });
    }

    private onSeriesAreaDragEnd(event: DragWidgetEvent<'drag-end'>) {
        this.tickRefresh.dragEnd();
        if (this.draggingAxisId == null) return;

        // Check if the active axis is overlapping the series area, since it may have been set by dragging on the
        // axis dom element.
        if (!this.overlappingAxisIds.has(this.draggingAxisId)) return;

        const draggingAxis = this.getAxis(this.draggingAxisId);
        if (!draggingAxis) return;

        this.draggingAxisId = undefined;
        this.ctx.eventsHub.emit('axis-interaction:drag-end', {
            axisId: draggingAxis.axisId,
            direction: draggingAxis.direction,
            event,
        });
    }

    private onKeyboardClick(event: ClickWidgetEvent, axis: ProxyAxis, tickDataIndex: number) {
        const { axisId, a11yTickData, direction } = axis;

        const axisCtx = this.ctx.axisManager.getAxisIdContext(axisId);
        const tickData: AxisA11YTickData | undefined = a11yTickData[tickDataIndex];
        if (tickData == null || axisCtx == null) {
            return;
        }

        const params: PartialAxisClickEvent = {
            axisId: axisCtx.userAxisId,
            boundSeries: axisCtx.getBoundedSeries(),
            depth: tickData.depth,
            direction,
            domain: axisCtx.scale.domain,
            event: event.sourceEvent,
            groupPercentage: tickData.groupPercentage,
            index: tickData.index,
            value: tickData.value,
        };

        this.dispatchAxisClickEvent(axisCtx, params, false);
    }

    private pickAxisValue(axisId: AxisID, point: Readonly<CanvasPoint>) {
        return this.ctx.axisManager.getAxisIdContext(axisId)?.pickValue(point);
    }

    /**
     * Fires the `axes[].listeners` callbacks and their chart-level `axisClick` / `axisDoubleClick`
     * counterparts. The picked value is resolved exactly as it is for the axis context menu.
     */
    private dispatchAxisClick(axisId: AxisID, widgetEvent: ClickWidgetEvent | DblClickWidgetEvent) {
        // Keyboard-synthetic clicks carry no pointer coordinates, so there is nothing to pick.
        if (widgetEvent.device === 'keyboard') return;

        if (!this.axes.some((axis) => axis.axisId === axisId)) return;

        const isDoubleClick = widgetEvent.type === 'dblclick';
        const axisCtx = this.ctx.axisManager.getAxisIdContext(axisId);
        // AG-18378: An axis proxy covers the axis area even when only the context menu needs it, so a click no axis
        // listener wants is handed back to the chart-level listener - unless zoom owns the axis interaction.
        if (axisCtx != null && !hasAxisListener(this.ctx.chartService, axisCtx, isDoubleClick)) {
            if (!this.enabled.get('zoom')) {
                this.ctx.chartService.callListener({
                    type: isDoubleClick ? 'doubleClick' : 'click',
                    event: widgetEvent.sourceEvent,
                    coordinates: undefined,
                });
            }
            return;
        }

        const pick = axisCtx?.pickValue({ canvasX: widgetEvent.canvasX, canvasY: widgetEvent.canvasY });
        if (!axisCtx || !pick) return;

        const { direction, boundSeries, domain, value, index, depth, groupPercentage } = pick;
        const params = {
            event: widgetEvent.sourceEvent,
            axisId: pick.axisId,
            direction,
            boundSeries,
            domain,
            value,
            index,
            depth,
            groupPercentage,
        };

        this.dispatchAxisClickEvent(axisCtx, params, isDoubleClick);
    }

    private dispatchAxisClickEvent(axisCtx: AxisContext, params: PartialAxisClickEvent, isDoubleClick: boolean) {
        const listener = isDoubleClick ? axisCtx.listeners?.doubleClick : axisCtx.listeners?.click;
        if (listener) {
            // `axes[].context` takes precedence over `chart.context`.
            const apiEvent: Omit<AgAxisClickEvent<'click' | 'doubleClick', never>, 'context'> = {
                type: isDoubleClick ? 'doubleClick' : 'click',
                ...params,
            };
            callWithContext([axisCtx.caller, this.ctx.chartService], listener, apiEvent);
        }

        // The chart-level listener fires alongside the axis-level one, as `seriesNodeClick` does.
        const chartEventType = isDoubleClick ? 'axisDoubleClick' : 'axisClick';
        this.ctx.chartService.callListener({ type: chartEventType, ...params });
    }

    private dispatchAxisContextMenu(
        axisId: AxisID,
        widgetEvent: MouseWidgetEvent<'contextmenu'>,
        canvasX: number,
        canvasY: number
    ) {
        const pick = this.pickAxisValue(axisId, { canvasX, canvasY });
        if (!pick) return;

        this.ctx.contextMenuRegistry?.dispatchContext('axis', { widgetEvent, canvasX, canvasY }, pick);
    }

    private pickAxisAtPoint(point: Readonly<CanvasPoint>): AxisHit | undefined {
        for (const axis of this.axes) {
            if (!this.overlappingAxisIds.has(axis.axisId)) continue;
            if (axis.bounds?.containsPoint(point.canvasX, point.canvasY)) {
                return { axisId: axis.axisId, direction: axis.direction };
            }
        }
        return undefined;
    }

    private hasOverlappingAxes(): boolean {
        return this.overlappingAxisIds.size > 0;
    }

    private getAxis(axisId: string | undefined): AxisHit | undefined {
        if (axisId == null) return undefined;
        const axis = this.axes.find((a) => a.axisId === axisId);
        return axis ? { axisId: axis.axisId, direction: axis.direction } : undefined;
    }

    private updateOverlappingAxisPointerEvents() {
        this.overlappingAxisIds.clear();

        const shouldEnableInteraction =
            (this.isEnabledDragging() || this.isEnabledScrolling() || this.isEnabledContextMenu()) &&
            this.seriesRect != null;

        for (const axis of this.axes) {
            if (!shouldEnableInteraction) {
                axis.div.setPointerEvents(undefined);
                continue;
            }

            // Shrink by 1px to prevent axis from overlapping due to pixel rounding.
            const isOverlapping = Boolean(axis.bounds?.clone().shrink(1).collidesBBox(this.seriesRect!));

            if (isOverlapping) {
                this.overlappingAxisIds.add(axis.axisId);
                axis.div.setPointerEvents('none');
            } else {
                axis.div.setPointerEvents(undefined);
            }
        }

        this.cleanupAxisState();
    }

    private cleanupAxisState() {
        if (this.hoveredAxisId != null && !this.overlappingAxisIds.has(this.hoveredAxisId)) {
            this.hoveredAxisId = undefined;
        }
        if (this.draggingAxisId != null && !this.overlappingAxisIds.has(this.draggingAxisId)) {
            this.draggingAxisId = undefined;
        }
    }

    private createAxisInteraction(axisId: AxisID, direction: ChartAxisDirection): ProxyAxis {
        const div = this.ctx.widgets.chartWidget.acquireAxisWidget(axisId);
        const dragInterpretation = div.acquireInteractions().dragInterpreter.events;

        dragInterpretation.on('drag-start', (event) => {
            this.tickRefresh.dragStart();
            if (!this.isEnabled() || !this.isEnabledDragging()) return;
            if (event.device === 'touch') {
                event.sourceEvent.preventDefault();
            }
            this.draggingAxisId = axisId;
            this.ctx.eventsHub.emit('axis-interaction:drag-start', { axisId, direction, event });
        });
        dragInterpretation.on('drag-move', (event) => {
            if (!this.isEnabled() || !this.isEnabledDragging()) return;
            this.ctx.eventsHub.emit('axis-interaction:drag-move', { axisId, direction, event });
        });
        dragInterpretation.on('drag-end', (event) => {
            this.tickRefresh.dragEnd();
            if (!this.isEnabled() || !this.isEnabledDragging()) return;
            this.draggingAxisId = undefined;
            this.ctx.eventsHub.emit('axis-interaction:drag-end', { axisId, direction, event });
        });
        dragInterpretation.on('dblclick', (event) => {
            this.dispatchAxisClick(axisId, event);
            if (!this.isEnabled() || !this.isEnabledDoubleClick()) return;
            this.ctx.eventsHub.emit('axis-interaction:dblclick', { axisId, direction, event });
        });
        div.addListener('mouseenter', (event) => {
            if (!this.isEnabled()) return;
            this.hoveredAxisId = axisId;
            this.ctx.eventsHub.emit('axis-interaction:mouseenter', { axisId, direction, event });
        });
        div.addListener('mouseleave', (event) => {
            if (!this.isEnabled()) return;
            this.hoveredAxisId = undefined;
            this.ctx.eventsHub.emit('axis-interaction:mouseleave', { event });
        });
        div.addListener('wheel', (event) => {
            this.tickRefresh.wheel();
            if (!this.isEnabled() || !this.isEnabledScrolling()) return;
            this.ctx.eventsHub.emit('axis-interaction:wheel', { axisId, direction, event });
        });
        dragInterpretation.on('click', (event) => {
            this.dispatchAxisClick(axisId, event);
        });
        div.addListener('contextmenu', (event) => {
            if (!this.isEnabled() || !this.isEnabledContextMenu()) return;
            this.dispatchAxisContextMenu(axisId, event, event.canvasX, event.canvasY);
        });

        return { axisId, div, direction, a11yTickData: [] };
    }

    private updateAxisInteraction(axis: ProxyAxis, axisCtx: AxisContext) {
        const { chartService } = this.ctx;

        const bbox = axisCtx.getCanvasBounds();
        axis.div.setHidden(boxEmpty(bbox));
        if (bbox == undefined) {
            axis.bounds = undefined;
        } else {
            axis.div.setBounds(bbox);
            axis.bounds = new BBox(bbox.x, bbox.y, bbox.width, bbox.height);
        }
        // Signal interactivity only on axes that actually have a click listener.
        const needsCursor: boolean = !hasDraggableAxes(this.ctx) && hasAxisClickListener(chartService, axisCtx);
        axis.div.setCursor(needsCursor ? 'pointer' : undefined);
    }

    private updateTickButtons(axis: ProxyAxis, axisCtx: AxisContext) {
        const { chartService } = this.ctx;
        axis.a11yTickData = axisCtx.getA11YTickData();
        const tickButtonList = axis.div.acquireInteractions().tickButtons;
        const tabStop = needsTabStop(chartService, axisCtx);
        tickButtonList.setRovingTabIndex(tabStop ? 0 : -1);
        tickButtonList.setAriaLabel(axisCtx.getA11YTickListLabel());
        tickButtonList.resize(axis.a11yTickData.length, (): ButtonWidget => {
            const b = new ButtonWidget();
            b.addClass('ag-charts-proxy-elem');
            b.setPointerEvents('none');
            b.addListener('click', (ev) => this.onKeyboardClick(ev, axis, b.index));
            b.addListener('focus', () => this.tickRefresh.flushNow());
            return b;
        });
        // Firefox draws the screen-reader cursor badly around a list with no size, so give it the union of its ticks.
        const listBounds = BBox.merge(axis.a11yTickData.map(rotatedFocusBounds));
        if (axis.a11yTickData.length > 0) {
            tickButtonList.setBounds(listBounds);
        }
        for (const button of tickButtonList.iterateChildren()) {
            const { ariaLabel, focusBounds, focusRotation } = axis.a11yTickData[button.index];
            button.setTextContent(ariaLabel);
            button.setBounds({
                x: focusBounds.x - listBounds.x,
                y: focusBounds.y - listBounds.y,
                width: focusBounds.width,
                height: focusBounds.height,
            });
            button.setRotation(
                focusRotation?.angle,
                (focusRotation?.originX ?? 0) - focusBounds.x,
                (focusRotation?.originY ?? 0) - focusBounds.y
            );
        }
    }

    private diffAxisIds(axesCtx: AxisContext[]) {
        const currentIds = this.axes.map((entry) => entry.axisId);
        const ctxIds = axesCtx.map((ctx) => ctx.axisId);

        const removed: string[] = currentIds.filter((id) => !ctxIds.includes(id));
        const added: AxisContext[] = axesCtx.filter((ac) => !currentIds.includes(ac.axisId));

        return { removed, added };
    }

    private isEnabled() {
        return this.isBooleanMap(this.enabled);
    }

    /**
     * Deliberately not named `isEnabledClick`: unlike the `isEnabled*` methods it does not read a
     * flag requested by another module via `axis-interaction:update`. Click interaction has no
     * requester — it is implied by the presence of an `axes[].listeners` callback, or of a
     * chart-level `axisClick` / `axisDoubleClick` listener.
     */
    private hasClickListeners() {
        const { axisManager, chartService } = this.ctx;
        return [
            ...axisManager.getAxisContext(ChartAxisDirection.X),
            ...axisManager.getAxisContext(ChartAxisDirection.Y),
        ].some((axisCtx) => hasAxisClickListener(chartService, axisCtx));
    }

    private isEnabledDoubleClick() {
        return this.isBooleanMap(this.enableDoubleClick);
    }

    private isEnabledDragging() {
        return this.isBooleanMap(this.enableDragging);
    }

    private isEnabledScrolling() {
        return this.isBooleanMap(this.enableScrolling);
    }

    private isEnabledContextMenu() {
        return this.isBooleanMap(this.enableContextMenu);
    }

    private isBooleanMap(map: Map<string, boolean>) {
        for (const value of map.values()) {
            if (value) return true;
        }
        return false;
    }
}
