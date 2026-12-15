import {
    CARTESIAN_AXIS_TYPE,
    Color,
    FILL_GRADIENT_LINEAR_KEYED_DEFAULTS,
    FILL_IMAGE_DEFAULTS,
    FILL_PATTERN_KEYED_DEFAULTS,
    GLOW_THEME_DEFAULTS,
    POLAR_AXIS_TYPE,
    SAFE_FILL_OPERATION,
    fillSolidDefaults,
    mergeDefaultsShallowOperations,
    safeFillOperation,
} from 'ag-charts-core';
import type {
    AgChartAllThemeParams,
    AgChartPrivateThemeParams,
    AgChartTheme,
    AgChartThemePalette,
    AgLineDashName,
    AgMarkerShape,
    AgPatternColor,
    AgPatternName,
    AgThemeOverrides,
    Operation,
    WithThemeParams,
} from 'ag-charts-types';

const OPAL_MARKER_SHAPES: AgMarkerShape[] = [
    'circle',
    'square',
    'triangle',
    'diamond',
    'cross',
    'star',
    'plus',
    'wye',
    'triangle-down',
    'hourglass',
];

// Lets Line, Area, Range Area and Radar series be told apart without colour.
const OPAL_LINE_DASHES: AgLineDashName[] = [
    'solid',
    'dash',
    'dot',
    'dash-dot',
    'long-dash',
    'long-dash-dot-dot',
    'dash-dot-dot',
    'long-dash-dot',
    'dash-long-dash',
    'long-dash-dash-dash',
];

const OPAL_PATTERNS: AgPatternName[] = [
    'forward-slanted-lines',
    'vertical-dashed-lines',
    'polka-dots',
    'backward-slanted-lines',
    'horizontal-dashed-lines',
    'waves',
    'zigzag',
    'circles',
    'crosshatch',
    'squares',
];

const PATTERN_STYLES: Partial<Record<AgPatternName, Partial<AgPatternColor>>> = {
    'polka-dots': { width: 8, height: 8, strokeWidth: 0 },
    waves: { width: 14 },
    squares: { width: 7, height: 7, strokeWidth: 0 },
    circles: { fillOpacity: 0 },
};

const SOLID_FILL_OPACITY = 0.2;
const OVERLAP_FILL_OPACITY = 0.6;
const BACKGROUND_FILL_OPACITY = 0.45;

/** Each series is a pattern in its stroke colour, tinted by its own fill colour in the background. */
function opalPatternFills(
    fills: Record<string, string>,
    strokes: Record<string, string>
): Array<string | AgPatternColor> {
    return Object.keys(fills).map((key, index) =>
        patternedFill(strokes[key], OPAL_PATTERNS[index % OPAL_PATTERNS.length], fills[key])
    );
}

function patternedFill<C extends string | Operation>(color: C, pattern: AgPatternName, backgroundFill: C) {
    return {
        type: 'pattern' as const,
        pattern,
        fill: color,
        fillOpacity: 1,
        stroke: color,
        strokeWidth: 1,
        strokeOpacity: 1,
        backgroundFill,
        backgroundFillOpacity: BACKGROUND_FILL_OPACITY,
        ...PATTERN_STYLES[pattern],
    };
}

function opalPalette(fills: Record<string, string>, strokes: Record<string, string>): AgChartThemePalette {
    return {
        fills: opalPatternFills(fills, strokes),
        markerShapes: OPAL_MARKER_SHAPES,
        lineDashes: OPAL_LINE_DASHES,
    };
}

const CONTROL_TARGET_SIZE = 24;
const FONT_SIZE = 14;
const TOOLBAR_BUTTON_SIZE = 34;
const BORDER_RADIUS = 0;
const CORNER_RADIUS = { cornerRadius: BORDER_RADIUS };

const LINE_MARKER_SIZE = 14;
const POINT_MARKER_SIZE = 10;
// Shared with legendMarkerSize so gauge target markers and legend markers stay the same size.
const TARGET_MARKER_SIZE = 18;

const SOLID_MARKER = { fill: SAFE_FILL_OPERATION };
const SCATTER_MARKER = { ...SOLID_MARKER, fillOpacity: SOLID_FILL_OPACITY, size: POINT_MARKER_SIZE };

