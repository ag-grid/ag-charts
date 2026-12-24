import { LineSeriesModule, VERSION } from 'ag-charts-community';
import {
    FONT_SIZE_RATIO,
    HOVER_GLOW_PART_DEFAULTS,
    type OptionsDefs,
    type PresetModuleDefinition,
    SAFE_STROKE_FILL_OPERATION,
    array,
    boolean,
    defined,
    hoverGlowPartKey,
    interpolationThemeTemplate,
    optionsDefs,
    or,
    positiveNumber,
    positiveNumberNonZero,
    ratio,
    required,
    string,
    themeLineHeight,
    undocumentedDefs,
    union,
} from 'ag-charts-core';
import type { AgBaseFinancialPresetOptions, AgLastPriceLineOptions, AgPriceVolumePreset } from 'ag-charts-types';

import { lastPriceLineStyleDefs } from '../../features/annotations/annotationOptionsDefs';
import { AxisInsetValueModule } from '../../features/axis-inset-value/axisInsetValueModule';
import { ChartToolbarModule } from '../../features/chart-toolbar/chartToolbarModule';
import { StatusBarModule } from '../../features/status-bar/statusBarModule';
import { CandlestickSeriesModule } from '../../series/candlestick/candlestickModule';
import { RangeBarSeriesModule } from '../../series/range-bar/rangeBarModule';
import { basePresetOptionsDefs } from '../presetCommonOptions';
import { volumeProfileBarsOptionsDef, volumeProfileTotalSegmentOptionsDef } from '../volume-profile/volumeProfile';
import { priceVolume } from './priceVolumePreset';
import { annotationsTheme } from './priceVolumePresetTheme';

const priceVolumeOptionsDef: OptionsDefs<AgPriceVolumePreset & AgBaseFinancialPresetOptions> = {
    chartType: union('candlestick', 'hollow-candlestick', 'ohlc', 'line', 'step-line', 'hlc', 'high-low'),
    dateKey: string,
    openKey: string,
    highKey: string,
    lowKey: string,
    closeKey: string,
    volumeKey: string,
    navigator: boolean,
    volume: boolean,
    lastPriceLine: or(boolean, optionsDefs<AgLastPriceLineOptions>(lastPriceLineStyleDefs)),
    volumeProfile: {
        enabled: boolean,
        data: required(array),
        priceKey: string,
        upKey: required(string),
        downKey: required(string),
        ...volumeProfileBarsOptionsDef,
        placement: union('left', 'right'),
        widthRatio: ratio,
        totalSegment: volumeProfileTotalSegmentOptionsDef,
    },
    tickSize: positiveNumberNonZero,
    rangeButtons: boolean,
    statusBar: boolean,
    toolbar: boolean,
    zoom: boolean,
    sync: boolean,
    // Valid pass-through options
    theme: defined,
    container: defined,
    width: defined,
    height: defined,
    minWidth: defined,
    minHeight: defined,
    listeners: defined,
    initialState: defined,
    title: defined,
    data: array,
    dataIdKey: string,
    dataSource: defined,
    formatter: defined,
    enableRtl: boolean,
    suppressFieldDotNotation: boolean,
    locale: defined,
    touch: defined,
    ...basePresetOptionsDefs,
    ...undocumentedDefs({
        overrideDevicePixelRatio: positiveNumber,
        foreground: defined,
    }),
};

const NO_UNHIGHLIGHT_THEME = { unhighlightedItem: { opacity: 1 }, unhighlightedSeries: { opacity: 1 } };

// The hovered item glows only when its series does.
const HOVERED_ITEM_THEME = {
    glow: { enabled: { $path: '/series/$index/highlight/highlightedSeries/glow/enabled' } },
};

const NO_HOVER_EMPHASIS_THEME = { ...NO_UNHIGHLIGHT_THEME, highlightedItem: HOVERED_ITEM_THEME };

// The axis theme is taken from the first series' type, and series themes set `snap` over `common`, so this is applied
// to every series type the preset can put first.
const PRICE_AXIS_THEME = {
    // Crosshair options are themed rather than set by `create()`, so that theme overrides can turn them off.
    number: {
        crosshair: {
            enabled: true,
            snap: { $if: [{ $preset: 'tickSize' }, true, false] } as any,
            snapInterval: { $preset: 'tickSize' } as any,
        },
    },
    'ordinal-time': { crosshair: { enabled: true } },
};

