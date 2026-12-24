import type {
    CanvasPoint,
    ChartAnimationPhase,
    ChartType,
    DeepPartial,
    DynamicContext,
    ModuleInstance,
    NormalisedTextOrSegments,
    RegistryRevision,
    RenderDeadline,
    RenderDeadlineExceededError,
    Scene,
    SeriesChangeType,
} from 'ag-charts-core';
import {
    AgDocument,
    AsyncAwaitQueue,
    BBox,
    ChartAxisDirection,
    ChartUpdateType,
    CleanupRegistry,
    Color,
    Debug,
    DebugSelectors,
    Group,
    ModuleType,
    Mutex,
    SERIES_GLOW_OVERLAY_Z_INDEX,
    TranslatableGroup,
    ZIndexMap,
    callWithContext,
    checkRenderDeadline,
    createId,
    debouncedCallback,
    enterpriseRegistry,
    getPath,
    getWindow,
    isDefined,
    isFiniteNumber,
    isInputPending,
    isObject,
    isRenderDeadlineExceededError,
    joinElementIds,
    mergeDefaults,
    moduleMatchesChartType,
    pause,
    readContributedValue,
    roundTo,
    toPlainText,
    visitOptionsPath,
} from 'ag-charts-core';
import type {
    AgChartInstance,
    AgChartOptions,
    AgColorType,
    AgCoordinates,
    AgDataTransaction,
    AgInitialStateLegendOptions,
    AgSelectionItem,
    AgSelectionItemIds,
    SeriesOptionsTypes,
} from 'ag-charts-types';

import type { DataLoadWindow, UpdateOpts } from '../core/eventsHub';
import type { ChartRegistry } from '../module/moduleContext';
import type { ChartOptions } from '../module/optionsModule';
import type { SeriesGrouping } from '../module/seriesGrouping';
import { migrateAnnotation } from './annotation/annotationManager';
import { Background } from './background/background';
import { ChartBorder } from './background/chartBorder';
import { seriesCountChartAriaLabel } from './chartAriaLabel';
import { ChartAxes } from './chartAxes';
import type { ChartCaption } from './chartCaption';
import { ChartCaptions } from './chartCaptions';
import { createChartContext } from './chartContext';
import type { ChartEventMap, ChartEventType, ChartListeners, ChartService } from './chartService';
import type { ChartState } from './chartState';
import type { ChartTypeHost, ChartTypeInstance, SeriesHost } from './chartTypeEnv';
import { type CachedData } from './data/caching';
import { DataController } from './data/dataController';
import { DataSet } from './data/dataSet';
import { inheritDataSet, replaceDataSet } from './data/dataSetUtil';
import { LayoutElement } from './layout/layoutManager';
import type { ChartLegend } from './legend/legendDatum';
import { LegendPaginationOriginator, findCategoryLegend } from './legend/legendPaginationOriginator';
import { matchSeriesOptions } from './mapping/prepareSeries';
import { ModulesManager } from './modulesManager';
import { ChartOverlays } from './overlay/chartOverlays';
import { getLoadingSpinner } from './overlay/loadingSpinner';
import { getValidationOverlay } from './overlay/validationOverlay';
import type { SeriesArea } from './series-area/seriesArea';
import { SeriesGroupingChangedEvent, type UnknownSeries } from './series/series';
import { type SeriesAreaChartDependencies, SeriesAreaManager } from './series/seriesAreaManager';
import { SeriesLayerManager } from './series/seriesLayerManager';
import type { DatumIndex, ISeries, ISeriesOptions, SeriesNodeDatum } from './series/seriesTypes';
import { type CategoryGroupSeries, SharedCategoryGroup } from './sharedCategoryGroup';
import { Tooltip, type TooltipContent } from './tooltip/tooltip';
import { DataWindowProcessor } from './update/dataWindowProcessor';
import { OverlaysProcessor } from './update/overlaysProcessor';
import type { UpdateProcessor } from './update/processor';

const debug = Debug.create(true, 'opts');

type TransferableResources = {
    container?: HTMLElement;
    styleContainer?: HTMLElement;
    scene: Scene;
};

type SizeOptionKey = 'width' | 'height' | 'minWidth' | 'minHeight' | 'overrideDevicePixelRatio';
const SIZE_OPTIONS = [
    ['height', 'inHeight'],
    ['minHeight', 'inMinHeight'],
    ['minWidth', 'inMinWidth'],
    ['overrideDevicePixelRatio', 'inOverrideDevicePixelRatio'],
    ['width', 'inWidth'],
] as const;

/** Options that change only the layout, which a chart with axes carries to its series through the axes' ranges. */
const LAYOUT_ONLY_DELTA_KEYS = new Set(['title', 'subtitle', 'footnote', 'padding', 'background', 'border']);

/** Whether a series has valid data, and some of it inside a zoom or pan's requested window. */
function hasDataInWindow(series: UnknownSeries, window: DataLoadWindow | undefined) {
    if (!series.hasData) return false;
    if (window == null) return true;

    const inRange = series.hasDataInXRange(window.start, window.end);
    if (inRange != null) return inRange;

    // Series that cannot check each datum fall back to their x-domain overlapping the window.
    let min = Infinity;
    let max = -Infinity;
    for (const value of series.getDomain(ChartAxisDirection.X).domain) {
        const n = value?.valueOf();
        // Category domains have no order to compare against the window.
        if (!isFiniteNumber(n)) return true;
        if (n < min) min = n;
        if (n > max) max = n;
    }
    return min > max || (max >= window.start && min <= window.end);
}

type ChartTypeFactory = { readonly name: string; create(host: ChartTypeHost): ChartTypeInstance };

export class Chart implements ModuleInstance, ChartService, ChartTypeHost {
    static readonly className: string = 'Chart';
    private static readonly chartsInstances = new WeakMap<HTMLElement, Chart>();

    static getInstance(element: HTMLElement): Chart | undefined {
        return Chart.chartsInstances.get(element);
    }

    readonly id = createId(this);

    className?: string;

    readonly seriesRoot = new TranslatableGroup({
        name: `${this.id}-series-root`,
        zIndex: ZIndexMap.SERIES_LAYER,
        shadowRoot: true,
        glowOverlayZIndex: SERIES_GLOW_OVERLAY_Z_INDEX,
    });
    readonly annotationRoot = new TranslatableGroup({
        name: `${this.id}-annotation-root`,
        zIndex: ZIndexMap.SERIES_ANNOTATION,
    });
    readonly selectionRoot = new TranslatableGroup({
        name: `${this.id}-selection-root`,
        zIndex: ZIndexMap.SERIES_ANNOTATION,
    });
    // Titles change infrequently, so cache them as an offscreen bitmap to avoid
    // ctx.font assignments on the main canvas (each assignment triggers a browser
    // "recalculate style" for CSS font resolution).
    private readonly titleGroup = new Group({
        name: 'titles',
        zIndex: ZIndexMap.SERIES_LABEL,
        renderToOffscreenCanvas: true,
        optimizeForInfrequentRedraws: true,
    });

    readonly tooltip: Tooltip;
    readonly overlays: ChartOverlays;
    private readonly sharedCategoryGroup = new SharedCategoryGroup();
    readonly background: Background;
    private readonly chartBorder: ChartBorder;
    get seriesArea(): SeriesArea {
        return this.ctx.seriesArea;
    }

    getSeriesAreaPadding() {
        return this.seriesArea.getPadding();
    }
    foreground?: Background;

    protected readonly debug = Debug.create(true, 'chart');

    private extraDebugStats: Record<string, number> = {};

    private _container?: HTMLElement;

    get container() {
        return this._container;
    }

    private setContainer(container: HTMLElement | undefined) {
        const previous = this._container;
        if (container === previous) return;

        if (previous != null) {
            Chart.chartsInstances.delete(previous);
        }
        this._container = container;
        if (container != null && !this.destroyed) {
            this.ctx.domManager.setContainer(container);
            Chart.chartsInstances.set(container, this);
        }
    }

    public data: DataSet;

    // A lazy load's rows can still fail to render against the series keys or the requested window, which only
    // the processed data shows, so snapshot the outgoing data-set to restore when the load renders nothing.
    private pendingDataRetain:
        | { snapshot: DataSet; requestId: number | undefined; window: DataLoadWindow | undefined; applied: boolean }
        | undefined = undefined;

    public loading: boolean | undefined = undefined;

    width?: number;
    height?: number;
    minWidth?: number;
    minHeight?: number;
    overrideDevicePixelRatio?: number;

    /** NOTE: This is exposed for use by Integrated charts only. */
    get canvasElement() {
        return this.ctx.scene.canvas.element;
    }

    private _lastAutoSize?: [number, number, number];
    private _firstAutoSize = true;
    private readonly _autoSizeNotify = new AsyncAwaitQueue();

    download(fileName?: string, fileFormat?: string) {
        this.ctx.scene.download(fileName, fileFormat);
    }
    getCanvasDataURL(fileFormat?: string) {
        return this.ctx.scene.getDataURL(fileFormat);
    }

    toSVG() {
        return this.ctx.scene.toSVG();
    }
    private readonly chartCaptions: ChartCaptions;

    get seriesAreaBoundingBox() {
        return this.seriesAreaManager.bbox;
    }

    get title(): ChartCaption {
        return this.chartCaptions.title;
    }

    get subtitle(): ChartCaption {
        return this.chartCaptions.subtitle;
    }

    get footnote(): ChartCaption {
        return this.chartCaptions.footnote;
    }

    context?: unknown;

    public destroyed = false;

    private readonly cleanup = new CleanupRegistry();

    chartAnimationPhase: ChartAnimationPhase = 'initial';

    public readonly modulesManager = new ModulesManager();
    private servicesRevision: RegistryRevision = -1;
    public readonly ctx: DynamicContext<ChartRegistry>;
    protected readonly seriesLayerManager: SeriesLayerManager;
    protected readonly seriesAreaManager: SeriesAreaManager;

