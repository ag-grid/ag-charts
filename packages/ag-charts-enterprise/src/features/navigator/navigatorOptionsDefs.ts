import {
    ModuleRegistry,
    type OptionsDefs,
    type SeriesModuleLookup,
    type Validator,
    array,
    arrayOf,
    attachDescription,
    boolean,
    callbackOf,
    color,
    colorOrRef,
    defined,
    deprecated,
    fontOptionsDef,
    isObject,
    number,
    numberFormatValidator,
    optionsDefs,
    or,
    padding,
    partial,
    positiveNumber,
    ratio,
    textOrSegments,
    tickLabelCollisionOptionsDefs,
    typeUnion,
    without,
} from 'ag-charts-core';
import type {
    AgMiniChartSeriesOptions,
    AgNavigatorHandleOptions,
    AgNavigatorMiniChartLabelOptions,
    AgNavigatorOptions,
    AgNavigatorThemeableOptions,
    AgNavigatorThumbOptions,
    AgNavigatorTrackOptions,
    BarIgnoredProperties,
    BoxPlotIgnoredProperties,
    BubbleIgnoredProperties,
    CommonIgnoredProperties,
    HeatmapIgnoredProperties,
    HistogramIgnoredProperties,
    HlcIgnoredProperties,
    LineIgnoredProperties,
    RangeAreaIgnoredProperties,
    RangeBarIgnoredProperties,
    ScatterIgnoredProperties,
    WaterfallIgnoredProperties,
} from 'ag-charts-types';

const navigatorHandleOptionsDef: OptionsDefs<AgNavigatorHandleOptions> = {
    width: positiveNumber,
    height: positiveNumber,
    grip: boolean,
    fill: color,
    stroke: color,
    strokeWidth: positiveNumber,
    cornerRadius: positiveNumber,
};

export const commonIgnoredMiniChartProperties: CommonIgnoredProperties[] = [
    'cursor',
    'focusIndex',
    'highlightStyle',
    'listeners',
    'nodeClickRange',
    'showInLegend',
    'showInMiniChart',
    'tooltip',
    'visible',
    'xName',
    'yName',
];

export const barIgnoredMiniChartProperties: BarIgnoredProperties[] = [
    ...commonIgnoredMiniChartProperties,
    'errorBar',
    'label',
    'itemPadding',
    'legendItemName',
];
export const boxPlotIngnoredMiniChartProperties: BoxPlotIgnoredProperties[] = [
    ...commonIgnoredMiniChartProperties,
    'direction',
    'legendItemName',
    'minName',
    'q1Name',
    'medianName',
    'q3Name',
    'maxName',
];
export const bubbleIgnoredMiniChartProperties: BubbleIgnoredProperties[] = [
    ...commonIgnoredMiniChartProperties,
    'title',
    'label',
    'itemPadding',
    'labelKey',
    'labelName',
    'sizeName',
];
export const heatmapIgnoredMiniChartProperties: HeatmapIgnoredProperties[] = [
    ...commonIgnoredMiniChartProperties,
    'title',
    'label',
    'colorName',
    'textAlign',
    'verticalAlign',
    'itemPadding',
];
export const histogramIgnoredMiniChartProperties: HistogramIgnoredProperties[] = [
    ...commonIgnoredMiniChartProperties,
    'label',
    'itemPadding',
];
export const hlcIgnoredMiniChartProperties: HlcIgnoredProperties[] = [
    ...commonIgnoredMiniChartProperties,
    'highName',
    'lowName',
    'closeName',
];
export const lineIgnoredMiniChartProperties: LineIgnoredProperties[] = [
    ...commonIgnoredMiniChartProperties,
    'errorBar',
    'title',
    'label',
    'itemPadding',
];
export const rangeAreaIgnoredMiniChartProperties: RangeAreaIgnoredProperties[] = [
    ...commonIgnoredMiniChartProperties,
    'label',
    'yLowName',
    'yHighName',
];
export const rangeBarIgnoredMiniChartProperties: RangeBarIgnoredProperties[] = [
    ...commonIgnoredMiniChartProperties,
    'direction',
    'label',
    'itemPadding',
    'yLowName',
    'yHighName',
];
export const scatterIgnoredMiniChartProperties: ScatterIgnoredProperties[] = [
    ...commonIgnoredMiniChartProperties,
    'errorBar',
    'title',
    'label',
    'itemPadding',
    'labelKey',
    'labelName',
];
export const waterfallIgnoredMiniChartProperties: WaterfallIgnoredProperties[] = [
    ...commonIgnoredMiniChartProperties,
    'direction',
];

