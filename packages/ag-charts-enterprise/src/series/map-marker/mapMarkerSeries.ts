import { type AgItemShadowStyle, type AgMapMarkerSeriesStyle, _ModuleSupport } from 'ag-charts-community';
import {
    type BoxBounds,
    type CallbackParamRules,
    type ChartAnimationPhase,
    ColorScale,
    type DynamicContext,
    type Feature,
    type FeatureCollection,
    type Geometry,
    Group,
    InsetMaskFitRegion,
    type LabelFit,
    type LabelFitDescriptor,
    LinearScale,
    type NormalisedChartLabelStyleOptions,
    type NormalisedMapMarkerSeriesOwnOptions,
    type NormalisedMapMarkerSeriesStyle,
    type PlacedLabel,
    type Point,
    type PointLabelDatum,
    PointerEvents,
    Selection,
    type SeriesLabelDefaults,
    type SizedPoint,
    StateMachine,
    Text,
    type ZIndex,
    applySizeMode,
    configureColorScale,
    datumKeyReader,
    drawnStrokeWidth,
    findDiscreteColorBinLabel,
    fitLabelText,
    fitLabelTextOrOverflow,
    formatValue,
    insideMarkerPolicy,
    isSupportedMarkerShape,
    itemLabelClearance,
    labelMarkers,
    markerShapeAnalysis,
    measureLabelText,
    resolveLabelFit,
    resolveSeriesLabelDefaults,
    stampRestingMarker,
    toArray,
    withoutCasts,
} from 'ag-charts-core';
import type {
    BBox,
    InsideMarkerFit,
    InsideMarkerPolicyScratch,
    LabelLineLayout,
    LabelMarkers,
    MarkerShapeAnalysis,
    NormalisedTextOrSegments,
    RestingItemStyles,
} from 'ag-charts-core';
import {
    type AgDrawingMode,
    type AgMapMarkerSeriesItemStylerParams,
    type AgMapMarkerSeriesLabelFormatterParams,
} from 'ag-charts-types';

import { geometryBbox, projectGeometry } from '../map-util/geometryUtil';
import { LonLatBBox } from '../map-util/lonLatBbox';
import { prepareMapMarkerAnimationFunctions } from '../map-util/mapUtil';
import { MapZIndexMap } from '../map-util/mapZIndexMap';
import { markerPositions } from '../map-util/markerUtil';
import type { MercatorScale } from '../map-util/mercatorScale';
import { getTopologyShapeFillBBox } from '../map-util/shapeFillBBox';
import { TopologySeries } from '../map-util/topologySeries';
import type { ITopology } from '../map-util/topologyTypes';

const {
    fromToMotion,
    getMissCount,
    buildColorCategoryLegendData,
    buildGradientLegendDatum,
    colorScaleLegendFormatterContext,
    createDatumId,
    SeriesNodePickMode,
    valueProperty,
    computeMarkerFocusBounds,
    Marker,
    getLabelStyles,
    expandLabelBoxExtent,
    labelHasBox,
} = _ModuleSupport;

type MapMarkerStyle = Required<NormalisedMapMarkerSeriesStyle> & { opacity: number };

const MAP_MARKER_STYLE_KEYS = [
    'size',
    'shape',
    'fill',
    'fillOpacity',
    'stroke',
    'strokeWidth',
    'strokeOpacity',
    'lineDash',
    'lineDashOffset',
] as const;

interface MapMarkerNodeLabelDatum extends PointLabelDatum {
    readonly datumIndex: number;
    readonly datumId: string | number | boolean;
}

export interface MapMarkerNodeDatum extends _ModuleSupport.DataModelSeriesNodeDatum {
    readonly index: number;
    readonly idValue: string | undefined;
    readonly lonValue: number | undefined;
    readonly latValue: number | undefined;
    readonly labelValue: string | undefined;
    readonly colorValue: number | undefined;
    readonly sizeValue: number | undefined;
    readonly legendItemName: string | undefined;
    readonly point: Readonly<SizedPoint>;
    style: AgMapMarkerSeriesStyle & AgItemShadowStyle;
    /** The label placed at this marker, stamped with the marker as drawn. */
    label: MapMarkerNodeLabelDatum | undefined;
}

interface MapMarkerNodeDataContext extends _ModuleSupport.DataModelSeriesNodeDataContext<
    MapMarkerNodeDatum,
    MapMarkerNodeLabelDatum
> {}

interface MarkerDataValues {
    readonly idValue: string | undefined;
    readonly lonValue: number | undefined;
    readonly latValue: number | undefined;
    readonly labelValue: string | undefined;
    readonly sizeValue: number | undefined;
    readonly colorValue: number | undefined;
}

type MapMarkerAnimationState = 'empty' | 'ready' | 'waiting' | 'clearing';
type MapMarkerAnimationEvent = {
    update: undefined;
    updateData: undefined;
    highlight: undefined;
    resize: undefined;
    clear: undefined;
    reset: undefined;
    skip: undefined;
};

type MapMarkerStyledItem = Pick<MapMarkerNodeDatum, 'datumIndex' | 'datum' | 'colorValue' | 'sizeValue'>;
type MapMarkerStyles = RestingItemStyles<
    MapMarkerStyledItem,
    Required<NormalisedMapMarkerSeriesStyle> & AgItemShadowStyle