    private readonly processors: UpdateProcessor[] = [];

    queuedUserOptions: AgChartOptions[] = [];
    queuedChartOptions: ChartOptions[] = [];
    chartOptions: ChartOptions;
    private firstApply = true;

    /**
     * Public API for this Chart instance. NOTE: This is initialized after construction by the
     * wrapping class that implements AgChartInstance.
     */
    publicApi?: AgChartInstance;

    getOptions() {
        return this.queuedUserOptions.at(-1) ?? this.chartOptions.userOptions;
    }

    getChartOptions() {
        return this.queuedChartOptions.at(-1) ?? this.chartOptions;
    }

    isDataTransactionSupported() {
        // A transaction mutates the chart's data in place, which rows derived from it wouldn't follow.
        if (this.getPresetDef()?.transformSeriesData != null) return false;
        return this.series.every((series) => series.supportsDataTransactions);
    }

    private getPresetDef() {
        const { moduleRegistry, optionMetadata } = this.chartOptions;
        if (optionMetadata.presetType == null) return;
        return moduleRegistry.getPresetModule(optionMetadata.presetType);
    }

    private createDataSet(data: unknown[]): DataSet {
        const { dataSelectionService, logger } = this.ctx;
        const dataIdKey: string | undefined = this.ctx.chartState.getValue('options', 'dataIdKey');
        const suppressFieldDotNotation = this.ctx.chartState.getValue('options', 'suppressFieldDotNotation');
        for (const series of this.series) {
            const dataSet = series.createChartDataSet(data, dataIdKey, suppressFieldDotNotation);
            if (dataSet != null) return inheritDataSet(dataSelectionService, this.data, dataSet);
        }
        return replaceDataSet(dataSelectionService, this.data, data, dataIdKey, logger, suppressFieldDotNotation);
    }

    private async resolveDataRetain(retain: NonNullable<Chart['pendingDataRetain']>) {
        this.pendingDataRetain = undefined;

        const rendered = this.series.some((series) => hasDataInWindow(series, retain.window));
        this.ctx.eventsHub.emit('data:render-verdict', { requestId: retain.requestId, rendered });
        if (rendered) return;

        // Restore the prior data-set before the domains, and the zoom fitted to them, see the rejected load.
        this.data = retain.snapshot;
        this.updateData();
        await this.processData();
    }

    readonly chartType: ChartTypeInstance;
    private readonly noAxes = new ChartAxes();

    constructor(options: ChartOptions, chartTypeFactory: ChartTypeFactory, resources?: TransferableResources) {
        this.chartOptions = options;

        const scene: Scene | undefined = resources?.scene;
        const container = resources?.container ?? options.processedOptions.container ?? undefined;
        const styleContainer = resources?.styleContainer ?? options.specialOverrides.styleContainer;
        const skipCss = options.specialOverrides.skipCss;
        if (scene) {
            this._firstAutoSize = false;
            this._lastAutoSize = [scene.width, scene.height, scene.pixelRatio];
        }

        const root = new Group({ name: 'root' });
        // Prevent the scene from rendering chart components in an invalid state
        // (before first layout is performed).
        root.visible = false;
        root.append(this.seriesRoot);
        root.append(this.annotationRoot);
        root.append(this.selectionRoot);
        root.append(this.titleGroup);

        const agDocument = new AgDocument(options.specialOverrides.document, options.specialOverrides.window);

        this.tooltip = new Tooltip(agDocument);
        this.seriesLayerManager = new SeriesLayerManager(this.seriesRoot);
        const ctx = (this.ctx = createChartContext(this, {
            chartType: chartTypeFactory.name,
            scene,
            root,
            container,
            styleContainer,
            styleNonce: options.processedOptions.styleNonce,
            injectStyles: options.injectStyles,
            skipCss,
            agDocument,
            domMode: options.optionMetadata.domMode,
            withDragInterpretation: options.optionMetadata.withDragInterpretation ?? true,
            logger: options.logger,
            moduleRegistry: options.moduleRegistry,
            updateMutex: this.updateMutex,
            renderDeadline: this.renderDeadline,
            cssColorExpressions: options.cssColors?.watched(),
        }));
        this.data = DataSet.empty(ctx.logger);

        // Published immediately so option-derived reads work for the rest of construction.
        ctx.chartState.setValue('options', options.processedOptions as unknown as ChartState['options']);
        // An integrated chart's host draws the keyboard focus itself.
        ctx.widgets.seriesWidget.initFocus(
            ctx.localeManager.t('ariaInitSeriesArea'),
            ctx.chartState.getValue('options', 'mode') === 'integrated' ? false : undefined,
            ctx.domManager.mode === 'normal'
        );
        this.chartType = chartTypeFactory.create(this);

        this.chartCaptions = new ChartCaptions(ctx);
        this.titleGroup.append(this.title.node);
        this.titleGroup.append(this.subtitle.node);
        this.titleGroup.append(this.footnote.node);

        // Delayed unhighlight and tooltip removal make sparklines feel laggy when moving between charts.
        if (options.optionMetadata.presetType === 'sparkline') {
            ctx.highlightManager.unhighlightDelay = 0;
            ctx.tooltipManager.removeDelay = 0;
        }

        this.cleanup.register(
            ctx.eventsHub.on('dom:resize', () => this.parentResize(ctx.domManager.containerSize)),
            ctx.eventsHub.on('font:load', () => {
                this.title.node.markDirty();
                this.subtitle.node.markDirty();
                this.footnote.node.markDirty();
                this.update(ChartUpdateType.PERFORM_LAYOUT);
            }),
            ctx.eventsHub.on('rtl:change', () => {
                ctx.scene.setDirection(ctx.domManager.isRtl);
                this.update(ChartUpdateType.PERFORM_LAYOUT);
            }),
            ctx.eventsHub.on('chart:request-update', (e) => this.update(e.type, e.opts)),
            ctx.eventsHub.on('annotations:announced-count-change', () => this.updateAriaLabels()),
            ctx.scene.on('scene-changed', () => this.update(ChartUpdateType.SCENE_RENDER))
        );
        ctx.scene.setDirection(ctx.domManager.isRtl);

        this.overlays = new ChartOverlays({
            loading: () =>
                getLoadingSpinner(
                    ctx.agDocument,
                    this.overlays.loading.getText(ctx.localeManager),
                    ctx.animationManager.defaultDuration
                ),
            validation: () =>
                getValidationOverlay({
                    agDocument: ctx.agDocument,
                    localeManager: ctx.localeManager,
                    grouped: ctx.validations.getVisibleIssues(),
                    onDismiss: () => ctx.validations.dismiss(),
                }),
        });

        this.processors = [
            new DataWindowProcessor(this, ctx),
            new OverlaysProcessor(
                this,
                this.overlays,
                ctx.eventsHub,
                ctx.dataService,
                ctx.localeManager,
                ctx.animationManager,
                ctx.domManager,
                ctx.validations
            ),
        ];

        this.setContainer(container);

        const moduleContext = this.getModuleContext();
        this.background = enterpriseRegistry.createBackground?.(moduleContext) ?? new Background(moduleContext);
        this.foreground = enterpriseRegistry.createForeground?.(moduleContext);
        this.chartBorder = new ChartBorder(moduleContext);

        // The 'data-animating' is used by e2e tests to wait for the animation to end before starting kbm interactions
        ctx.domManager.setDataBoolean('animating', false);
        // The 'data-animation-time-ms' tracks cumulative animation time for e2e tests
        ctx.domManager.setDataNumber('animationTimeMs', 0);

        this.seriesAreaManager = new SeriesAreaManager(this.initSeriesAreaDependencies());
        this.cleanup.register(
            ctx.chartState.observe((get) => this.tooltip.applyOptions(get('options', 'tooltip') ?? {})),
            ctx.chartState.observe((get) => this.overlays.applyOptions(get('options', 'overlays') ?? {})),
            // A tooltip is painted in the browser's top layer (a `popover`), so no z-index can place it
            // beneath the validation overlay. Hold tooltips back while the overlay is shown so it stays legible.
            ctx.eventsHub.on('validation:change', () => {
                if (ctx.validations.hasVisibleIssues()) {
                    ctx.tooltipManager.suppressTooltip('validation-overlay');
                } else {
                    ctx.tooltipManager.unsuppressTooltip('validation-overlay');
                }
            }),
            ctx.layoutManager.registerElement(LayoutElement.Caption, (e) => {
                const border = ctx.chartState.getValue('options', 'border');
                if (border.enabled) {
                    e.layoutBox.shrink(border.strokeWidth);
                }
                const padding = ctx.chartState.getValue('options', 'padding');
                e.layoutBox.shrink(padding);
                e.gutters.left = padding.left;
                e.gutters.right = padding.right;
                this.chartCaptions.positionCaptions(e);
            }),
            ctx.eventsHub.on('layout:complete', (e) => this.chartCaptions.positionAbsoluteCaptions(e)),

            ctx.eventsHub.on('data:load', (event) => {
                this.pendingDataRetain = {
                    // Loads not yet judged were never rendered, so keep the last data-set that was.
                    snapshot: this.pendingDataRetain?.snapshot ?? this.data,
                    requestId: event.requestId,
                    window: event.window,
                    applied: false,
                };
                this.data = this.createDataSet(event.data);
            }),

            this.title.registerInteraction(moduleContext, 'beforebegin'),
            this.subtitle.registerInteraction(moduleContext, 'beforebegin'),
            this.footnote.registerInteraction(moduleContext, 'afterend'),
            () => this.title.destroy(),
            () => this.subtitle.destroy(),
            () => this.footnote.destroy(),

            this.ctx.agDocument.attachListener('pagehide', (event: PageTransitionEvent) => {
                // Don't fire if persisted since the page may be revisited.
                if (!event.persisted) {
                    this.destroy();
                }
            }),

            ctx.animationManager.addListener('animation-frame', () => {
                this.update(ChartUpdateType.SCENE_RENDER);
                ctx.domManager.setDataNumber('animationTimeMs', ctx.animationManager.getCumulativeAnimationTime());
            }),
            ctx.animationManager.addListener('animation-start', () => ctx.domManager.setDataBoolean('animating', true)),
            ctx.animationManager.addListener('animation-stop', () => {
                ctx.domManager.setDataBoolean('animating', false);
                ctx.domManager.setDataNumber('animationTimeMs', ctx.animationManager.getCumulativeAnimationTime());
            }),
            ctx.eventsHub.on('zoom:change-complete', () => this.onZoomChangeComplete())
        );

        this.parentResize(ctx.domManager.containerSize);
    }

