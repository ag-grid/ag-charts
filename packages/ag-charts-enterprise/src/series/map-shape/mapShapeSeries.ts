import { type AgItemShadowStyle, _ModuleSupport } from 'ag-charts-community';
import type {
    CallbackParamRules,
    DynamicContext,
    Feature,
    FeatureCollection,
    FitRegion,
    FontOptions,
    Geometry,
    ItemLabelClearance,
    LabelAvoidance,
    LabelFit,
    LabelFitDescriptor,
    Node,
    NormalisedMapShapeSeriesLabelOptions,
    NormalisedMapShapeSeriesOwnOptions,
    NormalisedMapShapeSeriesStyle,
    NormalisedTextOrSegments,
    Path,
    PlacedFit,
    PlacedLabel,
    Point,
    PointLabelDatum,
    Position,
    RestingItemStyles,
    ZIndex,
} from 'ag-charts-core';
import {
    CANDIDATE_LINE_LAYOUT,
    ColorScale,
    Group,
    PointerEvents,
    Selection,
    Text,
    configureColorScale,
    datumKeyReader,
    findDiscreteColorBinLabel,
    fitLabelTextToRegionAutoSize,
    formatValue,
    hasRealChars,
    insetItemRegion,
    isArray,
    itemLabelClearance,
    itemLabelInset,
    keptCharacters,
    lineHeightAtSize,
    measureLabelText,
    measureTextSegments,
    memoiseByBand,
    objectsEqual,
    resolveLabelFit,
    toPlainText,
    withFitRegion,
    withoutCasts,
} from 'ag-charts-core';
import type {
    AgDrawingMode,
    AgMapShapeSeriesItemStylerParams,
    AgMapShapeSeriesLabelFormatterParams,
    AgMapShapeSeriesStyle,
    PaddingOptions,
} from 'ag-charts-types';

import { GeoGeometry, GeoGeometryRenderMode } from '../map-util/geoGeometry';
import { GeometryType, containsType, geometryBbox, largestPolygon, projectGeometry } from '../map-util/geometryUtil';
import { LonLatBBox } from '../map-util/lonLatBbox';
import { findFocusedGeoGeometry } from '../map-util/mapUtil';
import { MapZIndexMap } from '../map-util/mapZIndexMap';
import { polygonMarkerCenter } from '../map-util/markerUtil';
import { MercatorScale } from '../map-util/mercatorScale';
import { polygonFitRegion, preferredLabelCenter } from '../map-util/polygonLabelUtil';
import { polygonCentroid } from '../map-util/polygonUtil';
import { getTopologyShapeFillBBox } from '../map-util/shapeFillBBox';
import { TopologySeries } from '../map-util/topologySeries';
import type { ITopology } from '../map-util/topologyTypes';

const {
    getMissCount,
    buildColorCategoryLegendData,
    buildGradientLegendDatum,
    colorScaleLegendFormatterContext,
    createDatumId,
    SeriesNodePickMode,
    valueProperty,
    expandLabelBoxExtent,
    labelHasBox,
    getLabelStyles,
} = _ModuleSupport;

type MapShapeStyle = Required<NormalisedMapShapeSeriesStyle> & { opacity: number };

const MAP_SHAPE_STYLE_KEYS = [
    'fill',
    'fillOpacity',
    'stroke',
    'strokeWidth',
    'strokeOpacity',
    'lineDash',
    'lineDashOffset',
] as const;

interface MapShapeNodeLabelDatum {
    readonly x: number;
    readonly y: number;
    readonly text: NormalisedTextOrSegments;
    readonly fontSize: number;
    readonly lineHeight: number | undefined;
    readonly datumIndex: number;
    readonly idValue: string;
    readonly datumId: string | number | boolean;
}

export interface MapShapeNodeDatum extends _ModuleSupport.DataModelSeriesNodeDatum {
    readonly idValue: string;
    readonly colorValue: number | undefined;
    readonly labelValue: string | undefined;
    readonly legendItemName: string | undefined;
    readonly projectedGeometry: Geometry | undefined;
    style: AgMapShapeSeriesStyle & AgItemShadowStyle;
}

interface MapShapeNodeDataContext extends _ModuleSupport.DataModelSeriesNodeDataContext<
    MapShapeNodeDatum,
    MapShapeNodeLabelDatum
> {
    /** Every shape's label before the solve fits it; `labelData` holds the ones it drew. */
    readonly labelTargets: MapShapeLabelTarget[];
    readonly labelFitting: LabelFitting;
}

/** What a shape is styled from, shared by its node and its label target. */
type MapShapeStyledItem = Pick<MapShapeNodeDatum, 'datum' | 'datumIndex' | 'colorValue'>;

interface MapShapeLabelTarget {
    readonly layout: LabelLayout;
    /** The shape's largest polygon, as drawn. */
    readonly polygon: Position[][];
    readonly datumIndex: number;
    readonly datum: unknown;
    readonly colorValue: number | undefined;
    readonly idValue: string;
    /** Solves that other sources trigger reuse the last fit while the inputs match. */
    lastFit?: { readonly input: LabelFitDescriptor; readonly placed: PlacedFit | undefined };
}

interface MapShapePlacedLabelDatum extends PointLabelDatum {
    readonly target: MapShapeLabelTarget;
}

function placedLabelDatum(placed: PlacedLabel<unknown>): MapShapePlacedLabelDatum {
    return placed.datum as MapShapePlacedLabelDatum;
}

// Shape labels hold their fitted position and leave other labels free to sit over them.
const SHAPE_LABEL_COLLISIONS: LabelAvoidance = {
    marker: false,
    label: false,
    shape: false,
    seriesArea: false,
    axisLabel: false,
};

interface ShapeDataValues {
    readonly idValue: string;
    readonly colorValue: number | undefined;
    readonly labelValue: string | undefined;
}

const fixedScale = MercatorScale.fixedScale();

