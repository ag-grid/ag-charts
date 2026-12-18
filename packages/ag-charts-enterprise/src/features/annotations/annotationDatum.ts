import type { FontStyle, FontWeight, Formatter, TextAlign } from 'ag-charts-community';
import { FONT_SIZE, type ShapeColor, generateUUID, isObject } from 'ag-charts-core';
import type {
    AgAnnotationAxisVisibility,
    AgAnnotationMarkerShape,
    AgLineDashName,
    Padding,
    PixelSize,
} from 'ag-charts-types';

import type {
    AnnotationOptionsColorPickerType,
    AnnotationType,
    ChannelTextPosition,
    DataPoint,
    LineTextAlignment,
    LineTextPosition,
    ValueDataPoint,
} from './annotationTypes';

/****************
 * Field groups *
 ****************/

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

export interface LabelFields {
    padding?: number;
    textAlign: TextAlign;
    formatter?: Formatter<AxisLabelFormatterParams>;
}

export interface ExtendableFields {
    extendStart?: boolean;
    extendEnd?: boolean;
}

interface AxisLabelFormatterParams {
    readonly value: any;
}

/*****************
 * Nested datums *
 *****************/

export interface HandleDatum extends StrokeFields, LineStyleFields, FillFields {}

export interface BackgroundDatum extends FillFields {}

export interface MarkerLabelDatum extends Partial<FontFields> {
    text?: string;
}

export interface MarkerDatum extends StrokeFields, LineStyleFields {
    shape?: AgAnnotationMarkerShape;
    size?: number;
    fill?: ShapeColor;
    fillOpacity?: number;
    label: MarkerLabelDatum;
}

export interface ChannelMiddleDatum extends StrokeFields, LineStyleFields {
    visible?: boolean;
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

export interface SelectionAxesFields {
    axisLabel: SelectionAxisLabelDatum;
    axisShading: FillFields;
}

/** When each kind of annotation shows its axis labels and shading, unless it sets otherwise. */
export const DEFAULT_AXIS_VISIBILITY = {
    crossLine: 'always',
    other: 'selected',
} as const satisfies Record<string, AgAnnotationAxisVisibility>;

export interface LineTextDatum extends FontFields {
    label: string;
    position?: LineTextPosition;
    alignment?: LineTextAlignment;
}

export interface ChannelTextDatum extends FontFields {
    label: string;
    position?: ChannelTextPosition;
    alignment?: LineTextAlignment;
}

export type LabelTextDatum = FontFields;

/***************
 * Base datums *
 ***************/

export interface AnnotationDatumBase {
    // A uuid is required, over the usual incrementing index, as annotations can be restored from external databases
    id: string;
    type: AnnotationType;
    visible?: boolean;
    locked?: boolean;
    readOnly?: boolean;
}

export interface StartEndFields<P extends DataPoint = DataPoint> extends SelectionAxesFields {
    start: P;
    end: P;
    handle: HandleDatum;
}

export interface PointFields extends SelectionAxesFields, Pick<DataPoint, 'x' | 'y'> {
    handle: HandleDatum;
}

/**
 * Per-type behaviour of a plain-object annotation datum, referenced from the annotation's config.
 */
export interface AnnotationDatumType<Datum extends AnnotationDatumBase> {
    create(): Datum;
    is(value: unknown): value is Datum;
    getDefaultColor(datum: Datum, colorPickerType: AnnotationOptionsColorPickerType): string | undefined;
    getDefaultOpacity(datum: Datum, colorPickerType: AnnotationOptionsColorPickerType): number | undefined;
    isHoverable?(datum: Datum): boolean;
}

/** Build a datum type from its `type` tag, a factory for the remaining fields and its colour behaviour. */
export function defineAnnotationDatum<Datum extends AnnotationDatumBase>(
    type: Datum['type'],
    createFields: () => Omit<Datum, 'type'>,
    behaviour: Omit<AnnotationDatumType<Datum>, 'create' | 'is'>
): AnnotationDatumType<Datum> {
    return {
        create: () => ({ ...createFields(), type }) as Datum,
        is: (value): value is Datum => isObject(value) && value.type === type,
        ...behaviour,
    };
}

/*************
 * Factories *
 *************/

const DEFAULT_ANNOTATION_FONT_FAMILY =
    '"IBM Plex Sans", -apple-system, "system-ui", "Segoe UI", Roboto, Oxygen-Sans, Ubuntu, Cantarell, "Helvetica Neue", sans-serif';

export function createFontFields(): FontFields {
    return { fontSize: FONT_SIZE.SMALL, fontFamily: DEFAULT_ANNOTATION_FONT_FAMILY };
}

export function createLabelFields(): LabelFields {
    return { textAlign: 'center' };
}

export function createHandleDatum(): HandleDatum {
    return {};
}

export function createBackgroundDatum(): BackgroundDatum {
    return {};
}

export function createMarkerDatum(): MarkerDatum {
    return { label: {} };
}

export function createChannelMiddleDatum(): ChannelMiddleDatum {
    return {};
}

export function createAxisLabelDatum(): AxisLabelDatum {
    return { ...createFontFields(), cornerRadius: 2, textAlign: 'center' };
}

function createSelectionAxesFields(): SelectionAxesFields {
    return { axisLabel: createAxisLabelDatum(), axisShading: {} };
}

export function createLineTextDatum(): LineTextDatum {
    return { ...createFontFields(), label: '', position: 'top', alignment: 'left' };
}

export function createChannelTextDatum(): ChannelTextDatum {
    return { ...createFontFields(), label: '' };
}

export function createLabelTextDatum(): LabelTextDatum {
    return createFontFields();
}

export function createAnnotationDatumBase(): Omit<AnnotationDatumBase, 'type'> {
    return { id: generateUUID() };
}

export function createStartEndFields(): StartEndFields<ValueDataPoint> {
    return { start: {}, end: {}, handle: createHandleDatum(), ...createSelectionAxesFields() };
}

export function createPointFields(): PointFields {
    return { handle: createHandleDatum(), ...createSelectionAxesFields() };
}