    /** Compatibility for Integrated Charts and the axis-reading features; a chart without axes has none. */
    get axes(): ChartAxes {
        return this.chartType.axes ?? this.noAxes;
    }

    setLayoutRects(seriesRect: BBox, animationRect: BBox) {
        this.seriesRect = seriesRect;
        this.animationRect = animationRect;
    }

    placeSeriesRoots(seriesRect: BBox, { snap, clipRect }: { snap: boolean; clipRect: BBox | undefined }) {
        for (const group of [this.seriesRoot, this.annotationRoot]) {
            group.translationX = snap ? Math.floor(seriesRect.x) : seriesRect.x;
            group.translationY = snap ? Math.floor(seriesRect.y) : seriesRect.y;
            group.setClipRect(clipRect);
        }
    }

    private onZoomChangeComplete() {
        if (this.chartType.shouldRelayoutOnZoomChange?.() === false) return;

        const initialPhase = this.chartAnimationPhase === 'initial';
        for (const s of this.series) {
            (s as any).animationState?.transition('updateData');
        }
        if (initialPhase) {
            this.chartType.resetAnimations?.(this.chartAnimationPhase);
        }
        this.update(ChartUpdateType.PERFORM_LAYOUT, {
            forceNodeDataRefresh: true,
            skipAnimations: !initialPhase,
        });
    }

    get listeners(): ChartListeners {
        return this.ctx.chartState.getValue('options', 'listeners') ?? {};
    }

    public callListener<K extends ChartEventType>(event: ChartEventMap[K] & { type: K }): void {
        const listener = this.listeners[event.type];
        if (listener) {
            callWithContext(this, listener, event);
        }
    }

    public toAgCoordinates(point: CanvasPoint): AgCoordinates | undefined {
        return this.chartType.toAgCoordinates?.(point);
    }

    private initSeriesAreaDependencies(): SeriesAreaChartDependencies {
        const { ctx, tooltip, overlays, seriesRoot } = this;
        const hasViewportSupport: () => boolean = () => this.hasViewportSupport();
        const hasPgUpPgDownSupport: () => boolean = () => this.hasPgUpPgDownSupport();
        const getUpdateType = () => this.performUpdateType;
        const getTooltipContent = (
            series: ISeries<SeriesNodeDatum, ISeriesOptions, unknown>,
            datumIndex: DatumIndex,
            removeThisDatum: SeriesNodeDatum,
            purpose: 'aria-label' | 'tooltip'
        ) => this.getTooltipContent(series, datumIndex, removeThisDatum, purpose);

        return {
            hasViewportSupport,
            hasPgUpPgDownSupport,
            getUpdateType,
            getTooltipContent,
            ctx,
            tooltip,
            overlays,
            seriesRoot,
        };
    }

    getModuleContext(): DynamicContext<ChartRegistry> {
        return this.ctx;
    }

    getChartType(): ChartType {
        return this.chartType.type;
    }

    public getTooltipContent(
        series: ISeries<SeriesNodeDatum, ISeriesOptions, unknown>,
        datumIndex: DatumIndex,
        removeMeDatum: SeriesNodeDatum,
        purpose: 'aria-label' | 'tooltip'
    ): TooltipContent[] {
        const useTooltip = purpose === 'aria-label' || series.options.tooltip?.enabled !== false;
        const baseTooltipContent = useTooltip ? series.getTooltipContent(datumIndex, removeMeDatum) : undefined;
        const tooltipContent = baseTooltipContent == null ? [] : [baseTooltipContent];
        if (this.tooltip.mode !== 'shared' || this.series.length === 1) {
            return tooltipContent;
        }

        const group = this.sharedCategoryGroup.get(this.series, series, datumIndex);
        if (group.size === 0) return tooltipContent;

        return this.series.flatMap<TooltipContent>((s) => {
            if (s === series) return tooltipContent;
            if (s.options.tooltip?.enabled === false) return [];
            const seriesDatumIndex = group.get(s);
            const seriesTooltipContent =
                seriesDatumIndex == null ? undefined : s.getTooltipContent(seriesDatumIndex, undefined);
            if (seriesTooltipContent == null) return [];
            return [seriesTooltipContent];
        });
    }

    public getSharedHighlightMatch(
        hoveredSeries: CategoryGroupSeries,
        hoveredDatumIndex: DatumIndex,
        series: CategoryGroupSeries
    ): DatumIndex | undefined {
        return this.sharedCategoryGroup.get(this.series, hoveredSeries, hoveredDatumIndex).get(series);
    }

    getTitleText(): string {
        return this.title.enabled ? toPlainText(this.title.text) : '';
    }

    private getAriaLabel(): string {
        const ariaLabel = this.ctx.chartState.getValue('options')?.ariaLabel;
        if (ariaLabel != null && ariaLabel !== '') return ariaLabel;

        const caption = this.getTitleText();
        return this.series[0]?.getChartAriaLabel(caption, this.series) ?? this.getDefaultAriaLabel(caption);
    }

    private getDefaultAriaLabel(caption: string): string {
        const chartTypeLabel = this.chartType.getDefaultAriaLabel?.();
        if (chartTypeLabel != null) return chartTypeLabel;

        const { localeManager, annotationManager } = this.ctx;
        const annotationCount = annotationManager?.getAnnouncedCount() ?? 0;
        return seriesCountChartAriaLabel(localeManager, caption, this.series.length, annotationCount);
    }

    private refreshSeriesUserVisibility(
        outdatedOptions: ChartOptions,
        seriesWithUserVisibility: NonNullable<ChartOptions['seriesWithUserVisibility']>
    ): void {
        // `series[].visible` pre-dates the state APIs and acts as both initial and updated state, so keep
        // processedOptions in step with the live series visibility.
        for (let i = 0; i < this.series.length; i++) {
            type TSrc = { visible: boolean; id: string };
            type TDst = { visible: boolean } | object | undefined;
            const src: TSrc = this.series[i];
            const dst: TDst = outdatedOptions.processedOptions.series?.[i];
            if (seriesWithUserVisibility.identifiers.has(src.id) || seriesWithUserVisibility.indices.has(i)) {
                if (dst !== undefined && 'visible' in dst) {
                    dst.visible = src.visible;
                }
            }
        }
    }

    getSelection(): Iterable<AgSelectionItem<unknown>> | undefined {
        return this.modulesManager.selection()?.getSelection();
    }

    setSelection(items: Iterable<AgSelectionItemIds>): void {
        return this.modulesManager.selection()?.setSelection(items);
    }

    clearSelection(): void {
        return this.modulesManager.selection()?.clearSelection();
    }

    resetAnimations() {
        this.chartAnimationPhase = 'initial';

        for (const series of this.series) {
            series.resetAnimation(this.chartAnimationPhase);
        }
        this.chartType.resetAnimations?.(this.chartAnimationPhase);

        // Reset animation state.
        this.animationRect = undefined;
        this.ctx.animationManager.reset();
    }

    skipAnimations() {
        this.ctx.animationManager.skipCurrentBatch();
        this._performUpdateSkipAnimations = true;
    }

    detachAndClear() {
        this.setContainer(undefined);
        this.ctx.scene.clearCanvas();
    }

    private requestRefreshListener?: () => void;
    setRequestRefreshListener(listener: () => void) {
        if (this.requestRefreshListener) {
            this.ctx.eventsHub.off('chart:request-refresh', this.requestRefreshListener);
        }
        this.ctx.eventsHub.on('chart:request-refresh', listener);
        this.requestRefreshListener = listener;
    }

    destroy(opts?: { keepTransferableResources: boolean }): TransferableResources | undefined {
        if (this.destroyed) return;
        // Set the flag before any further work so any event emitted or callback fired
        // during the cascade sees a destroyed chart and early-exits via this guard.
        this.destroyed = true;

        const keepTransferableResources = opts?.keepTransferableResources;
        let result: TransferableResources | undefined;

        if (keepTransferableResources) {
            // Strip synchronously so the scene is safe to hand to a replacement chart
            // even while the rest of the teardown is queued behind any in-flight update.
            this.ctx.scene.strip();
            this.ctx.domManager.detachFromContainer();
            result = {
                container: this.container,
                scene: this.ctx.scene,
            };
        }

        // Queue teardown behind any in-flight update so we don't mutate shared state
        // (e.g. clear `series.chart`) mid-render-cycle.
        this.updateMutex
            .acquire(() => this.performTeardown(!!keepTransferableResources))
            .catch((e) => this.ctx.logger.error(e));

        return result;
    }

    private performTeardown(keepTransferableResources: boolean): void {
        this.performUpdateType = ChartUpdateType.NONE;
        // Animation stop callbacks read the scene and series, so they must run before either is destroyed.
        this.ctx.animationManager.stop();

        this.cleanup.flush();
        for (const p of this.processors) {
            p.destroy();
        }
        this.overlays.destroy();
        this.modulesManager.destroy();
        this.background.destroy();
        this.foreground?.destroy();
        this.chartBorder.destroy();

        if (!keepTransferableResources) {
            this.ctx.scene.destroy();
            this.setContainer(undefined);
        }

        this.destroySeries(this.series);
        this.seriesLayerManager.destroy();

        this.chartType.destroy?.();

        // Reset animation state.
        this.animationRect = undefined;

        this.ctx.destroy();

        Object.freeze(this);
    }

