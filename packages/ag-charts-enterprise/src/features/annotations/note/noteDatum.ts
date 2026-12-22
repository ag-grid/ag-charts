import { isString } from 'ag-charts-core';

import {
    type FillFields,
    type MarkerDatum,
    type StrokeFields,
    createMarkerDatum,
    defineAnnotationDatum,
} from '../annotationDatum';
import { type AnnotationOptionsColorPickerType, AnnotationType } from '../annotationTypes';
import { type TextualPointDatum, createTextualPointDatum } from '../datum/textualDatum';

interface NoteBackgroundDatum extends FillFields, StrokeFields {}

export interface NoteDatum extends TextualPointDatum {
    type: AnnotationType.Note;
    background: NoteBackgroundDatum;
    marker: MarkerDatum;
}

function getNoteDefaultColor(datum: NoteDatum, colorPickerType: AnnotationOptionsColorPickerType) {
    switch (colorPickerType) {
        case 'line-color':
            return isString(datum.marker.fill) ? datum.marker.fill : undefined;
        case 'text-color':
            return datum.color;
    }
}

function getNoteDefaultOpacity(datum: NoteDatum, colorPickerType: AnnotationOptionsColorPickerType) {
    switch (colorPickerType) {
        case 'line-color':
            return datum.marker.fillOpacity;
        case 'text-color':
            return undefined;
    }
}

export const noteDatum = defineAnnotationDatum<NoteDatum>(
    AnnotationType.Note,
    () => ({ ...createTextualPointDatum(), background: {}, marker: createMarkerDatum() }),
    {
        getDefaultColor: getNoteDefaultColor,
        getDefaultOpacity: getNoteDefaultOpacity,
        // Always hoverable so the note text can be revealed.
        isHoverable: () => true,
    }
);
