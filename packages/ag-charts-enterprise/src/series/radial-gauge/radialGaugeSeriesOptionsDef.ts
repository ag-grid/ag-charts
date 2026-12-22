import type {
    AgRadialGaugePreset,
    AgRadialGaugeTarget,
    AgRadialGaugeThemeOverrides,
    AgRadialGaugeThemeableOptions,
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
    without,
} from 'ag-charts-core';

import {
    fillsOptionsDef,
    gaugeScaleIntervalOptionsDef,
    gaugeScaleLabelOptionsDef,
    gaugeScaleOptionsDef,
    gaugeSegmentationOptionsDef,
    gaugeTargetLabelOptionsDef,
    gaugeTargetOptionsDef,
    gaugeTooltipOptionsDef,
} from '../gauge-util/gaugeOptionsDefs';

const radialGaugeTargetOptionsDef: OptionsDefs<AgRadialGaugeTarget> = gaugeTargetOptionsDef(
    union('inside', 'outside', 'middle')
);

const radialGaugeSeriesThemeableOptionsDef: OptionsDefs<AgRadialGaugeThemeableOptions> = {
    ...without(commonSeriesThemeableOptionsDefs, ['listeners']),
    outerRadius: positiveNumber,
    innerRadius: positiveNumber,
    outerRadiusRatio: ratio,
    innerRadiusRatio: ratio,
    startAngle: number,
    endAngle: number,
    spacing: positiveNumber,
    cornerMode: union('container', 'item'),
    cornerRadius: positiveNumber,
    scale: {
        ...gaugeScaleOptionsDef,
        label: without(gaugeScaleLabelOptionsDef, ['placement']),
        interval: {
            ...gaugeScaleIntervalOptionsDef,
            ...undocumentedDefs({
                minSpacing: positiveNumber,
                maxSpacing: positiveNumber,
            }),
        },
    },
    segmentation: gaugeSegmentationOptionsDef,
    bar: {
        enabled: boolean,
        ...fillsOptionsDef,
        ...fillOptionsDef,
        ...strokeOptionsDef,
        ...lineDashOptionsDef,
    },
    needle: {
        enabled: boolean,
        spacing: positiveNumber,
        radiusRatio: ratio,
        ...fillOptionsDef,
        ...strokeOptionsDef,
        ...lineDashOptionsDef,
    },
    label: {
        text: string,
        spacing: positiveNumber,
        maxWidth: positiveNumber,
        maxHeight: positiveNumber,
        ...autoSizedLabelOptionsDefs,
    },
    secondaryLabel: {
        text: string,
        ...autoSizedLabelOptionsDefs,
    },
    tooltip: tooltipOptionsDefs,
    ...undocumentedDefs({
        defaultColorRange: arrayOf(color),
        defaultTarget: {
            ...radialGaugeTargetOptionsDef,
            value: number,
            label: gaugeTargetLabelOptionsDef,
        },
    }),
};

export const radialGaugeSeriesOptionsDef: OptionsDefs<AgRadialGaugePreset> = {
    ...without(commonSeriesOptionsDefs, ['listeners', 'focusIndex']),
    ...radialGaugeSeriesThemeableOptionsDef,
    type: required(constant('radial-gauge')),
    value: required(numericValue),
    targets: arrayOfDefs(radialGaugeTargetOptionsDef, 'target options array'),
};

export const radialGaugeThemeOptionsDef: Partial<OptionsDefs<AgRadialGaugeThemeOverrides>> = {
    ...radialGaugeSeriesThemeableOptionsDef,
    targets: without(radialGaugeTargetOptionsDef, ['value']),
    tooltip: gaugeTooltipOptionsDef,
};