    /** @param newUpdate The deadline of the update this starts, or absent for work that belongs to the current one. */
    requestFactoryUpdate(cb: (chart: Chart) => Promise<void> | void, newUpdate?: RenderDeadline) {
        if (this.destroyed) return;
        this._pendingFactoryUpdatesCount++;
        const updateId = newUpdate ? ++this.requestedUpdateId : undefined;
        this.updateMutex
            .acquire(async () => {
                if (this.destroyed) return;
                if (updateId != null) {
                    this.currentUpdateId = updateId;
                    this.renderDeadline.deadline = newUpdate?.deadline;
                }
                try {
                    await cb(this);
                } finally {
                    if (!this.destroyed) {
                        this._pendingFactoryUpdatesCount--;
                        this.clearSettledDeadline();
                    }
                }
            })
            .catch((e) => this.ctx.logger.error(e));
    }

    private clearCallbackCache() {
        this.ctx.callbackCache.invalidateCache();
        this.ctx.optionsGraphService.invalidateViews();
        for (const series of this.series) {
            series.resetDatumCallbackCache();
        }
    }

    private apiUpdate = false;
    private _pendingFactoryUpdatesCount = 0;
    private _performUpdateSkipAnimations: boolean = false;
    private readonly _performUpdateNotify = new AsyncAwaitQueue();
    private performUpdateType: ChartUpdateType = ChartUpdateType.NONE;
    private runningUpdateType: ChartUpdateType = ChartUpdateType.NONE;
    private currentProcessingUpdateType: ChartUpdateType = ChartUpdateType.NONE;
    private updateShortcutCount = 0;
    private readonly renderDeadline: RenderDeadline = {};
    private requestedUpdateId = 0;
    private currentUpdateId = 0;
    private abortedUpdate: { id: number; error: RenderDeadlineExceededError } | undefined;
    /** Set from an abort until something asks for another update. */
    private isAborted = false;
    private readonly seriesToUpdate: Set<ISeries<any, any, any>> = new Set();
    private readonly updateMutex = new Mutex();
    private clearCallbackCacheOnUpdate: boolean = false;
    private updateRequestors: Record<string, ChartUpdateType> = {};

    private readonly performUpdateTrigger = debouncedCallback(({ count }) => {
        if (this.destroyed) return;
        this.updateMutex.acquire(this.tryPerformUpdate.bind(this, count)).catch((e) => this.ctx.logger.error(e));
    });
    public update(type = ChartUpdateType.FULL, opts?: UpdateOpts) {
        if (this.destroyed) return;

        if (this.isAborted) {
            this.isAborted = false;
            if (this.abortedUpdate?.id === this.requestedUpdateId) {
                this.requestedUpdateId++;
                // Kept until here to stop any asynchronous work the aborted update left behind.
                this.renderDeadline.deadline = undefined;
            }
            // The abort can have left any stage half done, for any series.
            type = ChartUpdateType.FULL;
            opts = { ...opts, forceNodeDataRefresh: true, seriesToUpdate: this.series };
        }

        const {
            forceNodeDataRefresh = false,
            skipAnimations,
            seriesToUpdate = this.series,
            newAnimationBatch,
            apiUpdate = false,
            clearCallbackCache = false,
        } = opts ?? {};

        this.apiUpdate = apiUpdate;
        this.ctx.widgets.seriesWidget.setDragTouchEnabled(
            this.ctx.chartState.getValue('options', 'touch').dragAction !== 'none'
        );

        if (forceNodeDataRefresh) {
            for (const series of this.series) {
                series.markNodeDataDirty();
            }
        }

        for (const series of seriesToUpdate) {
            this.seriesToUpdate.add(series);
        }

        if (skipAnimations) {
            this.ctx.animationManager.skipCurrentBatch();
            this._performUpdateSkipAnimations = true;
        }

        if (newAnimationBatch && this.ctx.animationManager.isActive()) {
            this._performUpdateSkipAnimations = true;
        }

        if (type === ChartUpdateType.FULL || clearCallbackCache) {
            this.clearCallbackCacheOnUpdate = true;
        }

        if (this.debug.check()) {
            let stack = new Error('Stack trace for update tracking').stack ?? '<unknown>';
            stack = stack.replaceAll(/\([^)]*/g, '');
            this.updateRequestors[stack] = type;

            if (this.currentProcessingUpdateType !== ChartUpdateType.NONE && this.currentProcessingUpdateType >= type) {
                this.debug.group(
                    `Chart.update() - ⚠️ received update for earlier update stage ${ChartUpdateType[type]} ⚠️`,
                    () => {
                        this.debug(
                            `Current processing update type: ${ChartUpdateType[this.currentProcessingUpdateType]}`
                        );
                        this.debug('Update from: ', stack);
                    }
                );
            }
        }

        if (type < this.performUpdateType) {
            this.performUpdateType = type;
            this.ctx.domManager.setDataBoolean('updatePending', true);
            this.performUpdateTrigger.schedule(opts?.backOffMs);
        }
    }

    private readonly _performUpdateSplits: Record<string, number> = {};
    private _previousSplit: number = 0;

    private updateSplits(splitName: string) {
        const splits = this._performUpdateSplits;
        splits[splitName] ??= 0;
        splits[splitName] += performance.now() - this._previousSplit;
        this._previousSplit = performance.now();
    }

    private async tryPerformUpdate(count: number) {
        // A redo pass already queued when its update aborted would report that update as complete.
        if (this.isAborted) return;

        // Datum callbacks re-run only when node data regenerates with a cleared callback cache.
        const reEvaluatesCallbacks =
            this.clearCallbackCacheOnUpdate && this.performUpdateType <= ChartUpdateType.PROCESS_DATA;
        this.ctx.validations.beginPass('update');
        let completed = false;
        try {
            const status = `${ChartUpdateType[this.performUpdateType]} ${this.updateShortcutCount > 0 ? '⚠️ redo #' + this.updateShortcutCount + ' ⚠️ ' : ''}`;
            await this.debug.group(`Chart.performUpdate() ${status}`, async () => {
                await this.performUpdate(count);
            });
            completed = reEvaluatesCallbacks && this.updateShortcutCount === 0;
        } catch (error) {
            if (isRenderDeadlineExceededError(error)) {
                this.abortUpdate(error);
            } else {
                this.ctx.logger.error(error);
            }
            this.runningUpdateType = ChartUpdateType.NONE;
            this._performUpdateNotify.notify();
        } finally {
            this.ctx.validations.endPass('update', completed);
            this.clearSettledDeadline();
        }
    }

    private abortUpdate(error: RenderDeadlineExceededError) {
        const { animationManager, domManager } = this.ctx;
        animationManager.skipCurrentBatch();
        this.finishUpdatePasses();
        domManager.setDataBoolean('updatePending', false);
        domManager.setDeferring(false);

        // Last, so that any update requested by the calls above is dropped with the rest of this one.
        this.performUpdateType = ChartUpdateType.NONE;
        this.abortedUpdate = { id: this.currentUpdateId, error };
        this.isAborted = true;
    }

    private finishUpdatePasses() {
        this.updateShortcutCount = 0;
        this.updateRequestors = {};
        this.currentProcessingUpdateType = ChartUpdateType.NONE;
        this._performUpdateSkipAnimations = false;
        this.ctx.animationManager.endBatch();
    }

    private isUpdatePending() {
        return (
            this._pendingFactoryUpdatesCount > 0 ||
            this.performUpdateType !== ChartUpdateType.NONE ||
            this.runningUpdateType !== ChartUpdateType.NONE ||
            this.ctx.scene.waitingForUpdate() ||
            this.data.hasPendingTransactions()
        );
    }

    /** Stops a deadline that was met from aborting later work, such as a hover, that has none of its own. */
    private clearSettledDeadline() {
        if (this.renderDeadline.deadline !== undefined && !this.isAborted && !this.isUpdatePending()) {
            this.renderDeadline.deadline = undefined;
        }
    }

    private throwIfAborted(updateId: number) {
        // Aborting one update rejects those before it too, as it carried any of their work still to do.
        if (this.abortedUpdate != null && this.abortedUpdate.id >= updateId) throw this.abortedUpdate.error;
    }

