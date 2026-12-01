import type {
    AgCartesianChartOptions,
    AgChartAllThemeParams,
    AgChartLabelFitOptions,
    AgChartLabelPlacementStyleOptions,
    AgGlowOptions,
    AgHighlightOptions,
    AgHighlightStyleOptions,
    AgLineDashName,
    AgMultiSeriesHighlightOptions,
    AgSelectionOptions,
    AgSelectionStyleOptions,
    AgSeriesSegmentation,
    AgSeriesTooltip,
    FontWeight,
    LabelBoxOptions,
    Operation,
    WithThemeParams,
} from 'ag-charts-types';

import { mapValues, mergeDefaults } from '../data/object';
import { Color } from '../format/color';
import type { DeepPartial } from '../types/global';
import { CARTESIAN_AXIS_TYPE, CARTESIAN_POSITION } from '../types/themeConstants';
import type {
    NormalisedDropShadowOptions,
    RequiredInternalAgGradientColor,
    RequiredInternalAgImageFill,
    RequiredInternalAgPatternColor,
} from './normalised/normalisedCommonOptions';

type CartesianAxis = Exclude<AgCartesianChartOptions['axes'], undefined>[0];

/** Spread undocumented theme defaults into a template; the `object` return type erases the keys so siblings stay validated. */
export function undocumentedThemeOptions(options: object): object {
    return options;
}

export const DIRECTION_SWAP_AXES: WithThemeParams<Record<string, CartesianAxis>> = {
    x: {
        position: CARTESIAN_POSITION.BOTTOM,
        type: {
            $if: [
                { $eq: [{ $path: ['/series/0/direction', undefined] }, 'horizontal'] },
                CARTESIAN_AXIS_TYPE.NUMBER,
                CARTESIAN_AXIS_TYPE.CATEGORY,
            ],
        },
    },
    y: {
        position: CARTESIAN_POSITION.LEFT,
        type: {
            $if: [
                { $eq: [{ $path: ['/series/0/direction', undefined] }, 'horizontal'] },
                CARTESIAN_AXIS_TYPE.CATEGORY,
                CARTESIAN_AXIS_TYPE.NUMBER,
            ],
        },
    },
};

/** `paletteOp` lets a map series read its index-shifted `$mapPalette` instead of the plain `$palette`. */
export function safeFillOperation(paletteOp: '$palette' | '$mapPalette' = '$palette'): any {
    return {
        $if: [
            {
                $or: [
                    { $isGradient: { [paletteOp]: 'fill' } },
                    { $isPattern: { [paletteOp]: 'fill' } },
                    { $isImage: { $value: '$1' } },
                ],
            },
            { [paletteOp]: 'fillFallback' },
            { [paletteOp]: 'fill' },
        ],
    };
}

export const SAFE_FILL_OPERATION: any = safeFillOperation();

export const SAFE_FILLS_OPERATION: any = {
    $if: [
        {
            $or: [
                { $isGradient: { $palette: 'fill' } },
                { $isPattern: { $palette: 'fill' } },
                { $isImage: { $value: '$1' } },
            ],
        },
        { $palette: 'fillsFallback' },
        { $palette: 'fills' },
    ],
};

export const SAFE_STROKE_FILL_OPERATION: any = {
    $if: [
        { $isGradient: { $palette: 'fill' } },
        { $palette: 'fillFallback' },
        {
            $if: [
                { $isPattern: { $palette: 'fill' } },
                { $path: ['/stroke', { $palette: 'fillFallback' }, { $palette: 'fill' }] },
                { $palette: 'fill' },
            ],
        },
    ],
};

export const SAFE_RANGE2_OPERATION: any = {
    $if: [
        {
            $or: [
                { $isGradient: { $palette: 'fill' } },
                { $isPattern: { $palette: 'fill' } },
                { $isImage: { $value: '$1' } },
            ],
        },
        [{ $palette: 'fillFallback' }, { $palette: 'fillFallback' }],
        { $palette: 'range2' },
    ],
};

export const FILL_GRADIENT_BLANK_DEFAULTS: RequiredInternalAgGradientColor = {
    type: 'gradient',
    gradient: 'linear',
    bounds: 'item',
    colorStops: [{ color: 'black' }],
    rotation: 0,
    reverse: false,
    colorSpace: 'rgb',
};

export const FILL_GRADIENT_LINEAR_DEFAULTS: WithThemeParams<RequiredInternalAgGradientColor> = {
    type: 'gradient',
    gradient: 'linear',
    bounds: 'item',
    colorStops: { $shallow: { $map: [{ color: { $value: '$1' } }, { $palette: 'gradient' }] } },
    rotation: 0,
    reverse: false,
    colorSpace: 'rgb',
};

export const FILL_GRADIENT_LINEAR_HIERARCHY_DEFAULTS: WithThemeParams<RequiredInternalAgGradientColor> = {
    ...FILL_GRADIENT_LINEAR_DEFAULTS,
    colorStops: {
        $shallow: [
            {
                color: {
                    $mix: [{ $path: ['/1', { $palette: 'fill' }, { $palette: 'hierarchyColors' }] }, 'black', 0.15],
                },
            },
            {
                color: {
                    $mix: [{ $path: ['/1', { $palette: 'fill' }, { $palette: 'hierarchyColors' }] }, 'white', 0.15],
                },
            },
        ],
    },
};

export const FILL_GRADIENT_LINEAR_SINGLE_DEFAULTS: WithThemeParams<RequiredInternalAgGradientColor> = {
    ...FILL_GRADIENT_LINEAR_DEFAULTS,
    colorStops: {
        $map: [{ color: { $value: '$1' } }, { $path: ['/0', undefined, { $palette: 'gradients' }] }],
    },
};

export const FILL_GRADIENT_LINEAR_KEYED_DEFAULTS = (
    key: 'up' | 'down' | 'altUp' | 'altDown' | 'neutral'
): WithThemeParams<RequiredInternalAgGradientColor> => ({
    ...FILL_GRADIENT_LINEAR_DEFAULTS,
    colorStops: {
        $shallow: {
            $if: [
                {
                    $or: [
                        { $isGradient: { $palette: `${key}.fill` } },
                        { $isPattern: { $palette: `${key}.fill` } },
                        { $isImage: { $palette: `${key}.fill` } },
                    ],
                },
                { $path: ['/colorStops', undefined, { $palette: `${key}.fill` }] },
                [
                    { color: { $mix: [{ $palette: `${key}.fill` }, 'black', 0.15] } },
                    { color: { $mix: [{ $palette: `${key}.fill` }, 'white', 0.15] } },
                ],
            ],
        },
    } as any,
});

