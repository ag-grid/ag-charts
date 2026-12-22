import {
    MARKER_SHAPES,
    type OptionsDefs,
    array,
    arrayOf,
    boolean,
    buttonNameAdvisory,
    callback,
    colorOrRef,
    colorUnion,
    deprecated,
    fillOptionsDef,
    fontOptionsDef,
    lineDashOptionsDef,
    optionsDefs,
    or,
    padding,
    positiveNumber,
    positiveNumberNonZero,
    ratio,
    required,
    string,
    strokeOptionsDef,
    textAlign,
    toolbarButtonOptionsDefs,
    undocumented,
    undocumentedDefs,
    union,
} from 'ag-charts-core';
import type {
    AgAnnotationAxes,
    AgAnnotationAxisLabel,
    AgAnnotationAxisLabelStyles,
    AgAnnotationAxisLabelVisibility,
    AgAnnotationHandleStyles,
    AgAnnotationMarker,
    AgAnnotationOptionsToolbarButton,
    AgAnnotationOptionsToolbarSwitch,
    AgAnnotationSelectionAxisLabel,
    AgAnnotationsOptions,
    AgAnnotationsThemeableOptions,
    AgAnnotationsToolbarButton,
    AgAnnotationsToolbarCustomButton,
    AgAnnotationsToolbarCustomSwitch,
    AgAnnotationsToolbarSwitch,
    AgCalloutAnnotationStyles,
    AgChannelAnnotationMiddle,
    AgChannelAnnotationStyles,
    AgChannelAnnotationTextStyles,
    AgCommentAnnotationStyles,
    AgCrossLineAnnotationStyles,
    AgCrossLineAxisLabel,
    AgDisjointChannelAnnotationStyles,
    AgEventMarkerAnnotationStyles,
    AgFibonacciAnnotationStyles,
    AgLastPriceLineOptions,
    AgLineAnnotationStyles,
    AgLineAnnotationTextStyles,
    AgMeasurerAnnotationStatistics,
    AgMeasurerAnnotationStyles,
    AgNoteAnnotationStyles,
    AgParallelChannelAnnotationStyles,
    AgQuickMeasurerAnnotationDirectionStyles,
    AgQuickMeasurerAnnotationStyles,
    AgShapeAnnotationStyles,
    AgTextAnnotationStyles,
    LineOptions,
} from 'ag-charts-types';

const annotationLineOptionsDef: OptionsDefs<LineOptions> = {
    ...lineDashOptionsDef,
};

const annotationHandleStylesDefs: OptionsDefs<AgAnnotationHandleStyles> = {
    ...fillOptionsDef,
    ...strokeOptionsDef,
    ...lineDashOptionsDef,
};

const annotationAxisLabelStylesDef: OptionsDefs<AgAnnotationAxisLabelStyles> = {
    cornerRadius: positiveNumber,
    padding: padding,
    ...fontOptionsDef,
    ...fillOptionsDef,
    ...strokeOptionsDef,
    ...lineDashOptionsDef,
};

const annotationAxisLabelOptionsDef: OptionsDefs<AgAnnotationAxisLabel> = {
    enabled: boolean,
    ...annotationAxisLabelStylesDef,
};

const annotationAxisLabelVisibilityDef: OptionsDefs<AgAnnotationAxisLabelVisibility> = {
    visible: union('always', 'never', 'selected'),
};

export const annotationCrossLineAxisLabelDef: OptionsDefs<AgCrossLineAxisLabel> = {
    ...annotationAxisLabelOptionsDef,
    ...annotationAxisLabelVisibilityDef,
};

export const annotationSelectionAxisLabelDef: OptionsDefs<AgAnnotationSelectionAxisLabel> = {
    ...annotationAxisLabelVisibilityDef,
    ...annotationAxisLabelStylesDef,
};

const annotationAxesDefs: OptionsDefs<AgAnnotationAxes> = {
    axisLabel: annotationSelectionAxisLabelDef,
    axisShading: fillOptionsDef,
};

