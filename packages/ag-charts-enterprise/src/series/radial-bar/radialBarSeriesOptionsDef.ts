import type { AgRadialBarSeriesOptions, AgRadialBarSeriesThemeableOptions } from 'ag-charts-community';
import {
    type OptionsDefs,
    barHighlightOptionsDef,
    boolean,
    commonSeriesOptionsDefs,
    commonSeriesThemeableOptionsDefs,
    constant,
    fillOptionsDef,
    glowOptionsDefs,
    itemPaddingOptionsDef,
    lineDashOptionsDef,
    multiSeriesGlowHighlightOptionsDef,
    number,
    positiveNumber,
    required,
    shadowOptionsDefs,
    string,
    strokeOptionsDef,
    tooltipOptionsDefs,
    undocumentedDefs,
} from 'ag-charts-core';

import {
    radialSeriesItemStylerDef,
    radialSeriesLabelOptionsDef,
    radialSeriesStylerDef,
} from '../radial-column/radialColumnSeriesOptionsDef';

export const radialBarSeriesThemeableOptionsDef: OptionsDefs<AgRadialBarSeriesThemeableOptions> = {
    cornerRadius: positiveNumber,
    styler: radialSeriesStylerDef,
    itemStyler: radialSeriesItemStylerDef,
    label: radialSeriesLabelOptionsDef,
    ...itemPaddingOptionsDef,
    tooltip: tooltipOptionsDefs,
    shadow: shadowOptionsDefs,
    glow: glowOptionsDefs,
    ...commonSeriesThemeableOptionsDefs,
    ...fillOptionsDef,
    ...strokeOptionsDef,
    ...lineDashOptionsDef,
    highlight: multiSeriesGlowHighlightOptionsDef(barHighlightOptionsDef, barHighlightOptionsDef),
};

export const radialBarSeriesOptionsDef: OptionsDefs<AgRadialBarSeriesOptions> = {
    ...commonSeriesOptionsDefs,
    ...radialBarSeriesThemeableOptionsDef,
    type: required(constant('radial-bar')),
    angleKey: required(string),
    radiusKey: required(string),
    angleName: string,
    radiusName: string,
    legendItemName: string,
    grouped: boolean,
    stacked: boolean,
    stackGroup: string,
    normalizedTo: number,
    ...undocumentedDefs({
        angleKeyAxis: string,
        radiusKeyAxis: string,
    }),
};