export const FILL_GRADIENT_RADIAL_DEFAULTS: WithThemeParams<RequiredInternalAgGradientColor> = {
    type: 'gradient',
    gradient: 'radial',
    bounds: 'item',
    colorStops: { $shallow: { $map: [{ color: { $value: '$1' } }, { $palette: 'gradient' }] } },
    rotation: 0,
    reverse: false,
    colorSpace: 'rgb',
};

export const FILL_GRADIENT_RADIAL_REVERSED_DEFAULTS: WithThemeParams<RequiredInternalAgGradientColor> = {
    ...FILL_GRADIENT_RADIAL_DEFAULTS,
    reverse: true,
};

export const FILL_GRADIENT_RADIAL_SERIES_DEFAULTS: WithThemeParams<RequiredInternalAgGradientColor> = {
    ...FILL_GRADIENT_RADIAL_DEFAULTS,
    bounds: 'series',
};

export const FILL_GRADIENT_RADIAL_REVERSED_SERIES_DEFAULTS: WithThemeParams<RequiredInternalAgGradientColor> = {
    ...FILL_GRADIENT_RADIAL_DEFAULTS,
    bounds: 'series',
    reverse: true,
};

export const FILL_GRADIENT_CONIC_SERIES_DEFAULTS: WithThemeParams<RequiredInternalAgGradientColor> = {
    type: 'gradient',
    gradient: 'conic',
    bounds: 'series',
    colorStops: { $map: [{ color: { $value: '$1' } }, { $palette: 'gradient' }] },
    rotation: 0,
    reverse: false,
    colorSpace: 'rgb',
};

export const FILL_PATTERN_DEFAULTS: WithThemeParams<RequiredInternalAgPatternColor> = {
    type: 'pattern',
    pattern: 'forward-slanted-lines',
    width: {
        $isUserOption: [
            './height',
            { $path: './height' },
            { $switch: [{ $path: './pattern' }, 10, [['polka-dots'], 8], [['waves'], 14]] },
        ],
    },
    height: {
        $isUserOption: [
            './width',
            { $path: './width' },
            { $switch: [{ $path: './pattern' }, 10, [['polka-dots'], 8]] },
        ],
    },
    padding: 2,
    fill: {
        $if: [
            {
                $or: [{ $isGradient: { $palette: 'fill' } }, { $isImage: { $palette: 'fill' } }],
            },
            { $palette: 'fillFallback' },
            {
                $if: [
                    { $isPattern: { $palette: 'fill' } },
                    { $path: ['/fill', { $palette: 'fillFallback' }, { $palette: 'fill' }] },
                    { $palette: 'fill' },
                ],
            },
        ],
    },
    fillOpacity: 1,
    stroke: SAFE_STROKE_FILL_OPERATION,
    strokeOpacity: 1,
    strokeWidth: {
        $switch: [
            { $path: './pattern' },
            0,
            [['backward-slanted-lines', 'forward-slanted-lines', 'horizontal-lines', 'vertical-lines'], 4],
            [
                ['waves', 'hollow-circles', 'crosshatch', 'zigzag', 'horizontal-dashed-lines', 'vertical-dashed-lines'],
                2,
            ],
        ],
    },
    backgroundFill: 'none',
    backgroundFillOpacity: 1,
    rotation: 0,
    scale: 1,
};

export const FILL_PATTERN_SINGLE_DEFAULTS: WithThemeParams<RequiredInternalAgPatternColor> = {
    ...FILL_PATTERN_DEFAULTS,
    stroke: {
        $if: [
            { $isGradient: { $palette: 'fill' } },
            { $path: ['/0', undefined, { $palette: 'fillsFallback' }] },
            {
                $if: [
                    { $isPattern: { $palette: 'fill' } },
                    {
                        $path: [
                            '/stroke',
                            { $path: ['/0', undefined, { $palette: 'fillsFallback' }] },
                            { $path: ['/0', undefined, { $palette: 'fills' }] },
                        ],
                    },
                    { $path: ['/0', undefined, { $palette: 'fills' }] },
                ],
            },
        ],
    },
    fill: {
        $if: [
            {
                $or: [{ $isGradient: { $palette: 'fill' } }, { $isImage: { $palette: 'fill' } }],
            },
            { $path: ['/0', undefined, { $palette: 'fillsFallback' }] },
            {
                $if: [
                    { $isPattern: { $palette: 'fill' } },
                    {
                        $path: [
                            '/fill',
                            { $path: ['/0', undefined, { $palette: 'fillsFallback' }] },
                            { $path: ['/0', undefined, { $palette: 'fills' }] },
                        ],
                    },
                    { $path: ['/0', undefined, { $palette: 'fills' }] },
                ],
            },
        ],
    },
};

export const FILL_PATTERN_BLANK_DEFAULTS: RequiredInternalAgPatternColor = {
    type: 'pattern',
    pattern: 'forward-slanted-lines',
    width: 8,
    height: 8,
    padding: 1,
    fill: 'black',
    fillOpacity: 1,
    backgroundFill: 'white',
    backgroundFillOpacity: 1,
    stroke: 'black',
    strokeOpacity: 1,
    strokeWidth: 1,
    rotation: 0,
    scale: 1,
};

export const FILL_PATTERN_HIERARCHY_DEFAULTS: WithThemeParams<RequiredInternalAgPatternColor> = {
    ...FILL_PATTERN_DEFAULTS,
    fill: { $path: ['/1', { $palette: 'fill' }, { $palette: 'hierarchyColors' }] },
    stroke: { $path: ['/1', { $palette: 'fill' }, { $palette: 'hierarchyColors' }] },
};

