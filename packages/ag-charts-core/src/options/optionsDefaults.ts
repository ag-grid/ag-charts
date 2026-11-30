import type {
    AgBarHighlightStyleOptions,
    AgColorRefMixOnto,
    AgColorRefMixOntoColor,
    AgColorScale,
    AgColorScaleColorStop,
    AgColorType,
    AgCssColorOrRef,
    AgGradientColorStop,
    AgGradientColorStrict,
    AgHighlightStyleOptions,
    AgLineHighlightStyleOptions,
    AgLineMarkerHighlightStyleOptions,
    AgMarkerHighlightStyleOptions,
    AgNumericValue,
    AgSelectionContainment,
    AgSelectionStyleOptions,
    AgSeriesLineSegmentOptions,
    AgSeriesSegmentation,
    AgSeriesShapeSegmentOptions,
    BorderOptions,
    CssColor,
    FillCssOptions,
    FillOptions,
    GoogleFontFamily,
    ItemPaddingOptions,
    LabelBoxOptions,
    LineDashOptions,
    PaddingOptions,
    StrokeOptions,
    TextOptions,
} from 'ag-charts-types';

import { isObject } from '../data/typeGuards';
import { Color } from '../format/color';
import { LINE_DASH_PATTERNS } from '../rendering/lineDash';
import type {
    InternalAgGradientColor,
    InternalAgImageFill,
    InternalAgPatternColor,
} from './normalised/normalisedCommonOptions';
import {
    type OptionsDefs,
    and,
    arrayLength,
    arrayOf,
    arrayOfDefs,
    attachDescription,
    boolean,
    color,
    constant,
    defined,
    isThemeOperatorAllowed,
    number,
    numericValue,
    optionsDefs,
    or,
    positiveNumber,
    positiveNumberNonZero,
    ratio,
    required,
    strictUnion,
    string,
    stringLength,
    typeUnion,
    undocumented,
    undocumentedDefs,
    union,
} from './validation';

export const themeOperator = isThemeOperatorAllowed;

