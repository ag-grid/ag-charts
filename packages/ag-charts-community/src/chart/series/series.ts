import type {
    BoxBounds,
    Callback,
    CallbackParam,
    CandidateStyleResolver,
    CanvasPoint,
    ChartAnimationPhase,
    DeepPartial,
    DistantObject,
    DomainWithMetadata,
    DynamicContext,
    ItemStyleOf,
    Node,
    NormalisedChartLabelCollisionOptions,
    NormalisedColorType,
    NormalisedDropShadowOptions,
    NormalisedSeriesMarkerOptions,
    NormalisedSeriesMarkerStyle,
    NormalisedSeriesOptions,
    NormalisedSeriesTooltipOptions,
    NormalisedTextOrSegments,
    PlacedLabel,
    PlainObject,
    Point,
    PointLabelDatum,
    PositionedCandidateResolver,
    RequireOptional,
    RestingItemStyle,
    Selection,
    SeriesLabelDefaults,
    SeriesPluginModuleInstance,
    SizedPoint,
    ZIndex,
} from 'ag-charts-core';
import {
    BBox,
    ChartAxisDirection,
    CleanupRegistry,
    EventEmitter,
    GLOW_THEME_DEFAULTS,
    Group,
    HIDDEN_MARKER_STYLE,
    HOVER_GLOW_PART_DEFAULTS,
    LRUCache,
    PointerEvents,
    RestingItemStyles,
    SERIES_GLOW_OVERLAY_Z_INDEX,
    SeriesContentZIndexMap,
    SeriesZIndexMap,
    Transformable,
    TranslatableGroup,
    boxCollides,
    boxContains,
    callWithContext,
    compareZIndex,
    createId,
    datumKeyName,
    getPath,
    glowToShadow,
    hoverGlowPartKey,
    isGradientFill,
    isPatternFill,
    isSupportedMarkerShape,
    jsonDiff,
    mergeDefaults,
    mergeGlow,
    nearestSquared,
    resolveLabelAvoidance,
    without,
} from 'ag-charts-core';
import type {
    AgActiveItemState,
    AgChartLabelFormatterParams,
    AgDrawingMode,
    AgFormatterParams,
    AgGlowOptions,
    AgInitialStateLegendOptions,
    AgItemShadowStyle,
    AgMatchedParams,
    AgNodeClickEvent,
    AgNodeClickParams,
    AgNodeContextMenuActionEvent,
    AgSeriesVisibilityChange,
    AgShadowHighlightStyleOptions,
    FormatterPropertyType,
    Listener,
    HighlightState as PublicHighlightState,
    SelectionState as PublicSelectionState,
    SeriesType,
} from 'ag-charts-types';

import type {
    HighlightChangeEvent,
    HighlightNodeDatum,
    LegendItemClickEvent,
    LegendItemDoubleClickEvent,
} from '../../core/eventsHub';
import type { AxisFormattableLabel } from '../../module/axisContext';
import type { ChartRegistry, ChartSeriesRegistry } from '../../module/moduleContext';
import { ModuleMap } from '../../module/moduleMap';
import type { SeriesGrouping } from '../../module/seriesGrouping';
import type { ChartAxis } from '../chartAxis';
import type { ChartMode } from '../chartMode';
import type { DataController } from '../data/dataController';
import type { DataModel, ProcessedData } from '../data/dataModel';
import { DataSet } from '../data/dataSet';
import { type FormatterCache, type LabelFormatSource, LabelValueFormatter } from '../label';
import type { ChartLegendDatum, ChartLegendType } from '../legend/legendDatum';
import type { Marker } from '../marker/marker';
import { markerStrokePickInflation } from '../marker/marker';
import { type MarkerStyleViewSource, getItemCastBase } from '../optionsGraphService';
import type { TooltipContent, TooltipStructuredContent } from '../tooltip/tooltip';
import { getItemId } from './pickManager';
import type {
    PickFocusInputs,
    PickFocusOutputs,
    PickNodesInBBoxPredicate,
    PickResult,
    PickViewportFocusInputs,
    SeriesNodePickIntent,
    SeriesNodePickMatch,
} from './pickTypes';
import { SeriesNodePickMode } from './pickTypes';
import { type MarkerLayerStyle, mergeMarkerStyles, mergeMarkerStylesPair } from './seriesMarker';
import {
    getHighlightGlow,
    getHighlightStyle,
    getSelectionStyle,
    hasStateStyle,
    highlightStates,
    isUnselected,
    stagedSelectionState,
    toHighlightString,
    toSelectionString,
} from './seriesProperties';
import { formatSeriesTooltip } from './seriesTooltip';
import {
    type BucketLookupFeature,
    type DatumIndex,
    type FireNodeEventParams,
    HighlightState,
    type ISeries,
    type ISeriesAriaMeta,
    type NodeDataDependencies,
    SelectionState,
    type SeriesNodeDatum,
} from './seriesTypes';
import { type ShapeFillBBox } from './shapeUtil';
import { type ItemStates, type StyleView, type StyleViewOptions, type StyleViewSource, itemStates } from './styleView';
import { hasDimmedOpacity, isDatumHighlight, resolveMarkerDrawingMode } from './util';

/** The key of a merge that has nothing under it. */
const NO_ITEM_CAST_BASE = {};

/** The most distinct shadows and glows that item stylers cast in one series; the rest fall back to the series' own. */
const MAX_ITEM_CASTS = 16;

/** Where the merges of one cast object are kept: the shadow's, then the glow's by highlight state. */
const ITEM_SHADOW_INDEX = 0;
const ITEM_GLOW_INDEX = 1;

/** The `shadow` an item styler is given: the one the item would cast, with no `_fillOpacitySet`. */
type StylerShadow = Readonly<Omit<NormalisedDropShadowOptions, '_fillOpacitySet'>>;

/**
 * The overrides of a shadow that sets some of its fields: a `fill` alone is opaque, and a `fillOpacity` of its own is set.
 * One equal to that of an enabled `cascaded`, the shadow a styler was given, keeps the flag of `cascaded`.
 */
function shadowOverrides<T extends { enabled?: boolean; fill?: unknown; fillOpacity?: number }>(
    shadow: T,
    cascaded?: Pick<NormalisedDropShadowOptions, 'enabled' | 'fillOpacity' | '_fillOpacitySet'>
) {
    let _fillOpacitySet: boolean | undefined;
    if (shadow.fillOpacity != null) {
        const given = cascaded?.enabled === true && shadow.fillOpacity === cascaded.fillOpacity;
        // Not left unset, as the base that the theme resolves for a styler's `fillOpacity` is set.
        _fillOpacitySet = given ? (cascaded._fillOpacitySet ?? false) : true;
    } else if (shadow.fill != null) {
        _fillOpacitySet = false;
    }

    return {
        fillOpacity: shadow.fill == null ? undefined : 1,
        ...shadow,
        enabled: shadow.enabled ?? true,
        _fillOpacitySet,
    };
}

/** The `shadow` that `highlightedItem` sets. */
type HighlightedItemShadow = NonNullable<AgShadowHighlightStyleOptions['shadow']>;

type NodeEventType = 'seriesNodeClick' | 'seriesNodeDoubleClick' | 'nodeContextMenuAction';
type SeriesListenerEvent =
    | AgNodeClickEvent<'seriesNodeClick', unknown, unknown>
    | AgNodeClickEvent<'seriesNodeDoubleClick', unknown, unknown>
    | AgSeriesVisibilityChange<unknown>;

export interface SeriesDataEvent {
    readonly dataModel: DataModel<any, any, any>;
    readonly processedData: ProcessedData<any>;
}

/** Pick radius substituted for `nodeClickRange: 'exact'` when a series has no pickable node shapes. */
const MARKERLESS_NODE_PICK_RANGE = 10;
const CROSS_FILTER_MARKER_FILL_OPACITY_FACTOR = 0.25;
const CROSS_FILTER_MARKER_STROKE_OPACITY_FACTOR = 0.125;

const HOVER_GLOW = { glow: { enabled: true } };

/** What `resolveInPlaceCopy` returns, in place of a `HighlightState`, for the in-place copy of the hovered item. */
const HOVERED_IN_PLACE = -1;

/** The hovered item, whose in-place copy is hidden where its highlight-layer copy is drawn smaller. */
type InPlaceHide = { datumIndex: DatumIndex };

export type SeriesNodeDataContext<S = SeriesNodeDatum, L = S> = {
    itemId: string;
    nodeData: S[];
    labelData: L[];
};

export type SeriesNodeStyleContext<TStyle> = {
    [HighlightState.None]: TStyle;
    [HighlightState.Item]: TStyle;
    [HighlightState.Series]: TStyle;
    [HighlightState.OtherSeries]: TStyle;
    [HighlightState.OtherItem]: TStyle;
};

/** Cache-miss callback for `runMarkerStylePass` — computes a value keyed by (highlight, selection[, keyExtra]). */
export type MarkerStyleCompute<TSeries, TCtx, TDatum, TCache> = (
    this: void,
    series: TSeries,
    ctx: TCtx,
    highlightState: HighlightState,
    selectionState: SelectionState | undefined,
    datum: TDatum
) => TCache;

/** Per-non-garbage-datum callback for `runMarkerStylePass`: the datum's style from the cached value. */
export type MarkerStyleApply<TSeries, TCtx, TDatum extends { style?: unknown }, TCache> = (
    this: void,
    series: TSeries,
    ctx: TCtx,
    datum: TDatum,
    highlightState: HighlightState,
    selectionState: SelectionState | undefined,
    cached: TCache
) => TDatum['style'];

/** Styles one item the way the draw path does, in the state the series' lookups answer. */
type ItemStyleResolver<TItem> = ItemStyleOf<TItem, RestingItemStyle>;

function noItemStyle(): undefined {
    return undefined;
}

/** How `runMarkerStylePass` styles each datum; see its parameters. */
export interface MarkerStylePassOptions<TSeries, TCtx, TDatum extends { style?: unknown }, TCache> {
    readonly keyExtra?: (datum: TDatum) => string;
    readonly cacheable?: boolean;
    readonly hoveredItemShadow?: boolean;
    readonly compute: MarkerStyleCompute<TSeries, TCtx, TDatum, TCache>;
    readonly apply: MarkerStyleApply<TSeries, TCtx, TDatum, TCache>;
}

/** The options of a {@link StyleViewSource} that a series supplies itself; see {@link Series.createSeriesStyleView}. */
type SeriesSuppliedSourceKey = 'options' | 'optionsPath' | 'styleOptions' | 'series';

/** A {@link StyleViewSource} without what the series supplies, styling the part of the series options at `path`. */
export type SeriesStyleViewSpec<TSource extends object> = Omit<TSource, SeriesSuppliedSourceKey> & {
    /** Where the styled part sits under the series options; the series options themselves where unset. */
    readonly path?: ReadonlyArray<string>;
    /** The options holding `highlight`, `selection` and `styler`; the series options where unset. */
    readonly options?: StyleViewOptions;
    /** The options the style keys read; the options at `path` where unset. */
    readonly styleOptions?: PlainObject;
};

/** Option keys of a series; the bare `object` stands for unknown options and admits any key. */
type SeriesOptionKey<TOpts extends object> = object extends TOpts ? string : keyof TOpts & string;

export type SeriesDirectionKeysMapping<TOpts extends object> = {
    [key in ChartAxisDirection | FormatterPropertyType]?: SeriesOptionKey<TOpts>[];
};

export class SeriesGroupingChangedEvent {
    constructor(
        public series: Series<any, any, any>,
        public seriesGrouping: SeriesGrouping | undefined
    ) {}
}

export type SeriesConstructorOpts<TOpts extends object> = {
    moduleCtx: DynamicContext<ChartRegistry>;
    pickModes: SeriesNodePickMode[];
    propertyKeys?: SeriesDirectionKeysMapping<TOpts>;
    propertyNames?: SeriesDirectionKeysMapping<TOpts>;
    canHaveAxes?: boolean;
    usesPlacedLabels?: boolean;
    alwaysClip?: boolean;
    supportsStandaloneZoom?: boolean;
};

function propertyAxisDirection(property: 'x' | 'y' | 'angle' | 'radius'): ChartAxisDirection;
function propertyAxisDirection(property: FormatterPropertyType): ChartAxisDirection | undefined;
function propertyAxisDirection(property: FormatterPropertyType): ChartAxisDirection | undefined {
    switch (property) {
        case 'x':
            return ChartAxisDirection.X;
        case 'y':
            return ChartAxisDirection.Y;
        case 'angle':
            return ChartAxisDirection.Angle;
        case 'radius':
            return ChartAxisDirection.Radius;
    }
}

function axisDirectionProperty(direction: ChartAxisDirection): FormatterPropertyType {
    switch (direction) {
        case ChartAxisDirection.X:
            return 'x';
        case ChartAxisDirection.Y:
            return 'y';
        case ChartAxisDirection.Angle:
            return 'angle';
        case ChartAxisDirection.Radius:
            return 'radius';
        default:
            return 'x';
    }
}

export type UnknownSeries = Series<SeriesNodeDatum, object>;

export interface SeriesAreaLayout<T = UnknownSeries> {
    layoutSeries(series: T[], seriesRect: BBox): Promise<void>;
}

export abstract class Series<
    TDatum extends SeriesNodeDatum,
    TOpts extends object,
    TLabel = TDatum,
    TContext extends SeriesNodeDataContext<TDatum, TLabel> = SeriesNodeDataContext<TDatum, TLabel>,