export const annotationTextStylesDef: OptionsDefs<AgTextAnnotationStyles> = {
    visible: boolean,
    locked: boolean,
    readOnly: boolean,
    handle: annotationHandleStylesDefs,
    ...annotationAxesDefs,
    ...fontOptionsDef,
};

export const annotationLineTextDefs: OptionsDefs<AgLineAnnotationTextStyles> = {
    position: union('top', 'center', 'bottom'),
    alignment: union('left', 'center', 'right'),
    ...fontOptionsDef,
};

export const annotationChannelTextDefs: OptionsDefs<AgChannelAnnotationTextStyles> = {
    position: union('top', 'inside', 'bottom'),
    alignment: union('left', 'center', 'right'),
    ...fontOptionsDef,
};

const annotationChannelMiddleDefs: OptionsDefs<AgChannelAnnotationMiddle> = {
    visible: boolean,
    ...annotationLineOptionsDef,
    ...strokeOptionsDef,
};

const annotationMeasurerStatisticsOptionsDefs: OptionsDefs<AgMeasurerAnnotationStatistics> = {
    cornerRadius: positiveNumber,
    divider: strokeOptionsDef,
    ...fillOptionsDef,
    ...strokeOptionsDef,
    ...fontOptionsDef,
};

const annotationQuickMeasurerDirectionStylesDefs: OptionsDefs<AgQuickMeasurerAnnotationDirectionStyles> = {
    handle: annotationHandleStylesDefs,
    statistics: annotationMeasurerStatisticsOptionsDefs,
    ...annotationLineOptionsDef,
    ...fillOptionsDef,
    ...strokeOptionsDef,
};

export const annotationLineStyleDefs: OptionsDefs<AgLineAnnotationStyles> = {
    visible: boolean,
    locked: boolean,
    readOnly: boolean,
    extendStart: boolean,
    extendEnd: boolean,
    handle: annotationHandleStylesDefs,
    text: annotationLineTextDefs,
    ...annotationAxesDefs,
    ...annotationLineOptionsDef,
    ...strokeOptionsDef,
};

/** The options of the price preset's `lastPriceLine`. */
export const lastPriceLineStyleDefs: OptionsDefs<AgLastPriceLineOptions> = {
    enabled: boolean,
    axisLabel: annotationAxisLabelOptionsDef,
    ...annotationLineOptionsDef,
    ...strokeOptionsDef,
};

export const annotationCrossLineStyleDefs: OptionsDefs<AgCrossLineAnnotationStyles> = {
    visible: boolean,
    locked: boolean,
    readOnly: boolean,
    axisLabel: annotationCrossLineAxisLabelDef,
    handle: annotationHandleStylesDefs,
    text: annotationLineTextDefs,
    ...annotationLineOptionsDef,
    ...strokeOptionsDef,
};

const annotationChannelStyleDefs: OptionsDefs<AgChannelAnnotationStyles> = {
    visible: boolean,
    locked: boolean,
    readOnly: boolean,
    extendStart: boolean,
    extendEnd: boolean,
    handle: annotationHandleStylesDefs,
    text: annotationChannelTextDefs,
    background: fillOptionsDef,
    ...annotationAxesDefs,
    ...annotationLineOptionsDef,
    ...strokeOptionsDef,
};

export const annotationDisjointChannelStyleDefs: OptionsDefs<AgDisjointChannelAnnotationStyles> = {
    ...annotationChannelStyleDefs,
};

export const annotationParallelChannelStyleDefs: OptionsDefs<AgParallelChannelAnnotationStyles> = {
    ...annotationChannelStyleDefs,
    middle: annotationChannelMiddleDefs,
};

export const annotationFibonacciStylesDefs: OptionsDefs<AgFibonacciAnnotationStyles> = {
    label: fontOptionsDef,
    showFill: boolean,
    fillOpacity: ratio,
    isMultiColor: boolean,
    strokes: arrayOf(colorOrRef),
    rangeStroke: colorOrRef,
    bands: union(4, 6, 10),
    ...annotationLineStyleDefs,
};

