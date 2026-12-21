import type {
    AnnotationDatum,
    ChannelDatumType,
    EphemeralDatumType,
    LineDatumType,
    MeasurerDatumType,
    SettingsDialogDatumType,
    ShapeDatumType,
    TextualDatumType,
} from '../annotationsSuperTypes';
import { type CalloutDatum, calloutDatum } from '../callout/calloutDatum';
import { type CommentDatum, commentDatum } from '../comment/commentDatum';
import type { CrossLineDatum } from '../cross-line/crossLineDatum';
import type { EventMarkerDatum } from '../event-marker/eventMarkerDatum';
import { quickDatePriceRangeDatum } from '../measurer/measurerDatum';
import { type NoteTypeDatum, isNoteType } from '../note/noteDatum';
import { type TextTypeDatum, anchoredTextDatum, textDatum } from '../text/textDatum';
import {
    isChannelType,
    isCrossLineType,
    isEventMarkerType,
    isLineType,
    isMeasurerType,
    isShapeType,
    isTextType,
} from './types';

type StyledLineDatumType = Exclude<LineDatumType | ChannelDatumType | MeasurerDatumType, EphemeralDatumType>;

export function hasFontSize(datum?: AnnotationDatum): datum is Exclude<TextualDatumType, NoteTypeDatum> {
    return isTextType(datum) && !isNoteType(datum);
}

export function hasLineStyle(datum?: AnnotationDatum): datum is StyledLineDatumType {
    return isLineType(datum) || isChannelType(datum) || (isMeasurerType(datum) && !quickDatePriceRangeDatum.is(datum));
}

export function hasLineColor(datum?: AnnotationDatum) {
    return (
        isLineType(datum) ||
        isChannelType(datum) ||
        isMeasurerType(datum) ||
        calloutDatum.is(datum) ||
        isNoteType(datum)
    );
}

export function hasIconColor(datum?: AnnotationDatum): datum is NoteTypeDatum {
    return isNoteType(datum);
}

export function hasFillColor(datum?: AnnotationDatum) {
    return (
        isChannelType(datum) ||
        isMeasurerType(datum) ||
        calloutDatum.is(datum) ||
        commentDatum.is(datum) ||
        isShapeType(datum)
    );
}

export function hasFillField(datum: AnnotationDatum): datum is ShapeDatumType | CommentDatum | CalloutDatum {
    return isShapeType(datum) || commentDatum.is(datum) || calloutDatum.is(datum);
}

export function hasBackground(datum: AnnotationDatum): datum is ChannelDatumType | MeasurerDatumType {
    return isChannelType(datum) || isMeasurerType(datum);
}

export function hasStroke(
    datum: AnnotationDatum
): datum is Exclude<AnnotationDatum, ShapeDatumType | TextTypeDatum | EventMarkerDatum> {
    return !isShapeType(datum) && !isEventMarkerType(datum) && !textDatum.is(datum) && !anchoredTextDatum.is(datum);
}

export function hasExtendable(
    datum: AnnotationDatum
): datum is Exclude<LineDatumType, CrossLineDatum> | ChannelDatumType {
    return (isLineType(datum) && !isCrossLineType(datum)) || isChannelType(datum);
}

export function hasTextColor(datum?: AnnotationDatum) {
    return isTextType(datum) && !isNoteType(datum);
}

export function hasLineText(datum?: AnnotationDatum): datum is StyledLineDatumType {
    return hasLineStyle(datum);
}

/** Whether the options toolbar offers the settings dialog for the annotation, which text and arrow marker annotations have too. */
export function hasSettings(datum?: AnnotationDatum): datum is SettingsDialogDatumType {
    return hasLineText(datum) || isTextType(datum) || isShapeType(datum);
}
