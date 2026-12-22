import {
    type AgAnnotationAxes,
    type AgAnnotationAxisLabelStyles,
    type AgAnnotationAxisVisibility,
    type AgAnnotationHandleStyles,
    type AgAnnotationMagnet,
    type AgAnnotationMarker,
    type AgAnnotationOptionsToolbar,
    type AgAnnotationsThemeableOptions,
    type AgAnnotationsToolbar,
    type AgChannelAnnotationTextStyles,
    type AgCrossLineAxisLabel,
    type AgFibonacciAnnotationStyles,
    type AgLineAnnotationTextStyles,
    type AgMeasurerAnnotationStatistics,
    type AgMeasurerAnnotationStyles,
    type AgNoteAnnotationStyles,
    type AgTextAnnotationStyles,
    type StrokeOptions,
    type TextOptions,
    type WithThemeParams,
} from 'ag-charts-community';
import { FONT_SIZE_RATIO, themeLineHeight } from 'ag-charts-core';

import { DEFAULT_AXIS_VISIBILITY } from './annotationDatum';
import { DEFAULT_MAGNET } from './utils/magnet';

export const DEFAULT_FIBONACCI_STROKES = [
    '#797b86',
    '#e24c4a',
    '#f49d2d',
    '#65ab58',
    '#409682',
    '#4db9d2',
    '#5090dc',
    '#3068f9',
    '#e24c4a',
    '#913aac',
    '#d93e64',
];

const stroke: WithThemeParams<StrokeOptions> = {
    stroke: { $ref: 'foregroundColor' },
    strokeOpacity: 1,
    strokeWidth: 2,
};

const handle: WithThemeParams<AgAnnotationHandleStyles> = {
    fill: { $ref: 'annotationHandleColor' },
    strokeOpacity: 1,
    strokeWidth: 2,
};

const font: WithThemeParams<TextOptions> = {
    color: { $ref: 'chartBackgroundColor' },
    fontSize: { $rem: FONT_SIZE_RATIO.LARGE },
    lineHeight: themeLineHeight('lineHeight'),
    fontFamily: { $ref: 'fontFamily' },
};

const axisLabelStyles: WithThemeParams<AgAnnotationAxisLabelStyles> = {
    ...font,
    fill: { $ref: 'foregroundColor' },
    fontSize: { $ref: 'fontSize' },
    lineHeight: themeLineHeight('lineHeight'),
};

// Defers to the top-level `visible`, and falls back to the default of the annotation type.
const axisVisible = (fallback: AgAnnotationAxisVisibility) => ({
    $path: ['/annotations/axisLabel/visible', fallback] as [string, AgAnnotationAxisVisibility],
});

const axisLabel: WithThemeParams<AgCrossLineAxisLabel> = {
    ...axisLabelStyles,
    enabled: true,
    visible: axisVisible(DEFAULT_AXIS_VISIBILITY.crossLine),
};

const background = { fill: { $ref: 'foregroundColor' }, fillOpacity: 0.075 } as const;

// The labels and shading use the annotation colour, not the colours that a user picks for an annotation.
const axes: WithThemeParams<AgAnnotationAxes> = {
    axisLabel: {
        ...axisLabelStyles,
        fill: { $ref: 'annotationColor' },
        visible: axisVisible(DEFAULT_AXIS_VISIBILITY.other),
    },
    axisShading: { fill: { $ref: 'annotationColor' }, fillOpacity: background.fillOpacity },
};

const text = {
    ...font,
    textAlign: 'start',
};

const lineText: WithThemeParams<AgLineAnnotationTextStyles> = {
    ...font,
    position: 'top',
    alignment: 'center',
    color: { $ref: 'textColor' },
};

const channelText: WithThemeParams<AgChannelAnnotationTextStyles> = {
    ...font,
    position: 'top',
    alignment: 'center',
    color: { $ref: 'textColor' },
};

export const MEASURER_STATISTICS_THEME: WithThemeParams<AgMeasurerAnnotationStatistics> = {
    ...font,
    fontSize: { $ref: 'fontSize' },
    lineHeight: themeLineHeight('lineHeight'),
    color: { $ref: 'annotationTextboxTextColor' },
    fill: { $ref: 'annotationTextboxBackgroundColor' },
    stroke: { $ref: 'annotationTextboxBorderColor' },
    strokeWidth: 1,
    cornerRadius: { $ref: 'annotationTextboxBorderRadius' },
    divider: {
        stroke: { $ref: 'annotationDividerColor' },
        strokeWidth: 1,
        strokeOpacity: 0.5,
    },
};

export const QUICK_MEASURER_DIVIDER_THEME: WithThemeParams<StrokeOptions> = {
    stroke: { $ref: 'chartBackgroundColor' },
    strokeWidth: 1,
    strokeOpacity: 0.5,
};

const fibonacci: WithThemeParams<AgFibonacciAnnotationStyles> = {
    ...stroke,
    ...axes,
    strokes: { $shallowSimple: DEFAULT_FIBONACCI_STROKES },
    rangeStroke: { $ref: 'foregroundColor' },
    fillOpacity: 0.15,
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
    ...axes,
    ...text,
    color: { $ref: 'textColor' },
    handle: { ...handle },
};