    private async performUpdate(count: number) {
        const { performUpdateType, extraDebugStats, _performUpdateSplits: splits, ctx } = this;
        const seriesToUpdate = [...this.seriesToUpdate];

        if (this.clearCallbackCacheOnUpdate) {
            this.clearCallbackCacheOnUpdate = false;

            // Callback return values can change unobservably, so they are always outdated at the start of a
            // draw call; the cache only survives when nothing is redrawn.
            this.clearCallbackCache();
        }

        // Category groups derive from series data and visibility, either of which may have changed.
        this.sharedCategoryGroup.invalidate();

        // Clear state immediately so that side effects can be detected prior to SCENE_RENDER.
        this.performUpdateType = ChartUpdateType.NONE;
        this.seriesToUpdate.clear();
        this.runningUpdateType = performUpdateType;
        this.currentProcessingUpdateType = performUpdateType;

        ctx.chartState.flushChanges();

        if (this.updateShortcutCount === 0 && performUpdateType < ChartUpdateType.SCENE_RENDER) {
            ctx.animationManager.startBatch(this._performUpdateSkipAnimations);
            ctx.animationManager.onBatchStop(() => (this.chartAnimationPhase = 'ready'));
        }

        this.ctx.scene.updateDebugFlags();

        this.debug('Chart.performUpdate() - start', ChartUpdateType[performUpdateType]);
        this._previousSplit = performance.now();
        splits.start ??= this._previousSplit;

        ctx.domManager.setDeferring(true);

        switch (performUpdateType) {
            case ChartUpdateType.FULL:
                if (this.checkUpdateShortcut(ChartUpdateType.FULL)) break;

                this.ctx.eventsHub.emit('update:pre-dom', null);
                this.updateDOM();
            // fallthrough

            case ChartUpdateType.UPDATE_DATA:
                if (this.checkUpdateShortcut(ChartUpdateType.UPDATE_DATA)) break;

                this.updateData();
                this.updateSplits('⬇️');
            // fallthrough

            case ChartUpdateType.PROCESS_DATA:
                if (this.checkUpdateShortcut(ChartUpdateType.PROCESS_DATA)) break;

                await this.processData();
                if (this.pendingDataRetain?.applied) {
                    await this.resolveDataRetain(this.pendingDataRetain);
                }
                this.seriesAreaManager.dataChanged();

                this.updateSplits('📊');
            // fallthrough

            case ChartUpdateType.PROCESS_DOMAIN:
                if (this.checkUpdateShortcut(ChartUpdateType.PROCESS_DOMAIN)) break;

                await this.processDomains();
                this.updateSplits('⛰️');
            // fallthrough

            case ChartUpdateType.PROCESS_RANGE:
                if (this.checkUpdateShortcut(ChartUpdateType.PROCESS_RANGE)) break;

                this.chartType.processRanges?.();
                this.updateSplits('📐');
            // fallthrough

            case ChartUpdateType.PERFORM_LAYOUT:
                await this.checkFirstAutoSize();

                // Refresh theme CSS variables whenever resolved options change, independent of the layout shortcut.
                ctx.domManager.setThemeParameters(this.chartOptions.themeParameters);

                if (this.checkUpdateShortcut(ChartUpdateType.PERFORM_LAYOUT)) break;

                ctx.chartState.flushChanges('legendData');
                await this.processLayout();
                this.updateSplits('⌖');
            // fallthrough

            case ChartUpdateType.PRE_SERIES_UPDATE:
                if (this.checkUpdateShortcut(ChartUpdateType.PRE_SERIES_UPDATE)) break;

                this.preSeriesUpdate();
                this.updateSplits('❓');
            // fallthrough

            case ChartUpdateType.SERIES_UPDATE: {
                if (this.checkUpdateShortcut(ChartUpdateType.SERIES_UPDATE)) break;

                this.seriesRoot.renderToOffscreenCanvas =
                    this.ctx.chartState.getValue('options')?.highlight?.drawingMode === 'cutout';

                await this.updateSeries(seriesToUpdate);

                this.updateAriaLabels();
                this.seriesLayerManager.updateLayerCompositing();

                this.updateSplits('🤔');
            }
            // fallthrough

            case ChartUpdateType.PRE_SCENE_RENDER:
                if (this.checkUpdateShortcut(ChartUpdateType.PRE_SCENE_RENDER)) break;

                // Allow any additional pre-rendering processing to happen.
                ctx.eventsHub.emit('update:pre-scene-render', { apiUpdate: this.apiUpdate });

                ctx.scene.updateBaseFont();

                this.updateSplits('↖');
            // fallthrough

            case ChartUpdateType.SCENE_RENDER:
                if (this.checkUpdateShortcut(ChartUpdateType.SCENE_RENDER)) break;

                // Force any initial animation changes to be applied BEFORE any rendering happens.
                ctx.animationManager.endBatch();

                extraDebugStats['updateShortcutCount'] = this.updateShortcutCount;
                ctx.scene.render({
                    debugSplitTimes: splits,
                    extraDebugStats,
                    seriesRect: this.seriesRect,
                    debugColors: Debug.check(DebugSelectors.SCENE_STATS, DebugSelectors.SCENE_STATS_VERBOSE)
                        ? this.getDebugColors()
                        : undefined,
                });
                this.extraDebugStats = {};
                for (const key of Object.keys(splits)) {
                    delete splits[key];
                }

                this.ctx.domManager.incrementDataCounter('sceneRenders');
            // fallthrough

            case ChartUpdateType.NONE:
                this.finishUpdatePasses();
        }

        if (!this.destroyed) {
            const updateEvent = { apiUpdate: this.apiUpdate, wasShortcut: this.updateShortcutCount > 0 };
            ctx.eventsHub.emit('update:complete', updateEvent);
            ctx.eventsHub.emit('update:settled', updateEvent);
            this.apiUpdate = false;
            this.ctx.domManager.setDataBoolean('updatePending', false);
            this.runningUpdateType = ChartUpdateType.NONE;
        }
        this._performUpdateNotify.notify();

        // Also triggers deferred update to avoid DOM changes mid-update.
        ctx.domManager.setDeferring(false);

        const end = performance.now();
        this.debug('Chart.performUpdate() - end', {
            chart: this,
            durationMs: roundTo(end - splits['start']),
            count,
            performUpdateType: ChartUpdateType[performUpdateType],
        });
    }

    private updateDOM() {
        this.ctx.domManager.setDarkTheme(this.chartOptions.activeTheme.isDark);
    }

    private updateAriaLabels() {
        const { chartWidget } = this.ctx.widgets;
        chartWidget.setAriaLabel(this.getAriaLabel());
        // The subtitle and footnote supplement the name rather than form part of it, so they describe the chart.
        chartWidget.setAriaDescribedBy(
            joinElementIds([this.subtitle.a11yTextId, this.footnote.a11yTextId].filter(isDefined))
        );
    }

    private checkUpdateShortcut(checkUpdateType: ChartUpdateType) {
        const maxShortcuts = 3;

        if (this.destroyed) return true;

        checkRenderDeadline(this.renderDeadline);

        if (this.updateShortcutCount > maxShortcuts) {
            this.ctx.logger.warn(
                `exceeded the maximum number of simultaneous updates (${
                    maxShortcuts + 1
                }), discarding changes and rendering`,
                this.updateRequestors
            );
            return false;
        }

        if (this.performUpdateType <= checkUpdateType) {
            this.debug(
                'Chart.checkUpdateShortcut() - BLOCKED AT: ',
                ChartUpdateType[checkUpdateType],
                ' BY REQUEST FOR: ',
                ChartUpdateType[this.performUpdateType]
            );

            // A previous step modified series state, and we need to re-run this or an earlier step before rendering.
            this.updateShortcutCount++;
            return true;
        }

        this.debug('Chart.checkUpdateShortcut() - PROCEEDING TO: ', ChartUpdateType[checkUpdateType]);
        this.currentProcessingUpdateType = checkUpdateType;

        return false;
    }

    private async checkFirstAutoSize() {
        if (this.width != null && this.height != null) {
            // Auto-size isn't in use in this case, don't wait for it.
        } else if (!this._lastAutoSize) {
            const success = await this._autoSizeNotify.waitForCompletion(500);

            if (!success) {
                // Accept a possibly redundant render: the size may already be correct, and waiting
                // forever would leave the chart unrendered.
                this.debug('Chart.checkFirstAutoSize() - timeout for first size update.');
            }
        }
    }

    series: UnknownSeries[] = [];

    setSeries(series: UnknownSeries[]) {
        const previous = this.series;
        if (series === previous) return;
        this.series = series;
        this.onSeriesChange(series, previous);
    }

    private onSeriesChange(newValue: UnknownSeries[], oldValue?: UnknownSeries[]) {
        const seriesToDestroy = oldValue?.filter((series) => !newValue.includes(series)) ?? [];
        this.destroySeries(seriesToDestroy);
        this.seriesLayerManager?.setSeriesCount(newValue.length);

        for (const series of newValue) {
            if (oldValue?.includes(series)) continue;

            const seriesContentNode = this.seriesLayerManager.requestGroup(series);
            series.attachSeries(seriesContentNode, this.seriesRoot, this.annotationRoot);

            series.chart = {} as any;
            Object.defineProperty(series.chart, 'mode', {
                get: () => this.ctx.chartState.getValue('options', 'mode'),
            });
            Object.defineProperty(series.chart, 'isMiniChart', {
                get: () => false,
            });
            Object.defineProperty(series.chart, 'flashOnUpdateEnabled', {
                get: () => !!this.modulesManager.getModule('flashOnUpdate')?.enabled,
            });
            Object.defineProperty(series.chart, 'seriesRect', {
                get: () => this.seriesRect,
            });
            Object.defineProperty(series.chart, 'seriesAreaPadding', {
                get: () => this.getSeriesAreaPadding(),
            });

            series.resetAnimation(this.chartAnimationPhase);
            series.events.on('grouping-changed', this.seriesGroupingChanged);
        }

        this.seriesAreaManager?.seriesChanged(newValue);
    }

    private destroySeries(allSeries: UnknownSeries[]): void {
        for (const series of allSeries) {
            series.destroy();
            this.seriesLayerManager.releaseGroup(series);
            series.detachSeries(undefined, this.seriesRoot, this.annotationRoot);

            series.chart = undefined;
        }
        this.chartType.onSeriesDestroyed?.();
    }

    private parentResize(size: { width: number; height: number; pixelRatio: number } | undefined) {
        if (this.destroyed || size == null || (this.width != null && this.height != null)) return;

        let { width, height } = size;
        const { pixelRatio } = size;

        width = Math.floor(width);
        height = Math.floor(height);

        if (width === 0 && height === 0) return;

        const [autoWidth = 0, autoHeight = 0, autoPixelRatio = 1] = this._lastAutoSize ?? [];
        if (autoWidth === width && autoHeight === height && autoPixelRatio === pixelRatio) return;

        this._lastAutoSize = [width, height, pixelRatio];
        this.resize('SizeMonitor', {});
    }

    /** Applies the sizing options in their declaration order, resizing once per changed value. */
    private applySizeOptions(deltaOptions: Partial<Record<SizeOptionKey, number | undefined>>) {
        for (const [key, param] of SIZE_OPTIONS) {
            if (!(key in deltaOptions)) continue;
            const value = deltaOptions[key];
            if (value === this[key]) continue;
            this[key] = value;
            if (value != null) {
                this.resize(`${key} option`, { [param]: value });
            }
        }
    }

