import { _ModuleSupport } from 'ag-charts-community';
import {
    type ColorScale,
    type Feature,
    type FeatureCollection,
    type Geometry,
    type Logger,
    type NormalisedColorScaleOptions,
    datumKeyReader,
} from 'ag-charts-core';

import { type GeometryType, containsType, geometryBbox, projectGeometry } from './geometryUtil';
import type { LonLatBBox } from './lonLatBbox';
import type { MercatorScale } from './mercatorScale';

const { getMissCount, valueProperty } = _ModuleSupport;

type DataModel = _ModuleSupport.DataModel<any, any, any>;
type ProcessedData = _ModuleSupport.ProcessedData<any>;
type ScopeProvider = Parameters<typeof getMissCount>[0];

export function mapFeaturesById(
    topology: FeatureCollection | undefined,
    topologyIdKey: string,
    suppressFieldDotNotation: boolean,
    geometryType?: GeometryType
): Map<string, Feature> {
    const readTopologyId = datumKeyReader(topologyIdKey, suppressFieldDotNotation);
    const featureById = new Map<string, Feature>();
    for (const feature of topology?.features.values() ?? []) {
        const property = readTopologyId(feature.properties);
        if (property == null || (geometryType != null && !containsType(feature.geometry, geometryType))) continue;
        featureById.set(property, feature);
    }
    return featureById;
}

export function mapFeatureProperties(
    idKey: string,
    scaleType: MercatorScale['type'] | undefined,
    featureById: Map<string, Feature>
) {
    return [
        valueProperty(idKey, scaleType, { id: 'idValue', includeProperty: false }),
        valueProperty(idKey, scaleType, {
            id: 'featureValue',
            includeProperty: false,
            processor: () => (datum) => featureById.get(datum as string),
        }),
    ];
}

export function featuresBbox(features: (Feature | undefined)[] | undefined): LonLatBBox | undefined {
    return features?.reduce<LonLatBBox | undefined>((current, feature) => {
        const geometry = feature?.geometry;
        if (geometry == null) return current;
        return geometryBbox(geometry, current);
    }, undefined);
}

export function mapColumnReader(scope: ScopeProvider, dataModel: DataModel, processedData: ProcessedData) {
    return <T>(key: string | undefined, columnId: string, expectedType: _ModuleSupport.ColumnValueType) => {
        if (key == null) return undefined;
        // expectedType is validated at runtime; the cast only selects the element-typed overload.
        return dataModel.resolveColumnById<T>(scope, columnId, processedData, expectedType as 'object');
    };
}

export function projectGeometriesById(
    idValues: string[],
    featureValues: (Feature | undefined)[],
    scale: MercatorScale | undefined,
    rowCount: number
): Map<string, Geometry> {
    const projectedGeometries = new Map<string, Geometry>();
    if (scale == null) return projectedGeometries;

    for (let datumIndex = 0; datumIndex < rowCount; datumIndex += 1) {
        const id = idValues[datumIndex];
        const geometry = featureValues[datumIndex]?.geometry;
        const projectedGeometry = geometry == null ? undefined : projectGeometry(geometry, scale);

        if (id != null && projectedGeometry != null) {
            projectedGeometries.set(id, projectedGeometry);
        }
    }

    return projectedGeometries;
}

export function warnMissingGeometries(logger: Logger, missingGeometries: string[]): void {
    if (missingGeometries.length === 0) return;

    const missingGeometriesCap = 10;
    if (missingGeometries.length > missingGeometriesCap) {
        const excessItems = missingGeometries.length - missingGeometriesCap;
        missingGeometries.length = missingGeometriesCap;
        missingGeometries.push(`(+${excessItems} more)`);
    }

    logger.warnOnce(`some data items do not have matches in the provided topology`, missingGeometries);
}

export function hasMapColorData(
    scope: ScopeProvider,
    colorKey: string | undefined,
    dataModel: DataModel | undefined,
    processedData: ProcessedData | undefined
): boolean {
    if (colorKey == null || colorKey === '' || !dataModel || !processedData) return false;

    const colorIdx = dataModel.resolveProcessedDataIndexById(scope, 'colorValue');
    const dataCount = processedData.input.count;
    const missCount = getMissCount(scope, processedData.defs.values[colorIdx].missing);
    return dataCount !== 0 && dataCount !== missCount;
}

export function mapLegendItemColor(
    scope: ScopeProvider,
    options: { colorKey?: string; colorScale: NormalisedColorScaleOptions },
    colorScale: ColorScale,
    dataModel: DataModel | undefined,
    processedData: ProcessedData | undefined,
    datumIndex: number | undefined
): string | undefined {
    const { colorKey } = options;
    if (datumIndex == null || !hasMapColorData(scope, colorKey, dataModel, processedData)) return undefined;

    const colorValue = dataModel!.resolveColumnById(scope, 'colorValue', processedData!, 'mixed-numeric')[datumIndex];
    return colorValue == null ? options.colorScale.missingDataFill : colorScale.convert(colorValue);
}