const OVERLAP_FILL = { fillOpacity: OVERLAP_FILL_OPACITY };
// Dash patterns distinguish Line and Radar Line series; areas are told apart by their pattern fill instead.
const SOLID_LINE_DASH = { lineDash: 'solid' as const };
const HAS_COLOR_KEY: Operation = { $path: './colorKey' };

// A colour scale fills each marker by value at full opacity, so a tint would misrepresent it.
const MAP_MARKER_FILL_OPACITY: Operation = { $if: [HAS_COLOR_KEY, 1, SOLID_FILL_OPACITY] };
const MAP_MARKER = {
    ...SOLID_MARKER,
    fill: safeFillOperation('$mapPalette'),
    fillOpacity: MAP_MARKER_FILL_OPACITY,
    size: POINT_MARKER_SIZE,
};

// With markers off, the marker shape only styles the legend item, which then matches the area.
function areaLegendMarkerShape(markersEnabled: Operation): Operation {
    return { $if: [markersEnabled, { $palette: 'markerShape' }, 'square'] };
}

function areaLegendMarker(markersEnabled: Operation) {
    const fill: Operation = { $if: [markersEnabled, SAFE_FILL_OPERATION, { $path: '../fill' }] };
    const fillOpacity: Operation = { $if: [markersEnabled, 1, { $path: '../fillOpacity' }] };
    return { fill, fillOpacity, shape: areaLegendMarkerShape(markersEnabled), size: LINE_MARKER_SIZE };
}
const RADAR_AREA_MARKER = areaLegendMarker({ $path: './enabled' });
const RANGE_AREA_MARKER = areaLegendMarker({
    $or: [{ $path: '../item/low/marker/enabled' }, { $path: '../item/high/marker/enabled' }],
});

const NAVIGATOR_HANDLE = { width: CONTROL_TARGET_SIZE, height: CONTROL_TARGET_SIZE };

/**
 * The financial themes have no chart padding, so only the toolbar's spacing separates it from the series area. The
 * navigator handles are centred on the series area's edges, and a handle of `CONTROL_TARGET_SIZE` sticks out 6px further
 * than the default 12px one, so this much extra padding keeps the gap beside the toolbar the same as the default theme's.
 */
export const OPAL_FINANCIAL_COMMON_OVERRIDES: WithThemeParams<AgThemeOverrides>['common'] = {
    seriesArea: { padding: { left: (CONTROL_TARGET_SIZE - 12) / 2 } },
};

// Outlines each filled shape in its series colour, which meets 3:1 against the background.
const STROKE = { strokeWidth: 1 };

// Matches the stroke width Opal uses elsewhere (line, ohlc, candlestick, gauges).
const ERROR_BAR = { strokeWidth: 2 };

const BACKGROUND_STROKE: Operation = { $ref: 'chartBackgroundColor' };
const SEPARATOR_PRIMARY: Operation = { $foregroundBackgroundMix: 0.8 };
const SEPARATOR_SECONDARY: Operation = { $foregroundBackgroundMix: 0.5 };
const SEPARATOR_TERTIARY: Operation = { $foregroundBackgroundMix: 0.2 };

// Nightingale strokes in the background colour by default, which leaves no outline against it.
const NIGHTINGALE_STROKE = { ...STROKE, stroke: { $palette: 'stroke' } satisfies Operation };
// A colour scale fills each shape by value, so a series-colour outline would misrepresent it.
const MAP_SHAPE_STROKE: Operation = { $if: [HAS_COLOR_KEY, BACKGROUND_STROKE, { $mapPalette: 'stroke' }] };
const MAP_SERIES_STROKE = { ...STROKE, stroke: MAP_SHAPE_STROKE };

// Inside labels must meet 3:1 against the tinted series fill.
const SERIES_LABEL_INSIDE_FILL = {
    color: { $ref: 'textColor' },
    fill: { $ref: 'seriesLabelInsideBackgroundColor' },
    padding: { $ref: 'seriesLabelPadding' },
} as const;