    private resize(
        source: string,
        opts: {
            inWidth?: number;
            inHeight?: number;
            inMinWidth?: number;
            inMinHeight?: number;
            inOverrideDevicePixelRatio?: number;
        }
    ) {
        const { scene, animationManager } = this.ctx;
        const { inWidth, inHeight, inMinWidth, inMinHeight, inOverrideDevicePixelRatio } = opts;

        this.ctx.domManager.setSizeOptions(
            inMinWidth ?? this.minWidth,
            inMinHeight ?? this.minHeight,
            inWidth ?? this.width,
            inHeight ?? this.height
        );

        const width = inWidth ?? this.width ?? this._lastAutoSize?.[0];
        const height = inHeight ?? this.height ?? this._lastAutoSize?.[1];
        const pixelRatio = inOverrideDevicePixelRatio ?? this.overrideDevicePixelRatio ?? this._lastAutoSize?.[2];
        this.debug(`Chart.resize() from ${source}`, {
            width,
            height,
            pixelRatio,
            stack: new Error('Stack trace for resize tracking').stack,
        });
        if (width == null || height == null || !isFiniteNumber(width) || !isFiniteNumber(height)) return;

        if (scene.resize(width, height, pixelRatio)) {
            animationManager.reset();

            // A caught update error emits no layout:complete, so a shown validation overlay would freeze
            // at its pre-resize size; broadcast the new canvas size so it can follow the resize regardless.
            this.ctx.eventsHub.emit('canvas:resize', { width: scene.width, height: scene.height });

            let skipAnimations = true;
            if ((this.width == null || this.height == null) && this._firstAutoSize) {
                skipAnimations = false;
                this._firstAutoSize = false;
            } else if (this.chartAnimationPhase === 'initial') {
                // A resize during the initial phase (e.g. the size monitor re-measuring
                // after a series-type switch) must not cancel the pending entry animation.
                skipAnimations = false;
            }

            const updateType = this.chartType.getResizeUpdateType?.() ?? ChartUpdateType.PERFORM_LAYOUT;
            this.update(updateType, { forceNodeDataRefresh: true, skipAnimations });
            this._autoSizeNotify.notify();
        }
    }

    private updateData() {
        if (this.pendingDataRetain) this.pendingDataRetain.applied = true;
        this.ctx.eventsHub.emit('data:update', this.getSeriesData());
        this.chartType.updateData?.();
    }

    private seriesData: { source: DataSet; options: object; data: DataSet } | undefined = undefined;
    private getSeriesData() {
        const { data } = this;
        const { presetOptions } = this.chartOptions;
        const transform = this.getPresetDef()?.transformSeriesData;
        if (transform == null || presetOptions == null) return data;

        if (this.seriesData?.source !== data || this.seriesData.options !== presetOptions) {
            const seriesData = DataSet.wrap(transform(data.data, presetOptions, this.ctx.logger), this.ctx.logger);
            this.seriesData = { source: data, options: presetOptions, data: seriesData };
        }
        return this.seriesData.data;
    }

    private _cachedData: CachedData | undefined = undefined;
    async processData() {
        this.chartType.beforeProcessData?.();

        const dataController = new DataController(
            this.ctx.chartState.getValue('options', 'mode'),
            this.ctx.chartState.getValue('options', 'suppressFieldDotNotation'),
            this.ctx.eventsHub,
            this.ctx.logger,
            this.renderDeadline
        );

        const promises: Promise<void>[] = [];
        // A full reprocess raises every data-key and invalid-value warning that still holds; an incremental one cannot.
        this.ctx.validations.beginPass('data');
        let completed = false;
        try {
            for (const series of this.series) {
                promises.push(series.processData(dataController) ?? Promise.resolve());
            }
            for (const module of this.modulesManager.modules()) {
                if (module?.processData) {
                    promises.push(module.processData(dataController) ?? Promise.resolve());
                }
            }

            this._cachedData = dataController.execute(this._cachedData, this.ctx.dataSelectionService);
            completed = !dataController.reprocessedIncrementally;
        } finally {
            this.ctx.validations.endPass('data', completed);
        }

        this.updateSplits('🏭');
        await Promise.all(promises);

        this.updateLegends();
        this.chartType.afterProcessData?.();
    }

    async processDomains() {
        this.chartType.beforeSeriesDomains?.();

        for (const series of this.series) {
            series.updatedDomains();
        }

        await this.chartType.afterSeriesDomains?.();
    }

    private updateLegends(initialStateLegend?: AgInitialStateLegendOptions[]) {
        for (const module of this.ctx.moduleRegistry.listModulesByType(ModuleType.Plugin)) {
            switch (module.name) {
                case 'legend':
                    this.setCategoryLegendData(initialStateLegend);
                    break;

                case 'gradientLegend': {
                    const moduleInstance = this.modulesManager.getModule<ChartLegend>('gradientLegend')!;
                    moduleInstance.data = this.series
                        .filter((s) => s.options.showInLegend !== false)
                        .flatMap((s) => s.getLegendData('gradient'));
                    break;
                }
            }
        }
    }

    private setCategoryLegendData(initialState?: AgInitialStateLegendOptions[]) {
        const { legendManager, stateManager } = this.ctx;

        if (initialState) {
            for (const s of this.series) {
                const seriesState = initialState.find((init) => init.seriesId === s.id);
                s.onLegendInitialState('category', seriesState);
            }
        }

        const legendData = this.series.flatMap((s) => {
            const seriesLegendData = s.getLegendData('category');
            legendManager?.updateData(s.id, seriesLegendData);
            return seriesLegendData;
        });

        if (initialState && legendManager) {
            stateManager.setStateAndRestore(legendManager, initialState);
            return;
        }

        if (this.ctx.chartState.getValue('options', 'mode') !== 'integrated') {
            // Validate each series that shares a legend item label uses the same fill colour
            const seriesMarkerFills: { [key: string]: Map<NormalisedTextOrSegments, AgColorType | undefined> } = {};
            const seriesMap = new Map(this.series.map((s) => [s.id, s]));

            for (const {
                seriesId,
                symbol: { marker },
                label,
            } of legendData.filter((d) => !d.hideInLegend)) {
                if (marker.fill == null) continue;

                const series = seriesMap.get(seriesId);
                if (!series?.hasData) continue;

                const seriesType = series.type;
                const markerFill = (seriesMarkerFills[seriesType] ??= new Map());

                if (markerFill.has(label.text)) {
                    if (markerFill.get(label.text) !== marker.fill) {
                        this.ctx.logger.warnOnce(
                            `legend item '${toPlainText(label.text)}' has multiple fill colours, this may cause unexpected behaviour.`
                        );
                    }
                } else {
                    markerFill.set(label.text, marker.fill);
                }
            }
        }
    }

    private async processLayout() {
        const oldRect = this.animationRect;
        const { width, height } = this.ctx.scene;
        const ctx = this.ctx.layoutManager.createContext(width, height);

        await this.chartType.layout(ctx);

        if (oldRect && !this.animationRect?.equals(oldRect)) {
            // Skip animations if the layout changed.
            this.ctx.animationManager.skipCurrentBatch();
        }
        this.debug('Chart.performUpdate() - seriesRect', this.seriesRect);
    }

    // Should be available after the first layout.
    public seriesRect?: BBox;
    // BBox of the chart area containing animatable elements; if this changes, we skip animations.
    private animationRect?: BBox;

    private getDebugColors(): { background?: string; foreground?: string } | undefined {
        const bg = this.ctx.chartState.getValue('options', 'background').fill;
        if (bg === '') return undefined;
        try {
            const color = Color.fromString(bg);
            const [lightness] = Color.RGBtoOKLCH(color.r, color.g, color.b);
            return { background: bg, foreground: lightness > 0.5 ? 'black' : 'white' };
        } catch {
            return { background: bg };
        }
    }

    private preSeriesUpdate() {
        const { seriesRect } = this;
        if (seriesRect == null) return;

        // Once the dimensions of the chart have been calculated, allow modules to respond to these dimensions.
        this.ctx.eventsHub.emit(
            'update:pre-series',
            this.chartType.getRequiredRange?.(seriesRect) ?? {
                requiredRangeRatio: 0,
                requiredRangeDirection: ChartAxisDirection.X,
                requiredRange: 0,
            }
        );
    }

    private async updateSeries(seriesToUpdate: ISeries<SeriesNodeDatum, ISeriesOptions>[]) {
        const { seriesRect } = this;

        function seriesUpdate(series: ISeries<SeriesNodeDatum, ISeriesOptions>) {
            return series.update({ seriesRect });
        }

        await Promise.all(seriesToUpdate.map(seriesUpdate).filter((p): p is Promise<void> => p != null));

        const relayout = this.ctx.labelManager.updateLabels(
            this.series.filter((s) => s.visible),
            this.ctx.chartState.getValue('options', 'padding'),
            this.seriesRect,
            this.getSeriesAreaPadding(),
            () => this.seriesLayerManager.atRestPaintOrder()
        );
        if (relayout) {
            this.update(ChartUpdateType.PERFORM_LAYOUT);
        }
    }

    private readonly seriesGroupingChanged = (event: SeriesGroupingChangedEvent) => {
        const { series, seriesGrouping } = event;

        // Short-circuit if series isn't already attached to the scene-graph yet.
        if (series.contentGroup.isRoot()) return;

        const seriesContentNode = this.seriesLayerManager.changeGroup({
            id: series.id,
            internalId: series.internalId,
            type: series.type,
            contentGroup: series.contentGroup,
            bringToFront: () => series.bringToFront(),
            raisedAtRest: () => series.raisedAtRest(),
            atRestZIndex: () => series.atRestZIndex(),
            renderToOffscreenCanvas: () => series.renderToOffscreenCanvas(),
            seriesGrouping,
        });

        if (seriesContentNode != null) {
            series.attachSeries(seriesContentNode, this.seriesRoot, this.annotationRoot);
        }
    };

