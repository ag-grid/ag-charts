import type {
    AxisID,
    AxisPluginModuleInstance,
    AxisPrimaryTickCount,
    Callback,
    CallbackParam,
    CanvasPoint,
    ChartAnimationPhase,
    ChartSidePadding,
    DomainWithMetadata,
    DynamicContext,
    MouseWidgetEvent,
    Node,
    Normalised,
    NormalisedAxisTickOptions,
    NormalisedBaseAxisLabelOptions,
    NormalisedBaseAxisOptions,
    NormalisedTextOrSegments,
    Point,
    Scale,
    TextBoxingProperties,
    TextSizeProperties,
} from 'ag-charts-core';
import {
    BBox,
    BandScale,
    ChartAxisDirection,
    ChartUpdateType,
    CleanupRegistry,
    ContinuousScale,
    DiscreteTimeScale,
    Group,
    Selection,
    Transformable,
    TransformableGroup,
    TransformableText,
    TranslatableGroup,
    WeakCache,
    ZIndexMap,
    arraysEqual,
    callWithContext,
    clamp,
    clampArray,
    deepFreeze,
    drawnLineHeight,
    findMinMax,
    isArray,
    mergeDefaults,
    stylerLineHeightOverrides,
    toPlainText,
} from 'ag-charts-core';
import type {
    AgAxisBoundSeries,
    AgAxisDomain,
    AgAxisListeners,
    AgAxisValue,
    AgBaseAxisLabelStyleOptions,
    AgContextMenuGetItemsParamsAlways,
    AgContextMenuGetItemsParamsAxis,
    AgGroupedCategoryValue,
    AgTimeAxisFormattableLabelUnitFormat,
    AgTimeInterval,
    AgTimeIntervalUnit,
    AnyFormatterSource,
    CategoryFormatterParams,
    CssColor,
    DateFormatterStyle,
    FormatterParams,
    FormatterPropertyType,
} from 'ag-charts-types';

import type { AxisLayout } from '../../core/eventsHub';
import type {
    AxisA11YFocusRotation,
    AxisA11YTickData,
    AxisBandDatum,
    AxisBandMeasurement,
    AxisContext,
    AxisFormattableLabel,
    AxisValuePick,
    AxisValueTickSize,
    CrossLineLabelRoom,
} from '../../module/axisContext';
import type { ChartAxisRegistry, ChartRegistry } from '../../module/moduleContext';
import { ModuleMap } from '../../module/moduleMap';
import { Caption } from '../caption';
import type { AxisGroups, ChartAxis, ChartLayout, FormatDatumParams } from '../chartAxis';
import { FormatManager } from '../formatter/formatManager';
import type { ISeries, ISeriesOptions, SeriesNodeDatum } from '../series/seriesTypes';
import type { AxisLabelFormatterCache } from './axisLabelUtil';
import { createAxisLabelFormatterCache, formatAxisLabelValue, getAxisLabelSideFlag } from './axisLabelUtil';
import type { TickInterval } from './axisTick';
import { type AxisGroupDatumTranslation, NiceMode, type TickDatum } from './axisUtil';
import type { AnyTimeInterval } from './generateTicksUtils';

export interface AxisPickDatum {
    readonly index: number;
    readonly value: AgAxisValue;
    readonly along: readonly [number, number];
    readonly tickId?: string;
    readonly text?: string;

    // 2D Optionals (e.g. `grouped-category`):
    readonly formattedValue?: NormalisedTextOrSegments;
    readonly depth?: number;
    readonly cross?: readonly [number, number];
}

export interface LabelNodeDatum extends TextSizeProperties, TextBoxingProperties {
    color?: CssColor;
    tickId: string;
    rotation: number;
    text: NormalisedTextOrSegments;
    textBaseline: CanvasTextBaseline;
    textUntruncated?: string;
    visible: boolean;
    x: number;
    y: number;
    rotationCenterX: number;
    rotationCenterY: number;
    range: number[];
}

export enum AxisGroupZIndexMap {
    TickLines,
    AxisLine,
    TickLabels,
}

export type AxisTickFormatParams =
    | {
          type: 'number';
          fractionDigits: number | undefined;
          visibleDomain?: [number, number];
      }
    | {
          type: 'date';
          unit: AgTimeIntervalUnit;
          step: number;
          epoch: Date | undefined;
          truncateDate?: 'year' | 'month' | 'day';
      }
    | {
          type: 'category';
      };

interface AxisTickIdentity {
    readonly index: number;
    readonly depth?: number;
    readonly formattedValue?: NormalisedTextOrSegments;
}

interface TickLayout<D, TickLayoutMeta> {
    niceDomain: D[];
    tickDomain: D[];
    ticks: D[];
    rawTickCount: number | undefined;
    fractionDigits: number;
    timeInterval: AnyTimeInterval | undefined;
    bbox?: BBox;
    layout?: TickLayoutMeta;
}

/**
 * Everything that positions a tick layout: if an input is missing here, a layout is reused at stale positions, so
 * anything read by `calculateTickLayout` that isn't a domain, option or the zoom must be part of the key. The range is
 * the one that changes without an option (a container resize, or wider labels on the other axis). The padding and
 * chart layout fields only change with options, which drop the cache; they are kept as defence in depth.
 */
interface TickLayoutCache<D, TickLayoutMeta> {
    domain: D[];
    /**
     * Whether comparing `domain` by element identity is sound, which it isn't for objects mutated in place. Filled on
     * first read, as walking a large domain is only worth it for an axis that would otherwise retain its layout.
     */
    domainIsPrimitive?: boolean;
    range: [number, number];
    nice: [boolean, boolean];
    gridLength: number;
    gridPadding: number;
    seriesAreaPadding: number;
    visibleRange: [number, number];
    initialPrimaryTickCount: AxisPrimaryTickCount | undefined;
    chartLayoutKey: string;
    sizeLimit: number | undefined;
    tickLayout: TickLayout<D, TickLayoutMeta>;
}

type TickLayoutCacheKey<D, TickLayoutMeta> = Omit<
    TickLayoutCache<D, TickLayoutMeta>,
    'tickLayout' | 'domainIsPrimitive'
>;

function isQuarterTurn(rotation: number) {
    const turns = rotation / (Math.PI / 2);
    return Math.abs(turns - Math.round(turns)) < 1e-6;
}

/** Whether `value` is immutable, so a domain of such values compared by identity can't have changed in place. */
function isPrimitiveCategory(value: unknown) {
    return value == null || (typeof value !== 'object' && typeof value !== 'function');
}

function cachedDomainIsPrimitive<D, TickLayoutMeta>(cache: TickLayoutCache<D, TickLayoutMeta> | undefined): boolean {
    if (cache == null) return true;
    // The cache's domain is only ever replaced by an array of identical elements, so the result stays valid.
    cache.domainIsPrimitive ??= cache.domain.every(isPrimitiveCategory);
    return cache.domainIsPrimitive;
}

function tickLayoutCacheValid<D, TickLayoutMeta>(
    a: TickLayoutCache<D, TickLayoutMeta>,
    b: TickLayoutCacheKey<D, TickLayoutMeta>
): boolean {
    return (
        a.range[0] === b.range[0] &&
        a.range[1] === b.range[1] &&
        a.nice[0] === b.nice[0] &&
        a.nice[1] === b.nice[1] &&
        a.gridLength === b.gridLength &&
        a.gridPadding === b.gridPadding &&
        a.seriesAreaPadding === b.seriesAreaPadding &&
        a.visibleRange[0] === b.visibleRange[0] &&
        a.visibleRange[1] === b.visibleRange[1] &&
        a.chartLayoutKey === b.chartLayoutKey &&
        a.sizeLimit === b.sizeLimit &&
        a.initialPrimaryTickCount?.unzoomed === b.initialPrimaryTickCount?.unzoomed &&
        a.initialPrimaryTickCount?.zoomed === b.initialPrimaryTickCount?.zoomed &&
        (a.domain === b.domain || arraysEqual(a.domain, b.domain))
    );
}

/** Whether `a` differs from `b` only in the room a resize changes: the grid length and the axis size limit. */
function tickLayoutCacheValidForRoom<D, TickLayoutMeta>(
    a: TickLayoutCache<D, TickLayoutMeta>,
    b: TickLayoutCacheKey<D, TickLayoutMeta>
): boolean {
    return tickLayoutCacheValid(a, { ...b, gridLength: a.gridLength, sizeLimit: a.sizeLimit });
}