export const FILL_PATTERN_KEYED_DEFAULTS = (
    key: 'up' | 'down' | 'altUp' | 'altDown' | 'neutral'
): WithThemeParams<RequiredInternalAgPatternColor> => ({
    ...FILL_PATTERN_DEFAULTS,
    stroke: {
        $if: [
            { $isGradient: { $palette: `${key}.fill` } },
            { $palette: 'fillFallback' },
            {
                $if: [
                    { $isPattern: { $palette: `${key}.fill` } },
                    { $path: ['/stroke', { $palette: 'fillFallback' }, { $palette: `${key}.fill` }] },
                    { $palette: `${key}.fill` },
                ],
            },
        ],
    },
});

/** A solid fill's defaults: the colour a pattern takes for its stroke, which is the palette colour for a plain fill. */
export const fillSolidDefaults = (pattern: { stroke: unknown }) => ({
    type: 'solid',
    fill: pattern.stroke,
    fillOpacity: 1,
});

export const FILL_IMAGE_DEFAULTS: WithThemeParams<RequiredInternalAgImageFill> = {
    type: 'image',
    backgroundFill: { $palette: 'fillFallback' },
    backgroundFillOpacity: 1,
    repeat: 'no-repeat',
    fit: 'contain',
    rotation: 0,
};

export const FILL_IMAGE_BLANK_DEFAULTS: RequiredInternalAgImageFill = {
    type: 'image',
    backgroundFill: 'black',
    backgroundFillOpacity: 1,
    rotation: 0,
    repeat: 'no-repeat',
    fit: 'contain',
    width: 8,
    height: 8,
};

export function getSequentialColors(colors: { [key: string]: string }) {
    return mapValues(colors, (value) => {
        const color = Color.fromString(value);
        return [Color.darken(color, 0.15).toString(), value, Color.lighten(color, 0.15).toString()];
    });
}

type SeriesLabelPlacement = 'inside' | 'outside';

const SERIES_LABEL_PLACEMENT_PARAMS = {
    inside: { color: 'seriesLabelInsideTextColor', background: 'seriesLabelInsideBackgroundColor' },
    outside: { color: 'seriesLabelOutsideTextColor', background: 'seriesLabelOutsideBackgroundColor' },
} as const;

// A defined `fill` switches label boxing on, so a fully transparent background, such as the `'transparent'` default,
// must resolve to no fill at all.
const seriesLabelBackground = (placement: SeriesLabelPlacement) => {
    const param = SERIES_LABEL_PLACEMENT_PARAMS[placement].background;
    return { $if: [{ $isTransparent: { $ref: param } }, undefined, { $ref: param }] };
};

const labelBoxingFillDefaults = (placement?: SeriesLabelPlacement): WithThemeParams<LabelBoxOptions> => ({
    fill: {
        $if: [
            {
                $and: [
                    { $eq: [{ $path: './fill/type' }, 'image'] },
                    { $isUserOption: ['./fill/backgroundFill', false, true] },
                ],
            },
            { backgroundFill: 'transparent' },
            placement == null ? undefined : seriesLabelBackground(placement),
        ],
    },
});

/** A theme param of the form `*Border`, which is either a `boolean` or a `{ color, width }` object. */
export type ThemeBorderParam = Extract<keyof AgChartAllThemeParams, `${string}Border`>;

type BorderOperand = Operation | string | number;

export interface ThemeBorderOptions {
    /** Value when the param is `true`. */
    on?: BorderOperand;
    /** Value when the param is `false`. */
    off?: BorderOperand;
    /** Value when the param is an object that leaves the member unset; without it the member is read as is. */
    unset?: BorderOperand;
}

interface ResolvedBorderOptions {
    on: BorderOperand;
    off: BorderOperand;
    unset?: BorderOperand;
}

function themeBorderMember(
    param: ThemeBorderParam,
    member: 'color' | 'width',
    { on, off, unset }: ResolvedBorderOptions
): Operation {
    const memberRef: Operation = { $ref: `${param}.${member}` };
    return {
        $isType: [
            { $ref: param },
            'boolean',
            { $if: [{ $ref: param }, on, off] },
            unset === undefined ? memberRef : { $isType: [memberRef, 'nullish', unset, memberRef] },
        ],
    };
}

/**
 * Resolves the colour of a `*Border` theme param. `true` gives `on` (default `borderColor`), `false` gives `off`
 * (default `on`), and an object gives its `color`, or `unset` if it has none.
 */
export function themeBorderColor(param: ThemeBorderParam, options: ThemeBorderOptions = {}): Operation {
    const { on = { $ref: 'borderColor' }, off = on, unset } = options;
    return themeBorderMember(param, 'color', { on, off, unset });
}

/**
 * Resolves the width of a `*Border` theme param. `true` gives `on` (default `borderWidth`), `false` gives `off`
 * (default `0`), and an object gives its `width`, or `unset` if it has none.
 */
export function themeBorderWidth(param: ThemeBorderParam, options: ThemeBorderOptions = {}): Operation {
    const { on = { $ref: 'borderWidth' }, off = 0, unset } = options;
    return themeBorderMember(param, 'width', { on, off, unset });
}

/** A ratio theme param: `lineHeight` or one of the form `*LineHeight`. */
export type ThemeLineHeightParam = Extract<keyof AgChartAllThemeParams, 'lineHeight' | `${string}LineHeight`>;

/** Declared in core so the theme templates' declaration files reference it relatively. */
export interface ThemeLineHeightOperation {
    $if: [
        { $ref: ThemeLineHeightParam },
        { $multiply: [{ $ref: ThemeLineHeightParam }, { $path: string }] },
        undefined,
    ];
}

/** Pixel `lineHeight` for a text element: the ratio `param` times the element's own `fontSize`, unset when the param is. */
export function themeLineHeight(param: ThemeLineHeightParam): ThemeLineHeightOperation {
    return { $if: [{ $ref: param }, { $multiply: [{ $ref: param }, { $path: './fontSize' }] }, undefined] };
}

const LABEL_BOXING_BORDER_DEFAULTS: WithThemeParams<Pick<LabelBoxOptions, 'border'>> = {
    border: {
        enabled: {
            $or: [{ $isUserOption: '../border' }, { $not: { $eq: [{ $ref: 'seriesLabelBorder' }, false] } }],
        },
        // `false` keeps the subtle border shown when a series enables `label.border`; `true` and objects follow borderColor/borderWidth.
        strokeWidth: themeBorderWidth('seriesLabelBorder', { off: 1, unset: { $ref: 'borderWidth' } }),
        stroke: themeBorderColor('seriesLabelBorder', {
            off: { $foregroundOpacity: 0.08 },
            unset: { $ref: 'borderColor' },
        }),
    },
};