export const PriceVolumePresetModule: PresetModuleDefinition<AgPriceVolumePreset & AgBaseFinancialPresetOptions> = {
    type: 'preset',
    name: 'price-volume',
    apiName: 'AgCharts.createFinancialChart',
    enterprise: true,
    dependencies: [ChartToolbarModule, StatusBarModule, AxisInsetValueModule],
    version: VERSION,

    options: priceVolumeOptionsDef,

    create: priceVolume,

    baseTheme: 'ag-financial',
    themeTemplate: {
        common: {
            title: { padding: 4 },
            chartToolbar: {
                enabled: { $preset: ['toolbar', true] } as any,
            },
            annotations: {
                ...annotationsTheme,
                // The default colours of the last price line, which takes the one for the last bar's direction
                lastPriceLine: { up: { $palette: 'up.stroke' }, down: { $palette: 'down.stroke' } } as any,
                axesButtons: {
                    ...annotationsTheme.axesButtons,
                    // @ts-expect-error undocumented option
                    snap: { $path: '/axes/y/crosshair/snap' },
                    snapInterval: { $path: '/axes/y/crosshair/snapInterval' },
                },
            },
            ranges: {
                enableOutOfRange: true,
                position: 'bottom-left',
                fontSize: { $rem: [FONT_SIZE_RATIO.MEDIUM, 'chromeFontSize'] },
                lineHeight: themeLineHeight('chromeLineHeight'),
                // @ts-expect-error undocumented option
                minSize: 34,
            },
            navigator: {
                height: 40,
                minHandle: {
                    height: { $ref: 'financialNavigatorHandleHeight' },
                },
                maxHandle: {
                    height: { $ref: 'financialNavigatorHandleHeight' },
                },
                miniChart: {
                    series: {
                        $apply: {
                            stroke: SAFE_STROKE_FILL_OPERATION,
                            marker: { enabled: false },
                        },
                    },
                },
            },
            sync: {
                nodeInteraction: true,
                zoom: true,
            },
            zoom: {
                autoScaling: {
                    enabled: true,
                },
                onDataChange: {
                    stickToEnd: true,
                },
                // @ts-expect-error undocumented option
                enableIndependentAxes: true,
            },
            axes: {
                number: {
                    interval: { maxSpacing: 45 },
                    // Set the formatter here so it takes precedence over label.format (a global formatter
                    // would not), while still falling back to label.format when it returns undefined.
                    label: { format: '.2f', formatter: { $path: '/formatter' } },
                },
                category: {
                    gridLine: { enabled: true },
                    paddingInner: 0.3,
                    paddingOuter: 0.15,
                },
                time: {
                    gridLine: { enabled: true },
                },
                'unit-time': {
                    gridLine: { enabled: true },
                },
                'ordinal-time': {
                    gridLine: { enabled: true },
                },
            },
            padding: {
                $applyPadding: {
                    top: 6,
                    right: 8,
                    bottom: 6,
                    left: 0,
                },
            },
        },
        bar: {
            axes: PRICE_AXIS_THEME,
            series: {
                fillOpacity: 0.5,
                highlight: NO_HOVER_EMPHASIS_THEME,
            },
        },
        candlestick: {
            axes: PRICE_AXIS_THEME,
            series: {
                highlight: NO_HOVER_EMPHASIS_THEME,
                item: {
                    up: {
                        fill: {
                            $switch: [
                                { $preset: 'chartType' },
                                (CandlestickSeriesModule as any).themeTemplate.series.item.up.fill,
                                ['hollow-candlestick', 'transparent'],
                            ],
                        },
                    },
                },
            },
        },
        line: {
            axes: PRICE_AXIS_THEME,
            series: {
                marker: { enabled: false },
                highlight: {
                    highlightedItem: HOVERED_ITEM_THEME,
                    unhighlightedSeries: { opacity: 1 },
                },
                stroke: {
                    $switch: [
                        { $preset: 'chartType' },
                        (LineSeriesModule as any).themeTemplate.series.stroke,
                        ['line', { $palette: 'neutral.stroke' }],
                        ['step-line', { $palette: 'neutral.stroke' }],
                    ],
                },
                interpolation: interpolationThemeTemplate({
                    $switch: [{ $preset: 'chartType' }, 'linear', ['step-line', 'step']],
                }),
            },
        },
        hlc: {
            axes: PRICE_AXIS_THEME,
            series: {
                highlight: {
                    ...NO_UNHIGHLIGHT_THEME,
                    // @ts-expect-error undocumented option
                    [HOVER_GLOW_PART_DEFAULTS]: Object.fromEntries(
                        ['high', 'low', 'close'].map((_, i) => [hoverGlowPartKey(i), false])
                    ),
                },
            },
        },
        ohlc: {
            axes: PRICE_AXIS_THEME,
            series: {
                highlight: NO_HOVER_EMPHASIS_THEME,
            },
        },
        'range-bar': {
            axes: PRICE_AXIS_THEME,
            series: {
                highlight: NO_HOVER_EMPHASIS_THEME,
                fill: {
                    $switch: [
                        { $preset: 'chartType' },
                        (RangeBarSeriesModule as any).themeTemplate.series.fill,
                        ['high-low', { $palette: 'neutral.fill' }],
                    ],
                },
                stroke: {
                    $switch: [
                        { $preset: 'chartType' },
                        (RangeBarSeriesModule as any).themeTemplate.series.stroke,
                        ['high-low', { $palette: 'neutral.stroke' }],
                    ],
                },
            },
        },
    },
};
