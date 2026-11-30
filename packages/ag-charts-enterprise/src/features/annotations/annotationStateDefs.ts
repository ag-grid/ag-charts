import type { AgAnnotation } from 'ag-charts-community';
import {
    type OptionsDefs,
    boolean,
    date,
    number,
    numericValue,
    optionsDefs,
    or,
    positiveNumber,
    string,
    textAlign,
    typeUnion,
} from 'ag-charts-core';

import {
    annotationCalloutStylesDefs,
    annotationChannelTextDefs,
    annotationCommentStylesDefs,
    annotationCrossLineAxisLabelDef,
    annotationCrossLineStyleDefs,
    annotationDisjointChannelStyleDefs,
    annotationFibonacciStylesDefs,
    annotationLineStyleDefs,
    annotationLineTextDefs,
    annotationMeasurerStylesDefs,
    annotationNoteStylesDefs,
    annotationParallelChannelStyleDefs,
    annotationQuickMeasurerStylesDefs,
    annotationSelectionAxisLabelDef,
    annotationShapeStylesDefs,
    annotationTextStylesDef,
} from './annotationOptionsDefs';

/** Defs for restored annotation state: the option types plus the datum fields `getState()` also emits. */
export function createAnnotationStateDefs(): OptionsDefs<AgAnnotation> {
    const scalar = or(numericValue, string, date);
    const value = or(
        scalar,
        optionsDefs<{ value: unknown; groupPercentage: number }>({ value: scalar, groupPercentage: number })
    );
    const point = { x: value, y: value };
    const startEnd = { start: point, end: point };

    const lineText = { ...annotationLineTextDefs, label: string };
    const channelText = { ...annotationChannelTextDefs, label: string };
    // `getState()` also emits the label's `textAlign`, which is not an option.
    const axes = { axisLabel: { ...annotationSelectionAxisLabelDef, textAlign } };
    const textual = { ...point, ...axes, text: string, padding: positiveNumber };

    const line = { ...annotationLineStyleDefs, ...startEnd, ...axes, text: lineText };
    const crossLine = {
        ...annotationCrossLineStyleDefs,
        value,
        axisLabel: { ...annotationCrossLineAxisLabelDef, textAlign },
        text: lineText,
    };
    const fibonacci = { ...annotationFibonacciStylesDefs, ...startEnd, ...axes, text: lineText, reverse: boolean };
    const measurer = { ...annotationMeasurerStylesDefs, ...startEnd, ...axes, text: lineText };
    const quickMeasurerDirection = annotationQuickMeasurerStylesDefs.up;
    const callout = { ...annotationCalloutStylesDefs, ...startEnd, ...axes, text: string, padding: positiveNumber };

    return typeUnion<AgAnnotation>(
        {
            line,
            arrow: line,
            'horizontal-line': crossLine,
            'vertical-line': crossLine,
            'parallel-channel': {
                ...annotationParallelChannelStyleDefs,
                ...startEnd,
                ...axes,
                height: numericValue,
                text: channelText,
            },
            'disjoint-channel': {
                ...annotationDisjointChannelStyleDefs,
                ...startEnd,
                ...axes,
                startHeight: numericValue,
                endHeight: numericValue,
                text: channelText,
            },
            'fibonacci-retracement': fibonacci,
            'fibonacci-retracement-trend-based': { ...fibonacci, endRetracement: point },
            text: { ...annotationTextStylesDef, ...textual },
            comment: { ...annotationCommentStylesDefs, ...textual },
            note: { ...annotationNoteStylesDefs, ...textual },
            callout,
            'arrow-up': { ...annotationShapeStylesDefs, ...point, ...axes },
            'arrow-down': { ...annotationShapeStylesDefs, ...point, ...axes },
            'date-range': { ...measurer, extendAbove: boolean, extendBelow: boolean },
            'price-range': { ...measurer, extendLeft: boolean, extendRight: boolean },
            'date-price-range': measurer,
            'quick-date-price-range': {
                ...measurer,
                up: quickMeasurerDirection,
                down: quickMeasurerDirection,
            },
        },
        'an annotation'
    );
}
