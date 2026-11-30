import type { Position } from 'ag-charts-core';

import { type GapIndexRegion, MapShapeGapIndex } from '../map-util/mapShapeGapIndex';
import { MercatorScale } from '../map-util/mercatorScale';
import { rotateRing } from './gapSyntheticRings';
import londonBoroughTopology from './londonBoroughTopology.json';
import usTopology from './usTopology.json';
import worldTopology from './worldTopology.json';

type Ring = Position[];
type Polygon = Ring[];

interface TestFeature {
    properties?: { name?: string };
    geometry: { type: string; coordinates: any };
}

export interface GapTopology {
    features: TestFeature[];
}

/** The topologies the gap suites sweep, by name. */
export const SWEEP_TOPOLOGIES: [string, GapTopology][] = [
    ['US states', usTopology as GapTopology],
    ['world countries', worldTopology as GapTopology],
    ['London boroughs', londonBoroughTopology as GapTopology],
];

export function featurePolygons(feature: TestFeature): Polygon[] {
    switch (feature.geometry.type) {
        case 'Polygon':
            return [feature.geometry.coordinates];
        case 'MultiPolygon':
            return feature.geometry.coordinates;
        default:
            return [];
    }
}

/** The same topology with every ring mapped by `change`. The geometry is unchanged. */
function mapTopologyRings(topology: GapTopology, change: (ring: Ring) => Ring): GapTopology {
    const mapPolygon = (polygon: Polygon): Polygon => polygon.map(change);
    return {
        features: topology.features.map((feature) => {
            switch (feature.geometry.type) {
                case 'Polygon':
                    return {
                        ...feature,
                        geometry: { ...feature.geometry, coordinates: mapPolygon(feature.geometry.coordinates) },
                    };
                case 'MultiPolygon':
                    return {
                        ...feature,
                        geometry: { ...feature.geometry, coordinates: feature.geometry.coordinates.map(mapPolygon) },
                    };
                default:
                    return feature;
            }
        }),
    };
}

/** The same topology with every ring starting `shift` vertices later. The geometry is unchanged. */
export function rotateTopology(topology: GapTopology, shift: number): GapTopology {
    return mapTopologyRings(topology, (ring) => rotateRing(ring, shift));
}

/** The same topology with every ring wound the other way, as a clockwise source is to a counter-clockwise one. */
export function reverseTopology(topology: GapTopology): GapTopology {
    return mapTopologyRings(topology, (ring) => [...ring].reverse());
}

export function topologyRegions(topology: GapTopology, hasGap = true): GapIndexRegion[] {
    return topology.features
        .map((feature) => ({ hasGap, polygons: featurePolygons(feature) }))
        .filter((region) => region.polygons.length > 0);
}

export interface GapScene {
    index: MapShapeGapIndex;
    /** Fixed-scale polygons, the keys of the index. */
    fixed: Polygon[];
    /** Screen-space polygons at the requested zoom, aligned with `fixed`. */
    screen: Polygon[];
    /** The polygons of each feature that has any, as `fixed[first]` to `fixed[first + count - 1]`. */
    features: { name: string | undefined; first: number; count: number }[];
}

export function bounds(topology: GapTopology): { lon0: number; lat0: number; lon1: number; lat1: number } {
    let lon0 = Infinity;
    let lat0 = Infinity;
    let lon1 = -Infinity;
    let lat1 = -Infinity;
    for (const feature of topology.features) {
        for (const polygon of featurePolygons(feature)) {
            for (const [lon, lat] of polygon[0]) {
                lon0 = Math.min(lon0, lon);
                lon1 = Math.max(lon1, lon);
                lat0 = Math.min(lat0, lat);
                lat1 = Math.max(lat1, lat);
            }
        }
    }
    return { lon0, lat0, lon1, lat1 };
}

/**
 * Builds the index from the fixed-scale projection, and projects every ring to screen space at `zoom` times the
 * extent of the topology (centred on its middle, or on `centre`). A zoom below 1 would widen the latitude range past
 * Mercator's limit for a topology as tall as the world, so it projects at zoom 1 and shrinks the screen rings about the
 * middle of the viewport instead. Throws if any projected coordinate isn't finite.
 */
export function createScene(
    topology: GapTopology,
    zoom: number,
    options: { width?: number; height?: number; centre?: Position; hasGap?: (featureIndex: number) => boolean } = {}
): GapScene {
    const { width = 900, height = 600, centre, hasGap = () => true } = options;
    const fixedScale = MercatorScale.fixedScale();
    const b = bounds(topology);
    const cLon = centre?.[0] ?? (b.lon0 + b.lon1) / 2;
    const cLat = centre?.[1] ?? (b.lat0 + b.lat1) / 2;
    const projectedZoom = Math.max(zoom, 1);
    const shrink = Math.min(zoom, 1);
    const halfLon = (b.lon1 - b.lon0) / 2 / projectedZoom;
    const halfLat = (b.lat1 - b.lat0) / 2 / projectedZoom;
    const scale = new MercatorScale(
        [
            [cLon - halfLon, cLat - halfLat],
            [cLon + halfLon, cLat + halfLat],
        ],
        [
            [0, 0],
            [width, height],
        ]
    );

    const fixed: Polygon[] = [];
    const screen: Polygon[] = [];
    const regions: GapIndexRegion[] = [];
    const features: GapScene['features'] = [];
    for (const [f, feature] of topology.features.entries()) {
        const polygons = featurePolygons(feature);
        if (polygons.length === 0) continue;
        features.push({ name: feature.properties?.name, first: fixed.length, count: polygons.length });
        const fixedPolygons = polygons.map((polygon) => polygon.map((ring) => ring.map((p) => fixedScale.convert(p))));
        regions.push({ hasGap: hasGap(f), polygons: fixedPolygons });
        for (let i = 0; i < polygons.length; i += 1) {
            fixed.push(fixedPolygons[i]);
            screen.push(
                polygons[i].map((ring) =>
                    ring.map((p) => {
                        const [x, y] = scale.convert(p);
                        const point: Position = [
                            width / 2 + (x - width / 2) * shrink,
                            height / 2 + (y - height / 2) * shrink,
                        ];
                        if (!Number.isFinite(point[0]) || !Number.isFinite(point[1])) {
                            throw new Error(`${p} projects to ${point} at zoom ${zoom}`);
                        }
                        return point;
                    })
                )
            );
        }
    }

    const index = new MapShapeGapIndex();
    index.build(regions);
    return { index, fixed, screen, features };
}
