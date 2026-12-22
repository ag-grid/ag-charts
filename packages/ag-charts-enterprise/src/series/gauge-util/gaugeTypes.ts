import type { AgMarkerShape, _ModuleSupport } from 'ag-charts-community';
import type { NormalisedGaugeSeriesStyle, Point } from 'ag-charts-core';
import type {
    AgChartLabelCollisionOptions,
    AgNumericValue,
    FontStyle,
    FontWeight,
    PaddingOptions,
} from 'ag-charts-types';

import type { GaugeTargetDatumLabel } from './labelPlacement';

export enum NodeDataType {
    Node,
    Target,
}

export interface GaugeNodeDatum extends _ModuleSupport.SeriesNodeDatum {
    type: NodeDataType.Node;
    readonly itemId: 'value' | 'scale' | `value-${number}` | `scale-${number}`;
    style: NormalisedGaugeSeriesStyle;
}

export interface GaugeTargetDatum extends _ModuleSupport.SeriesNodeDatum {
    type: NodeDataType.Target;
    readonly itemId: `target-${number}`;
    /** Centre of the marker, which its label is offset from. */
    midPoint: Readonly<Point>;
    value: AgNumericValue;
    text: string | undefined;
    shape: AgMarkerShape | 'line';
    size: number;
    rotation: number;
    label: GaugeTargetDatumLabel;
    style: NormalisedGaugeSeriesStyle;
}

export interface GaugeLabelFont {
    fill: string | undefined;
    fontStyle: FontStyle | undefined;
    fontWeight: FontWeight | undefined;
    fontSize: number;
    minimumFontSize: number | undefined;
    fontFamily: string;
    lineHeight: number | undefined;
    truncate: boolean;
    collision: AgChartLabelCollisionOptions | undefined;
}

export interface GaugeLabelDatum extends GaugeLabelFont {
    value: AgNumericValue;
    boxExtent: Required<PaddingOptions>;
}
