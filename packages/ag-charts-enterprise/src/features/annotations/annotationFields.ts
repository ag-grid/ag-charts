import type { FontStyle, FontWeight, Formatter, TextAlign } from 'ag-charts-community';
import type { AgAnnotationAxisVisibility, AgLineDashName, Padding, PixelSize } from 'ag-charts-types';

// Field groups that datums are built from, apart from `annotationDatum` so that `annotationTypes` can use them.

export interface FillFields {
    fill?: string;
    fillOpacity?: number;
}

export interface StrokeFields {
    stroke?: string;
    strokeOpacity?: number;
    strokeWidth?: number;
}

export interface LineStyleFields {
    lineDash?: PixelSize[] | AgLineDashName;
    lineDashOffset?: number;
}

export interface FontFields {
    fontStyle?: FontStyle;
    fontWeight?: FontWeight;
    fontSize: number;
    fontFamily: string;
    lineHeight?: number;
    color?: string;
}

export interface AxisLabelFormatterParams {
    readonly value: any;
}

export interface AxisLabelDatum extends StrokeFields, LineStyleFields, FillFields, FontFields {
    enabled?: boolean;
    visible?: AgAnnotationAxisVisibility;
    cornerRadius: number;
    textAlign: TextAlign;
    formatter?: Formatter<AxisLabelFormatterParams>;
    padding?: Padding;
}

/** The axis labels at an annotation's points, which are shown according to `visible`, not `enabled`. */
export type SelectionAxisLabelDatum = Omit<AxisLabelDatum, 'enabled'>;

export type AxisShadingDatum = FillFields;

export interface SelectionAxesFields {
    axisLabel: SelectionAxisLabelDatum;
    axisShading: AxisShadingDatum;
}

/** When each kind of annotation shows its axis labels and shading, unless it sets otherwise. */
export const DEFAULT_AXIS_VISIBILITY = {
    crossLine: 'always',
    other: 'selected',
} as const satisfies Record<string, AgAnnotationAxisVisibility>;
