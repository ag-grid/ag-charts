import type { AgAnnotation } from 'ag-charts-community';
import {
    type OptionsDefs,
    and,
    attachDescription,
    boolean,
    constant,
    date,
    isObject,
    number,
    numericValue,
    optionsDefs,
    or,
    positiveNumber,
    ratio,
    required,
    string,
    textAlign,
    tooltipRendererResultDefs,
    typeUnion,
    undocumentedDefs,
} from 'ag-charts-core';

import {
    annotationCalloutStylesDefs,
    annotationChannelTextDefs,
    annotationCommentStylesDefs,
    annotationCrossLineAxisLabelDef,
    annotationCrossLineStyleDefs,
    annotationDisjointChannelStyleDefs,
    annotationEventMarkerStylesDefs,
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
        optionsDefs<{ value: unknown; groupPercentage: number }>({ value: required(scalar), groupPercentage: number })
    );
    const position = attachDescription(
        // `or` reports a failure by this description, where `and` alone would report "an object" for a value.
        or(
            and(
                optionsDefs<{ ratio: number; offset: number }>({ ratio, offset: number }),
                (v) => isObject(v) && (v.ratio != null || v.offset != null)
            )
        ),
        'a `{ ratio, offset }` position'
    );
    const coordinate = or(value, position);
    const point = { x: coordinate, y: coordinate };
    const startEnd = { start: point, end: point };
    const valuePoint = { x: value, y: value };
    const valueStartEnd = { start: valuePoint, end: valuePoint };

    const lineText = { ...annotationLineTextDefs, label: string };
    const channelText = { ...annotationChannelTextDefs, label: string };
    // `getState()` also emits the label's `textAlign`, which is not an option.
    const axes = { axisLabel: { ...annotationSelectionAxisLabelDef, textAlign } };
    const textual = { ...point, ...axes, text: string, padding: positiveNumber };
    const anchoredTextual = { ...textual, x: position, y: position };

    const line = { ...annotationLineStyleDefs, ...startEnd, ...axes, text: lineText };
    const crossLine = {
        ...annotationCrossLineStyleDefs,
        value: coordinate,
        axisLabel: { ...annotationCrossLineAxisLabelDef, textAlign },
        text: lineText,
    };
    const fibonacci = { ...annotationFibonacciStylesDefs, ...valueStartEnd, ...axes, text: lineText, reverse: boolean };
    const measurer = { ...annotationMeasurerStylesDefs, ...valueStartEnd, ...axes, text: lineText };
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
                ...valueStartEnd,
                ...axes,
                height: numericValue,
                text: channelText,
            },
            'disjoint-channel': {
                ...annotationDisjointChannelStyleDefs,
                ...valueStartEnd,
                ...axes,
                startHeight: numericValue,
                endHeight: numericValue,
                text: channelText,
            },
            'fibonacci-retracement': fibonacci,
            'fibonacci-retracement-trend-based': { ...fibonacci, endRetracement: valuePoint },
            text: { ...annotationTextStylesDef, ...textual },
            comment: { ...annotationCommentStylesDefs, ...textual },
            note: { ...annotationNoteStylesDefs, ...textual },
            'anchored-text': { ...annotationTextStylesDef, ...anchoredTextual },
            'anchored-note': { ...annotationNoteStylesDefs, ...anchoredTextual },
            callout,
            'arrow-up': { ...annotationShapeStylesDefs, ...point, ...axes },
            'arrow-down': { ...annotationShapeStylesDefs, ...point, ...axes },
            'event-marker': {
                ...annotationEventMarkerStylesDefs,
                x: required(value),
                y: position,
                tooltip: or(string, optionsDefs(tooltipRendererResultDefs, 'a tooltip object')),
                // `getState()` emits it, but an event marker is always read-only.
                ...undocumentedDefs({ readOnly: constant(true) }),
            },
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