// Mirrors waterfall's own `itemTheme().fill` switch, replacing only the default palette case with a pattern.
function waterfallPatternFill(key: 'altUp' | 'altDown', index: number, pattern: AgPatternName): Operation {
    return {
        $applySwitch: [
            { $path: 'type' },
            {
                $if: [
                    { $eq: [{ $palette: 'type' }, 'user-indexed'] },
                    { $path: [`/${index}`, { $palette: 'fill' }, { $palette: 'fills' }] },
                    patternedFill({ $palette: `${key}.stroke` }, pattern, { $palette: `${key}.fill` }),
                ],
            },
            ['gradient', FILL_GRADIENT_LINEAR_KEYED_DEFAULTS(key)],
            ['image', FILL_IMAGE_DEFAULTS],
            ['pattern', FILL_PATTERN_KEYED_DEFAULTS(key)],
            ['solid', fillSolidDefaults(FILL_PATTERN_KEYED_DEFAULTS(key))],
        ],
    } satisfies Operation;
}

// The original fib rainbow hues, darkened just enough to meet 4.5:1 against a white background.
export const FIBONACCI_STROKES_LIGHT = [
    '#747580',
    '#de3330',
    '#ac6509',
    '#4c8342',
    '#388271',
    '#268095',
    '#2a76d1',
    '#3068f9',
    '#de3330',
    '#913aac',
    '#d8375e',
];

// The original fib rainbow hues, lightened just enough to meet 4.5:1 against a black background.
export const FIBONACCI_STROKES_DARK = [
    '#797b86',
    '#e24c4a',
    '#f49d2d',
    '#65ab58',
    '#409682',
    '#4db9d2',
    '#5090dc',
    '#326af9',
    '#e24c4a',
    '#a84ec3',
    '#d93e64',
];

export const OPAL_NAVIGATOR_TRACK_FILL_OPACITY_LIGHT = 0.1;
export const OPAL_NAVIGATOR_TRACK_FILL_OPACITY_DARK = 0.2;

// Squares off every axis label and cross-line label box, matching `borderRadius`.
function opalAxisCornerRadii() {
    const crossLineRadii = { label: CORNER_RADIUS, crossLines: { label: CORNER_RADIUS } };
    const cartesian = Object.fromEntries(Object.values(CARTESIAN_AXIS_TYPE).map((type) => [type, crossLineRadii]));
    const polar = Object.fromEntries(Object.values(POLAR_AXIS_TYPE).map((type) => [type, crossLineRadii]));
    return { ...cartesian, ...polar };
}

