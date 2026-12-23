import { _ModuleSupport } from 'ag-charts-community';
import type { FeatureCollection, Geometry, Selection } from 'ag-charts-core';

import type { GeoGeometry } from './geoGeometry';
import { projectGeometry } from './geometryUtil';
import type { MercatorScale } from './mercatorScale';

const { createDatumId } = _ModuleSupport;

export interface MapBackgroundNodeDatum<TStyle> extends _ModuleSupport.DataModelSeriesNodeDatum {
    readonly index: number;
    readonly projectedGeometry: Geometry;
    style: TStyle;
}

export function createMapBackgroundNodeData<TStyle extends object>(
    series: MapBackgroundNodeDatum<TStyle>['series'],
    topology: FeatureCollection,
    scale: MercatorScale | undefined,
    style: TStyle
) {
    const nodeData: MapBackgroundNodeDatum<TStyle>[] = [];
    const labelData: never[] = [];
    for (const [index, feature] of topology.features.entries()) {
        const { geometry } = feature;
        const projectedGeometry = geometry != null && scale != null ? projectGeometry(geometry, scale) : undefined;

        if (projectedGeometry == null) continue;

        nodeData.push({ series, datum: feature, datumIndex: 0, index, projectedGeometry, style });
    }

    return { itemId: series.id, nodeData, labelData };
}

export function updateMapBackgroundNodes<TStyle extends object>(
    datumSelection: Selection<MapBackgroundNodeDatum<TStyle>, GeoGeometry<MapBackgroundNodeDatum<TStyle>>>,
    nodeData: MapBackgroundNodeDatum<TStyle>[]
) {
    datumSelection.update(nodeData, undefined, (datum) => createDatumId(datum.index));
    datumSelection.each((geoGeometry, { projectedGeometry, style }) => {
        geoGeometry.visible = true;
        geoGeometry.projectedGeometry = projectedGeometry;
        geoGeometry.setProperties(style);
    });
}
