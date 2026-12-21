import { defineAnnotationDatum } from '../annotationDatum';
import { AnnotationType } from '../annotationTypes';
import {
    type TextualPointDatum,
    createTextualPointDatum,
    getTextualDefaultColor,
    getTextualDefaultOpacity,
} from '../datum/textualDatum';

export interface TextTypeDatum extends TextualPointDatum {
    type: AnnotationType.Text | AnnotationType.AnchoredText;
}

export interface TextDatum extends TextTypeDatum {
    type: AnnotationType.Text;
}

export interface AnchoredTextDatum extends TextTypeDatum {
    type: AnnotationType.AnchoredText;
}

const textBehaviour = {
    getDefaultColor: getTextualDefaultColor,
    getDefaultOpacity: getTextualDefaultOpacity,
};

export const textDatum = defineAnnotationDatum<TextDatum>(AnnotationType.Text, createTextualPointDatum, textBehaviour);

export const anchoredTextDatum = defineAnnotationDatum<AnchoredTextDatum>(
    AnnotationType.AnchoredText,
    createTextualPointDatum,
    textBehaviour
);