/** The label's anchors in fixed-scale space, cached per geometry so panning and zooming do not repeat the search. */
interface LabelLayout {
    geometry: Geometry;
    labelText: NormalisedTextOrSegments;
    aspectRatio: number;
    fixedPolygon: Position[][];
    /** Centre of the widest rect with the single-line text's own aspect ratio. */
    x: number;
    y: number;
    /** Centre of a squarer rect for wrapped text, as the single-line one may hug a strip. `null` once found wanting. */
    wrapAnchor?: { x: number; y: number } | null;
    centroid: Position | undefined;
    zoomLevel?: ZoomLevelPlacement;
}

/** A label's placement for one zoom level on each axis, a doubling of the unzoomed scale. */
interface ZoomLevelPlacement {
    readonly levelX: number;
    readonly levelY: number;
    /** Pixels per projected unit unzoomed, which a legend toggle changes without rebuilding the layout. */
    readonly restX: number;
    readonly restY: number;
    readonly fit: LabelFitDescriptor;
    readonly inset: ItemLabelClearance;
    /** The search step each axis had reached when the level was last searched. */
    reachedX: number;
    reachedY: number;
    /** The last search step tried, which found `placement` if it is set. */
    step: number;
    placement: LabelPlacement | undefined;
}

interface LabelPlacement {
    readonly anchor: Position;
    /** The label's offset from its anchor, in projected units. */
    readonly shift: Position;
}

/** Searches per level for a label that does not fit at the level's lowest scale, each a sixteenth-doubling higher. */
const ZOOM_LEVEL_STEPS = 16;

/** The epsilon keeps an exact doubling from rounding into the level below. */
function zoomLevelOf(zoom: number) {
    return Math.max(0, Math.floor(Math.log2(zoom) + 1e-9));
}

/** The highest search step `zoom` has reached in `level`. */
function zoomLevelStep(level: number, zoom: number) {
    const step = Math.floor(ZOOM_LEVEL_STEPS * Math.log2(zoom / 2 ** level) + 1e-9);
    return Math.min(ZOOM_LEVEL_STEPS - 1, Math.max(0, step));
}

/** The zoom a level's `step` searches at; the first is the level's lowest zoom, so every fit after it has room. */
function zoomLevelSearchZoom(level: number, step: number) {
    return 2 ** (level + step / ZOOM_LEVEL_STEPS);
}

/**
 * How many leading steps the searches up to `fromX`/`fromY` and `toX`/`toY` share, as step `s` searches each axis
 * at `min(s, reached)`.
 */
function sharedZoomLevelSteps(fromX: number, fromY: number, toX: number, toY: number) {
    return Math.min(sharedAxisSteps(fromX, toX), sharedAxisSteps(fromY, toY));
}

function sharedAxisSteps(from: number, to: number) {
    return from === to ? Infinity : Math.min(from, to) + 1;
}

/** `region` with both axes scaled, as a shape scaled on each axis offers room scaled alike. */
function scaledFitRegion(region: FitRegion, scaleX: number, scaleY: number): FitRegion {
    return {
        spanAt: (top, bottom) => {
            const [left, right] = region.spanAt(top / scaleY, bottom / scaleY);
            return [left * scaleX, right * scaleX];
        },
        extentAbove: region.extentAbove * scaleY,
        extentBelow: region.extentBelow * scaleY,
    };
}

/** The room `region` offers text centred at `(shiftX, shiftY)` from its anchor, kept symmetric so the fit cannot move it. */
function centredFitRegion(region: FitRegion, shiftX: number, shiftY: number): FitRegion {
    const extent = Math.max(0, Math.min(region.extentAbove + shiftY, region.extentBelow - shiftY));
    return {
        spanAt: memoiseByBand((top, bottom) => {
            const [left, right] = region.spanAt(top + shiftY, bottom + shiftY);
            const half = Math.max(0, Math.min(shiftX - left, right - shiftX));
            return [-half, half];
        }),
        extentAbove: extent,
        extentBelow: extent,
    };
}

/** Bisection steps from the anchor towards the centroid when the label does not fit at the centroid itself. */
const CENTRING_STEPS = 3;

/** What one render's label fitting shares across every shape. */
interface LabelFitting {
    fit: LabelFit;
    font: FontOptions;
    /** The drawn label box around the text, from the style the label is drawn with at rest. */
    boxPadding: Required<PaddingOptions>;
    /** The shape's content inset plus the drawn label box, kept clear of the shape edge on each side. */
    inset: ItemLabelClearance;
}

