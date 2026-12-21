import { FONT_SIZE_RATIO, themeLineHeight } from 'ag-charts-core';
import type {
    AgAnnotationAxisLabel,
    AgAnnotationHandleStyles,
    AgAnnotationsThemeableOptions,
    AgFibonacciAnnotationStyles,
    AgMeasurerAnnotationStyles,
    AgNoteAnnotationStyles,
    AgTextAnnotationStyles,
    StrokeOptions,
    TextOptions,
    WithThemeParams,
} from 'ag-charts-types';

import {
    DEFAULT_FIBONACCI_STROKES,
    MAGNET_THEME,
    MEASURER_STATISTICS_THEME,
    QUICK_MEASURER_DIVIDER_THEME,
} from '../../features/annotations/annotationsTheme';

const stroke: WithThemeParams<StrokeOptions> = {
    stroke: { $ref: 'annotationColor' },
};

const handle: WithThemeParams<AgAnnotationHandleStyles> = {
    fill: { $ref: 'annotationHandleColor' },
};

const axisLabel: WithThemeParams<AgAnnotationAxisLabel> = {
    color: { $ref: 'chartBackgroundColor' },
    fill: { $ref: 'annotationColor' },
};

const lineText: WithThemeParams<TextOptions> = {
    color: { $ref: 'annotationColor' },
};

const font: WithThemeParams<TextOptions> = {
    color: { $ref: 'annotationTextColor' },
    fontSize: { $rem: FONT_SIZE_RATIO.LARGE },
    lineHeight: themeLineHeight('lineHeight'),
    fontFamily: { $ref: 'fontFamily' },
};

const background = { fill: { $ref: 'annotationColor' }, fillOpacity: 0.2 } as const;

// The shading of the axes matches the annotations' backgrounds, which are denser than the default.
const axes = {
    axisLabel: { color: { $ref: 'chartBackgroundColor' } },
    axisShading: { fillOpacity: background.fillOpacity },
} as const;

const fibonacci: WithThemeParams<AgFibonacciAnnotationStyles> = {
    ...stroke,
    ...axes,
    strokes: { $shallowSimple: DEFAULT_FIBONACCI_STROKES },
    rangeStroke: { $ref: 'annotationColor' },
    handle: { ...handle },
    text: { ...lineText, position: 'center' },
    label: {
        ...font,
        color: undefined,
        fontSize: { $rem: FONT_SIZE_RATIO.SMALLER },
        lineHeight: themeLineHeight('lineHeight'),
    },
};

const measurer: WithThemeParams<AgMeasurerAnnotationStyles> = {
    ...stroke,
    ...axes,
    background: { ...background },
    handle: { ...handle },
    text: { ...lineText },
    statistics: { ...MEASURER_STATISTICS_THEME },
};

const textAnnotation: WithThemeParams<AgTextAnnotationStyles> = {
    ...font,
    ...axes,
    handle: { ...handle },
};

const noteAnnotation: WithThemeParams<AgNoteAnnotationStyles> = {
    ...font,
    ...axes,
    color: { $ref: 'annotationTextboxTextColor' },
    fill: { $ref: 'annotationColor' },
    stroke: { $ref: 'chartBackgroundColor' },
    strokeWidth: 1,
    strokeOpacity: 1,
    handle: { ...handle },
    background: {
        fill: { $ref: 'annotationTextboxBackgroundColor' },
        stroke: { $ref: 'annotationTextboxBorderColor' },
        strokeWidth: 1,
    },
};

export const annotationsTheme: WithThemeParams<AgAnnotationsThemeableOptions> = {
    // Lines
    line: {
        ...stroke,
        ...axes,
        handle: { ...handle },
        text: { ...lineText },
    },
    'horizontal-line': {
        ...stroke,
        handle: { ...handle },
        axisLabel: { ...axisLabel },
        text: { ...lineText },
    },
    'vertical-line': {
        ...stroke,
        handle: { ...handle },
        axisLabel: { ...axisLabel },
        text: { ...lineText },
    },

    // Channels
    'disjoint-channel': {
        ...stroke,
        ...axes,
        background: { ...background },
        handle: { ...handle },
        text: { ...lineText },
    },
    'parallel-channel': {
        ...stroke,
        ...axes,
        background: { ...background },
        handle: { ...handle },
        text: { ...lineText },
    },

    // Fibonnaccis
    'fibonacci-retracement': { ...fibonacci },

    'fibonacci-retracement-trend-based': { ...fibonacci },

    // Texts
    callout: {
        ...stroke,
        ...axes,
        ...font,
        color: { $ref: 'textColor' },
        handle: { ...handle },
        fill: { $ref: 'annotationColor' },
        fillOpacity: 0.2,
    },
    comment: {
        ...font,
        ...axes,
        color: { $ref: 'chartBackgroundColor' },
        fontWeight: 700,
        handle: { ...handle },
        fill: { $ref: 'annotationColor' },
    },
    note: { ...noteAnnotation },
    text: { ...textAnnotation },
    'anchored-text': { ...textAnnotation },
    'anchored-note': { ...noteAnnotation },

    // Shapes
    arrow: {
        ...stroke,
        ...axes,
        handle: { ...handle },
        text: { ...lineText },
    },
    'arrow-up': {
        ...axes,
        fill: { $palette: 'up.fill' },
        handle: { ...handle, stroke: { $ref: 'annotationColor' } },
    },
    'arrow-down': {
        ...axes,
        fill: { $palette: 'down.fill' },
        handle: { ...handle, stroke: { $ref: 'annotationColor' } },
    },

    // Measurers
    'date-range': {
        ...measurer,
    },
    'price-range': {
        ...measurer,
    },
    'date-price-range': {
        ...measurer,
    },
    'quick-date-price-range': {
        ...axes,
        up: {
            ...stroke,
            fill: { $ref: 'annotationColor' },
            fillOpacity: 0.2,
            handle: { ...handle },
            statistics: {
                ...MEASURER_STATISTICS_THEME,
                color: { $ref: 'chartBackgroundColor' },
                fill: { $ref: 'annotationColor' },
                strokeWidth: 0,
                divider: { ...QUICK_MEASURER_DIVIDER_THEME },
            },
        },
        down: {
            ...stroke,
            stroke: '#e35c5c',
            fill: '#e35c5c',
            fillOpacity: 0.2,
            handle: {
                ...handle,
                stroke: '#e35c5c',
            },
            statistics: {
                ...MEASURER_STATISTICS_THEME,
                color: { $ref: 'chartBackgroundColor' },
                fill: '#e35c5c',
                strokeWidth: 0,
                divider: { ...QUICK_MEASURER_DIVIDER_THEME },
            },
        },
    },
    axesButtons: {
        enabled: true,
    },
    magnet: { ...MAGNET_THEME },
};