function opalThemeOverrides(
    fibonacciStrokes: string[],
    navigatorTrackFillOpacity: number
): WithThemeParams<AgThemeOverrides> {
    return {
        common: {
            legend: {
                pagination: {
                    marker: { size: CONTROL_TARGET_SIZE },
                    inactiveStyle: {
                        fill: { $ref: 'buttonDisabledTextColor' },
                        stroke: { $ref: 'buttonDisabledTextColor' },
                    },
                },
            },
            navigator: {
                minHandle: NAVIGATOR_HANDLE,
                maxHandle: NAVIGATOR_HANDLE,
                track: { fillOpacity: navigatorTrackFillOpacity },
            },
            scrollbar: { thumb: { minSize: CONTROL_TARGET_SIZE } },
            zoom: { buttons: { visible: 'always', buttonSize: CONTROL_TARGET_SIZE } },
            ranges: { buttonSize: CONTROL_TARGET_SIZE },
            chartToolbar: { buttonSize: TOOLBAR_BUTTON_SIZE },
            title: CORNER_RADIUS,
            subtitle: CORNER_RADIUS,
            footnote: CORNER_RADIUS,
            seriesArea: CORNER_RADIUS,
            axes: opalAxisCornerRadii(),
            annotations: {
                // The chart and annotations toolbars share one widget but size each section independently.
                toolbar: { buttonSize: TOOLBAR_BUTTON_SIZE },
                optionsToolbar: { showActionButtons: true },
                line: { axisLabel: CORNER_RADIUS },
                'horizontal-line': { axisLabel: CORNER_RADIUS },
                'vertical-line': { axisLabel: CORNER_RADIUS },
                'disjoint-channel': { axisLabel: CORNER_RADIUS },
                'parallel-channel': { axisLabel: CORNER_RADIUS },
                'fibonacci-retracement': { axisLabel: CORNER_RADIUS, strokes: fibonacciStrokes },
                'fibonacci-retracement-trend-based': {
                    axisLabel: CORNER_RADIUS,
                    strokes: fibonacciStrokes,
                },
                callout: { axisLabel: CORNER_RADIUS },
                comment: { axisLabel: CORNER_RADIUS },
                note: { axisLabel: CORNER_RADIUS },
                text: { axisLabel: CORNER_RADIUS },
                arrow: { axisLabel: CORNER_RADIUS },
                'arrow-up': { axisLabel: CORNER_RADIUS },
                'arrow-down': { axisLabel: CORNER_RADIUS },
                'date-range': { axisLabel: CORNER_RADIUS },
                'price-range': { axisLabel: CORNER_RADIUS },
                'date-price-range': { axisLabel: CORNER_RADIUS },
                'quick-date-price-range': {
                    axisLabel: CORNER_RADIUS,
                    down: {
                        stroke: { $palette: 'down.stroke' },
                        fill: { $palette: 'down.fill' },
                        handle: { stroke: { $palette: 'down.stroke' } },
                        statistics: {
                            fill: { $palette: 'down.fill' },
                            color: { $ref: 'chartBackgroundColor' },
                        },
                    },
                },
            },
        },
        line: {
            series: { marker: { ...SOLID_MARKER, size: LINE_MARKER_SIZE }, strokeWidth: 2, errorBar: ERROR_BAR },
            legend: { item: { line: { length: 48 } } },
        },
        area: {
            series: {
                ...STROKE,
                ...OVERLAP_FILL,
                ...SOLID_LINE_DASH,
                marker: {
                    ...SOLID_MARKER,
                    size: LINE_MARKER_SIZE,
                    shape: areaLegendMarkerShape({ $path: './enabled' }),
                },
            },
            legend: { item: { showSeriesStroke: false, marker: { ...STROKE } } },
        },
        scatter: { series: { ...SCATTER_MARKER, errorBar: ERROR_BAR } },
        bubble: { series: { ...OVERLAP_FILL, minSize: POINT_MARKER_SIZE } },
        'range-area': {
            series: { ...OVERLAP_FILL, marker: RANGE_AREA_MARKER, ...STROKE, ...SOLID_LINE_DASH },
            legend: { item: { showSeriesStroke: false, marker: { ...STROKE } } },
        },
        'radar-line': { series: { marker: { ...SOLID_MARKER, size: LINE_MARKER_SIZE } } },
        'radar-area': {
            series: { ...OVERLAP_FILL, marker: RADAR_AREA_MARKER, ...STROKE, ...SOLID_LINE_DASH },
            legend: { item: { showSeriesStroke: false, marker: { ...STROKE } } },
        },
        bar: { series: { ...STROKE, errorBar: { ...ERROR_BAR, cap: { lengthRatio: 0.4 } } } },
        'range-bar': { series: STROKE },
        waterfall: {
            series: {
                item: {
                    positive: { ...STROKE, fill: waterfallPatternFill('altUp', 0, 'forward-slanted-lines') },
                    negative: { ...STROKE, fill: waterfallPatternFill('altDown', 1, 'backward-slanted-lines') },
                    total: { ...STROKE, fillOpacity: BACKGROUND_FILL_OPACITY },
                },
                line: { strokeWidth: 1 },
            },
        },
        heatmap: {
            series: {
                ...STROKE,
                stroke: BACKGROUND_STROKE,
                // Lower than other inside labels, to keep more of the cell colour visible.
                label: { ...SERIES_LABEL_INSIDE_FILL, fillOpacity: 6 / 7 },
            },
            axes: {
                category: { line: { enabled: false } },
                'grouped-category': { line: { enabled: false } },
            },
        },
        nightingale: { series: NIGHTINGALE_STROKE },
        'map-shape': {
            series: {
                ...MAP_SERIES_STROKE,
                label: SERIES_LABEL_INSIDE_FILL,
            },
        },
        'map-marker': { series: MAP_MARKER },
        pie: { series: STROKE },
        donut: { series: STROKE },
        'radial-bar': { series: STROKE },
        'radial-column': { series: STROKE },
        treemap: {
            series: {
                tile: {
                    label: SERIES_LABEL_INSIDE_FILL,
                    secondaryLabel: SERIES_LABEL_INSIDE_FILL,
                    ...STROKE,
                },
            },
        },
        sunburst: { series: { ...STROKE, label: SERIES_LABEL_INSIDE_FILL, secondaryLabel: SERIES_LABEL_INSIDE_FILL } },
        sankey: { series: { node: STROKE, link: STROKE } },
        chord: { series: { node: STROKE, link: STROKE } },
        funnel: { series: STROKE },
        'cone-funnel': {
            series: {
                strokeWidth: 2,
                strokes: [{ $ref: 'chartBackgroundColor' }],
                highlight: {
                    highlightedItem: { strokeWidth: 2, stroke: { $ref: 'foregroundColor' } },
                },
            },
        },
        pyramid: { series: STROKE },
        'radial-gauge': {
            bar: { strokeWidth: 2, stroke: SEPARATOR_PRIMARY },
            scale: { fill: { $foregroundBackgroundMix: 0.1 }, stroke: SEPARATOR_SECONDARY, ...STROKE },
            targets: { size: TARGET_MARKER_SIZE },
        },
        'linear-gauge': {
            bar: { strokeWidth: 2, stroke: SEPARATOR_PRIMARY },
            scale: { fill: { $foregroundBackgroundMix: 0.1 }, stroke: SEPARATOR_SECONDARY, ...STROKE },
            targets: { size: TARGET_MARKER_SIZE },
        },
        hlc: {
            series: {
                marker: { size: LINE_MARKER_SIZE },
                item: {
                    close: { lineDash: 'dot' },
                },
            },
        },
        ohlc: { series: { item: { up: { strokeWidth: 2 }, down: { strokeWidth: 2 } } } },
        candlestick: {
            series: {
                item: {
                    up: { strokeWidth: 2 },
                    down: { strokeWidth: 2, fillOpacity: SOLID_FILL_OPACITY },
                },
            },
        },
        organization: {
            series: {
                node: {
                    ...CORNER_RADIUS,
                    stroke: SEPARATOR_PRIMARY,
                    // Uniform: `getDirectionalPadding` already grows whichever edge the expander sits on.
                    padding: 12,
                    title: {
                        fontSize: { $rem: (FONT_SIZE + 4) / FONT_SIZE },
                    },
                    subtitle: {
                        fontSize: { $rem: (FONT_SIZE + 2) / FONT_SIZE },
                    },
                    labels: {
                        $apply: {
                            fontSize: { $rem: 1 },
                        },
                    },
                },
                link: {
                    interpolation: { type: 'step', ...CORNER_RADIUS },
                    stroke: SEPARATOR_SECONDARY,
                },
                expander: {
                    padding: 8,
                    strokeWidth: 2,
                    stroke: SEPARATOR_PRIMARY,
                    text: {
                        fontSize: { $rem: 1 },
                    },
                },
            },
        },
        'box-plot': {
            series: {
                glow: { fillOpacity: GLOW_THEME_DEFAULTS.fillOpacity },
            },
        },
    };
}

