import type {
    AgLinearGaugePreset,
    AgLinearGaugeTarget,
    AgLinearGaugeThemeOverrides,
    AgLinearGaugeThemeableOptions,
} from 'ag-charts-community';
import {
    type OptionsDefs,
    arrayOf,
    arrayOfDefs,
    autoSizedLabelOptionsDefs,
    boolean,
    color,
    commonSeriesOptionsDefs,
    commonSeriesThemeableOptionsDefs,
    constant,
    fillOptionsDef,
    labelPlacementStyleDefs,
    lineDashOptionsDef,
    number,
    numericValue,
    positiveNumber,
    ratio,
    required,
    string,
    strokeOptionsDef,
    tooltipOptionsDefs,
    undocumentedDefs,
    union,
    unionOrArray,
    without,
} from 'ag-charts-core';

import {
    fillsOptionsDef,
    gaugeScaleOptionsDef,
    gaugeSegmentationOptionsDef,
    gaugeTargetLabelOptionsDef,
    gaugeTargetOptionsDef,
    gaugeTooltipOptionsDef,
} from '../gauge-util/gaugeOptionsDefs';

const linearGaugeTargetOptionsDef: OptionsDefs<AgLinearGaugeTarget> = gaugeTargetOptionsDef(
    union('before', 'after', 'middle')
);

const linearGaugeSeriesThemeableOptionsDef: OptionsDefs<AgLinearGaugeThemeableOptions> = {
    ...without(commonSeriesThemeableOptionsDefs, ['listeners']),
    direction: union('horizontal', 'vertical'),
    cornerMode: union('container', 'item'),
    cornerRadius: positiveNumber,
    thickness: positiveNumber,
    scale: gaugeScaleOptionsDef,
    segmentation: gaugeSegmentationOptionsDef,
    bar: {
        enabled: boolean,
        thickness: positiveNumber,
        thicknessRatio: ratio,
        ...fillsOptionsDef,
        ...fillOptionsDef,
        ...strokeOptionsDef,
        ...lineDashOptionsDef,
    },
    label: {
        ...autoSizedLabelOptionsDefs,
        ...labelPlacementStyleDefs,
        text: string,
        spacing: positiveNumber,
        maxWidth: positiveNumber,
        maxHeight: positiveNumber,
        placement: unionOrArray(
            'inside-start',
            'outside-start',
            'inside-end',
            'outside-end',
            'inside-center',
            'bar-inside',
            'bar-inside-end',
            'bar-outside-end',
            'bar-end'
        ),
    },
    tooltip: tooltipOptionsDefs,
    ...undocumentedDefs({
        defaultScale: gaugeScaleOptionsDef,
        margin: number,
        defaultColorRange: arrayOf(color),
        defaultTarget: {
            ...linearGaugeTargetOptionsDef,
            value: number,
            label: gaugeTargetLabelOptionsDef,
        },
    }),
};

export const linearGaugeSeriesOptionsDef: OptionsDefs<AgLinearGaugePreset> = {
    ...without(commonSeriesOptionsDefs, ['listeners', 'focusIndex']),
    ...linearGaugeSeriesThemeableOptionsDef,
    type: required(constant('linear-gauge')),
    value: required(numericValue),
    targets: arrayOfDefs(linearGaugeTargetOptionsDef, 'target options array'),
};

export const linearGaugeThemeOptionsDef: Partial<OptionsDefs<AgLinearGaugeThemeOverrides>> = {
    ...linearGaugeSeriesThemeableOptionsDef,
    targets: without(linearGaugeTargetOptionsDef, ['value']),
    tooltip: gaugeTooltipOptionsDef,
};