> implements ISeries<TDatum, NormalisedSeriesOptions<TOpts>, TLabel> {
    static readonly className: string = 'Series';
    protected cleanup = new CleanupRegistry();
    /** Post-theme options, replaced wholesale by {@link applyOptions}; never mutated by the series. */
    options!: NormalisedSeriesOptions<TOpts>;
    private _visible = true;

    pickModes: SeriesNodePickMode[];
    usesPlacedLabels: boolean = false;
    readonly alwaysClip: boolean = false;
    /** Opts into StandaloneChart zoom (axis registration + scale/translate viewport). */
    readonly supportsStandaloneZoom: boolean = false;
    /** Reuses the focused series index for its own navigation (depth, datum type) instead of moving between series. */
    readonly navigatesWithinSeries: boolean = false;
    readonly supportsDataTransactions: boolean = true;
    /** Lets the standalone chart round the series area origin down to whole pixels. */
    readonly snapsSeriesAreaOrigin: boolean = true;
    /** Lays out every series sharing this layout, before the chart updates them. */
    readonly seriesAreaLayout?: SeriesAreaLayout<this>;

    protected hasChangesOnHighlight: boolean = false;
    protected hasChangesOnSelection: boolean = false;

    get pickModeAxis(): 'main' | 'main-category' | undefined {
        return 'main';
    }

    private _seriesGrouping: SeriesGrouping | undefined = undefined;

    get seriesGrouping() {
        return this._seriesGrouping;
    }

    setSeriesGrouping(seriesGrouping: SeriesGrouping | undefined) {
        const previous = this._seriesGrouping;
        if (seriesGrouping === previous) return;
        this._seriesGrouping = seriesGrouping;
        this.onSeriesGroupingChange(previous, seriesGrouping);
    }

    readonly internalId = createId(this);

    get id() {
        return this.options?.id ?? this.internalId;
    }

    readonly canHaveAxes: boolean;

    get type(): SeriesType {
        return (this.constructor as any).type ?? '';
    }

    // The group node that contains the series rendering in its default (non-highlighted) state.
    readonly contentGroup = new TranslatableGroup({
        name: `${this.internalId}-content`,
        zIndex: SeriesZIndexMap.ANY_CONTENT,
        batchShadows: true,
    });

    // The group node that contains all highlighted series items. This is a performance optimisation
    // for large-scale data-sets, where the only thing that routinely varies is the currently
    // highlighted node.
    readonly highlightGroup = new TranslatableGroup({
        name: `${this.internalId}-highlight`,
        zIndex: SeriesZIndexMap.ANY_CONTENT,
        batchShadows: true,
        holdsHighlight: true,
    });

    readonly highlightNodeGroup = this.highlightGroup.appendChild(
        new Group<TDatum>({ name: `${this.internalId}-highlight-node`, batchShadows: true })
    );

    readonly highlightLabelGroup = this.highlightGroup.appendChild(
        new Group<TLabel>({
            name: `${this.internalId}-highlight-label`,
            zIndex: SeriesContentZIndexMap.LABEL,
            cutsOwnGlows: true,
        })
    );

    // Error bars etc.
    readonly annotationGroup = new TranslatableGroup({
        name: `${this.internalId}-annotation`,
    });

    // Lazily initialised labelGroup for label presentation.
    readonly labelGroup = new TranslatableGroup<TLabel>({
        name: `${this.internalId}-series-labels`,
    });

    // Package-level visibility, not meant to be set by the user.
    chart?: {
        mode: ChartMode;
        isMiniChart: boolean;
        flashOnUpdateEnabled: boolean;
        seriesRect?: BBox;
        seriesAreaPadding?: { top: number; right: number; bottom: number; left: number };
    };

    axes: { [K in ChartAxisDirection]?: ChartAxis } = {};
    directions: ChartAxisDirection[] = [ChartAxisDirection.X, ChartAxisDirection.Y];

    private readonly propertyKeys: SeriesDirectionKeysMapping<TOpts>;
    private readonly propertyNames: SeriesDirectionKeysMapping<TOpts>;

    // Flag to determine if we should recalculate node data.
    private _nodeDataRefresh = true;
    private _nodeDataVersion = 0;
    protected get nodeDataRefresh() {
        return this._nodeDataRefresh;
    }
    protected set nodeDataRefresh(value: boolean) {
        this._nodeDataRefresh = value;
        // A rebuild request bumps the version so consumers (e.g. label placement) can tell that this
        // series' node data, and everything derived from it, will differ from the last render.
        if (value) {
            this._nodeDataVersion++;
            this.restingStyles.invalidate();
        }
    }
    /** Increments on every node-data invalidation; lets consumers skip work while it is unchanged. */
    get nodeDataVersion() {
        return this._nodeDataVersion;
    }

    /** Re-solves this series' labels for an input that lives outside its node data, such as its layout. */
    protected invalidateLabelPlacement() {
        this._nodeDataVersion++;
    }
    protected processedDataUpdated = true;

    protected readonly moduleMap = new ModuleMap<SeriesPluginModuleInstance>();

    protected _data?: DataSet<any>;
    protected _chartData?: DataSet<any>;
    private _dataConnected = true;

    private readonly datumCallbackCache = new Map<any, any>();
    /** Compiled-format caches keyed by label options object; replaced options simply start a new entry. */
    private readonly labelFormatters = new WeakMap<object, AxisFormattableLabel<any>>();
    private readonly compiledLabelFormats = new Map<string, FormatterCache>();
    private legendItemName?: string;
    private legendItemKey?: unknown;

    connectsToYAxis = false;

    get focusable() {
        return true; // See CRT-692
    }

    get data() {
        return this._data ?? this._chartData;
    }

    set visible(newVisibility: boolean) {
        this._visible = newVisibility;
        this.ctx.legendManager?.toggleItem(newVisibility, this.id);
        this.visibleMaybeChanged();
    }

    get visible() {
        return this.ctx.legendManager?.getSeriesEnabled(this.id) ?? this._visible;
    }

    get hasData() {
        const dataSet = this.data;
        if (dataSet == null) return false;
        return dataSet.netSize() > 0;
    }

    /** Whether a datum that renders has its x value in `[start, end]`, or `undefined` if the series cannot tell. */
    hasDataInXRange(_start: number, _end: number): boolean | undefined {
        return undefined;
    }

    get tooltipEnabled() {
        return this.options.tooltip?.enabled;
    }

    /** Replaces the series options; `diff` holds only the changed keys, `undefined` on the initial apply. */
    applyOptions(options: NormalisedSeriesOptions<TOpts>, diff?: DeepPartial<NormalisedSeriesOptions<TOpts>>) {
        this.options = options;
        this.glowCascades = undefined;
        this.shadowCascades = undefined;
        this.clearItemCasts();
        this.itemShadowBucket = undefined;
        this.highlightStyleByState = undefined;
        this.anyGlow = undefined;
        this.inPlaceGlow = undefined;
        this.anySeriesGlow = undefined;
        this.redrawnPass = undefined;
        this.restingStyles.invalidate();
        this.legendItemName =
            'legendItemName' in options && typeof options.legendItemName === 'string'
                ? options.legendItemName
                : undefined;
        this.legendItemKey = 'legendItemKey' in options ? options.legendItemKey : undefined;
        this.syncOptionDerivedState(diff);
    }

    /** Hook for state a series derives from its options (caches, dirty flags); see {@link applyOptions}. */
    protected syncOptionDerivedState(_diff: DeepPartial<NormalisedSeriesOptions<TOpts>> | undefined) {
        // For override by subclasses.
    }

    protected onDataChange() {
        this.nodeDataRefresh = true;
        this.processedDataUpdated = true;
        this._pickNodeCache.clear();
        this.clearItemCasts();
    }

    setOptionsData(input: DataSet | undefined) {
        this._data = input;
        this.onDataChange();
    }

    setOptionsDataSuppressFieldDotNotation(suppressFieldDotNotation: boolean) {
        const data = this._data;
        if (data == null || data.suppressFieldDotNotation === suppressFieldDotNotation) return;
        this.setOptionsData(DataSet.wrap(data.data, this.ctx.logger, data.dataIdKey, suppressFieldDotNotation));
    }

    /** Set while {@link restingStyles} resolves, so every state lookup answers as with nothing highlighted or selected. */
    private resolvingAtRest = false;

    public isHighlightEnabled(): boolean {
        return !this.resolvingAtRest && this.options.highlight?.enabled !== false;
    }

    public isSelectionEnabled(): boolean {
        return this.options.selection?.enabled === true;
    }

    public isDatumSelectable(_datumIndex: DatumIndex): boolean {
        // Override point for subclasses
        return true;
    }

    /** Whether pointer hover can pick this series' nodes, for highlights and tooltips alike; clicks still can. */
    protected isHoverable(): boolean {
        // Override point for subclasses
        return true;
    }

    /** Series returning the same group select and deselect their items of a shared category together. */
    public getSelectionGroup(): string | undefined {
        // Override point for subclasses
        return undefined;
    }

    setChartData(input: DataSet | undefined) {
        this._chartData = input;
        if (this.data === input) {
            this.onDataChange();
        }
    }

    private onSeriesGroupingChange(prev?: SeriesGrouping, next?: SeriesGrouping) {
        const { internalId, type, visible } = this;

        if (prev) {
            this.ctx.seriesStateManager.deregisterSeries(this);
        }
        if (next) {
            this.ctx.seriesStateManager.registerSeries({
                internalId,
                type,
                visible,
                seriesGrouping: next,
                width: this.getSeriesWidth(),
            });
        }

        this.events.emit('grouping-changed', new SeriesGroupingChangedEvent(this, next));
    }

    getBandScalePadding() {
        return { inner: 1, outer: 0 };
    }

    public readonly ctx: DynamicContext<ChartRegistry>;
    private moduleContext?: DynamicContext<ChartSeriesRegistry>;

    constructor(seriesOpts: SeriesConstructorOpts<TOpts>) {
        const {
            moduleCtx,
            pickModes,
            propertyKeys = {},
            propertyNames = {},
            canHaveAxes = false,
            usesPlacedLabels = false,
            alwaysClip = false,
            supportsStandaloneZoom = false,
        } = seriesOpts;

        this.ctx = moduleCtx;
        this.propertyKeys = propertyKeys;
        this.propertyNames = propertyNames;
        this.canHaveAxes = canHaveAxes;
        this.usesPlacedLabels = usesPlacedLabels;
        this.pickModes = pickModes;
        this.alwaysClip = alwaysClip;
        this.supportsStandaloneZoom = supportsStandaloneZoom;
        this.highlightLabelGroup.pointerEvents = PointerEvents.None;

        this.cleanup.register(
            this.ctx.eventsHub.on('data:update', (data) => {
                if (this._dataConnected) this.setChartData(data);
            }),
            this.ctx.eventsHub.on('highlight:change', (event) => this.onChangeHighlight(event)),
            this.events.on('data-selection-change', () => {
                this.hasChangesOnSelection = true;
                this.bucketLookup?.refresh();
                // A selection raises the series at once, not on the next highlight change.
                this.setSeriesIndex(this.declarationOrder);
            })
        );
    }

    attachSeries(seriesContentNode: Group, seriesNode: Group, _annotationNode: Group | undefined) {
        // Set here, as a subclass may replace a group after the constructor. Labels and error bars cut their own series' glows alone.
        for (const group of [this.contentGroup, this.highlightGroup, this.labelGroup, this.annotationGroup]) {
            group.glowOwner = this;
        }
        this.labelGroup.cutsOwnGlows = true;
        seriesContentNode.appendChild(this.contentGroup);
        seriesNode.appendChild(this.highlightGroup);
        seriesNode.appendChild(this.labelGroup);
        seriesNode.appendChild(this.annotationGroup);
    }

    detachSeries(_seriesContentNode: Group | undefined, _seriesNode: Group, _annotationNode: Group | undefined) {
        this.contentGroup.remove();
        this.highlightGroup.remove();
        this.labelGroup.remove();
        this.annotationGroup.remove();
    }

    declarationOrder: number = -1;
    // Where the options sit in the options graph, where not at `declarationOrder` under `series`.
    private optionsLocation: string[] | undefined;
    private seriesOptionsPath: { order: number; location: string[] | undefined; path: string[] } | undefined;

    /** Places the series options at `path` in the options graph, as a mini chart's series are. */
    setOptionsPath(path: string[] | undefined) {
        this.optionsLocation = path;
    }

    /** Where the series options sit in the options graph, which callers must not modify. */
    get optionsPath(): string[] {
        const { declarationOrder: order, optionsLocation: location } = this;
        let cached = this.seriesOptionsPath;
        if (cached?.order !== order || cached.location !== location) {
            cached = { order, location, path: location ?? ['series', `${order}`] };
            this.seriesOptionsPath = cached;
        }
        return cached.path;
    }

    private _broughtToFront = false;
    private _raisedAtRest = false;
    setSeriesIndex(index: number, forceUpdate = false) {
        const bringToFront = this.bringToFront();
        const raisedAtRest = this.raisedAtRest();
        if (
            !forceUpdate &&
            index === this.declarationOrder &&
            bringToFront === this._broughtToFront &&
            raisedAtRest === this._raisedAtRest
        ) {
            return false;
        }

        this.declarationOrder = index;
        this._broughtToFront = bringToFront;
        this._raisedAtRest = raisedAtRest;
        this.setZIndex(bringToFront ? Number.MAX_VALUE : index);
        // A hovered item drawn beneath the glow overlay has its glow cast above it.
        this.highlightGroup.castsHoveredGlows =
            compareZIndex(this.highlightGroup.zIndex, SERIES_GLOW_OVERLAY_Z_INDEX) < 0;

        this.events.emit('grouping-changed', new SeriesGroupingChangedEvent(this, this.seriesGrouping));

        return true;
    }

    /** The content group's z-index for order `zIndex`. */
    protected contentZIndex(zIndex: number): ZIndex {
        return [SeriesZIndexMap.ANY_CONTENT, zIndex, SeriesContentZIndexMap.FOREGROUND];
    }

    /** The content group's z-index with no highlight raising the series. */
    atRestZIndex(): ZIndex {
        return this.contentZIndex(this._raisedAtRest ? Number.MAX_VALUE : this.declarationOrder);
    }

    setZIndex(zIndex: number) {
        this.contentGroup.zIndex = this.contentZIndex(zIndex);
        this.highlightGroup.zIndex = [SeriesZIndexMap.ANY_CONTENT, zIndex, SeriesContentZIndexMap.HIGHLIGHT];
        this.labelGroup.zIndex = [SeriesZIndexMap.ANY_CONTENT, zIndex, SeriesContentZIndexMap.LABEL];
        this.annotationGroup.zIndex = [SeriesZIndexMap.ANY_CONTENT, zIndex, SeriesContentZIndexMap.ANNOTATION];
    }

    renderToOffscreenCanvas() {
        return false;
    }

    disconnectData() {
        this._dataConnected = false;
    }

    reconnectData() {
        this._dataConnected = true;
    }

    protected hasHighlightOpacity() {
        const { highlight } = this.options;
        if (!highlight?.enabled) return false;
        const activeHighlight = this.ctx.highlightManager.getActiveHighlight();
        if (activeHighlight == null) return false;
        if (activeHighlight.series?.isHighlightEnabled() === false) return false;

        const { unhighlightedItem, unhighlightedSeries } = highlight;
        return hasDimmedOpacity(unhighlightedItem) || hasDimmedOpacity(unhighlightedSeries);
    }

    /** The chart-level `highlight` options. */
    protected getChartHighlightOptions() {
        return this.ctx.chartState.getValue('options')?.highlight;
    }

    protected get suppressFieldDotNotation(): boolean {
        return this.ctx.chartState.getValue('options')?.suppressFieldDotNotation ?? false;
    }

    /** The tooltip name for a datum key that has no display name set. */
    protected keyName(key: string): string {
        return datumKeyName(key, this.suppressFieldDotNotation);
    }

    protected optionalKeyName(key: string | undefined): string | undefined {
        return key == null ? undefined : this.keyName(key);
    }

    protected getChartHighlightDrawingMode(): AgDrawingMode {
        return this.getChartHighlightOptions()?.drawingMode ?? 'overlay';
    }

    protected getDrawingMode(isHighlight?: boolean, highlightDrawingMode: AgDrawingMode = 'cutout'): AgDrawingMode {
        if (isHighlight) {
            return highlightDrawingMode;
        }
        return this.hasHighlightOpacity() ? this.getChartHighlightDrawingMode() : 'overlay';
    }

    protected getAnimationDrawingModes() {
        const drawingMode = this.getDrawingMode(false);
        return {
            start: { drawingMode: 'overlay' as AgDrawingMode },
            finish: { drawingMode },
        };
    }

    readonly events = new EventEmitter<{
        'data-update': SeriesDataEvent;
        'data-processed': SeriesDataEvent;
        'data-selection-change': null;
        'grouping-changed': SeriesGroupingChangedEvent;
        'visibility-change': AgSeriesVisibilityChange;
    }>();

    updatedDomains() {
        // For override by subclasses.
    }

    destroy(): void {
        this.cleanup.flush();
        this.resetDatumCallbackCache();
        this.ctx.seriesStateManager.deregisterSeries(this);
        this.moduleContext?.destroy();
    }

    abstract resetAnimation(chartAnimationPhase: ChartAnimationPhase): void;

    private getPropertyValues(
        property: FormatterPropertyType,
        properties: SeriesDirectionKeysMapping<TOpts>
    ): string[] {
        const direction = propertyAxisDirection(property);
        const resolvedProperty =
            direction == null ? property : axisDirectionProperty(this.resolveKeyDirection(direction));
        const keys = properties?.[resolvedProperty];
        const values: string[] = [];

        if (!keys) {
            return values;
        }

        const addValues = (...items: any[]) => {
            for (const value of items) {
                if (Array.isArray(value)) {
                    addValues(...value);
                } else if (typeof value === 'object') {
                    addValues(...Object.values(value));
                } else {
                    values.push(value);
                }
            }
        };

        const { options } = this;
        addValues(...keys.map((key) => options[key as keyof typeof options]));

        return values;
    }

    getKeyAxis(_direction: ChartAxisDirection): string | undefined {
        return undefined;
    }

    getKeys(direction: ChartAxisDirection): string[] {
        return this.getPropertyValues(axisDirectionProperty(direction), this.propertyKeys);
    }

    getKeyProperties(direction: ChartAxisDirection): SeriesOptionKey<TOpts>[] {
        return this.propertyKeys[this.resolveKeyDirection(direction)] ?? [];
    }

    getNames(direction: ChartAxisDirection): (string | undefined)[] {
        return this.getPropertyValues(axisDirectionProperty(direction), this.propertyNames);
    }

    getFormatterContext(
        property: FormatterPropertyType
    ): Array<{ seriesId: string; key: string; name: string | undefined }> {
        const { id: seriesId } = this;
        const keys = this.getPropertyValues(property, this.propertyKeys);
        const names = this.getPropertyValues(property, this.propertyNames);
        const out: Array<{ seriesId: string; key: string; name: string | undefined }> = [];
        for (let idx = 0; idx < keys.length; idx++) {
            out.push({ seriesId, key: keys[idx], name: names[idx] });
        }
        return out;
    }

    public resolveKeyDirection(direction: ChartAxisDirection): ChartAxisDirection {
        return direction;
    }

    // The union of the series domain ('community') and series-option domains ('enterprise').
    getDomain(direction: ChartAxisDirection): DomainWithMetadata<any> {
        const seriesDomain = this.getSeriesDomain(direction);
        const moduleDomains: any[] = this.moduleMap.mapModules((module) => module.getDomain(direction)).flat();

        if (moduleDomains.length === 0) {
            // No module domains - preserve metadata from series domain
            return seriesDomain;
        }

        // When merging with module domains, metadata is invalidated
        return { domain: seriesDomain.domain.concat(moduleDomains) };
    }

    getRange(direction: ChartAxisDirection, visibleRange: [number, number]): [number, number] | [] {
        return this.getSeriesRange(direction, visibleRange);
    }

    getMinimumRangeSeries(_range: number[]) {
        // Not implemented here.
    }

    getMinimumRangeChart(_ranges: number[]): number {
        return 0;
    }

    /** The chart's data set when this series needs more than a flat one. */
    createChartDataSet(
        _data: unknown[],
        _dataIdKey: string | undefined,
        _suppressFieldDotNotation: boolean
    ): DataSet | undefined {
        return undefined;
    }

    /** The chart's accessible name when this series type announces it differently from its chart. */
    getChartAriaLabel(_caption: string, _series: readonly UnknownSeries[]): string | undefined {
        return undefined;
    }

    getZoomRangeFittingItems(
        _xVisibleRange: [number, number],
        _yVisibleRange: [number, number] | undefined,
        _minVisibleItems: number
    ): { x: [number, number]; y: [number, number] | undefined } | undefined {
        return undefined;
    }

    getVisibleItems(
        _xVisibleRange: [number, number],
        _yVisibleRange: [number, number] | undefined,
        _minVisibleItems: number
    ): number {
        return Infinity;
    }

    abstract dataCount(): number;

    // Get the 'community' domain (excluding any additional data from series-option modules).
    // Returns DomainWithMetadata which may include sort metadata for optimization.
    abstract getSeriesDomain(direction: ChartAxisDirection): DomainWithMetadata<any>;

    // Needed for auto-scaling zoom
    abstract getSeriesRange(direction: ChartAxisDirection, visibleRange: [number, number]): [number, number] | [];

    // Fetch required values from the `chart.data` or `series.data` objects and process them.
    abstract processData(dataController: DataController): Promise<void> | void;

    // Using processed data, create data that backs visible nodes.
    abstract createNodeData(): TContext | undefined;

    abstract findNodeDatum(itemIdOrIndex: AgActiveItemState['itemId']): SeriesNodeDatum | undefined;

    toCanvasFromMidPoint(nodeDatum: { midPoint?: Point }): CanvasPoint {
        const { x = 0, y = 0 } = nodeDatum.midPoint ?? {};
        return Transformable.toCanvasPoint(this.contentGroup, x, y);
    }

    // Indicate that something external changed and we should recalculate nodeData.
    markNodeDataDirty() {
        this.nodeDataRefresh = true;
        this._pickNodeCache.clear();
        this.visibleMaybeChanged();
    }

    // TODO: is there a better way to pass width through here?
    private getSeriesWidth(): number | undefined {
        const { options } = this;
        const width: unknown = 'width' in options ? options.width : undefined;
        return typeof width === 'number' ? width : undefined;
    }

    private visibleMaybeChanged() {
        const { internalId, seriesGrouping, type, visible } = this;

        this.ctx.seriesStateManager.updateSeries({
            internalId,
            type,
            visible,
            seriesGrouping,
            width: this.getSeriesWidth(),
        });
    }

    // Produce data joins and update selection's nodes using node data.
    abstract update(opts: { seriesRect?: BBox }): Promise<void> | void;

    public getOpacity(): number {
        const defaultOpacity = 1;

        if (this.options.highlight == null) {
            return defaultOpacity;
        }

        return this.getSelectionStyle()?.opacity ?? this.getHighlightStyle().opacity ?? defaultOpacity;
    }

    public getHighlightState(
        highlightedDatum: HighlightNodeDatum | undefined,
        isHighlight?: boolean,
        datumIndex?: DatumIndex,
        legendItemValues?: string[]
    ): HighlightState {
        if (!this.isHighlightEnabled()) {
            return HighlightState.None;
        }

        if (isHighlight) {
            return HighlightState.Item;
        }

        if (highlightedDatum?.series == null) {
            return HighlightState.None;
        }

        if (highlightedDatum.series.isHighlightEnabled() === false) {
            return HighlightState.None;
        }

        if (this.isSeriesHighlighted(highlightedDatum, legendItemValues)) {
            const itemHighlighted = this.isItemHighlighted(highlightedDatum, datumIndex);
            if (itemHighlighted == null) {
                return HighlightState.Series;
            }
            return HighlightState.OtherItem;
        }

        if (datumIndex != null && this.getSharedCategoryMatch(highlightedDatum) === datumIndex) {
            // `highlight.mode: 'shared'`: an item sharing the hovered item's category is lit exactly like
            // the hovered one. Its in-place node carries the style — only the hovered node gets an overlay.
            return HighlightState.Item;
        }

        return HighlightState.OtherSeries;
    }

    /**
     * In `highlight.mode: 'shared'`, the index of this series' item sharing the highlighted datum's category.
     * `undefined` when there is none, for series-level highlights, and for the hovered series itself.
     */
    private getSharedCategoryMatch(highlightedDatum: HighlightNodeDatum | undefined): DatumIndex | undefined {
        if (highlightedDatum?.series == null || !this.isDatumHighlight(highlightedDatum)) return;
        // The hovered series is styled as in `'single'` mode, so a match of its own would only repaint it.
        if (highlightedDatum.series === this) return;
        if (this.getChartHighlightOptions()?.mode !== 'shared') return;

        return this.ctx.chartService.getSharedHighlightMatch?.(
            highlightedDatum.series,
            highlightedDatum.datumIndex,
            this
        );
    }

    public getDataSelectionState(datumIndex: DatumIndex | undefined): SelectionState | undefined {
        const service = this.ctx.dataSelectionService;
        if (this.resolvingAtRest) return service?.getRestingSelectionState(this);
        return service?.getDataSelectionState(this, datumIndex);
    }

    public getDataCandidacyState(datumIndex: DatumIndex | undefined): SelectionState | undefined {
        if (this.resolvingAtRest) return undefined;
        return this.ctx.dataSelectionService?.getDataCandidateState(this, datumIndex);
    }

    /** The shared states a style view styles an item in. */
    public itemStates<TState extends number = HighlightState>(
        highlightState: TState,
        selectionState: SelectionState | undefined,
        candidateState: SelectionState | undefined
    ): ItemStates<TState> {
        return itemStates(highlightState, selectionState, candidateState);
    }

    /**
     * As {@link itemStates}, looking up the states of a caller that does not know them all. Without a `datumIndex` the
     * style is outside the series' items, so the series `styler` does not apply; without a `highlightState`, the series'
     * own style and `styler` are in none, so a caller such as a tooltip adds no styler call of its own.
     */
    public lookUpItemStates(
        datumIndex: DatumIndex | undefined,
        isHighlight: boolean,
        highlightState?: HighlightState,
        selectionState?: SelectionState,
        candidateState?: SelectionState
    ): ItemStates {
        if (datumIndex !== undefined && highlightState !== undefined) {
            return itemStates(highlightState, selectionState, candidateState);
        }
        const ownNone = highlightState === undefined;
        highlightState ??= this.getHighlightState(
            this.ctx.highlightManager?.getActiveHighlight(),
            isHighlight,
            datumIndex
        );
        selectionState ??= this.getDataSelectionState(datumIndex);
        candidateState ??= this.getDataCandidacyState(datumIndex);
        return itemStates(highlightState, selectionState, candidateState, datumIndex !== undefined, ownNone);
    }

    /**
     * Per-series aggregation-aware bucket lookup. Optional — populated
     * lazily for aggregating series only. Owns both the per-bucket SELECTED
     * roll-up and the bucket→datum-range mapping used by the data-selection
     * drag handler. `DataModelSeries.getDataSelectionState` consults this
     * for marker styling; `data-selection-change` and aggregation rebuilds
     * keep the roll-up in sync.
     */
    protected bucketLookup?: BucketLookupFeature;

    /**
     * Construct the series-specific {@link BucketLookupFeature}. Default
     * `undefined` for non-aggregating series. Aggregating series override to
     * return either {@link BucketLookupManager} (single `indexData`) or
     * {@link SplitBucketLookupManager} (split positive/negative).
     */
    protected createBucketLookupFeature(): BucketLookupFeature | undefined {
        return undefined;
    }

    /**
     * Lazy-init `bucketLookup` on first access. The just-created feature is
     * refreshed once so it reflects the current selection bitset and
     * aggregation filters — without this any `filtersChanged` events emitted
     * before the lazy-init would have been missed.
     */
    public ensureBucketLookupFeature(): BucketLookupFeature | undefined {
        if (this.bucketLookup === undefined) {
            const feature = this.createBucketLookupFeature();
            if (feature) {
                this.bucketLookup = feature;
                feature.refresh();
            }
        }
        return this.bucketLookup;
    }

    public getHighlightStateString(
        datum: HighlightNodeDatum | undefined,
        isHighlight?: boolean,
        datumIndex?: DatumIndex,
        legendItemValues?: string[]
    ): PublicHighlightState {
        return toHighlightString(this.getHighlightState(datum, isHighlight, datumIndex, legendItemValues));
    }

    public getSelectionStateString(
        datumIndex: DatumIndex | undefined,
        selectionState?: SelectionState
    ): PublicSelectionState | undefined {
        selectionState ??= this.getDataSelectionState(datumIndex);
        if (selectionState === undefined) return undefined;
        return toSelectionString(selectionState);
    }

    public getCandidateStateString(
        datumIndex: DatumIndex | undefined,
        candidateState?: SelectionState
    ): PublicSelectionState | undefined {
        candidateState ??= this.getDataCandidacyState(datumIndex);
        if (candidateState === undefined) return undefined;
        return toSelectionString(candidateState);
    }

    public getCollapsedState(_itemId: string | number): boolean | undefined {
        return undefined;
    }

    protected onChangeHighlight(event: HighlightChangeEvent) {
        const previousHighlightedDatum = event.previousHighlight;
        const currentHighlightedDatum = event.currentHighlight;

        const currentHighlightState = this.getHighlightState(currentHighlightedDatum);
        const previousHighlightState = this.getHighlightState(previousHighlightedDatum);

        // Exact picks include the highlight layer's copy when it is drawn at a highlight `size`.
        const hasHighlightedItemSize = this.hasHighlightedItemSize();
        if (hasHighlightedItemSize) {
            this._pickNodeCache.clear();
        }

        // Force re-check of layer z-index
        this.setSeriesIndex(this.declarationOrder);

        // Check if there are any itemStylers that might need to react to highlight changes
        const hasItemStylers = this.hasItemStylers();

        // The in-place copies that cast the bucket or drop their glow change with the hovered item, or its shared category.
        const hasItemShadow = this.getItemShadowBucket() != null;
        const hoveredItemChanged =
            this.getRedrawnDatumIndex(previousHighlightedDatum) !== this.getRedrawnDatumIndex(currentHighlightedDatum);
        const hoveredCastSwapped = (this.hasGlowIn(HighlightState.OtherItem) || hasItemShadow) && hoveredItemChanged;
        const sharedMatchChanged =
            this.getSharedCategoryMatch(currentHighlightedDatum) !==
            this.getSharedCategoryMatch(previousHighlightedDatum);
        const sharedCastSwapped = (this.hasGlowIn(HighlightState.Item) || hasItemShadow) && sharedMatchChanged;
        const castSwapped = hoveredCastSwapped || sharedCastSwapped;

        // Datum-level and series-level highlights both report HighlightState.Series here, yet dim
        // the series' other items differently, so a transition between them still needs a redraw.
        const datumLevelnessChanged =
            currentHighlightState === HighlightState.Series &&
            this.isDatumHighlight(currentHighlightedDatum) !== this.isDatumHighlight(previousHighlightedDatum);

        // A move between two categories of this series leaves the coarse state equal but the lit item moved.
        const stateUnchanged =
            currentHighlightState === previousHighlightState && !datumLevelnessChanged && !sharedMatchChanged;

        // A bucket shadow is cast by more than the hovered item, so it redraws them all.
        const redrawsHoveredOnly =
            hoveredCastSwapped && !sharedCastSwapped && !hasItemShadow && this.redrawsHighlightedItemsOnly();
        // The hovered item's in-place copy is hidden under a smaller highlight-layer copy: see `getInPlaceHide`.
        const swapsHiddenInPlace =
            (hasHighlightedItemSize || this.hidesHoveredInPlaceCopy()) &&
            hoveredItemChanged &&
            this.redrawsHighlightedItemsOnly();

        const { highlight } = this.options;

        this.hasChangesOnHighlight =
            hasItemStylers ||
            (castSwapped && !redrawsHoveredOnly) ||
            (!stateUnchanged &&
                !this.drawsSameWhenEnteredOrLeft(previousHighlightState, currentHighlightState) &&
                (this.hasSeriesGlow() ||
                    hasStateStyle(highlight?.highlightedSeries) ||
                    hasStateStyle(highlight?.unhighlightedItem) ||
                    hasStateStyle(highlight?.unhighlightedSeries)));

        if (this.hasChangesOnHighlight) {
            this.highlightRedraw = true;
        } else if ((redrawsHoveredOnly || swapsHiddenInPlace) && this.highlightRedraw !== true) {
            const indices = this.highlightRedraw instanceof Set ? this.highlightRedraw : new Set<DatumIndex>();
            this.addHighlightedIndices(indices, previousHighlightedDatum);
            this.addHighlightedIndices(indices, currentHighlightedDatum);
            this.highlightRedraw = indices;
        }
    }

    /** Whether the hovered item's in-place copy is hidden under its highlight-layer copy, so a hover move redraws both. */
    protected hidesHoveredInPlaceCopy(): boolean {
        return false;
    }

    /** The opacity an item draws at where no state sets one; `undefined` where that varies, so `opacity: 1` is a change. */
    protected getUnsetHighlightOpacity(): number | undefined {
        return undefined;
    }

    /**
     * Whether a hover entering or leaving this series (`None` against `OtherSeries`) changes nothing it draws, its glow
     * included. Fail safe: anything not proven the same draws differently.
     */
    private drawsSameWhenEnteredOrLeft(previous: HighlightState, current: HighlightState): boolean {
        const isUnlit = (state: HighlightState) =>
            state === HighlightState.None || state === HighlightState.OtherSeries;
        if (!isUnlit(previous) || !isUnlit(current)) return false;
        if (this.hasItemStylers() || this.getItemShadowBucket() != null) return false;
        if (this.getChartHighlightOptions()?.mode === 'shared') return false;

        const bucket: object | undefined = this.options.highlight?.unhighlightedSeries;
        const unsetOpacity = this.getUnsetHighlightOpacity();
        for (const key in bucket) {
            if (key === 'glow') continue;
            if (
                key === 'opacity' &&
                unsetOpacity != null &&
                (bucket as { opacity?: number }).opacity === unsetOpacity
            ) {
                continue;
            }
            return false;
        }

        // Casts that match share one object.
        return this.getSeriesGlows().every(
            (seriesGlow) =>
                this.getCascadedGlow(seriesGlow, HighlightState.None) ===
                this.getCascadedGlow(seriesGlow, HighlightState.OtherSeries)
        );
    }

    /** What the next update redraws in place: every item (`true`), or only the items at these indices. */
    protected highlightRedraw?: true | Set<DatumIndex>;

    /** Whether the series can redraw only some of its items in place, which a series that redraws all of them cannot. */
    protected redrawsHighlightedItemsOnly(): boolean {
        return false;
    }

    private addHighlightedIndices(indices: Set<DatumIndex>, highlightedDatum: HighlightNodeDatum | undefined) {
        if (highlightedDatum?.series !== this || !this.isDatumHighlight(highlightedDatum)) return;
        indices.add(highlightedDatum.datumIndex);
        const redrawnIndex = this.getRedrawnDatumIndex(highlightedDatum);
        if (redrawnIndex != null) indices.add(redrawnIndex);
    }

    /** Whether the series is drawn over the others with no highlight, which only a data selection does. */
    public raisedAtRest() {
        return this.hasDataSelection();
    }

    public bringToFront() {
        if (this.raisedAtRest()) return true;
        const { highlight } = this.options;
        if (highlight?.enabled === false || highlight?.bringToFront === false) return false;
        return this.isSeriesHighlighted(this.ctx.highlightManager.getActiveHighlight());
    }

    public isSeriesHighlighted(highlightedDatum: HighlightNodeDatum | undefined, _legendItemValues?: string[]) {
        if (!this.isHighlightEnabled()) {
            return false;
        }

        return highlightedDatum?.series === this;
    }

    /** The `glow` options of each part of the series that can glow, which a highlight state's `glow` is merged over. */
    protected getSeriesGlows(): ReadonlyArray<DeepPartial<AgGlowOptions> | undefined> {
        // The series-level `glow` of a series that has one; a series whose `glow` lives elsewhere overrides this.
        return [(this.options as { glow?: DeepPartial<AgGlowOptions> }).glow];
    }

    /**
     * What a highlight state casts in the glow slot of an item, by the series-level `glow` that its buckets are merged
     * over, which `applyOptions` drops. A cascade is `null` once it resolves to no glow.
     */
    private glowCascades?: Array<{
        source: DeepPartial<AgGlowOptions> | undefined;
        byState: Array<NormalisedDropShadowOptions | null | undefined>;
        /** The merged `glow` that `byState` casts, which an item styler is given; `null` once it casts none. */
        optionsByState: Array<DeepPartial<AgGlowOptions> | null | undefined>;
    }>;

    /**
     * The glow of a highlight state, as the shadow its slot casts: the first of the state's buckets that sets a field
     * (see `getHighlightStyleOptionKeys`), then `seriesGlow`, field by field.
     */
    protected getCascadedGlow(
        seriesGlow: DeepPartial<AgGlowOptions> | undefined,
        highlightState: HighlightState
    ): NormalisedDropShadowOptions | undefined {
        const cascade = this.resolveGlowCascade(seriesGlow, highlightState);
        return cascade.byState[highlightState] ?? undefined;
    }

    /** The `glow` that `highlightState` casts without a styler, for an item styler's params: unset where it casts none. */
    public getStylerGlow(
        seriesGlow: DeepPartial<AgGlowOptions> | undefined,
        highlightState: HighlightState
    ): Readonly<AgGlowOptions> | undefined {
        const cascade = this.resolveGlowCascade(seriesGlow, highlightState);
        return cascade.optionsByState[highlightState] ?? undefined;
    }

    /** The `shadow` that `highlightState` casts without a styler, for an item styler's params: unset where it casts none. */
    public getStylerShadow(
        seriesShadow: NormalisedDropShadowOptions | undefined,
        highlightState: HighlightState
    ): StylerShadow | undefined {
        const bucket = highlightState === HighlightState.Item ? this.getItemShadowBucket() : null;
        const shadow =
            bucket != null && seriesShadow != null ? this.getCascadedShadow(seriesShadow, bucket) : seriesShadow;
        return this.toStylerShadow(shadow);
    }

    /** Memoises {@link toStylerShadow} by the shadow it was made from, so a styler is given one object per shadow. */
    private stylerShadows?: WeakMap<NormalisedDropShadowOptions, StylerShadow>;

    /**
     * The `shadow` for an item styler's params: unset where it casts none, and with no `_fillOpacitySet`, so that a
     * styler can return, or spread, what it was given. It is the shadow itself where it has none, and one cached copy of
     * it otherwise, so nothing is allocated per item.
     */
    protected toStylerShadow(shadow: NormalisedDropShadowOptions | undefined): StylerShadow | undefined {
        if (!shadow?.enabled) return undefined;
        if (!('_fillOpacitySet' in shadow)) return shadow;

        const cache = (this.stylerShadows ??= new WeakMap());
        let stylerShadow = cache.get(shadow);
        if (stylerShadow == null) {
            const { _fillOpacitySet: _stripped, ...rest } = shadow;
            stylerShadow = rest;
            cache.set(shadow, stylerShadow);
        }
        return stylerShadow;
    }

    /**
     * The glow that the hovered item of a part casts unless its own `glow` or the highlight sets otherwise. A series
     * with a `glow` on several parts has no one theme default for them, so the theme lists one per part.
     */
    private getHoverGlowDefault(seriesGlow: DeepPartial<AgGlowOptions> | undefined, highlightState: HighlightState) {
        if (highlightState !== HighlightState.Item || seriesGlow == null) return;
        const defaults = (
            this.options.highlight as { [HOVER_GLOW_PART_DEFAULTS]?: Record<string, boolean> } | undefined
        )?.[HOVER_GLOW_PART_DEFAULTS];
        return defaults?.[hoverGlowPartKey(this.getSeriesGlows().indexOf(seriesGlow))] === true
            ? HOVER_GLOW
            : undefined;
    }

    private resolveGlowCascade(seriesGlow: DeepPartial<AgGlowOptions> | undefined, highlightState: HighlightState) {
        const cascades = (this.glowCascades ??= []);
        let cascade: (typeof cascades)[number] | undefined;
        // An indexed loop, as this runs per datum and a callback would allocate a closure each time.
        for (let i = 0; i < cascades.length; i++) {
            if (cascades[i].source === seriesGlow) {
                cascade = cascades[i];
                break;
            }
        }
        if (cascade == null) {
            cascade = { source: seriesGlow, byState: [], optionsByState: [] };
            cascades.push(cascade);
        }
        if (cascade.byState[highlightState] === undefined) {
            const merged = mergeGlow(
                { glow: this.getHighlightGlow(highlightState) },
                this.getHoverGlowDefault(seriesGlow, highlightState),
                { glow: seriesGlow }
            );
            const cast = glowToShadow(merged) ?? null;
            // A state that casts what another does shares its object, so that an item moving between them is not made dirty.
            const glow =
                cascade.byState.find((other) => other != null && cast != null && isSameGlowCast(other, cast)) ?? cast;
            cascade.byState[highlightState] = glow;
            cascade.optionsByState[highlightState] = glow == null ? null : merged;
        }
        return cascade;
    }

    /** Whether any highlight state casts a glow, over any series-level `glow`; when none does, no glow is resolved per datum. */
    private anyGlow?: boolean;

    protected hasAnyGlow(): boolean {
        this.anyGlow ??= this.hasGlowIn(HighlightState.Item) || this.hasInPlaceGlow();
        return this.anyGlow;
    }

    /**
     * Whether a state that always casts in place has a glow: every state but `Item`. The highlight layer's copy of the hovered
     * item casts `Item`; only in `highlight.mode: 'shared'` do the matching items of other series cast it in place.
     */
    private inPlaceGlow?: boolean;

    protected hasInPlaceGlow(): boolean {
        this.inPlaceGlow ??=
            this.hasGlowIn(HighlightState.None) ||
            this.hasGlowIn(HighlightState.Series) ||
            this.hasGlowIn(HighlightState.OtherSeries) ||
            this.hasGlowIn(HighlightState.OtherItem);
        return this.inPlaceGlow;
    }

    private hasGlowIn(highlightState: HighlightState): boolean {
        return this.getSeriesGlows().some((seriesGlow) => this.getCascadedGlow(seriesGlow, highlightState) != null);
    }

    /** Whether the series-level `glow` of any part of the series is on, which every highlight state may change. */
    private anySeriesGlow?: boolean;

    private hasSeriesGlow(): boolean {
        this.anySeriesGlow ??= this.getSeriesGlows().some((seriesGlow) => seriesGlow?.enabled === true);
        return this.anySeriesGlow;
    }

    /** The `highlightedItem.shadow`, unset by default so that its presence says it changes the hovered item's shadow. */
    private itemShadowBucket?: HighlightedItemShadow | null;

    protected getItemShadowBucket(): HighlightedItemShadow | null {
        if (this.itemShadowBucket === undefined) {
            const highlight = this.options.highlight as { highlightedItem?: AgShadowHighlightStyleOptions } | undefined;
            this.itemShadowBucket = highlight?.highlightedItem?.shadow ?? null;
        }
        return this.itemShadowBucket;
    }

    /** The shadow that the hovered item casts, cached by the series-level `shadow` it is merged over. */
    private shadowCascades?: Array<{ source: NormalisedDropShadowOptions; shadow: NormalisedDropShadowOptions }>;

    /** A bucket `fill` with no `fillOpacity` is opaque, not the theme shadow's opacity. */
    private getCascadedShadow(
        seriesShadow: NormalisedDropShadowOptions,
        bucket: HighlightedItemShadow
    ): NormalisedDropShadowOptions {
        const cascades = (this.shadowCascades ??= []);
        for (let i = 0; i < cascades.length; i++) {
            if (cascades[i].source === seriesShadow) return cascades[i].shadow;
        }
        const shadow = mergeDefaults(shadowOverrides(bucket), seriesShadow) as NormalisedDropShadowOptions;
        cascades.push({ source: seriesShadow, shadow });
        return shadow;
    }

    /**
     * The state of an in-place item to pass to both `resolveItemShadow` and `resolveItemGlow`, so that it is resolved once per
     * datum. `undefined` where neither reads it, so that a series with no `highlightedItem.shadow` and no glow does no work.
     */
    protected getItemCastState(
        highlightedDatum: HighlightNodeDatum | undefined,
        isHighlight: boolean | undefined,
        datumIndex: DatumIndex | undefined,
        legendItemValues?: string[]
    ): HighlightState | undefined {
        if (isHighlight || highlightedDatum == null) return;
        if (this.getItemShadowBucket() == null && !this.hasAnyGlow()) return;
        return this.getHighlightState(highlightedDatum, false, datumIndex, legendItemValues);
    }

    /** The state of an in-place copy, or `HOVERED_IN_PLACE`: the hovered item's copy reads `OtherItem`. */
    private resolveInPlaceCopy(
        highlightedDatum: HighlightNodeDatum,
        datumIndex: DatumIndex | undefined,
        highlightState: HighlightState | undefined,
        legendItemValues: string[] | undefined
    ): HighlightState | typeof HOVERED_IN_PLACE {
        const state = highlightState ?? this.getHighlightState(highlightedDatum, false, datumIndex, legendItemValues);
        const isHovered =
            datumIndex != null &&
            state === HighlightState.OtherItem &&
            this.getRedrawnIndex(highlightedDatum) === datumIndex;
        return isHovered ? HOVERED_IN_PLACE : state;
    }

    /**
     * The `shadow` to cast in the shadow slot of one copy of an item. The in-place copies of the hovered item and of
     * `Item`-state items cast `highlightedItem.shadow`; the highlight layer's copy casts none of its own. An `itemShadow`,
     * what an item styler returned, is merged over that, field by field. The hovered item's in-place copy is styled in the
     * `OtherItem` state, so its `itemShadow` is the `Item` state's: see {@link isHoveredInPlace}.
     */
    protected resolveItemShadow(
        shadow: NormalisedDropShadowOptions | undefined,
        isHighlight: boolean | undefined,
        datumIndex?: DatumIndex,
        highlightState?: HighlightState,
        legendItemValues?: string[],
        itemShadow?: AgItemShadowStyle['shadow']
    ): NormalisedDropShadowOptions | undefined {
        if (isHighlight) return;

        const cascaded = this.resolveCascadedShadow(shadow, datumIndex, highlightState, legendItemValues);
        return itemShadow == null ? cascaded : this.mergeItemShadow(cascaded, itemShadow);
    }

    /** Whether this is the in-place copy of the hovered item, whose styler `shadow` is that of its `Item` state. */
    protected isHoveredInPlace(
        datumIndex: DatumIndex | undefined,
        highlightState?: HighlightState,
        legendItemValues?: string[]
    ): boolean {
        const highlightedDatum = this.ctx.highlightManager?.getActiveHighlight();
        if (datumIndex == null || highlightedDatum?.series !== this) return false;

        return (
            this.getRedrawnIndex(highlightedDatum) === datumIndex &&
            this.resolveInPlaceCopy(highlightedDatum, datumIndex, highlightState, legendItemValues) === HOVERED_IN_PLACE
        );
    }

    /**
     * The hovered item, read once per pass, where a highlight `size` or an item styler can size its highlight-layer copy.
     * A styler already redraws every in-place copy on a highlight change. The highlight pass also forgets its last copies.
     */
    protected getInPlaceHide(isHighlight: boolean): InPlaceHide | undefined {
        if (isHighlight) this.highlightCopies?.clear();
        const highlightedDatum = this.ctx.highlightManager?.getActiveHighlight();
        if (highlightedDatum?.series !== this || !this.isHighlightEnabled()) return;
        if (!this.hasHighlightedItemSize() && !this.hasItemStylers()) return;
        const datumIndex = this.getRedrawnIndex(highlightedDatum);
        return datumIndex == null ? undefined : { datumIndex };
    }

    /** Whether the highlight pass, which runs first, drew the copy at `point` smaller than its in-place copy's `size`. */
    protected isDrawnSmallerInHighlight(point: object, size: number): boolean {
        const copy = this.highlightCopies?.get(point);
        return copy != null && size > copy.size;
    }

    /** The highlight-layer copies of the last highlight pass, by the point that each shares with its in-place copy. */
    private highlightCopies?: Map<object, Marker>;

    /** The shadows that hidden in-place copies of the hovered item cast from their highlight-layer copies, by point. */
    private hiddenInPlaceShadows?: WeakMap<object, NormalisedDropShadowOptions>;

    /**
     * Gives the shadow of the hidden in-place copy at `point` to its highlight-layer copy, which may have been styled first,
     * and keeps it for later highlight passes; `undefined` takes it back.
     */
    protected moveShadowToHighlightCopy(point: object, shadow: NormalisedDropShadowOptions | undefined) {
        if (shadow == null) {
            if (this.hiddenInPlaceShadows?.delete(point) !== true) return;
        } else {
            this.hiddenInPlaceShadows ??= new WeakMap();
            this.hiddenInPlaceShadows.set(point, shadow);
        }
        const copy = this.highlightCopies?.get(point);
        if (copy != null) copy.fillShadow = shadow;
    }

    /** The shadow the highlight-layer copy at `point` casts for its hidden in-place copy, if any. */
    protected getHighlightCopyShadow(point: object, copy: Marker): NormalisedDropShadowOptions | undefined {
        this.highlightCopies ??= new Map();
        this.highlightCopies.set(point, copy);
        return this.hiddenInPlaceShadows?.get(point);
    }

    private resolveCascadedShadow(
        shadow: NormalisedDropShadowOptions | undefined,
        datumIndex: DatumIndex | undefined,
        highlightState: HighlightState | undefined,
        legendItemValues: string[] | undefined
    ): NormalisedDropShadowOptions | undefined {
        const bucket = this.getItemShadowBucket();
        if (bucket == null || shadow == null || datumIndex == null) return shadow;

        const highlightedDatum = this.ctx.highlightManager?.getActiveHighlight();
        if (highlightedDatum == null) return shadow;

        const copy = this.resolveInPlaceCopy(highlightedDatum, datumIndex, highlightState, legendItemValues);
        return copy === HOVERED_IN_PLACE || copy === HighlightState.Item
            ? this.getCascadedShadow(shadow, bucket)
            : shadow;
    }

    private itemCastInterns?: WeakMap<object, Array<Map<string, NormalisedDropShadowOptions | null>>>;
    private itemCastRecalls?: WeakMap<object, WeakMap<object, Array<NormalisedDropShadowOptions | null>>>;

    /** Drops the merges, which hold the objects of the options and of the data they were made from. */
    private clearItemCasts() {
        this.itemCastInterns = undefined;
        this.itemCastRecalls = undefined;
        this.itemCastValues = undefined;
    }

    /**
     * The distinct values of an item styler's `shadow` and `glow` merged since {@link clearItemCasts}, which
     * {@link MAX_ITEM_CASTS} caps. A value counts once, whatever highlight state or base it is merged in.
     */
    private itemCastValues?: Set<string>;

    private warnedItemCastCap = false;

    /**
     * The merge already made of `itemCast` over `base` at `index`: `undefined` if there is none, `null` if it cast
     * nothing. Callers look here before building the key or the merge, so that a recalled cast allocates nothing.
     */
    protected recallItemCast(
        base: object | undefined,
        itemCast: object,
        index: number
    ): NormalisedDropShadowOptions | null | undefined {
        return this.itemCastRecalls?.get(base ?? NO_ITEM_CAST_BASE)?.get(itemCast)?.[index];
    }

    /**
     * The merge of an item styler's `itemCast` over `base` that {@link recallItemCast} did not find, kept by `index`
     * so that the same cast object is not serialised again, and by `value` so that equal casts share one
     * merged object. Past {@link MAX_ITEM_CASTS} distinct `value`s, a new one casts `fallback`, what the item casts
     * without a styler.
     */
    protected mergeItemCast(
        base: object | undefined,
        itemCast: object,
        index: number,
        value: string,
        fallback: NormalisedDropShadowOptions | undefined,
        merge: () => NormalisedDropShadowOptions | undefined
    ): NormalisedDropShadowOptions | undefined {
        const baseKey = base ?? NO_ITEM_CAST_BASE;
        const interns = (this.itemCastInterns ??= new WeakMap());
        let byIndex = interns.get(baseKey);
        if (byIndex == null) {
            byIndex = [];
            interns.set(baseKey, byIndex);
        }
        const merged = (byIndex[index] ??= new Map());
        let cast = merged.get(value);
        if (cast === undefined) {
            const values = (this.itemCastValues ??= new Set());
            if (values.has(value) || values.size < MAX_ITEM_CASTS) {
                values.add(value);
                cast = merge() ?? null;
            } else {
                this.warnItemCastCap();
                cast = fallback ?? null;
            }
            merged.set(value, cast);
        }

        const recalls = (this.itemCastRecalls ??= new WeakMap());
        let byCast = recalls.get(baseKey);
        if (byCast == null) {
            byCast = new WeakMap();
            recalls.set(baseKey, byCast);
        }
        let recalledByIndex = byCast.get(itemCast);
        if (recalledByIndex == null) {
            recalledByIndex = [];
            byCast.set(itemCast, recalledByIndex);
        }
        recalledByIndex[index] = cast;
        return cast ?? undefined;
    }

    private warnItemCastCap() {
        if (this.warnedItemCastCap) return;
        this.warnedItemCastCap = true;
        this.ctx.logger.warnOnce(
            `series '${this.id}' has more than ${MAX_ITEM_CASTS} distinct item styler shadow or glow values; ` +
                `the others use the shadow or glow that the series would cast without a styler.`
        );
    }

    /**
     * A styler's `shadow` over `cascaded`, over the series' and theme's `shadow`; a `fill` alone is opaque. A `fillOpacity`
     * equal to that of the `cascaded` shadow it was given keeps the flag of `cascaded`; any other casts at its own alpha.
     */
    protected mergeItemShadow(
        cascaded: NormalisedDropShadowOptions | undefined,
        itemShadow: NonNullable<AgItemShadowStyle['shadow']>
    ): NormalisedDropShadowOptions | undefined {
        const recalled = this.recallItemCast(cascaded, itemShadow, ITEM_SHADOW_INDEX);
        if (recalled !== undefined) return recalled ?? undefined;

        return this.mergeItemCast(
            cascaded,
            itemShadow,
            ITEM_SHADOW_INDEX,
            `s${JSON.stringify(itemShadow)}`,
            cascaded,
            () => {
                const overrides = shadowOverrides(itemShadow, cascaded);
                const merged = mergeDefaults(
                    overrides,
                    cascaded,
                    getItemCastBase(itemShadow)
                ) as NormalisedDropShadowOptions;
                return merged.enabled ? merged : undefined;
            }
        );
    }

    /**
     * A styler's `glow` over `under`, the glows of the highlight state and the series, over the theme's, which is fixed.
     * Call it only once {@link recallItemCast} has missed, as `under` is built for each call.
     */
    protected mergeItemGlow(
        base: object | undefined,
        index: number,
        itemGlow: AgGlowOptions,
        fallback: NormalisedDropShadowOptions | undefined,
        under: () => Array<DeepPartial<AgGlowOptions> | undefined>
    ): NormalisedDropShadowOptions | undefined {
        return this.mergeItemCast(base, itemGlow, index, `g${JSON.stringify(itemGlow)}`, fallback, () => {
            return glowToShadow(
                mergeGlow({ glow: { enabled: true, ...itemGlow } }, ...under().map((glow) => ({ glow })), {
                    glow: GLOW_THEME_DEFAULTS,
                })
            );
        });
    }

    /**
     * The glow one copy of an item casts: its highlight state's `glow` over `seriesGlow`. The in-place copy of the hovered
     * item casts none: the highlight copy casts it, above the overlay, and cuts its footprint out of every glow.
     */
    protected resolveItemGlow(
        seriesGlow: DeepPartial<AgGlowOptions> | undefined,
        isHighlight: boolean | undefined,
        datumIndex?: DatumIndex,
        highlightState?: HighlightState,
        legendItemValues?: string[],
        itemGlow?: AgGlowOptions
    ): NormalisedDropShadowOptions | undefined {
        if (itemGlow == null && !this.hasAnyGlow()) return;

        if (isHighlight) {
            return this.castGlow(seriesGlow, HighlightState.Item, itemGlow);
        }

        const highlightedDatum = this.ctx.highlightManager?.getActiveHighlight();
        if (highlightedDatum == null) return this.castGlow(seriesGlow, HighlightState.None, itemGlow);

        const copy = this.resolveInPlaceCopy(highlightedDatum, datumIndex, highlightState, legendItemValues);
        return copy === HOVERED_IN_PLACE ? undefined : this.castGlow(seriesGlow, copy, itemGlow);
    }

    private castGlow(
        seriesGlow: DeepPartial<AgGlowOptions> | undefined,
        highlightState: HighlightState,
        itemGlow: AgGlowOptions | undefined
    ): NormalisedDropShadowOptions | undefined {
        if (itemGlow == null) return this.getCascadedGlow(seriesGlow, highlightState);

        const index = ITEM_GLOW_INDEX + highlightState;
        const recalled = this.recallItemCast(seriesGlow, itemGlow, index);
        if (recalled !== undefined) return recalled ?? undefined;

        return this.mergeItemGlow(seriesGlow, index, itemGlow, this.getCascadedGlow(seriesGlow, highlightState), () => [
            this.getHighlightGlow(highlightState),
            seriesGlow,
        ]);
    }

    /** The redrawn index of the active highlight, read once per highlight rather than per datum. */
    private redrawnPass?: { highlightedDatum: HighlightNodeDatum; redrawnIndex: DatumIndex | undefined };

    /** For a series whose `getRedrawnDatumIndex` reads state that changes between updates, such as its data. */
    protected resetRedrawnIndex() {
        this.redrawnPass = undefined;
    }

    private getRedrawnIndex(highlightedDatum: HighlightNodeDatum): DatumIndex | undefined {
        if (this.redrawnPass?.highlightedDatum !== highlightedDatum) {
            this.redrawnPass = { highlightedDatum, redrawnIndex: this.getRedrawnDatumIndex(highlightedDatum) };
        }
        return this.redrawnPass.redrawnIndex;
    }

    /**
     * The index of the item this series' highlight layer redraws over its in-place copy, if `highlightedDatum` is one.
     * A series that draws no highlight copy for an item it reports as highlighted overrides this, as the in-place copy
     * of that item must keep casting its shadow.
     */
    protected getRedrawnDatumIndex(highlightedDatum: HighlightNodeDatum | undefined): DatumIndex | undefined {
        if (highlightedDatum?.series !== this || !this.isDatumHighlight(highlightedDatum)) return;
        return highlightedDatum.datumIndex;
    }

    protected isItemHighlighted(highlightedDatum?: HighlightNodeDatum, datumIndex?: DatumIndex) {
        // If this function is being invoked, we have already determined that the series is highlighted.
        if (highlightedDatum == null || Number.isNaN(highlightedDatum.datumIndex) || datumIndex == null) return;
        return highlightedDatum.datumIndex === datumIndex;
    }

    protected isDatumHighlight(highlightedDatum: HighlightNodeDatum | undefined): boolean {
        return isDatumHighlight(highlightedDatum);
    }

    private hasDataSelection(): boolean {
        const count: number = this.ctx.dataSelectionService?.getDataSetSelection(this)?.getSelectedCount() ?? 0;
        return count > 0;
    }

    public getHighlightStyle(
        isHighlight?: boolean,
        datumIndex?: DatumIndex,
        highlightState?: HighlightState,
        legendItemValues?: string[]
    ) {
        // Caller-provided highlightState skips the highlightManager + getHighlightState resolution.
        if (highlightState === undefined) {
            const highlightedDatum = this.ctx.highlightManager?.getActiveHighlight();
            highlightState = this.getHighlightState(highlightedDatum, isHighlight, datumIndex, legendItemValues);
        }
        // OPTIMIZATION: callers style every datum, and the merged style of a state only changes with the options.
        const cache = (this.highlightStyleByState ??= []);
        cache[highlightState] ??= this.resolveHighlightStyle(highlightState);
        return cache[highlightState] as ReturnType<typeof this.resolveHighlightStyle>;
    }

    /** The `glow` of a highlight state, which {@link getHighlightStyle} leaves out, through the same cascade. */
    public getHighlightGlow(highlightState: HighlightState) {
        return getHighlightGlow(this.options.highlight, highlightState);
    }

    private resolveHighlightStyle(highlightState: HighlightState) {
        return getHighlightStyle(this.options.highlight, highlightState);
    }

    /** The merged highlight style of each state, which `applyOptions` drops. Callers must not modify it. */
    private highlightStyleByState?: object[];

    public getSelectionStyle(
        datumIndex?: DatumIndex,
        selectionState?: SelectionState,
        candidateState?: SelectionState
    ) {
        candidateState ??= this.getDataCandidacyState(datumIndex);
        selectionState ??= this.getDataSelectionState(datumIndex);
        const staged = stagedSelectionState(selectionState, candidateState);
        if (staged === undefined) return undefined;
        return getSelectionStyle(this.options.selection, staged);
    }

    protected resolveMarkerDrawingModeForState(
        drawingMode: AgDrawingMode,
        style?: NormalisedSeriesMarkerStyle
    ): AgDrawingMode {
        return resolveMarkerDrawingMode(drawingMode, style);
    }

    protected abstract hasItemStylers(): boolean;
    public filterItemStylerFillParams(fill: NormalisedColorType | undefined): NormalisedColorType | undefined {
        if (isGradientFill(fill)) {
            return without(fill, ['bounds', 'colorSpace', 'gradient', 'reverse']);
        } else if (isPatternFill(fill)) {
            return without(fill, ['padding']);
        }
        return fill;
    }

    protected getModuleTooltipParams() {
        return this.moduleMap
            .mapModules((module) => module.getTooltipParams())
            .reduce((total, current) => Object.assign(total, current), {});
    }

    // @todo(AG-7126) - removeThisDatum
    abstract getTooltipContent(datumIndex: DatumIndex, removeThisDatum: TDatum | undefined): TooltipContent | undefined;

    getDatumAriaMeta(_seriesDatum: TDatum, _description: string): ISeriesAriaMeta | undefined {
        // Override point for subclasses
        return undefined;
    }

    /** Whether the series currently has drawn node shapes for `EXACT_SHAPE_MATCH` to resolve against. */
    protected hasPickableNodeShapes(): boolean {
        return true;
    }

    /** The canvas-space band the series is clipped to; it takes no interactions outside it. */
    interactionBand: BBox | undefined = undefined;

    /** Every group the series draws into. */
    getRenderGroups(): Group[] {
        return [this.contentGroup, this.highlightGroup, this.labelGroup, this.annotationGroup];
    }

    private isInInteractionBand({ x, y }: Point) {
        const { interactionBand } = this;
        if (interactionBand == null) return true;
        // Points arrive relative to the series area.
        const rect = this.chart?.seriesRect;
        return interactionBand.containsPoint(x + (rect?.x ?? 0), y + (rect?.y ?? 0));
    }

    protected _pickNodeCache = new LRUCache<PickResult | undefined>(5);
    pickNodes(point: Point, intent: SeriesNodePickIntent, exactMatchOnly = false): PickResult | undefined {
        const { pickModes, pickModeAxis, visible, contentGroup } = this;

        if (!visible || !contentGroup.visible) return;
        if (!this.isInInteractionBand(point)) return;
        if (intent !== 'event' && intent !== 'context-menu' && !this.isHoverable()) return;

        // Mini-charts render markerless by construction, so they keep the plain 'exact' semantics.
        const hasPickableNodeShapes = this.chart?.isMiniChart === true || this.hasPickableNodeShapes();

        let maxDistance = Infinity;
        if (intent === 'tooltip' || intent === 'highlight-tooltip') {
            const range = this.options.tooltip?.range;
            maxDistance = typeof range === 'number' ? range : Infinity;
            exactMatchOnly ||= range === 'exact';
        } else if (intent === 'event' || intent === 'context-menu') {
            const { nodeClickRange = 'exact' } = this.options;
            maxDistance = typeof nodeClickRange === 'number' ? nodeClickRange : Infinity;
            if (nodeClickRange === 'exact' && !hasPickableNodeShapes) {
                maxDistance = MARKERLESS_NODE_PICK_RANGE;
            } else {
                exactMatchOnly ||= nodeClickRange === 'exact';
            }
        }

        const selectedPickModes = pickModes.filter(
            (m) => !exactMatchOnly || m === SeriesNodePickMode.EXACT_SHAPE_MATCH
        );

        const { x, y } = point;
        const pickOutsideMinorAxis = intent === 'magnet';
        const key = JSON.stringify({ x, y, maxDistance, selectedPickModes, pickOutsideMinorAxis });
        if (this._pickNodeCache.has(key)) {
            return this._pickNodeCache.get(key);
        }

        for (const pickMode of selectedPickModes) {
            let picks: SeriesNodePickMatch[] | undefined;

            switch (pickMode) {
                case SeriesNodePickMode.EXACT_SHAPE_MATCH: {
                    const exact = this.pickNodesExactShape(point);
                    if (exact.length !== 0) picks = exact;
                    break;
                }

                case SeriesNodePickMode.NEAREST_NODE: {
                    const closest = this.pickNodeClosestDatum(point);
                    const exact = closest?.distance === 0 ? this.pickNodesExactShape(point) : undefined;
                    if (exact != null && exact.length !== 0) {
                        picks = exact;
                    } else if (closest) {
                        picks = [closest];
                    }
                    break;
                }

                case SeriesNodePickMode.AXIS_ALIGNED: {
                    const closest =
                        pickModeAxis == null
                            ? undefined
                            : this.pickNodeMainAxisFirst(point, pickModeAxis === 'main-category', pickOutsideMinorAxis);
                    if (closest != null) picks = [closest];
                    break;
                }
            }

            if (picks && picks[0].distance <= maxDistance) {
                return this._pickNodeCache.set(key, { pickMode, picks });
            }
        }

        return this._pickNodeCache.set(key, undefined);
    }

    protected pickNodesExactShape(point: Point): SeriesNodePickMatch[] {
        const picks: SeriesNodePickMatch[] = [];
        for (const node of this.contentGroup.pickNodes(point.x, point.y)) {
            const datum = node.unsafeClosestDatum();
            if (typeof datum === 'object' && datum != null && datum.missing !== true) {
                picks.push({ datum, distance: 0, target: node });
            }
        }
        // A highlight `size` can draw the hovered marker larger than its copy in `contentGroup`, so the
        // highlight layer's copy is hit tested too, or the outer part of the visible marker would not pick.
        if (this.hasHighlightedItemSize()) {
            for (const node of this.highlightGroup.pickNodes(point.x, point.y)) {
                const datum = node.unsafeClosestDatum();
                if (
                    typeof datum === 'object' &&
                    datum != null &&
                    datum.missing !== true &&
                    !picks.some((pick) => pick.datum === datum)
                ) {
                    picks.push({ datum, distance: 0, target: node });
                }
            }
        }
        return picks;
    }

    /** Whether the highlighted item is drawn at a highlight `size`, which only marker-based series accept. */
    private hasHighlightedItemSize(): boolean {
        const { size } = this.getHighlightStyle(true, undefined, HighlightState.Item) as { size?: number };
        return size != null;
    }

    /**
     * Whether state can resize or reshape the markers drawn in place after node data was built: a styler, selection
     * or a highlight `size`. The hovered item's `size` sizes only its highlight-layer copy, bar a `'shared'` match.
     */
    protected restylesMarkers(): boolean {
        if (this.hasItemStylers()) return true;
        if (!this.isHighlightEnabled()) return false;
        const shared = this.getChartHighlightOptions()?.mode === 'shared';
        for (const state of highlightStates) {
            if (state === HighlightState.Item && !shared) continue;
            const { size } = this.getHighlightStyle(false, undefined, state) as { size?: number };
            if (size != null) return true;
        }
        return false;
    }

    /** A view of the styles of this series, or of the part of its options at `spec.path`. */
    createSeriesStyleView<TStyle extends PlainObject, TState extends number = HighlightState>(
        spec: SeriesStyleViewSpec<StyleViewSource<TStyle, TState>>
    ): StyleView<TStyle, TState> {
        return this.ctx.optionsGraphService.styleView(this.styleViewSource<StyleViewSource<TStyle, TState>>(spec));
    }

    /** A {@link createSeriesStyleView} of a marker style. */
    createSeriesMarkerView(spec: SeriesStyleViewSpec<MarkerStyleViewSource>): StyleView<MarkerLayerStyle> {
        return this.ctx.optionsGraphService.markerStyleView(this.styleViewSource<MarkerStyleViewSource>(spec));
    }

    private styleViewSource<TSource extends object>(spec: SeriesStyleViewSpec<TSource>): TSource {
        const series = this;
        const path = [...(spec.path ?? [])];
        let seriesPath: string[] | undefined;
        let optionsPath: string[] = [];
        const supplied: { [K in SeriesSuppliedSourceKey]: PropertyDescriptor } = {
            // Read on every state lookup, so whether the spec has its own is decided once.
            options: { get: 'options' in spec ? () => spec.options : () => series.options },
            styleOptions: {
                get: () => spec.styleOptions ?? (path.length === 0 ? undefined : getPath(series.options, path)),
            },
            optionsPath: {
                get: () => {
                    if (seriesPath !== series.optionsPath) {
                        seriesPath = series.optionsPath;
                        optionsPath = [...seriesPath, ...path];
                    }
                    return optionsPath;
                },
            },
            series: { value: series },
        };
        // The spec is the prototype, so a getter on it, such as one reading options set after construction, stays live.
        return Object.create(spec, supplied);
    }

    /** Each item's resting style, which alone places its in-item label; empty unless an item styler restyles items. */
    protected readonly restingStyles = new RestingItemStyles<TDatum, RestingItemStyle>(
        () => (this.hasItemLabels() || this.hasLabelMarkers()) && this.hasItemStylers(),
        () => this.restingStyleResolver(),
        (item) => this.restingStyleKey(item)
    );

    /** Tells apart the items drawn for one datum in {@link restingStyles}. */
    protected restingStyleKey(item: TDatum): number {
        return item.datumIndex;
    }

    /** Whether a pass draws every item at rest, so it can reuse the {@link restingStyles} its labels were placed from. */
    protected drawsAtRest(isHighlight: boolean): boolean {
        return !isHighlight && this.restingStyles.enabled && this.isDrawnAtRest();
    }

    private restingStyleResolver(): ItemStyleResolver<TDatum> {
        const resolve = this.itemStyleResolver();
        const series = this;
        return function resolveAtRest(item) {
            return series.resolvedAtRest(resolve, item);
        };
    }

    /** `resolve(arg)` with every state lookup answering the resting state. */
    protected resolvedAtRest<A, T>(resolve: (arg: A) => T, arg: A): T {
        // Unless drawn at rest now, the styler calls stay out of the datum callback cache, which holds the current state's.
        if (this.isDrawnAtRest()) return resolve(arg);
        this.resolvingAtRest = true;
        try {
            return resolve(arg);
        } finally {
            this.resolvingAtRest = false;
        }
    }

    /** Whether styles now resolve for the resting state rather than the current one. */
    protected isResolvingAtRest(): boolean {
        return this.resolvingAtRest;
    }

    /** Whether nothing is highlighted, selected or being selected, so the current state is the resting one. */
    private isDrawnAtRest(): boolean {
        if (this.ctx.highlightManager?.getActiveHighlight() != null) return false;
        const selection = this.getDataSelectionState(undefined);
        if (selection !== undefined && selection !== SelectionState.None) return false;
        return this.getDataCandidacyState(undefined) === undefined;
    }

    /** What the draw path styles one item with, called in the state to resolve; built once per {@link restingStyles} use. */
    protected itemStyleResolver(): ItemStyleResolver<TDatum> {
        return noItemStyle;
    }

    /** Whether the series draws labels inside its items that fit to their item's edges. */
    protected hasItemLabels(): boolean {
        return false;
    }

    /** Whether the series draws markers without labels, which other labels avoid as drawn at rest. */
    protected hasLabelMarkers(): boolean {
        return false;
    }

    protected pickNodeClosestDatum(_point: Point): SeriesNodePickMatch | undefined {
        // Override point for subclasses - but if this is invoked, the subclass specified it wants
        // to use this feature.
        throw new Error('AG Charts - Series.pickNodeClosestDatum() not implemented');
    }

    public pickNodeNearestDistantObject<T extends Node & DistantObject>(
        point: Point,
        items: Iterable<T>
    ): SeriesNodePickMatch | undefined {
        const { nearest, distanceSquared } = nearestSquared(point.x, point.y, items);
        const datum = nearest?.unsafeClosestDatum();
        if (nearest != null && typeof datum === 'object' && datum != null && datum.missing !== true) {
            return { datum, distance: Math.sqrt(distanceSquared), target: nearest };
        }
    }

    protected pickNodeMainAxisFirst(
        _point: Point,
        _requireCategoryAxis: boolean,
        _pickOutsideMinorAxis: boolean
    ): SeriesNodePickMatch | undefined {
        // Override point for subclasses - but if this is invoked, the subclass specified it wants
        // to use this feature.
        throw new Error('AG Charts - Series.pickNodeMainAxisFirst() not implemented');
    }

    hasBuiltinListener(_target: Node<unknown> | undefined): boolean {
        return false;
    }

    /**
     * Names the part of a node the given scene node belongs to, for series that render more than one
     * distinct part per node (e.g. the org-chart card and its expander pill).
     *
     * The returned value rides along with the highlight selection, so a series can tell *which* part of
     * the highlighted node the pointer is over. Highlight roll-up is unaffected: the highlighted datum
     * is the same either way, and only a series returning a non-`undefined` part makes the highlight
     * sensitive to the distinction.
     */
    getHighlightPart(_target: Node<unknown> | undefined): string | undefined {
        return undefined;
    }

    firesUserClickListeners(_target: Node<unknown> | undefined): boolean {
        return true;
    }

    protected pickNodesInBBoxPredicate(): PickNodesInBBoxPredicate {
        // Box hit-testing by default; series with complex shapes (pie sectors, map paths) override this.
        const containment = this.options.selection?.containment ?? 'any';
        const unreachable = (a: never): never => a;
        switch (containment) {
            case 'any':
                return (selectionBox: BoxBounds, node: Node<unknown>): boolean => {
                    const nodeBox = Transformable.toCanvas(node);
                    return boxCollides(selectionBox, nodeBox.x, nodeBox.y, nodeBox.width, nodeBox.height);
                };
            case 'all':
                return (selectionBox: BoxBounds, node: Node<unknown>): boolean => {
                    const nodeBox = Transformable.toCanvas(node);
                    return boxContains(selectionBox, nodeBox.x, nodeBox.y, nodeBox.width, nodeBox.height);
                };
            default:
                return unreachable(containment);
        }
    }

    public *pickNodesInBBox(selectionBox: BoxBounds): Iterable<TDatum> {
        function* walkNodes(node: Group, callback: (node: Node) => TDatum | undefined): Iterable<TDatum> {
            for (const child of node.children()) {
                // Check if this scene-node is interactive:
                if (!child.visible || child.pointerEvents === PointerEvents.None) {
                    continue;
                }

                // Some series attach non-`TDatum` values to scene nodes (e.g. line-series segmentation data),
                // so require a `datumIndex` to filter those out.
                if (typeof child.datum === 'object' && child.datum != null && 'datumIndex' in child.datum) {
                    const result = callback(child);
                    if (result !== undefined) {
                        yield result;
                    }
                } else if (child instanceof Group) {
                    yield* walkNodes(child, callback);
                }
            }
        }

        let box = selectionBox;
        const { interactionBand } = this;
        if (interactionBand != null) {
            const visibleBox = BBox.fromObject(selectionBox).intersection(interactionBand);
            if (visibleBox == null) return;
            // Under 'all' a part-hidden node is still tested whole, so only the band overlap gates it.
            if ((this.options.selection?.containment ?? 'any') === 'any') box = visibleBox;
        }

        const predicate: PickNodesInBBoxPredicate = this.pickNodesInBBoxPredicate();

        yield* walkNodes(this.contentGroup, (node) => {
            if (predicate(box, node)) {
                return node.unsafeDatum;
            }
            return undefined;
        });
    }

    isPointInArea(x: number, y: number): boolean {
        return this.isInInteractionBand({ x, y }) && this.isPointInFill(x, y);
    }

    protected isPointInFill(_x: number, _y: number): boolean {
        return false;
    }

    public getLabelData(): PointLabelDatum[] {
        return [];
    }
    public getLabelDefaults(): SeriesLabelDefaults | undefined {
        return undefined;
    }
    public getLabelCandidateStyler(): CandidateStyleResolver | undefined {
        return undefined;
    }
    public getLabelCandidateResolver(): PositionedCandidateResolver | undefined {
        return undefined;
    }
    public updatePlacedLabelData(_labels: PlacedLabel<TLabel>[]) {
        return;
    }

    hasNodeListener(type: 'seriesNodeClick' | 'seriesNodeDoubleClick'): boolean {
        return this.options.listeners?.[type] != null || this.ctx.chartService.listeners[type] != null;
    }

    private callListeners(event: SeriesListenerEvent & { readonly defaultPrevented?: boolean }): boolean {
        // The `satisfies Rules` checks look redundant but restore the per-event-type safety lost by
        // widening the listeners to `Listener<any>`.
        type Rules = undefined | { [K in (typeof event)['type']]?: Listener<Extract<typeof event, { type: K }>> };
        type UserListener = Listener<any> | undefined;
        const seriesListener: UserListener = (this.options.listeners satisfies Rules)?.[event.type];
        const chartListener: UserListener = (this.ctx.chartService.listeners satisfies Rules)?.[event.type];

        const callers = [this.options, this.ctx.chartService];
        if (seriesListener != null) callWithContext(callers, seriesListener, event);
        if (chartListener != null) callWithContext(callers, chartListener, event);
        return !!event.defaultPrevented;
    }

    fireNodeClickEvent(opts: FireNodeEventParams): boolean {
        return this.callListeners(this.createNodeEvent('seriesNodeClick', opts));
    }

    fireNodeDoubleClickEvent(opts: FireNodeEventParams): boolean {
        return this.callListeners(this.createNodeEvent('seriesNodeDoubleClick', opts));
    }

    createNodeContextMenuActionEvent(opts: FireNodeEventParams): AgNodeContextMenuActionEvent {
        return this.createNodeEvent('nodeContextMenuAction', opts);
    }

    // Do not override. Override createNodeParams instead.
    createNodeEvent<T extends NodeEventType>(type: T, opts: FireNodeEventParams) {
        const { event, datums, winner, coordinates, otherHitParams } = opts;
        // Each entry reports the event its own kind would deliver, so every series node takes this event's type.
        const nodeParams: AgNodeClickParams<unknown>[] = datums.map((d) => ({
            ...d.series.createNodeParams(d),
            type,
        }));
        // Series nodes lead, so `winner` still indexes `allMatchedParams`.
        const allMatchedParams: AgMatchedParams<unknown>[] =
            otherHitParams != null && otherHitParams.length > 0 ? [...nodeParams, ...otherHitParams] : nodeParams;

        let defaultPrevented = false;
        return {
            ...nodeParams[winner],
            type,
            event,
            coordinates,
            allMatchedParams,
            get defaultPrevented() {
                return defaultPrevented;
            },
            preventDefault: () => {
                defaultPrevented = true;
            },
        };
    }

    // The caller brands these with the event type, so `type` is deliberately absent here.
    createNodeParams(datum: TDatum): Omit<AgNodeClickParams<unknown>, 'type'> {
        const dataIdKey = this.data?.dataIdKey;
        return {
            datum: datum.datum,
            datums: datum.datums,
            totalValue: datum.totalValue,
            seriesId: this.id,
            dataIdKey,
            itemId: getItemId(datum, this.data),
            selectionState: this.getSelectionStateString(datum.datumIndex),
            isCollapsed: datum.itemId == null ? undefined : this.getCollapsedState(datum.itemId),
        };
    }

    onLegendInitialState(legendType: ChartLegendType, initialState: AgInitialStateLegendOptions | undefined) {
        const { visible = true, itemId, legendItemName } = initialState ?? {};
        this.toggleSeriesItem(visible, legendType, itemId, legendItemName);
    }

    onLegendItemClick(event: LegendItemClickEvent) {
        const { enabled, itemId, series, legendType } = event;
        const { legendItemName, legendItemKey } = this;

        const matchedLegendItemName = legendItemName != undefined && legendItemName === event.legendItemName;
        if (series.id === this.id || matchedLegendItemName) {
            this.toggleSeriesItem(enabled, legendType, itemId, legendItemName, event);
        } else if (legendItemKey != undefined) {
            const linkedItemId = this.findLinkedLegendItemId(event);
            if (linkedItemId != undefined) {
                this.toggleSeriesItem(enabled, legendType, linkedItemId, legendItemName, event);
            }
        }
    }

    onLegendItemDoubleClick(event: LegendItemDoubleClickEvent) {
        const { enabled, itemId, series, numVisibleItems, legendType } = event;
        const { legendItemName, legendItemKey } = this;

        const matchedLegendItemName = legendItemName != undefined && legendItemName === event.legendItemName;
        if (series.id === this.id || matchedLegendItemName) {
            // Double-clicked item should always become visible.
            this.toggleSeriesItem(true, legendType, itemId, legendItemName, event);
        } else if (legendItemKey != undefined) {
            const linkedItemId = this.findLinkedLegendItemId(event);
            if (linkedItemId != undefined) {
                this.toggleSeriesItem(true, legendType, linkedItemId, legendItemName, event);
            }
        } else if (enabled && numVisibleItems === 1) {
            // Other items should become visible if there is only one existing visible item.
            this.toggleSeriesItem(true, legendType, undefined, legendItemName);
        } else {
            // Disable other items if not exactly one enabled.
            this.toggleSeriesItem(false, legendType, undefined, legendItemName);
        }
    }

    /** Series linked by `legendItemKey` can order their rows differently, so the clicked row is matched by name. */
    private findLinkedLegendItemId({ itemId, legendItemName }: LegendItemClickEvent | LegendItemDoubleClickEvent) {
        if (legendItemName == undefined) return;
        const items = this.ctx.legendManager?.getData(this.id).filter((d) => d.legendItemName === legendItemName);
        return (items?.find((d) => d.itemId === itemId) ?? items?.[0])?.itemId;
    }

    abstract getLegendData<T extends ChartLegendType>(legendType: T): ChartLegendDatum<T>[];
    abstract getLegendData(legendType: ChartLegendType): ChartLegendDatum<ChartLegendType>[];

    protected toggleSeriesItem(
        enabled: boolean,
        legendType: ChartLegendType,
        itemId: string | number | undefined,
        legendItemName: string | undefined,
        legendEvent?: { legendItemName?: string }
    ): void {
        const seriesId = this.id;
        if (enabled || legendType !== 'category') {
            this.visible = enabled;
        }
        this.nodeDataRefresh = true;
        this._pickNodeCache.clear();

        const event: AgSeriesVisibilityChange = {
            type: 'seriesVisibilityChange',
            seriesId,
            itemId,
            legendItemName: legendEvent?.legendItemName ?? legendItemName,
            visible: enabled,
        };
        this.callListeners(event);
        this.events.emit('visibility-change', event);

        this.ctx.legendManager?.toggleItem(enabled, seriesId, itemId, legendItemName);
    }

    isEnabled() {
        return this.visible;
    }

    getModuleMap() {
        return this.moduleMap;
    }

    createModuleContext(): DynamicContext<ChartSeriesRegistry> {
        this.moduleContext ??= this.ctx.child<{ series: { type: string } }>().constant('series', this);
        return this.moduleContext;
    }

    protected getAxisValueText(
        axis: ChartAxis,
        source: 'tooltip',
        value: any,
        datum: any,
        key: string,
        legendItemName: string | undefined,
        allowNull?: boolean
    ) {
        const { id: seriesId, options } = this;

        return axis.formatDatum(
            options,
            value,
            source,
            seriesId,
            legendItemName,
            datum,
            key,
            undefined,
            undefined,
            undefined,
            allowNull
        );
    }

    /** Plain label options are wrapped once per options object so the compiled format string is reused. */
    private labelFormatterFor<TParams extends object>(
        label: LabelFormatSource<TParams, any>
    ): AxisFormattableLabel<AgChartLabelFormatterParams<any> & RequireOptional<TParams>> {
        let formatter = this.labelFormatters.get(label);
        if (formatter == null) {
            formatter = new LabelValueFormatter(label, this.compiledLabelFormats);
            this.labelFormatters.set(label, formatter);
        }
        return formatter;
    }

    protected getLabelText<TParams extends object>(
        value: any,
        datum: any,
        key: string,
        property: FormatterPropertyType,
        domain: any[],
        labelSource: LabelFormatSource<TParams, any>,
        baseParams: RequireOptional<TParams> & Omit<AgChartLabelFormatterParams<any>, 'seriesId'>,
        allowNullValue: boolean = false
    ): NormalisedTextOrSegments {
        if (value == null && !allowNullValue) return '';

        const label = this.labelFormatterFor(labelSource);

        const { axes, canHaveAxes, ctx, id: seriesId, options } = this;
        const source = 'series-label';
        const { legendItemName } = this;
        const params: AgChartLabelFormatterParams<any> & RequireOptional<TParams> = {
            seriesId: this.id,
            ...baseParams,
        };

        const direction = canHaveAxes ? propertyAxisDirection(property) : undefined;
        const axis = direction == null ? undefined : axes[this.resolveKeyDirection(direction)];
        if (axis != null) {
            return axis.formatDatum(
                options,
                value,
                source,
                seriesId,
                legendItemName,
                datum,
                key,
                domain,
                label,
                params,
                allowNullValue
            );
        }

        const { formatManager } = ctx;
        const formatInContext = this.callWithContext.bind(this);

        const format = (formatParams: AgFormatterParams<any>) =>
            label.formatValue(formatInContext, formatParams.type, formatParams.value, params) ??
            formatManager.format(formatInContext, formatParams) ??
            (value == null ? '' : String(value));

        const boundSeries = this.getFormatterContext(property);
        switch (property) {
            case 'y':
            case 'color':
            case 'size': {
                const fractionDigits = undefined;
                return format({
                    type: 'number',
                    value,
                    datum,
                    seriesId,
                    legendItemName,
                    key,
                    source,
                    property,
                    domain,
                    boundSeries,
                    fractionDigits,
                    visibleDomain: undefined,
                });
            }

            case 'x':
            case 'radius':
            case 'angle':
            case 'label':
            case 'secondaryLabel':
            case 'calloutLabel':
            case 'sectorLabel':
            case 'legendItem':
                return format({
                    type: 'category',
                    value,
                    datum,
                    seriesId,
                    legendItemName,
                    key,
                    source,
                    property,
                    domain,
                    boundSeries,
                });
        }
    }

    /** Whether an item in `selectionState`, staged by `candidateState`, is unselected, as `hideWithSize0` hides it. */
    protected isUnselectedItem(
        selectionState: SelectionState | undefined,
        candidateState: SelectionState | undefined
    ): boolean {
        return isUnselected(stagedSelectionState(selectionState, candidateState));
    }

    public getMarkerStyle<TParams>(
        marker: NormalisedSeriesMarkerOptions<TParams>,
        { datumIndex, datum, point }: Partial<TDatum>,
        params?: TParams,
        opts?: {
            highlightState?: HighlightState;
            /** Pre-resolved by per-datum hot paths to skip the getDataSelectionState() lookup. */
            selectionState?: SelectionState;
            isHighlight?: boolean;
            checkForHighlight?: boolean;
            resolveMarkerSubPath?: string[];
            resolveStyler?: boolean;
            hideWithSize0?: boolean;
        },
        defaultOverrideStyle: NormalisedSeriesMarkerStyle & { size: number } = {
            size: point?.size ?? marker.size ?? 0,
        },
        inheritedStyle?: NormalisedSeriesMarkerStyle
    ) {
        const { itemStyler } = marker;
        const {
            highlightState,
            isHighlight = false,
            checkForHighlight = true,
            resolveMarkerSubPath = ['marker'],
            resolveStyler = false,
            hideWithSize0 = false,
        } = opts ?? {};
        const selectionState: SelectionState | undefined =
            opts?.selectionState ?? this.getDataSelectionState(datumIndex);
        const candidateState: SelectionState | undefined = this.getDataCandidacyState(datumIndex);

        if (hideWithSize0 && this.isUnselectedItem(selectionState, candidateState)) {
            return HIDDEN_MARKER_STYLE;
        }

        // Lazy resolvePath — only the resolveStyler/itemStyler branches consume it.
        let resolvePath: string[] | undefined;
        const getResolvePath = () => (resolvePath ??= [...this.optionsPath, ...resolveMarkerSubPath]);

        if (resolveStyler) {
            const resolveOpt = { permissivePath: true };
            const resolved = this.ctx.optionsGraphService.resolvePartial(
                getResolvePath(),
                defaultOverrideStyle,
                resolveOpt
            );
            if (resolved) {
                defaultOverrideStyle = { ...resolved, size: resolved.size ?? defaultOverrideStyle.size };
            }
        }

        const highlightStyle: NormalisedSeriesMarkerStyle | undefined = checkForHighlight
            ? this.getHighlightStyle(isHighlight, datumIndex, highlightState)
            : undefined;
        const selectionStyle: NormalisedSeriesMarkerStyle | undefined =
            checkForHighlight && this.isSelectionEnabled()
                ? this.getSelectionStyle(datumIndex, selectionState, candidateState)
                : undefined;
        let markerStyle = mergeMarkerStyles(
            selectionStyle,
            highlightStyle,
            defaultOverrideStyle,
            marker,
            inheritedStyle
        );

        if (itemStyler != null && params != null) {
            const castState =
                highlightState ??
                this.getHighlightState(this.ctx.highlightManager?.getActiveHighlight(), isHighlight, datumIndex);
            const highlightStateString = toHighlightString(castState);
            const selectionStateString = selectionState === undefined ? undefined : toSelectionString(selectionState);
            const candidateStateString = candidateState === undefined ? undefined : toSelectionString(candidateState);
            const fill = this.filterItemStylerFillParams(markerStyle.fill);

            const style = this.cachedCallWithContext(itemStyler, {
                seriesId: this.id,
                ...markerStyle,
                fill,
                ...params,
                shadow: this.getStylerShadow(marker.shadow, castState),
                glow: this.getStylerGlow(marker.glow, castState),
                highlightState: highlightStateString,
                selectionState: selectionStateString,
                candidateState: candidateStateString,
                datum,
            });
            const resolved = this.ctx.optionsGraphService.resolvePartial(getResolvePath(), style);

            markerStyle = mergeMarkerStylesPair(resolved, markerStyle);
        }

        return markerStyle;
    }

    /**
     * The style of a marker item through `view`, for callers outside the render pass that draws it. The item styler
     * sees `params` over the item's layered style; `datumStyle` sits between the state styles and the series' own.
     */
    protected markerItemStyle(
        view: StyleView<MarkerLayerStyle>,
        marker: Pick<NormalisedSeriesMarkerOptions<unknown>, 'itemStyler' | 'shadow' | 'glow'>,
        datumIndex: number,
        datum: unknown,
        isHighlight: boolean,
        params: object,
        datumStyle?: PlainObject
    ): MarkerLayerStyle {
        // The states the render pass styles this item in, so both read the same state styles and styler results.
        const highlightState = this.getHighlightState(
            this.ctx.highlightManager?.getActiveHighlight(),
            isHighlight,
            datumIndex
        );
        const states = itemStates(
            highlightState,
            this.getDataSelectionState(datumIndex),
            this.getDataCandidacyState(datumIndex)
        );
        return this.styleMarkerItem(view, marker, datum, params, states, datumStyle);
    }

    /** The {@link markerItemStyle} of a marker item in the given states, which a render pass already has. */
    protected styleMarkerItem(
        view: StyleView<MarkerLayerStyle>,
        marker: Pick<NormalisedSeriesMarkerOptions<unknown>, 'itemStyler' | 'shadow' | 'glow'>,
        datum: unknown,
        params: object,
        states: ItemStates,
        datumStyle?: PlainObject
    ): MarkerLayerStyle {
        const { highlightState, selectionState, candidateState } = states;
        const layered = view.itemLayered(states, datumStyle);
        const { itemStyler } = marker;
        if (itemStyler == null) return layered;
        const result = this.cachedCallWithContext(itemStyler, {
            seriesId: this.id,
            ...layered,
            fill: this.filterItemStylerFillParams(layered.fill),
            ...params,
            shadow: this.getStylerShadow(marker.shadow, highlightState),
            glow: this.getStylerGlow(marker.glow, highlightState),
            highlightState: toHighlightString(highlightState),
            selectionState: selectionState === undefined ? undefined : toSelectionString(selectionState),
            candidateState: candidateState === undefined ? undefined : toSelectionString(candidateState),
            datum,
        });
        return view.layerItem(view.itemResult(result), layered, states, datumStyle);
    }

    protected applyMarkerStyle(
        style: NormalisedSeriesMarkerStyle,
        markerNode: Marker,
        point: SizedPoint | undefined,
        fillBBox: ShapeFillBBox | undefined,
        opts: {
            applyPosition?: boolean;
            crossFilterSelected?: boolean;
            hideWithSize0: boolean;
            /** Floor for `Marker.pickInflation`, from `maxMarkerStrokePickInflation` (AG-8173). */
            pickInflation?: number;
            /** The marker's `shadow` option, which the `shadow` that an item styler returned is merged over. */
            shadow?: NormalisedDropShadowOptions;
            /** The marker's `glow` option, which its highlight state's `glow` is merged over. */
            glow?: DeepPartial<AgGlowOptions>;
            /** Whether this is the highlight layer's copy, which casts the hovered item's `glow`, and no `shadow` of its own. */
            isHighlight?: boolean;
            /** The datum that the marker is, to tell whether the highlight layer redraws it. */
            datumIndex?: DatumIndex;
            /** The marker's highlight state when the caller has already resolved it. */
            highlightState?: HighlightState;
            /** From `getInPlaceHide`: hides the hovered item's in-place copy where it is drawn larger than its highlight copy. */
            inPlaceHide?: InPlaceHide;
        }
    ): boolean {
        const { shape, size = 0, strokeWidth = 0 } = style;
        const { applyPosition = true, crossFilterSelected = true, hideWithSize0, pickInflation = 0 } = opts;
        const { shadow: itemShadow, glow: itemGlow } = style as AgItemShadowStyle;
        const shadow = this.resolveItemShadow(
            opts.shadow,
            opts.isHighlight,
            opts.datumIndex,
            opts.highlightState,
            undefined,
            itemShadow
        );
        const glow = this.resolveItemGlow(
            opts.glow,
            opts.isHighlight,
            opts.datumIndex,
            opts.highlightState,
            undefined,
            itemGlow
        );
        const visible =
            this.visible &&
            (hideWithSize0 || (this.visible && size > 0 && point && !Number.isNaN(point.x) && !Number.isNaN(point.y)));

        const { inPlaceHide } = opts;
        const hoveredInPlace =
            inPlaceHide != null &&
            !opts.isHighlight &&
            opts.datumIndex === inPlaceHide.datumIndex &&
            this.isHoveredInPlace(opts.datumIndex, opts.highlightState);
        // Hidden by opacity rather than `visible`, so that exact picking still hits the hovered item there.
        const hidden = hoveredInPlace && point != null && this.isDrawnSmallerInHighlight(point, size);

        markerNode.setStyleProperties(style, fillBBox);
        const supported = isSupportedMarkerShape(shape);
        const castShadow = shadow?.enabled && supported ? shadow : undefined;
        if (hoveredInPlace && point != null) this.moveShadowToHighlightCopy(point, hidden ? castShadow : undefined);
        if (inPlaceHide != null && opts.isHighlight && point != null) {
            markerNode.fillShadow = this.getHighlightCopyShadow(point, markerNode);
        } else {
            markerNode.fillShadow = hidden ? undefined : castShadow;
        }
        markerNode.fillGlow = glow?.enabled && supported && !hidden ? glow : undefined;
        markerNode.setVisibilityAndPosition(!!visible, shape!, size, applyPosition ? point : undefined);
        // The floor covers the highlight states; `style` covers this datum's own stroke, including an
        // `itemStyler`'s. The guard is exact, as `markerStrokePickInflation` never exceeds `sw / 2`.
        markerNode.pickInflation =
            strokeWidth > pickInflation * 2 ? Math.max(pickInflation, markerStrokePickInflation(style)) : pickInflation;

        if (hidden) {
            markerNode.fillOpacity = 0;
            markerNode.strokeOpacity = 0;
        } else if (!crossFilterSelected) {
            markerNode.fillOpacity *= CROSS_FILTER_MARKER_FILL_OPACITY_FACTOR;
            markerNode.strokeOpacity *= CROSS_FILTER_MARKER_STROKE_OPACITY_FACTOR;
        }

        // Only for custom marker shapes
        if (typeof shape === 'function' && !markerNode.dirtyPath) {
            markerNode.path.clear(true);
            markerNode.updatePath();
            markerNode.checkPathDirty();

            // Measure the built path so the focus indicator matches the custom marker's real size.
            const bb = markerNode.getBBox();
            this.applyFocusSize(bb, style, point);
        }

        return hidden;
    }

    public applyFocusSize(markerBBox: BBox, style: NormalisedSeriesMarkerStyle, point: SizedPoint | undefined) {
        if (point != null && markerBBox.isFinite()) {
            const center = markerBBox.computeCenter();
            const [dx, dy] = (['x', 'y'] as const).map(
                (key) => (style.strokeWidth ?? 0) + Math.abs(center[key] - point[key])
            );
            point.focusSize = Math.max(markerBBox.width + dx, markerBBox.height + dy);
        }
    }

    /**
     * Per-datum marker-style pass with a state-keyed cache, shared across all marker-rendering series.
     * Callbacks take `series` and `ctx` explicitly so callers pass static methods (stable function
     * identity) and keep V8's inline cache monomorphic across series sharing this helper.
     *
     * @param opts.keyExtra - optional extra cache-key dimension (e.g. range-area's `datum.itemType`)
     * @param opts.cacheable - set false when `compute` returns a value mutated per datum (e.g. bubble + colorScale)
     * @param opts.compute - called once per distinct (highlight, selection[, keyExtra]) tuple
     * @param opts.apply - called per non-garbage datum with the cached value
     */
    protected runMarkerStylePass<
        TCtx,
        TPassDatum extends SeriesNodeDatum & { style?: unknown },
        TCache,
        TSeries = this,
    >(
        datumSelection: Selection<TPassDatum, Marker<TPassDatum>>,
        isHighlight: boolean,
        ctx: TCtx,
        opts: MarkerStylePassOptions<TSeries, TCtx, TPassDatum, TCache>,
        atRest?: { of(datum: TPassDatum): TPassDatum['style'] | undefined }
    ): void {
        const { hoveredItemShadow = false } = opts;
        const cache = opts.cacheable === false ? null : new Map<string, TCache>();
        const highlightedDatum = this.ctx.highlightManager.getActiveHighlight();
        const self = this;
        const hoveredSeries = hoveredItemShadow && !isHighlight && highlightedDatum?.series === self;
        datumSelection.each(function runMarkerStylePass(node, datum) {
            if (datumSelection.isGarbage(node)) return;
            const highlightState = self.getHighlightState(highlightedDatum, isHighlight, datum.datumIndex);
            datum.style = atRest?.of(datum) ?? self.markerPassStyle(ctx, opts, cache, datum, highlightState);
            if (hoveredSeries && self.isHoveredInPlace(datum.datumIndex, highlightState)) {
                // The in-place copy of the hovered marker casts the `shadow` of its own `Item`-state call.
                const inPlace = datum.style as AgItemShadowStyle;
                const item = self.markerPassStyle(ctx, opts, cache, datum, HighlightState.Item) as AgItemShadowStyle;
                datum.style = { ...inPlace, shadow: item.shadow };
            }
        });
    }

    /** The style a marker pass gives one datum at rest, for {@link itemStyleResolver}; `ctx` is built once per resolver. */
    protected markerPassResolver<
        TCtx,
        TPassDatum extends SeriesNodeDatum & { style?: RestingItemStyle },
        TCache,
        TSeries = this,
    >(ctx: TCtx, opts: MarkerStylePassOptions<TSeries, TCtx, TPassDatum, TCache>): ItemStyleResolver<TPassDatum> {
        const cache = opts.cacheable === false ? null : new Map<string, TCache>();
        const self = this;
        return function resolveMarkerStyle(datum) {
            const highlightState = self.getHighlightState(undefined, false, datum.datumIndex);
            return self.markerPassStyle(ctx, opts, cache, datum, highlightState);
        };
    }

    private markerPassStyle<TCtx, TPassDatum extends SeriesNodeDatum & { style?: unknown }, TCache, TSeries>(
        ctx: TCtx,
        opts: MarkerStylePassOptions<TSeries, TCtx, TPassDatum, TCache>,
        cache: Map<string, TCache> | null,
        datum: TPassDatum,
        highlightState: HighlightState
    ): TPassDatum['style'] {
        const seriesArg = this as unknown as TSeries;
        const selectionState = this.getDataSelectionState(datum.datumIndex);
        const candidateState = this.getDataCandidacyState(datum.datumIndex);
        const extra = opts.keyExtra === undefined ? '' : `:${opts.keyExtra(datum)}`;
        const stateKey = `${highlightState}:${selectionState ?? '-'}:${candidateState ?? '-'}${extra}`;
        let cached = cache?.get(stateKey);
        if (cached === undefined) {
            cached = opts.compute(seriesArg, ctx, highlightState, selectionState, datum);
            cache?.set(stateKey, cached);
        }
        return opts.apply(seriesArg, ctx, datum, highlightState, selectionState, cached);
    }

    /** Default `apply` for the no-itemStyler path: the cached style itself. */
    protected static readonly cachedStyle = <T>(
        _series: unknown,
        _ctx: unknown,
        _datum: unknown,
        _highlightState: HighlightState,
        _selectionState: SelectionState | undefined,
        cached: T
    ): T => cached;

    /**
     * The series plot area as a label containment rect, in plot-local coordinates, so the
     * seriesArea padding extends the rect into a negative origin. A label overflowing this rect
     * spills past the series area (into the axis/padding zone) and must fail collision containment.
     */
    protected getSeriesPlotRegion(): BoxBounds | undefined {
        const seriesRect = this.chart?.seriesRect;
        if (seriesRect == null) return undefined;
        const padding = this.chart?.seriesAreaPadding;
        return {
            x: -(padding?.left ?? 0),
            y: -(padding?.top ?? 0),
            width: seriesRect.width + (padding?.left ?? 0) + (padding?.right ?? 0),
            height: seriesRect.height + (padding?.top ?? 0) + (padding?.bottom ?? 0),
        };
    }

    /** The series-area containment rect unless the label may overflow it (`collideWith.seriesArea: true`). */
    protected resolveLabelPlotRegion(collision: NormalisedChartLabelCollisionOptions): BoxBounds | undefined {
        return resolveLabelAvoidance(collision).seriesArea ? this.getSeriesPlotRegion() : undefined;
    }

    protected _nodeDataDependencies?: NodeDataDependencies;

    public get nodeDataDependencies(): NodeDataDependencies {
        return this._nodeDataDependencies ?? { seriesRectWidth: Number.NaN, seriesRectHeight: Number.NaN };
    }

    protected checkResize(newSeriesRect?: BBox) {
        const { width: seriesRectWidth, height: seriesRectHeight } = newSeriesRect ?? {
            width: Number.NaN,
            height: Number.NaN,
        };
        const newNodeDataDependencies = newSeriesRect ? { seriesRectWidth, seriesRectHeight } : undefined;
        const resize = jsonDiff(this.nodeDataDependencies, newNodeDataDependencies) != null;
        if (resize) {
            this._nodeDataDependencies = newNodeDataDependencies;
            this.markNodeDataDirty();
        }

        return resize;
    }

    public pickFocus(_opts: PickFocusInputs): PickFocusOutputs | undefined {
        return undefined;
    }

    public pickViewportFocus(_opts: PickViewportFocusInputs): PickFocusOutputs | undefined {
        return undefined;
    }

    /** Drops every cached datum callback result, or only the one cached under `id`. */
    public resetDatumCallbackCache(id?: unknown) {
        if (id === undefined) {
            this.datumCallbackCache.clear();
            this.restingStyles.invalidate();
        } else {
            this.datumCallbackCache.delete(id);
        }
    }

    public cachedDatumCallback<T>(id: any, fn: () => T): T | undefined {
        const { datumCallbackCache, resolvingAtRest } = this;
        if (!resolvingAtRest && datumCallbackCache.has(id)) return datumCallbackCache.get(id) as T;

        try {
            const value = fn();
            if (!resolvingAtRest) datumCallbackCache.set(id, value);
            return value;
        } catch (error) {
            this.ctx.logger.error(String(error));
        }
    }

    public cachedCallWithContext<F extends Callback>(
        fn: F,
        params: CallbackParam<F>,
        cacheKey?: string
    ): ReturnType<F> | undefined {
        return this.ctx.callbackCache.call([this.options, this.ctx.chartService], fn, params, cacheKey);
    }

    public callWithContext<F extends Callback>(fn: F, params: CallbackParam<F>): ReturnType<F> {
        return callWithContext([this.options, this.ctx.chartService], fn, params);
    }

    protected formatTooltipWithContext<P>(
        tooltip: NormalisedSeriesTooltipOptions<P>,
        content: TooltipStructuredContent,
        params: P
    ) {
        return formatSeriesTooltip(tooltip, [this.options, this.ctx.chartService], content, params);
    }

    abstract getCategoryValue(datumIndex: DatumIndex): any;

    abstract datumIndexForCategoryValue(categoryValue: any): DatumIndex | undefined;

    // @todo(AG-13777) - Remove this function (see CartesianSeries.ts)
    minTimeInterval(): number | undefined {
        return;
    }

    needsDataModelDiff(): boolean {
        return !this.ctx.animationManager.isSkipped() || !!this.chart?.flashOnUpdateEnabled;
    }
}

function isSameGlowCast(a: NormalisedDropShadowOptions, b: NormalisedDropShadowOptions) {
    return (
        a.fill === b.fill &&
        a.fillOpacity === b.fillOpacity &&
        a.blur === b.blur &&
        a.spread === b.spread &&
        a.gap === b.gap
    );
}
