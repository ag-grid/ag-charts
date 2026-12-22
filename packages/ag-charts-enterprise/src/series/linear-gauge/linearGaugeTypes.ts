import type { _ModuleSupport } from 'ag-charts-community';
import type {
    NormalisedChartLabelStyleOptions,
    NormalisedLinearGaugeLabelOptions,
    NormalisedTextOrSegments,
} from 'ag-charts-core';
import type { AgLinearGaugeLabelPlacement, TextWrap } from 'ag-charts-types';

import type { GaugeLabelDatum, GaugeNodeDatum, GaugeTargetDatum } from '../gauge-util/gaugeTypes';

export interface LinearGaugeNodeDatum extends GaugeNodeDatum {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    clipX0: number | undefined;
    clipY0: number | undefined;
    clipX1: number | undefined;
    clipY1: number | undefined;
    topLeftCornerRadius: number;
    topRightCornerRadius: number;
    bottomRightCornerRadius: number;
    bottomLeftCornerRadius: number;
    horizontalInset: number;
    verticalInset: number;
}

export interface LinearGaugeTargetDatum extends GaugeTargetDatum {
    x: number;
    y: number;
}

export interface LinearGaugeLabelDatum extends _ModuleSupport.SeriesNodeDatum, GaugeLabelDatum {
    placements: AgLinearGaugeLabelPlacement[];
    spacing: number;
    maxWidth: number | undefined;
    maxHeight: number | undefined;
    insideStyle: NormalisedChartLabelStyleOptions;
    outsideStyle: NormalisedChartLabelStyleOptions;
    text: NormalisedTextOrSegments | undefined;
    wrapping: TextWrap;
    formatter: NormalisedLinearGaugeLabelOptions['formatter'];
}
