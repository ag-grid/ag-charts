import type {
    DynamicContext,
    GradientParams,
    LabelFitDescriptor,
    LabelObstacle,
    NormalisedCollisionFreeSeriesLabelOptions,
    NormalisedColorType,
    NormalisedDonutInnerLabelOptions,
    NormalisedDonutSeriesOwnOptions,
    NormalisedDonutSeriesStyle,
    NormalisedPieSeriesStyle,
    NormalisedTextOrSegments,
    PlacedLabel,
    PointLabelDatum,
    PolarFitTarget,
    PolarLabelCollision,
    PolarLabelDatum,
    PolarLabelStyle,
    RestingItemStyles,
} from 'ag-charts-core';
import {
    BBox,
    ChartAxisDirection,
    ChartUpdateType,
    DebugMetrics,
    type FontOptions,
    Group,
    type Has,
    type InternalAgColorType,
    ItemOutlines,
    Line,
    LinearScale,
    type Point,
    PointerEvents,
    PolarZIndexMap,
    type RequireOptional,
    Sector,
    type SectorCornerRadii,
    SectorGlowRing,
    SectorOutline,
    Selection,
    SpatialIndex,
    Text,
    TranslatableGroup,
    type WrapOptions,
    addSectorDatum,
    boxCrossesSegment,
    boxOverlapsSector,
    canRenderTextOffscreen,
    clampSectorCornerRadii,
    clockwiseAngles,
    cycledValue,
    datumKeyReader,
    extractDomain,
    fitCircleToLabels,
    fitLabelTextAutoSize,
    fontWithSize,
    formatValue,
    gridCellSize,
    insetChord,
    insetItemSpan,
    isFullSweep,
    isGradientFill,
    isStringFillArray,
    jsonDiff,
    modulus,
    normalizeAngle180,
    normalizeAngle360,
    placedPolarLabel,
    polarLabelDatum,
    polarOutlineObstacle,
    resolveAlwaysLabelFit,
    resolveLabelFit,
    sectorBox,
    sectorEdgeInset,
    sectorEdges,
    toNumber,
    toPlainText,
    toRadians,
    withoutCasts,
    wrapTextOrSegments,
    writePlacedPolarLabels,
} from 'ag-charts-core';
import type {
    AgDonutCalloutLineItemStylerParams,
    AgDonutCalloutLineItemStylerResult,
    AgDonutSeriesCalloutOptions,
    AgDonutSeriesItemStylerParams,
    AgDonutSeriesLabelFormatterParams,
    AgDrawingMode,
    AgItemShadowStyle,
    AgNumericValue,
    AgPieSeriesItemStylerParams,
    AgPieSeriesLabelFormatterParams,
    NormalisedCallbackParams,
    PaddingOptions,
} from 'ag-charts-types';

import type { HighlightNodeDatum } from '../../../core/eventsHub';
import type { ChartRegistry } from '../../../module/moduleContext';
import { fromToMotion } from '../../../motion/fromToMotion';
import { seriesCountChartAriaLabel } from '../../chartAriaLabel';
import type { DataController } from '../../data/dataController';
import { DataModel, type ProcessedData, getMissCount } from '../../data/dataModel';
import {
    accumulativeValueProperty,
    animationValidation,
    createDatumId,
    diff,
    keyProperty,
    normalisePropertyTo,
    rangedValueProperty,
    valueProperty,
} from '../../data/processors';
import { expandLabelBoxExtent, expandLabelPadding, labelHasBox } from '../../label';
import { fitLabelToContainer, getLabelStyles } from '../../labelUtil';
import type { CategoryLegendDatum, ChartLegendType } from '../../legend/legendDatum';
import type { LegendSymbolOptions } from '../../legend/legendSymbol';
import { Marker } from '../../marker/marker';
import { type TooltipContent } from '../../tooltip/tooltip';
import type { DataModelSeriesNodeDatum } from '../dataModelSeries';
import { type SeriesNodePickMatch, SeriesNodePickMode } from '../pickTypes';
import type { SeriesAreaLayout, UnknownSeries } from '../series';
import { resetLabelFn, seriesLabelFadeInAnimation, seriesLabelFadeOutAnimation } from '../seriesLabelUtil';
import { isUnselected, toHighlightString } from '../seriesProperties';
import { HighlightState } from '../seriesTypes';
import type { ItemResolveOptions } from '../styleView';
import {
    pickByMatchingAngle,
    pickSectorsInBBoxPredicate,
    preparePieSeriesAnimationFunctions,
    resetPieSelectionsFn,
} from './pieUtil';
import {
    DEFAULT_POLAR_DIRECTION_KEYS,
    DEFAULT_POLAR_DIRECTION_NAMES,
    type PolarAnimationData,
    PolarSeries,
} from './polarSeries';

const twoPi = 2 * Math.PI;

const innerCircleCorners: SectorCornerRadii = { startOuter: 0, endOuter: 0, startInner: 0, endInner: 0 };

const NO_PADDING: Required<PaddingOptions> = { top: 0, right: 0, bottom: 0, left: 0 };

/** Clearance kept between callout labels, and between a label and the sectors it is pushed away from. */
const CALLOUT_LABEL_MIN_SPACING = 4;
/** A callout label pushed further than this along its side is hidden instead. */
const CALLOUT_LABEL_MAX_COLLISION_OFFSET = 50;

/** An angular span running anticlockwise from `start` by `sweep`, in radians. */
interface Arc {
    start: number;
    sweep: number;
}

/** True when two angular spans share an angle. */
function arcsOverlap(a: Arc, b: Arc) {
    if (a.sweep >= twoPi || b.sweep >= twoPi) return true;
    return normalizeAngle360(b.start - a.start) <= a.sweep || normalizeAngle360(a.start - b.start) <= b.sweep;
}

/** The narrowest arc covering `box`, or undefined when the box wraps the centre and so covers every angle. */
function boxArc(box: BBox): Arc | undefined {
    if (box.containsPoint(0, 0)) return;

    const right = box.x + box.width;
    const bottom = box.y + box.height;
    const corners = [
        normalizeAngle360(Math.atan2(box.y, box.x)),
        normalizeAngle360(Math.atan2(box.y, right)),
        normalizeAngle360(Math.atan2(bottom, box.x)),
        normalizeAngle360(Math.atan2(bottom, right)),
    ].sort((a, b) => a - b);

    // The arc to keep is everything outside the widest gap between adjacent corners.
    let widest = corners[0] + twoPi - corners[3];
    let gapIndex = 0;
    for (let i = 1; i < corners.length; i++) {
        const gap = corners[i] - corners[i - 1];
        if (gap > widest) {
            widest = gap;
            gapIndex = i;
        }
    }
    return { start: corners[gapIndex], sweep: twoPi - widest };
}

interface PieDonutLabelDatum {
    readonly text: NormalisedTextOrSegments;
    readonly textAlign: CanvasTextAlign;
    readonly textBaseline: CanvasTextBaseline;
    hidden: boolean;
    collisionTextAlign?: CanvasTextAlign;
    collisionOffsetY: number;
    /** Extra radius, beyond the sector's own, that the label and its callout line are pushed out by. */
    collisionRadiusOffset: number;
    box?: BBox;
}

interface PieDonutNodeDatum extends DataModelSeriesNodeDatum {
    readonly radius: number; // in the [0, 1] range
    readonly innerRadius: number;
    readonly outerRadius: number;
    readonly angleValue: AgNumericValue;
    readonly radiusValue?: AgNumericValue;
    readonly startAngle: number;
    readonly endAngle: number;
    readonly midAngle: number;
    readonly midCos: number;
    readonly midSin: number;

    readonly calloutLabel?: PieDonutLabelDatum;

    readonly sectorLabel?: {
        readonly text: NormalisedTextOrSegments;
    };

    readonly sectorFormat: { [key in keyof Omit<Required<PieDonutSeriesStyle>, 'fill'>]: PieDonutSeriesStyle[key] } & {
        fill?: InternalAgColorType;
    };
    readonly legendItem?: { key: string; text: string };
    readonly legendItemValue?: string;
    enabled: boolean;
}

interface ProcessedDataValues {
    angleValues: number[];
    angleRawValues: AgNumericValue[];
    angleFilterValues: number[] | undefined;
    angleFilterRawValues: number[] | undefined;
    radiusValues: number[] | undefined;
    radiusRawValues: AgNumericValue[] | undefined;
    calloutLabelValues: string[] | undefined;
    sectorLabelValues: string[] | undefined;
    legendItemValues: string[] | undefined;
}

export enum DonutNodeTag {
    CalloutLine,
    CalloutLabel,
}

interface PieDonutSeriesLabelFormatterParams
    extends AgDonutSeriesLabelFormatterParams, AgPieSeriesLabelFormatterParams {}
interface PieDonutSeriesStyle extends NormalisedDonutSeriesStyle, NormalisedPieSeriesStyle {}

type SectorStyle = Required<NormalisedPieSeriesStyle> & { opacity?: number };

const SECTOR_SERIES_STYLE_KEYS = [
    'fillOpacity',
    'strokeWidth',
    'strokeOpacity',
    'lineDash',
    'lineDashOffset',
    'cornerRadius',
] as const satisfies ReadonlyArray<keyof SectorStyle>;

/** The sector keys of `style`, without the state keys such as `bringToFront`, nor `opacity`. */
function sectorStyle({
    fill,
    fillOpacity,
    stroke,
    strokeWidth,
    strokeOpacity,
    lineDash,
    lineDashOffset,
    cornerRadius,
}: SectorStyle): SectorStyle {
    return { fill, fillOpacity, stroke, strokeWidth, strokeOpacity, lineDash, lineDashOffset, cornerRadius };
}

type PieAnimationFns = ReturnType<typeof preparePieSeriesAnimationFunctions>;

// The sector animation tweens `fill`/`stroke` towards the datum's own sector style; a cutout node
// paints neither, and a tweened stroke on it would be drawn over the sector it is erasing beneath.
function prepareInnerCircleCutoutAnimationFunctions({ nodes }: PieAnimationFns): PieAnimationFns['nodes'] {
    return {
        fromFn: (...args) => {
            const { fill: _fill, stroke: _stroke, ...rest } = nodes.fromFn(...args);
            return rest;
        },
        toFn: (...args) => {
            const { fill: _fill, stroke: _stroke, ...rest } = nodes.toFn(...args);
            return rest;
        },
    };
}

export class DonutSeries extends PolarSeries<
    PieDonutNodeDatum,
    NormalisedDonutSeriesOwnOptions,
    Sector<PieDonutNodeDatum>
