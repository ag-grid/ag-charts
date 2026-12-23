import { type AgMapShapeBackgroundThemeableOptions, _ModuleSupport } from 'ag-charts-community';
import type {
    BBox,
    DynamicContext,
    FeatureCollection,
    FillStrokeMorph,
    Normalised,
    NormalisedLineDash,
    NormalisedMapShapeBackgroundSeriesOwnOptions,
    ZIndex,
} from 'ag-charts-core';
import { Group, PointerEvents, Selection } from 'ag-charts-core';

import { GeoGeometry, GeoGeometryRenderMode } from '../map-util/geoGeometry';
import type { LonLatBBox } from '../map-util/lonLatBbox';
import {
    type MapBackgroundNodeDatum,
    createMapBackgroundNodeData,
    updateMapBackgroundNodes,
} from '../map-util/mapBackground';
import { featuresBbox } from '../map-util/mapSeriesData';
import { MapZIndexMap } from '../map-util/mapZIndexMap';
import type { MercatorScale } from '../map-util/mercatorScale';
import { TopologySeries } from '../map-util/topologySeries';
import type { ITopology } from '../map-util/topologyTypes';

type NormalisedMapShapeBackgroundStyle = Normalised<
    AgMapShapeBackgroundThemeableOptions,
    never,
    FillStrokeMorph & NormalisedLineDash
>;

type MapShapeBackgroundNodeDatum = MapBackgroundNodeDatum<NormalisedMapShapeBackgroundStyle>;

interface MapShapeBackgroundNodeDataContext extends _ModuleSupport.DataModelSeriesNodeDataContext<MapShapeBackgroundNodeDatum> {}

export class MapShapeBackgroundSeries
    extends TopologySeries<
        MapShapeBackgroundNodeDatum,
        NormalisedMapShapeBackgroundSeriesOwnOptions,
        MapShapeBackgroundNodeDatum,
        MapShapeBackgroundNodeDataContext
    >
    implements ITopology
{
    static override readonly className = 'MapShapeBackgroundSeries';
    static readonly type = 'map-shape-background' as const;

    scale: MercatorScale | undefined;

    public topologyBounds: LonLatBBox | undefined;

    private _chartTopology?: FeatureCollection = undefined;

    private get topology() {
        return this.options.topology ?? this._chartTopology;
    }

    override get focusable() {
        return false;
    }

    override setOptionsData() {
        // Ignore data
    }

    override setChartData() {
        // Ignore data
    }

    public override getNodeData(): MapShapeBackgroundNodeDatum[] | undefined {
        return;
    }

    override get hasData() {
        return false;
    }

    private readonly itemGroup = this.contentGroup.appendChild(new Group({ name: 'itemGroup' }));

    private readonly datumSelection = Selection.select<GeoGeometry<MapShapeBackgroundNodeDatum>>(this.itemGroup, () =>
        this.nodeFactory()
    );

    private contextNodeData?: MapShapeBackgroundNodeDataContext;

    constructor(moduleCtx: DynamicContext<_ModuleSupport.ChartRegistry>) {
        super({
            moduleCtx,
            categoryKey: undefined,
            pickModes: [],
        });

        this.itemGroup.pointerEvents = PointerEvents.None;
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
        return [MapZIndexMap.ShapeLineBackground, zIndex, 0];
    }

    override setZIndex(zIndex: number): boolean {
        super.setZIndex(zIndex);

        this.highlightGroup.zIndex = [MapZIndexMap.ShapeLineBackground, zIndex, 1];

        return true;
    }

    private nodeFactory(): GeoGeometry<MapShapeBackgroundNodeDatum> {
        const geoGeometry = new GeoGeometry<MapShapeBackgroundNodeDatum>();
        geoGeometry.renderMode = GeoGeometryRenderMode.Polygons;
        geoGeometry.lineJoin = 'round';
        geoGeometry.pointerEvents = PointerEvents.None;
        return geoGeometry;
    }

    override processData() {
        const { topology } = this;

        this.topologyBounds = featuresBbox(topology?.features);

        if (topology == null) {
            this.ctx.logger.warnOnce(
                `no topology was provided for [MapShapeBackgroundSeries]; nothing will be rendered.`
            );
        }
    }

    override createNodeData() {
        const { topology, scale, options } = this;

        if (topology == null) return;

        const { fill, fillOpacity, stroke, strokeWidth, strokeOpacity, lineDash, lineDashOffset } = options;
        // Colour refs are resolved during theme-merge, so the style is concrete by render.
        const style = {
            fill,
            fillOpacity,
            stroke,
            strokeWidth,
            strokeOpacity,
            lineDash,
            lineDashOffset,
        } as NormalisedMapShapeBackgroundStyle;
        return createMapBackgroundNodeData(this, topology, scale, style);
    }

    updateSelections() {
        if (this.nodeDataRefresh) {
            this.contextNodeData = this.createNodeData();
            this.nodeDataRefresh = false;
        }
    }

    override update() {
        this.updateSelections();

        this.contentGroup.visible = this.visible;
        this.labelGroup.visible = this.visible;

        const { nodeData = [] } = this.contextNodeData ?? {};

        updateMapBackgroundNodes(this.datumSelection, nodeData);
    }

    resetAnimation() {
        // No animations
    }

    override getLegendData() {
        return [];
    }

    override getTooltipContent(_seriesDatum: any): _ModuleSupport.TooltipContent | undefined {
        return;
    }

    public override pickFocus() {
        return undefined;
    }

    protected override computeFocusBounds(_opts: _ModuleSupport.PickFocusInputs): BBox | undefined {
        return undefined;
    }

    protected override hasItemStylers(): boolean {
        return false;
    }
}