const themeParams = [
    'accentColor',
    'axisLineColor',
    'backgroundColor',
    'bandHighlightColor',
    'borderColor',
    'borderRadius',
    'cardShadow',
    'chartBackgroundColor',
    'chartBorder',
    'chartBorderRadius',
    'chartPadding',
    'focusShadow',
    'foregroundColor',
    'fontFamily',
    'fontSize',
    'fontWeight',
    'gridLineColor',
    'popupShadow',
    'subtleTextColor',
    'textColor',
    'chromeBackgroundColor',
    'chromeFontFamily',
    'chromeFontSize',
    'chromeFontWeight',
    'chromeTextColor',
    'chromeSubtleTextColor',
    'dragHandleColor',
    'axisLabelColor',
    'axisLabelFontFamily',
    'axisLabelFontSize',
    'axisLabelFontWeight',
    'axisTitleColor',
    'axisTitleFontFamily',
    'axisTitleFontSize',
    'axisTitleFontWeight',
    'buttonBackgroundColor',
    'buttonBorder',
    'buttonFontWeight',
    'buttonTextColor',
    'buttonHoverBackgroundColor',
    'buttonHoverBorder',
    'buttonHoverTextColor',
    'buttonActiveBackgroundColor',
    'buttonActiveBorder',
    'buttonActiveTextColor',
    'buttonDisabledBackgroundColor',
    'buttonDisabledBorder',
    'buttonDisabledTextColor',
    'inputBackgroundColor',
    'inputBorder',
    'inputPlaceholderTextColor',
    'inputTextColor',
    'menuBackgroundColor',
    'menuBorder',
    'menuSeparatorColor',
    'menuTextColor',
    'panelBackgroundColor',
    'panelSubtleTextColor',
    'tooltipBackgroundColor',
    'tooltipBorder',
    'tooltipTextColor',
    'tooltipSubtleTextColor',
    'crosshairLabelBackgroundColor',
    'crosshairLabelTextColor',
    'titleFontSize',
    'titleFontWeight',
    'titleFontFamily',
    'titleColor',
    'subtitleFontSize',
    'subtitleFontWeight',
    'subtitleFontFamily',
    'subtitleColor',
    'footnoteFontSize',
    'footnoteFontWeight',
    'footnoteFontFamily',
    'footnoteColor',
    'groupedCategoryLineColor',
    'legendBackgroundColor',
    'legendBorder',
    'legendBorderRadius',
    'legendItemHorizontalPadding',
    'legendItemVerticalPadding',
    'legendLabelColor',
    'legendLabelFontFamily',
    'legendLabelFontSize',
    'legendLabelFontWeight',
    'legendMarkerSize',
    'legendPadding',
    'navigatorTrackBackgroundColor',
    'navigatorTrackBorder',
    'navigatorThumbBackgroundColor',
    'navigatorHandleBackgroundColor',
    'navigatorHandleBorder',
    'scrollbarTrackBackgroundColor',
    'scrollbarTrackBorder',
    'scrollbarThumbBackgroundColor',
    'scrollbarThumbBorder',
    'scrollbarThumbHoverBackgroundColor',
    'scrollbarThumbHoverBorder',
    'seriesLabelBorder',
    'seriesLabelFontFamily',
    'seriesLabelFontSize',
    'seriesLabelFontWeight',
    'seriesLabelInsideBackgroundColor',
    'seriesLabelInsideTextColor',
    'seriesLabelOutsideBackgroundColor',
    'seriesLabelOutsideTextColor',
];
const themeParamsValidator = union(...themeParams);
// A complete `var(--…)` expression: `var(` … balanced parens … `)` with no trailing text, so a prefix-only match like
// `var(--brand` or `var(--brand)junk` (which the resolver would mis-parse via a fixed first/last-character strip) fails.
function isColorVar(value: string): boolean {
    if (!value.startsWith('var(--') || !value.endsWith(')')) return false;
    let depth = 0;
    for (let i = 3; i < value.length; i++) {
        if (value[i] === '(') depth++;
        else if (value[i] === ')' && --depth === 0) return i === value.length - 1;
    }
    return false;
}
// `ontoColor` accepts only what the blend engine (`Color.fromString`) can render, plus a `var(--…)`; the browser-backed
// `color` validator would admit `lab()` etc. that `Color.fromString` then throws on, silently mis-colouring.
const ontoColorValidator = attachDescription(
    (value: unknown) => typeof value === 'string' && (isColorVar(value) || Color.validColorString(value)),
    'a literal color or var()'
);
const colorRefDef = attachDescription(
    optionsDefs<AgColorRefMixOnto & AgColorRefMixOntoColor>({
        ref: themeParamsValidator,
        mix: positiveNumber, // mix is silently clamped to 0-1 ratio to match Grid
        onto: themeParamsValidator,
        ontoColor: ontoColorValidator,
    }),
    'a color ref'
);
const colorRefMixOnto = attachDescription((value: unknown) => {
    return !isObject(value) || !('onto' in value || 'ontoColor' in value) || 'mix' in value;
}, 'where a color ref with [onto] or [ontoColor] must also have [mix]');
const colorRef = and(colorRefDef, colorRefMixOnto);

// A nested object schema strips unknown keys but still passes, so an operator would reduce to `{}` rather than fail.
const hasKey = (key: string) => (value: unknown) => !isObject(value) || key in value;
const colorRefWithRef = and(hasKey('ref'), colorRef);

// `themeOperator` validator is required by the preset modules which perform a validation of the overrides before
// processing the private operators.
export const colorOrRef = or(color, themeOperator, colorRefWithRef);

// For `theme.params`, where only the public `ref` form is supported.
export const colorOrRefNoOperator = or(color, colorRefWithRef);

const colorStop = optionsDefs<AgGradientColorStop>({ color: colorOrRef, stop: ratio }, '');
export const colorStopsOrderValidator = attachDescription((value) => {
    let lastStop = -Infinity;
    for (const item of value as AgGradientColorStop[]) {
        if (item?.stop != null) {
            if (item.stop < lastStop) {
                return false;
            }
            lastStop = item.stop;
        }
    }
    return true;
}, 'colour stops to be defined in ascending order');
export const gradientColorStops = and(arrayLength(2), arrayOf(colorStop), colorStopsOrderValidator);