    async waitForUpdate(timeoutMs?: number, failOnTimeout?: boolean): Promise<void> {
        const agChartsDebugTimeout = getWindow<number>('agChartsDebugTimeout');
        if (agChartsDebugTimeout == null) {
            timeoutMs ??= 10_000;
            failOnTimeout ??= false;
        } else {
            timeoutMs = agChartsDebugTimeout;
            failOnTimeout ??= true;
        }

        const start = performance.now();
        const updateId = this.requestedUpdateId;

        while (this.isUpdatePending()) {
            this.throwIfAborted(updateId);
            if (this.destroyed) break;

            if (this._pendingFactoryUpdatesCount > 0) {
                // wait until any pending updates are flushed through.
                await this.updateMutex.waitForClearAcquireQueue();
            }

            if (
                this.performUpdateType !== ChartUpdateType.NONE ||
                this.runningUpdateType !== ChartUpdateType.NONE ||
                this.data.hasPendingTransactions()
            ) {
                await this._performUpdateNotify.waitForCompletion();
            }

            if (performance.now() - start > timeoutMs) {
                const message = `Chart.waitForUpdate() timeout of ${timeoutMs} reached - first chart update taking too long.`;
                if (failOnTimeout) {
                    throw new Error(message);
                } else {
                    this.ctx.logger.warnOnce(message);
                }
            }

            if (isInputPending()) {
                await pause();
            }

            if (this.ctx.scene.waitingForUpdate()) {
                await pause(50);
            }
        }

        this.throwIfAborted(updateId);
        this.clearSettledDeadline();
    }

    applyOptions(newChartOptions: ChartOptions) {
        if (newChartOptions.revalidated) {
            this.ctx.validations.beginCycle(newChartOptions.issues, newChartOptions.validations);
        }

        if (newChartOptions.seriesWithUserVisibility) {
            this.refreshSeriesUserVisibility(this.chartOptions, newChartOptions.seriesWithUserVisibility);
        }

        // The series options needn't change with the preset options their data is transformed by.
        const seriesDataChanged = newChartOptions.presetOptions !== this.chartOptions.presetOptions;
        const minimumUpdateType = seriesDataChanged ? ChartUpdateType.UPDATE_DATA : ChartUpdateType.PERFORM_LAYOUT;
        const deltaOptions = this.firstApply
            ? newChartOptions.processedOptions
            : newChartOptions.diffOptions(this.chartOptions);
        if (deltaOptions == null || Object.keys(deltaOptions).length === 0) {
            debug('Chart.applyOptions() - no delta, forcing re-layout', deltaOptions);
            // Theme params resolve into `themeParameters`, not `processedOptions`, so a
            // params-only change diffs empty here; adopt the resolved options regardless.
            this.chartOptions = newChartOptions;
            this.update(minimumUpdateType, { apiUpdate: true, newAnimationBatch: true });
            return;
        }

        const oldOpts = this.firstApply ? {} : this.chartOptions.processedOptions;
        const newOpts = newChartOptions.processedOptions;

        debug('Chart.applyOptions() - applying delta', deltaOptions);

        // Store options in chartState BEFORE creating modules, so modules can read
        // their initial options via chartState from construction.
        this.ctx.chartState.setValue('options', newChartOptions.processedOptions as unknown as ChartState['options']);

        const modulesChanged = this.applyModules();

        if ('enableRtl' in deltaOptions) {
            this.ctx.domManager.setEnableRtl(deltaOptions.enableRtl);
        }

        if ('container' in deltaOptions) this.setContainer(deltaOptions.container ?? undefined);
        this.applySizeOptions(deltaOptions);
        if ('loading' in deltaOptions) this.loading = deltaOptions.loading;
        if ('context' in deltaOptions) this.context = deltaOptions.context;

        let forceNodeDataRefresh = false;
        let seriesStatus: SeriesChangeType = 'no-op';
        if (deltaOptions.series != null) {
            seriesStatus = this.applySeries(this, deltaOptions.series, oldOpts?.series);
            forceNodeDataRefresh = true;
        }
        if (seriesStatus === 'replaced') {
            this.resetAnimations();
        }
        // Re-applying the axis options drops the cached tick layouts, which only a data-only delta leaves valid.
        const deltaKeys = Object.keys(deltaOptions);
        const axesChanged = modulesChanged || deltaKeys.some((key) => key !== 'data');
        this.chartType.applyAxisOptions?.(newOpts, newChartOptions, seriesStatus, axesChanged);
        if (
            !(this.chartType.supportsLayoutOnlyDelta?.() ?? false) ||
            !deltaKeys.every((key) => LAYOUT_ONLY_DELTA_KEYS.has(key))
        ) {
            forceNodeDataRefresh = true;
        }

        // Only reset data if the user explicitly passed 'data' in their delta.
        const { userDeltaKeys } = newChartOptions;
        const userExplicitlyPassedData = userDeltaKeys === undefined || userDeltaKeys.has('data');
        let dataSetRecreated = false;
        if (deltaOptions.data && userExplicitlyPassedData) {
            // Always create a new DataSet for updateDelta to ensure cache invalidation.
            // Only clone when we still hold the caller's array reference (updateDelta fast path).
            const suppliedData = deltaOptions.data;
            const userOptionsData = newChartOptions.userOptions.data;
            const needsClone = Array.isArray(suppliedData) && suppliedData !== userOptionsData;
            const dataForDataSet = needsClone ? suppliedData.slice() : suppliedData;
            this.data = this.createDataSet(dataForDataSet);
            dataSetRecreated = true;
        }
        const resolvedOptions = this.ctx.chartState.getValue('options');
        const suppressFieldDotNotation = resolvedOptions?.suppressFieldDotNotation ?? false;
        if ('suppressFieldDotNotation' in deltaOptions) {
            for (const series of this.series) series.setOptionsDataSuppressFieldDotNotation(suppressFieldDotNotation);
        }
        const dataSetKeysChanged =
            ('dataIdKey' in deltaOptions && this.data.dataIdKey !== resolvedOptions?.dataIdKey) ||
            ('suppressFieldDotNotation' in deltaOptions &&
                this.data.suppressFieldDotNotation !== suppressFieldDotNotation);
        if (dataSetKeysChanged && !(deltaOptions.data && userExplicitlyPassedData)) {
            this.data = this.createDataSet(this.data.data);
            dataSetRecreated = true;
        }
        if (seriesStatus === 'replaced' && !dataSetRecreated) {
            // Series type changed without a data change — recreate DataSet so subclass
            // overrides (e.g. HierarchyDataSet for treemap) are installed.
            this.data = this.createDataSet(this.data.data);
        }

        this.chartOptions = newChartOptions;

        if (!this.hasViewportSupport()) {
            // reset zoom to initial state
            this.ctx.zoomManager?.updateZoom(
                { source: 'chart-update', sourceDetail: 'internal-applyOptions' },
                { x: { min: 0, max: 1 }, y: { min: 0, max: 1 } }
            );
        }

        this.chartType.applyChartTypeOptions?.(newOpts, oldOpts);

        this.ctx.annotationManager?.setAnnotationStyles(newChartOptions.annotationThemes);

        forceNodeDataRefresh ||= this.shouldForceNodeDataRefresh(deltaOptions, seriesStatus);
        const majorChange = forceNodeDataRefresh || modulesChanged;
        const updateType = majorChange ? ChartUpdateType.FULL : minimumUpdateType;
        this.maybeResetAnimations(seriesStatus);

        if (this.shouldClearLegendData(newOpts, oldOpts, seriesStatus)) {
            this.ctx.legendManager?.clearData();
        }

        this.applyInitialState(newOpts);
        this.ctx.formatManager.setFormatter((newOpts as any).formatter);

        debug('Chart.applyOptions() - update type', ChartUpdateType[updateType], {
            seriesStatus,
            forceNodeDataRefresh,
        });

        // Add options processing time to timing splits and adjust start time
        if (newChartOptions.optionsProcessingTime !== undefined) {
            this._performUpdateSplits['⚙️'] = newChartOptions.optionsProcessingTime;
            // Set the start time to include options processing in total time calculation
            const optionsStartTime = performance.now() - newChartOptions.optionsProcessingTime;
            this._performUpdateSplits.start = optionsStartTime;
        }

        this.update(updateType, {
            apiUpdate: true,
            forceNodeDataRefresh,
            newAnimationBatch: true,
            clearCallbackCache: true,
        });

        this.firstApply = false;
    }

    private applyInitialState(options: AgChartOptions) {
        const { activeManager, annotationManager, chartTypeOriginator, historyManager, stateManager, zoomManager } =
            this.ctx;
        const { initialState } = options;

        if (
            'annotations' in options &&
            options.annotations?.enabled &&
            initialState?.annotations != null &&
            annotationManager
        ) {
            const annotations = initialState.annotations
                .filter((annotation) => isObject(annotation))
                .map((annotation) => {
                    const annotationTheme = annotationManager.getAnnotationTypeStyles(annotation.type);
                    return mergeDefaults(migrateAnnotation(annotation), annotationTheme);
                });

            stateManager.setState(annotationManager, annotations);
        }

        if (initialState?.chartType != null) {
            stateManager.setState(chartTypeOriginator, initialState.chartType);
        }

        if (this.needsViewportSupport(options) && initialState?.zoom != null && zoomManager) {
            stateManager.setState(zoomManager, initialState.zoom);
        }

        if (initialState?.active != null) {
            stateManager.setState(activeManager, initialState.active);
        }

        if (initialState?.collapsed != null) {
            stateManager.setState(this.ctx.collapsedManager, initialState.collapsed);
        }

        if (initialState?.legend != null) {
            this.updateLegends(initialState.legend);
        }

        if (initialState?.legendPagination != null) {
            const categoryLegend = findCategoryLegend(this.modulesManager.legends());
            if (categoryLegend) {
                stateManager.setState(new LegendPaginationOriginator(categoryLegend), initialState.legendPagination);
            }
        }

        if (initialState != null) {
            historyManager.clear();
        }
    }