export const LABEL_BOXING_DEFAULTS: WithThemeParams<LabelBoxOptions> = {
    ...labelBoxingFillDefaults(),
    ...LABEL_BOXING_BORDER_DEFAULTS,
    padding: { $ref: 'seriesLabelPadding' },
    cornerRadius: { $ref: 'seriesLabelBorderRadius' },
};

/**
 * Font weight for a series label whose default does not follow `fontWeight`. `seriesLabelFontWeight` applies only once it
 * differs from `fontWeight`, so the label keeps `fallback` until a theme sets the series label weight.
 */
export const seriesLabelFontWeightOr = (fallback: FontWeight | undefined): Operation => ({
    $if: [
        { $eq: [{ $ref: 'seriesLabelFontWeight' }, { $ref: 'fontWeight' }] },
        fallback,
        { $ref: 'seriesLabelFontWeight' },
    ],
});

/** `LABEL_BOXING_DEFAULTS` for a label that sits inside or outside its series shape, e.g. pie sector and callout labels. */
export const PLACED_LABEL_BOXING_DEFAULTS = (placement: SeriesLabelPlacement): WithThemeParams<LabelBoxOptions> => ({
    ...LABEL_BOXING_DEFAULTS,
    ...labelBoxingFillDefaults(placement),
});

/**
 * Top-level box defaults for placement-reactive labels. Box geometry (`cornerRadius`, `padding`,
 * fill and the border stroke geometry) lives here so a value set once at the top level applies to
 * both placements; `border.enabled` falls through to the placement blocks via
 * `LABEL_PLACEMENT_STYLE_DEFAULTS` (see there for the per-placement auto-enable precedence). The
 * placement blocks carry only user overrides plus conditional `color` and `fill` defaults (whose values
 * legitimately differ per inside/outside placement).
 */
export const LABEL_BOXING_TOP_LEVEL_DEFAULTS: WithThemeParams<LabelBoxOptions> = {
    ...labelBoxingFillDefaults(),
    ...LABEL_BOXING_BORDER_DEFAULTS,
    padding: { $ref: 'seriesLabelPadding' },
    cornerRadius: { $ref: 'seriesLabelBorderRadius' },
};

/**
 * Per-placement `border.enabled` default, applying only where the placement styles no border of its
 * own — any other border property set on a placement auto-enables it, whatever the top level says.
 */
const LABEL_PLACEMENT_BORDER_DEFAULTS: WithThemeParams<Pick<LabelBoxOptions, 'border'>> = {
    border: { enabled: { $path: '../../border/enabled' } },
};

/**
 * A series' `insideStyle`/`outsideStyle` theme block: the per-placement border default plus `color` and
 * `fill` from the placement's theme params where the user set no `label.color` / `label.fill`, since
 * placement keys beat top-level label keys.
 */
export const LABEL_PLACEMENT_STYLE_DEFAULTS = (
    placement: SeriesLabelPlacement,
    colorRef: keyof AgChartAllThemeParams = SERIES_LABEL_PLACEMENT_PARAMS[placement].color
): WithThemeParams<AgChartLabelPlacementStyleOptions> => ({
    ...LABEL_PLACEMENT_BORDER_DEFAULTS,
    color: { $isUserOption: ['../color', { $path: '../color' }, { $ref: colorRef }] },
    fill: { $if: [{ $isUserOption: '../fill' }, undefined, seriesLabelBackground(placement)] },
});

/**
 * Setting any one of `maxWidth`, `maxHeight`, `wrapping`, `truncate`, `minimumFontSize` or an
 * array-valued `placement`/`orientation` opts the label into overflow management, so the unset ones
 * resolve to a coherent set rather than leaving the label to overflow untouched. These are theme
 * defaults, so an explicit user value on any of them still wins.
 *
 * `wrapping` and `truncate` trigger off each other by presence rather than by value; reading either
 * by value would form a dependency cycle.
 */
export const LABEL_OVERFLOW_DEFAULTS: WithThemeParams<AgChartLabelFitOptions> = {
    wrapping: {
        $if: [
            {
                $or: [
                    { $isUserOption: [['./maxWidth', './maxHeight', './truncate', './minimumFontSize']] },
                    { $isType: [{ $path: './placement' }, 'array'] },
                    { $isType: [{ $path: './orientation' }, 'array'] },
                ],
            },
            'on-space',
            undefined,
        ],
    },
    truncate: {
        $if: [
            {
                $or: [
                    { $isUserOption: [['./maxWidth', './maxHeight', './wrapping', './minimumFontSize']] },
                    { $isType: [{ $path: './placement' }, 'array'] },
                    { $isType: [{ $path: './orientation' }, 'array'] },
                ],
            },
            true,
            undefined,
        ],
    },
};

/** Counterpart to {@link LABEL_OVERFLOW_DEFAULTS}, assigned to `label.collision.alwaysShow` one level deeper. */
export const LABEL_OVERFLOW_ALWAYS_SHOW: Operation = {
    $if: [
        {
            $or: [
                {
                    $isUserOption: [
                        ['../maxWidth', '../maxHeight', '../wrapping', '../truncate', '../minimumFontSize'],
                    ],
                },
                { $isType: [{ $path: '../placement' }, 'array'] },
                { $isType: [{ $path: '../orientation' }, 'array'] },
            ],
        },
        false,
        true,
    ],
};

/** `label.collision` for bar-like series, whose labels must also avoid other series' bars. */
export const BAR_LABEL_COLLISION_THEME = {
    threshold: 4,
    alwaysShow: LABEL_OVERFLOW_ALWAYS_SHOW,
    collideWith: { shapes: false },
};

/** The `unhighlightedItem` opacity of a series, which in `highlight.mode: 'shared'` is that of `unhighlightedSeries`. */
function sharedModeOpacity(singleModeOpacity: number): Operation {
    return {
        $if: [
            { $eq: [{ $circular: { $path: '/highlight/mode' } }, 'shared'] },
            { $path: '/series/$index/highlight/unhighlightedSeries/opacity' },
            singleModeOpacity,
        ],
    };
}

