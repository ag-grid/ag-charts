import { FONT_SIZE_RATIO, themeLineHeight } from 'ag-charts-core';
import type {
    AgAnnotationAxisLabel,
    AgAnnotationHandleStyles,
    AgAnnotationsThemeableOptions,
    AgFibonacciAnnotationStyles,
    AgMeasurerAnnotationStyles,
    StrokeOptions,
    TextOptions,
    WithThemeParams,
} from 'ag-charts-types';

import {
    MAGNET_THEME,
    MEASURER_STATISTICS_THEME,
    NOTE_MARKER_THEME,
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

const background = {
    fill: { $ref: 'annotationColor' },
    fillOpacity: { $ref: 'financialAnnotationShadingOpacity' },
} as const;

// The shading of the axes matches the annotations' backgrounds, which are denser than the default.
const axes = {
    axisLabel: { color: { $ref: 'chartBackgroundColor' } },
    axisShading: { fillOpacity: background.fillOpacity },
} as const;

const fibonacci: WithThemeParams<AgFibonacciAnnotationStyles> = {
    ...stroke,
    ...axes,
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
        fillOpacity: { $ref: 'financialAnnotationShadingOpacity' },
    },
    comment: {
        ...font,
        ...axes,
        color: { $ref: 'chartBackgroundColor' },
        fontWeight: 700,
        handle: { ...handle },
        fill: { $ref: 'annotationColor' },
    },
    note: {
        ...font,
        ...axes,
        color: { $ref: 'annotationTextboxTextColor' },
        marker: NOTE_MARKER_THEME,
        handle: { ...handle },
        background: {
            fill: { $ref: 'annotationTextboxBackgroundColor' },
            stroke: { $ref: 'annotationTextboxBorderColor' },
            strokeWidth: 1,
        },
    },
    text: {
        ...font,
        ...axes,
        handle: { ...handle },
    },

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
    'quick-date-price-range': { ...axes, up: { ...stroke } },
    axesButtons: {
        enabled: true,
    },
    magnet: { ...MAGNET_THEME },
};