const miniChartIgnoredProperties: Record<NonNullable<AgMiniChartSeriesOptions['type']>, readonly string[]> = {
    area: commonIgnoredMiniChartProperties,
    bar: barIgnoredMiniChartProperties,
    'box-plot': boxPlotIngnoredMiniChartProperties,
    bubble: bubbleIgnoredMiniChartProperties,
    candlestick: commonIgnoredMiniChartProperties,
    heatmap: heatmapIgnoredMiniChartProperties,
    histogram: histogramIgnoredMiniChartProperties,
    hlc: hlcIgnoredMiniChartProperties,
    line: lineIgnoredMiniChartProperties,
    ohlc: commonIgnoredMiniChartProperties,
    'range-area': rangeAreaIgnoredMiniChartProperties,
    'range-bar': rangeBarIgnoredMiniChartProperties,
    scatter: scatterIgnoredMiniChartProperties,
    waterfall: waterfallIgnoredMiniChartProperties,
};

const miniChartSeriesTypes = Object.keys(miniChartIgnoredProperties) as Array<keyof typeof miniChartIgnoredProperties>;

// Series defs come from the chart's registry, so the navigator does not bundle series the chart never registers.
function miniChartSeriesDefs(seriesOptions: Array<OptionsDefs<any> | undefined>) {
    const defs: Record<string, OptionsDefs<unknown>> = {};
    for (let i = 0; i < miniChartSeriesTypes.length; i++) {
        const type = miniChartSeriesTypes[i];
        const options = seriesOptions[i];
        if (options == null) continue;
        defs[type] = partial(without(options, [...miniChartIgnoredProperties[type], 'type']));
    }
    return typeUnion<{ type: string }>(defs, 'miniChart series options');
}

const miniChartSeriesValidators = new WeakMap<
    SeriesModuleLookup,
    { seriesOptions: Array<OptionsDefs<any> | undefined>; validator: Validator }
>();

function miniChartSeriesValidator(registry: SeriesModuleLookup): Validator {
    const cached = miniChartSeriesValidators.get(registry);
    if (
        cached?.seriesOptions.every(
            (options, i) => options === registry.getSeriesModule(miniChartSeriesTypes[i])?.options
        )
    ) {
        return cached.validator;
    }
    const seriesOptions = miniChartSeriesTypes.map((type) => registry.getSeriesModule(type)?.options);
    const validator = optionsDefs(miniChartSeriesDefs(seriesOptions));
    miniChartSeriesValidators.set(registry, { seriesOptions, validator });
    return validator;
}

const typedMiniChartSeries = attachDescription(
    (value, context) => miniChartSeriesValidator(context.params.moduleRegistry ?? ModuleRegistry)(value, context),
    'an object'
);

// Validation runs before and after theming. An item without `type` can only be matched to a series def
// once the theme has filled it in, so the pre-theme pass accepts it as a bare object.
const untypedMiniChartSeries = attachDescription((value) => isObject(value) && value.type == null, 'an object');

const navigatorTrackOptionsDef: OptionsDefs<AgNavigatorTrackOptions> = {
    fill: color,
    fillOpacity: ratio,
    stroke: color,
    strokeWidth: positiveNumber,
};

const navigatorThumbOptionsDef: OptionsDefs<AgNavigatorThumbOptions> = {
    fill: color,
    fillOpacity: ratio,
};

const navigatorMiniChartLabelOptionsDef: OptionsDefs<AgNavigatorMiniChartLabelOptions> = {
    enabled: boolean,
    avoidCollisions: deprecated(boolean, 'Use `collision.alwaysShow` instead.'),
    collision: tickLabelCollisionOptionsDefs,
    spacing: positiveNumber,
    format: numberFormatValidator,
    formatter: callbackOf(textOrSegments),
    interval: {
        minSpacing: positiveNumber,
        maxSpacing: positiveNumber,
        values: array,
        step: number,
    },
    ...fontOptionsDef,
};

export const navigatorOptionsDef: OptionsDefs<AgNavigatorOptions> = {
    enabled: boolean,
    height: positiveNumber,
    spacing: positiveNumber,
    cornerRadius: positiveNumber,
    track: navigatorTrackOptionsDef,
    thumb: navigatorThumbOptionsDef,
    minHandle: navigatorHandleOptionsDef,
    maxHandle: navigatorHandleOptionsDef,
    miniChart: {
        enabled: boolean,
        padding: padding,
        label: navigatorMiniChartLabelOptionsDef,
        series: arrayOf(or(untypedMiniChartSeries, typedMiniChartSeries), 'miniChart series options'),
    },
};

const navigatorHandleThemeOptionsDef: OptionsDefs<AgNavigatorHandleOptions> = {
    ...navigatorHandleOptionsDef,
    fill: colorOrRef,
    stroke: colorOrRef,
};

export const navigatorThemeOptionsDef: OptionsDefs<AgNavigatorThemeableOptions> = {
    ...navigatorOptionsDef,
    track: { ...navigatorTrackOptionsDef, fill: colorOrRef, stroke: colorOrRef },
    thumb: { ...navigatorThumbOptionsDef, fill: colorOrRef },
    minHandle: navigatorHandleThemeOptionsDef,
    maxHandle: navigatorHandleThemeOptionsDef,
    miniChart: {
        enabled: boolean,
        padding: padding,
        label: navigatorMiniChartLabelOptionsDef,
        series: defined,
    },
};
