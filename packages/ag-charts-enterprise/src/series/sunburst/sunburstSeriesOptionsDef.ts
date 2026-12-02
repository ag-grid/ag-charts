import type {
    AgItemShadowStyle,
    AgSunburstInnerLabel,
    AgSunburstSeriesOptions,
    AgSunburstSeriesStyle,
    AgSunburstSeriesThemeableOptions,
} from 'ag-charts-community';
import {
    type OptionsDefs,
    arrayOf,
    arrayOfDefs,
    autoSizedLabelOptionsDefs,
    boolean,
    callbackDefs,
    collisionOptionsDef,
    colorOrRef,
    colorScaleOptionsDef,
    colorUnion,
    commonSeriesOptionsDefs,
    commonSeriesThemeableOptionsDefs,
    constant,
    deprecated,
    fillOptionsDef,
    fontOptionsDef,
    glowOptionsDefs,
    itemPaddingOptionsDef,
    itemStylerCastDefs,
    labelBoxOptionsDef,
    number,
    positiveNumber,
    positiveNumberNonZero,
    ratio,
    required,
    shadowOptionsDefs,
    string,
    strokeOptionsDef,
    textOrSegments,
    tooltipOptionsDefs,
    undocumentedDefs,
    without,
} from 'ag-charts-core';

import { hierarchyHighlightStyleOptionsDef } from '../hierarchy/hierarchyOptionsDefs';

export const sunburstSeriesThemeableOptionsDef: OptionsDefs<AgSunburstSeriesThemeableOptions> = {
    fills: arrayOf(colorUnion),
    strokes: arrayOf(colorOrRef),
    colorScale: colorScaleOptionsDef,
    gap: positiveNumber,
    cornerRadius: positiveNumber,
    shadow: shadowOptionsDefs,
    glow: glowOptionsDefs,
    ...itemPaddingOptionsDef,
    padding: deprecated(number, 'Use `itemPadding` instead.'),
    innerRadiusRatio: ratio,
    innerRadiusSize: positiveNumberNonZero,
    innerCircle: {
        fill: colorUnion,
        fillOpacity: ratio,
    },
    innerLabels: {
        spacing: positiveNumber,
        ...fontOptionsDef,
        ...labelBoxOptionsDef,
    },
    itemStyler: callbackDefs<AgSunburstSeriesStyle & AgItemShadowStyle>({
        ...itemStylerCastDefs,
        ...fillOptionsDef,
        ...strokeOptionsDef,
    }),
    label: {
        spacing: positiveNumber,
        ...autoSizedLabelOptionsDefs,
        collision: collisionOptionsDef,
    },
    secondaryLabel: {
        ...autoSizedLabelOptionsDefs,
        collision: collisionOptionsDef,
    },
    tooltip: tooltipOptionsDefs,
    ...without(commonSeriesThemeableOptionsDefs, ['highlight', 'showInLegend']),
    ...without(fillOptionsDef, ['fill']),
    ...without(strokeOptionsDef, ['stroke']),
    highlight: {
        enabled: boolean,
        highlightedItem: hierarchyHighlightStyleOptionsDef,
        highlightedBranch: hierarchyHighlightStyleOptionsDef,
        unhighlightedItem: hierarchyHighlightStyleOptionsDef,
        unhighlightedBranch: hierarchyHighlightStyleOptionsDef,
    },
    ...undocumentedDefs({
        childrenKey: string,
    }),
};

export const sunburstSeriesOptionsDef: OptionsDefs<AgSunburstSeriesOptions> = {
    ...sunburstSeriesThemeableOptionsDef,
    ...without(commonSeriesOptionsDefs, ['highlightStyle', 'highlight', 'showInLegend', 'focusIndex']),
    type: required(constant('sunburst')),
    // Re-declared after the themeable spread, which would otherwise leave `fill` optional.
    innerCircle: {
        fill: required(colorUnion),
        fillOpacity: ratio,
    },
    innerLabels: arrayOfDefs<AgSunburstInnerLabel>(
        {
            text: required(textOrSegments),
            spacing: positiveNumber,
            ...fontOptionsDef,
            ...labelBoxOptionsDef,
        },
        'inner label options array'
    ),
    labelKey: string,
    secondaryLabelKey: string,
    childrenKey: string,
    sizeKey: string,
    colorKey: string,
    sizeName: string,
    colorName: string,
};