export const annotationCalloutStylesDefs: OptionsDefs<AgCalloutAnnotationStyles> = {
    ...fillOptionsDef,
    ...strokeOptionsDef,
    ...annotationTextStylesDef,
};

export const annotationCommentStylesDefs: OptionsDefs<AgCommentAnnotationStyles> = {
    ...fillOptionsDef,
    ...strokeOptionsDef,
    ...annotationTextStylesDef,
};

export const annotationMarkerDefs: OptionsDefs<AgAnnotationMarker> = {
    shape: union('note', ...Object.keys(MARKER_SHAPES)),
    size: positiveNumber,
    ...fillOptionsDef,
    ...strokeOptionsDef,
    ...lineDashOptionsDef,
    label: {
        ...fontOptionsDef,
        text: string,
    },
};

const markerMoved = (key: string) => `Use \`marker.${key}\` instead.`;

export const annotationNoteStylesDefs: OptionsDefs<AgNoteAnnotationStyles> = {
    fill: deprecated(colorUnion, markerMoved('fill')),
    fillOpacity: deprecated(ratio, markerMoved('fillOpacity')),
    stroke: deprecated(colorOrRef, markerMoved('stroke')),
    strokeOpacity: deprecated(ratio, markerMoved('strokeOpacity')),
    strokeWidth: deprecated(positiveNumber, markerMoved('strokeWidth')),
    ...annotationTextStylesDef,
    background: {
        ...fillOptionsDef,
        ...strokeOptionsDef,
    },
    marker: annotationMarkerDefs,
};

export const annotationShapeStylesDefs: OptionsDefs<AgShapeAnnotationStyles> = {
    visible: boolean,
    locked: boolean,
    readOnly: boolean,
    handle: annotationHandleStylesDefs,
    ...annotationAxesDefs,
    ...fillOptionsDef,
};

export const annotationEventMarkerStylesDefs: OptionsDefs<AgEventMarkerAnnotationStyles> = {
    visible: boolean,
    marker: annotationMarkerDefs,
};

export const annotationMeasurerStylesDefs: OptionsDefs<AgMeasurerAnnotationStyles> = {
    visible: boolean,
    locked: boolean,
    readOnly: boolean,
    extendStart: boolean,
    extendEnd: boolean,
    handle: annotationHandleStylesDefs,
    text: annotationLineTextDefs,
    background: fillOptionsDef,
    statistics: annotationMeasurerStatisticsOptionsDefs,
    ...annotationAxesDefs,
    ...annotationLineOptionsDef,
    ...strokeOptionsDef,
};

export const annotationQuickMeasurerStylesDefs: OptionsDefs<AgQuickMeasurerAnnotationStyles> = {
    visible: boolean,
    up: annotationQuickMeasurerDirectionStylesDefs,
    down: annotationQuickMeasurerDirectionStylesDefs,
    ...annotationAxesDefs,
};

