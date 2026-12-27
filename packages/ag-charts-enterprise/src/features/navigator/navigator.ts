import { _ModuleSupport } from 'ag-charts-community';
import {
    AbstractModuleInstance,
    type BBox,
    type BoxBounds,
    ChartAxisDirection,
    type DynamicContext,
    type Group,
    type NormalisedNavigatorOptions,
    type Path,
    clamp,
    isRenderDeadlineExceededError,
} from 'ag-charts-core';

import { resolveBandTimeMapping } from '../zoom/bandTimeMapping';
import { MiniChart } from './miniChart';
import { type NavigatorButtonType, NavigatorDOMProxy } from './navigatorDOMProxy';
import { RangeHandle } from './shapes/rangeHandle';
import { RangeSelector } from './shapes/rangeSelector';
import { RangeTrack } from './shapes/rangeTrack';

// The least space kept between a handle and whatever is beside the series area: a toolbar, a legend or the chart edge.
const HANDLE_GAP = 4;

interface BBoxProvider {
    id: string;
    visible?: boolean;
    toCanvasBBox(): BoxBounds;
    getBBox(): BBox;
}

export class Navigator extends AbstractModuleInstance {
    public miniChart?: MiniChart;

    public track = new RangeTrack();
    public minHandle = new RangeHandle();
    public maxHandle = new RangeHandle();

    // Navigator is only created when the `navigator` subtree is configured, so we
    // assert the subtree's presence here and rely on theme defaults for fields.
    private get opts(): NormalisedNavigatorOptions {
        return this.ctx.chartState.getValue('options', 'navigator')!;
    }

    get enabled(): boolean {
        return this.opts.enabled;
    }

    private readonly thumbBBox: BBoxProvider = {
        id: 'navigator-thumb',
        getBBox: (): BBox => this.track.computeVisibleRangeBBox(),
        toCanvasBBox: (): BBox => this.track.computeVisibleRangeBBox(),
    };

    protected x = 0;
    protected y = 0;
    protected width = 0;

    private readonly rangeSelector = new RangeSelector([this.track, this.minHandle, this.maxHandle]);

    private panStart?: number;
    private readonly domProxy: NavigatorDOMProxy;

    public constructor(private readonly ctx: DynamicContext<_ModuleSupport.ChartRegistry>) {
        super();

        this.miniChart = new MiniChart(ctx);
        this.updateBackground(undefined, this.miniChart.root);
        this.domProxy = new NavigatorDOMProxy(ctx, this);

        const { navigatorManager } = ctx;
        if (navigatorManager) {
            navigatorManager.miniChart = this.miniChart;
            this.cleanup.register(() => (navigatorManager.miniChart = undefined));
        }

        this.cleanup.register(
            ctx.scene.attachNode(this.rangeSelector),
            ctx.eventsHub.on('locale:change', () => this.updateZoom()),
            ctx.layoutManager.registerElement(_ModuleSupport.LayoutElement.Navigator, (e) => this.onLayoutStart(e)),
            ctx.eventsHub.on('layout:complete', (e) => this.onLayoutComplete(e)),
            ctx.eventsHub.on('zoom:change-complete', (event) => this.onZoomChange(event)),
            ctx.chartState.observe((get) => {
                const enabled = get('options', 'navigator.enabled') ?? false;
                ctx.zoomManager?.setNavigatorEnabled(Boolean(enabled));
                this.updateGroupVisibility();
            }),
            ctx.chartState.observe((get) => {
                this.track.cornerRadius = get('options', 'navigator.cornerRadius') ?? 0;
            }),
            ctx.chartState.observe((get) => {
                const track = get('options', 'navigator.track');
                if (track == null) return;
                this.applyShapeOptions(this.track, track);
            }),
            ctx.chartState.observe((get) => {
                const thumb = get('options', 'navigator.thumb');
                if (thumb == null) return;
                if (thumb.fill != null) this.track.thumbFill = thumb.fill;
                if (thumb.fillOpacity != null) this.track.thumbFillOpacity = thumb.fillOpacity;
            }),
            ctx.chartState.observe((get) => {
                const minHandle = get('options', 'navigator.minHandle');
                if (minHandle == null) return;
                this.applyHandleOptions(this.minHandle, minHandle);
            }),
            ctx.chartState.observe((get) => {
                const maxHandle = get('options', 'navigator.maxHandle');
                if (maxHandle == null) return;
                this.applyHandleOptions(this.maxHandle, maxHandle);
            })
        );

        this.updateGroupVisibility();
    }