/** Applies the Opal palette and overrides beneath the user's own theme options. */
export function withOpalTheme(
    options: AgChartTheme,
    fills: Record<string, string>,
    strokes: Record<string, string>,
    fibonacciStrokes: string[],
    navigatorTrackFillOpacity: number
): AgChartTheme {
    return {
        ...options,
        palette: { ...opalPalette(fills, strokes), ...options.palette },
        overrides: mergeDefaultsShallowOperations(
            options.overrides,
            opalThemeOverrides(fibonacciStrokes, navigatorTrackFillOpacity)
        ),
    };
}

/** Applies theme overrides beneath the user's own, and beneath any already on `options` (e.g. from `withOpalTheme`). */
export function withCommonOverrides(
    options: AgChartTheme,
    common: WithThemeParams<AgThemeOverrides>['common']
): AgChartTheme {
    return {
        ...options,
        overrides: mergeDefaultsShallowOperations(options.overrides, { common }),
    };
}

export function mixHexColors(color: string, towards: string, ratio: number) {
    return Color.mix(Color.fromHexString(color), Color.fromHexString(towards), ratio).toHexString();
}

const CONTROL_BORDER_WIDTH = 2;

// Shared by light and dark so an annotation textbox's border stays visible against either background,
// rather than falling back to the base theme's fixed, low-contrast light-mode border.
export const OPAL_PRIVATE_THEME_PARAMETERS: WithThemeParams<AgChartPrivateThemeParams> = {
    annotationHandleColor: { $ref: 'backgroundColor' },
    annotationTextboxBackgroundColor: { $foregroundBackgroundMix: 0.1 },
    annotationTextboxBorderColor: SEPARATOR_PRIMARY,
    // The base theme's default is a fixed blue; Opal text annotations use the theme's text colour.
    annotationTextColor: { $ref: 'foregroundColor' },
};

