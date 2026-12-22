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

export interface NoteTypeDatum extends TextualPointDatum {
    type: AnnotationType.Note | AnnotationType.AnchoredNote;
    background: NoteBackgroundDatum;
    marker: MarkerDatum;
}

export interface NoteDatum extends NoteTypeDatum {
    type: AnnotationType.Note;
}

export interface AnchoredNoteDatum extends NoteTypeDatum {
    type: AnnotationType.AnchoredNote;
}

function createNoteTypeDatum() {
    return { ...createTextualPointDatum(), background: {}, marker: createMarkerDatum() };
}

function getNoteDefaultColor(datum: NoteTypeDatum, colorPickerType: AnnotationOptionsColorPickerType) {
    switch (colorPickerType) {
        case 'line-color':
            return isString(datum.marker.fill) ? datum.marker.fill : undefined;
        case 'text-color':
            return datum.color;
    }
}

function getNoteDefaultOpacity(datum: NoteTypeDatum, colorPickerType: AnnotationOptionsColorPickerType) {
    switch (colorPickerType) {
        case 'line-color':
            return datum.marker.fillOpacity;
        case 'text-color':
            return undefined;
    }
}

const noteBehaviour = {
    getDefaultColor: getNoteDefaultColor,
    getDefaultOpacity: getNoteDefaultOpacity,
    // Always hoverable so the note text can be revealed.
    isHoverable: () => true,
};

export const noteDatum = defineAnnotationDatum<NoteDatum>(AnnotationType.Note, createNoteTypeDatum, noteBehaviour);

export const anchoredNoteDatum = defineAnnotationDatum<AnchoredNoteDatum>(
    AnnotationType.AnchoredNote,
    createNoteTypeDatum,
    noteBehaviour
);

export function isNoteType(datum: unknown): datum is NoteTypeDatum {
    return noteDatum.is(datum) || anchoredNoteDatum.is(datum);
}