/**
 * The highlight style of a series with series states, whose other series dim to `unhighlightedSeries` opacity. The
 * other items of the hovered series dim to `unhighlightedItem` in `'single'` mode, and with the other series in `'shared'`.
 */
export function multiSeriesHighlightStyle(
    unhighlightedSeries: number,
    unhighlightedItem = 1
): WithThemeParams<AgMultiSeriesHighlightOptions<AgHighlightStyleOptions>> {
    return {
        enabled: { $circular: { $path: '/highlight/enabled' } },
        unhighlightedItem: { opacity: sharedModeOpacity(unhighlightedItem) },
        unhighlightedSeries: { opacity: unhighlightedSeries },
    };
}

export const MULTI_SERIES_HIGHLIGHT_STYLE = multiSeriesHighlightStyle(0.5);

export const MARKER_SERIES_HIGHLIGHT_STYLE = multiSeriesHighlightStyle(0.3);

export const PART_WHOLE_HIGHLIGHT_STYLE = multiSeriesHighlightStyle(0.5, 0.5);

/** The highlight style of a series without series states, whose other items dim to `unhighlightedItem` opacity. */
export function singleSeriesHighlightStyle(
    unhighlightedItem = 1
): WithThemeParams<AgHighlightOptions<AgHighlightStyleOptions>> {
    return {
        enabled: { $circular: { $path: '/highlight/enabled' } },
        unhighlightedItem: { opacity: unhighlightedItem },
    };
}

export const SINGLE_SERIES_HIGHLIGHT_STYLE = singleSeriesHighlightStyle();

/** Interaction defaults for series whose public options omit `showInLegend`. */
export const SERIES_INTERACTION_THEME_DEFAULTS = { cursor: 'default', nodeClickRange: 'exact' } as const;

/** The `strokeWidth` beside the `lineDash`, by which a stock dash name scales. */
const SIBLING_STROKE_WIDTH = { $path: './strokeWidth' } as const;

/** The `lineDash` theme default: the `defaultDash`, and the `strokeWidth` that a stock dash name scales by. */
export function lineDashThemeDefault(
    defaultDash: AgLineDashName | number[] | Operation | undefined,
    strokeWidth: Operation = SIBLING_STROKE_WIDTH
) {
    return { $applyLineDash: [defaultDash, strokeWidth] } satisfies Operation;
}

/** Solid, fully opaque stroke; the theme value every stroked element starts from. */
export const STROKE_STYLE_THEME_DEFAULTS = {
    strokeOpacity: 1,
    lineDash: lineDashThemeDefault('solid'),
    lineDashOffset: 0,
};

/** Default distance an in-item label keeps from its item's edges, whatever option a series reads it from. */
export const ITEM_PADDING_DEFAULT = 2;

/** `itemPadding` theme default, spread by every series that draws labels inside its items. */
export const ITEM_PADDING_THEME_DEFAULTS = { itemPadding: ITEM_PADDING_DEFAULT };

/**
 * A `lineDash` default whose set values (user, theme override or styler) layer over solid instead of the `defaultDash`,
 * so that no element of the default shows through a shorter array, as it would by index.
 */
export function solidLayeredLineDashThemeDefault(defaultDash: AgLineDashName | number[] | Operation) {
    return { $applyLineDash: [defaultDash, SIBLING_STROKE_WIDTH, 'solid'] } satisfies Operation;
}

/** A series stroke's `lineDash` default: the palette's pattern at the series index. */
export const PALETTE_LINE_DASH_THEME_DEFAULT = solidLayeredLineDashThemeDefault({ $palette: 'lineDash' });

/** {@link STROKE_STYLE_THEME_DEFAULTS} resolved, for styles built outside the theme. */
export const SOLID_STROKE_STYLE = { strokeOpacity: 1, lineDash: [0], lineDashOffset: 0 };

/** Font size, family and weight taken from the theme params; most text theme blocks spread this. */
export const FONT_THEME_DEFAULTS = {
    fontSize: { $ref: 'fontSize' },
    lineHeight: themeLineHeight('lineHeight'),
    fontFamily: { $ref: 'fontFamily' },
    fontWeight: { $ref: 'fontWeight' },
} as const;

/**
 * The fallback opacity goes with the fallback `fill` alone.
 * `_fillOpacitySet` is true for a user `fillOpacity`, and a `fill` alone leaves it at `fallbackFillOpacitySet`.
 */
function shadowFillTheme(
    fallbackFill: Operation | string,
    fallbackFillOpacity: Operation,
    fallbackFillOpacitySet?: Operation
) {
    return {
        fill: fallbackFill,
        fillOpacity: { $isUserOption: ['./fill', 1, fallbackFillOpacity] },
        _fillOpacitySet: {
            $isUserOption: [
                './fillOpacity',
                true,
                fallbackFillOpacitySet == null
                    ? undefined
                    : { $isUserOption: ['./fill', undefined, fallbackFillOpacitySet] },
            ],
        },
    } as const satisfies Record<string, Operation | string>;
}

/**
 * The `fill` and `fillOpacity` of an item's marker `shadow`, which start from those of the series' marker `shadow` at
 * `seriesShadowPath`, the theme values included.
 */
export function inheritedShadowFillTheme(seriesShadowPath: string) {
    return shadowFillTheme(
        { $path: `${seriesShadowPath}/fill` },
        { $path: `${seriesShadowPath}/fillOpacity` },
        { $path: `${seriesShadowPath}/_fillOpacitySet` }
    );
}

/** The `glow` of a part of a series, every field taken from the `glow` of the series at `seriesGlowPath`. */
export function inheritedGlowTheme(seriesGlowPath: string) {
    return {
        enabled: { $path: `${seriesGlowPath}/enabled` },
        fill: { $path: `${seriesGlowPath}/fill` },
        fillOpacity: { $path: `${seriesGlowPath}/fillOpacity` },
        blur: { $path: `${seriesGlowPath}/blur` },
        spread: { $path: `${seriesGlowPath}/spread` },
        gap: { $path: `${seriesGlowPath}/gap` },
    };
}

/** Disabled drop shadow; the theme value every series and marker `shadow` starts from. */
export const SHADOW_THEME_DEFAULTS = {
    enabled: false,
    ...shadowFillTheme('#000', { $ref: 'shadowFillOpacity' }),
    xOffset: 3,
    yOffset: 3,
    blur: 5,
} as const;