    private maybeResetAnimations(seriesStatus: SeriesChangeType) {
        if (this.ctx.chartState.getValue('options', 'mode') !== 'standalone') return;

        switch (seriesStatus) {
            case 'series-grouping-change':
            case 'replaced':
                this.resetAnimations();
                break;

            default:
            // Don't reset to initial load in other cases.
        }
    }

    private shouldForceNodeDataRefresh(deltaOptions: AgChartOptions, seriesStatus: SeriesChangeType) {
        const seriesDataUpdate = !!deltaOptions.data || seriesStatus === 'data-change' || seriesStatus === 'replaced';
        const optionsHaveLegend = ['legend', 'gradientLegend'].some(
            (legendKey) => (deltaOptions as any)[legendKey] != null
        );
        const otherRefreshUpdate =
            (deltaOptions.title != null && deltaOptions.subtitle != null) || (deltaOptions as any).formatter != null;
        return seriesDataUpdate || optionsHaveLegend || otherRefreshUpdate;
    }

    private shouldClearLegendData(options: AgChartOptions, oldOpts: AgChartOptions, seriesStatus: SeriesChangeType) {
        const seriesChanged =
            seriesStatus === 'replaced' ||
            seriesStatus === 'series-count-changed' ||
            seriesStatus === 'series-grouping-change' ||
            (seriesStatus === 'updated' &&
                (options.series?.length !== oldOpts.series?.length ||
                    !options.series?.every((s, i) => s.type === oldOpts.series?.[i].type)));
        const legendRemoved =
            oldOpts.legend != null &&
            oldOpts.legend.enabled !== false &&
            (options.legend == null || options.legend.enabled === false);

        return seriesChanged || legendRemoved;
    }

    private applyModules() {
        const chartType = this.getChartType();
        const { moduleRegistry } = this.ctx;

        // Modules registered after `createChartContext()` would otherwise miss its one-shot service install.
        this.servicesRevision = moduleRegistry.ifRegistryChanged(this.servicesRevision, () =>
            moduleRegistry.installServices(this.ctx, chartType)
        );

        let modulesChanged = false;
        for (const module of moduleRegistry.listModulesByType(ModuleType.Plugin)) {
            const shouldBeEnabled = moduleMatchesChartType(module, chartType);
            if (shouldBeEnabled === this.modulesManager.isEnabled(module.name)) continue;

            if (shouldBeEnabled) {
                // Modules registered after `createChartContext()` would otherwise miss its one-shot
                // `register()` loop; `ctx.has()` guards make a repeat registration a no-op.
                module.register?.(this.getModuleContext());
                const moduleInstance = module.create(this.getModuleContext());
                this.modulesManager.addModule(module.name, moduleInstance);
            } else {
                this.modulesManager.removeModule(module.name);
            }

            modulesChanged = true;
        }

        return modulesChanged;
    }

    private initSeriesDeclarationOrder(series: UnknownSeries[]) {
        // Ensure declaration order is set, this is used for correct z-index behaviour for combo charts.
        for (let idx = 0; idx < series.length; idx++) {
            series[idx].setSeriesIndex(idx);
        }
    }

    applySeries(
        chart: SeriesHost,
        optSeries: AgChartOptions['series'],
        oldOptSeries?: AgChartOptions['series']
    ): SeriesChangeType {
        if (!optSeries) {
            return 'no-change';
        }

        const matchResult = matchSeriesOptions(chart.series, optSeries, oldOptSeries, this.ctx.moduleRegistry);
        if (matchResult.status === 'no-overlap') {
            debug(`Chart.applySeries() - creating new series instances, status: ${matchResult.status}`, matchResult);
            const chartSeries = optSeries.map((opts) => this.createSeries(opts));
            this.initSeriesDeclarationOrder(chartSeries);
            chart.setSeries(chartSeries);
            return 'replaced';
        }

        debug(`Chart.applySeries() - matchResult`, matchResult);

        const seriesInstances = [];
        let dataChanged = false;
        let groupingChanged = false;
        let isUpdated = false;
        let seriesCountChanged = false;

        const changes = matchResult.changes.toSorted((a, b) => a.targetIdx - b.targetIdx);
        for (const change of changes) {
            groupingChanged ||= change.status === 'series-grouping';
            dataChanged ||= change.diff?.data != null;
            isUpdated ||= change.status !== 'no-op';
            seriesCountChanged ||= change.status === 'add' || change.status === 'remove';

            switch (change.status) {
                case 'add': {
                    const newSeries = this.createSeries(change.opts);
                    seriesInstances.push(newSeries);
                    debug(`Chart.applySeries() - created new series`, newSeries);
                    break;
                }

                case 'remove':
                    debug(`Chart.applySeries() - removing series at previous idx ${change.idx}`, change.series);
                    break;

                case 'no-op':
                    seriesInstances.push(change.series);
                    debug(`Chart.applySeries() - no change to series at previous idx ${change.idx}`, change.series);
                    break;

                case 'series-grouping':
                case 'update':
                default: {
                    const { series, opts, diff, idx } = change;
                    debug(`Chart.applySeries() - applying series diff previous idx ${idx}`, diff, series);
                    this.applySeriesValues(series, opts, diff);
                    series.markNodeDataDirty();
                    seriesInstances.push(series);
                }
            }
        }
        this.initSeriesDeclarationOrder(seriesInstances);

        debug(`Chart.applySeries() - final series instances`, seriesInstances);
        chart.setSeries(seriesInstances);

        if (groupingChanged) {
            return 'series-grouping-change';
        }
        if (seriesCountChanged) {
            return 'series-count-changed';
        }
        if (dataChanged) {
            return 'data-change';
        }
        return isUpdated ? 'updated' : 'no-op';
    }

    private createSeries(seriesOptions: SeriesOptionsTypes): UnknownSeries {
        const seriesModule = this.ctx.moduleRegistry.getSeriesModule(seriesOptions.type);
        const seriesInstance = seriesModule!.create(this.getModuleContext()) as UnknownSeries;
        this.applySeriesOptionModules(seriesInstance, seriesOptions);
        this.applySeriesValues(seriesInstance, seriesOptions);
        return seriesInstance;
    }

    private applySeriesOptionModules(series: UnknownSeries, options: SeriesOptionsTypes) {
        const moduleContext = series.createModuleContext();
        const moduleMap = series.getModuleMap();

        const { moduleRegistry } = this.ctx;
        for (const module of moduleRegistry.listModulesByType(ModuleType.SeriesPlugin)) {
            const contributions = moduleRegistry.moduleContributions(module.name);
            const requested = readContributedValue(contributions, 'series', options) != null;
            if (requested && (module.seriesTypes?.includes(series.type) ?? true)) {
                moduleMap.addModule(module.name, module.create(moduleContext));
            }
        }
    }

    /** `options` is the full post-theme options object; `diff` narrows the apply to the keys that changed. */
    private applySeriesValues(target: UnknownSeries, options: SeriesOptionsTypes, diff?: Partial<SeriesOptionsTypes>) {
        const moduleMap = target.getModuleMap();
        const changedOptions = diff ?? options;
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { type, data, seriesGrouping, showInMiniChart, ...seriesOptions } = changedOptions as any;

        const { moduleRegistry } = this.ctx;
        for (const module of moduleRegistry.listModulesByType(ModuleType.SeriesPlugin)) {
            const moduleInstance = moduleMap.getModule(module.name);
            for (const { host: owner, relative } of moduleRegistry.moduleContributions(module.name)) {
                if (owner !== 'series') continue;
                visitOptionsPath(seriesOptions, relative, (host, key, location) => {
                    if (!(key in host)) return;
                    moduleInstance?.applyOptions(getPath(options, location), diff && host[key]);
                    delete host[key];
                });
            }
        }

        target.applyOptions(options as typeof target.options, diff as DeepPartial<typeof target.options> | undefined);

        if (seriesOptions.visible != null) {
            target.visible = seriesOptions.visible;
        }

        if ('data' in changedOptions) {
            const suppressFieldDotNotation =
                this.ctx.chartState.getValue('options', 'suppressFieldDotNotation') ?? false;
            target.setOptionsData(
                data == null ? undefined : DataSet.wrap(data, this.ctx.logger, undefined, suppressFieldDotNotation)
            );
        }

        if ('seriesGrouping' in changedOptions) {
            if (seriesGrouping == null) {
                target.setSeriesGrouping(undefined);
            } else {
                target.setSeriesGrouping({ ...target.seriesGrouping, ...(seriesGrouping as SeriesGrouping) });
            }
        }
    }

    async applyTransaction(transaction: AgDataTransaction) {
        // Note: Validation happens at the public API layer (AgChartInstanceProxy)

        await this.updateMutex.acquire(() => {
            this.data.addTransaction(transaction);
            this.update(ChartUpdateType.UPDATE_DATA, {
                apiUpdate: true,
                skipAnimations: true,
            });
        });
        await this.waitForUpdate();
    }

    private needsViewportSupport(options: {
        [Module in 'navigator' | 'zoom' | 'scrollbar']?: { enabled?: boolean };
    }): boolean {
        return !!options.navigator?.enabled || !!options.zoom?.enabled || !!options.scrollbar?.enabled;
    }

    public hasViewportSupport(): boolean {
        return this.needsViewportSupport({
            navigator: this.modulesManager.getModule('navigator'),
            zoom: this.modulesManager.getModule('zoom'),
            scrollbar: this.modulesManager.getModule('scrollbar'),
        });
    }

    public hasPgUpPgDownSupport(): boolean {
        return this.chartType.pageNavigation ?? true;
    }
}
