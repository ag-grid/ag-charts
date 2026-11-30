import type { Formatter, TextAlign } from 'ag-charts-community';
import { FONT_SIZE, generateUUID, isObject } from 'ag-charts-core';

import type {
    AxisLabelDatum,
    AxisLabelFormatterParams,
    FillFields,
    FontFields,
    LineStyleFields,
    SelectionAxesFields,
    StrokeFields,
} from './annotationFields';
import type {
    AnnotationOptionsColorPickerType,
    AnnotationType,
    ChannelTextPosition,
    DataPoint,
    LineTextAlignment,
    LineTextPosition,
} from './annotationTypes';

export type {
    AxisLabelDatum,
    AxisLabelFormatterParams,
    AxisShadingDatum,
    FillFields,
    FontFields,
    LineStyleFields,
    SelectionAxesFields,
    SelectionAxisLabelDatum,
    StrokeFields,
} from './annotationFields';

/****************
 * Field groups *
 ****************/

export interface LabelFields {
    padding?: number;
    textAlign: TextAlign;
    formatter?: Formatter<AxisLabelFormatterParams>;
}

export interface ExtendableFields {
    extendStart?: boolean;
    extendEnd?: boolean;
}

/*****************
 * Nested datums *
 *****************/

export interface HandleDatum extends StrokeFields, LineStyleFields, FillFields {}

export interface BackgroundDatum extends FillFields {}

export interface ChannelMiddleDatum extends StrokeFields, LineStyleFields {
    visible?: boolean;
}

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

export interface StartEndFields extends SelectionAxesFields {
    start: DataPoint;
    end: DataPoint;
    handle: HandleDatum;
}

export interface PointFields extends SelectionAxesFields {
    x?: DataPoint['x'];
    y?: DataPoint['y'];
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

export const DEFAULT_ANNOTATION_FONT_FAMILY =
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

export function createChannelMiddleDatum(): ChannelMiddleDatum {
    return {};
}

export function createAxisLabelDatum(): AxisLabelDatum {
    return { ...createFontFields(), cornerRadius: 2, textAlign: 'center' };
}

export function createSelectionAxesFields(): SelectionAxesFields {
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

export function createStartEndFields(): StartEndFields {
    return { start: {}, end: {}, handle: createHandleDatum(), ...createSelectionAxesFields() };
}

export function createPointFields(): PointFields {
    return { handle: createHandleDatum(), ...createSelectionAxesFields() };
}