> {
    static override readonly className: string = 'DonutSeries';
    static readonly type: string = 'donut';

    private readonly glowRing = new SectorGlowRing();

    private phantomNodeData: PieDonutNodeDatum[] | undefined = undefined;
    private get calloutNodeData() {
        return this.phantomNodeData ?? this.nodeData;
    }

    readonly backgroundGroup = new TranslatableGroup({
        name: `${this.id}-background`,
        zIndex: PolarZIndexMap.BACKGROUND,
    });

    private noVisibleData: boolean = false;

    private readonly previousRadiusScale: LinearScale = new LinearScale();
    private readonly radiusScale: LinearScale = new LinearScale();
    protected phantomGroup = this.contentGroup.appendChild(
        new Group({ name: 'phantom', zIndex: -1, batchShadows: 'shared' })
    );
    private readonly phantomSelection = Selection.select<Sector<PieDonutNodeDatum>>(
        this.phantomGroup,
        () => this.nodeFactory(),
        false
    );
    protected phantomHighlightGroup = this.highlightGroup.appendChild(
        new Group({ name: 'phantom', zIndex: -1, batchShadows: true })
    );
    private readonly phantomHighlightSelection = Selection.select<Sector<PieDonutNodeDatum>>(
        this.phantomHighlightGroup,
        () => this.nodeFactory(),
        false
    );
    private readonly calloutLabelGroup = this.contentGroup.appendChild(
        new Group({ name: 'pieCalloutLabels', cutsOwnGlows: true })
    );
    private readonly calloutLabelSelection = Selection.select<Group<PieDonutNodeDatum>>(this.calloutLabelGroup, Group);

    // When every datum sums to 0 these rings stand in for the empty series.
    readonly zerosumRingsGroup = this.backgroundGroup.appendChild(new Group({ name: `${this.id}-zerosumRings` }));
    readonly zerosumOuterRing = this.zerosumRingsGroup.appendChild(new Marker({ shape: 'circle' }));
    readonly zerosumInnerRing = this.zerosumRingsGroup.appendChild(new Marker({ shape: 'circle' }));

    readonly innerLabelsGroup = this.contentGroup.appendChild(new Group({ name: 'innerLabels', cutsOwnGlows: true }));
    readonly innerCircleGroup = this.backgroundGroup.appendChild(new Group({ name: `${this.id}-innerCircle` }));
    readonly innerLabelsSelection = Selection.select<Text<NormalisedDonutInnerLabelOptions>>(
        this.innerLabelsGroup,
        Text
    );
    readonly innerCircleSelection = Selection.select<Marker<{ radius: number }>>(
        this.innerCircleGroup,
        () => new Marker({ shape: 'circle' })
    );
    // `destination-out` erases everything already on its canvas, so the cutouts must live only in
    // the inner circle's group, which composites offscreen while they are present.
    private readonly innerCircleCutoutGroup = this.innerCircleGroup.appendChild(
        new Group({ name: `${this.id}-innerCircleCutout` })
    );
    readonly innerCircleCutoutSelection = Selection.select<Sector<PieDonutNodeDatum>>(
        this.innerCircleCutoutGroup,
        () => this.nodeFactory(),
        false
    );

    private readonly angleScale: LinearScale;

    private readonly titleNode = this.labelGroup.appendChild(
        new Text({ zIndex: 1 }).setProperties({
            textAlign: 'center',
            textBaseline: 'bottom',
            pointerEvents: PointerEvents.None,
        })
    );

    surroundingRadius?: number = undefined;

    // Built only by the label solve: node data is remapped on every update, so it cannot carry the writeback.
    private labelTargets: { readonly label: PolarLabelDatum }[] = [];
    private readonly sectorLabels = new Map<number, PolarLabelDatum>();
    /** Each sector label's room, kept while a state can restyle the sectors' strokes. */
    private readonly calloutLabels = new Map<number, PolarLabelDatum>();
    private readonly calloutProbeText = new Text();
    private innerLabelTargets: PolarLabelDatum[] = [];
    private titleLabel: PolarLabelDatum | undefined;
    private labelLayout = '';

    override readonly supportsDataTransactions = false;
    override readonly snapsSeriesAreaOrigin = false;
    override readonly seriesAreaLayout = donutSeriesAreaLayout;

    constructor(moduleCtx: DynamicContext<ChartRegistry>) {
        super({
            moduleCtx,
            categoryKey: undefined,
            propertyKeys: {
                ...DEFAULT_POLAR_DIRECTION_KEYS,
                sectorLabel: ['sectorLabelKey'],
                calloutLabel: ['calloutLabelKey'],
            },
            propertyNames: {
                ...DEFAULT_POLAR_DIRECTION_NAMES,
                sectorLabel: ['sectorLabelName'],
                calloutLabel: ['calloutLabelName'],
            },
            pickModes: [SeriesNodePickMode.NEAREST_NODE, SeriesNodePickMode.EXACT_SHAPE_MATCH],
            animationResetFns: { item: resetPieSelectionsFn, label: resetLabelFn },
        });

        this.angleScale = new LinearScale();
        // Each sector is a ratio of the whole, where all ratios add up to 1.
        this.angleScale.domain = [0, 1];
        // Add 90 deg to start the first pie at 12 o'clock.
        this.angleScale.range = [-Math.PI, Math.PI].map((angle) => angle + Math.PI / 2);

        this.phantomGroup.opacity = 0.2;
        this.phantomHighlightGroup.opacity = 0.2;

        this.innerLabelsGroup.pointerEvents = PointerEvents.None;
    }

    override attachSeries(seriesContentNode: Group, seriesNode: Group, annotationNode: Group | undefined): void {
        super.attachSeries(seriesContentNode, seriesNode, annotationNode);

        seriesContentNode?.appendChild(this.backgroundGroup);
    }

    override detachSeries(
        seriesContentNode: Group | undefined,
        seriesNode: Group,
        annotationNode: Group | undefined
    ): void {
        super.detachSeries(seriesContentNode, seriesNode, annotationNode);

        this.backgroundGroup.remove();
    }

    override setZIndex(zIndex: number) {
        super.setZIndex(zIndex);

        this.backgroundGroup.zIndex = [PolarZIndexMap.BACKGROUND, zIndex];
    }

    protected override nodeFactory(): Sector<PieDonutNodeDatum> {
        const sector = new Sector<PieDonutNodeDatum>();
        sector.miterLimit = 1e9;
        return sector;
    }

    override getSeriesDomain(direction: ChartAxisDirection) {
        if (direction === ChartAxisDirection.Angle) {
            return { domain: this.angleScale.domain };
        } else {
            return { domain: this.radiusScale.domain };
        }
    }

    override async processData(dataController: DataController) {
        if (this.data == null) return;

        const {
            visible,
            id: seriesId,
            ctx: { legendManager },
        } = this;
        const { angleKey, angleFilterKey, radiusKey, calloutLabelKey, sectorLabelKey, legendItemKey } = this.options;

        const processor = () => (value: unknown, index: number) => {
            if (visible && (legendManager?.getItemEnabled({ seriesId, itemId: index }) ?? true)) {
                return value;
            }
            return 0;
        };

        const animationEnabled = !this.ctx.animationManager.isSkipped();
        const allowNullKey = this.options.allowNullKeys ?? false;
        const extraKeyProps = [];
        const extraProps = [];

        // Order here should match `getDatumIdFromData()`.
        if (legendItemKey != null && legendItemKey !== '') {
            extraKeyProps.push(keyProperty(legendItemKey, 'category', { id: `legendItemKey`, allowNullKey }));
        } else if (calloutLabelKey != null && calloutLabelKey !== '') {
            extraKeyProps.push(keyProperty(calloutLabelKey, 'category', { id: `calloutLabelKey`, allowNullKey }));
        } else if (sectorLabelKey != null && sectorLabelKey !== '') {
            extraKeyProps.push(keyProperty(sectorLabelKey, 'category', { id: `sectorLabelKey`, allowNullKey }));
        }

        const radiusScaleType = this.radiusScale.type;
        const angleScaleType = this.angleScale.type;

        if (radiusKey != null && radiusKey !== '') {
            extraProps.push(
                rangedValueProperty(radiusKey, {
                    id: 'radiusValue',
                    min: this.options.radiusMin ?? 0,
                    max: this.options.radiusMax,
                    missingValue: this.options.radiusMax ?? 1,
                    processor,
                }),
                valueProperty(radiusKey, radiusScaleType, { id: `radiusRaw`, processor }), // Raw value pass-through.
                normalisePropertyTo('radiusValue', [0, 1], 1, this.options.radiusMin ?? 0, this.options.radiusMax)
            );
        }
        if (calloutLabelKey != null && calloutLabelKey !== '') {
            extraProps.push(valueProperty(calloutLabelKey, 'category', { id: `calloutLabelValue`, allowNullKey }));
        }
        if (sectorLabelKey != null && sectorLabelKey !== '') {
            extraProps.push(valueProperty(sectorLabelKey, 'category', { id: `sectorLabelValue`, allowNullKey }));
        }
        if (legendItemKey != null && legendItemKey !== '') {
            extraProps.push(valueProperty(legendItemKey, 'category', { id: `legendItemValue`, allowNullKey }));
        }
        if (angleFilterKey != null && angleFilterKey !== '') {
            extraProps.push(
                accumulativeValueProperty(angleFilterKey, angleScaleType, {
                    id: `angleFilterValue`,
                    onlyPositive: true,
                    invalidValue: 0,
                    processor,
                }),
                valueProperty(angleFilterKey, angleScaleType, { id: `angleFilterRaw` }),
                normalisePropertyTo('angleFilterValue', [0, 1], 0, 0)
            );
        }
        if (
            animationEnabled &&
            this.processedData?.reduced?.animationValidation?.uniqueKeys &&
            extraKeyProps.length > 0
        ) {
            extraProps.push(diff(this.id, this.processedData));
        }
        extraProps.push(animationValidation());

        await this.requestDataModel<any, any, true>(dataController, this.data, {
            props: [
                ...extraKeyProps,
                accumulativeValueProperty(angleKey, angleScaleType, {
                    id: `angleValue`,
                    onlyPositive: true,
                    invalidValue: 0,
                    processor,
                }),
                valueProperty(angleKey, angleScaleType, { id: `angleRaw` }), // Raw value pass-through.
                normalisePropertyTo('angleValue', [0, 1], 0, 0),
                ...extraProps,
            ],
        });

        // Warn about missing data.
        for (const valueDef of this.processedData?.defs?.values ?? []) {
            // 'angleRaw' is internal, and its misses are always mirrored by 'angleValue' misses.
            const { id, missing, property } = valueDef;
            const missCount = getMissCount(this, missing);
            if (id !== 'angleRaw' && missCount > 0) {
                this.ctx.logger.warnOnce(
                    `no value was found for the key '${String(property)}' on ${missCount} data element${
                        missCount > 1 ? 's' : ''
                    }`
                );
            }
        }

        this.animationState.transition('updateData');
    }

    maybeRefreshNodeData() {
        if (!this.nodeDataRefresh) return;
        const { nodeData = [], phantomNodeData } = this.createNodeData() ?? {};
        this.nodeData = nodeData;
        this.phantomNodeData = phantomNodeData;
        if (nodeData.length > 0) {
            DebugMetrics.record(`${this.type}:nodeData`, nodeData.length);
        }
        this.nodeDataRefresh = false;
    }

    /**
     * A ring linked to the hovered legend item through `legendItemKey` redraws its own matching sector on its
     * highlight layer, as `updateNodes` shows it whenever the series is highlighted, legend-linked or not.
     */
    protected override getRedrawnDatumIndex(highlightedDatum: HighlightNodeDatum | undefined) {
        const { dataModel, processedData } = this;
        if (highlightedDatum == null || dataModel == null || processedData == null) return;
        if (!this.isDatumHighlight(highlightedDatum)) return;

        const { legendItemValues } = this.getProcessedDataValues(dataModel, processedData);
        return this.isSeriesHighlighted(highlightedDatum, legendItemValues) ? highlightedDatum.datumIndex : undefined;
    }

    private getProcessedDataValues(dataModel: DataModel<any>, processedData: ProcessedData<any>) {
        const angleValues = dataModel.resolveColumnById(this, `angleValue`, processedData, 'number');
        // Mixed-numeric so a bigint datum reaches the node datum and tooltip exactly.
        const angleRawValues = dataModel.resolveColumnById(this, `angleRaw`, processedData, 'mixed-numeric');
        const angleFilterValues =
            this.options.angleFilterKey == null
                ? undefined
                : dataModel.resolveColumnById(this, `angleFilterValue`, processedData, 'number');
        const angleFilterRawValues =
            this.options.angleFilterKey == null
                ? undefined
                : dataModel.resolveColumnById(this, `angleFilterRaw`, processedData, 'number');
        const hasRadiusKey = this.options.radiusKey != null && this.options.radiusKey !== '';
        const radiusValues = hasRadiusKey
            ? dataModel.resolveColumnById(this, `radiusValue`, processedData, 'number')
            : undefined;
        const radiusRawValues = hasRadiusKey
            ? dataModel.resolveColumnById(this, `radiusRaw`, processedData, 'mixed-numeric')
            : undefined;
        const calloutLabelValues =
            this.options.calloutLabelKey == null || this.options.calloutLabelKey === ''
                ? undefined
                : dataModel.resolveColumnById<string>(this, `calloutLabelValue`, processedData, 'object');
        const sectorLabelValues =
            this.options.sectorLabelKey == null || this.options.sectorLabelKey === ''
                ? undefined
                : dataModel.resolveColumnById<string>(this, `sectorLabelValue`, processedData, 'object');
        const legendItemValues =
            this.options.legendItemKey == null || this.options.legendItemKey === ''
                ? undefined
                : dataModel.resolveColumnById<string>(this, `legendItemValue`, processedData, 'object');

        return {
            angleValues,
            angleRawValues,
            angleFilterValues,
            angleFilterRawValues,
            radiusValues,
            radiusRawValues,
            calloutLabelValues,
            sectorLabelValues,
            legendItemValues,
        };
    }

    override createNodeData() {
        const {
            id: seriesId,
            processedData,
            dataModel,
            angleScale,
            ctx: { legendManager },
            visible,
        } = this;
        const { rotation, innerRadiusRatio } = this.options;

        if (!dataModel || processedData?.type !== 'ungrouped') return;

        const processedDataValues = this.getProcessedDataValues(dataModel, processedData);
        const {
            angleValues,
            angleRawValues,
            angleFilterValues,
            angleFilterRawValues,
            radiusValues,
            radiusRawValues,
            legendItemValues,
        } = processedDataValues;

        const useFilterAngles =
            angleFilterRawValues?.some((filterRawValue, index) => {
                return filterRawValue > angleRawValues[index];
            }) ?? false;

        let currentStart = 0;
        let sum = 0;
        const nodes: PieDonutNodeDatum[] = [];
        const phantomNodes: PieDonutNodeDatum[] | undefined = angleFilterRawValues == null ? undefined : [];
        const rawData = processedData.dataSources.get(this.id)?.data ?? [];
        const invalidData = processedData.invalidData?.get(this.id);
        for (const [datumIndex, datum] of rawData.entries()) {
            if (invalidData?.[datumIndex] === true) continue;
            const currentValue = useFilterAngles ? angleFilterValues![datumIndex] : angleValues[datumIndex];
            const crossFilterScale =
                angleFilterRawValues != null && !useFilterAngles
                    ? // Narrow so a bigint raw angle divides as a float rather than truncating (or throwing in Math.sqrt).
                      Math.sqrt(toNumber(angleFilterRawValues[datumIndex]) / toNumber(angleRawValues[datumIndex]))
                    : 1;

            const startAngle = angleScale.convert(currentStart) + toRadians(rotation);
            currentStart = currentValue;
            sum += currentValue;
            const endAngle = angleScale.convert(currentStart) + toRadians(rotation);
            const span = Math.abs(endAngle - startAngle);
            const midAngle = startAngle + span / 2;

            const angleValue = angleRawValues[datumIndex];
            const radiusRaw = radiusValues?.[datumIndex] ?? 1;
            const radius = radiusRaw * crossFilterScale;
            const radiusValue = radiusRawValues?.[datumIndex];
            const legendItemValue = legendItemValues?.[datumIndex];

            const nodeLabels = this.getLabels(datumIndex, datum, midAngle, span, processedDataValues);
            const sectorFormat = this.getItemStyle({ datum, datumIndex }, false, false);

            const node = {
                series: this,
                datum,
                datumIndex,
                angleValue,
                midAngle,
                midCos: Math.cos(midAngle),
                midSin: Math.sin(midAngle),
                startAngle,
                endAngle,
                radius,
                innerRadius: Math.max(this.radiusScale.convert(0), 0),
                outerRadius: Math.max(this.radiusScale.convert(radius), 0),
                sectorFormat,
                radiusValue,
                legendItemValue,
                enabled: visible && (legendManager?.getItemEnabled({ seriesId, itemId: datumIndex }) ?? true),
                focusable: true,
                ...nodeLabels,
            };
            nodes.push(node);

            if (phantomNodes != null) {
                phantomNodes.push({
                    ...node,
                    radius: 1,
                    innerRadius: Math.max(this.radiusScale.convert(0), 0),
                    outerRadius: Math.max(this.radiusScale.convert(1), 0),
                    focusable: false,
                });
            }
        }

        this.zerosumOuterRing.visible = sum === 0;
        this.zerosumInnerRing.visible =
            sum === 0 && innerRadiusRatio != null && innerRadiusRatio !== 1 && innerRadiusRatio > 0;

        return {
            itemId: seriesId,
            nodeData: nodes,
            labelData: nodes,
            phantomNodeData: phantomNodes,
        };
    }

    private getLabelContent(
        datumIndex: number,
        datum: any,
        values: Pick<ProcessedDataValues, 'calloutLabelValues' | 'sectorLabelValues' | 'legendItemValues'>
    ) {
        const { id: seriesId, ctx, options } = this;
        const { formatManager } = ctx;
        const { calloutLabel, sectorLabel, calloutLabelKey, sectorLabelKey, legendItemKey } = options;
        const allowNullKeys = options.allowNullKeys ?? false;

        const calloutLabelValue = values.calloutLabelValues?.[datumIndex];
        const sectorLabelValue = values.sectorLabelValues?.[datumIndex];
        const legendItemValue = values.legendItemValues?.[datumIndex];

        const labelFormatterParams = { datum, ...this.makeLabelFormatterParams() };

        const result: {
            callout: NormalisedTextOrSegments | undefined;
            sector: NormalisedTextOrSegments | undefined;
            legendItem: string | undefined;
        } = {
            callout: undefined,
            sector: undefined,
            legendItem: undefined,
        };

        if (calloutLabelKey != null && calloutLabelKey !== '') {
            result.callout = this.getLabelText<PieDonutSeriesLabelFormatterParams>(
                calloutLabelValue,
                datum,
                calloutLabelKey,
                'calloutLabel',
                [],
                calloutLabel,
                { ...labelFormatterParams, value: calloutLabelValue },
                allowNullKeys
            );
        }

        if (sectorLabelKey != null && sectorLabelKey !== '') {
            result.sector = this.getLabelText<PieDonutSeriesLabelFormatterParams>(
                sectorLabelValue,
                datum,
                sectorLabelKey,
                'sectorLabel',
                [],
                sectorLabel,
                { ...labelFormatterParams, value: sectorLabelValue },
                allowNullKeys
            );
        }

        if (legendItemKey != null && (legendItemValue != null || allowNullKeys)) {
            const legendItemDisplay = legendItemValue ?? '';
            result.legendItem =
                formatManager.format(this.callWithContext.bind(this), {
                    type: 'category',
                    value: allowNullKeys ? (legendItemValue as string) : legendItemDisplay,
                    datum,
                    seriesId,
                    legendItemName: undefined,
                    key: legendItemKey,
                    source: 'legend-label',
                    property: 'legendItem',
                    domain: [],
                    boundSeries: this.getFormatterContext('legendItem'),
                }) ?? legendItemDisplay;
        }

        return result;
    }

    private makeLabelFormatterParams(): RequireOptional<AgDonutSeriesLabelFormatterParams> {
        const {
            angleKey,
            angleName,
            radiusKey,
            radiusName,
            calloutLabelKey,
            calloutLabelName,
            sectorLabelKey,
            sectorLabelName,
            legendItemKey,
        } = this.options;
        return {
            angleKey,
            angleName,
            radiusKey,
            radiusName,
            calloutLabelKey,
            calloutLabelName,
            sectorLabelKey,
            sectorLabelName,
            legendItemKey,
        };
    }

    private getLabels(datumIndex: number, datum: any, midAngle: number, span: number, values: ProcessedDataValues) {
        const { options } = this;
        const { calloutLabel, sectorLabel, legendItemKey } = options;

        const formats = this.getLabelContent(datumIndex, datum, values);
        const result: {
            calloutLabel?: PieDonutLabelDatum;
            sectorLabel?: { text: NormalisedTextOrSegments };
            legendItem?: { key: string; text: string };
        } = {};

        if (
            calloutLabel.enabled &&
            formats.callout != null &&
            formats.callout !== '' &&
            span >= toRadians(calloutLabel.minAngle)
        ) {
            result.calloutLabel = {
                ...this.getTextAlignment(midAngle),
                text: formats.callout,
                hidden: false,
                collisionTextAlign: undefined,
                collisionOffsetY: 0,
                collisionRadiusOffset: 0,
                box: undefined,
            };
        }

        if (sectorLabel.enabled && formats.sector != null && formats.sector !== '') {
            result.sectorLabel = { text: formats.sector };
        }

        if (legendItemKey != null && legendItemKey !== '' && formats.legendItem != null && formats.legendItem !== '') {
            result.legendItem = { key: legendItemKey, text: formats.legendItem };
        }

        return result;
    }

    private getTextAlignment(midAngle: number) {
        const quadrantTextOpts: { textAlign: CanvasTextAlign; textBaseline: CanvasTextBaseline }[] = [
            { textAlign: 'center', textBaseline: 'bottom' },
            { textAlign: 'left', textBaseline: 'middle' },
            { textAlign: 'center', textBaseline: 'top' },
            { textAlign: 'right', textBaseline: 'middle' },
        ];

        const midAngle180 = normalizeAngle180(midAngle);

        // Split the circle into quadrants like so: ⊗
        const quadrantStart = -0.75 * Math.PI; // same as `normalizeAngle180(toRadians(-135))`
        const quadrantOffset = midAngle180 - quadrantStart;
        const quadrant = Math.floor(quadrantOffset / (Math.PI / 2));
        const quadrantIndex = modulus(quadrant, quadrantTextOpts.length);

        return quadrantTextOpts[quadrantIndex];
    }

    private getFillParams(
        fill: InternalAgColorType,
        innerRadius: number,
        outerRadius: number
    ): GradientParams | undefined {
        if (!isGradientFill(fill) || fill.bounds === 'item') return;

        return {
            centerX: 0,
            centerY: 0,
            innerRadius,
            outerRadius,
        };
    }

    protected override itemStyleResolver() {
        const series = this;
        return function sectorStyleAtRest(datum: PieDonutNodeDatum) {
            return series.getItemStyle(datum, false, true);
        };
    }

    declare protected readonly restingStyles: RestingItemStyles<
        PieDonutNodeDatum,
        ReturnType<DonutSeries['getItemStyle']>
    >;

    private getItemStyle(
        { datum, datumIndex }: Pick<PieDonutNodeDatum, 'datum' | 'datumIndex'>,
        isHighlight: boolean,
        withSelection: boolean,
        highlightState?: HighlightState,
        legendItemValues?: string[]
    ) {
        const { styleView, options } = this;
        const { fills, strokes, itemStyler } = options;

        highlightState ??= this.getHighlightState(
            this.ctx.highlightManager?.getActiveHighlight(),
            isHighlight,
            datumIndex,
            legendItemValues
        );
        const selectionState = withSelection ? this.getDataSelectionState(datumIndex) : undefined;
        const candidateState = withSelection ? this.getDataCandidacyState(datumIndex) : undefined;
        const fillIndex = datumIndex % fills.length;
        const strokeIndex = datumIndex % strokes.length;
        const paletteStyle = { fill: fills[fillIndex], stroke: strokes[strokeIndex] };
        const layered = styleView.itemLayered(
            datumIndex,
            isHighlight,
            highlightState,
            selectionState,
            candidateState,
            undefined,
            paletteStyle
        );
        let styled = layered;
        let overrides: AgItemShadowStyle | undefined;
        if (itemStyler != null) {
            const item = styleView.itemOverrides(
                itemStyler,
                this.getDatumId(datumIndex) + (isHighlight ? '-highlight' : '-hide'),
                () => this.makeItemStylerParams(datum, datumIndex, isHighlight, sectorStyle(layered)),
                this.fillProxy(fillIndex)
            );
            overrides = item?.overrides;
            styled = styleView.styleItem(
                item,
                layered,
                datumIndex,
                isHighlight,
                highlightState,
                selectionState,
                candidateState,
                paletteStyle
            );
        }

        const style: SectorStyle & AgItemShadowStyle = sectorStyle(styled);
        style.opacity = styled.opacity;
        // Set only by a styler, as the style is spread into the tooltip params, which carry neither.
        if (overrides?.shadow != null) style.shadow = overrides.shadow;
        if (overrides?.glow != null) style.glow = overrides.glow;
        return style;
    }

    private readonly styleView = this.createStyleView();
    // One per palette index, as an item styler's `fill` resolves as that `fills` entry.
    private readonly fillProxies: ItemResolveOptions[] = [];

    private fillProxy(fillIndex: number): ItemResolveOptions {
        this.fillProxies[fillIndex] ??= { proxyPaths: { fill: ['fills', `${fillIndex}`] } };
        return this.fillProxies[fillIndex];
    }

    private createStyleView() {
        const series = this;
        return this.ctx.optionsGraphService.styleView<SectorStyle>({
            get options() {
                return series.options;
            },
            get optionsPath() {
                return ['series', `${series.declarationOrder}`];
            },
            styleKeys: SECTOR_SERIES_STYLE_KEYS,
            series,
        });
    }

    private makeItemStylerParams(
        datum: unknown,
        datumIndex: number,
        isHighlight: boolean,
        style: Required<NormalisedPieSeriesStyle>
    ) {
        const { angleKey, radiusKey, calloutLabelKey, sectorLabelKey, legendItemKey } = this.options;

        const fill = this.filterItemStylerFillParams(style.fill) ?? style.fill;
        const castState = this.getHighlightState(
            this.ctx.highlightManager?.getActiveHighlight(),
            isHighlight,
            datumIndex
        );
        const { shadow, glow } = this.options;

        return {
            datum,
            angleKey,
            radiusKey,
            calloutLabelKey,
            sectorLabelKey,
            legendItemKey,
            ...style,
            fill,
            shadow: this.getStylerShadow(shadow, castState),
            glow: this.getStylerGlow(glow, castState),
            highlightState: toHighlightString(castState),
            selectionState: this.getSelectionStateString(datumIndex),
            candidateState: this.getCandidateStateString(datumIndex),
            seriesId: this.id,
        } satisfies NormalisedCallbackParams<
            AgDonutSeriesItemStylerParams<unknown, unknown> | AgPieSeriesItemStylerParams<unknown, unknown>,
            { fill?: NormalisedColorType; stroke?: NormalisedColorType }
        >;
    }

    private getCalloutLineStyle(nodeDatum: PieDonutNodeDatum, highlighted: boolean) {
        type TResult = AgDonutCalloutLineItemStylerResult &
            Pick<AgDonutSeriesCalloutOptions<unknown, unknown>, 'colors'>;
        const { options } = this;
        let itemStylerResult: AgDonutCalloutLineItemStylerResult = {};
        if (options.calloutLine.itemStyler) {
            const highlightState = this.getHighlightStateString(
                this.ctx.highlightManager?.getActiveHighlight(),
                highlighted,
                nodeDatum.datumIndex
            );
            const selectionState = this.getSelectionStateString(nodeDatum.datumIndex);
            const candidateState = this.getCandidateStateString(nodeDatum.datumIndex);
            const params: RequireOptional<Omit<AgDonutCalloutLineItemStylerParams<unknown, unknown>, 'context'>> = {
                angleKey: options.angleKey,
                angleName: options.angleName ?? this.keyName(options.angleKey),
                calloutLabelKey: options.calloutLabelKey,
                calloutLabelName: options.calloutLabelName ?? this.optionalKeyName(options.calloutLabelKey),
                datum: nodeDatum.datum,
                highlightState,
                selectionState,
                candidateState,
                legendItemKey: options.legendItemKey,
                radiusKey: options.radiusKey,
                radiusName: options.radiusName ?? this.optionalKeyName(options.radiusKey),
                sectorLabelKey: options.sectorLabelKey,
                sectorLabelName: options.sectorLabelName ?? this.optionalKeyName(options.sectorLabelKey),
                seriesId: this.id,
            };
            itemStylerResult = this.cachedCallWithContext(options.calloutLine.itemStyler, params) ?? {};
        }
        return {
            length: itemStylerResult.length ?? options.calloutLine.length,
            strokeWidth: itemStylerResult.strokeWidth ?? options.calloutLine.strokeWidth,
            color: itemStylerResult.color,
            colors: options.calloutLine.colors,
        } satisfies RequireOptional<TResult>;
    }

    getInnerRadius() {
        const { radius } = this;
        const { innerRadiusRatio = 1, innerRadiusOffset = 0 } = this.options;
        const innerRadius = radius * innerRadiusRatio + innerRadiusOffset;
        if (innerRadius === radius || innerRadius < 0) {
            return 0;
        }
        return innerRadius;
    }

    getOuterRadius() {
        const { outerRadiusRatio, outerRadiusOffset } = this.options;
        return Math.max(this.radius * outerRadiusRatio + outerRadiusOffset, 0);
    }

    updateRadiusScale(resize: boolean) {
        const newRange = [this.getInnerRadius(), this.getOuterRadius()];
        this.radiusScale.range = newRange;

        if (resize) {
            this.previousRadiusScale.range = newRange;
        }

        const setRadii = (d: PieDonutNodeDatum): PieDonutNodeDatum => ({
            ...d,
            innerRadius: Math.max(this.radiusScale.convert(0), 0),
            outerRadius: Math.max(this.radiusScale.convert(d.radius), 0),
        });

        this.nodeData = this.nodeData.map(setRadii);
        this.phantomNodeData = this.phantomNodeData?.map(setRadii);
    }

    private getTitleTranslationY() {
        const outerRadius = Math.max(0, this.radiusScale.range[1]);
        if (outerRadius === 0) {
            return Number.NaN;
        }
        const titleOffset = 2 + this.options.title.spacing;
        const dy = Math.max(0, -outerRadius);
        return -outerRadius - titleOffset - dy;
    }

    update({ seriesRect }: { seriesRect: BBox }) {
        const newNodeDataDependencies = {
            seriesRectWidth: seriesRect?.width,
            seriesRectHeight: seriesRect?.height,
        };
        const resize = jsonDiff(this.nodeDataDependencies, newNodeDataDependencies) != null;
        if (resize) {
            this._nodeDataDependencies = newNodeDataDependencies;
        }

        this.maybeRefreshNodeData();
        this.updateRadiusScale(resize);

        this.contentGroup.translationX = this.centerX;
        this.contentGroup.translationY = this.centerY;
        this.highlightGroup.translationX = this.centerX;
        this.highlightGroup.translationY = this.centerY;
        this.backgroundGroup.translationX = this.centerX;
        this.backgroundGroup.translationY = this.centerY;
        if (this.labelGroup != null) {
            this.labelGroup.translationX = this.centerX;
            this.labelGroup.translationY = this.centerY;
        }

        this.syncLabelPlacementInputs();
        this.updateTitleNode();

        for (const circle of [this.zerosumInnerRing, this.zerosumOuterRing]) {
            circle.fillOpacity = 0;
            circle.stroke = this.options.calloutLabel.color;
            circle.strokeWidth = 1;
            circle.strokeOpacity = 1;
        }

        this.updateNodeMidPoint();

        this.updateSelections();
        this.updateNodes(seriesRect);
    }

    private updateTitleNode() {
        const { titleNode, titleLabel } = this;
        const { title } = this.options;

        titleNode.text = title.text;
        titleNode.setFont(title);
        titleNode.fill = title.color;
        titleNode.y = titleLabel?.y ?? 0;
        titleNode.visible = title.enabled && titleLabel?.placed === true;
    }

    private syncLabelPlacementInputs() {
        const { calloutLabel, sectorLabel, title, innerLabels = [] } = this.options;
        this.usesPlacedLabels = calloutLabel.enabled || sectorLabel.enabled || title.enabled || innerLabels.length > 0;
        const layout = `${this.centerX},${this.centerY},${this.radius},${this.surroundingRadius},${this.visibleSectorCount()}`;
        if (layout === this.labelLayout) return;
        // The labels anchor on the circle, which lays out without rebuilding the node data.
        this.labelLayout = layout;
        this.invalidateLabelPlacement();
    }

    private visibleSectorCount() {
        return this.ctx.legendManager?.getData(this.id)?.filter((d) => d.enabled).length ?? 0;
    }

    private updateNodeMidPoint() {
        const setMidPoint = (d: PieDonutNodeDatum) => {
            const radius = d.innerRadius + (d.outerRadius - d.innerRadius) / 2;
            d.midPoint = {
                x: d.midCos * Math.max(0, radius),
                y: d.midSin * Math.max(0, radius),
            };
        };
        for (const datum of this.nodeData) {
            setMidPoint(datum);
        }
        if (this.phantomNodeData) {
            for (const datum of this.phantomNodeData) {
                setMidPoint(datum);
            }
        }
    }

    private updateSelections() {
        this.updateGroupSelection();
        this.updateInnerCircleSelection();
        this.updateInnerCircleCutoutSelection();
    }

    private updateGroupSelection() {
        const {
            itemSelection,
            highlightSelection,
            phantomSelection,
            phantomHighlightSelection,
            calloutLabelSelection,
            labelSelection,
            highlightLabelSelection,
            innerLabelsSelection,
        } = this;
        const highlightedNodeData = this.nodeData.map((datum) => ({
            ...datum,
            // Allow mutable sectorFormat, so formatted sector styles can be updated and varied
            // between normal and highlighted cases.
            sectorFormat: { ...datum.sectorFormat },
        }));
        const phantomHighlightedNodeData = this.phantomNodeData?.map((datum) => ({
            ...datum,
            // Allow mutable sectorFormat, so formatted sector styles can be updated and varied
            // between normal and highlighted cases.
            sectorFormat: { ...datum.sectorFormat },
        }));

        const update = (selection: typeof this.itemSelection, nodeData: PieDonutNodeDatum[]) => {
            selection.update(nodeData, undefined, (datum) => this.getDatumId(datum.datumIndex));
            if (this.ctx.animationManager.isSkipped()) {
                selection.cleanup();
            }
        };

        update(itemSelection, this.nodeData);
        update(highlightSelection, highlightedNodeData);
        update(phantomSelection, this.phantomNodeData ?? []);
        update(phantomHighlightSelection, phantomHighlightedNodeData ?? []);

        calloutLabelSelection.update(this.calloutNodeData, (group) => {
            const line = new Line();
            line.tag = DonutNodeTag.CalloutLine;
            line.pointerEvents = PointerEvents.None;
            group.appendChild(line);

            const text = new Text();
            text.tag = DonutNodeTag.CalloutLabel;
            text.pointerEvents = PointerEvents.None;
            group.appendChild(text);
        });

        labelSelection.update(this.nodeData);
        highlightLabelSelection.update(highlightedNodeData);

        innerLabelsSelection.update(this.options.innerLabels ?? [], (node) => {
            node.pointerEvents = PointerEvents.None;
        });
    }

    // Rounded inner corners leave crescents of chart background that `innerCircle.fill` must
    // cover, so the fill extends to where the corner arcs top out.
    private getInnerCircleFillRadius() {
        const innerRadius = this.getInnerRadius();
        const fill = this.options.innerCircle?.fill;
        if (innerRadius <= 0 || fill == null || fill === 'transparent') return innerRadius;

        let fillRadius = innerRadius;
        for (const datum of this.nodeData) {
            const { cornerRadius = 0, stroke, strokeWidth = 0 } = datum.sectorFormat;
            if (cornerRadius <= 0) continue;

            const strokeInset = this.getStrokeInset(stroke, strokeWidth);
            const arcInset = sectorEdgeInset(this.options.gap, strokeInset, false);
            const paintedInnerRadius = datum.innerRadius > 0 ? datum.innerRadius + arcInset : 0;
            const paintedOuterRadius = Math.max(datum.outerRadius - arcInset, 0);
            if (paintedInnerRadius <= 0 || paintedOuterRadius <= paintedInnerRadius) continue;

            const { startAngle, endAngle } = clockwiseAngles(datum.startAngle, datum.endAngle);
            const sweepAngle = endAngle - startAngle;
            const sideInset = this.getSideInset(datum, strokeInset);
            innerCircleCorners.startOuter = cornerRadius;
            innerCircleCorners.endOuter = cornerRadius;
            innerCircleCorners.startInner = cornerRadius;
            innerCircleCorners.endInner = cornerRadius;
            clampSectorCornerRadii(
                innerCircleCorners,
                sweepAngle,
                paintedInnerRadius,
                paintedOuterRadius,
                sideInset,
                insetChord(paintedInnerRadius, sweepAngle, sideInset) > 0
            );
            const { startInner, endInner } = innerCircleCorners;
            fillRadius = Math.max(fillRadius, paintedInnerRadius + Math.max(startInner, endInner));
        }
        return Math.min(fillRadius, this.getOuterRadius());
    }

    private updateInnerCircleSelection() {
        let radius = 0;
        if (this.getInnerRadius() > 0) {
            const antiAliasingPadding = 1;
            radius = Math.ceil(this.getInnerCircleFillRadius() * 2 + antiAliasingPadding);
        }

        this.innerCircleSelection.update([{ radius }]);
    }

    // The grown circle reaches under the sectors, which a translucent sector would show through;
    // erasing each sector's outline leaves only the crescents and gap strips filled.
    private updateInnerCircleCutoutSelection() {
        // Mirrors the predicate Group applies to `renderToOffscreenCanvas`: without that isolation
        // the cutout would erase the chart behind the series along with the circle.
        const enabled = this.getInnerCircleFillRadius() > this.getInnerRadius() && canRenderTextOffscreen();
        const datumId = (datum: PieDonutNodeDatum) => this.getDatumId(datum.datumIndex);

        this.innerCircleGroup.renderToOffscreenCanvas = enabled;
        this.innerCircleCutoutSelection.update(enabled ? this.nodeData : [], undefined, datumId);
        if (this.ctx.animationManager.isSkipped()) {
            this.innerCircleCutoutSelection.cleanup();
        }
    }

    private getStrokeInset(stroke: unknown, strokeWidth: number) {
        return stroke == null ? 0 : strokeWidth / 2;
    }

    /** How a sector label is held in from its sector's edges against the stroke the sector is drawn with at rest. */
    private sectorLabelInset(datum: PieDonutNodeDatum) {
        const { itemPadding, strokes, strokeWidth } = this.options;
        return this.restingStyles.labelInset(datum, itemPadding, cycledValue(strokes, datum.datumIndex), strokeWidth);
    }

    // Only the sides face a neighbouring sector, and a lone sector's sides meet each other.
    private getSideInset({ startAngle, endAngle }: PieDonutNodeDatum, strokeInset: number) {
        return sectorEdgeInset(this.options.gap, strokeInset, !isFullSweep(startAngle, endAngle));
    }

    private applyGap(sector: Sector, datum: PieDonutNodeDatum, strokeInset: number) {
        sector.concentricEdgeInset = sectorEdgeInset(this.options.gap, strokeInset, false);
        sector.radialEdgeInset = this.getSideInset(datum, strokeInset);
        sector.lineJoin = 'miter';
    }

    private applySelectedOffset(sector: Sector, datumIndex: number) {
        const datumSelectionState = this.ctx.dataSelectionService?.getDataSelectionState(this, datumIndex);
        const selectedOffset = this.options.selection?.selectedOffset ?? 0;
        if (!isUnselected(datumSelectionState) && selectedOffset > 0) {
            const midAngle = (sector.endAngle + sector.startAngle) / 2;
            sector.centerX = selectedOffset * Math.cos(midAngle);
            sector.centerY = selectedOffset * Math.sin(midAngle);
        } else {
            sector.centerX = 0;
            sector.centerY = 0;
        }
    }

    private updateNodes(seriesRect: BBox) {
        const highlightedDatum = this.ctx.highlightManager.getActiveHighlight();
        const { visible, dataModel, processedData } = this;
        this.backgroundGroup.visible = visible;
        this.contentGroup.visible = visible;

        if (!dataModel || !processedData) return;
        const { legendItemValues } = this.getProcessedDataValues(dataModel, processedData);
        const seriesHighlighted = this.isSeriesHighlighted(highlightedDatum, legendItemValues);
        this.resetRedrawnIndex();

        const drawingMode = this.getChartHighlightDrawingMode();
        this.highlightGroup.visible = visible && seriesHighlighted;
        this.labelGroup.visible = visible;

        const { innerCircle } = this.options;
        this.innerCircleSelection.each((node, { radius }) => {
            node.setProperties({
                fill: innerCircle?.fill,
                opacity: innerCircle?.fillOpacity ?? 1,
                size: radius,
            });
        });

        const innerRadius = this.radiusScale.range[0];
        const outerRadius = this.radiusScale.range[1];

        const fillBBox = this.getShapeFillBBox();

        const animationDisabled = this.ctx.animationManager.isSkipped();
        const atRest = this.drawsAtRest(false) ? this.restingStyles : undefined;
        const updateSectorFn = (
            sector: Sector,
            datum: PieDonutNodeDatum,
            _index: number,
            isDatumHighlighted: boolean,
            mode: AgDrawingMode
        ) => {
            const format =
                (isDatumHighlighted ? undefined : atRest?.of(datum)) ??
                this.getItemStyle(datum, isDatumHighlighted, true, undefined, legendItemValues);

            datum.sectorFormat.fill = format.fill;
            datum.sectorFormat.stroke = format.stroke;

            if (animationDisabled) {
                sector.startAngle = datum.startAngle;
                sector.endAngle = datum.endAngle;
                sector.innerRadius = datum.innerRadius;
                sector.outerRadius = datum.outerRadius;
            }
            if (isDatumHighlighted || animationDisabled) {
                sector.fill = format.fill;
                sector.stroke = format.stroke;
            }

            const fillParams = this.getFillParams(format.fill, innerRadius, outerRadius);
            sector.setStyleProperties(format, fillBBox, fillParams);

            sector.drawingMode = mode;
            sector.cornerRadius = format.cornerRadius;
            const castState = this.getItemCastState(
                highlightedDatum,
                isDatumHighlighted,
                datum.datumIndex,
                legendItemValues
            );
            sector.fillShadow = this.resolveItemShadow(
                this.options.shadow,
                isDatumHighlighted,
                datum.datumIndex,
                castState,
                legendItemValues,
                !isDatumHighlighted && this.isHoveredInPlace(datum.datumIndex, castState, legendItemValues)
                    ? this.getItemStyle(datum, true, true, HighlightState.Item, legendItemValues).shadow
                    : format.shadow
            );
            sector.fillGlow = this.resolveItemGlow(
                this.options.glow,
                isDatumHighlighted,
                datum.datumIndex,
                castState,
                legendItemValues,
                format.glow
            );
            this.applyGap(sector, datum, this.getStrokeInset(format.stroke, format.strokeWidth));
            this.applySelectedOffset(sector, datum.datumIndex);
        };

        let glowing = false;
        this.itemSelection.each((node, datum, index) => {
            updateSectorFn(node, datum, index, false, 'overlay');
            glowing ||= node.fillGlow?.enabled === true;
        });
        if (glowing) {
            // A glow ends where the sector beside it glows too, so every sector is resolved before any is ended.
            this.glowRing.endGlows(this.itemSelection, addSectorDatum);
        } else {
            this.glowRing.release();
        }
        this.phantomSelection.each((node, datum, index) => {
            updateSectorFn(node, datum, index, false, 'overlay');
            // A phantom casts its shadow with the sectors', but no glow of its own.
            node.fillGlow = undefined;
        });

        this.innerCircleCutoutSelection.each((sector, datum) => {
            // Resolved exactly as the real sector's is, so the erased outline matches what is drawn.
            const format = atRest?.of(datum) ?? this.getItemStyle(datum, false, true, undefined, legendItemValues);

            if (animationDisabled) {
                sector.startAngle = datum.startAngle;
                sector.endAngle = datum.endAngle;
                sector.innerRadius = datum.innerRadius;
                sector.outerRadius = datum.outerRadius;
            }

            sector.fill = undefined;
            sector.stroke = undefined;
            sector.strokeWidth = 0;
            sector.fillShadow = undefined;
            sector.fillGlow = undefined;
            sector.drawingMode = 'cutout';
            sector.cornerRadius = format.cornerRadius;

            this.applyGap(sector, datum, this.getStrokeInset(format.stroke, format.strokeWidth));
            this.applySelectedOffset(sector, datum.datumIndex);
        });

        this.highlightSelection.each((node, datum, index) => {
            updateSectorFn(node, datum, index, true, drawingMode);

            node.visible = datum.datumIndex === highlightedDatum?.datumIndex;
        });
        this.phantomHighlightSelection.each((node, datum, index) => {
            updateSectorFn(node, datum, index, true, drawingMode);
            node.fillGlow = undefined;

            node.visible = datum.datumIndex === highlightedDatum?.datumIndex;
        });

        // The labels resolve legend-linked highlights the same way the sectors do, so a label on a series that
        // does not own the hovered legend item is lit with its sector rather than dimmed as another series.
        if (!this.usesPlacedLabels) {
            this.updateCalloutLineNodes(legendItemValues);
            this.updateCalloutLabelNodes(seriesRect, legendItemValues);
        }
        this.updateSectorLabelNodes(legendItemValues);
        this.updateInnerLabelNodes();
        this.updateZerosumRings();

        this.animationState.transition('update');
    }

    private updateCalloutLineNodes(legendItemValues: string[] | undefined) {
        const { strokes } = this.options;
        const { offset } = this.options.calloutLabel;
        const highlightedDatum = this.ctx.highlightManager?.getActiveHighlight();
        const seriesHighlighted = this.isSeriesHighlighted(highlightedDatum, legendItemValues);

        for (const line of this.calloutLabelSelection.selectByTag<Line>(DonutNodeTag.CalloutLine)) {
            const datum = line.unsafeClosestDatum() as PieDonutNodeDatum;
            const isDatumHighlighted =
                seriesHighlighted && this.isItemHighlighted(highlightedDatum, datum.datumIndex) === true;
            const { length: calloutLength, strokeWidth, color, colors } = this.getCalloutLineStyle(datum, false);
            const calloutStrokeWidth = strokeWidth;
            const calloutColors: string[] = isStringFillArray(colors) ? colors : strokes;
            const { calloutLabel: label, outerRadius, datumIndex } = datum;
            const placed = placedPolarLabel(this.calloutLabels.get(datumIndex)) != null;

            if (label?.text != null && label.text !== '' && !label.hidden && outerRadius !== 0 && placed) {
                line.visible = true;
                line.strokeWidth = calloutStrokeWidth;
                line.stroke = color ?? cycledValue(calloutColors, datumIndex);
                line.strokeOpacity =
                    this.getHighlightStyle(isDatumHighlighted, datum.datumIndex, undefined, legendItemValues).opacity ??
                    1;
                line.fill = undefined;

                const lineEndRadius = outerRadius + label.collisionRadiusOffset + calloutLength;
                const x1 = datum.midCos * outerRadius;
                const y1 = datum.midSin * outerRadius;
                let x2 = datum.midCos * lineEndRadius;
                let y2 = datum.midSin * lineEndRadius;

                const isMoved = label.collisionTextAlign != null || label.collisionOffsetY !== 0;
                if (isMoved && label.box != null) {
                    // Get the closest point to the text bounding box
                    const box = label.box;
                    let cx = x2;
                    let cy = y2;
                    if (x2 < box.x) {
                        cx = box.x;
                    } else if (x2 > box.x + box.width) {
                        cx = box.x + box.width;
                    }
                    if (y2 < box.y) {
                        cy = box.y;
                    } else if (y2 > box.y + box.height) {
                        cy = box.y + box.height;
                    }
                    // Apply label offset
                    const dx = cx - x2;
                    const dy = cy - y2;
                    const length = Math.sqrt(Math.pow(dx, 2) + Math.pow(dy, 2));
                    const paddedLength = length - offset;
                    if (paddedLength > 0) {
                        x2 = x2 + (dx * paddedLength) / length;
                        y2 = y2 + (dy * paddedLength) / length;
                    }
                }

                line.x1 = x1;
                line.y1 = y1;
                line.x2 = x2;
                line.y2 = y2;
            } else {
                line.visible = false;
            }
        }
    }

    private getLabelOverflow(box: BBox, seriesRect: BBox) {
        const seriesLeft = -this.centerX;
        const seriesRight = seriesLeft + seriesRect.width;
        const seriesTop = -this.centerY;
        const seriesBottom = seriesTop + seriesRect.height;
        const errPx = 1; // Prevents errors related to floating point calculations
        let maxWidth = box.width;
        if (box.x + errPx < seriesLeft) {
            maxWidth = (box.x + box.width - seriesLeft) / box.width;
        } else if (box.x + box.width - errPx > seriesRight) {
            maxWidth = (seriesRight - box.x) / box.width;
        }

        const hasVerticalOverflow = box.y + errPx < seriesTop || box.y + box.height - errPx > seriesBottom;
        const hasSurroundingSeriesOverflow = this.bboxIntersectsSurroundingSeries(box);
        return { maxWidth, hasVerticalOverflow, hasSurroundingSeriesOverflow };
    }

    private bboxIntersectsSurroundingSeries(box: BBox) {
        const { surroundingRadius } = this;
        if (surroundingRadius == null) {
            return false;
        }
        const corners = [
            { x: box.x, y: box.y },
            { x: box.x + box.width, y: box.y },
            { x: box.x + box.width, y: box.y + box.height },
            { x: box.x, y: box.y + box.height },
        ];
        const sur2 = surroundingRadius ** 2;
        return corners.some((corner) => corner.x ** 2 + corner.y ** 2 > sur2);
    }

    /**
     * Where the label's text anchor sits, so that the near edge of its drawn box - not the text - lands at the
     * end of the callout line. Probing and painting must agree exactly, so both go through here.
     */
    private getCalloutLabelAnchor(
        { midCos, midSin }: PieDonutNodeDatum,
        label: PieDonutLabelDatum,
        outerRadius: number,
        { extent, calloutLength, text, font }: ReturnType<DonutSeries['getCalloutLabelMetrics']>
    ) {
        const box = Text.measureBBox(text, 0, 0, {
            font,
            textAlign: label.collisionTextAlign ?? label.textAlign,
            textBaseline: label.textBaseline,
        }).grow(extent);

        // The anchor lies within its box, so sliding the box along the mid-angle clears it at the first near edge.
        const nearX = midCos >= 0 ? -box.x : box.x + box.width;
        const nearY = midSin >= 0 ? -box.y : box.y + box.height;
        const clearX = midCos === 0 ? Infinity : nearX / Math.abs(midCos);
        const clearY = midSin === 0 ? Infinity : nearY / Math.abs(midSin);
        const boxInset = Math.max(0, Math.min(clearX, clearY));

        const radius =
            outerRadius + label.collisionRadiusOffset + calloutLength + this.options.calloutLabel.offset + boxInset;
        const x = midCos * radius;
        const y = midSin * radius + label.collisionOffsetY;
        return { x, y, box: box.translate(x, y) };
    }

    /** Nothing here depends on the collision offsets, so it is resolved once and reused across every probe. */
    private getCalloutLabelMetrics(datum: PieDonutNodeDatum, label: PieDonutLabelDatum, isHighlight = false) {
        const { calloutLabel } = this.options;
        const style = this.getLabelStyle(datum, calloutLabel, 'calloutLabel', isHighlight);
        const fitted = this.fitCalloutLabel(label.text, style);
        return {
            style,
            extent: expandLabelPadding(style),
            calloutLength: this.getCalloutLineStyle(datum, false).length,
            text: fitted.text,
            font: fontWithSize(style, fitted.fontSize),
        };
    }

    private getCalloutLabelBBox(
        datum: Has<'calloutLabel', PieDonutNodeDatum>,
        metrics = this.getCalloutLabelMetrics(datum, datum.calloutLabel)
    ): BBox {
        return this.getCalloutLabelAnchor(datum, datum.calloutLabel, datum.outerRadius, metrics).box;
    }

    private computeCalloutLabelCollisionOffsets(isBoxHidden: (box: BBox) => boolean) {
        const { radiusScale } = this;
        const minSpacing = CALLOUT_LABEL_MIN_SPACING;
        const innerRadius = radiusScale.convert(0);

        const shouldSkip = (datum: PieDonutNodeDatum) => {
            const label = datum.calloutLabel;
            return !label || datum.outerRadius === 0;
        };

        const fullData = this.calloutNodeData;
        const data = fullData.filter((t): t is Has<'calloutLabel', PieDonutNodeDatum> => !shouldSkip(t));
        for (const datum of data) {
            const label = datum.calloutLabel;
            if (label == null) continue;

            label.hidden = false;
            label.collisionTextAlign = undefined;
            label.collisionOffsetY = 0;
            label.collisionRadiusOffset = 0;
        }

        const metrics = new Map(data.map((d) => [d, this.getCalloutLabelMetrics(d, d.calloutLabel)] as const));
        const metricsOf = (d: (typeof data)[number]) => metrics.get(d)!;
        const labelBox = (d: (typeof data)[number]) => this.getCalloutLabelBBox(d, metricsOf(d));

        const crossesCalloutLine = (box: BBox, d: (typeof data)[number]) => {
            const { midCos, midSin, outerRadius } = d;
            const lineEndRadius = outerRadius + d.calloutLabel.collisionRadiusOffset + metricsOf(d).calloutLength;
            const x1 = midCos * outerRadius;
            const y1 = midSin * outerRadius;
            const x2 = midCos * lineEndRadius;
            const y2 = midSin * lineEndRadius;

            // This runs for every pair of labels, so reject on the segment's extent before the exact test.
            if (
                Math.max(x1, x2) < box.x ||
                Math.min(x1, x2) > box.x + box.width ||
                Math.max(y1, y2) < box.y ||
                Math.min(y1, y2) > box.y + box.height
            ) {
                return false;
            }

            // A line wholly inside the box crosses none of its edges, so containment is a separate question.
            return box.containsPoint(x1, y1) || boxCrossesSegment(box, x1, y1, x2, y2);
        };

        // Every callout line is radial, so a box can only be crossed by lines at an angle it subtends from the
        // centre. Sorting the labels by that angle turns a scan over all of them into a walk of a narrow arc.
        const byAngle = data
            .map((d) => ({ angle: normalizeAngle360(Math.atan2(d.midSin, d.midCos)), datum: d }))
            .sort((a, b) => a.angle - b.angle);

        const firstAtOrAfter = (angle: number) => {
            let low = 0;
            let high = byAngle.length;
            while (low < high) {
                const mid = (low + high) >> 1;
                if (byAngle[mid].angle < angle) {
                    low = mid + 1;
                } else {
                    high = mid;
                }
            }
            return low;
        };

        /** How many other labels' callout lines `box` crosses, stopping once it reaches `budget`. */
        const countCrossedCalloutLines = (
            box: BBox,
            arc: Arc | undefined,
            self: (typeof data)[number],
            budget: number
        ) => {
            // A label always sits at the end of its own line, so only the other lines are obstacles.
            const count = (d: (typeof data)[number], lines: number) =>
                d !== self && !d.calloutLabel.hidden && crossesCalloutLine(box, d) ? lines + 1 : lines;

            let lines = 0;
            if (arc == null) {
                for (const { datum } of byAngle) {
                    lines = count(datum, lines);
                    if (lines >= budget) break;
                }
                return lines;
            }

            const total = byAngle.length;
            for (let steps = 0, i = firstAtOrAfter(arc.start) % total; steps < total; steps++, i = (i + 1) % total) {
                const { angle, datum } = byAngle[i];
                if (normalizeAngle360(angle - arc.start) > arc.sweep) break;

                lines = count(datum, lines);
                if (lines >= budget) break;
            }
            return lines;
        };

        const leftLabels = data.filter((d) => d.midCos < 0).sort((a, b) => a.midSin - b.midSin);
        const rightLabels = data.filter((d) => d.midCos >= 0).sort((a, b) => a.midSin - b.midSin);
        const topLabels = data
            .filter((d) => d.midSin < 0 && d.calloutLabel?.textAlign === 'center')
            .sort((a, b) => a.midCos - b.midCos);
        const bottomLabels = data
            .filter((d) => d.midSin >= 0 && d.calloutLabel?.textAlign === 'center')
            .sort((a, b) => a.midCos - b.midCos);

        const avoidNeighbourYCollision = (
            label: (typeof data)[number],
            next: (typeof data)[number],
            direction: 'to-top' | 'to-bottom'
        ) => {
            const box = labelBox(label).grow(minSpacing / 2);
            const other = labelBox(next).grow(minSpacing / 2);
            // The full collision is not detected, because sometimes
            // the next label can appear behind the label with offset
            const collidesOrBehind =
                box.x < other.x + other.width &&
                box.x + box.width > other.x &&
                (direction === 'to-top' ? box.y < other.y + other.height : box.y + box.height > other.y);
            if (collidesOrBehind) {
                next.calloutLabel.collisionOffsetY =
                    direction === 'to-top' ? box.y - other.y - other.height : box.y + box.height - other.y;
            }
        };

        const avoidYCollisions = (labels: typeof data) => {
            const midLabel = labels.slice().sort((a, b) => Math.abs(a.midSin) - Math.abs(b.midSin))[0];
            const midIndex = labels.indexOf(midLabel);
            for (let i = midIndex - 1; i >= 0; i--) {
                const prev = labels[i + 1];
                const next = labels[i];
                avoidNeighbourYCollision(prev, next, 'to-top');
            }
            for (let i = midIndex + 1; i < labels.length; i++) {
                const prev = labels[i - 1];
                const next = labels[i];
                avoidNeighbourYCollision(prev, next, 'to-bottom');
            }
        };

        let maxOuterRadius = 0;
        let extentSum = 0;
        const sectorObstacles = fullData.map((datum) => {
            const { startAngle, endAngle, outerRadius } = datum;
            maxOuterRadius = Math.max(maxOuterRadius, outerRadius);
            const sector = { startAngle, endAngle, innerRadius, outerRadius };
            const box = sectorBox(sector);
            extentSum += box.width + box.height;
            // Probes move the label, never the sector, so the sector's geometry is resolved once.
            const arc = { start: normalizeAngle360(startAngle), sweep: Math.abs(endAngle - startAngle) };
            return { box, sector, arc, edges: sectorEdges(sector), outerRadiusSquared: outerRadius * outerRadius };
        });

        // The bisection probes this far more often than anything else in the pass, so prune before the exact test.
        const sectorIndex = new SpatialIndex<(typeof sectorObstacles)[number]>();
        sectorIndex.reset(
            BBox.merge(sectorObstacles.map(({ box }) => box)),
            gridCellSize(extentSum, 2 * sectorObstacles.length)
        );
        for (const obstacle of sectorObstacles) {
            sectorIndex.insert(obstacle.box, obstacle);
        }

        // Anything lying in both the box and a sector shares an angle and a radius with each, so a sector past
        // either bound cannot overlap. Both rejects are far cheaper than `boxOverlapsSector`, the exact test.
        const collidesSectors = (box: BBox, arc: Arc | undefined) => {
            const dx = Math.max(box.x, 0, -(box.x + box.width));
            const dy = Math.max(box.y, 0, -(box.y + box.height));
            const nearestRadiusSquared = dx * dx + dy * dy;

            return sectorIndex.query(
                box,
                (obstacle) =>
                    nearestRadiusSquared <= obstacle.outerRadiusSquared &&
                    (arc == null || arcsOverlap(arc, obstacle.arc)) &&
                    box.collidesBBox(obstacle.box) &&
                    boxOverlapsSector(box, obstacle.sector, obstacle.edges)
            );
        };

        const avoidSectorCollisions = () => {
            // A push moves the label along its mid-angle without resizing it, so each side is measured once and
            // every probe of that side is the same box translated. Re-measuring per probe dominated this pass.
            interface Placement {
                /** The unpadded box at zero offset; every probe of this side is it, translated. */
                base: BBox;
                /** Covers this side at every offset, so obstacle rejects can use it without re-deriving one. */
                arc: Arc | undefined;
            }

            const placements = new Map<(typeof data)[number], Map<CanvasTextAlign | undefined, Placement>>();
            const probe = new BBox(0, 0, 0, 0);

            const placementOf = (d: (typeof data)[number], side: CanvasTextAlign | undefined) => {
                let bySide = placements.get(d);
                if (bySide == null) {
                    bySide = new Map<CanvasTextAlign | undefined, Placement>();
                    placements.set(d, bySide);
                }

                const cached = bySide.get(side);
                if (cached != null) return cached;

                const label = d.calloutLabel;
                const { collisionTextAlign, collisionRadiusOffset } = label;
                label.collisionTextAlign = side;
                label.collisionRadiusOffset = 0;
                const base = labelBox(d);
                label.collisionTextAlign = collisionTextAlign;
                label.collisionRadiusOffset = collisionRadiusOffset;

                // Obstacles are tested against the padded box, so the arc has to cover that rather than the text.
                const padded = base.clone().grow(minSpacing / 2);

                // A push slides the box away from the centre, which only narrows the angles it covers, so the
                // zero-offset arc covers every offset - but only while the box lies wholly ahead of the centre.
                const outward =
                    Math.min(
                        d.midCos * padded.x + d.midSin * padded.y,
                        d.midCos * (padded.x + padded.width) + d.midSin * padded.y,
                        d.midCos * padded.x + d.midSin * (padded.y + padded.height),
                        d.midCos * (padded.x + padded.width) + d.midSin * (padded.y + padded.height)
                    ) > 0;

                const placement: Placement = { base, arc: outward ? boxArc(padded) : undefined };
                bySide.set(side, placement);
                return placement;
            };

            /** The unpadded probe box. Consumed before the next is taken, so they all share one instance. */
            const probeBox = ({ base }: Placement, d: (typeof data)[number], offset: number) => {
                probe.x = base.x + d.midCos * offset;
                probe.y = base.y + d.midSin * offset;
                probe.width = base.width;
                probe.height = base.height;
                return probe;
            };

            // A sector is cleared by the margin labels keep from each other, so a remedy never stops flush to an arc.
            const encroachesSector = (placement: Placement, d: (typeof data)[number], offset: number) =>
                collidesSectors(probeBox(placement, d, offset).grow(minSpacing / 2), placement.arc);

            // Sector overlaps must go; crossing a neighbour's callout line is lesser, so it only ranks candidates.
            // Line crossings rank a candidate only against an incumbent it ties with on sectors, so one that
            // already loses needs no count at all and a tying one can stop as soon as it cannot win.
            const overlaps = (
                d: (typeof data)[number],
                placement: Placement,
                box: BBox,
                best?: { sectors: number; lines: number }
            ) => {
                box = box.grow(minSpacing / 2);
                const sectors = collidesSectors(box, placement.arc) ? 1 : 0;
                if (best != null && sectors > best.sectors) return { sectors, lines: 0 };

                const lineBudget = sectors === best?.sectors ? best.lines + 1 : Infinity;
                return { sectors, lines: countCrossedCalloutLines(box, placement.arc, d, lineBudget) };
            };

            // Setting the text beside its line keeps the label at its own radius, so it outranks a longer callout.
            const sidesToTry = (d: (typeof data)[number]): (CanvasTextAlign | undefined)[] =>
                d.calloutLabel.textAlign === 'center'
                    ? [undefined, d.midCos < 0 ? 'right' : 'left', d.midCos < 0 ? 'left' : 'right']
                    : [undefined];

            // No sector reaches past the largest radius, which bounds the search: `limit` is the upper bracket.
            const smallestClearingPush = (d: (typeof data)[number], placement: Placement, limit: number) => {
                if (encroachesSector(placement, d, limit)) return;

                let colliding = 0;
                let clear = limit;
                for (let i = 0; i < 8; i++) {
                    const offset = (colliding + clear) / 2;
                    if (encroachesSector(placement, d, offset)) {
                        colliding = offset;
                    } else {
                        clear = offset;
                    }
                }
                return clear;
            };

            const resolve = (d: (typeof data)[number]) => {
                const label = d.calloutLabel;
                if (label.hidden) return;

                const place = (side: CanvasTextAlign | undefined, offset: number) => {
                    label.collisionTextAlign = side;
                    label.collisionRadiusOffset = offset;
                };

                place(undefined, 0);
                const seed = placementOf(d, undefined);
                let best = {
                    side: undefined as CanvasTextAlign | undefined,
                    offset: 0,
                    ...overlaps(d, seed, probeBox(seed, d, 0)),
                };
                if (best.sectors === 0 && best.lines === 0) return;

                let clearPlacementHidden = false;
                const consider = (side: CanvasTextAlign | undefined, offset: number) => {
                    const placement = placementOf(d, side);
                    const box = probeBox(placement, d, offset);
                    // A remedy that costs the label its visibility is worse than the overlap it was avoiding.
                    if (isBoxHidden(box)) {
                        clearPlacementHidden ||= !encroachesSector(placement, d, offset);
                        return;
                    }

                    // Ranked on sector overlaps first, then line crossings, and only then on how far it moved.
                    const candidate = { side, offset, ...overlaps(d, placement, box, best) };
                    if (candidate.sectors !== best.sectors) {
                        if (candidate.sectors < best.sectors) best = candidate;
                    } else if (candidate.lines !== best.lines) {
                        if (candidate.lines < best.lines) best = candidate;
                    } else if (candidate.offset < best.offset) {
                        best = candidate;
                    }
                };

                // Index 0 is the placement `best` was seeded from, so re-probing it can never win.
                const sides = sidesToTry(d);
                for (const side of sides.slice(1)) {
                    consider(side, 0);
                    // Nothing beats an unmoved label that overlaps nothing, so the pushes below cannot improve on it.
                    if (best.sectors === 0 && best.lines === 0 && best.offset === 0) {
                        place(best.side, 0);
                        return;
                    }
                }

                const limit = maxOuterRadius - d.outerRadius;
                if (limit > 0) {
                    for (const side of sides) {
                        const offset = smallestClearingPush(d, placementOf(d, side), limit);
                        if (offset != null) consider(side, offset);
                    }
                }

                if (best.sectors > 0 && clearPlacementHidden) {
                    // The only placements clear of the sectors cannot be shown, so there is no room for the label.
                    place(undefined, 0);
                    label.hidden = true;
                    return;
                }
                if (best.sectors > 0) {
                    // Nothing clears the sectors, so settle for the side that at least moves off their mid-angle.
                    place(sides.length > 1 ? sides[1] : undefined, 0);
                    return;
                }
                place(best.side, best.offset);
            };

            // A push lengthens a callout line, so labels settled earlier may end up crossing it: sweep twice.
            // A sweep that moved nothing leaves the next one nothing to react to, so it can stop there.
            for (let pass = 0; pass < 2; pass++) {
                let moved = false;
                for (const d of data) {
                    resolve(d);
                    const { collisionTextAlign, collisionRadiusOffset } = d.calloutLabel;
                    moved ||= collisionTextAlign != null || collisionRadiusOffset !== 0;
                }
                if (!moved) break;
            }
        };

        const avoidXCollisions = (labels: typeof data) => {
            const labelsCollideLabelsByY = data.some((datum) => datum.calloutLabel.collisionOffsetY !== 0);

            const boxes = labels.map((label) => labelBox(label));
            const paddedBoxes = boxes.map((box) => box.clone().grow(minSpacing / 2));

            let labelsCollideLabelsByX = false;
            for (let i = 0; i < paddedBoxes.length && !labelsCollideLabelsByX; i++) {
                const box = paddedBoxes[i];
                for (let j = i + 1; j < labels.length; j++) {
                    const other = paddedBoxes[j];
                    if (box.collidesBBox(other)) {
                        labelsCollideLabelsByX = true;
                        break;
                    }
                }
            }

            // Where a series has one radius, siding the whole group is its only remedy for a sector overlap.
            if (
                !labelsCollideLabelsByX &&
                !labelsCollideLabelsByY &&
                !boxes.some((box) => collidesSectors(box, boxArc(box)))
            ) {
                return false;
            }

            let sided = false;
            for (const d of labels) {
                const label = d.calloutLabel;
                // Sector overlaps have already picked a side; overriding it here would undo their remedy.
                if (label.textAlign !== 'center' || label.collisionTextAlign != null) continue;
                if (d.midCos < 0) {
                    label.collisionTextAlign = 'right';
                } else if (d.midCos > 0) {
                    label.collisionTextAlign = 'left';
                } else {
                    label.collisionTextAlign = 'center';
                }
                sided = true;
            }
            return sided;
        };

        avoidSectorCollisions();
        const shown = (labels: typeof data) => labels.filter((d) => !d.calloutLabel.hidden);
        const [shownLeft, shownRight, shownTop, shownBottom] = [leftLabels, rightLabels, topLabels, bottomLabels].map(
            shown
        );
        // The remaining passes resolve labels against each other, so a lone label has nothing left to avoid.
        if (shownLeft.length + shownRight.length > 1) {
            // Siding a label resizes the box the Y cascade measured, and the X pass in turn reads the
            // offsets that cascade produced, so re-cascade once the sides settle. A group already holding
            // one side is left alone, making the second round a fixed point rather than a cut-off.
            for (let round = 0; round < 2; round++) {
                avoidYCollisions(shownLeft);
                avoidYCollisions(shownRight);
                const topSided = avoidXCollisions(shownTop);
                const bottomSided = avoidXCollisions(shownBottom);
                if (!topSided && !bottomSided) break;

                for (const d of data) {
                    d.calloutLabel.collisionOffsetY = 0;
                }
            }
        }
    }

    private fitCalloutLabel(text: NormalisedTextOrSegments, style: FontOptions) {
        return fitLabelTextAutoSize(text, resolveLabelFit(this.options.calloutLabel, false), style);
    }

    private getLabelStyle(
        datum: PieDonutNodeDatum,
        label: NormalisedCollisionFreeSeriesLabelOptions<AgDonutSeriesLabelFormatterParams>,
        labelPath: string,
        isHighlight = false
    ) {
        const activeHighlight = this.ctx.highlightManager?.getActiveHighlight();
        return getLabelStyles(this, datum, this.makeLabelFormatterParams(), label, isHighlight, activeHighlight, [
            'series',
            `${this.declarationOrder}`,
            labelPath,
        ]);
    }

    private hasCalloutLabel(datum: PieDonutNodeDatum): datum is Has<'calloutLabel', PieDonutNodeDatum> {
        const label = datum.calloutLabel;
        const outerRadius = Math.max(0, this.radiusScale.convert(datum.radius));
        return label?.text != null && label.text !== '' && outerRadius !== 0 && !label.hidden;
    }

    /** The callout label as drawn: probing it for the label solve and painting it must agree. */
    private resolveCalloutLabel(
        datum: Has<'calloutLabel', PieDonutNodeDatum>,
        seriesRect: BBox | undefined,
        isHighlight: boolean
    ) {
        const label = datum.calloutLabel;
        const outerRadius = Math.max(0, this.radiusScale.convert(datum.radius));
        const metrics = this.getCalloutLabelMetrics(datum, label, isHighlight);
        const { style, text: fittedText, font } = metrics;
        const { x, y } = this.getCalloutLabelAnchor(datum, label, outerRadius, metrics);
        const align = { textAlign: label.collisionTextAlign ?? label.textAlign, textBaseline: label.textBaseline };

        let text = fittedText;
        let visible = true;
        if (this.options.calloutLabel.avoidCollisions && seriesRect != null) {
            const probe = this.calloutProbeText;
            probe.text = fittedText;
            probe.x = x;
            probe.y = y;
            probe.setFont(font);
            probe.setAlign(align);
            probe.setBoxing(style);
            const box = probe.getBBox();
            const { maxWidth, hasVerticalOverflow } = this.getLabelOverflow(box, seriesRect);
            if (box.width > maxWidth) {
                const options: WrapOptions = { font, textWrap: 'on-space', overflow: 'hide', maxWidth };
                text = wrapTextOrSegments(fittedText, options);
            }
            visible = !hasVerticalOverflow;
        }
        return { x, y, text, font, style, align, visible };
    }

    private updateCalloutLabelNodes(seriesRect: BBox | undefined, legendItemValues: string[] | undefined) {
        const highlightedDatum = this.ctx.highlightManager?.getActiveHighlight();
        const seriesHighlighted = this.isSeriesHighlighted(highlightedDatum, legendItemValues);

        for (const text of this.calloutLabelSelection.selectByTag<Text>(DonutNodeTag.CalloutLabel)) {
            const datum: PieDonutNodeDatum = text.unsafeClosestDatum();
            if (!this.hasCalloutLabel(datum) || placedPolarLabel(this.calloutLabels.get(datum.datumIndex)) == null) {
                text.visible = false;
                continue;
            }

            const isDatumHighlighted =
                seriesHighlighted && this.isItemHighlighted(highlightedDatum, datum.datumIndex) === true;
            const {
                x,
                y,
                text: displayText,
                font,
                style,
                align,
                visible,
            } = this.resolveCalloutLabel(datum, seriesRect, isDatumHighlighted);

            text.text = displayText;
            text.x = x;
            text.y = y;
            text.setFont(font);
            text.setAlign(align);
            text.setBoxing(style);
            text.fill = style.color;
            text.fillOpacity =
                this.getHighlightStyle(isDatumHighlighted, datum.datumIndex, undefined, legendItemValues).opacity ?? 1;
            text.visible = visible;
        }
    }

    override computeLabelsBBox(options: { hideWhenNecessary: boolean }, seriesRect: BBox) {
        const { calloutLabel } = this.options;
        const minSpacing = CALLOUT_LABEL_MIN_SPACING;

        if (!calloutLabel.avoidCollisions) {
            return null;
        }

        this.maybeRefreshNodeData();

        this.updateRadiusScale(false);

        const textBoxes: BBox[] = [];
        const text = new Text();

        let titleBox: BBox | undefined = undefined;
        const { title } = this.options;
        if (title.text != null && title.text !== '' && title.enabled) {
            const dy = this.getTitleTranslationY();
            if (Number.isFinite(dy)) {
                text.text = title.text;
                text.x = 0;
                text.y = dy;
                text.setFont(title);
                text.setAlign({
                    textBaseline: 'bottom',
                    textAlign: 'center',
                });
                titleBox = text.getBBox();
                textBoxes.push(titleBox);
            }
        }

        const titleCleanArea =
            titleBox == null
                ? undefined
                : new BBox(
                      titleBox.x - minSpacing,
                      -this.centerY,
                      titleBox.width + 2 * minSpacing,
                      titleBox.y + titleBox.height + minSpacing + this.centerY
                  );

        const isBoxHidden = (box: BBox) => {
            if (titleCleanArea != null && box.collidesBBox(titleCleanArea)) return true;
            if (!options.hideWhenNecessary) return false;

            const { maxWidth, hasVerticalOverflow, hasSurroundingSeriesOverflow } = this.getLabelOverflow(
                box,
                seriesRect
            );
            return hasVerticalOverflow || box.width > maxWidth || hasSurroundingSeriesOverflow;
        };

        this.computeCalloutLabelCollisionOffsets(isBoxHidden);

        for (const datum of this.calloutNodeData) {
            const label = datum.calloutLabel;
            if (!label || datum.outerRadius === 0) {
                continue;
            }

            const metrics = this.getCalloutLabelMetrics(datum, label);
            const { x, y } = this.getCalloutLabelAnchor(datum, label, datum.outerRadius, metrics);
            text.text = metrics.text;
            text.x = x;
            text.y = y;
            text.setFont(metrics.font);
            text.setAlign({
                textAlign: label.collisionTextAlign ?? label.textAlign,
                textBaseline: label.textBaseline,
            });
            text.setBoxing(metrics.style);
            const box = text.getBBox();
            label.box = box;

            // Hide labels that where pushed too far by the collision avoidance algorithm
            if (
                label.hidden ||
                Math.abs(label.collisionOffsetY) > CALLOUT_LABEL_MAX_COLLISION_OFFSET ||
                isBoxHidden(box)
            ) {
                label.hidden = true;
                continue;
            }

            label.hidden = false;
            textBoxes.push(box);
        }
        if (textBoxes.length === 0) {
            return null;
        }
        return BBox.merge(textBoxes);
    }

    override getLabelData(seriesRect?: BBox): PointLabelDatum[] {
        const data: PointLabelDatum[] = [];
        this.labelTargets = [];
        this.calloutLabelData(data, seriesRect);
        this.sectorLabelData(data);
        this.titleLabelData(data);
        this.innerLabelData(data);
        return data;
    }

    private pushLabel(
        data: PointLabelDatum[],
        label: PolarLabelDatum,
        style: PolarLabelStyle,
        fitTarget?: PolarFitTarget,
        fit?: LabelFitDescriptor,
        collision?: PolarLabelCollision
    ) {
        data.push(polarLabelDatum(label, style, this.centerX, this.centerY, undefined, fitTarget, fit, collision));
        this.labelTargets.push({ label });
    }

    // Callouts are spread by the layout pass before the solve, so they register where that pass left them.
    private calloutLabelData(data: PointLabelDatum[], seriesRect: BBox | undefined) {
        const { calloutLabels } = this;
        calloutLabels.clear();
        for (const datum of this.calloutNodeData) {
            if (!this.hasCalloutLabel(datum)) continue;
            const { x, y, text, font, style, align, visible } = this.resolveCalloutLabel(datum, seriesRect, false);
            if (!visible) continue;
            const label: PolarLabelDatum = { x, y, text, ...align };
            calloutLabels.set(datum.datumIndex, label);
            this.pushLabel(data, label, { font, boxPadding: expandLabelBoxExtent(style), boxed: labelHasBox(style) });
        }
    }

    private sectorLabelData(data: PointLabelDatum[]) {
        const { sectorLabels } = this;
        const { sectorLabel } = this.options;
        sectorLabels.clear();
        if (!sectorLabel.enabled) return;

        const { positionOffset, positionRatio } = sectorLabel;
        const policy = resolveAlwaysLabelFit(sectorLabel);
        // A wedge label is never drawn past its wedge, so text the wedge cannot hold is hidden rather than kept.
        const wedgePolicy = resolveAlwaysLabelFit(sectorLabel, true);
        const boxedPolicy = { ...wedgePolicy, boxed: true };
        const unboxedPolicy = { ...wedgePolicy, boxed: false };
        const innerRadius = this.radiusScale.convert(0);
        const centred = innerRadius <= 0 && this.visibleSectorCount() === 1;
        const { nodeData } = this;

        for (let i = 0; i < nodeData.length; i++) {
            const datum = nodeData[i];
            const { outerRadius } = datum;
            if (datum.sectorLabel == null || outerRadius === 0) continue;

            const font = this.getLabelStyle(datum, sectorLabel, 'sectorLabel');
            const boxed = labelHasBox(font);
            // The wedge holds the drawn box, not the glyphs, so the region owes the box the extent it is styled with.
            const boxPadding = expandLabelBoxExtent(font);
            const labelRadius = innerRadius * (1 - positionRatio) + outerRadius * positionRatio + positionOffset;
            const x = centred ? 0 : datum.midCos * labelRadius;
            const y = centred ? 0 : datum.midSin * labelRadius;
            let fitPolicy = policy;
            let fitTarget: PolarFitTarget;
            if (centred) {
                // A centred single-sector label fits the square inscribed in the pie, like the inner label.
                const holeExtent = insetItemSpan(2 * outerRadius, this.sectorLabelInset(datum)) * Math.SQRT1_2;
                fitTarget = { container: { width: holeExtent, height: holeExtent } };
            } else {
                const outline = this.sectorOutline(datum, i);
                fitPolicy = boxed ? boxedPolicy : unboxedPolicy;
                // The label keeps its configured position, so its text fits the room there rather than moving.
                fitTarget = { outline, inset: this.sectorLabelInset(datum), anchored: true };
            }

            const label: PolarLabelDatum = {
                x,
                y,
                text: datum.sectorLabel.text,
                textAlign: 'center',
                textBaseline: 'middle',
            };
            sectorLabels.set(datum.datumIndex, label);
            const fit = { text: label.text, policy: fitPolicy, font, boxPadding, boxed, boundByRegion: true };
            // A label its wedge cannot hold is dropped, never kept drawn past the wedge.
            const collision = { alwaysShow: false, entityIndex: datum.datumIndex };
            this.pushLabel(data, label, { font, boxPadding, boxed }, fitTarget, fit, collision);
        }
    }

    private titleLabelData(data: PointLabelDatum[]) {
        this.titleLabel = undefined;
        const { title } = this.options;
        const y = this.getTitleTranslationY();
        if (!title.enabled || title.text == null || title.text === '' || !Number.isFinite(y)) return;

        const label: PolarLabelDatum = { x: 0, y, text: title.text, textAlign: 'center', textBaseline: 'bottom' };
        const box = Text.measureBBox(label.text, label.x, label.y, { font: title, ...label });
        if (this.bboxIntersectsSurroundingSeries(box)) return;

        this.titleLabel = label;
        this.pushLabel(data, label, { font: title, boxPadding: NO_PADDING, boxed: false });
    }

    private innerLabelData(data: PointLabelDatum[]) {
        this.innerLabelTargets = [];
        const { innerLabels = [] } = this.options;
        if (innerLabels.length === 0) return;

        const innerRadius = this.getInnerRadius();
        const holeRadius = innerRadius > 0 ? innerRadius : this.getOuterRadius();
        // The inner labels fit the square inscribed in the hole circle (diagonal 2·r ⇒ side r·√2).
        const holeBox = { width: holeRadius * Math.SQRT2, height: holeRadius * Math.SQRT2 };
        // Lines are stacked by box bottom; the default `alphabetic` baseline drops each by a descent.
        const align = { textAlign: 'center', textBaseline: 'bottom' } as const;
        const texts = innerLabels.map((innerLabel) =>
            fitLabelToContainer(innerLabel.text, undefined, innerLabel, holeBox)
        );
        const boxes = texts.map((text, i) => Text.measureBBox(text, 0, 0, { font: innerLabels[i], ...align }));

        const marginTop = (index: number) => (index === 0 ? 0 : innerLabels[index].spacing);
        const marginBottom = (index: number) => (index === innerLabels.length - 1 ? 0 : innerLabels[index].spacing);
        const totalWidth = boxes.reduce((max, bbox) => Math.max(max, bbox.width), 0);
        const totalHeight = boxes.reduce((sum, bbox, i) => sum + bbox.height + marginTop(i) + marginBottom(i), 0);
        if (Math.hypot(totalWidth / 2, totalHeight / 2) > holeRadius) return;

        for (let i = 0, prev = -totalHeight / 2; i < boxes.length; i++) {
            const bottom = boxes[i].height + prev + marginTop(i);
            prev = bottom + marginBottom(i);
            const label: PolarLabelDatum = { x: 0, y: bottom, text: texts[i], ...align };
            this.innerLabelTargets.push(label);
            this.pushLabel(data, label, { font: innerLabels[i], boxPadding: NO_PADDING, boxed: false });
        }
    }

    getLabelObstacles() {
        const { nodeData, id } = this;
        const obstacles: LabelObstacle[] = [];
        for (let i = 0; i < nodeData.length; i++) {
            const datum = nodeData[i];
            if (!datum.enabled || datum.outerRadius <= 0) continue;
            obstacles.push(polarOutlineObstacle(this.sectorOutline(datum, i), id, datum.datumIndex));
        }
        return obstacles;
    }

    private readonly sectorOutlines = new ItemOutlines(() => new SectorOutline());
    // The outline a drawn label is held to, re-aimed per label, as a highlight selection has no pool index.
    private readonly drawnOutline = new SectorOutline();
    private readonly outlineSector = { startAngle: 0, endAngle: 0, innerRadius: 0, outerRadius: 0, radialEdgeInset: 0 };
    private readonly drawnLineBox = { x: 0, y: 0, width: 0, height: 0 };

    /** The outline of the wedge `datum` draws, the series' `index`th, re-aimed in place. */
    private sectorOutline(datum: PieDonutNodeDatum, index: number) {
        return this.aimSectorOutline(this.sectorOutlines.at(index), datum);
    }

    private aimSectorOutline(outline: SectorOutline, datum: PieDonutNodeDatum) {
        const { outlineSector } = this;
        outlineSector.startAngle = datum.startAngle;
        outlineSector.endAngle = datum.endAngle;
        outlineSector.innerRadius = datum.innerRadius;
        outlineSector.outerRadius = datum.outerRadius;
        outlineSector.radialEdgeInset = this.getSideInset(datum, 0);
        return outline.set(this.centerX, this.centerY, outlineSector);
    }

    /** Whether the wedge holds each line of the drawn label, or a boxed label's whole box, as it was fitted to. */
    private isDrawnInWedge(text: Text, datum: PieDonutNodeDatum) {
        const outline = this.aimSectorOutline(this.drawnOutline, datum);
        const inset = this.sectorLabelInset(datum);
        const { drawnLineBox, centerX, centerY } = this;
        for (const { x, y, width, height } of text.getDrawnBoxes()) {
            drawnLineBox.x = x + centerX;
            drawnLineBox.y = y + centerY;
            drawnLineBox.width = width;
            drawnLineBox.height = height;
            if (!outline.contains(drawnLineBox, inset)) return false;
        }
        return true;
    }

    override updatePlacedLabelData(placed: PlacedLabel<unknown>[], seriesRect?: BBox) {
        writePlacedPolarLabels(this.labelTargets, placed);
        const { dataModel, processedData } = this;
        const legendItemValues =
            dataModel == null || processedData == null
                ? undefined
                : this.getProcessedDataValues(dataModel, processedData).legendItemValues;
        this.updateTitleNode();
        this.updateCalloutLineNodes(legendItemValues);
        this.updateCalloutLabelNodes(seriesRect, legendItemValues);
        this.updateSectorLabelNodes(legendItemValues);
        this.updateInnerLabelNodes();
    }

    private updateSectorLabelNodes(legendItemValues: string[] | undefined) {
        const { options, sectorLabels } = this;
        const highlightedDatum = this.ctx.highlightManager?.getActiveHighlight();
        const seriesHighlighted = this.isSeriesHighlighted(highlightedDatum, legendItemValues);

        const updateSelection = (selection: Selection<PieDonutNodeDatum, Text<PieDonutNodeDatum>>) =>
            selection.each((text, datum) => {
                const { outerRadius } = datum;
                const label = outerRadius === 0 ? undefined : placedPolarLabel(sectorLabels.get(datum.datumIndex));
                if (datum.sectorLabel == null || label == null) {
                    text.visible = false;
                    return;
                }

                const isDatumHighlighted =
                    seriesHighlighted && this.isItemHighlighted(highlightedDatum, datum.datumIndex) === true;
                const style = this.getLabelStyle(datum, options.sectorLabel, 'sectorLabel', isDatumHighlighted);
                text.fill = style.color;
                text.fillOpacity =
                    this.getHighlightStyle(isDatumHighlighted, datum.datumIndex, undefined, legendItemValues).opacity ??
                    1;
                text.text = label.fittedText ?? label.text;
                text.x = label.x + (label.offsetX ?? 0);
                text.y = label.y + (label.offsetY ?? 0);
                text.setFont(fontWithSize(style, label.fittedFontSize));
                text.setAlign(label);
                text.setBoxing(style);
                text.visible = this.isDrawnInWedge(text, datum);
            });

        updateSelection(this.labelSelection);
        updateSelection(this.highlightLabelSelection);
    }

    private updateInnerLabelNodes() {
        const { innerLabelTargets } = this;
        this.innerLabelsSelection.each((text, datum, index) => {
            const label = placedPolarLabel(innerLabelTargets.at(index));
            text.fontStyle = datum.fontStyle;
            text.fontWeight = datum.fontWeight;
            text.fontSize = datum.fontSize;
            text.fontFamily = datum.fontFamily;
            text.lineHeight = datum.lineHeight;
            text.fill = datum.color;
            text.textAlign = 'center';
            text.textBaseline = 'bottom';
            text.text = label?.text ?? datum.text;
            text.x = 0;
            text.y = label?.y ?? 0;
            text.visible = label != null;
        });
    }

    private updateZerosumRings() {
        // The Circle `size` is the diameter
        this.zerosumOuterRing.size = this.getOuterRadius() * 2;
        this.zerosumInnerRing.size = this.getInnerRadius() * 2;
    }

    override createNodeParams(datum: PieDonutNodeDatum) {
        return {
            ...super.createNodeParams(datum),
            angleKey: this.options.angleKey,
            radiusKey: this.options.radiusKey,
            calloutLabelKey: this.options.calloutLabelKey,
            sectorLabelKey: this.options.sectorLabelKey,
        };
    }

    protected override pickNodeClosestDatum(point: Point): SeriesNodePickMatch | undefined {
        return pickByMatchingAngle(this, point);
    }

    protected override pickNodesInBBoxPredicate() {
        return pickSectorsInBBoxPredicate(this);
    }

    override getTooltipContent(datumIndex: number): TooltipContent | undefined {
        const {
            id: seriesId,
            dataModel,
            processedData,
            options,
            ctx: { formatManager },
        } = this;
        const {
            legendItemKey,
            calloutLabelKey,
            calloutLabelName,
            sectorLabelKey,
            sectorLabelName,
            angleKey,
            angleName,
            radiusKey,
            radiusName,
            tooltip,
        } = options;
        const title = toPlainText(this.options.title.text);

        if (!dataModel || !processedData) return;

        const datum = processedData.dataSources.get(this.id)?.data?.[datumIndex];
        const processedDataValues = this.getProcessedDataValues(dataModel, processedData);
        const { angleRawValues } = processedDataValues;
        const angleRawValue = angleRawValues[datumIndex];

        const labelValues = this.getLabelContent(datumIndex, datum, processedDataValues);
        const label = labelValues.legendItem ?? labelValues.callout ?? labelValues.sector ?? angleName;

        const domain = extractDomain(dataModel.getDomain(this, `angleRaw`, 'value', processedData));
        const angleContent =
            formatManager.format(this.callWithContext.bind(this), {
                type: 'number',
                value: angleRawValue,
                datum,
                seriesId,
                legendItemName: undefined,
                key: angleKey,
                source: 'tooltip',
                property: 'angle',
                domain,
                boundSeries: this.getFormatterContext('angle'),
                fractionDigits: undefined,
                visibleDomain: undefined,
            }) ?? formatValue(angleRawValue, 3);

        return this.formatTooltipWithContext(
            tooltip,
            {
                title,
                symbol: this.legendItemSymbol(datumIndex),
                data: [{ label: toPlainText(label), fallbackLabel: this.keyName(angleKey), value: angleContent }],
            },
            {
                seriesId,
                datum,
                title: angleName,
                legendItemKey,
                calloutLabelKey,
                calloutLabelName,
                sectorLabelKey,
                sectorLabelName,
                angleKey,
                angleName,
                radiusKey,
                radiusName,
                ...withoutCasts(this.getItemStyle({ datum, datumIndex }, false, false)),
            }
        );
    }

    private legendItemSymbol(datumIndex: number): LegendSymbolOptions {
        const datum = this.processedData?.dataSources.get(this.id)?.data?.[datumIndex];
        const sectorFormat = this.getItemStyle({ datum, datumIndex }, false, false);
        const { fillOpacity, strokeOpacity, strokeWidth, lineDash, lineDashOffset } = this.options;

        let { fill } = sectorFormat;
        const { stroke } = sectorFormat;
        if (isGradientFill(fill)) {
            fill = { ...fill, gradient: 'linear', rotation: 0, reverse: false };
        }

        return {
            marker: {
                fill,
                stroke,
                fillOpacity,
                strokeOpacity,
                strokeWidth,
                lineDash,
                lineDashOffset,
            },
        };
    }

    getLegendData(legendType: ChartLegendType): CategoryLegendDatum[] {
        const {
            visible,
            processedData,
            dataModel,
            id: seriesId,
            ctx: { legendManager },
        } = this;

        if (!dataModel || !processedData || legendType !== 'category') {
            return [];
        }

        const { angleKey, calloutLabelKey, sectorLabelKey, legendItemKey, showInLegend } = this.options;

        if (
            (legendItemKey == null || legendItemKey === '') &&
            (calloutLabelKey == null || calloutLabelKey === '' || calloutLabelKey === angleKey) &&
            (sectorLabelKey == null || sectorLabelKey === '' || sectorLabelKey === angleKey)
        ) {
            return [];
        }

        const processedDataValues = this.getProcessedDataValues(dataModel, processedData);
        const { angleRawValues } = processedDataValues;

        const { title } = this.options;
        const titleText = title.showInLegend === true ? title.text : undefined;
        const legendData: CategoryLegendDatum[] = [];

        const hideZeros = this.options.hideZeroValueSectorsInLegend;
        const readLegendItemName =
            legendItemKey == null ? undefined : datumKeyReader(legendItemKey, dataModel.suppressFieldDotNotation);
        const rawData = processedData.dataSources.get(this.id)?.data;
        const invalidData = processedData.invalidData?.get(this.id);
        for (let datumIndex = 0; datumIndex < processedData.input.count; datumIndex++) {
            const datum = rawData?.[datumIndex] as any;
            const angleRawValue = angleRawValues[datumIndex];

            if (invalidData?.[datumIndex] === true || (hideZeros && angleRawValue === 0)) {
                continue;
            }

            const labelParts = [];
            if (titleText != null && titleText !== '') {
                labelParts.push(titleText);
            }
            const labels = this.getLabelContent(datumIndex, datum, processedDataValues);

            if (legendItemKey != null && legendItemKey !== '' && labels.legendItem !== undefined) {
                labelParts.push(labels.legendItem);
            } else if (
                calloutLabelKey != null &&
                calloutLabelKey !== '' &&
                calloutLabelKey !== angleKey &&
                labels.callout !== undefined
            ) {
                labelParts.push(labels.callout);
            } else if (
                sectorLabelKey != null &&
                sectorLabelKey !== '' &&
                sectorLabelKey !== angleKey &&
                labels.sector !== undefined
            ) {
                labelParts.push(labels.sector);
            }

            if (labelParts.length === 0) continue;

            legendData.push({
                legendType: 'category',
                id: seriesId,
                datum,
                itemId: datumIndex,
                seriesId,
                hideToggleOtherSeries: true,
                enabled: visible && (legendManager?.getItemEnabled({ seriesId, itemId: datumIndex }) ?? true),
                label: {
                    text: labelParts.map((s) => toPlainText(s)).join(' - '),
                },
                symbol: this.legendItemSymbol(datumIndex),
                legendItemName: readLegendItemName?.(datum),
                hideInLegend: showInLegend === false,
            });
        }

        return legendData;
    }

    // Used for grid
    setLegendState(enabledItems: boolean[]) {
        const {
            id: seriesId,
            ctx: { legendManager, eventsHub },
        } = this;
        for (const [itemId, enabled] of enabledItems.entries()) {
            legendManager?.toggleItem(enabled, seriesId, itemId);
        }
        eventsHub.emit('chart:request-update', { type: ChartUpdateType.SERIES_UPDATE });
    }

    override animateEmptyUpdateReady(_data?: PolarAnimationData) {
        const { animationManager } = this.ctx;

        const fns = preparePieSeriesAnimationFunctions(
            true,
            this.options.rotation,
            this.radiusScale,
            this.previousRadiusScale
        );
        fromToMotion(
            this.id,
            'nodes',
            animationManager,
            [this.itemSelection, this.highlightSelection, this.phantomSelection, this.phantomHighlightSelection],
            fns.nodes,
            (node) => this.getDatumId(node.unsafeDatum.datumIndex)
        );
        fromToMotion(
            this.id,
            'innerCircleCutout',
            animationManager,
            [this.innerCircleCutoutSelection],
            prepareInnerCircleCutoutAnimationFunctions(fns),
            (node) => this.getDatumId(node.unsafeDatum.datumIndex)
        );
        fromToMotion(this.id, `innerCircle`, animationManager, [this.innerCircleSelection], fns.innerCircle);

        seriesLabelFadeInAnimation(this, 'callout', animationManager, this.calloutLabelSelection);
        seriesLabelFadeInAnimation(this, 'sector', animationManager, this.labelSelection, this.highlightLabelSelection);
        seriesLabelFadeInAnimation(this, 'inner', animationManager, this.innerLabelsSelection);

        this.previousRadiusScale.range = this.radiusScale.range;
    }

    override animateWaitingUpdateReady() {
        const {
            itemSelection,
            highlightSelection,
            phantomSelection,
            phantomHighlightSelection,
            processedData,
            radiusScale,
            previousRadiusScale,
        } = this;
        const { animationManager } = this.ctx;
        const dataDiff = processedData?.reduced?.diff?.[this.id];

        this.ctx.animationManager.stopByAnimationGroupId(this.id);

        const supportedDiff = (dataDiff?.moved.size ?? 0) === 0;
        const hasKeys = (processedData?.defs.keys.length ?? 0) > 0;
        const hasUniqueKeys = processedData?.reduced?.animationValidation?.uniqueKeys ?? true;
        if (!supportedDiff || !hasKeys || !hasUniqueKeys) {
            this.ctx.animationManager.skipCurrentBatch();
        }

        const noVisibleData = !this.nodeData.some((n) => n.enabled);
        const fns = preparePieSeriesAnimationFunctions(false, this.options.rotation, radiusScale, previousRadiusScale);
        fromToMotion(
            this.id,
            'nodes',
            animationManager,
            [itemSelection, highlightSelection, phantomSelection, phantomHighlightSelection],
            fns.nodes,
            (node) => this.getDatumId(node.unsafeDatum.datumIndex),
            dataDiff
        );
        fromToMotion(
            this.id,
            'innerCircleCutout',
            animationManager,
            [this.innerCircleCutoutSelection],
            prepareInnerCircleCutoutAnimationFunctions(fns),
            (node) => this.getDatumId(node.unsafeDatum.datumIndex),
            dataDiff
        );
        fromToMotion(this.id, `innerCircle`, animationManager, [this.innerCircleSelection], fns.innerCircle);

        seriesLabelFadeInAnimation(this, 'callout', this.ctx.animationManager, this.calloutLabelSelection);
        seriesLabelFadeInAnimation(
            this,
            'sector',
            this.ctx.animationManager,
            this.labelSelection,
            this.highlightLabelSelection
        );

        if (this.noVisibleData !== noVisibleData) {
            this.noVisibleData = noVisibleData;
            seriesLabelFadeInAnimation(this, 'inner', this.ctx.animationManager, this.innerLabelsSelection);
        }

        this.previousRadiusScale.range = this.radiusScale.range;
    }

    override animateClearingUpdateEmpty() {
        const {
            itemSelection,
            highlightSelection,
            phantomSelection,
            phantomHighlightSelection,
            radiusScale,
            previousRadiusScale,
        } = this;
        const { animationManager } = this.ctx;

        const fns = preparePieSeriesAnimationFunctions(false, this.options.rotation, radiusScale, previousRadiusScale);
        fromToMotion(
            this.id,
            'nodes',
            animationManager,
            [itemSelection, highlightSelection, phantomSelection, phantomHighlightSelection],
            fns.nodes,
            (node) => this.getDatumId(node.unsafeDatum.datumIndex)
        );
        fromToMotion(
            this.id,
            'innerCircleCutout',
            animationManager,
            [this.innerCircleCutoutSelection],
            prepareInnerCircleCutoutAnimationFunctions(fns),
            (node) => this.getDatumId(node.unsafeDatum.datumIndex)
        );
        fromToMotion(this.id, `innerCircle`, animationManager, [this.innerCircleSelection], fns.innerCircle);

        seriesLabelFadeOutAnimation(this, 'callout', this.ctx.animationManager, this.calloutLabelSelection);
        seriesLabelFadeOutAnimation(
            this,
            'sector',
            this.ctx.animationManager,
            this.labelSelection,
            this.highlightLabelSelection
        );
        seriesLabelFadeOutAnimation(this, 'inner', this.ctx.animationManager, this.innerLabelsSelection);

        this.previousRadiusScale.range = this.radiusScale.range;
    }

    getDatumId(datumIndex: number) {
        const { dataModel, processedData } = this;
        if (!dataModel || !processedData) {
            return `${datumIndex}`;
        }

        const { calloutLabelKey, sectorLabelKey, legendItemKey } = this.options;

        if (!processedData.reduced?.animationValidation?.uniqueKeys) {
            return `${datumIndex}`;
        }

        if (legendItemKey != null && legendItemKey !== '') {
            const legendItemKeys = dataModel.resolveKeysById(this, 'legendItemKey', processedData);
            return createDatumId(legendItemKeys[datumIndex]);
        } else if (calloutLabelKey != null && calloutLabelKey !== '') {
            const calloutLabelKeys = dataModel.resolveKeysById(this, 'calloutLabelKey', processedData);
            return createDatumId(calloutLabelKeys[datumIndex]);
        } else if (sectorLabelKey != null && sectorLabelKey !== '') {
            const sectorLabelKeys = dataModel.resolveKeysById(this, 'sectorLabelKey', processedData);
            return createDatumId(sectorLabelKeys[datumIndex]);
        }

        return `${datumIndex}`;
    }

    override getChartAriaLabel(caption: string, series: readonly UnknownSeries[]) {
        return seriesCountChartAriaLabel(this.ctx.localeManager, caption, series.length);
    }

    protected override hasItemLabels(): boolean {
        return this.options.sectorLabel.enabled;
    }

    protected override hasItemStylers(): boolean {
        const { itemStyler, calloutLabel, sectorLabel } = this.options;
        return (
            this.isSelectionEnabled() ||
            itemStyler != null ||
            calloutLabel.itemStyler != null ||
            sectorLabel.itemStyler != null
        );
    }
}

const donutSeriesAreaLayout: SeriesAreaLayout<DonutSeries> = { layoutSeries: layoutDonutSeries };

/** Fits every donut to one circle around the labels and nests each ring inside the next. */
async function layoutDonutSeries(donuts: DonutSeries[], seriesRect: BBox) {
    await fitCircleToLabels(seriesRect, donuts, (centerX, centerY, radius) => {
        for (const donut of donuts) {
            donut.centerX = centerX;
            donut.centerY = centerY;
            donut.radius = radius;
        }
        if (donuts.length > 1) {
            const innerRadii = donuts
                .map((donut) => ({ donut, innerRadius: donut.getInnerRadius() }))
                .sort((a, b) => a.innerRadius - b.innerRadius);
            innerRadii.at(-1)!.donut.surroundingRadius = undefined;
            for (let i = 0; i < innerRadii.length - 1; i++) {
                innerRadii[i].donut.surroundingRadius = innerRadii[i + 1].innerRadius;
            }
        }
    });
}