const colorScaleColorStop = optionsDefs<AgColorScaleColorStop>(
    { color: required(colorOrRef), stop: numericValue, name: string },
    'a color scale color stop'
);
export const colorScaleOptionsDef = optionsDefs<AgColorScale>(
    {
        fills: and(arrayLength(2), arrayOf(colorScaleColorStop), colorStopsOrderValidator),
        domain: and(
            arrayLength(2),
            arrayOf(numericValue),
            attachDescription(
                // Mixed bigint/number comparison is safe — only arithmetic mixing throws.
                (value) => (value as AgNumericValue[])[0] <= (value as AgNumericValue[])[1],
                'domain to be in ascending order'
            )
        ),
        mode: union('continuous', 'discrete'),
        missingDataFill: colorOrRef,
    },
    'a colour scale configuration'
);

const gradientBounds = union('axis', 'item', 'series');

const gradientStrictDefs: OptionsDefs<AgGradientColorStrict> = {
    type: required(constant('gradient')),
    colorStops: required(gradientColorStops),
    rotation: number,
    // @ts-expect-error undocumented option
    gradient: undocumented(union('linear', 'radial', 'conic')),
    bounds: undocumented(gradientBounds),
    reverse: undocumented(boolean),
    colorSpace: undocumented(union('rgb', 'oklch')),
};
export const gradientStrict = optionsDefs<AgGradientColorStrict>(
    gradientStrictDefs,
    'a gradient object with colour stops'
);

export const strokeOptionsDef: OptionsDefs<StrokeOptions> = {
    stroke: colorOrRef,
    strokeWidth: positiveNumber,
    strokeOpacity: ratio,
};

export const fillGradientDefaults = optionsDefs<InternalAgGradientColor>({
    type: required(constant('gradient')),
    gradient: required(union('linear', 'radial', 'conic')),
    bounds: required(gradientBounds),
    colorStops: required(or(gradientColorStops, and(arrayLength(2), arrayOf(colorOrRef)))),
    rotation: required(number),
    reverse: required(boolean),
    colorSpace: required(union('rgb', 'oklch')),
});

export const fillPatternDefaults = optionsDefs<InternalAgPatternColor>({
    type: required(constant('pattern')),
    pattern: required(
        union(
            'vertical-lines',
            'horizontal-lines',
            'forward-slanted-lines',
            'backward-slanted-lines',
            'vertical-dashed-lines',
            'horizontal-dashed-lines',
            'waves',
            'crosshatch',
            'zigzag',
            'circles',
            'hollow-circles',
            'squares',
            'triangles',
            'diamonds',
            'stars',
            'hearts',
            'crosses',
            'polka-dots'
        )
    ),
    path: stringLength(2),
    width: required(positiveNumber),
    height: required(positiveNumber),
    fill: required(colorOrRef),
    fillOpacity: required(ratio),
    backgroundFill: required(colorOrRef),
    backgroundFillOpacity: required(ratio),
    padding: required(positiveNumber),
    rotation: required(number),
    scale: required(positiveNumber),
    stroke: required(colorOrRef),
    strokeWidth: required(positiveNumber),
    strokeOpacity: required(ratio),
});

export const fillImageDefaults = optionsDefs<InternalAgImageFill>({
    type: required(constant('image')),
    url: string,
    width: positiveNumber,
    height: positiveNumber,
    rotation: required(number),
    backgroundFill: required(colorOrRef),
    backgroundFillOpacity: ratio,
    fit: required(union('stretch', 'contain', 'cover')),
    repeat: required(union('repeat', 'repeat-x', 'repeat-y', 'no-repeat')),
});