/** Disabled glow. It has no `fill`, as it takes the fill of the item that it surrounds. */
export const GLOW_THEME_DEFAULTS = {
    enabled: false,
    fillOpacity: 0.6,
    blur: 1,
    spread: 2,
    gap: 1,
} as const;

/** {@link GLOW_THEME_DEFAULTS} for items that sit against each other: a neutral `fill`, as a glow of the item's would be lost. */
export const NEUTRAL_GLOW_THEME_DEFAULTS = {
    enabled: false,
    fill: { $foregroundBackgroundMix: 0.6 },
    fillOpacity: 1,
    blur: 0,
    spread: 1,
    gap: 0,
} as const;

/** The `lineDash` default of a style that falls back to the series' when unset, such as a highlight bucket. */
export const UNSET_LINE_DASH_THEME_DEFAULT = lineDashThemeDefault(undefined, {
    $path: ['./strokeWidth', { $path: '/series/$index/strokeWidth' }],
});

/** The states of a selection, which each fall back to the series' `lineDash` when unset. */
export const SELECTION_LINE_DASH_STATES = ['selectedItem', 'unselectedItem', 'unselectedSeries'] as const;

/**
 * `style` with `lineDash` (or `within.lineDash`, e.g. a candlestick's `wick`) defaulted in each of its `states`, so that
 * a name set there resolves. Use for a highlight or selection that does not already spread {@link withGlowThemeDefaults}.
 */
export function withLineDashThemeDefaults<T extends object>(
    style: T,
    states: readonly string[],
    { within, lineDash = UNSET_LINE_DASH_THEME_DEFAULT }: { within?: string; lineDash?: Operation } = {}
): T {
    const result: Record<string, any> = { ...(style as Record<string, unknown>) };
    for (const state of states) {
        const current = result[state] ?? {};
        result[state] =
            within == null ? { ...current, lineDash } : { ...current, [within]: { ...current[within], lineDash } };
    }
    return result as T;
}

/** The highlight states of a series with only item states, and of a treemap group. */
export const ITEM_GLOW_BUCKETS = ['highlightedItem', 'unhighlightedItem'] as const;

/**
 * The highlight states of a series with series states as well. The item states inherit from these, so a `glow` set on
 * a series state reaches the items, as with every other highlight style field.
 */
export const SERIES_GLOW_BUCKETS = ['highlightedSeries', 'unhighlightedSeries'] as const;

/** The highlight states of a hierarchy series, where branch states take the place of the series states. */
export const BRANCH_GLOW_BUCKETS = ['highlightedBranch', 'unhighlightedBranch'] as const;

/**
 * Gives each of the `buckets` of a highlight theme, keeping what they hold, a `glow` whose `enabled` follows the series-level
 * `glow` at `seriesGlowPath`, so that its other options come from there. The `highlightedItem` glows unless the user sets
 * the `glow` of the `highlightedBranch`, if it is among `buckets`, or the series, which `glowOnHover: false` leaves to
 * follow it too. For a series whose highlight styles have no `lineDash` for {@link withGlowThemeDefaults} to default,
 * such as treemap and sunburst, whose `highlight` is beside the `glow`.
 */
export function withFollowedGlowThemeDefaults<T extends object>(
    highlight: T,
    buckets: readonly string[],
    seriesGlowPath: string,
    { glowOnHover = true }: Pick<GlowThemePaths, 'glowOnHover'> = {}
): T {
    const result: Record<string, unknown> = { ...(highlight as Record<string, unknown>) };
    const seriesEnabled = { $path: `${seriesGlowPath}/enabled` };
    const follow = (bucket: string, enabled: Operation) => {
        result[bucket] = { ...(result[bucket] as object | undefined), glow: { enabled } };
    };
    for (const bucket of buckets) follow(bucket, seriesEnabled);
    if (glowOnHover) {
        const seriesOrDefault: Operation = { $isUserOption: [seriesEnabled.$path, seriesEnabled, true] };
        const branchPath = buckets.includes('highlightedBranch')
            ? `${seriesGlowPath.replace(/glow$/, 'highlight')}/highlightedBranch/glow/enabled`
            : undefined;
        follow(
            'highlightedItem',
            branchPath == null
                ? seriesOrDefault
                : { $isUserOption: [branchPath, { $path: branchPath }, seriesOrDefault] }
        );
    }
    return result as T;
}

/**
 * The undocumented `highlight` key that holds, for each part of a series with a `glow` on several parts, keyed by its
 * position among the parts, whether the part's hovered item glows unless its `glow` sets otherwise. Only the theme
 * computes it: the leading underscore marks it as internal, and a value from the user is dropped as an unknown option.
 */
export const HOVER_GLOW_PART_DEFAULTS = '_hoverGlowDefaults';

export const hoverGlowPartKey = (index: number) => `part${index}`;

/** Where the `glow` that a highlight falls back to is in the theme. */
export interface GlowThemePaths {
    /**
     * The series-level `glow`, such as `marker.glow`. A series with a `glow` on more than one part, such as
     * the links and nodes of a flow, lists them all: a bucket's `enabled` is then left unset unless the user sets its `glow`.
     */
    readonly glow?: string | readonly string[];
    /** The `glow` that the parts of a multi-part `glow` inherit from, such as `marker.glow`. A user's `enabled` there turns off the default hover glow. */
    readonly inheritedGlow?: string;
    /**
     * Whether the highlighted item glows unless the user sets the series-level `glow`. Set to `false` for a series whose
     * highlighted item glows only when the series does.
     *
     * Default: `true`
     */
    readonly glowOnHover?: boolean;
}

/**
 * Gives each highlight bucket a `glow` whose `enabled` follows the one it falls back to, so that the bucket's other options
 * come from the series-level `glow`. A bucket with a `glow` of its own is enabled by it alone, as a user's `enabled` is
 * declared at that path; and a bucket without one has the series, on or off.
 *
 * A series with a `glow` on more than one part has no one value for a bucket without a `glow` of its own to follow, so
 * its `enabled` is left unset there, and each part keeps its own.
 *
 * The item buckets fall back to the `highlightedSeries` bucket if it is among `buckets`, and the others to the
 * series-level `glow`. `buckets` are the states of the series that the item states fall back to.
 */