export const OPAL_THEME_PARAMETERS = {
    axisLineColor: SEPARATOR_SECONDARY,
    gridLineColor: SEPARATOR_TERTIARY,
    fontFamily: [
        { googleFont: 'Atkinson Hyperlegible Next' },
        '-apple-system',
        'system-ui',
        '"Segoe UI"',
        'Roboto',
        '"Helvetica Neue"',
        'sans-serif',
    ],
    titleFontSize: FONT_SIZE + 6,
    fontSize: FONT_SIZE,
    borderColor: SEPARATOR_SECONDARY,
    borderRadius: BORDER_RADIUS,
    chromeBackgroundColor: { $foregroundBackgroundMix: 0.025 },
    focusShadow: '0 0 0 3px color-mix(in srgb, var(--ag-charts-accent-color) 75%, transparent)',
    inputPlaceholderTextColor: { $ref: 'subtleTextColor' },
    inputBorder: { color: SEPARATOR_PRIMARY, width: CONTROL_BORDER_WIDTH },
    buttonBorder: { color: SEPARATOR_PRIMARY, width: CONTROL_BORDER_WIDTH },
    buttonActiveBorder: { color: { $ref: 'accentColor' }, width: CONTROL_BORDER_WIDTH },
    buttonTextColor: { $ref: 'foregroundColor' },
    buttonActiveBackgroundColor: { $ref: 'accentColor' },
    buttonActiveTextColor: { $ref: 'backgroundColor' },
    buttonDisabledBackgroundColor: { $ref: 'backgroundColor' },
    buttonDisabledBorder: { color: { $foregroundBackgroundMix: 0.2 }, width: CONTROL_BORDER_WIDTH },
    buttonDisabledTextColor: SEPARATOR_SECONDARY,
    legendMarkerSize: TARGET_MARKER_SIZE,
    // Keeps the legend item's hit area at or above the WCAG 2.5.8 minimum target size (24px).
    legendLabelLineHeight: 1.79,
    legendItemVerticalPadding: 2,
    scrollbarThickness: 24,
    scrollbarTrackBorderRadius: BORDER_RADIUS,
    scrollbarTrackBackgroundColor: { $ref: 'backgroundColor' },
    scrollbarTrackBorder: { color: SEPARATOR_SECONDARY, width: 1 },
    scrollbarThumbBorderRadius: BORDER_RADIUS,
    scrollbarThumbBorder: { color: SEPARATOR_SECONDARY, width: 1 },
    scrollbarThumbBackgroundColor: SEPARATOR_SECONDARY,
    scrollbarThumbHoverBackgroundColor: SEPARATOR_SECONDARY,
    scrollbarThumbHoverBorder: { color: SEPARATOR_SECONDARY, width: CONTROL_BORDER_WIDTH },
    seriesLabelInsideTextColor: { $ref: 'textColor' },
    seriesLabelInsideBackgroundColor: { $opacity: [{ $ref: 'chartBackgroundColor' }, 0.7] },
    seriesLabelFontSize: FONT_SIZE,
    seriesLabelPadding: 2,
    axisLabelColor: { $ref: 'subtleTextColor' },
    axisTitleColor: { $ref: 'subtleTextColor' },
    axisTitleFontWeight: 500,
    navigatorHandleBorder: { color: SEPARATOR_PRIMARY, width: CONTROL_BORDER_WIDTH },
} satisfies Partial<WithThemeParams<AgChartAllThemeParams>>;