const colorObjectDefs: OptionsDefs<Exclude<AgColorType, CssColor>> = {
    // @ts-expect-error undocumented option
    gradient: {
        colorStops: gradientColorStops,
        rotation: number,
        gradient: undocumented(union('linear', 'radial', 'conic')),
        bounds: undocumented(gradientBounds),
        reverse: undocumented(boolean),
        colorSpace: undocumented(union('rgb', 'oklch')),
    },
    pattern: {
        pattern: union(
            'vertical-lines',
            'horizontal-lines',
            'forward-slanted-lines',
            'backward-slanted-lines',
            'vertical-dashed-lines',
            'horizontal-dashed-lines',
            'waves',
            'crosshatch',
            'zigzag',
            'circles',
            'hollow-circles',
            'squares',
            'triangles',
            'diamonds',
            'stars',
            'hearts',
            'crosses',
            'polka-dots'
        ),
        path: stringLength(2),
        width: positiveNumber,
        height: positiveNumber,
        rotation: number,
        scale: positiveNumber,
        fill: colorOrRef,
        fillOpacity: ratio,
        backgroundFill: colorOrRef,
        backgroundFillOpacity: ratio,
        ...strokeOptionsDef,
        padding: undocumented(positiveNumber),
    },
    image: {
        url: required(string),
        backgroundFill: colorOrRef,
        backgroundFillOpacity: ratio,
        width: positiveNumber,
        height: positiveNumber,
        fit: union('stretch', 'contain', 'cover', 'none'),
        repeat: union('repeat', 'repeat-x', 'repeat-y', 'no-repeat'),
        rotation: number,
    },
    solid: {
        fill: colorOrRef,
        fillOpacity: ratio,
    },
};
const colorObject = typeUnion<Exclude<AgColorType, AgCssColorOrRef>>(colorObjectDefs as any, 'a color object');

// `themeOperator` validator is required by the preset modules which perform a validation of the overrides before
// processing the private operators.
export const colorUnion = or(color, optionsDefs(colorObject, 'a color object'), themeOperator, colorRefWithRef);
export const simpleColorUnion = or(color, optionsDefs(colorObject, 'a color object'));

export const fillOptionsDef: OptionsDefs<FillOptions> = {
    fill: colorUnion,
    fillOpacity: ratio,
    ...undocumentedDefs({
        fillGradientDefaults: fillGradientDefaults,
        fillPatternDefaults: fillPatternDefaults,
        fillImageDefaults: fillImageDefaults,
    }),
};

export const fillCssOptionsDef: OptionsDefs<FillCssOptions> = {
    fill: colorOrRef,
    fillOpacity: ratio,
};

export const lineDash = or(arrayOf(positiveNumber), union(...Object.keys(LINE_DASH_PATTERNS)));

export const lineDashOptionsDef: OptionsDefs<LineDashOptions> = {
    lineDash,
    lineDashOffset: number,
};

/** `itemPadding` for every series that draws labels inside its items, and only those. */
export const itemPaddingOptionsDef: OptionsDefs<ItemPaddingOptions> = {
    itemPadding: number,
};

export const barHighlightOptionsDef: OptionsDefs<AgBarHighlightStyleOptions> = {
    ...fillOptionsDef,
    ...strokeOptionsDef,
    ...lineDashOptionsDef,
    opacity: ratio,
    cornerRadius: positiveNumber,
};

export const lineHighlightOptionsDef: OptionsDefs<AgLineHighlightStyleOptions> = {
    ...strokeOptionsDef,
    ...lineDashOptionsDef,
    opacity: ratio,
};

export const shapeHighlightOptionsDef: OptionsDefs<AgHighlightStyleOptions> = {
    ...fillOptionsDef,
    ...strokeOptionsDef,
    ...lineDashOptionsDef,
    opacity: ratio,
};

export const shapeSelectionOptionsDef: OptionsDefs<AgSelectionStyleOptions> = shapeHighlightOptionsDef;

export const markerHighlightOptionsDef: OptionsDefs<AgMarkerHighlightStyleOptions> = {
    ...shapeHighlightOptionsDef,
    size: positiveNumber,
};

export const lineMarkerHighlightOptionsDef: OptionsDefs<AgLineMarkerHighlightStyleOptions> = {
    ...lineHighlightOptionsDef,
    size: positiveNumber,
};

export const selectionContainmentValidator = strictUnion<AgSelectionContainment>()('any', 'all');