export function withGlowThemeDefaults<T extends object>(
    highlight: T,
    buckets: readonly string[],
    { glow = '/series/$index/glow', inheritedGlow, glowOnHover = true }: GlowThemePaths = {}
): T {
    const result: Record<string, unknown> = { ...(highlight as Record<string, unknown>) };
    const glowPaths = typeof glow === 'string' ? [glow] : glow;
    const perPart = glowPaths.length > 1;
    const follow = (bucket: string, enabled: object) => {
        result[bucket] = {
            ...(result[bucket] as object | undefined),
            glow: { enabled: perPart ? { $isUserOption: ['./', enabled, undefined] } : enabled },
            lineDash: UNSET_LINE_DASH_THEME_DEFAULT,
        };
    };
    const enabledPaths = glowPaths.map((path) => ({ $path: `${path}/enabled` }));
    const seriesEnabled = enabledPaths.length === 1 ? enabledPaths[0] : { $or: enabledPaths };
    for (const bucket of buckets) {
        if (!ITEM_GLOW_BUCKETS.includes(bucket as (typeof ITEM_GLOW_BUCKETS)[number])) follow(bucket, seriesEnabled);
    }
    const seriesBucketPath = buckets.includes('highlightedSeries')
        ? '/series/$index/highlight/highlightedSeries/glow/enabled'
        : undefined;
    const itemEnabled = seriesBucketPath == null ? seriesEnabled : { $path: seriesBucketPath };
    for (const bucket of ITEM_GLOW_BUCKETS) follow(bucket, itemEnabled);
    if (glowOnHover && perPart) {
        // A part's hover default is lost where the user sets its `enabled`, or the `enabled` it inherits.
        const partDefault = (path: string): Operation => {
            const inherited: Operation | true =
                inheritedGlow == null ? true : { $if: [{ $isUserOption: `${inheritedGlow}/enabled` }, false, true] };
            return { $if: [{ $isUserOption: `${path}/enabled` }, false, inherited] };
        };
        // An object, not an array: `$index` in a path would resolve to the position in an array.
        result[HOVER_GLOW_PART_DEFAULTS] = Object.fromEntries(
            glowPaths.map((path, i) => [hoverGlowPartKey(i), partDefault(path)])
        );
    } else if (glowOnHover) {
        const userSet: Operation =
            seriesBucketPath == null
                ? { $isUserOption: enabledPaths[0].$path }
                : { $or: [{ $isUserOption: seriesBucketPath }, { $isUserOption: enabledPaths[0].$path }] };
        result.highlightedItem = {
            ...(result.highlightedItem as object),
            glow: { enabled: { $if: [userSet, itemEnabled, true] } },
        };
    }
    return result as T;
}

/** The offset-free shadow that casts a `glow`. A glow with no `fill` leaves it unset, for the shape to fill in. */
export function glowToShadow(glow: DeepPartial<AgGlowOptions> | undefined): NormalisedDropShadowOptions | undefined {
    if (glow?.enabled !== true) return;

    const { fill, fillOpacity, blur, spread, gap } = glow;
    if (blur == null) return;

    return { enabled: true, fill, fillOpacity, xOffset: 0, yOffset: 0, blur, spread, gap, glow: true };
}

/**
 * `style` without its `glow` and `shadow`, which the series casts and no item style or styler takes, so that neither
 * reaches them from a highlight style.
 */
export function withoutCasts<T extends object>(style: T): T {
    if (!('glow' in style) && !('shadow' in style)) return style;

    const { glow: _glow, shadow: _shadow, ...rest } = style as T & { glow?: unknown; shadow?: unknown };
    return rest as T;
}

/** The `glow` of the highlight `buckets`, earlier buckets taking precedence. */
export function mergeGlow(
    ...buckets: Array<{ glow?: DeepPartial<AgGlowOptions> } | undefined>
): DeepPartial<AgGlowOptions> | undefined {
    return mergeDefaults<DeepPartial<AgGlowOptions>>(...buckets.map((bucket) => bucket?.glow));
}

type SeriesTooltipTheme = WithThemeParams<Pick<AgSeriesTooltip<never>, 'range' | 'position' | 'interaction'>>;

/** Series tooltip defaults, following the chart `tooltip` range and position. */
export const SERIES_TOOLTIP_THEME: SeriesTooltipTheme = {
    range: {
        $if: [
            { $eq: [{ $path: ['/tooltip/range', 'exact'] }, 'area'] },
            'exact',
            { $path: ['/tooltip/range', 'exact'] },
        ],
    },
    position: {
        anchorTo: { $path: ['/tooltip/position/anchorTo', 'pointer'] },
        placement: { $path: ['/tooltip/position/placement', undefined] },
        xOffset: { $path: ['/tooltip/position/xOffset', 0] },
        yOffset: { $path: ['/tooltip/position/yOffset', 0] },
        // Chart-anchored tooltips sit flush; pointer/node use a 12px gap.
        offset: {
            $path: ['/tooltip/position/offset', { $if: [{ $eq: [{ $path: './anchorTo' }, 'chart'] }, 0, 12] }],
        },
    },
    interaction: { enabled: false },
};

/** Tooltip defaults for series that pick the nearest datum unless the chart sets `tooltip.range`. */
export const NEAREST_TOOLTIP_THEME: SeriesTooltipTheme = {
    ...SERIES_TOOLTIP_THEME,
    range: { $path: ['/tooltip/range', 'nearest'] },
};

/** Tooltip defaults for marker series: the nearest datum, even for an `area` chart range, anchored to its node. */
export const NEAREST_NODE_TOOLTIP_THEME: SeriesTooltipTheme = {
    ...SERIES_TOOLTIP_THEME,
    range: {
        $if: [
            { $eq: [{ $path: ['/tooltip/range', 'nearest'] }, 'area'] },
            'nearest',
            { $path: ['/tooltip/range', 'nearest'] },
        ],
    },
    position: {
        ...SERIES_TOOLTIP_THEME.position,
        anchorTo: { $path: ['/tooltip/position/anchorTo', 'node'] },
    },
};