export const NOTE_MARKER_THEME: WithThemeParams<AgAnnotationMarker> = {
    shape: 'note',
    size: 22,
    fill: { $ref: 'annotationColor' },
    stroke: { $ref: 'chartBackgroundColor' },
    strokeWidth: 1,
    strokeOpacity: 1,
    label: {
        fontSize: { $rem: FONT_SIZE_RATIO.SMALL },
        fontWeight: 'bold',
        fontFamily: { $ref: 'fontFamily' },
    },
};

const EVENT_MARKER_THEME: WithThemeParams<AgAnnotationMarker> = {
    ...NOTE_MARKER_THEME,
    shape: 'circle',
    size: 20,
};

const noteAnnotation: WithThemeParams<AgNoteAnnotationStyles> = {
    ...axes,
    ...text,
    color: { $ref: 'annotationTextboxTextColor' },
    marker: NOTE_MARKER_THEME,
    handle: { ...handle },
    background: {
        fill: { $ref: 'annotationTextboxBackgroundColor' },
        stroke: { $ref: 'annotationTextboxBorderColor' },
        strokeWidth: 1,
    },
};

const toolbar: WithThemeParams<AgAnnotationsToolbar> = {
    buttons: {
        $shallowSimple: [
            {
                icon: 'text-annotation',
                tooltip: 'toolbarAnnotationsTextAnnotations',
                value: 'text-menu',
            },
            {
                icon: 'trend-line-drawing',
                tooltip: 'toolbarAnnotationsLineAnnotations',
                value: 'line-menu',
            },
            {
                icon: 'arrow-drawing',
                tooltip: 'toolbarAnnotationsShapeAnnotations',
                value: 'shape-menu',
            },
            {
                icon: 'delete',
                tooltip: 'toolbarAnnotationsClearAll',
                value: 'clear',
            },
        ],
    },
    padding: { $ref: 'chartPadding' },
};

const optionsToolbar: WithThemeParams<AgAnnotationOptionsToolbar> = {
    buttons: {
        $shallowSimple: [
            {
                icon: 'text-annotation',
                tooltip: 'toolbarAnnotationsTextColor',
                value: 'text-color',
            },
            {
                icon: 'line-color',
                tooltip: 'toolbarAnnotationsLineColor',
                value: 'line-color',
            },
            {
                icon: 'fill-color',
                tooltip: 'toolbarAnnotationsFillColor',
                value: 'fill-color',
            },
            {
                tooltip: 'toolbarAnnotationsTextSize',
                value: 'text-size',
            },
            {
                tooltip: 'toolbarAnnotationsLineStrokeWidth',
                value: 'line-stroke-width',
            },
            {
                icon: 'line-style-solid',
                tooltip: 'toolbarAnnotationsLineStyle',
                value: 'line-style-type',
            },
            {
                icon: 'settings',
                tooltip: 'toolbarAnnotationsSettings',
                value: 'settings',
            },
            {
                type: 'switch',
                icon: 'unlocked',
                tooltip: 'toolbarAnnotationsLock',
                ariaLabel: 'toolbarAnnotationsLock',
                checkedOverrides: {
                    icon: 'locked',
                    tooltip: 'toolbarAnnotationsUnlock',
                },
                value: 'lock',
            },
            {
                icon: 'delete',
                tooltip: 'toolbarAnnotationsDelete',
                value: 'delete',
            },
        ],
    },
};

/** The magnet defaults, which a preset with its own annotations theme repeats, so that they are themeable there too. */
export const MAGNET_THEME: WithThemeParams<AgAnnotationMagnet> = DEFAULT_MAGNET;

export const annotationsTheme: WithThemeParams<AgAnnotationsThemeableOptions> = {
    enabled: false,

    // Lines
    line: {
        ...axes,
        ...stroke,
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
        ...axes,
        ...stroke,
        background: { ...background },
        handle: { ...handle },
        text: { ...channelText },
    },
    'parallel-channel': {
        ...axes,
        ...stroke,
        middle: {
            lineDash: [6, 5],
            strokeWidth: 1,
        },
        background: { ...background },
        handle: { ...handle },
        text: { ...channelText },
    },

    // Fibonnaccis
    'fibonacci-retracement': { ...fibonacci },

    'fibonacci-retracement-trend-based': { ...fibonacci },

    // Texts
    callout: {
        ...axes,
        ...stroke,
        ...text,
        color: { $ref: 'textColor' },
        handle: { ...handle },
        fill: { $ref: 'foregroundColor' },
        fillOpacity: 0.075,
    },
    comment: {
        ...axes,
        ...text,
        fontWeight: 700,
        handle: { ...handle },
        fill: { $ref: 'foregroundColor' },
    },
    note: { ...noteAnnotation },
    text: { ...textAnnotation },
    'anchored-text': { ...textAnnotation },
    'anchored-note': { ...noteAnnotation },

    // Shapes
    arrow: {
        ...axes,
        ...stroke,
        handle: { ...handle },
        text: { ...lineText },
    },
    'arrow-up': {
        ...axes,
        fill: { $palette: 'up.fill' },
        handle: { ...handle, stroke: { $ref: 'foregroundColor' } },
    },
    'arrow-down': {
        ...axes,
        fill: { $palette: 'down.fill' },
        handle: { ...handle, stroke: { $ref: 'foregroundColor' } },
    },

    // Events
    'event-marker': {
        marker: EVENT_MARKER_THEME,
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

    axesButtons: { enabled: false },
    magnet: { ...MAGNET_THEME },
    // Toolbars
    toolbar,
    optionsToolbar,
};
