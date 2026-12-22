import type {
    AgChartTooltipOptions,
    AgGaugeColorStop,
    AgGaugeSegmentation,
    AgLinearGaugeScale,
    AgLinearGaugeScaleInterval,
    AgLinearGaugeScaleLabel,
    AgRadialGaugeTarget,
    AgRadialGaugeTargetLabelOptions,
    AgSeriesTooltip,
    FillsOptions,
} from 'ag-charts-community';
import {
    type OptionsDefs,
    type Validator,
    and,
    arrayLength,
    arrayOf,
    boolean,
    callback,
    color,
    colorOrRef,
    colorStopsOrderValidator,
    commonChartOptionsDefs,
    deprecated,
    fillOptionsDef,
    fontOptionsDef,
    greaterThan,
    labelAutoFontSizeOptionsDefs,
    labelCollisionFitOptionsDefs,
    lessThan,
    lineDashOptionsDef,
    number,
    numberFormatValidator,
    numericValue,
    optionsDefs,
    or,
    positiveNumber,
    required,
    seriesLabelOptionsDefs,
    string,
    strokeOptionsDef,
    tickLabelCollisionOptionsDefs,
    tooltipOptionsDefs,
    undocumentedDefs,
    union,
} from 'ag-charts-core';

export const fillsOptionsDef: OptionsDefs<FillsOptions> = {
    fills: and(
        arrayLength(2),
        arrayOf(optionsDefs<AgGaugeColorStop>({ color: colorOrRef, stop: numericValue }, '')),
        colorStopsOrderValidator
    ),
    fillMode: union('continuous', 'discrete'),
};

/** A gauge `tooltip` takes both series and chart tooltip options. */
export const gaugeTooltipOptionsDef: OptionsDefs<AgSeriesTooltip<any> & AgChartTooltipOptions> = {
    ...tooltipOptionsDefs,
    ...(commonChartOptionsDefs.tooltip as OptionsDefs<AgChartTooltipOptions>),
};

export const gaugeTargetLabelOptionsDef: OptionsDefs<AgRadialGaugeTargetLabelOptions> = {
    ...seriesLabelOptionsDefs,
    ...labelCollisionFitOptionsDefs,
    ...labelAutoFontSizeOptionsDefs,
    spacing: positiveNumber,
};

export function gaugeTargetOptionsDef(
    placement: Validator
): OptionsDefs<Omit<AgRadialGaugeTarget, 'placement'>> & { placement: Validator } {
    return {
        value: required(numericValue),
        text: string,
        shape: or(
            union(
                'circle',
                'cross',
                'diamond',
                'heart',
                'plus',
                'pin',
                'square',
                'star',
                'triangle',
                'triangle-down',
                'hourglass',
                'wye',
                'line'
            ),
            callback
        ),
        placement,
        spacing: positiveNumber,
        size: positiveNumber,
        rotation: number,
        label: gaugeTargetLabelOptionsDef,
        ...fillOptionsDef,
        ...strokeOptionsDef,
        ...lineDashOptionsDef,
    };
}

export const gaugeScaleLabelOptionsDef: OptionsDefs<AgLinearGaugeScaleLabel> = {
    enabled: boolean,
    formatter: callback,
    rotation: number,
    spacing: positiveNumber,
    minSpacing: deprecated(positiveNumber, 'Use `collision.threshold` instead.'),
    placement: union('before', 'after'),
    avoidCollisions: deprecated(boolean, 'Use `collision.alwaysShow` instead.'),
    collision: tickLabelCollisionOptionsDefs,
    format: numberFormatValidator,
    ...fontOptionsDef,
};

export const gaugeScaleIntervalOptionsDef: OptionsDefs<AgLinearGaugeScaleInterval> = {
    values: arrayOf(numericValue),
    step: numericValue,
};

export const gaugeScaleOptionsDef: OptionsDefs<AgLinearGaugeScale> = {
    min: and(numericValue, lessThan('max')),
    max: and(numericValue, greaterThan('min')),
    label: gaugeScaleLabelOptionsDef,
    interval: gaugeScaleIntervalOptionsDef,
    ...fillsOptionsDef,
    ...fillOptionsDef,
    ...strokeOptionsDef,
    ...lineDashOptionsDef,
    ...undocumentedDefs({ defaultFill: color }),
};

export const gaugeSegmentationOptionsDef: OptionsDefs<AgGaugeSegmentation> = {
    enabled: boolean,
    spacing: positiveNumber,
    interval: {
        values: arrayOf(numericValue),
        step: numericValue,
        count: number,
    },
};
