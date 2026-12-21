import {
    type InternalAgGradientColor,
    type LinearScale,
    type NormalisedGaugeColorStop,
    type NormalisedGaugeSeriesStyle,
    getColorStops,
    toNumberOrUndefined,
} from 'ag-charts-core';
import type { AgGaugeFillMode } from 'ag-charts-types';

type GaugeStyle = Required<NormalisedGaugeSeriesStyle>;

interface GaugeScaleStyleOptions extends Omit<GaugeStyle, 'fill'> {
    fill?: GaugeStyle['fill'];
    fills?: NormalisedGaugeColorStop[];
    defaultFill: string;
}

export function gaugeColorStops(
    fills: NormalisedGaugeColorStop[] | undefined,
    fillMode: AgGaugeFillMode,
    defaultColorRange: string[],
    scale: LinearScale
) {
    // Colour-stop positions are fractional thresholds, so Number is exact enough here.
    const stops = fills?.map(({ color, stop }) => ({ color, stop: toNumberOrUndefined(stop) })) ?? [];
    return getColorStops(stops, defaultColorRange, scale.domain.map(Number), fillMode);
}

export function gaugeStyle(options: Omit<GaugeStyle, 'fill'>, fill: GaugeStyle['fill']): GaugeStyle {
    const { fillOpacity, stroke, strokeWidth, strokeOpacity, lineDash, lineDashOffset } = options;
    return { fill, fillOpacity, stroke, strokeWidth, strokeOpacity, lineDash, lineDashOffset };
}

export function gaugeScaleStyle(
    scaleOptions: GaugeScaleStyleOptions,
    barEnabled: boolean,
    createGradient: () => InternalAgGradientColor
): GaugeStyle {
    const { fill, fills, defaultFill } = scaleOptions;
    const plainFill = barEnabled && (fills == null || fills.length === 0) ? defaultFill : undefined;
    return gaugeStyle(scaleOptions, fill ?? plainFill ?? createGradient());
}