function computeBand<D, I>(
    scale: BandScale<D, I>,
    range: readonly [number, number],
    value: D
): [number, number, number] {
    const bandwidth = scale.bandwidth ?? 0;
    const step = scale.step ?? 0;
    const offset = (step - bandwidth) / 2;

    const position = scale.convert(value);

    const start = position - offset;
    const end = position + bandwidth + offset;

    return [position, clampArray(start, range), clampArray(end, range)];
}

function unsafeInvert(scale: Scale<unknown, unknown, unknown>, value: number): AgAxisValue {
    const result = scale.invert(value, true);
    return result as AgAxisValue;
}

function unsafeDomain(scale: Scale<unknown, unknown, unknown>): AgAxisDomain {
    return scale.domain as AgAxisDomain;
}

// `domainMin`/`domainMax` rather than `getDomainMinMax`: only these keep a bigint exact and a reversed domain ordered.
function unsafeClamp(scale: Scale<unknown, unknown, unknown>, value: AgAxisValue): AgAxisValue {
    if (!ContinuousScale.is(scale)) return value;

    if (typeof value === 'number') {
        const [min, max] = [scale.domainMin, scale.domainMax] as [number, number];
        return clamp(min, value, max);
    } else if (typeof value === 'bigint') {
        const [min, max] = [scale.domainMin, scale.domainMax] as [bigint, bigint];
        if (value > max) return max;
        if (value < min) return min;
        return value;
    } else if (value instanceof Date) {
        const [min, max] = [scale.domainMin, scale.domainMax] as [Date, Date];
        return new Date(clamp(min.getTime(), value.getTime(), max.getTime()));
    } else {
        return value satisfies string | AgGroupedCategoryValue;
    }
}

/**
 * A general purpose linear axis with no notion of orientation.
 * The axis is always rendered vertically, with horizontal labels positioned to the left
 * of the axis line by default. The axis can be {@link rotation | rotated} by an arbitrary angle,
 * so that it can be used as a top, right, bottom, left, radial or any other kind
 * of linear axis.
 * The generic `D` parameter is the type of the domain of the axis' scale.
 * The output range of the axis' scale is always numeric (screen coordinates).
 */
export abstract class Axis<
    S extends Scale<D, number, TickInterval<S>> = Scale<any, number, any>,
    D = any,
    TickLayoutMeta = any,
    TOptions extends NormalisedBaseAxisOptions = NormalisedBaseAxisOptions,