export function highlightOptionsDef<T>(itemHighlightOptionsDef: T) {
    return {
        enabled: boolean,
        range: union('tooltip', 'node'),
        highlightedItem: itemHighlightOptionsDef,
        unhighlightedItem: itemHighlightOptionsDef,
    };
}

export function selectionOptionsDef<T>(itemSelectionOptionsDef: T) {
    return {
        enabled: boolean,
        containment: selectionContainmentValidator,
        selectedItem: itemSelectionOptionsDef,
        unselectedItem: itemSelectionOptionsDef,
        unselectedSeries: itemSelectionOptionsDef,
    };
}

export function multiSeriesHighlightOptionsDef<I, S>(itemHighlightOptionsDef: I, seriesHighlightOptionsDef: S) {
    return {
        enabled: boolean,
        range: union('tooltip', 'node'),
        highlightedItem: itemHighlightOptionsDef,
        unhighlightedItem: itemHighlightOptionsDef,
        highlightedSeries: seriesHighlightOptionsDef,
        unhighlightedSeries: seriesHighlightOptionsDef,
        bringToFront: boolean,
    };
}

export const shapeSegmentOptions: OptionsDefs<AgSeriesShapeSegmentOptions> = {
    start: defined,
    stop: defined,
    ...strokeOptionsDef,
    ...fillOptionsDef,
    ...lineDashOptionsDef,
};

export const lineSegmentOptions: OptionsDefs<AgSeriesLineSegmentOptions> = {
    start: defined,
    stop: defined,
    ...strokeOptionsDef,
    ...lineDashOptionsDef,
};

export const shapeSegmentation = optionsDefs<AgSeriesSegmentation<AgSeriesShapeSegmentOptions>>(
    {
        enabled: boolean,
        key: required(union('x', 'y')),
        segments: arrayOfDefs<AgSeriesShapeSegmentOptions>(shapeSegmentOptions, 'path segments array'),
    },
    'a segmentation object',
    true
);

export const lineSegmentation = optionsDefs<AgSeriesSegmentation<AgSeriesLineSegmentOptions>>(
    {
        enabled: boolean,
        key: required(union('x', 'y')),
        segments: arrayOfDefs<AgSeriesLineSegmentOptions>(lineSegmentOptions, 'path segments array'),
    },
    'a segmentation object',
    true
);

export const googleFont = optionsDefs<GoogleFontFamily>({ googleFont: string }, 'google font');
const googleFontWithKey = and(hasKey('googleFont'), googleFont);
export const fontFamilyFull = or(string, themeOperator, googleFontWithKey, arrayOf(or(string, googleFontWithKey)));

export const fontFamilyNoOperator = or(string, googleFontWithKey, arrayOf(or(string, googleFontWithKey)));
export const fontWeight = or(positiveNumber, union('normal', 'bold', 'bolder', 'lighter'));

export const fontOptionsDef: OptionsDefs<TextOptions> = {
    color: colorOrRef,
    fontFamily: fontFamilyFull,
    fontSize: positiveNumber,
    lineHeight: positiveNumberNonZero,
    fontStyle: union('normal', 'italic', 'oblique'),
    fontWeight: fontWeight,
};

export const textWrap = union('never', 'always', 'hyphenate', 'on-space');
export const textAlign = union('left', 'center', 'right', 'start', 'end');
export const verticalAlign = union('top', 'middle', 'bottom');

export const paddingOptions = optionsDefs<PaddingOptions>(
    { top: positiveNumber, right: positiveNumber, bottom: positiveNumber, left: positiveNumber },
    'padding object'
);
export const padding = or(positiveNumber, paddingOptions);

export const borderOptionsDef: OptionsDefs<BorderOptions> = {
    enabled: boolean,
    stroke: colorOrRef,
    strokeWidth: positiveNumber,
    strokeOpacity: ratio,
};

export const labelBoxOptionsDef: OptionsDefs<LabelBoxOptions> = {
    border: borderOptionsDef,
    cornerRadius: positiveNumber,
    padding,
    ...fillOptionsDef,
};
