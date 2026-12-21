import type { NormalisedSeriesMarkerStyle, PlainObject } from 'ag-charts-core';
import type { AgItemShadowStyle } from 'ag-charts-types';

/** Outer diameter a marker reserves: its size plus the stroke drawn around it. */
export function markerDiameter(marker: { size: number; strokeWidth: number }): number {
    return marker.size + marker.strokeWidth;
}

/** Highlight/selection styles carry an extra `opacity` field via HighlightOptions's StyleMixins. */
type MergeMarkerStyleSource = NormalisedSeriesMarkerStyle & { opacity?: number };

/** The style keys of a marker's options. */
export const MARKER_STYLE_KEYS = [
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

const MARKER_LAYER_KEYS = [...MARKER_STYLE_KEYS, 'opacity'] as const;

/** A marker style merged by {@link mergeMarkerLayers} over a base layer that sets every style key. */
export type MarkerLayerStyle = Required<NormalisedSeriesMarkerStyle> & { opacity?: number } & AgItemShadowStyle;

/**
 * The left-most defined value of each marker style key over any number of layers; `shadow` and `glow` come only from
 * a layer that sets them.
 */
export function mergeMarkerLayers(
    ...layers: Array<(MergeMarkerStyleSource & AgItemShadowStyle) | undefined>
): MarkerLayerStyle {
    const merged: PlainObject = {};
    for (const key of MARKER_LAYER_KEYS) {
        let value;
        for (const layer of layers) {
            value = layer?.[key];
            if (value !== undefined) break;
        }
        merged[key] = value;
    }
    for (const layer of layers) {
        if (layer?.shadow != null) merged.shadow ??= layer.shadow;
        if (layer?.glow != null) merged.glow ??= layer.glow;
    }
    return merged as MarkerLayerStyle;
}