> implements ChartAxis<TOptions> {
    static readonly defaultTickMinSpacing = 50;

    // Standardised/Canonical ID (e.g 'x', 'y' for primaries, for '__AXIS_ID_2' for secondaries).
    readonly id: AxisID = 'unknown' as AxisID;

    // Axis ID as specified by the user chart options (i.e. "unmapped key").
    userKey = '';

    /**
     * User pass-through option for callback resolution. Declared via `declare`
     * (not initialised) so the property is absent on instances that did not
     * receive a `context` option — `callbackCache.maybeSetContext` relies on
     * the `'context' in axis` check to decide whether to fall back to the
     * chartService's context.
     */
    declare context?: unknown;

    /**
     * `nice` is user-facing only on continuous axis types (`AgContinuousAxisOptions`),
     * but every axis subclass reads it (e.g. via `getDomainExtentsNice`). Treated as
     * an internal axis-instance field initialised from `options.nice` in the base
     * constructor; mini-chart and `CategoryAxis` mutate it directly.
     */
    nice: boolean = true;

    options: TOptions;

    /**
     * User listeners declared on this axis's options, surfaced on the axis context for plugins that
     * dispatch axis-scoped events. Only cartesian axes accept any (see `CartesianAxis`).
     */
    protected get userListeners(): AgAxisListeners<unknown> | undefined {
        return undefined;
    }

    /**
     * Internal axis state derived from `position` (cartesian) or layout direction
     * (gradient-legend). Not user-facing — absent from `ag-charts-types`. See I2.
     */
    mirrored: boolean = false;
    parallel: boolean = false;

    dataDomain: { domain: D[]; clipped: boolean } = { domain: [], clipped: false };
    private allowNull = false;

    // Screen-positioning meta-data for tick callbacks. Kept separate from the scene-graph LabelNodeDatum
    // because label-less axes are still interactive but contribute no text nodes.
    protected pickTickData: AxisPickDatum[] = [];

    readonly caption = new Caption();

    /**
     * The length of the grid. The grid is only visible in case of a non-zero value.
     * Use {@link setGridLength} to update so the grid-visibility callback fires.
     */
    private _gridLength: number = 0;

    get gridLength(): number {
        return this._gridLength;
    }

    set gridLength(value: number) {
        const previous = this._gridLength;
        this._gridLength = value;
        if (previous !== value) {
            this.onGridLengthChange(value, previous);
        }
    }

    /**
     * The distance between the grid ticks and the axis ticks.
     */
    gridPadding = 0;

    labelRoom: CrossLineLabelRoom | undefined = undefined;

    /**
     * Is used to avoid collisions between axis labels and series.
     */
    seriesAreaPadding = 0;

    get type(): string {
        return (this.constructor as any).type ?? '';
    }

    abstract get direction(): ChartAxisDirection;

    /**
     * Backing field for {@link layoutConstraints}. Mutated in-place by the
     * `requiredRange` setter on {@link CategoryAxis}. Subclasses (notably
     * `CategoryAxis`) may override the getter to project `bandAlignment` onto
     * `align` without changing the stored object.
     */
    protected _layoutConstraints: ChartAxis['layoutConstraints'] = {
        align: 'justify',
        width: 100,
        unit: 'percent',
    };

    get layoutConstraints(): ChartAxis['layoutConstraints'] {
        return this._layoutConstraints;
    }

    /**
     * Backing field for the `requiredRange` accessor. Subclasses (notably
     * `CategoryAxis`) override the setter to react to changes; the base
     * implementation just stores the value.
     */
    protected _requiredRange?: number;

    get requiredRange(): number | undefined {
        return this._requiredRange;
    }

    set requiredRange(value: number | undefined) {
        this._requiredRange = value;
    }

    boundSeries: ISeries<SeriesNodeDatum, ISeriesOptions>[] = [];
    includeInvisibleDomains: boolean = false;

    interactionEnabled = true;
    seriesAreaVisible = true;

    protected readonly axisGroup = new Group({ name: `${this.id}-axis` });

    // Order is important to apply the correct z-index.
    protected readonly tickLineGroup = this.axisGroup.appendChild(
        new TransformableGroup<AxisGroupDatumTranslation>({
            name: `${this.id}-Axis-tick-lines`,
            zIndex: AxisGroupZIndexMap.TickLines,
        })
    );
    protected readonly tickLabelGroup = this.axisGroup.appendChild(
        new TransformableGroup<AxisGroupDatumTranslation>({
            name: `${this.id}-Axis-tick-labels`,
            zIndex: AxisGroupZIndexMap.TickLabels,
        })
    );
    protected readonly labelGroup = new Group({
        name: `${this.id}-Labels`,
        zIndex: ZIndexMap.SERIES_ANNOTATION,
    });

    readonly gridGroup = new TranslatableGroup({ name: `${this.id}-Axis-grid`, zIndex: ZIndexMap.AXIS_GRID });
    protected readonly gridFillGroup = this.gridGroup.appendChild(new Group({ name: `${this.id}-gridFills` }));
    protected readonly gridLineGroup = this.gridGroup.appendChild(new Group({ name: `${this.id}-gridLines` }));

    /**
     * Three z-index-ordered overlay container groups attached to the chart-level overlay zones
     * via {@link attachAxis}. Plugins anchor their per-axis
     * scene-graph contributions into these groups via {@link AxisContext.attachAxisOverlay}, which
     * keeps overlay rendering scoped to the axis's host chart (main chart vs navigator mini-chart)
     * without the axis itself knowing what gets drawn.
     */
    private readonly overlayLowGroup = new TransformableGroup<never>({
        name: `${this.id}-Overlay-Low`,
        zIndex: ZIndexMap.SERIES_AXIS_OVERLAY_LOW,
    });
    private readonly overlayMidGroup = new TransformableGroup<never>({
        name: `${this.id}-Overlay-Mid`,
        zIndex: ZIndexMap.SERIES_AXIS_OVERLAY_MID,
    });
    private readonly overlayHighGroup = new TransformableGroup<never>({
        name: `${this.id}-Overlay-High`,
        zIndex: ZIndexMap.SERIES_LABEL,
    });

    protected readonly a11yTempText = new TransformableText({ debugDirty: false });

    protected tickLabelGroupSelection = Selection.select<TransformableText<LabelNodeDatum>>(
        this.tickLabelGroup,
        TransformableText,
        false
    );

    protected readonly formatterCache: AxisLabelFormatterCache = createAxisLabelFormatterCache();

    protected get primaryLabel():
        | (NormalisedBaseAxisLabelOptions & {
              format?: string | Record<string, string> | AgTimeAxisFormattableLabelUnitFormat;
          })
        | undefined {
        return undefined;
    }

    protected get primaryTick(): NormalisedAxisTickOptions | undefined {
        return undefined;
    }

    /**
     * Returns the user-supplied label `format` specifier, or `undefined` if the axis's
     * label type does not carry one. Only formattable label subtypes (numeric, time,
     * formattable angle) declare `format` in `ag-charts-types`; per invariant I2 it is
     * not part of the base label type. Subclasses with format-bearing labels override
     * this hook; the base default is `undefined`.
     */
    protected getLabelFormat(): string | Record<string, string> | undefined {
        return undefined;
    }

    /**
     * Sibling of {@link getLabelFormat} for {@link primaryLabel}, used by axes with a
     * parent-level label tier (time-like axes). Default is `undefined`.
     */
    protected getPrimaryLabelFormat(): string | Record<string, string> | undefined {
        return undefined;
    }

    isCategoryLike(): boolean {
        return false;
    }

    defaultTickMinSpacing: number = Axis.defaultTickMinSpacing;

    readonly translation = { x: 0, y: 0 };

    protected readonly layout: Pick<AxisLayout, 'label'> & Partial<Pick<AxisLayout, 'labelThickness' | 'scrollbar'>> = {
        label: {
            fractionDigits: 0,
            spacing: 5,
            format: undefined,
            boxOffset: 0,
        },
        labelThickness: 0,
    };

    protected axisContext: AxisContext | undefined = undefined;
    private moduleContext?: DynamicContext<ChartAxisRegistry<AxisContext>>;

    protected readonly cleanup = new CleanupRegistry();

    constructor(
        protected readonly moduleCtx: DynamicContext<ChartRegistry>,
        id: AxisID,
        readonly scale: S,
        options: TOptions
    ) {
        this.id = id;
        this.options = options;
        scale.logger = moduleCtx.logger;
        // The property must stay absent when unsupplied so `'context' in axis` lets chart-level context fall through.
        const userContext = (options as { context?: unknown }).context;
        if (userContext !== undefined) {
            this.context = userContext;
        }
        this.syncOptionDerivedState(options);
        this.range = this.scale.range.slice() as [number, number];
        this.cleanup.register(
            this.moduleCtx.widgets.containerWidget.addListener('mousemove', (e) => this.onMouseMove(e)),
            this.moduleCtx.widgets.containerWidget.addListener('mouseleave', () => this.endHovering()),
            // The tick-layout cache key carries no font identity.
            this.moduleCtx.eventsHub.on('font:load', () => this.invalidateLayoutCache()),
            this.moduleCtx.formatManager.addListener('format-changed', () => this.invalidateLayoutCache())
        );
    }

    /**
     * Replace the axis options reference and re-derive any constructor-time
     * fields that depend on options. Called by `Chart.applyAxes` on the
     * matching-types update path so reactive `chart.update()` invocations
     * pick up changes to fields like `nice` instead of using values frozen
     * at axis construction.
     */
    applyOptions(options: TOptions): void {
        this.options = options;
        this.syncOptionDerivedState(options);
        // Tick layouts are cached by domain/range/nice, which do not capture label or tick option changes.
        this.invalidateLayoutCache();
    }

    private syncOptionDerivedState(options: TOptions): void {
        this.nice = (options as { nice?: boolean }).nice ?? true;
    }

    resetAnimation(_phase: ChartAnimationPhase) {
        // Override in classes
    }

    // Avoid removeTooltip() when no tooltip is shown: it interferes with SeriesAreaManager's tooltip updates.
    private isHovering = false;

    private onMouseMove(event: MouseWidgetEvent<'mousemove'>) {
        const node = this.tickLabelGroup.pickNode(event.canvasX, event.canvasY);
        const datum: LabelNodeDatum | undefined = node?.unsafeDatum;
        const { textUntruncated: title = undefined } = datum ?? {};

        if (title != null && title !== '') {
            this.moduleCtx.tooltipManager.updateTooltip(
                this.id,
                { canvasX: event.canvasX, canvasY: event.canvasY, showArrow: false },
                [{ type: 'structured', title }]
            );
            this.isHovering = true;
        } else {
            this.endHovering();
        }
    }

    private endHovering() {
        if (this.isHovering) {
            this.moduleCtx.tooltipManager.removeTooltip(this.id, undefined, true); // true = delayed
            this.isHovering = false;
        }
    }

    destroy() {
        this.moduleMap.destroy();
        this.moduleContext?.destroy();
        this.cleanup.flush();
    }

    private setScaleRange(visibleRange: [number, number]) {
        const { range: rr, scale } = this;
        const span = (rr[1] - rr[0]) / (visibleRange[1] - visibleRange[0]);
        const shift = span * visibleRange[0];
        const start = rr[0] - shift;

        scale.range = [start, start + span];
    }

    protected updateScale() {
        this.setScaleRange(this.visibleRange);
        this.notifyAxisPlugins('onScaleChange');
    }

    attachAxis(groups: AxisGroups) {
        groups.gridNode.appendChild(this.gridGroup);
        groups.axisNode.appendChild(this.axisGroup);
        groups.labelNode.appendChild(this.labelGroup);
        groups.overlayLowNode.appendChild(this.overlayLowGroup);
        groups.overlayMidNode.appendChild(this.overlayMidGroup);
        groups.overlayHighNode.appendChild(this.overlayHighGroup);
    }

    detachAxis() {
        this.gridGroup.remove();
        this.axisGroup.remove();
        this.labelGroup.remove();
        this.overlayLowGroup.remove();
        this.overlayMidGroup.remove();
        this.overlayHighGroup.remove();
    }

    attachLabel(axisLabelNode: Node) {
        this.labelGroup.append(axisLabelNode);
    }

    range: [number, number] = [0, 1];
    visibleRange: [number, number] = [0, 1];

    /**
     * Checks if a point or an object is in range.
     * @param value A point (or object's starting point).
     * @param tolerance Expands the range on both ends by this amount.
     */
    inRange(value: number, tolerance = 0): boolean {
        const [min, max] = findMinMax(this.range);
        return value >= min - tolerance && value <= max + tolerance;
    }

    /**
     * Get a point's overflow on the range, expanded to include the non-visible range.
     * @param value Point
     * @returns Overflow
     */
    getRangeOverflow(value: number): number {
        const { range: rr, visibleRange: vr } = this;
        const size = (rr[1] - rr[0]) / (vr[1] - vr[0]);
        const [min, max] = findMinMax([rr[0] - size * vr[0], rr[0] - size * vr[0] + size]);

        if (value < min) return value - min;
        if (value > max) return value - max;
        return 0;
    }

    protected onGridLengthChange(value: number, prevValue: number) {
        // Was visible and now invisible, or was invisible and now visible.
        if ((prevValue ^ value) !== 0) {
            this.onGridVisibilityChange();
        }
        this.notifyAxisPlugins('onGridChange');
    }

    protected onGridVisibilityChange() {}

    /**
     * Creates/removes/updates the scene graph nodes that constitute the axis.
     */
    update() {
        this.formatterBoundSeries.clear();

        this.updatePosition();
        this.updateSelections();

        this.gridLineGroup.visible = this.options.gridLine.enabled && !this.hasNoSeriesData();

        this.updateLabels();
        this.notifyAxisPlugins('onAxisUpdate');
    }

    protected getLabelStyles(
        params: {
            value: unknown;
            formattedValue: NormalisedTextOrSegments | undefined;
            depth?: number;
            index?: number;
        },
        additionalStyles?: AgBaseAxisLabelStyleOptions,
        label: NormalisedBaseAxisLabelOptions = this.options.label
    ) {
        const defaultStyle = {
            border: label.border,
            color: label.color,
            cornerRadius: label.cornerRadius,
            fill: label.fill,
            fillOpacity: label.fillOpacity,
            fontFamily: label.fontFamily,
            fontSize: label.fontSize,
            fontStyle: label.fontStyle,
            fontWeight: label.fontWeight,
            lineHeight: label.lineHeight,
            padding: label.padding,
            spacing: label.spacing,
        } satisfies Normalised<AgBaseAxisLabelStyleOptions, 'fontSize' | 'fontFamily' | 'spacing'>;
        let stylerOutput: AgBaseAxisLabelStyleOptions | undefined;
        if (label.itemStyler) {
            const lineHeight = drawnLineHeight(label);
            stylerOutput = this.cachedCallWithContext(label.itemStyler, {
                ...params,
                ...defaultStyle,
                lineHeight,
            });
            if (stylerOutput) stylerOutput = stylerLineHeightOverrides(stylerOutput, label, lineHeight);
        }
        // OPTIMIZATION: with nothing to merge over it, `defaultStyle` is already the resolved style.
        if (stylerOutput == null && additionalStyles == null) return defaultStyle;
        const merged = mergeDefaults(stylerOutput, additionalStyles, defaultStyle);
        return {
            border: merged.border,
            color: merged.color,
            cornerRadius: merged.cornerRadius,
            fill: merged.fill,
            fillOpacity: merged.fillOpacity,
            fontFamily: merged.fontFamily,
            fontSize: merged.fontSize,
            fontStyle: merged.fontStyle,
            fontWeight: merged.fontWeight,
            lineHeight: merged.lineHeight,
            padding: merged.padding,
            spacing: merged.spacing,
        } satisfies Normalised<AgBaseAxisLabelStyleOptions, 'fontSize' | 'fontFamily' | 'spacing'>;
    }

    /** See {@link AxisLayout.label.boxOffset}. Only axes that offset a boxed tick label report one. */
    protected getLabelBoxOffset(): number {
        return 0;
    }

    /** See {@link AxisContext.valueTickSize}. */
    protected valueTickSize(_infer?: boolean): AxisValueTickSize | undefined {
        return undefined;
    }

    protected getTickSize(tick: { enabled: boolean; size: number } = this.options.tick) {
        return tick.enabled ? tick.size : 0;
    }

    protected getTickSpacing(tick: { enabled: boolean } = this.options.tick) {
        if (!tick.enabled) return 0;

        const scrollbar = this.chartLayout?.scrollbars?.[this.id];
        if (!scrollbar?.enabled || scrollbar.placement !== 'inner') return 0;

        return scrollbar.tickSpacing ?? 0;
    }

    processData() {
        if (this.retainsTickLayoutAcrossData()) {
            this.tickDatumsStale = true;
        } else {
            this.invalidateLayoutCache();
        }

        const { includeInvisibleDomains, boundSeries, direction } = this;
        const visibleSeries = includeInvisibleDomains ? boundSeries : boundSeries.filter((s) => s.isEnabled());
        const domains = visibleSeries.map((series) => series.getDomain(direction));
        this.setDomains(...domains);
    }

    /** Whether the tick layout is fully determined by the domain, range and options, and not by the series data. */
    protected get tickLayoutIgnoresData(): boolean {
        return false;
    }

    private get titleOptions() {
        return (this.options as { title?: { text?: string; formatter?: unknown } }).title;
    }

    private retainsTickLayoutAcrossData(): boolean {
        const { formatter, itemStyler } = this.options.label;
        // Category objects mutated in place compare equal to themselves, so their labels would never be measured again.
        return (
            this.tickLayoutIgnoresData &&
            formatter == null &&
            itemStyler == null &&
            this.titleOptions?.formatter == null &&
            this.moduleCtx.formatManager.formatter == null &&
            cachedDomainIsPrimitive(this.unzoomedTickLayoutCache) &&
            cachedDomainIsPrimitive(this.tickLayoutCache)
        );
    }

    getDomainExtentsNice(): [boolean, boolean] {
        return [this.nice, this.nice];
    }

    protected animatable = true;
    setDomains(...domains: DomainWithMetadata<D>[]) {
        let normalizedDomain: DomainWithMetadata<D>;
        let animatable: boolean;
        if (domains.length > 0) {
            const result = this.scale.normalizeDomains(...domains);
            // After normalization, ordinal time domains are always sorted ascending
            normalizedDomain = { domain: result.domain, sortMetadata: { sortOrder: 1 } };
            animatable = result.animatable;
        } else {
            // Series (or all series in a group) hidden
            // There could be multiple axes, so we still consider this to be animatable
            normalizedDomain = { domain: [] };
            animatable = true;
        }

        this.dataDomain = this.normaliseDataDomain(normalizedDomain);
        this.allowNull = this.dataDomain.domain.some(function (v) {
            return v == null;
        });

        if (this.options.reverse) {
            this.dataDomain = { ...this.dataDomain, domain: this.dataDomain.domain.toReversed() };
        }

        this.animatable = animatable;
    }

    protected chartLayout?: ChartLayout;
    private unzoomedTickLayoutCache: TickLayoutCache<D, TickLayoutMeta> | undefined;
    calculateDomain(
        initialPrimaryTickCount?: AxisPrimaryTickCount,
        chartLayoutKey: string = 'none',
        sizeLimit?: number
    ) {
        const {
            dataDomain: { domain },
            scale,
            gridLength,
            gridPadding,
            seriesAreaPadding,
        } = this;
        const range = this.copyRange();
        const visibleRange = [0, 1] as [number, number];

        const nice = this.getDomainExtentsNice();

        this.updateScale();

        const { unzoomedTickLayoutCache } = this;
        const key: TickLayoutCacheKey<D, TickLayoutMeta> = {
            domain,
            range,
            nice,
            gridLength,
            gridPadding,
            seriesAreaPadding,
            visibleRange,
            initialPrimaryTickCount,
            chartLayoutKey,
            sizeLimit,
        };
        let unzoomedTickLayout: TickLayout<D, TickLayoutMeta>;
        let unzoomedReused: boolean;
        if (unzoomedTickLayoutCache == null || !tickLayoutCacheValid(unzoomedTickLayoutCache, key)) {
            const scaleRange = scale.range;
            this.setScaleRange([0, 1]);
            // Band geometry reads `scale.step` after tick generation has restored the scale's domain.
            scale.domain = domain;

            const kept = this.keepTickLayoutForRoom(unzoomedTickLayoutCache, key);
            const niceMode = nice.map((n) => (n ? NiceMode.TickAndDomain : NiceMode.Off));
            unzoomedTickLayout = kept ?? this.calculateTickLayout(domain, niceMode, [0, 1], initialPrimaryTickCount);
            unzoomedReused = kept != null;

            scale.range = scaleRange;

            this.unzoomedTickLayoutCache = { ...key, tickLayout: unzoomedTickLayout };
        } else {
            unzoomedTickLayout = unzoomedTickLayoutCache.tickLayout;
            // So that later passes compare the same array by reference, not element by element.
            unzoomedTickLayoutCache.domain = domain;
            unzoomedReused = true;
        }

        this.updateScale();

        scale.domain = unzoomedTickLayout.niceDomain;

        return { unzoomedTickLayout, unzoomedReused, domain: scale.domain };
    }

    private copyRange(): [number, number] {
        const [start, end] = this.range;
        return [start, end];
    }

    private tickLayoutCache: TickLayoutCache<D, TickLayoutMeta> | undefined;
    protected tickLayout: TickLayoutMeta | undefined = undefined;
    private tickDatumsStale = false;

    /** A cached layout that holds in the new room, given that only the room differs from its key. */
    private keepTickLayoutForRoom(
        cache: TickLayoutCache<D, TickLayoutMeta> | undefined,
        key: TickLayoutCacheKey<D, TickLayoutMeta>
    ): TickLayout<D, TickLayoutMeta> | undefined {
        if (cache == null) return;
        const { tickLayout } = cache;
        if (tickLayout.layout == null || !tickLayoutCacheValidForRoom(cache, key)) return;
        const kept = this.reuseTickLayoutForRoom(tickLayout.layout);
        return kept == null ? undefined : { ...tickLayout, layout: kept };
    }

    /** `layout` laid out again in a room of a different size, or `undefined` if the room may change it. */
    protected reuseTickLayoutForRoom(_layout: TickLayoutMeta): TickLayoutMeta | undefined {
        return undefined;
    }

    /** Sets the axis state that calculating `layout` set as a side effect, which a reused layout doesn't set again. */
    protected restoreTickLayoutState(_layout: TickLayoutMeta): void {}

    /** A copy of `layout` whose datums are new objects, so that the nodes bound to them animate as updated, not added. */
    protected refreshTickDatums(layout: TickLayoutMeta): TickLayoutMeta {
        return layout;
    }

    calculateLayout(
        initialPrimaryTickCount?: AxisPrimaryTickCount,
        chartLayout?: ChartLayout
    ): {
        primaryTickCount?: AxisPrimaryTickCount;
        bbox?: BBox;
    } {
        this.chartLayout = chartLayout;
        const chartLayoutKey = this.getChartLayoutCacheKey(chartLayout);

        const { visibleRange } = this;
        const unzoomed = visibleRange[0] === 0 && visibleRange[1] === 1;
        const { unzoomedTickLayout, unzoomedReused, domain } = this.calculateDomain(
            initialPrimaryTickCount,
            chartLayoutKey,
            chartLayout?.sizeLimit
        );

        const nice = this.getDomainExtentsNice();

        let tickLayout: TickLayout<D, TickLayoutMeta>;
        let reused: boolean;
        if (unzoomed) {
            tickLayout = unzoomedTickLayout;
            reused = unzoomedReused;
        } else {
            const { gridLength, gridPadding, seriesAreaPadding } = this;
            const niceMode = nice.map((n) => (n ? NiceMode.TicksOnly : NiceMode.Off));
            const { tickLayoutCache } = this;
            const key: TickLayoutCacheKey<D, TickLayoutMeta> = {
                domain,
                range: this.copyRange(),
                nice,
                gridLength,
                gridPadding,
                seriesAreaPadding,
                visibleRange,
                initialPrimaryTickCount,
                chartLayoutKey,
                sizeLimit: chartLayout?.sizeLimit,
            };
            if (tickLayoutCache == null || !tickLayoutCacheValid(tickLayoutCache, key)) {
                const kept = this.keepTickLayoutForRoom(tickLayoutCache, key);
                tickLayout = kept ?? this.calculateTickLayout(domain, niceMode, visibleRange, initialPrimaryTickCount);

                this.tickLayoutCache = { ...key, tickLayout };
                reused = kept != null;
            } else {
                tickLayout = tickLayoutCache.tickLayout;
                tickLayoutCache.domain = domain;
                reused = true;
            }
        }

        const { rawTickCount: zoomedTickCount = 0, fractionDigits, bbox } = tickLayout;
        const unzoomedTickCount = unzoomedTickLayout.rawTickCount ?? 0;

        const primaryTickCount: AxisPrimaryTickCount | undefined =
            zoomedTickCount !== 0 && unzoomedTickCount !== 0
                ? { zoomed: zoomedTickCount, unzoomed: unzoomedTickCount }
                : undefined;

        if (tickLayout.layout != null) {
            this.restoreTickLayoutState(tickLayout.layout);
            if (reused && this.tickDatumsStale) {
                // Written back so that later passes of this update bind the same datums.
                tickLayout.layout = this.refreshTickDatums(tickLayout.layout);
            }
        }
        this.tickDatumsStale = false;
        this.tickLayout = tickLayout.layout;
        this.layout.label = {
            fractionDigits: fractionDigits,
            spacing: this.options.label.spacing,
            format: this.getLabelFormat(),
            boxOffset: this.getLabelBoxOffset(),
        };

        this.notifyAxisPlugins('onAxisLayout');

        return { primaryTickCount, bbox };
    }

    private invalidateLayoutCache() {
        this.unzoomedTickLayoutCache = undefined;
        this.tickLayoutCache = undefined;
        this.tickLayout = undefined;
    }

    private getChartLayoutCacheKey(chartLayout?: ChartLayout): string {
        if (chartLayout == null) return 'none';
        const { padding, alongBounds } = chartLayout;
        const scrollbar = chartLayout.scrollbars?.[this.id];
        const scrollbarKey = scrollbar?.enabled
            ? `${scrollbar.placement}:${scrollbar.spacing}:${scrollbar.thickness}:${scrollbar.tickSpacing}`
            : 'none';
        return `${padding.top}:${padding.right}:${padding.bottom}:${padding.left}:${scrollbarKey}:${alongBounds}`;
    }

    abstract calculateTickLayout(
        domain: D[],
        niceMode: NiceMode[],
        visibleRange: [number, number],
        primaryTickCount?: AxisPrimaryTickCount
    ): {
        niceDomain: D[];
        tickDomain: D[];
        ticks: D[];
        rawTickCount: number | undefined;
        fractionDigits: number;
        timeInterval: AnyTimeInterval | undefined;
        bbox?: BBox;
    };

    abstract hasDefinedDomain(): boolean;

    protected updatePosition() {
        const { gridGroup, overlayLowGroup, overlayMidGroup, overlayHighGroup, translation } = this;
        const translationX = Math.floor(translation.x);
        const translationY = Math.floor(translation.y);

        gridGroup.setProperties({ translationX, translationY });
        overlayLowGroup.setProperties({ translationX, translationY });
        overlayMidGroup.setProperties({ translationX, translationY });
        overlayHighGroup.setProperties({ translationX, translationY });
    }

    private getOverlayGroup(slot: 'low' | 'mid' | 'high'): TransformableGroup<never> {
        if (slot === 'low') return this.overlayLowGroup;
        if (slot === 'mid') return this.overlayMidGroup;
        return this.overlayHighGroup;
    }

    collectPluginPadding(padding: ChartSidePadding) {
        for (const module of this.moduleMap.modules()) {
            (module as Partial<AxisPluginModuleInstance>).collectChartPadding?.(padding);
        }
    }

    /**
     * Generic dispatch that fans an axis-lifecycle phase out to every {@link AxisPluginModuleInstance}
     * registered in the module map. Plugins read whatever live state they need from {@link AxisContext}.
     */
    protected notifyAxisPlugins(method: 'onAxisUpdate' | 'onAxisLayout' | 'onScaleChange' | 'onGridChange') {
        for (const module of this.moduleMap.modules()) {
            (module as Partial<AxisPluginModuleInstance>)[method]?.();
        }
    }

    protected abstract updateSelections(): void;

    protected abstract updateLabels(): void;

    abstract tickFormatParams(
        domain: D[],
        ticks: D[],
        fractionDigits: number | undefined,
        timeInterval: AgTimeInterval | AgTimeIntervalUnit | undefined
    ): AxisTickFormatParams;

    abstract datumFormatParams(
        value: any,
        params: FormatDatumParams,
        fractionDigits: number | undefined,
        timeInterval: AgTimeInterval | AgTimeIntervalUnit | undefined,
        dateStyle: 'long' | 'component'
    ): FormatterParams<any>;

    // For formatting (nice rounded) tick values.
    tickFormatter(
        domain: D[],
        ticks: D[],
        primary: boolean,
        inputFractionDigits?: number,
        inputTimeInterval?: AgTimeInterval | AgTimeIntervalUnit,
        dateStyle: DateFormatterStyle = 'long'
    ): (value: any, index: number, depth?: number) => NormalisedTextOrSegments {
        const { moduleCtx } = this;
        const label = this.options.label;
        const { formatManager } = moduleCtx;
        const primaryLabel = primary ? this.primaryLabel : undefined;

        const tickFormatParams = this.tickFormatParams(domain, ticks, inputFractionDigits, inputTimeInterval);
        const boundSeries = this.formatterBoundSeries.get();

        let fractionDigits: number | undefined;
        let timeInterval: AgTimeInterval | undefined;
        let truncateDate: 'year' | 'month' | 'day' | undefined;
        if (tickFormatParams.type === 'number') {
            fractionDigits = tickFormatParams.fractionDigits;
        } else if (tickFormatParams.type === 'date') {
            const { unit, step, epoch } = tickFormatParams;
            timeInterval = { unit, step, epoch };
            truncateDate = tickFormatParams.truncateDate;
        }

        // The serialization required for caching is too slow for large category domains
        const f = this.uncachedCallWithContext.bind(this);

        const params: FormatDatumParams = {
            datum: undefined,
            seriesId: undefined,
            legendItemName: undefined,
            key: undefined,
            source: 'axis-label',
            property: this.getFormatterProperty(),
            domain,
            boundSeries,
        };

        const currentLabel = primaryLabel ?? label;
        const labelFormat = this.getLabelFormat();
        const specifier = primary ? labelFormat : undefined;

        // Allow null formatting if the domain contains null values (implies allowNullKeys was set on a series)
        const { allowNull } = this;

        const options = {
            specifier: FormatManager.mergeSpecifiers(this.getPrimaryLabelFormat(), labelFormat),
            truncateDate,
            allowNull,
        };

        const formatterCache = this.formatterCache;
        return (value: any, index: number, depth?: number): NormalisedTextOrSegments => {
            const formatParams = this.datumFormatParams(value, params, fractionDigits, timeInterval, dateStyle);
            // For time axis, the datum is aligned. However, for ticks, we don't want to align the datum.
            formatParams.value = value;
            if (depth != null) {
                (formatParams as CategoryFormatterParams<unknown, unknown>).depth = depth;
            }

            return (
                formatAxisLabelValue(currentLabel, formatterCache, f, formatParams, index, {
                    specifier,
                    dateStyle,
                    truncateDate,
                    depth,
                }) ??
                formatManager.format(f, formatParams, options) ??
                formatManager.defaultFormat(formatParams, options)
            );
        };
    }

    // For formatting arbitrary values between the ticks.
    formatDatum(
        contextProvider: { context?: unknown },
        value: any,
        source: 'tooltip' | 'series-label',
        seriesId: string,
        legendItemName: string | undefined,
        datum: any,
        key: string
    ): string;
    formatDatum<Params extends object>(
        contextProvider: { context?: unknown } | undefined,
        value: any,
        source: 'crosshair' | 'annotation-label',
        seriesId: undefined,
        legendItemName: undefined,
        datum: undefined,
        key: undefined,
        domain: undefined,
        label?: AxisFormattableLabel<Params, FormatterParams<any>>,
        params?: undefined,
        allowNull?: boolean
    ): string;
    formatDatum<Params extends object>(
        contextProvider: { context?: unknown } | undefined,
        value: any,
        source: 'tooltip' | 'series-label',
        seriesId: string,
        legendItemName: string | undefined,
        datum: any,
        key: string,
        domain: any[],
        label: AxisFormattableLabel<Params>,
        labelParams: Params
    ): string;
    formatDatum(
        contextProvider: { context?: unknown } | undefined,
        input: any,
        source: Exclude<AnyFormatterSource, 'axis-label' | 'gradient-legend'>,
        seriesId?: string,
        legendItemName?: string,
        datum?: any,
        key?: string,
        domain?: any[],
        label?: AxisFormattableLabel<any>,
        params?: any,
        allowNull?: boolean
    ): NormalisedTextOrSegments {
        // Handle null/undefined values with empty string unless allowNull is true (for formatter access)
        if (input == null && !allowNull) return '';

        const { formatManager } = this.moduleCtx;
        const formatParams = this.datumFormatterParams(input, source, seriesId, legendItemName, datum, key, domain);
        const { type, value } = formatParams;

        const f = this.createCallWithContext(contextProvider);

        // Formatting an arbitrary datum rather than a rendered tick, so there is no tick index to hand the
        // label formatter. Where the value is one this axis stacks in rows — `grouped-category` — the tick
        // it belongs to does carry an identity, and the formatter must see the same one a click reports.
        // Resolving it means scanning the tick data, so this stays inside the branch that consumes it:
        // formatting a datum runs on every pointer move that moves a crosshair.
        const formatWithAxisLabel = () => {
            const identity = this.options.label.formatter == null ? undefined : this.resolveTickIdentity(value);
            const rowIdentity = identity?.depth == null ? undefined : identity;
            return formatAxisLabelValue(
                this.options.label,
                this.formatterCache,
                f,
                formatParams,
                rowIdentity?.index ?? Number.NaN,
                // Only the callback is told the depth. `formatParams` keeps none, so the default
                // formatting a tooltip or crosshair falls back to stays the whole joined path.
                rowIdentity && { depth: rowIdentity.depth, dateStyle: undefined, truncateDate: undefined }
            );
        };

        const result =
            label?.formatValue(f, type, value, params ?? formatParams) ??
            formatManager.format(f, formatParams, { allowNull }) ??
            formatWithAxisLabel() ??
            formatManager.defaultFormat(formatParams);

        return isArray(result) ? result : String(result);
    }

    private datumFormatterParams(
        input: any,
        source: Exclude<AnyFormatterSource, 'axis-label' | 'gradient-legend'>,
        seriesId?: string,
        legendItemName?: string,
        datum?: any,
        key?: string,
        domain: any[] = this.dataDomain.domain
    ) {
        let inputFractionDigits: number | undefined;
        switch (source) {
            case 'crosshair':
            case 'annotation-label':
                inputFractionDigits = this.layout.label.fractionDigits + 1;
                break;
            case 'series-label':
                inputFractionDigits = 2;
                break;
            case 'tooltip':
                inputFractionDigits = 3;
                break;
            case 'legend-label':
                inputFractionDigits = undefined;
                break;
        }

        return this.datumFormatParams(
            input,
            {
                source,
                datum,
                seriesId,
                legendItemName,
                key,
                property: this.getFormatterProperty(),
                domain,
                boundSeries: this.formatterBoundSeries.get(),
            },
            inputFractionDigits,
            undefined,
            'long'
        );
    }

    /** See {@link AxisContext.formatWithCrosshairLabel}. */
    private formatWithCrosshairLabel(input: unknown): string | undefined {
        const label = this.getModuleMap().getModule<AxisFormattableLabel<any, any>>('crosshair');
        if (label == null || input == null) return undefined;

        const formatParams = this.datumFormatterParams(input, 'crosshair');
        const { type, value } = formatParams;
        const text = label.formatValue(this.createCallWithContext(undefined), type, value, formatParams);
        return text == null ? undefined : toPlainText(text);
    }

    getBBox(): BBox {
        return this.axisGroup.getBBox();
    }

    /** Canvas bounds of the area that pointer interactions treat as this axis. */
    protected getCanvasBounds(): BBox {
        return Transformable.toCanvas(this.axisGroup);
    }

    hasVisibleSeries() {
        return this.boundSeries.some((s) => s.isEnabled());
    }

    /**
     * Whether the chart as a whole resolves to nothing renderable — the state it raises its no-data
     * overlay in, so gridlines drawn behind it would contradict it. Every axis reads the same
     * chart-wide verdict, so a series that resolves to nothing cannot take the grid off its own axis
     * while a populated series elsewhere keeps the chart displayed. Legend-hidden series are excluded:
     * their `hasData` depends on whether they have ever been processed, which would make the grid
     * flip on a toggle round-trip.
     */
    private hasNoSeriesData() {
        let enabledCount = 0;
        for (const series of this.moduleCtx.chartService.series) {
            if (!series.isEnabled()) continue;
            if (series.hasData) return false;
            enabledCount++;
        }
        return enabledCount > 0;
    }

    clipTickLines(x: number, y: number, width: number, height: number) {
        this.tickLineGroup.setClipRect(new BBox(x, y, width, height));
    }

    clipGrid(x: number, y: number, width: number, height: number) {
        this.gridGroup.setClipRect(new BBox(x, y, width, height));
    }

    private readonly formatterBoundSeries = new WeakCache<AgAxisBoundSeries[]>(() => {
        const { direction, boundSeries } = this;
        return deepFreeze(
            boundSeries.flatMap((series) => (this.isProfiledBy(series) ? [] : series.getFormatterContext(direction)))
        );
    });

    /** A profile describes the values of other series along its key axis, so that axis formats for them. */
    private isProfiledBy(series: ChartAxis['boundSeries'][number]) {
        return series.isProfile?.() === true && series.resolveKeyDirection(this.direction) === ChartAxisDirection.X;
    }

    private getFormatterProperty(): FormatterPropertyType {
        const { direction, boundSeries } = this;
        let resolvedDirection = direction;
        for (const series of boundSeries) {
            if (this.isProfiledBy(series)) continue;
            const seriesResolvedDirection = series.resolveKeyDirection(direction);
            if (seriesResolvedDirection !== direction) {
                resolvedDirection = seriesResolvedDirection;
                break;
            }
        }

        return resolvedDirection;
    }

    protected getTitleFormatterParams(domain: D[]) {
        const { direction } = this;
        const boundSeries = this.formatterBoundSeries.get();
        return { domain, direction, boundSeries, defaultValue: this.titleOptions?.text };
    }

    protected normaliseDataDomain(d: DomainWithMetadata<D>): { domain: D[]; clipped: boolean } {
        return { domain: [...d.domain], clipped: false };
    }

    private pickComputationEnabled = true;

    setPickComputationEnabled(enabled: boolean): void {
        this.pickComputationEnabled = enabled;
    }

    protected isPickComputationEnabled(): boolean {
        return this.pickComputationEnabled;
    }

    protected getLayoutTranslation(): { x: number; y: number } {
        return this.translation;
    }

    protected get continuous(): boolean {
        return ContinuousScale.is(this.scale) || DiscreteTimeScale.is(this.scale);
    }

    getLayoutState(): AxisLayout {
        return {
            id: this.id,
            rect: this.getBBox(),
            translation: this.getLayoutTranslation(),
            gridPadding: this.gridPadding,
            seriesAreaPadding: this.seriesAreaPadding,
            tickSize: this.getTickSize(),
            direction: this.direction,
            domain: this.dataDomain.domain,
            scale: this.scale,
            ...this.layout,
        };
    }

    private readonly moduleMap = new ModuleMap();

    getModuleMap() {
        return this.moduleMap;
    }

    getUpdateTypeOnResize() {
        return ChartUpdateType.PERFORM_LAYOUT;
    }

    createModuleContext(): DynamicContext<ChartAxisRegistry<AxisContext>> {
        this.axisContext ??= this.createAxisContext();
        this.moduleContext ??= this.moduleCtx.child<{ parent: AxisContext }>().constant('parent', this.axisContext);
        return this.moduleContext;
    }

    createAxisContext(): AxisContext {
        const axis = this;
        const { scale } = this;
        return {
            caller: this,
            // A getter, not a snapshot: `applyOptions` swaps the options reference on update, so
            // listeners added or removed by a later `chart.update()` must be picked up.
            get listeners() {
                return axis.userListeners;
            },
            axisId: this.id,
            get userAxisId() {
                // Assigned by `Chart.applyAxes` after construction, so read it lazily.
                return axis.userKey;
            },
            axisType: this.type,
            scale: this.scale,
            direction: this.direction,
            continuous: this.continuous,
            get mirrored() {
                return axis.mirrored;
            },
            get reverse() {
                return axis.options.reverse;
            },
            get gridLength() {
                return axis.gridLength;
            },
            get gridPadding() {
                return axis.gridPadding;
            },
            get range() {
                return axis.range;
            },
            get labelRoom() {
                return axis.labelRoom;
            },
            get seriesAreaVisible() {
                return axis.seriesAreaVisible;
            },
            get interactionEnabled() {
                return axis.interactionEnabled;
            },
            hasDefinedDomain: () => this.hasDefinedDomain(),
            hasVisibleSeries: () => this.hasVisibleSeries(),
            getCanvasBounds: () => this.getCanvasBounds(),
            getBoundedSeries: () => this.formatterBoundSeries.get(),
            seriesKeyProperties: () =>
                this.boundSeries.reduce((keys, series) => {
                    const seriesKeys = series.getKeyProperties(this.direction);
                    for (const key of seriesKeys) {
                        keys.add(key);
                    }
                    return keys;
                }, new Set<string>()),
            seriesIds: () => this.boundSeries.map((series) => series.id),
            scaleInvert: (val) => scale.invert(val, true),
            formatScaleValue: (value, source, label) => {
                const { allowNull } = this;
                label ??=
                    source === 'crosshair'
                        ? this.getModuleMap().getModule<AxisFormattableLabel<any, any>>('crosshair')
                        : undefined;
                return this.formatDatum(
                    undefined,
                    value,
                    source,
                    undefined,
                    undefined,
                    undefined,
                    undefined,
                    undefined,
                    label,
                    undefined,
                    allowNull
                );
            },
            formatWithCrosshairLabel: (value) => this.formatWithCrosshairLabel(value),
            valueTickSize: (infer) => this.valueTickSize(infer),
            attachLabel: (node: Node) => this.attachLabel(node),
            attachAxisOverlay: (group, slot) => this.getOverlayGroup(slot).appendChild(group),
            inRange: (value, tolerance) => this.inRange(value, tolerance),
            getRangeOverflow: (value) => this.getRangeOverflow(value),
            pickValue: (point) => this.pickValue(point),
            pickBand: (point) => this.pickBand(point),
            measureBand: (value) => this.measureBand(value),
            getA11YTickData: () => this.getA11YTickData(),
        };
    }

    protected getA11YTickData(): AxisA11YTickData[] {
        const axisBounds = this.getCanvasBounds();
        const origin = this.getLayoutTranslation();
        const vertical = this.isVertical();
        const outwardSign = getAxisLabelSideFlag(this.mirrored) * (vertical ? 1 : -1);
        const axisLine = vertical ? origin.x : origin.y;
        const alongOrigin = vertical ? origin.y : origin.x;
        let [crossMin, crossMax] = vertical
            ? [axisBounds.x, axisBounds.x + axisBounds.width]
            : [axisBounds.y, axisBounds.y + axisBounds.height];
        const [rangeMin, rangeMax] = findMinMax(this.range);

        // The title has its own proxy, so the tick buttons stop short of it.
        const titleBounds = this.getA11YTitleBounds();
        if (titleBounds != null) {
            const titleStart = vertical ? titleBounds.x : titleBounds.y;
            const titleEnd = titleStart + (vertical ? titleBounds.width : titleBounds.height);
            if (titleStart >= axisLine) {
                crossMax = Math.min(crossMax, titleStart);
            } else if (titleEnd <= axisLine) {
                crossMin = Math.max(crossMin, titleEnd);
            }
        }

        const labels = new Map<
            string,
            { text: string; bbox: BBox; rotated?: { bbox: BBox; rotation: AxisA11YFocusRotation } }
        >();
        if (this.tickLabelGroup.visible) {
            const { a11yTempText, tickLabelGroup } = this;
            for (const node of this.tickLabelGroupSelection.nodes()) {
                const { datum } = node;
                if (datum == null || !node.visible || !datum.visible) continue;
                if (this.tickLabelGroupSelection.isGarbage(node)) continue;
                // Measured from the datum, not the node, which may still be animating towards it.
                a11yTempText.setProperties(datum);
                a11yTempText.textAlign = datum.textAlign ?? 'center';
                a11yTempText.setBoxing(datum);
                const bbox = a11yTempText.getBBox();
                if (bbox == null) continue;
                labels.set(datum.tickId, {
                    text: datum.textUntruncated ?? toPlainText(datum.text),
                    bbox: Transformable.toCanvas(tickLabelGroup, bbox),
                    rotated: isQuarterTurn(datum.rotation)
                        ? undefined
                        : this.getA11YRotatedLabel(datum, a11yTempText.computeBBoxWithoutTransforms()),
                });
            }
        }

        // Rows (depths) are laid out in visual order, so keyboard navigation follows the axis.
        const ticks: AxisPickDatum[] = this.pickTickData.toSorted((a, b) => {
            const depthDiff = (a.depth ?? 0) - (b.depth ?? 0);
            return depthDiff === 0 ? a.along[0] - b.along[0] : depthDiff;
        });

        const groupPercentage: number | undefined = this.isCategoryLike() ? 0.5 : undefined;
        const result: AxisA11YTickData[] = [];
        for (let i = 0; i < ticks.length; i++) {
            const tick = ticks[i];
            if (tick.along[1] < rangeMin || tick.along[0] > rangeMax) continue;
            const label = tick.tickId == null ? undefined : labels.get(tick.tickId);

            // A point tick covers the span `resolvePickDatum` resolves to it: halfway to its neighbours in the row.
            let [alongStart, alongEnd] = tick.along;
            if (alongStart === alongEnd) {
                const prev = ticks[i - 1];
                const next = ticks[i + 1];
                const sameRow = (other: AxisPickDatum | undefined) => other != null && other.depth === tick.depth;
                alongStart = sameRow(prev) ? (prev.along[1] + alongStart) / 2 : rangeMin;
                alongEnd = sameRow(next) ? (next.along[0] + alongEnd) / 2 : rangeMax;
            }
            alongStart = alongOrigin + Math.max(alongStart, rangeMin);
            alongEnd = alongOrigin + Math.min(alongEnd, rangeMax);

            let crossStart = crossMin;
            let crossEnd = crossMax;
            if (tick.cross != null) {
                const [c0, c1] = [axisLine + outwardSign * tick.cross[0], axisLine + outwardSign * tick.cross[1]];
                crossStart = Math.max(crossMin, Math.min(c0, c1));
                crossEnd = Math.min(crossMax, Math.max(c0, c1));
            }

            const alongSize = Math.max(0, alongEnd - alongStart);
            const crossSize = Math.max(0, crossEnd - crossStart);
            let focusBounds = vertical
                ? new BBox(crossStart, alongStart, crossSize, alongSize)
                : new BBox(alongStart, crossStart, alongSize, crossSize);
            let focusRotation: AxisA11YFocusRotation | undefined;
            // An axis-aligned box around a slanted label overlaps its neighbours, so outline the label itself.
            if (label?.rotated != null) {
                const { bbox, rotation } = label.rotated;
                focusBounds = bbox.clone();
                focusRotation = {
                    angle: rotation.angle,
                    originX: rotation.originX - axisBounds.x,
                    originY: rotation.originY - axisBounds.y,
                };
            } else if (label != null) {
                focusBounds = BBox.merge([focusBounds, label.bbox]);
            }
            focusBounds.translate(-axisBounds.x, -axisBounds.y);

            const formattedValue = tick.formattedValue == null ? undefined : toPlainText(tick.formattedValue);
            // Use `||` instead of `??` : We want to ignore both undefined and empty strings
            // eslint-disable-next-line @typescript-eslint/strict-boolean-expressions,@typescript-eslint/prefer-nullish-coalescing
            const ariaLabel = label?.text || tick.text || formattedValue || this.formatA11YTickValue(tick.value);
            result.push({
                index: tick.index,
                value: tick.value,
                depth: tick.depth,
                groupPercentage,
                ariaLabel,
                focusBounds,
                focusRotation,
            });
        }
        return result;
    }

    /** A label's un-rotated box and its rotation, both in canvas space. */
    private getA11YRotatedLabel(datum: LabelNodeDatum, localBBox: BBox | undefined) {
        if (localBBox == null) return undefined;
        const { tickLabelGroup } = this;
        const { canvasX, canvasY } = Transformable.toCanvasPoint(
            tickLabelGroup,
            datum.rotationCenterX,
            datum.rotationCenterY
        );
        return {
            bbox: Transformable.toCanvas(tickLabelGroup, localBBox),
            rotation: { angle: datum.rotation, originX: canvasX, originY: canvasY },
        };
    }

    /** Canvas bounds of the axis title at its laid-out position, if the axis shows one. */
    protected getA11YTitleBounds(): BBox | undefined {
        return undefined;
    }

    private formatA11YTickValue(value: unknown): string {
        const params = this.datumFormatParams(
            value,
            {
                source: 'crosshair',
                datum: undefined,
                seriesId: undefined,
                legendItemName: undefined,
                key: undefined,
                property: this.getFormatterProperty(),
                domain: this.dataDomain.domain,
                boundSeries: this.formatterBoundSeries.get(),
            },
            this.layout.label.fractionDigits,
            undefined,
            'long'
        );
        return this.moduleCtx.formatManager.defaultFormat(params);
    }

    pickValue(point: CanvasPoint): AxisValuePick | undefined {
        // One-Dimensional "Position" (all axes):
        // Canvas space is the only frame every caller shares, so the conversion to axis-local space happens here once.
        const origin = this.getLayoutTranslation();
        const localX = point.canvasX - origin.x;
        const localY = point.canvasY - origin.y;
        const vertical = this.isVertical();
        const position = vertical ? localY : localX;
        // Two-Dimensional "Cross Position" (Grouped Category):
        // Ticks stack outwards from the axis line, so only the distance from it selects a row. Measured
        // signed, towards the side the labels are on, and floored at zero: a point on the series-area side
        // of the line reads as the row against the line, so a click in the plot resolves to a leaf rather
        // than being folded onto whichever outer row it mirrors onto. Points beyond the outermost labels
        // need no ceiling — that row already extends to infinity.
        const outwardSign = getAxisLabelSideFlag(this.mirrored) * (vertical ? 1 : -1);
        const crossPosition = Math.max(0, outwardSign * (vertical ? localX : localY));

        const invertValue = unsafeInvert(this.scale, position);
        const scaleValue = unsafeClamp(this.scale, invertValue);
        const domain = unsafeDomain(this.scale);
        if (scaleValue == null || domain == null) {
            return undefined;
        }

        const picked = this.resolvePickDatum(position, crossPosition);
        const index = picked?.index ?? -1;

        // The axis-only additions to the base context-menu params, plus `caller` for `callWithContext`.
        type Rules = Omit<AgContextMenuGetItemsParamsAxis, keyof AgContextMenuGetItemsParamsAlways> &
            Pick<AxisValuePick, 'caller'>;
        const result: AxisValuePick = {
            caller: this,
            axisId: this.userKey,
            value: scaleValue,
            index,
            depth: picked?.depth,
            groupPercentage: this.pickGroupPercentage(scaleValue, position),
            direction: this.direction,
            boundSeries: this.formatterBoundSeries.get(),
            domain,
        } satisfies Rules;

        return result;
    }

    /**
     * Where `position` falls within the band of `value`, as a fraction of the band width — the measure
     * annotations and initial state accept, anchored on the band of `value` so the pair describes one point.
     */
    private pickGroupPercentage(value: AgAxisValue, position: number): number | undefined {
        const { scale } = this;
        if (!BandScale.is(scale)) return undefined;

        const bandStart = scale.convert(value);
        if (!Number.isFinite(bandStart)) return undefined;

        // Bands collapse to lines at `paddingInner: 1`, leaving the step as the only width.
        const width = scale.bandwidth === 0 ? scale.step : scale.bandwidth;
        return width === 0 ? 0 : (position - bandStart) / width;
    }

    protected setPickTickData(ticks: readonly Readonly<TickDatum>[], firstTickIndex = 0): void {
        // TickDatum.index is absolute, but the label formatter numbers ticks from 0, so rebase onto firstTickIndex.
        this.pickTickData = ticks.map(({ index, translation, tick, tickId, tickLabel, textUntruncated }) => ({
            index: index - firstTickIndex,
            value: tick,
            tickId,
            text: textUntruncated ?? (tickLabel == null ? undefined : toPlainText(tickLabel)),
            along: [translation, translation] as const,
        }));
    }

    /**
     * Resolve a pick position to the tick occupying it. `along` is the axis-local coordinate in scale
     * space; `cross` is the distance from the axis line, which selects between rows on axes that stack
     * ticks outwards (see `GroupedCategoryAxis`). Within the candidate row the containing tick wins,
     * falling back to the nearest one so out-of-range positions clamp to an end tick.
     *
     * Returns undefined when the axis generated no ticks, e.g. one with labels, ticks and grid lines
     * all disabled.
     */
    private resolvePickDatum(along: number, cross: number): AxisPickDatum | undefined {
        let nearest: AxisPickDatum | undefined;
        let nearestDistance = Infinity;

        for (const datum of this.pickTickData) {
            if (datum.cross != null && (cross < datum.cross[0] || cross > datum.cross[1])) continue;

            const [start, end] = datum.along;
            if (along >= start && along <= end) return datum;

            const distance = along < start ? start - along : along - end;
            if (distance < nearestDistance) {
                nearestDistance = distance;
                nearest = datum;
            }
        }

        return nearest;
    }

    private resolveTickIdentity(value: unknown): AxisTickIdentity | undefined {
        for (const datum of this.pickTickData) {
            if (datum.depth != null && datum.depth !== 0) continue;

            const matches =
                isArray(datum.value) && isArray(value) ? arraysEqual(datum.value, value) : datum.value === value;
            if (matches) {
                return { index: datum.index, depth: datum.depth, formattedValue: datum.formattedValue };
            }
        }
    }

    pickBand(point: Point): AxisBandDatum | undefined {
        if (!BandScale.is(this.scale)) {
            return;
        }

        const { scale, range, id } = this;

        const value = scale.invert(this.isVertical() ? point.y : point.x, true);
        const [position, start, end] = computeBand(scale, range, value);
        return { id, value, band: [start, end], position };
    }

    measureBand(value: string): AxisBandMeasurement | undefined {
        if (!BandScale.is(this.scale)) {
            return;
        }

        const [, start, end] = computeBand(this.scale, this.range, value);
        return { band: [start, end] };
    }

    private isVertical() {
        return this.direction === ChartAxisDirection.Y;
    }

    isReversed() {
        return this.options.reverse;
    }

    protected cachedCallWithContext<F extends Callback>(fn: F, params: CallbackParam<F>): ReturnType<F> | undefined {
        const { callbackCache, chartService } = this.moduleCtx;
        return callbackCache.call([this, chartService], fn, params);
    }

    private uncachedCallWithContext<F extends Callback>(fn: F, params: CallbackParam<F>): ReturnType<F> | undefined {
        const { chartService } = this.moduleCtx;
        return callWithContext([this, chartService], fn, params);
    }

    private createCallWithContext(contextProvider: { context?: unknown } | undefined) {
        const { chartService } = this.moduleCtx;
        return <F extends Callback>(fn: F, params: CallbackParam<F>): ReturnType<F> =>
            callWithContext([contextProvider, this, chartService], fn, params);
    }
}
