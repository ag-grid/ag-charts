import type { NormalisedSeriesMarkerStyle, PlainObject } from 'ag-charts-core';
import type { AgItemShadowStyle } from 'ag-charts-types';

/** Outer diameter a marker reserves: its size plus the stroke drawn around it. */
export function markerDiameter(marker: { size: number; strokeWidth: number }): number {
    return marker.size + marker.strokeWidth;
}

/** Highlight/selection styles carry an extra `opacity` field via HighlightOptions's StyleMixins. */
export type MergeMarkerStyleSource = NormalisedSeriesMarkerStyle & { opacity?: number };
type MergeMarkerStyleResult = NormalisedSeriesMarkerStyle & { size: number; opacity?: number };

/** Specialised mergeDefaults: left-most non-undefined wins, no recursion (no source holds plain objects). */
export function mergeMarkerStyles(
    selectionStyle: MergeMarkerStyleSource | undefined,
    highlightStyle: MergeMarkerStyleSource | undefined,
    defaultOverride: NormalisedSeriesMarkerStyle & { size: number },
    markerStyle: NormalisedSeriesMarkerStyle,
    inheritedStyle: MergeMarkerStyleSource | undefined
): MergeMarkerStyleResult {
    return {
        size: selectionStyle?.size ?? highlightStyle?.size ?? defaultOverride.size,
        shape:
            selectionStyle?.shape ??
            highlightStyle?.shape ??
            defaultOverride.shape ??
            markerStyle.shape ??
            inheritedStyle?.shape,
        fill:
            selectionStyle?.fill ??
            highlightStyle?.fill ??
            defaultOverride.fill ??
            markerStyle.fill ??
            inheritedStyle?.fill,
        fillOpacity:
            selectionStyle?.fillOpacity ??
            highlightStyle?.fillOpacity ??
            defaultOverride.fillOpacity ??
            markerStyle.fillOpacity ??
            inheritedStyle?.fillOpacity,
        stroke:
            selectionStyle?.stroke ??
            highlightStyle?.stroke ??
            defaultOverride.stroke ??
            markerStyle.stroke ??
            inheritedStyle?.stroke,
        strokeWidth:
            selectionStyle?.strokeWidth ??
            highlightStyle?.strokeWidth ??
            defaultOverride.strokeWidth ??
            markerStyle.strokeWidth ??
            inheritedStyle?.strokeWidth,
        strokeOpacity:
            selectionStyle?.strokeOpacity ??
            highlightStyle?.strokeOpacity ??
            defaultOverride.strokeOpacity ??
            markerStyle.strokeOpacity ??
            inheritedStyle?.strokeOpacity,
        lineDash:
            selectionStyle?.lineDash ??
            highlightStyle?.lineDash ??
            defaultOverride.lineDash ??
            markerStyle.lineDash ??
            inheritedStyle?.lineDash,
        lineDashOffset:
            selectionStyle?.lineDashOffset ??
            highlightStyle?.lineDashOffset ??
            defaultOverride.lineDashOffset ??
            markerStyle.lineDashOffset ??
            inheritedStyle?.lineDashOffset,
        // defaultOverride and markerStyle don't carry opacity — see MergeMarkerStyleSource.
        opacity: selectionStyle?.opacity ?? highlightStyle?.opacity ?? inheritedStyle?.opacity,
    };
}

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

/** {@link mergeMarkerStyles} over any number of layers; `shadow` and `glow` come only from a layer that sets them. */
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

/** Two-source flat merge: applied after itemStyler resolution to overlay the user style on the base. */
export function mergeMarkerStylesPair(
    resolved: (MergeMarkerStyleSource & AgItemShadowStyle) | undefined,
    base: MergeMarkerStyleResult
): MergeMarkerStyleResult & AgItemShadowStyle {
    if (resolved == null) return base;
    const merged: MergeMarkerStyleResult & AgItemShadowStyle = {
        size: resolved.size ?? base.size,
        shape: resolved.shape ?? base.shape,
        fill: resolved.fill ?? base.fill,
        fillOpacity: resolved.fillOpacity ?? base.fillOpacity,
        stroke: resolved.stroke ?? base.stroke,
        strokeWidth: resolved.strokeWidth ?? base.strokeWidth,
        strokeOpacity: resolved.strokeOpacity ?? base.strokeOpacity,
        lineDash: resolved.lineDash ?? base.lineDash,
        lineDashOffset: resolved.lineDashOffset ?? base.lineDashOffset,
        opacity: resolved.opacity ?? base.opacity,
    };
    // Not per-datum style: a marker's `shadow` and `glow` are cast by the series, which reads these only when a styler set them.
    if (resolved.shadow != null) merged.shadow = resolved.shadow;
    if (resolved.glow != null) merged.glow = resolved.glow;
    return merged;
}