    private applyShapeOptions(
        target: Path,
        options: { fill?: string; fillOpacity?: number; stroke?: string; strokeWidth?: number }
    ) {
        if (options.fill != null) target.fill = options.fill;
        if (options.fillOpacity != null) target.fillOpacity = options.fillOpacity;
        if (options.stroke != null) target.stroke = options.stroke;
        if (options.strokeWidth != null) target.strokeWidth = options.strokeWidth;
    }

    private applyHandleOptions(target: RangeHandle, options: any) {
        this.applyShapeOptions(target, options);
        if (options.width != null) target.width = options.width;
        if (options.height != null) target.height = options.height;
        if (options.cornerRadius != null) target.cornerRadius = options.cornerRadius;
        if (options.grip != null) target.grip = options.grip;
    }

    public updateBackground(oldGroup?: Group, newGroup?: Group) {
        this.rangeSelector?.updateBackground(oldGroup, newGroup);
    }

    private updateGroupVisibility() {
        const { enabled } = this;

        if (this.rangeSelector == null || enabled === this.rangeSelector.visible) return;
        this.rangeSelector.visible = enabled;
        this.domProxy.updateVisibility(enabled);

        if (enabled) {
            this.updateZoom();
        }
    }

    protected onLayoutStart({ layoutBox, seriesOverhang }: _ModuleSupport.LayoutContext) {
        const opts = this.opts;
        const { enabled, height, spacing } = opts;

        if (enabled) {
            layoutBox.shrink(height + spacing, 'bottom');
            this.y = layoutBox.y + layoutBox.height + spacing;

            // Each handle is centred on an edge of the series area, so half of it overhangs that edge.
            seriesOverhang.left = Math.max(seriesOverhang.left, this.minHandle.width / 2 + HANDLE_GAP);
            seriesOverhang.right = Math.max(seriesOverhang.right, this.maxHandle.width / 2 + HANDLE_GAP);
        } else {
            this.y = 0;
        }

        if (enabled && this.miniChart) {
            const { top, bottom } = this.miniChart.computeAxisPadding();
            layoutBox.shrink(top + bottom, 'bottom');
            this.y -= bottom;

            this.miniChart.seriesRoot.inset = this.track.strokeWidth / 2;
            this.miniChart.seriesRoot.cornerRadius = this.track.cornerRadius;
        }
    }

    onLayoutComplete(event: _ModuleSupport.LayoutCompleteEvent) {
        const { x, width } = event.series.rect;
        const { y } = this;
        const { enabled, height } = this.opts;

        this.domProxy.updateVisibility(enabled);
        if (enabled) {
            this.syncNavigatorRatios();
            const { _min: min, _max: max } = this.domProxy;
            this.layoutNodes(x, y, width, height, min, max);
            this.domProxy.updateBounds({ x, y, width, height });
        }

        this.x = x;
        this.width = width;

        this.miniChart?.layout(width, height).catch((e) => {
            // The chart's next stage check rejects the update.
            if (!isRenderDeadlineExceededError(e)) this.ctx.logger.error(e);
        });
    }

    private canDrag() {
        return this.enabled && this.ctx.interactionManager.isState(_ModuleSupport.InteractionState.ZoomDraggable);
    }