/** A `fill` switched on its `type`: solid `defaultFill`, or `gradient`, image or pattern defaults. */
export function fillThemeTemplate(gradient: unknown, defaultFill: unknown = { $palette: 'fill' }) {
    return {
        $applySwitch: [
            { $path: 'type' },
            defaultFill,
            ['gradient', gradient],
            ['image', FILL_IMAGE_DEFAULTS],
            ['pattern', FILL_PATTERN_DEFAULTS],
            ['solid', fillSolidDefaults(FILL_PATTERN_DEFAULTS)],
        ],
    };
}

/** Per-item {@link fillThemeTemplate} for an `$applyCycle` over palette `fills`, where `$1` is the cycled colour. */
export function cycledFillThemeTemplate(gradient: unknown, pattern: { stroke: unknown } = FILL_PATTERN_DEFAULTS) {
    return {
        $applySwitch: [
            { $path: ['/type', undefined, { $value: '$1' }] },
            { $value: '$1' },
            ['gradient', gradient],
            ['pattern', pattern],
            ['solid', fillSolidDefaults(pattern)],
            ['image', FILL_IMAGE_DEFAULTS],
        ],
    };
}

/** Series-level defaults every migrated series module spreads into its `themeTemplate.series`. */
export const COMMON_SERIES_THEME_DEFAULTS = { ...SERIES_INTERACTION_THEME_DEFAULTS, showInLegend: true } as const;

/** Per-type interpolation defaults keyed off the resolved `type`; `defaultType` may itself be an operation. */
export function interpolationThemeTemplate(defaultType: unknown = 'linear') {
    return {
        $applySwitch: [
            { $path: ['type', defaultType] },
            {},
            ['linear', { type: 'linear' }],
            ['smooth', { type: 'smooth', tension: 1 }],
            ['step', { type: 'step', position: 'end' }],
        ],
    };
}

/** The selection style of a series: unselected items dim to `unselectedItem` opacity, series to `unselectedSeries`; a `null` `selectedItemOpacity` leaves it unset. */
export function seriesSelectionTheme(
    unselectedItem: number,
    unselectedSeries = unselectedItem,
    selectedItemOpacity: number | null = 1
): WithThemeParams<AgSelectionOptions<AgSelectionStyleOptions>> {
    return {
        enabled: { $path: ['/selection/enabled', false] },
        containment: { $path: ['/selection/containment', 'any'] },
        selectedItem: {
            strokeWidth: 2,
            ...(selectedItemOpacity == null ? undefined : { opacity: selectedItemOpacity }),
            lineDash: UNSET_LINE_DASH_THEME_DEFAULT,
        },
        unselectedItem: {
            opacity: unselectedItem,
            lineDash: UNSET_LINE_DASH_THEME_DEFAULT,
        },
        unselectedSeries: {
            opacity: unselectedSeries,
            lineDash: UNSET_LINE_DASH_THEME_DEFAULT,
        },
    };
}

export const SERIES_SELECTION_THEME = seriesSelectionTheme(0.5);

export const MARKER_SERIES_SELECTION_THEME = seriesSelectionTheme(0.3);

/** A floating legend is filled by default; one that is not floating is only once `legendBackgroundColor` is set. */
export const LEGEND_BACKGROUND_FILL: Operation = {
    $if: [
        { $or: [{ $path: ['./position/floating', false] }, { $isUserParam: 'legendBackgroundColor' }] },
        { $ref: 'legendBackgroundColor' },
        'transparent',
    ],
};

export const LEGEND_CONTAINER_THEME: any = {
    border: {
        enabled: { $isType: [{ $ref: 'legendBorder' }, 'boolean', { $ref: 'legendBorder' }, true] },
        // A border enabled through the legend options still resolves its stroke and width when `legendBorder` is false.
        stroke: themeBorderColor('legendBorder', { unset: { $ref: 'borderColor' } }),
        strokeOpacity: 1,
        strokeWidth: themeBorderWidth('legendBorder', { off: { $ref: 'borderWidth' }, unset: { $ref: 'borderWidth' } }),
    },
    cornerRadius: { $ref: 'legendBorderRadius' },
    fillOpacity: 1,
    padding: {
        $if: [
            {
                $or: [
                    { $eq: [{ $path: './border/enabled' }, true] },
                    { $isUserOption: ['./fill', true, false] },
                    { $isUserParam: 'legendBackgroundColor' },
                ],
            },
            { $ref: 'legendPadding' },
            0,
        ],
    },
};

export const SEGMENTATION_DEFAULTS: WithThemeParams<AgSeriesSegmentation> = {
    enabled: false,
    key: 'x',
    segments: {
        $apply: {
            fill: fillThemeTemplate(FILL_GRADIENT_LINEAR_DEFAULTS, { $path: '../../../fill' }),
            stroke: { $path: '../../../stroke' },
            fillOpacity: { $path: '../../../fillOpacity' },
            strokeWidth: {
                $isUserOption: [
                    './stroke',
                    {
                        $isUserOption: [
                            '../../../strokeWidth',
                            { $path: '../../../strokeWidth' },
                            {
                                $if: [
                                    { $greaterThan: [{ $path: '../../../strokeWidth' }, 0] },
                                    { $path: '../../../strokeWidth' },
                                    2,
                                ],
                            },
                        ],
                    },
                    { $path: '../../../strokeWidth' },
                ],
            },
            strokeOpacity: { $path: '../../../strokeOpacity' },
            lineDash: solidLayeredLineDashThemeDefault({ $path: '../../../lineDash' }),
            lineDashOffset: { $path: '../../../lineDashOffset' },
        },
    },
};

/**
 * Theme defaults for `highlight.mode` and `tooltip.mode`. When only one of them is set, the other follows it
 * (a `'compact'` tooltip gives `'single'` highlighting); otherwise both resolve to `'single'`. Each `$path` to the
 * other option is guarded by `$isUserOption` so that neither default can resolve through the other.
 */
export const INTERACTION_MODE_THEME_DEFAULTS: { highlightMode: Operation; tooltipMode: Operation } = {
    highlightMode: {
        $isUserOption: [
            '/tooltip/mode',
            { $if: [{ $eq: [{ $path: '/tooltip/mode' }, 'shared'] }, 'shared', 'single'] },
            'single',
        ],
    },
    tooltipMode: {
        $isUserOption: ['/highlight/mode', { $path: '/highlight/mode' }, 'single'],
    },
};
