import type { NormalisedRadialGaugeLabelOptions, TextBoxingProperties } from 'ag-charts-core';

import type { GaugeLabelDatum, GaugeNodeDatum, GaugeTargetDatum } from '../gauge-util/gaugeTypes';

export enum LabelType {
    Primary = 'primary',
    Secondary = 'secondary',
}

export interface RadialGaugeNodeDatum extends GaugeNodeDatum {
    centerX: number;
    centerY: number;
    innerRadius: number;
    outerRadius: number;
    startAngle: number;
    endAngle: number;
    clipStartAngle: number | undefined;
    clipEndAngle: number | undefined;
    startCornerRadius: number;
    endCornerRadius: number;
}

export interface RadialGaugeTargetDatum extends GaugeTargetDatum {
    centerX: number;
    centerY: number;
    radius: number;
    angle: number;
}

export interface RadialGaugeLabelDatum extends GaugeLabelDatum {
    label: LabelType;
    centerX: number;
    centerY: number;
    text: string | undefined;
    maxWidth?: number;
    maxHeight?: number;
    formatter: NormalisedRadialGaugeLabelOptions['formatter'];
    box: TextBoxingProperties;
}