    onDragStart(dragging: NavigatorButtonType, { canvasX }: { canvasX: number }) {
        if (!this.canDrag()) return;

        if (dragging === 'pan') {
            this.panStart = (canvasX - this.x) / this.width - this.domProxy._min;
        }

        this.ctx.zoomManager?.fireZoomPanStartEvent('navigator');
    }

    onDrag(dragging: NavigatorButtonType, { canvasX }: { canvasX: number }) {
        if (!this.canDrag()) return;

        const { panStart, x, width } = this;
        const { minRange } = this.domProxy;

        // Retrieve the zoom from the chart state directly to ensure we are always using the latest value.
        const zoom = this.ctx.chartState.getValue('zoom');
        if (!zoom?.x) return;
        let { min, max } = this.toNavigatorRatios(zoom.x);

        const ratio = (canvasX - x) / width;

        if (dragging === 'min') {
            min = clamp(0, ratio, max - minRange);
        } else if (dragging === 'max') {
            max = clamp(min + minRange, ratio, 1);
        } else if (dragging === 'pan' && panStart != null) {
            const span = max - min;
            min = clamp(0, ratio - panStart, 1 - span);
            max = min + span;
        }

        this.domProxy._min = min;
        this.domProxy._max = max;

        this.updateZoom();
    }

    private onZoomChange(event: _ModuleSupport.ZoomChangeCompleteEvent) {
        const { x: xZoom } = event;
        if (!xZoom) return;

        const { x, y, width } = this;
        const { height } = this.opts;
        const { min, max } = this.toNavigatorRatios(xZoom);

        this.domProxy.updateMinMax(min, max);
        this.layoutNodes(x, y, width, height, min, max);
    }

    private getBandMapping() {
        return resolveBandTimeMapping(
            this.ctx.dataService.isLazy(),
            this.ctx.zoomManager?.getPrimaryAxis(ChartAxisDirection.X)?.scale
        );
    }

    private toNavigatorRatios({ min, max }: { min: number; max: number }) {
        const mapping = this.getBandMapping();
        return mapping ? { min: mapping.toTimeRatio(min), max: mapping.toTimeRatio(max) } : { min, max };
    }

    public toZoomRatios({ min, max }: { min: number; max: number }) {
        const mapping = this.getBandMapping();
        return mapping ? { min: mapping.fromTimeRatio(min), max: mapping.fromTimeRatio(max) } : { min, max };
    }

    private syncNavigatorRatios() {
        const zoom = this.ctx.chartState.getValue('zoom');
        if (!zoom?.x || this.getBandMapping() == null) return;

        const { min, max } = this.toNavigatorRatios(zoom.x);
        if (min !== this.domProxy._min || max !== this.domProxy._max) {
            this.domProxy.updateMinMax(min, max);
        }
    }

    private layoutNodes(x: number, y: number, width: number, height: number, min: number, max: number) {
        const { rangeSelector, track, minHandle, maxHandle } = this;

        track.layout(x, y, width, height, min, max);
        rangeSelector.layout(x, y, width, height, minHandle.width / 2, maxHandle.width / 2);

        RangeHandle.align(minHandle, maxHandle, x, y, width, height, min, max, track.strokeWidth / 2);

        if (min + (max - min) / 2 < 0.5) {
            minHandle.zIndex = 3;
            maxHandle.zIndex = 4;
        } else {
            minHandle.zIndex = 4;
            maxHandle.zIndex = 3;
        }

        for (const [index, node] of [minHandle, this.thumbBBox, maxHandle].entries()) {
            const bbox = node.getBBox();
            const tbox = { x: bbox.x - x, y: bbox.y - y, height: bbox.height, width: bbox.width };
            this.domProxy.updateSliderBounds(index, tbox);
        }
    }

    private updateZoom() {
        if (!this.enabled) return;
        this.domProxy.updateZoom();
    }

    async processData(dataController: _ModuleSupport.DataController) {
        return this.miniChart?.processData(dataController);
    }
}