// The shape always bounds the label, so overflow control is always on: a label that does not fit is hidden
// unless `truncate` asks for an ellipsis instead.
function resolveLabelFitting(
    label: NormalisedMapShapeSeriesLabelOptions,
    style: ReturnType<typeof getLabelStyles>,
    inset: number
): LabelFitting {
    const { maxWidth, maxHeight, wrapping, truncate, minimumFontSize } = label;
    const { fontFamily, fontStyle, fontWeight, fontSize, lineHeight } = style;
    const fit = resolveLabelFit({ maxWidth, maxHeight, wrapping, truncate, minimumFontSize }, true);
    const boxPadding = expandLabelBoxExtent(style);
    return {
        fit: { ...fit, boxed: labelHasBox(style) },
        font: { fontFamily, fontStyle, fontWeight, fontSize, lineHeight },
        boxPadding,
        inset: itemLabelClearance(inset, boxPadding),
    };
}
export class MapShapeSeries
    extends TopologySeries<
        MapShapeNodeDatum,
        NormalisedMapShapeSeriesOwnOptions,
        MapShapeNodeLabelDatum,
        MapShapeNodeDataContext
    >
    implements ITopology
{
    static override readonly className = 'MapShapeSeries';
    static readonly type = 'map-shape' as const;

    scale: MercatorScale | undefined;

    public topologyBounds: LonLatBBox | undefined;

    private _chartTopology?: FeatureCollection = undefined;

    public override getNodeData(): MapShapeNodeDatum[] | undefined {
        return this.contextNodeData?.nodeData;
    }

    private get topology() {
        return this.options.topology ?? this._chartTopology;
    }

    override get hasData() {
        return super.hasData && this.topology != null;
    }

    private readonly colorScale = new ColorScale();

    private readonly itemGroup = this.contentGroup.appendChild(
        new Group({ name: 'itemGroup', batchShadows: 'shared' })
    );
    private readonly itemLabelGroup = this.contentGroup.appendChild(new Group({ name: 'itemLabelGroup' }));

    public datumSelection = Selection.select<GeoGeometry<MapShapeNodeDatum>>(this.itemGroup, () => this.nodeFactory());
    private labelSelection = Selection.select<Text<MapShapeNodeLabelDatum>>(this.itemLabelGroup, Text);
    private highlightDatumSelection = Selection.select<GeoGeometry<MapShapeNodeDatum>>(this.highlightNodeGroup, () =>
        this.nodeFactory()
    );
    private highlightLabelSelection = Selection.select<Text<MapShapeNodeLabelDatum>>(this.highlightLabelGroup, Text);

    public contextNodeData?: MapShapeNodeDataContext;

    constructor(moduleCtx: DynamicContext<_ModuleSupport.ChartRegistry>) {
        super({
            moduleCtx,
            categoryKey: undefined,
            propertyKeys: {
                color: ['colorKey'],
                label: ['labelKey'],
            },
            propertyNames: {
                color: ['colorName'],
                label: ['labelName'],
            },
            pickModes: [SeriesNodePickMode.EXACT_SHAPE_MATCH, SeriesNodePickMode.NEAREST_NODE],
            usesPlacedLabels: true,
        });

        this.itemLabelGroup.pointerEvents = PointerEvents.None;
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
        return [MapZIndexMap.ShapeLine, zIndex];
    }

    private highlightFront: boolean | undefined;

    // A `bringToFront` update leaves the series index alone while nothing is hovered, so force the z-index to follow it.
    override setSeriesIndex(index: number, forceUpdate = false): boolean {
        return super.setSeriesIndex(index, forceUpdate || this.highlightFront !== this.highlightBringsToFront());
    }

    private highlightBringsToFront() {
        return this.options.highlight?.bringToFront !== false;
    }

    override setZIndex(zIndex: number): boolean {
        super.setZIndex(zIndex);

        // Above the series' own shapes, but under later series and the markers, unless it is to come to the front.
        this.highlightFront = this.highlightBringsToFront();
        this.highlightGroup.zIndex = this.highlightFront
            ? [MapZIndexMap.ShapeLineHighlight, zIndex]
            : [MapZIndexMap.ShapeLine, zIndex, 1];

        return true;
    }

    private isLabelEnabled() {
        return this.options.labelKey != null && this.options.label.enabled;
    }

    private nodeFactory(): GeoGeometry<MapShapeNodeDatum> {
        const geoGeometry = new GeoGeometry<MapShapeNodeDatum>();
        geoGeometry.renderMode = GeoGeometryRenderMode.Polygons;
        geoGeometry.lineJoin = 'round';
        return geoGeometry;
    }

    override async processData(dataController: _ModuleSupport.DataController): Promise<void> {
        if (this.data == null) return;

        const { data, topology, colorScale } = this;
        const { topologyIdKey, idKey, colorKey, labelKey } = this.options;

        const readTopologyId = datumKeyReader(topologyIdKey, this.suppressFieldDotNotation);
        const featureById = new Map<string, Feature>();
        for (const feature of topology?.features.values() ?? []) {
            const property = readTopologyId(feature.properties);
            if (property == null || !containsType(feature.geometry, GeometryType.Polygon)) continue;
            featureById.set(property, feature);
        }

        const colorScaleType = this.colorScale.type;
        const mercatorScaleType = this.scale?.type;

        const { dataModel, processedData } = await this.requestDataModel<any, any, true>(dataController, data, {
            props: [
                valueProperty(idKey, mercatorScaleType, { id: 'idValue', includeProperty: false }),
                valueProperty(idKey, mercatorScaleType, {
                    id: 'featureValue',
                    includeProperty: false,
                    processor: () => (datum) => featureById.get(datum as string),
                }),
                ...(labelKey == null || labelKey === ''
                    ? []
                    : [valueProperty(labelKey, 'category', { id: 'labelValue' })]),
                ...(colorKey == null || colorKey === ''
                    ? []
                    : [valueProperty(colorKey, colorScaleType, { id: 'colorValue', invalidValue: undefined })]),
            ],
        });

        const featureValues = dataModel.resolveColumnById<Feature | undefined>(
            this,
            `featureValue`,
            processedData,
            'object'
        );
        this.topologyBounds = featureValues.reduce<LonLatBBox | undefined>((current, feature) => {
            const geometry = feature?.geometry;
            if (geometry == null) return current;
            return geometryBbox(geometry, current);
        }, undefined);

        if (this.isColorScaleValid()) {
            const colorKeyIdx = dataModel.resolveProcessedDataIndexById(this, 'colorValue');
            const domain = processedData.domain.values[colorKeyIdx];
            configureColorScale(colorScale, this.options.colorScale, domain, this.ctx.logger);
        }

        if (topology == null) {
            this.ctx.logger.warnOnce(`no topology was provided for [MapShapeSeries]; nothing will be rendered.`);
        }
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

    private getLabelLayout(
        datum: any,
        labelValue: string | undefined,
        font: FontOptions,
        geometry: Geometry | undefined,
        previousLabelLayout: LabelLayout | undefined
    ): LabelLayout | undefined {
        if (labelValue == null || geometry == null) return;

        const { labelKey, label } = this.options;
        if (labelKey == null || !label.enabled) return;
        const { itemPadding, stroke, strokeWidth } = this.options;
        const padding = itemLabelInset(itemPadding, stroke, strokeWidth, true);

        const labelText = this.getLabelText<AgMapShapeSeriesLabelFormatterParams>(
            labelValue,
            datum,
            labelKey,
            'label',
            [],
            label,
            { value: labelValue, datum, ...this.makeLabelFormatterParams() }
        );
        if (labelText == null) return;

        const baseSize = isArray(labelText)
            ? measureTextSegments(labelText, label)
            : measureLabelText(String(labelText), font);
        const aspectRatio = (baseSize.width + 2 * padding) / (baseSize.height + 2 * padding);

        if (
            previousLabelLayout?.geometry === geometry &&
            previousLabelLayout?.labelText === labelText &&
            previousLabelLayout?.aspectRatio === aspectRatio
        ) {
            return previousLabelLayout;
        }

        const fixedGeometry = projectGeometry(geometry, fixedScale);
        const fixedPolygon = largestPolygon(fixedGeometry);
        if (fixedPolygon == null) return;

        const labelPlacement = preferredLabelCenter(fixedPolygon, {
            aspectRatio,
            precision: 1e-3,
        });
        if (labelPlacement == null) return;

        const { x, y } = labelPlacement;

        const centroid = polygonCentroid(fixedPolygon[0]);
        return { geometry, labelText, aspectRatio, fixedPolygon, x, y, centroid };
    }

    private getWrapAnchor(labelLayout: LabelLayout) {
        if (labelLayout.wrapAnchor === undefined) {
            const aspectRatio = Math.max(1, Math.sqrt(labelLayout.aspectRatio));
            const found = preferredLabelCenter(labelLayout.fixedPolygon, { aspectRatio, precision: 1e-3 });
            labelLayout.wrapAnchor = found == null ? null : { x: found.x, y: found.y };
        }
        return labelLayout.wrapAnchor;
    }

    // The label is fitted in place where its zoom level put it, so it reflows as the shape grows but does not move.
    private placeLabel(
        { layout: labelLayout, polygon }: MapShapeLabelTarget,
        descriptor: LabelFitDescriptor,
        inset: LabelFitting['inset']
    ): PlacedFit | undefined {
        const { scale } = this;
        if (scale == null) return;

        const placement = this.zoomLevelPlacement(scale, labelLayout, descriptor, inset);
        if (placement == null) return;
        const { anchor, shift } = placement;
        const [x, y] = scale.convert(fixedScale.invert(anchor));
        const [unitX, unitY] = scale.pixelsPerUnit();
        const shiftX = shift[0] * unitX;
        const shiftY = shift[1] * unitY;
        const region = centredFitRegion(insetItemRegion(polygonFitRegion(polygon, x, y), inset), shiftX, shiftY);
        const fitted = fitLabelTextToRegionAutoSize(
            descriptor.text,
            withFitRegion(descriptor.policy, region),
            descriptor.font,
            true
        );
        if (!hasRealChars(fitted.text)) return;
        return { text: fitted.text, x: x + shiftX, y: y + shiftY + fitted.offsetY, fontSize: fitted.fontSize };
    }

    private zoomLevelPlacement(
        scale: MercatorScale,
        labelLayout: LabelLayout,
        fit: LabelFitDescriptor,
        inset: ItemLabelClearance
    ): LabelPlacement | undefined {
        const [unitX, unitY] = scale.pixelsPerUnit();
        const [restX, restY] = scale.pixelsPerUnit(scale.unzoomedRange);
        const zoomX = unitX / restX;
        const zoomY = unitY / restY;
        let cached = labelLayout.zoomLevel;
        const sameInputs =
            cached?.restX === restX &&
            cached.restY === restY &&
            cached.fit.text === fit.text &&
            objectsEqual(cached.fit.policy, fit.policy) &&
            objectsEqual(cached.fit.font, fit.font) &&
            cached.inset.x === inset.x &&
            cached.inset.y === inset.y;
        const levelX = zoomLevelOf(zoomX);
        const levelY = zoomLevelOf(zoomY);
        if (!sameInputs || cached?.levelX !== levelX || cached.levelY !== levelY) {
            cached = {
                levelX,
                levelY,
                restX,
                restY,
                fit,
                inset,
                reachedX: -1,
                reachedY: -1,
                step: -1,
                placement: undefined,
            };
            labelLayout.zoomLevel = cached;
        }
        const reachedX = zoomLevelStep(levelX, zoomX);
        const reachedY = zoomLevelStep(levelY, zoomY);
        const last = Math.max(reachedX, reachedY);
        const shared = sharedZoomLevelSteps(cached.reachedX, cached.reachedY, reachedX, reachedY);
        // A placement holds while the steps that led to it, or as many as the zoom still reaches, search the same.
        if (cached.placement != null && shared > Math.min(cached.step, last)) return cached.placement;

        cached.placement = undefined;
        cached.reachedX = reachedX;
        cached.reachedY = reachedY;
        cached.step = Math.min(shared, cached.step + 1) - 1;
        while (cached.step < last) {
            cached.step += 1;
            const placement = this.searchLabelPlacement(
                labelLayout,
                fit,
                inset,
                restX * zoomLevelSearchZoom(levelX, Math.min(cached.step, reachedX)),
                restY * zoomLevelSearchZoom(levelY, Math.min(cached.step, reachedY))
            );
            if (placement != null) {
                cached.placement = placement;
                return placement;
            }
        }
    }

    // Each line is wrapped to the width the polygon offers where it lands. Text that fits whole on one line
    // keeps the single-line anchor; anything else is also tried at the squarer one and the fuller result wins.
    // The winner then moves as near the centroid as it can while still fitting as well.
    private searchLabelPlacement(
        labelLayout: LabelLayout,
        { text: labelText, policy: fit, font }: LabelFitDescriptor,
        inset: ItemLabelClearance,
        unitX: number,
        unitY: number
    ): LabelPlacement | undefined {
        const fitAt = (fixedX: number, fixedY: number) => {
            const fixedRegion = polygonFitRegion(labelLayout.fixedPolygon, fixedX, fixedY);
            const region = insetItemRegion(scaledFitRegion(fixedRegion, unitX, unitY), inset);
            const fitted = fitLabelTextToRegionAutoSize(labelText, withFitRegion(fit, region), font);
            return { fixedX, fixedY, fitted, kept: keptCharacters(fitted.text) };
        };

        let placed = fitAt(labelLayout.x, labelLayout.y);
        const wholeSingleLine =
            placed.kept >= keptCharacters(labelText) && !toPlainText(placed.fitted.text).includes('\n');
        if (!wholeSingleLine) {
            const wrapAnchor = this.getWrapAnchor(labelLayout);
            const wrapped = wrapAnchor == null ? undefined : fitAt(wrapAnchor.x, wrapAnchor.y);
            if (wrapped != null && wrapped.kept >= placed.kept) {
                placed = wrapped;
            }
        }
        if (!hasRealChars(placed.fitted.text)) return;
        placed = centreLabel(placed, labelLayout.centroid, fitAt, font.fontSize);

        const { offsetX, offsetY } = placed.fitted;
        return { anchor: [placed.fixedX, placed.fixedY], shift: [offsetX / unitX, offsetY / unitY] };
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

    private resolveShapeDataColumns(processedData: _ModuleSupport.ProcessedData<any>) {
        const { colorKey, labelKey } = this.options;

        return {
            idValues: this.dataModel!.resolveColumnById(this, 'idValue', processedData, 'string'),
            featureValues: this.dataModel!.resolveColumnById<Feature | undefined>(
                this,
                'featureValue',
                processedData,
                'object'
            ),
            labelValues: this.resolveColumn<string>(labelKey, 'labelValue', processedData, 'object'),
            colorValues: this.resolveColumn<number>(colorKey, 'colorValue', processedData, 'number'),
        };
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

    private previousLabelLayouts: Map<string, LabelLayout> | undefined = undefined;
    private appliedPlacedLabels: PlacedLabel<unknown>[] | undefined = undefined;
    override createNodeData() {
        const { id: seriesId, dataModel, processedData, options, scale, previousLabelLayouts } = this;
        const { label, legendItemName, colorKey } = options;
        const { missingDataFill } = options.colorScale;

        if (dataModel == null || processedData == null) return;

        const { itemPadding, stroke, strokeWidth } = this.options;
        // A shape's stroke is centred on its outline.
        const labelFitting = resolveLabelFitting(
            label,
            this.getRestingLabelStyle(),
            itemLabelInset(itemPadding, stroke, strokeWidth, true)
        );
        if (!this.visible) {
            return { itemId: seriesId, nodeData: [], labelData: [], labelTargets: [], labelFitting };
        }

        const columns = this.resolveShapeDataColumns(processedData);

        const labelLayouts = new Map<string, LabelLayout>();
        this.previousLabelLayouts = labelLayouts;

        const nodeData: MapShapeNodeDatum[] = [];
        const labelTargets: MapShapeLabelTarget[] = [];
        const missingGeometries: string[] = [];
        const rawData = processedData.dataSources.get(this.id)?.data ?? [];
        const atRest = this.drawsAtRest(false) ? this.restingStyles : undefined;

        for (const [datumIndex, datum] of rawData.entries()) {
            const dataValues: ShapeDataValues = {
                idValue: columns.idValues[datumIndex],
                colorValue: columns.colorValues?.[datumIndex],
                labelValue: columns.labelValues?.[datumIndex],
            };

            const geometry = columns.featureValues[datumIndex]?.geometry ?? undefined;
            if (geometry == null) {
                missingGeometries.push(dataValues.idValue);
            }

            if (colorKey != null && dataValues.colorValue == null && missingDataFill == null) {
                continue;
            }

            const labelLayout = this.getLabelLayout(
                datum,
                dataValues.labelValue,
                labelFitting.font,
                geometry,
                previousLabelLayouts?.get(dataValues.idValue)
            );
            if (labelLayout != null) {
                labelLayouts.set(dataValues.idValue, labelLayout);
            }

            const projectedGeometry = geometry != null && scale != null ? projectGeometry(geometry, scale) : undefined;

            const polygon =
                labelLayout != null && projectedGeometry != null ? largestPolygon(projectedGeometry) : undefined;
            if (labelLayout != null && polygon != null) {
                const { idValue, colorValue } = dataValues;
                labelTargets.push({ layout: labelLayout, polygon, datumIndex, datum, colorValue, idValue });
            }

            const styledItem = { datum, datumIndex, colorValue: dataValues.colorValue };
            nodeData.push({
                series: this,
                datum,
                datumIndex,
                ...dataValues,
                projectedGeometry,
                legendItemName,
                style: atRest?.of(styledItem) ?? this.getItemStyle(styledItem, false),
            });
        }

        this.warnMissingGeometries(missingGeometries);

        return {
            itemId: seriesId,
            nodeData,
            // Drawn labels stay until the solve replaces them, so their nodes are reused.
            labelData: this.contextNodeData?.labelData ?? [],
            labelTargets,
            labelFitting,
        };
    }

    override getLabelData(): PointLabelDatum[] {
        const { contextNodeData, scale } = this;
        if (!this.isLabelEnabled() || contextNodeData == null || scale == null) return [];
        const { labelTargets, labelFitting } = contextNodeData;
        const { fit: policy, font, boxPadding: padding } = labelFitting;
        const boxed = policy.boxed ?? false;
        const data: MapShapePlacedLabelDatum[] = [];
        for (const target of labelTargets) {
            const text = target.layout.labelText;
            const [x, y] = scale.convert(fixedScale.invert([target.layout.x, target.layout.y]));
            const measured = measureLabelText(text, font);
            const width = measured.width + padding.left + padding.right;
            const height = measured.height + padding.top + padding.bottom;
            const anchor = { x, y, textAlign: 'center', textBaseline: 'middle' } as const;
            const inset = this.labelItemClearance(target, labelFitting, padding);
            data.push({
                point: { x, y, size: 0 },
                label: { text, width, height },
                fit: { text, policy, font, boxPadding: padding, boxed, boundByRegion: false },
                anchor: undefined,
                placement: undefined,
                alwaysShow: true,
                avoid: SHAPE_LABEL_COLLISIONS,
                obstacle: false,
                positionedCandidates: [
                    {
                        box: { x: x - width / 2, y: y - height / 2, width, height },
                        unbounded: true,
                        fitTo: { anchor, padding, boxed, place: (fit) => this.fitLabel(target, fit, inset) },
                    },
                ],
                lineLayout: CANDIDATE_LINE_LAYOUT,
                target,
            });
        }
        return data;
    }

    /** The clearance `target`'s label keeps from its shape's edge at rest; the series' unless a styler restyles shapes. */
    private labelItemClearance(
        target: MapShapeLabelTarget,
        fitting: LabelFitting,
        boxPadding: Required<PaddingOptions>
    ) {
        const { restingStyles } = this;
        if (!restingStyles.enabled) return fitting.inset;
        const { itemPadding, stroke, strokeWidth } = this.options;
        return itemLabelClearance(restingStyles.labelInset(target, itemPadding, stroke, strokeWidth, true), boxPadding);
    }

    private fitLabel(target: MapShapeLabelTarget, fit: LabelFitDescriptor, inset: LabelFitting['inset']) {
        const { lastFit } = target;
        if (
            lastFit?.input.text === fit.text &&
            lastFit.input.policy === fit.policy &&
            lastFit.input.font === fit.font
        ) {
            return lastFit.placed;
        }
        const placed = this.placeLabel(target, fit, inset);
        target.lastFit = { input: fit, placed };
        return placed;
    }

    override updatePlacedLabelData(placed: PlacedLabel<unknown>[]) {
        const { contextNodeData } = this;
        if (contextNodeData == null) return;
        if (placed !== this.appliedPlacedLabels) {
            this.appliedPlacedLabels = placed;
            contextNodeData.labelData = this.toLabelData(placed, contextNodeData.labelFitting);
        }
        this.updateLabels();
    }

    private toLabelData(placed: PlacedLabel<unknown>[], fitting: LabelFitting): MapShapeNodeLabelDatum[] {
        const { font } = fitting;
        return placed.map((label) => {
            const { text, fontSize, offsetX = 0, offsetY = 0 } = label;
            const { point, target } = placedLabelDatum(label);
            const { datumIndex, idValue } = target;
            return {
                x: point.x + offsetX,
                y: point.y + offsetY,
                text,
                fontSize: fontSize ?? font.fontSize,
                lineHeight: lineHeightAtSize(font, fontSize),
                datumIndex,
                idValue,
                datumId: createDatumId(idValue),
            };
        });
    }

    updateSelections() {
        if (this.nodeDataRefresh) {
            this.contextNodeData = this.createNodeData();
            this.nodeDataRefresh = false;
        }
    }

    override update() {
        const { datumSelection, highlightDatumSelection } = this;

        this.updateSelections();

        this.contentGroup.visible = this.visible;
        this.labelGroup.visible = this.visible;
        const drawingMode = this.getChartHighlightDrawingMode();

        const highlightedDatum = this.getHighlightedDatum();

        const nodeData = this.contextNodeData?.nodeData ?? [];

        this.datumSelection = this.updateDatumSelection({ nodeData, datumSelection });
        this.updateDatumStyles({ datumSelection, isHighlight: false });
        this.updateDatumNodes({ datumSelection, drawingMode: 'overlay', isHighlight: false });

        this.highlightDatumSelection = this.updateDatumSelection({
            nodeData: highlightedDatum == null ? [] : [highlightedDatum],
            datumSelection: highlightDatumSelection,
        });
        this.updateDatumStyles({ datumSelection: highlightDatumSelection, isHighlight: true });
        this.updateDatumNodes({ datumSelection: highlightDatumSelection, drawingMode, isHighlight: true });

        // After both layers, so each label re-fits to the stroke its own layer drew.
        this.updateLabels();
    }

    private updateLabels() {
        const labelData = this.contextNodeData?.labelData ?? [];
        this.labelSelection = this.updateLabelSelection({ labelData, labelSelection: this.labelSelection });
        const highlightLabelData = this.getHighlightLabelData(labelData, this.getHighlightedDatum());
        this.highlightLabelSelection = this.updateLabelSelection({
            labelData: highlightLabelData,
            labelSelection: this.highlightLabelSelection,
        });
        this.updateLabelNodes({ labelSelection: this.labelSelection, isHighlight: false });
        this.updateLabelNodes({ labelSelection: this.highlightLabelSelection, isHighlight: true });
    }

    private getHighlightLabelData(
        labelData: MapShapeNodeLabelDatum[],
        highlightedDatum?: MapShapeNodeDatum
    ): MapShapeNodeLabelDatum[] {
        if (labelData.length === 0) return [];

        const highlightId = createDatumId(highlightedDatum?.idValue);
        return labelData.filter(
            (labelDatum) => labelDatum.datumId === highlightId && labelDatum.datumIndex === highlightedDatum?.datumIndex
        );
    }

    private updateDatumSelection(opts: {
        nodeData: MapShapeNodeDatum[];
        datumSelection: Selection<MapShapeNodeDatum, GeoGeometry<MapShapeNodeDatum>>;
    }) {
        return opts.datumSelection.update(opts.nodeData, undefined, (datum) => createDatumId(datum.idValue));
    }

    declare protected readonly restingStyles: RestingItemStyles<
        MapShapeStyledItem,
        Required<NormalisedMapShapeSeriesStyle> & AgItemShadowStyle
    >;

    protected override itemStyleResolver() {
        const series = this;
        return function mapShapeStyleAtRest(item: MapShapeStyledItem) {
            return series.getItemStyle(item, false);
        };
    }

    protected getItemStyle(
        { datumIndex, datum, colorValue }: Partial<MapShapeNodeDatum>,
        isHighlight: boolean
    ): Required<NormalisedMapShapeSeriesStyle> & AgItemShadowStyle {
        const { styleView, options, colorScale } = this;
        const { colorKey, colorScale: colorScaleProps, itemStyler } = options;

        let fill: NormalisedMapShapeSeriesStyle['fill'];
        if (colorValue != null) {
            fill = this.isColorScaleValid() ? colorScale.convert(colorValue) : colorScaleProps.fills[0]?.color;
        } else if (colorKey != null) {
            fill = colorScaleProps.missingDataFill;
        }
        const colorStyle = fill == null ? undefined : { fill };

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
            colorStyle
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
            colorStyle
        );
    }

    /** Laid out with the unhighlighted `itemStyler` result, so hovering restyles a label without reflowing it. */
    private getRestingLabelStyle(): ReturnType<typeof getLabelStyles> {
        const { label } = this.options;
        if (label.itemStyler == null) return label;
        type P = AgMapShapeSeriesLabelFormatterParams;
        return getLabelStyles<P>(this, undefined, this.makeLabelFormatterParams(), label, false, undefined);
    }

    private makeLabelFormatterParams() {
        const { idKey, idName, colorKey, colorName, labelKey, labelName } = this.options;
        return { idKey, idName, colorKey, colorName, labelKey, labelName };
    }

    private readonly styleView = this.createStyleView();

    private createStyleView() {
        const series = this;
        return this.ctx.optionsGraphService.styleView<MapShapeStyle>({
            get options() {
                return series.options;
            },
            get optionsPath() {
                return ['series', `${series.declarationOrder}`];
            },
            styleKeys: MAP_SHAPE_STYLE_KEYS,
            styleDefaults: { opacity: 1 },
            series,
        });
    }

    private makeItemStylerParams(
        datum: unknown,
        datumIndex: number,
        isHighlight: boolean,
        style: Required<NormalisedMapShapeSeriesStyle>
    ) {
        const { id: seriesId } = this;
        const { idKey, labelKey, colorKey } = this.options;

        const activeHighlight = this.ctx.highlightManager?.getActiveHighlight();
        const castState = this.getHighlightState(activeHighlight, isHighlight, datumIndex);
        const highlightState = _ModuleSupport.toHighlightString(castState);
        const selectionState = this.getSelectionStateString(datumIndex);
        const candidateState = this.getCandidateStateString(datumIndex);
        const fill = this.filterItemStylerFillParams(style.fill) ?? style.fill;

        return {
            seriesId,
            datum,
            idKey,
            labelKey,
            colorKey,
            shadow: this.getStylerShadow(this.options.shadow, castState),
            glow: this.getStylerGlow(this.options.glow, castState),
            highlightState,
            selectionState,
            candidateState,
            ...style,
            fill,
        } satisfies CallbackParamRules<AgMapShapeSeriesItemStylerParams>;
    }

    private updateDatumStyles({
        datumSelection,
        isHighlight,
    }: {
        datumSelection: Selection<MapShapeNodeDatum, GeoGeometry<MapShapeNodeDatum>>;
        isHighlight: boolean;
    }) {
        const atRest = this.drawsAtRest(isHighlight) ? this.restingStyles : undefined;
        datumSelection.each((_, nodeDatum) => {
            nodeDatum.style = atRest?.of(nodeDatum) ?? this.getItemStyle(nodeDatum, isHighlight);
        });
    }

    private updateDatumNodes({
        datumSelection,
        drawingMode,
        isHighlight,
    }: {
        datumSelection: Selection<MapShapeNodeDatum, GeoGeometry<MapShapeNodeDatum>>;
        drawingMode: AgDrawingMode;
        isHighlight: boolean;
    }) {
        const fillBBox = getTopologyShapeFillBBox(this.scale);
        const { shadow, glow } = this.options;
        const highlightedDatum = this.ctx.highlightManager?.getActiveHighlight();

        datumSelection.each((geoGeometry, nodeDatum) => {
            const { projectedGeometry } = nodeDatum;
            if (projectedGeometry == null) {
                geoGeometry.visible = false;
                geoGeometry.projectedGeometry = undefined;
                return;
            }

            geoGeometry.visible = true;
            geoGeometry.projectedGeometry = projectedGeometry;

            // Style is resolved by getItemStyle; colour refs are gone by render.
            geoGeometry.setStyleProperties(nodeDatum.style as NormalisedMapShapeSeriesStyle, fillBBox);

            const castState = this.getItemCastState(highlightedDatum, isHighlight, nodeDatum.datumIndex);
            geoGeometry.fillShadow = this.resolveItemShadow(
                shadow,
                isHighlight,
                nodeDatum.datumIndex,
                castState,
                undefined,
                !isHighlight && this.isHoveredInPlace(nodeDatum.datumIndex, castState)
                    ? this.getItemStyle(nodeDatum, true).shadow
                    : nodeDatum.style.shadow
            );

            geoGeometry.fillGlow = this.resolveItemGlow(
                glow,
                isHighlight,
                nodeDatum.datumIndex,
                castState,
                undefined,
                nodeDatum.style.glow
            );
            geoGeometry.drawingMode = drawingMode;

            const selectionState = this.getDataSelectionState(nodeDatum.datumIndex);
            const bringToFront = !_ModuleSupport.isUnselected(selectionState);
            geoGeometry.zIndex = bringToFront ? 1 : 0;
        });
    }

    private updateLabelSelection(opts: {
        labelData: MapShapeNodeLabelDatum[];
        labelSelection: Selection<MapShapeNodeLabelDatum, Text<MapShapeNodeLabelDatum>>;
    }) {
        const labels = this.isLabelEnabled() ? opts.labelData : [];
        return opts.labelSelection.update(labels);
    }

    private updateLabelNodes({
        isHighlight,
        labelSelection,
    }: {
        labelSelection: Selection<MapShapeNodeLabelDatum, Text<MapShapeNodeLabelDatum>>;
        isHighlight: boolean;
    }) {
        const { options } = this;
        const activeHighlight = this.ctx.highlightManager?.getActiveHighlight();
        labelSelection.each((label, labelDatum) => {
            const { x, y, text, fontSize, lineHeight, datumIndex } = labelDatum;
            type P = AgMapShapeSeriesLabelFormatterParams;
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
            const { color: fill, fontStyle, fontWeight, fontFamily } = style;
            label.visible = true;
            label.x = x;
            label.y = y;
            label.text = text;
            label.fill = fill;
            label.fontStyle = fontStyle;
            label.fontWeight = fontWeight;
            label.fontSize = fontSize;
            label.lineHeight = lineHeight;
            label.fontFamily = fontFamily;
            label.textAlign = 'center';
            label.textBaseline = 'middle';
            label.fillOpacity = this.getHighlightStyle(isHighlight, datumIndex).opacity ?? 1;
            label.setBoxing(style);
        });
    }

    resetAnimation() {
        // No animations
    }

    override pickNodeClosestDatum({ x, y }: Point): _ModuleSupport.SeriesNodePickMatch | undefined {
        let minDistanceSquared = Infinity;
        let minDatum: _ModuleSupport.SeriesNodeDatum | undefined;
        let minNode: Node<unknown> | undefined;

        this.datumSelection.each((node, datum) => {
            const distanceSquared = node.distanceSquared(x, y);
            if (distanceSquared < minDistanceSquared) {
                minDistanceSquared = distanceSquared;
                minDatum = datum;
                minNode = node;
            }
        });

        return minDatum == null || minNode == null
            ? undefined
            : { datum: minDatum, distance: Math.sqrt(minDistanceSquared), target: minNode };
    }

    private _previousDatumMidPoint: { datum: _ModuleSupport.SeriesNodeDatum; point: Point | undefined } | undefined =
        undefined;
    datumMidPoint(datum: _ModuleSupport.SeriesNodeDatum): Point | undefined {
        const { _previousDatumMidPoint } = this;
        if (_previousDatumMidPoint?.datum === datum) {
            return _previousDatumMidPoint.point;
        }

        const projectedGeometry = (datum as MapShapeNodeDatum).projectedGeometry;
        const polygon = projectedGeometry == null ? undefined : largestPolygon(projectedGeometry);
        const center = polygon == null ? undefined : polygonMarkerCenter(polygon, 2);
        const point = center == null ? undefined : { x: center[0], y: center[1] };

        this._previousDatumMidPoint = { datum, point };

        return point;
    }

    private legendItemSymbol(datumIndex?: number): _ModuleSupport.LegendSymbolOptions {
        const { dataModel, processedData, options } = this;
        const { colorKey, fillOpacity, stroke, strokeWidth, strokeOpacity, lineDash, lineDashOffset } = options;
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
            idKey,
            idName,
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
                label: { text: legendItemName ?? title ?? idName ?? this.keyName(idKey) },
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
        const { idKey, idName, colorKey, colorName, labelKey, labelName, legendItemName, title, tooltip } = options;
        if (!dataModel || !processedData) return;

        const datum = processedData.dataSources.get(this.id)?.data[datumIndex];
        const idValue = dataModel.resolveColumnById(this, `idValue`, processedData, 'string')[datumIndex];
        const colorValue =
            colorKey == null
                ? undefined
                : dataModel.resolveColumnById(this, `colorValue`, processedData, 'number')[datumIndex];

        if (colorKey != null && colorValue == null) {
            return;
        }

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
        if (colorValue != null) {
            const domain = dataModel.getDomain(this, `colorValue`, 'value', processedData).domain;
            const content = formatManager.format(this.callWithContext.bind(this), {
                type: 'number',
                value: colorValue,
                datum,
                seriesId,
                legendItemName,
                key: colorKey!,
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
                fallbackLabel: this.keyName(colorKey!),
                value: content ?? binLabel ?? String(colorValue),
            });
        }

        const format = this.getItemStyle({ datum, datumIndex, colorValue }, false);

        return this.formatTooltipWithContext(
            tooltip,
            {
                heading: idValue,
                title: title ?? legendItemName,
                symbol: this.legendItemSymbol(datumIndex),
                data,
            },
            { seriesId, datum, title, idKey, idName, colorKey, colorName, labelKey, labelName, ...withoutCasts(format) }
        );
    }

    protected override computeFocusBounds(opts: _ModuleSupport.PickFocusInputs): Path | undefined {
        const geometry = findFocusedGeoGeometry(this, opts);
        return geometry?.projectedGeometry == null ? undefined : geometry;
    }

    protected override hasItemLabels(): boolean {
        return this.options.label.enabled;
    }

    protected override hasItemStylers(): boolean {
        return this.isSelectionEnabled() || this.options.itemStyler != null || this.options.label.itemStyler != null;
    }
}

interface FitAttempt {
    fixedX: number;
    fixedY: number;
    fitted: { text: NormalisedTextOrSegments; fontSize?: number };
    kept: number;
}

function lineCount(placed: FitAttempt) {
    return toPlainText(placed.fitted.text).split('\n').length;
}

function centreLabel<T extends FitAttempt>(
    placed: T,
    centroid: Position | undefined,
    fitAt: (fixedX: number, fixedY: number) => T,
    fontSize: number
): T {
    if (centroid == null) return placed;
    const fitsAsWell = (candidate: T) =>
        candidate.kept >= placed.kept &&
        (candidate.fitted.fontSize ?? fontSize) >= (placed.fitted.fontSize ?? fontSize) &&
        lineCount(candidate) <= lineCount(placed);

    const [cx, cy] = centroid;
    const atCentroid = fitAt(cx, cy);
    if (fitsAsWell(atCentroid)) return atCentroid;

    let best = placed;
    let fromCentroid = 0;
    let fromAnchor = 1;
    for (let step = 0; step < CENTRING_STEPS; step += 1) {
        const t = (fromCentroid + fromAnchor) / 2;
        const candidate = fitAt(cx + (placed.fixedX - cx) * t, cy + (placed.fixedY - cy) * t);
        if (fitsAsWell(candidate)) {
            best = candidate;
            fromAnchor = t;
        } else {
            fromCentroid = t;
        }
    }
    return best;
}