export const annotationOptionsDef: OptionsDefs<AgAnnotationsOptions> = {
    enabled: boolean,
    axisLabel: annotationAxisLabelVisibilityDef,
    axesButtons: {
        enabled: boolean,
        axes: union('x', 'y', 'xy'),
        ...undocumentedDefs({ snap: boolean, snapInterval: positiveNumberNonZero }),
    },
    magnet: {
        enabled: boolean,
        range: or(union('nearest'), positiveNumber),
    },
    toolbar: {
        enabled: boolean,
        padding: positiveNumber,
        buttonSize: positiveNumber,
        buttons: buttonNameAdvisory(
            arrayOf(
                or(
                    optionsDefs<AgAnnotationsToolbarButton>({
                        ...toolbarButtonOptionsDefs,
                        type: union('button'),
                        value: required(
                            union(
                                'line-menu',
                                'fibonacci-menu',
                                'text-menu',
                                'shape-menu',
                                'measurer-menu',
                                'line',
                                'horizontal-line',
                                'vertical-line',
                                'parallel-channel',
                                'disjoint-channel',
                                'fibonacci-retracement',
                                'fibonacci-retracement-trend-based',
                                'text',
                                'comment',
                                'callout',
                                'note',
                                'anchored-text',
                                'anchored-note',
                                'clear'
                            )
                        ),
                    }),
                    optionsDefs<AgAnnotationsToolbarSwitch>({
                        ...toolbarButtonOptionsDefs,
                        type: required(union('switch')),
                        value: required(union('magnet')),
                        checkedOverrides: toolbarButtonOptionsDefs,
                    }),
                    optionsDefs<AgAnnotationsToolbarCustomSwitch>({
                        ...toolbarButtonOptionsDefs,
                        type: required(union('switch')),
                        checked: boolean,
                        checkedOverrides: toolbarButtonOptionsDefs,
                        action: required(callback),
                    }),
                    optionsDefs<AgAnnotationsToolbarCustomButton>({
                        ...toolbarButtonOptionsDefs,
                        type: union('button'),
                        action: required(callback),
                    })
                ),
                'annotation toolbar buttons array'
            )
        ),
    },
    optionsToolbar: {
        enabled: boolean,
        buttonSize: positiveNumber,
        showActionButtons: boolean,
        buttons: buttonNameAdvisory(
            arrayOf(
                or(
                    optionsDefs<AgAnnotationOptionsToolbarButton>({
                        ...toolbarButtonOptionsDefs,
                        type: union('button'),
                        value: required(
                            union(
                                'line-stroke-width',
                                'line-style-type',
                                'line-color',
                                'fill-color',
                                'text-color',
                                'text-size',
                                'delete',
                                'settings'
                            )
                        ),
                        keyboardOnly: boolean,
                    }),
                    optionsDefs<AgAnnotationOptionsToolbarSwitch>({
                        ...toolbarButtonOptionsDefs,
                        type: required(union('switch')),
                        value: required(union('lock')),
                        checkedOverrides: toolbarButtonOptionsDefs,
                        keyboardOnly: boolean,
                    })
                )
            )
        ),
    },
    ...undocumentedDefs({
        data: array,
        xKey: string,
        volumeKey: string,
        snap: boolean,
        // Set by the price preset from its `lastPriceLine`, which draws a line at the close of the last bar of a series.
        lastPriceLine: {
            ...lastPriceLineStyleDefs,
            seriesId: string,
            closeKey: string,
            openKey: string,
            up: colorOrRef,
            down: colorOrRef,
        },
    }),
};

function withThemeTextAlign<T>(defs: OptionsDefs<T>): OptionsDefs<T> {
    return { ...defs, textAlign: undocumented(textAlign) };
}

export const annotationThemeOptionsDef: OptionsDefs<AgAnnotationsThemeableOptions> = {
    ...annotationOptionsDef,
    line: annotationLineStyleDefs,
    'horizontal-line': annotationCrossLineStyleDefs,
    'vertical-line': annotationCrossLineStyleDefs,
    'disjoint-channel': annotationDisjointChannelStyleDefs,
    'parallel-channel': annotationParallelChannelStyleDefs,
    'fibonacci-retracement': annotationFibonacciStylesDefs,
    'fibonacci-retracement-trend-based': annotationFibonacciStylesDefs,
    callout: withThemeTextAlign(annotationCalloutStylesDefs),
    comment: withThemeTextAlign(annotationCommentStylesDefs),
    note: withThemeTextAlign(annotationNoteStylesDefs),
    text: withThemeTextAlign(annotationTextStylesDef),
    'anchored-text': withThemeTextAlign(annotationTextStylesDef),
    'anchored-note': withThemeTextAlign(annotationNoteStylesDefs),
    arrow: annotationLineStyleDefs,
    'arrow-up': annotationShapeStylesDefs,
    'arrow-down': annotationShapeStylesDefs,
    'event-marker': annotationEventMarkerStylesDefs,
    'date-range': annotationMeasurerStylesDefs,
    'price-range': annotationMeasurerStylesDefs,
    'date-price-range': annotationMeasurerStylesDefs,
    'quick-date-price-range': annotationQuickMeasurerStylesDefs,
};