>;
export class MapMarkerSeries
    extends TopologySeries<
        MapMarkerNodeDatum,
        NormalisedMapMarkerSeriesOwnOptions,
        MapMarkerNodeLabelDatum,
        MapMarkerNodeDataContext
    >
    implements ITopology
{
    static override readonly className = 'MapMarkerSeries';
    static readonly type = 'map-marker' as const;

    scale: MercatorScale | undefined;

    public topologyBounds: LonLatBBox | undefined;

    private _chartTopology?: FeatureCollection = undefined;

    public override getNodeData(): MapMarkerNodeDatum[] | undefined {
        return this.contextNodeData?.nodeData;
    }

    private get topology() {
        return this.options.topology ?? this._chartTopology;
    }

    override get hasData() {
        const { latitudeKey, longitudeKey } = this.options;
        const hasLatLon = latitudeKey != null && longitudeKey != null;
        return super.hasData && (this.topology != null || hasLatLon);
    }

    // The lines of an unboxed label in its resolved style; a boxed one collides by its box.
    private labelLineLayout: LabelLineLayout | undefined;

    private readonly colorScale = new ColorScale();
    private readonly sizeScale = new LinearScale();
    /** How an `inside`-only label is fitted to its marker this pass, as scatter fits its own. */
    private labelInsideMarkerFit: InsideMarkerFit | undefined;
    /** Whether an item styler can resize or reshape markers, so the engine re-fits their labels to the resting marker. */
    private labelInsideMarkerRefits = false;
    private readonly labelInsideMarkerPolicy: InsideMarkerPolicyScratch = {
        policy: {},
        region: new InsetMaskFitRegion(),
    };

    private readonly markerGroup = this.contentGroup.appendChild(
        new Group({ name: 'markerGroup', batchShadows: 'shared' })
    );

    private labelSelection = Selection.select<Text<PlacedLabel<MapMarkerNodeLabelDatum>>>(this.labelGroup, Text);
    private highlightLabelSelection = Selection.select<Text<PlacedLabel<MapMarkerNodeLabelDatum>>>(
        this.highlightLabelGroup,
        Text,
        false
    );
    private markerSelection = Selection.select<_ModuleSupport.Marker<MapMarkerNodeDatum>>(
        this.markerGroup,
        Marker,
        false
    );
    private highlightMarkerSelection = Selection.select<_ModuleSupport.Marker<MapMarkerNodeDatum>>(
        this.highlightNodeGroup,
        Marker
    );
    private placedLabelData: PlacedLabel<MapMarkerNodeLabelDatum>[] = [];

    private contextNodeData?: MapMarkerNodeDataContext;

    private readonly animationState: StateMachine<MapMarkerAnimationState, MapMarkerAnimationEvent>;

    constructor(moduleCtx: DynamicContext<_ModuleSupport.ChartRegistry>) {
        super({
            moduleCtx,
            categoryKey: undefined,
            propertyKeys: {
                size: ['colorKey'],
                color: ['colorKey'],
                label: ['labelKey'],
            },
            propertyNames: {
                size: ['sizeName'],
                color: ['colorName'],
                label: ['labelName'],
            },
            pickModes: [SeriesNodePickMode.EXACT_SHAPE_MATCH, SeriesNodePickMode.NEAREST_NODE],
            usesPlacedLabels: true,
        });

        this.animationState = new StateMachine<MapMarkerAnimationState, MapMarkerAnimationEvent>(
            'empty',
            {
                empty: {
                    update: {
                        target: 'ready',
                        action: () => this.animateMarkers(),
                    },
                    reset: 'empty',
                    skip: 'ready',
                },
                ready: {
                    updateData: 'waiting',
                    clear: 'clearing',
                    resize: () => this.resetAllAnimation(),
                    reset: 'empty',
                    skip: 'ready',
                },
                waiting: {
                    update: {
                        target: 'ready',
                        action: () => this.animateMarkers(),
                    },
                    // chart.ts transitions to updateData on zoom change
                    resize: {
                        target: 'ready',
                        action: () => this.resetAllAnimation(),
                    },
                    reset: 'empty',
                    skip: 'ready',
                },
                clearing: {
                    update: {
                        target: 'empty',
                        action: () => this.resetAllAnimation(),
                    },
                    reset: 'empty',
                    skip: 'ready',
                },
            },
            () => this.checkProcessedDataAnimatable()
        );
    }

    override renderToOffscreenCanvas(): boolean {
        return true;
    }

    setChartTopology(topology: any): void {
        this._chartTopology = topology;
        if (this.topology === topology) {
            this.nodeDataRefresh = true;
        }
    }

    protected override contentZIndex(zIndex: number): ZIndex {
        return [MapZIndexMap.Marker, zIndex];
    }

    override setZIndex(zIndex: number): boolean {
        super.setZIndex(zIndex);

        this.highlightGroup.zIndex = [MapZIndexMap.MarkerHighlight, zIndex];

        return true;
    }

    private isLabelEnabled() {
        return this.options.labelKey != null && this.options.label.enabled;
    }

    override async processData(dataController: _ModuleSupport.DataController): Promise<void> {
        if (this.data == null) return;

        const { data, sizeScale, colorScale } = this;
        const { topologyIdKey, idKey, latitudeKey, longitudeKey, sizeKey, colorKey, labelKey, sizeDomain } =
            this.options;

        const featureById = this.buildFeatureMap(topologyIdKey);

        const sizeScaleType = this.sizeScale.type;
        const colorScaleType = this.colorScale.type;
        const mercatorScaleType = this.scale?.type;

        const hasLatLon = latitudeKey != null && longitudeKey != null;
        const { dataModel, processedData } = await this.requestDataModel<any, any, true>(dataController, data, {
            props: [
                ...(idKey == null
                    ? []
                    : [
                          valueProperty(idKey, mercatorScaleType, { id: 'idValue', includeProperty: false }),
                          valueProperty(idKey, mercatorScaleType, {
                              id: 'featureValue',
                              includeProperty: false,
                              processor: () => (datum) => featureById.get(datum as string),
                          }),
                      ]),
                ...(hasLatLon
                    ? [
                          valueProperty(latitudeKey, mercatorScaleType, { id: 'latValue' }),
                          valueProperty(longitudeKey, mercatorScaleType, { id: 'lonValue' }),
                      ]
                    : []),
                ...(labelKey == null || labelKey === ''
                    ? []
                    : [valueProperty(labelKey, 'category', { id: 'labelValue' })]),
                ...(sizeKey == null || sizeKey === ''
                    ? []
                    : [valueProperty(sizeKey, sizeScaleType, { id: 'sizeValue' })]),
                ...(colorKey == null || colorKey === ''
                    ? []
                    : [valueProperty(colorKey, colorScaleType, { id: 'colorValue', invalidValue: undefined })]),
            ],
        });

        const featureValues =
            idKey == null
                ? undefined
                : dataModel.resolveColumnById<Feature | undefined>(this, `featureValue`, processedData, 'object');
        const latValues = hasLatLon
            ? dataModel.resolveColumnById(this, `latValue`, processedData, 'number')
            : undefined;
        const lonValues = hasLatLon
            ? dataModel.resolveColumnById(this, `lonValue`, processedData, 'number')
            : undefined;
        this.topologyBounds = processedData.dataSources
            .get(this.id)
            ?.data.reduce<LonLatBBox | undefined>((current, _datum, datumIndex) => {
                const feature: Feature | undefined = featureValues?.[datumIndex];
                const geometry = feature?.geometry;
                if (geometry != null) {
                    current = geometryBbox(geometry, current);
                }
                if (latValues != null && lonValues != null) {
                    const lon = lonValues[datumIndex];
                    const lat = latValues[datumIndex];
                    current = LonLatBBox.extend(current, lon, lat, lon, lat);
                }
                return current;
            }, undefined);

        if (sizeKey != null) {
            const sizeIdx = dataModel.resolveProcessedDataIndexById(this, `sizeValue`);
            const processedSize = processedData.domain.values[sizeIdx] ?? [];
            sizeScale.domain = sizeDomain ?? processedSize;
        }

        if (this.isColorScaleValid()) {
            const colorKeyIdx = dataModel.resolveProcessedDataIndexById(this, 'colorValue');
            const domain = processedData.domain.values[colorKeyIdx];
            configureColorScale(colorScale, this.options.colorScale, domain, this.ctx.logger);
        }

        this.animationState.transition('updateData');
    }

    private isColorScaleValid() {
        const { colorKey } = this.options;
        if (colorKey == null || colorKey === '') {
            return false;
        }

        const { dataModel, processedData } = this;
        if (!dataModel || !processedData) {
            return false;
        }

        const colorIdx = dataModel.resolveProcessedDataIndexById(this, 'colorValue');
        const dataCount = processedData.input.count;
        const missCount = getMissCount(this, processedData.defs.values[colorIdx].missing);
        const colorDataMissing = dataCount === 0 || dataCount === missCount;
        return !colorDataMissing;
    }

    private getLabelDatum(
        node: MapMarkerNodeDatum,
        labelValue: string | undefined,
        labelFit: LabelFit | undefined,
        labelStyle: NormalisedChartLabelStyleOptions & { fontSize: number },
        labelRegion: BoxBounds | undefined
    ): MapMarkerNodeLabelDatum | undefined {
        // A label the styler disabled is left out of the label data, so it reserves no placement space and
        // acts as no obstacle — hiding it at render time alone would still displace its neighbours.
        if (labelValue == null || !labelStyle.enabled) return;

        const { labelKey, label, shape } = this.options;
        if (labelKey == null || !label.enabled) return;

        const { datum, datumIndex, index, idValue, lonValue, latValue, point } = node;
        const placement = toArray(label.placement)[0];
        const labelText = this.getLabelText<AgMapMarkerSeriesLabelFormatterParams>(
            labelValue,
            datum,
            labelKey,
            'label',
            [],
            label,
            { value: labelValue, datum, ...this.makeLabelFormatterParams() }
        );
        if (labelText == null) return;

        const insideMarkerFit = this.labelInsideMarkerFit;
        // Inflate the text by the label's drawn box (padding + border stroke) so collisions avoid the box.
        const box = expandLabelBoxExtent(labelStyle);
        let insideAnalysis: MarkerShapeAnalysis | undefined;
        let fittedText: NormalisedTextOrSegments;
        let fit: LabelFitDescriptor | undefined;
        if (insideMarkerFit == null) {
            fittedText = fitLabelText(labelText, labelFit, labelStyle);
        } else {
            insideAnalysis = markerShapeAnalysis(shape);
            // The engine keeps a re-fitted label's policy, so only a label fitted once may share the scratch.
            const refits = this.labelInsideMarkerRefits;
            const scratch = refits ? undefined : this.labelInsideMarkerPolicy;
            const policy = insideMarkerPolicy(insideMarkerFit, insideAnalysis, point.size, undefined, scratch);
            // Like scatter, an `alwaysShow` label keeps its text on a marker too small to hold even an ellipsis.
            const fitOverflow = label.collision.alwaysShow ? insideMarkerFit.base : undefined;
            fittedText = fitLabelTextOrOverflow(labelText, policy, fitOverflow, labelStyle);
            if (refits) {
                // The engine re-fits a marker a styler draws at another size or shape from the unfitted text.
                fit = {
                    text: labelText,
                    policy,
                    font: labelStyle,
                    boxPadding: box,
                    boxed: labelHasBox(labelStyle),
                    fitOverflow,
                    insideMarker: insideMarkerFit,
                    boundByRegion: false,
                };
            }
        }
        const text = measureLabelText(fittedText, labelStyle);
        const width = text.width + box.left + box.right;
        const height = text.height + box.top + box.bottom;
        const anchor = Marker.anchor(shape);

        return {
            point: { x: point.x, y: point.y, size: point.size },
            label: { width, height, text: fittedText },
            anchor,
            markerShape: shape,
            markerStrokeWidth: drawnStrokeWidth(this.options.stroke, this.options.strokeWidth),
            placement,
            // The text is fitted to the shape's inscribed rect, so it is drawn centred on that rect.
            insideOffset: insideAnalysis?.rect.offset,
            // An inside label rides with its marker, so only directional placements can spill out.
            region: placement === 'inside' ? undefined : labelRegion,
            datumIndex,
            datumId: createDatumId(index, idValue, lonValue, latValue),
            fit,
        };
    }

    /** How an `inside`-only label is fitted to its marker; directional fallbacks stay full-size, so have none. */
    private insideOnlyLabelFit(): LabelFit | undefined {
        const { label, labelKey } = this.options;
        if (labelKey == null || !label.enabled) return undefined;
        const placements = toArray(label.placement);
        const insideOnly = placements.length > 0 && placements.every((placement) => placement === 'inside');
        return insideOnly ? resolveLabelFit(label, !label.collision.alwaysShow) : undefined;
    }

    protected override hasItemLabels(): boolean {
        const { labelKey, label } = this.options;
        return labelKey != null && label.enabled;
    }

    private resolveLabelInsideMarkerFit(labelStyle: NormalisedChartLabelStyleOptions) {
        const { label, itemPadding, stroke, strokeWidth } = this.options;
        const base = this.insideOnlyLabelFit();
        this.labelInsideMarkerRefits = base != null && this.restingStyles.enabled;
        if (base == null) {
            this.labelInsideMarkerFit = undefined;
            return;
        }
        this.labelInsideMarkerPolicy.policy = { ...base };
        this.labelInsideMarkerFit = {
            base,
            threshold: label.collision.threshold ?? 0,
            masked: false,
            padding: itemPadding,
            strokeWidth: drawnStrokeWidth(stroke, strokeWidth),
            box: itemLabelClearance(0, expandLabelBoxExtent(labelStyle)),
        };
    }

    private resolveColumn<T>(
        key: string | undefined,
        columnId: string,
        processedData: _ModuleSupport.ProcessedData<any>,
        expectedType: _ModuleSupport.ColumnValueType
    ): T[] | undefined {
        if (key == null || this.dataModel == null) return undefined;
        // expectedType is validated at runtime; the cast only selects the element-typed overload.
        return this.dataModel.resolveColumnById<T>(this, columnId, processedData, expectedType as 'object');
    }

    private resolveDataColumns(processedData: _ModuleSupport.ProcessedData<any>) {
        const { idKey, latitudeKey, longitudeKey, sizeKey, colorKey, labelKey } = this.options;
        const hasLatLon = latitudeKey != null && longitudeKey != null;

        return {
            idValues: this.resolveColumn<string>(idKey, 'idValue', processedData, 'string'),
            featureValues: this.resolveColumn<Feature | undefined>(idKey, 'featureValue', processedData, 'object'),
            latValues: hasLatLon
                ? this.resolveColumn<number>(latitudeKey, 'latValue', processedData, 'number')
                : undefined,
            lonValues: hasLatLon
                ? this.resolveColumn<number>(longitudeKey, 'lonValue', processedData, 'number')
                : undefined,
            labelValues: this.resolveColumn<string>(labelKey, 'labelValue', processedData, 'object'),
            sizeValues: this.resolveColumn<number>(sizeKey, 'sizeValue', processedData, 'number'),
            colorValues: this.resolveColumn<number>(colorKey, 'colorValue', processedData, 'number'),
        };
    }

    private prepareProjectedGeometries(
        idValues: string[] | undefined,
        featureValues: (Feature | undefined)[] | undefined,
        processedData: _ModuleSupport.ProcessedData<any>
    ): Map<string, Geometry> | undefined {
        if (idValues == null || featureValues == null || this.scale == null) return undefined;

        const projectedGeometries = new Map<string, Geometry>();
        for (const [datumIndex] of processedData.dataSources.get(this.id)?.data.entries() ?? []) {
            const id = idValues[datumIndex];
            const geometry = featureValues[datumIndex]?.geometry;
            const projectedGeometry = geometry == null ? undefined : projectGeometry(geometry, this.scale);

            if (id != null && projectedGeometry != null) {
                projectedGeometries.set(id, projectedGeometry);
            }
        }

        return projectedGeometries;
    }

    private calculateMarkerSize(sizeValue: number | undefined): number {
        return sizeValue == null ? this.options.size : this.scaleMarkerSize(sizeValue);
    }

    private scaleMarkerSize(sizeValue: number): number {
        const { sizeScale, options } = this;
        const [min, max] = sizeScale.range;
        return applySizeMode(sizeScale.convertClamped(sizeValue), min, max, options.sizeMode);
    }

    private buildNodeDatum(
        datum: any,
        datumIndex: number,
        index: number,
        point: SizedPoint,
        dataValues: MarkerDataValues,
        atRest: MapMarkerStyles | undefined
    ): MapMarkerNodeDatum {
        const styledItem = { datumIndex, datum, colorValue: dataValues.colorValue, sizeValue: dataValues.sizeValue };
        return {
            series: this,
            datum,
            datumIndex,
            index,
            ...dataValues,
            point,
            midPoint: { x: point.x, y: point.y },
            legendItemName: this.options.legendItemName,
            style: atRest?.of(styledItem) ?? this.getMarkerItemStyle(styledItem, false),
            label: undefined,
        };
    }

    private createNodeFromLatLon(
        datum: any,
        datumIndex: number,
        lonValue: number,
        latValue: number,
        dataValues: MarkerDataValues,
        size: number,
        labelFit: LabelFit | undefined,
        labelStyle: NormalisedChartLabelStyleOptions & { fontSize: number },
        labelRegion: BoxBounds | undefined,
        atRest: MapMarkerStyles | undefined
    ): { node: MapMarkerNodeDatum; label: MapMarkerNodeLabelDatum | undefined } {
        if (this.scale == null) {
            throw new Error('Scale is required for createNodeFromLatLon');
        }

        const [x, y] = this.scale.convert([lonValue, latValue]);
        const point = { x, y, size };

        const node = this.buildNodeDatum(datum, datumIndex, -1, point, dataValues, atRest);

        const label = this.getLabelDatum(node, dataValues.labelValue, labelFit, labelStyle, labelRegion) ?? undefined;
        node.label = label;

        return { node, label };
    }

    private createNodesFromGeometry(
        datum: any,
        datumIndex: number,
        geometry: Geometry,
        dataValues: MarkerDataValues,
        size: number,
        labelFit: LabelFit | undefined,
        labelStyle: NormalisedChartLabelStyleOptions & { fontSize: number },
        labelRegion: BoxBounds | undefined,
        atRest: MapMarkerStyles | undefined
    ): { nodes: MapMarkerNodeDatum[]; labels: MapMarkerNodeLabelDatum[] } {
        const nodes: MapMarkerNodeDatum[] = [];
        const labels: MapMarkerNodeLabelDatum[] = [];

        for (const [index, [x, y]] of markerPositions(geometry, 1).entries()) {
            const point = { x, y, size };

            const node = this.buildNodeDatum(datum, datumIndex, index, point, dataValues, atRest);
            nodes.push(node);

            const label = this.getLabelDatum(node, dataValues.labelValue, labelFit, labelStyle, labelRegion);
            if (label) {
                node.label = label;
                labels.push(label);
            }
        }

        return { nodes, labels };
    }

    private warnMissingGeometries(missingGeometries: string[]): void {
        if (missingGeometries.length === 0) return;

        const missingGeometriesCap = 10;
        if (missingGeometries.length > missingGeometriesCap) {
            const excessItems = missingGeometries.length - missingGeometriesCap;
            missingGeometries.length = missingGeometriesCap;
            missingGeometries.push(`(+${excessItems} more)`);
        }

        this.ctx.logger.warnOnce(`some data items do not have matches in the provided topology`, missingGeometries);
    }

    private buildFeatureMap(topologyIdKey: string): Map<string, Feature> {
        const readTopologyId = datumKeyReader(topologyIdKey, this.suppressFieldDotNotation);
        const featureById = new Map<string, Feature>();

        for (const feature of this.topology?.features.values() ?? []) {
            const property = readTopologyId(feature.properties);
            if (property != null) {
                featureById.set(property, feature);
            }
        }

        return featureById;
    }

    override createNodeData() {
        const { id: seriesId, dataModel, processedData, sizeScale, options, scale } = this;
        const { label, maxSize } = options;

        if (dataModel == null || processedData == null || scale == null) return;

        if (!this.visible) {
            return { itemId: seriesId, nodeData: [], labelData: [] };
        }

        const columns = this.resolveDataColumns(processedData);

        // `minSize` is the explicit lower bound when `sizeKey` is present, defaulting to `size`. It is
        // authoritative: raise the upper bound to it when a smaller `maxSize` would invert the range.
        const markerMinSize = options.minSize ?? options.size;
        sizeScale.range = [markerMinSize, Math.max(markerMinSize, maxSize)];
        // The styler takes no datum here, so one resolved style governs every label of this series;
        // measuring and reserving against it keeps each collision footprint equal to the box drawn.
        const labelStyle = getLabelStyles<AgMapMarkerSeriesLabelFormatterParams>(
            this,
            undefined,
            this.makeLabelFormatterParams(),
            label,
            false,
            undefined
        );
        this.labelLineLayout = labelHasBox(labelStyle) ? undefined : { font: labelStyle, align: 'center' };
        const labelFit = resolveLabelFit(label, !label.collision.alwaysShow);
        const labelRegion = this.resolveLabelPlotRegion(label.collision);
        this.resolveLabelInsideMarkerFit(labelStyle);

        const projectedGeometries = this.prepareProjectedGeometries(
            columns.idValues,
            columns.featureValues,
            processedData
        );

        const nodeData: MapMarkerNodeDatum[] = [];
        const labelData: MapMarkerNodeLabelDatum[] = [];
        const missingGeometries: string[] = [];
        const rawData = processedData.dataSources.get(this.id)?.data ?? [];
        const atRest = this.drawsAtRest(false) ? this.restingStyles : undefined;

        for (const [datumIndex, datum] of rawData.entries()) {
            const dataValues: MarkerDataValues = {
                idValue: columns.idValues?.[datumIndex],
                lonValue: columns.lonValues?.[datumIndex],
                latValue: columns.latValues?.[datumIndex],
                colorValue: columns.colorValues?.[datumIndex],
                sizeValue: columns.sizeValues?.[datumIndex],
                labelValue: columns.labelValues?.[datumIndex],
            };

            const size = this.calculateMarkerSize(dataValues.sizeValue);

            const projectedGeometry =
                dataValues.idValue == null ? undefined : projectedGeometries?.get(dataValues.idValue);
            if (dataValues.idValue != null && projectedGeometries != null && projectedGeometry == null) {
                missingGeometries.push(dataValues.idValue);
            }

            if (dataValues.lonValue != null && dataValues.latValue != null) {
                const result = this.createNodeFromLatLon(
                    datum,
                    datumIndex,
                    dataValues.lonValue,
                    dataValues.latValue,
                    dataValues,
                    size,
                    labelFit,
                    labelStyle,
                    labelRegion,
                    atRest
                );
                nodeData.push(result.node);
                if (result.label) labelData.push(result.label);
            } else if (projectedGeometry != null) {
                const result = this.createNodesFromGeometry(
                    datum,
                    datumIndex,
                    projectedGeometry,
                    dataValues,
                    size,
                    labelFit,
                    labelStyle,
                    labelRegion,
                    atRest
                );
                nodeData.push(...result.nodes);
                labelData.push(...result.labels);
            }
        }

        this.warnMissingGeometries(missingGeometries);
        this.stampLabelMarkers(nodeData);

        return {
            itemId: seriesId,
            nodeData,
            labelData,
        };
    }

    updateSelections() {
        if (this.nodeDataRefresh) {
            this.contextNodeData = this.createNodeData();
            this.nodeDataRefresh = false;
        }
    }

    private previousScale: MercatorScale | undefined;
    private checkScaleChange() {
        if (this.previousScale === this.scale) return false;
        this.previousScale = this.scale;
        return true;
    }

    override update({ seriesRect }: { seriesRect?: BBox }) {
        const resize = this.checkResize(seriesRect);
        const scaleChange = this.checkScaleChange();

        const { markerSelection, highlightMarkerSelection } = this;
        const drawingMode = this.getChartHighlightDrawingMode();

        this.updateSelections();

        this.contentGroup.visible = this.visible;
        this.labelGroup.visible = this.visible;

        const highlightedDatum = this.getHighlightedDatum();

        const nodeData = this.contextNodeData?.nodeData ?? [];

        // The highlight copy is drawn first, as the in-place copy compares its size with it.
        this.highlightMarkerSelection = this.updateMarkerSelection({
            markerData: highlightedDatum == null ? [] : [highlightedDatum],
            markerSelection: highlightMarkerSelection,
        });
        this.updateMarkerNodes({
            markerSelection: highlightMarkerSelection,
            isHighlight: true,
            highlightedDatum,
            drawingMode,
        });

        this.markerSelection = this.updateMarkerSelection({ markerData: nodeData, markerSelection });
        this.updateMarkerNodes({ markerSelection, isHighlight: false, highlightedDatum, drawingMode: 'overlay' });

        this.updateLabelNodes({ labelSelection: this.labelSelection, isHighlight: false });
        this.updateHighlightLabelSelection(highlightedDatum);

        if (scaleChange || resize) {
            this.animationState.transition('resize');
        }
        this.animationState.transition('update');
    }

    public override updatePlacedLabelData(labelData: PlacedLabel<MapMarkerNodeLabelDatum>[]) {
        this.placedLabelData = labelData;
        this.labelSelection = this.labelSelection.update(labelData, (text) => {
            text.pointerEvents = PointerEvents.None;
        });
        this.updateLabelNodes({ labelSelection: this.labelSelection, isHighlight: false });
        this.updateHighlightLabelSelection();
    }

    private updateLabelNodes({
        isHighlight,
        labelSelection,
    }: {
        labelSelection: Selection<PlacedLabel<MapMarkerNodeLabelDatum>, Text<PlacedLabel<MapMarkerNodeLabelDatum>>>;
        isHighlight: boolean;
    }) {
        const { options } = this;
        const activeHighlight = this.ctx.highlightManager?.getActiveHighlight();
        labelSelection.each((label, placedLabel) => {
            const { x, y, width, height, text, datum: labelDatum } = placedLabel;
            type P = AgMapMarkerSeriesLabelFormatterParams;
            const style = getLabelStyles<P>(
                this,
                undefined,
                this.makeLabelFormatterParams(),
                options.label,
                isHighlight,
                activeHighlight
            );
            if (!style.enabled) {
                label.visible = false;
                return;
            }
            const { color: fill, fontStyle, fontWeight, fontSize, fontFamily, lineHeight } = style;
            label.visible = true;
            label.x = x + width / 2;
            label.y = y + height / 2;
            label.text = text;
            label.fill = fill;
            label.fontStyle = fontStyle;
            label.fontWeight = fontWeight;
            label.fontSize = fontSize;
            label.fontFamily = fontFamily;
            label.lineHeight = lineHeight;
            label.textAlign = 'center';
            label.textBaseline = 'middle';
            const datumIndex = labelDatum?.datumIndex;
            label.fillOpacity = this.getHighlightStyle(isHighlight, datumIndex).opacity ?? 1;
            label.setBoxing(style);
        });
    }

    private getHighlightedLabelId(highlightedDatum: MapMarkerNodeDatum | undefined = this.getHighlightedDatum()) {
        if (highlightedDatum == null) return undefined;
        return createDatumId(
            highlightedDatum.index,
            highlightedDatum.idValue,
            highlightedDatum.lonValue,
            highlightedDatum.latValue
        );
    }

    private updateHighlightLabelSelection(
        highlightedDatum: MapMarkerNodeDatum | undefined = this.getHighlightedDatum()
    ) {
        const highlightId = this.getHighlightedLabelId(highlightedDatum);

        const highlightLabels =
            highlightId == null || !this.isLabelEnabled()
                ? []
                : this.placedLabelData.filter((label) => label.datum.datumId === highlightId);

        this.highlightLabelSelection = this.highlightLabelSelection.update(highlightLabels);

        if (highlightLabels.length === 0) {
            this.highlightLabelSelection.cleanup();
            this.highlightLabelGroup.visible = false;
            return;
        }

        this.highlightLabelGroup.visible = true;
        this.updateLabelNodes({
            labelSelection: this.highlightLabelSelection,
            isHighlight: true,
        });
    }

    private updateMarkerSelection(opts: {
        markerData: MapMarkerNodeDatum[];
        markerSelection: Selection<MapMarkerNodeDatum, _ModuleSupport.Marker<MapMarkerNodeDatum>>;
    }) {
        const { markerData, markerSelection } = opts;

        return markerSelection.update(markerData, undefined, (datum) =>
            createDatumId(datum.index, datum.idValue, datum.lonValue, datum.latValue)
        );
    }

    protected override itemStyleResolver() {
        const series = this;
        return function mapMarkerStyleAtRest(marker: MapMarkerStyledItem) {
            return series.getMarkerItemStyle(marker, false);
        };
    }

    /** Stamps each label with its marker's resting size, shape and stroke, which alone place it. */
    private stampLabelMarkers(nodeData: readonly MapMarkerNodeDatum[]) {
        const { restingStyles } = this;
        if (!restingStyles.enabled) return;
        const { shape, itemStyler } = this.options;
        const itemStyled = itemStyler != null;
        for (const node of nodeData) {
            if (node.label != null) stampRestingMarker(node.label, restingStyles.of(node), shape, itemStyled);
        }
    }

    declare protected readonly restingStyles: MapMarkerStyles;

    protected getMarkerItemStyle(
        { datumIndex, datum, colorValue, sizeValue }: Partial<MapMarkerNodeDatum>,
        isHighlight: boolean
    ): Required<NormalisedMapMarkerSeriesStyle> & AgItemShadowStyle {
        const { styleView, options, colorScale } = this;
        const { colorKey, colorScale: colorScaleProps, itemStyler } = options;

        let fill: NormalisedMapMarkerSeriesStyle['fill'];
        if (colorValue != null) {
            fill = this.isColorScaleValid() ? colorScale.convert(colorValue) : colorScaleProps.fills[0]?.color;
        } else if (colorKey != null) {
            fill = colorScaleProps.missingDataFill;
        }
        const size = sizeValue == null ? undefined : this.scaleMarkerSize(sizeValue);
        const datumStyle = fill == null && size == null ? undefined : { fill, size };

        const activeHighlight = this.ctx.highlightManager?.getActiveHighlight();
        const highlightState = this.getHighlightState(activeHighlight, isHighlight, datumIndex);
        const selectionState = this.getDataSelectionState(datumIndex);
        const candidateState = this.getDataCandidacyState(datumIndex);
        const layered = styleView.itemLayered(
            datumIndex,
            isHighlight,
            highlightState,
            selectionState,
            candidateState,
            undefined,
            datumStyle
        );
        if (itemStyler == null || datumIndex == null) return styleView.finish(layered);

        const item = styleView.itemOverrides(
            itemStyler,
            createDatumId(datumIndex, isHighlight ? 'highlight' : 'node'),
            () => this.makeItemStylerParams(datum, datumIndex, isHighlight, layered)
        );
        return styleView.styleItem(
            item,
            layered,
            datumIndex,
            isHighlight,
            highlightState,
            selectionState,
            candidateState,
            datumStyle
        );
    }

    private makeLabelFormatterParams() {
        const { idKey, idName, latitudeKey, latitudeName, longitudeKey, longitudeName } = this.options;
        const { sizeKey, sizeName, colorKey, colorName, labelKey, labelName } = this.options;
        return {
            idKey,
            idName,
            latitudeKey,
            latitudeName,
            longitudeKey,
            longitudeName,
            sizeKey,
            sizeName,
            colorKey,
            colorName,
            labelKey,
            labelName,
        };
    }

    private readonly styleView = this.createStyleView();

    private createStyleView() {
        const series = this;
        return this.ctx.optionsGraphService.styleView<MapMarkerStyle>({
            get options() {
                return series.options;
            },
            get optionsPath() {
                return ['series', `${series.declarationOrder}`];
            },
            styleKeys: MAP_MARKER_STYLE_KEYS,
            styleDefaults: { opacity: 1 },
            series,
        });
    }

    private makeItemStylerParams(
        datum: unknown,
        datumIndex: number,
        isHighlight: boolean,
        style: Required<NormalisedMapMarkerSeriesStyle>
    ) {
        const { id: seriesId } = this;
        const { sizeKey, idKey, labelKey, colorKey, latitudeKey, longitudeKey } = this.options;

        const activeHighlight = this.ctx.highlightManager?.getActiveHighlight();
        const castState = this.getHighlightState(activeHighlight, isHighlight, datumIndex);
        const highlightState = _ModuleSupport.toHighlightString(castState);
        const selectionState = this.getSelectionStateString(datumIndex);
        const candidateState = this.getCandidateStateString(datumIndex);
        const fill = this.filterItemStylerFillParams(style.fill) ?? style.fill;

        return {
            seriesId,
            datum,
            sizeKey,
            idKey,
            labelKey,
            colorKey,
            latitudeKey,
            longitudeKey,
            shadow: this.getStylerShadow(this.options.shadow, castState),
            glow: this.getStylerGlow(this.options.glow, castState),
            highlightState,
            selectionState,
            candidateState,
            ...style,
            fill,
        } satisfies CallbackParamRules<AgMapMarkerSeriesItemStylerParams>;
    }

    private updateMarkerNodes(opts: {
        markerSelection: Selection<MapMarkerNodeDatum, _ModuleSupport.Marker<MapMarkerNodeDatum>>;
        isHighlight: boolean;
        highlightedDatum: MapMarkerNodeDatum | undefined;
        drawingMode: AgDrawingMode;
    }) {
        const { markerSelection, isHighlight, highlightedDatum, drawingMode } = opts;

        const fillBBox = getTopologyShapeFillBBox(this.scale);
        const activeHighlight = this.ctx.highlightManager?.getActiveHighlight();
        const inPlaceHide = this.getInPlaceHide(isHighlight);

        const atRest = this.drawsAtRest(isHighlight) ? this.restingStyles : undefined;

        markerSelection.each((marker, markerDatum) => {
            const { datum, point } = markerDatum;
            const style = atRest?.of(markerDatum) ?? this.getMarkerItemStyle(markerDatum, isHighlight);

            marker.shape = style.shape;
            marker.size = style.size;

            marker.setStyleProperties(style, fillBBox);
            // Keyed on the node datum: the points of a multi-point geometry share a datum, and only this one is redrawn.
            const hoveredInPlace = inPlaceHide != null && !isHighlight && markerDatum === highlightedDatum;
            const hidden = hoveredInPlace && this.isDrawnSmallerInHighlight(point, style.size);
            if (hidden) {
                marker.fillOpacity = 0;
                marker.strokeOpacity = 0;
            }
            const castState = this.getItemCastState(activeHighlight, isHighlight, markerDatum.datumIndex);
            const shadow = this.resolveItemShadow(
                this.options.shadow,
                isHighlight,
                markerDatum.datumIndex,
                castState,
                undefined,
                !isHighlight && this.isHoveredInPlace(markerDatum.datumIndex, castState)
                    ? this.getMarkerItemStyle(markerDatum, true).shadow
                    : style.shadow
            );
            const glow = this.resolveItemGlow(
                this.options.glow,
                isHighlight,
                markerDatum.datumIndex,
                castState,
                undefined,
                style.glow
            );
            const supported = isSupportedMarkerShape(style.shape);
            const castShadow = shadow?.enabled && supported ? shadow : undefined;
            if (hoveredInPlace) this.moveShadowToHighlightCopy(point, hidden ? castShadow : undefined);
            if (inPlaceHide != null && isHighlight) {
                marker.fillShadow = this.getHighlightCopyShadow(point, marker);
            } else {
                marker.fillShadow = hidden ? undefined : castShadow;
            }
            marker.fillGlow = glow?.enabled && supported && !hidden ? glow : undefined;

            marker.x = point.x;
            marker.y = point.y;
            marker.scalingCenterX = point.x;
            marker.scalingCenterY = point.y;

            marker.zIndex = !isHighlight && highlightedDatum != null && datum === highlightedDatum.datum ? 1 : 0;

            marker.drawingMode = drawingMode;
        });
    }

    override isProcessedDataAnimatable() {
        return true;
    }

    override resetAnimation(phase: ChartAnimationPhase): void {
        if (phase === 'initial') {
            this.animationState.transition('reset');
        } else if (phase === 'ready') {
            this.animationState.transition('skip');
        }
    }

    private resetAllAnimation() {
        // Stop any running animations by prefix convention.
        this.ctx.animationManager.stopByAnimationGroupId(this.id);
        this.ctx.animationManager.skipCurrentBatch();

        this.labelSelection.cleanup();
        this.markerSelection.cleanup();
        this.highlightMarkerSelection.cleanup();
        this.highlightLabelSelection.cleanup();
        this.highlightLabelGroup.visible = false;
        this.placedLabelData = [];
    }

    private animateMarkers() {
        const { animationManager } = this.ctx;
        const fns = prepareMapMarkerAnimationFunctions<MapMarkerNodeDatum>();
        fromToMotion(this.id, 'markers', animationManager, [this.markerSelection, this.highlightMarkerSelection], fns);
    }

    override getLabelData() {
        if (!this.isLabelEnabled()) return [];
        return this.contextNodeData?.labelData ?? [];
    }

    protected override hasLabelMarkers(): boolean {
        return true;
    }

    getLabelMarkers(): LabelMarkers<MapMarkerNodeDatum> | undefined {
        const datums = this.contextNodeData?.nodeData;
        if (this.isLabelEnabled() || datums == null) return;
        const { shape, stroke, strokeWidth, itemStyler } = this.options;
        const style = { shape, strokeWidth: drawnStrokeWidth(stroke, strokeWidth) };
        const { restingStyles } = this;
        return labelMarkers(
            datums,
            () => style,
            restingStyles.enabled ? (datum) => restingStyles.of(datum) : undefined,
            itemStyler != null
        );
    }

    override getLabelDefaults(): SeriesLabelDefaults {
        const { label } = this.options;
        const defaults = resolveSeriesLabelDefaults(label.collision, toArray(label.placement), label.spacing);
        const lineLayout = this.labelLineLayout;
        return lineLayout == null ? defaults : { ...defaults, lineLayout };
    }

    override pickNodeClosestDatum(p: Point): _ModuleSupport.SeriesNodePickMatch | undefined {
        const { x: x0, y: y0 } = p;

        let minDistanceSquared = Infinity;
        let minDatum: _ModuleSupport.SeriesNodeDatum | undefined;

        for (const datum of this.contextNodeData?.nodeData ?? []) {
            const { x, y, size } = datum.point;
            const dx = Math.max(Math.abs(x - x0) - size, 0);
            const dy = Math.max(Math.abs(y - y0) - size, 0);
            const distanceSquared = dx * dx + dy * dy;
            if (distanceSquared < minDistanceSquared) {
                minDistanceSquared = distanceSquared;
                minDatum = datum;
            }
        }

        return minDatum == null
            ? undefined
            : { datum: minDatum, distance: Math.sqrt(minDistanceSquared), target: this.contentGroup };
    }

    private legendItemSymbol(datumIndex?: number): _ModuleSupport.LegendSymbolOptions {
        const { dataModel, processedData, options } = this;
        const { colorKey, shape, fillOpacity, stroke, strokeWidth, strokeOpacity, lineDash, lineDashOffset } = options;
        const { missingDataFill } = options.colorScale;

        let { fill } = options;
        if (datumIndex != null && this.isColorScaleValid()) {
            const colorValues = dataModel!.resolveColumnById(this, 'colorValue', processedData!, 'mixed-numeric');
            const colorValue = colorValues[datumIndex];
            if (colorValue != null) {
                fill = this.colorScale.convert(colorValue);
            } else if (colorKey != null && missingDataFill != null) {
                fill = missingDataFill;
            }
        }

        return {
            marker: {
                shape,
                fill,
                fillOpacity,
                stroke,
                strokeWidth,
                strokeOpacity,
                lineDash,
                lineDashOffset,
            },
        };
    }

    override getLegendData(
        legendType: _ModuleSupport.ChartLegendType
    ): _ModuleSupport.CategoryLegendDatum[] | _ModuleSupport.GradientLegendDatum[] {
        const { processedData, dataModel } = this;
        if (processedData == null || dataModel == null) return [];

        const { id: seriesId, visible } = this;

        const {
            title,
            legendItemName,
            idName,
            idKey,
            colorKey,
            colorScale: colorScaleProps,
            showInLegend,
        } = this.options;
        const hasColorScale = colorScaleProps.fills.length > 0;

        if (legendType === 'gradient' && colorKey != null && hasColorScale) {
            return [
                buildGradientLegendDatum(
                    this.colorScale,
                    colorScaleProps.fills,
                    seriesId,
                    visible,
                    this.getFormatterContext('color')
                ),
            ];
        } else if (legendType === 'category') {
            if (colorScaleProps.mode === 'discrete' && hasColorScale) {
                return buildColorCategoryLegendData(
                    this.colorScale,
                    colorScaleProps.fills,
                    seriesId,
                    visible,
                    colorScaleLegendFormatterContext(this)
                );
            }
            const legendDatum: _ModuleSupport.CategoryLegendDatum = {
                legendType: 'category',
                id: seriesId,
                itemId: seriesId,
                seriesId,
                enabled: visible,
                label: { text: legendItemName ?? title ?? idName ?? this.optionalKeyName(idKey) ?? seriesId },
                symbol: this.legendItemSymbol(),
                legendItemName,
                hideInLegend: showInLegend === false,
            };
            return [legendDatum];
        } else {
            return [];
        }
    }

    override getTooltipContent(datumIndex: number): _ModuleSupport.TooltipContent | undefined {
        const {
            id: seriesId,
            dataModel,
            processedData,
            options,
            ctx: { formatManager },
        } = this;
        const {
            idKey,
            idName,
            latitudeKey,
            latitudeName,
            longitudeKey,
            longitudeName,
            colorKey,
            colorName,
            sizeKey,
            sizeName,
            labelKey,
            labelName,
            title,
            legendItemName,
            tooltip,
        } = options;
        if (!dataModel || !processedData) return;

        const datum = processedData.dataSources.get(this.id)?.data[datumIndex];
        const sizeValue =
            sizeKey == null
                ? undefined
                : dataModel.resolveColumnById(this, `sizeValue`, processedData, 'number')[datumIndex];
        const colorValue =
            colorKey == null
                ? undefined
                : dataModel.resolveColumnById(this, `colorValue`, processedData, 'number')[datumIndex];

        const data: _ModuleSupport.TooltipContentDataRow[] = [];

        if (this.isLabelEnabled() && labelKey != null && labelKey !== idKey) {
            const labelValue = dataModel.resolveColumnById<string>(this, `labelValue`, processedData, 'object')[
                datumIndex
            ];
            const content = formatManager.format(this.callWithContext.bind(this), {
                type: 'category',
                value: labelValue,
                datum,
                seriesId,
                legendItemName,
                key: labelKey,
                source: 'tooltip',
                property: 'label',
                domain: [],
                boundSeries: this.getFormatterContext('label'),
            });
            data.push({ label: labelName, fallbackLabel: this.keyName(labelKey), value: content ?? labelValue });
        }
        if (sizeKey != null && sizeValue != null) {
            const domain = dataModel.getDomain(this, `sizeValue`, 'value', processedData).domain;
            const content = formatManager.format(this.callWithContext.bind(this), {
                type: 'number',
                value: sizeValue,
                datum,
                seriesId,
                legendItemName,
                key: sizeKey,
                source: 'tooltip',
                property: 'size',
                domain,
                boundSeries: this.getFormatterContext('size'),
                fractionDigits: undefined,
                visibleDomain: undefined,
            });
            data.push({ label: sizeName, fallbackLabel: this.keyName(sizeKey), value: content ?? String(sizeValue) });
        }
        if (colorKey != null && colorValue != null) {
            const domain = dataModel.getDomain(this, `colorValue`, 'value', processedData).domain;
            const content = formatManager.format(this.callWithContext.bind(this), {
                type: 'number',
                value: colorValue,
                datum,
                seriesId,
                legendItemName,
                key: colorKey,
                source: 'tooltip',
                property: 'color',
                domain,
                boundSeries: this.getFormatterContext('color'),
                fractionDigits: undefined,
                visibleDomain: undefined,
            });
            const binLabel = findDiscreteColorBinLabel(
                this.colorScale,
                options.colorScale.fills,
                colorValue,
                formatValue
            );
            data.push({
                label: colorName,
                fallbackLabel: this.keyName(colorKey),
                value: content ?? binLabel ?? String(colorValue),
            });
        }

        let heading: string | undefined;
        if (idKey != null) {
            heading = dataModel.resolveColumnById(this, `idValue`, processedData, 'string')[datumIndex];
        } else if (latitudeKey != null && longitudeKey != null) {
            const latValue = dataModel.resolveColumnById(this, `latValue`, processedData, 'number')[datumIndex];
            const lonValue = dataModel.resolveColumnById(this, `lonValue`, processedData, 'number')[datumIndex];
            const { localeManager } = this.ctx;
            // Pass the numbers as strings: the message formatter would reformat a number and drop the 4 decimal places.
            heading = localeManager.t('seriesMapMarkerTooltipCoordinates', {
                lat: Math.abs(latValue).toFixed(4),
                latDirection: localeManager.t(
                    latValue >= 0 ? 'seriesMapMarkerTooltipNorth' : 'seriesMapMarkerTooltipSouth'
                ),
                lon: Math.abs(lonValue).toFixed(4),
                lonDirection: localeManager.t(
                    lonValue >= 0 ? 'seriesMapMarkerTooltipEast' : 'seriesMapMarkerTooltipWest'
                ),
            });
        }

        const format = this.getMarkerItemStyle({ datumIndex, datum, colorValue, sizeValue }, false);

        return this.formatTooltipWithContext(
            tooltip,
            {
                heading,
                title: title ?? legendItemName,
                symbol: this.legendItemSymbol(datumIndex),
                data,
            },
            {
                seriesId,
                datum,
                title,
                idKey,
                idName,
                latitudeKey,
                latitudeName,
                longitudeKey,
                longitudeName,
                colorKey,
                colorName,
                sizeKey,
                sizeName,
                labelKey,
                labelName,
                ...withoutCasts(format),
            }
        );
    }

    public getFormattedMarkerStyle(markerDatum: MapMarkerNodeDatum) {
        const format = this.getMarkerItemStyle(markerDatum, true);

        return { size: format.size, shape: format.shape };
    }

    protected override computeFocusBounds(opts: _ModuleSupport.PickFocusInputs): BBox | undefined {
        return computeMarkerFocusBounds(this, opts);
    }

    protected override hasItemStylers(): boolean {
        return this.isSelectionEnabled() || this.options.itemStyler != null || this.options.label.itemStyler != null;
    }
}
