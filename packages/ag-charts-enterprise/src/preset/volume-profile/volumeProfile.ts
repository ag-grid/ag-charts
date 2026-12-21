import { _Theme } from 'ag-charts-community';
import {
    type Logger,
    type OptionsDefs,
    boolean,
    callback,
    color,
    fillOptionsDef,
    fontOptionsDef,
    lineDash,
    lineDashOptionsDef,
    positiveNumber,
    ratio,
    shapeSelectionOptionsDef,
    strictUnion,
    strokeOptionsDef,
} from 'ag-charts-core';
import type {
    AgBarSeriesOptions,
    AgBarSeriesStyle,
    AgPaletteColors,
    AgSelectionClickMode,
    AgVolumeProfileOptions,
    AgVolumeProfileSelectedBandOptions,
    AgVolumeProfileSelectionOptions,
    AgVolumeProfileTotalSegmentOptions,
    DatumDefault,
} from 'ag-charts-types';

import type { InsetNumberAxisOptions } from '../../axes/inset-number/insetNumberAxisTypes';
import {
    type VolumeProfileDatum,
    inferVolumeProfileTickSize,
    lacksVolumeProfileVolumes,
    normaliseVolumeProfile,
    warnMissingVolumeProfileKeys,
} from './volumeProfileUtils';

type ChartTheme = InstanceType<typeof _Theme.ChartTheme>;

/** The tick size that sizes the levels of a profile: the one given, or else the smallest gap between its prices. */
export function resolveVolumeProfileTickSize(
    data: DatumDefault[],
    priceKey: string | undefined,
    tickSize: number | undefined,
    suppressFieldDotNotation: boolean
) {
    return tickSize ?? inferVolumeProfileTickSize(data, priceKey ?? 'price', suppressFieldDotNotation);
}

export function groupVolumeProfile(
    data: DatumDefault[],
    { priceKey = 'price', upKey, downKey }: Pick<AgVolumeProfileOptions, 'priceKey' | 'upKey' | 'downKey'>,
    tickSize: number | undefined,
    suppressFieldDotNotation: boolean,
    logger: Logger
) {
    const keys = { priceKey, upKey, downKey };
    warnMissingVolumeProfileKeys(data, keys, suppressFieldDotNotation, logger);
    if (lacksVolumeProfileVolumes(data, keys, suppressFieldDotNotation)) return [];

    const levelSize = resolveVolumeProfileTickSize(data, priceKey, tickSize, suppressFieldDotNotation) ?? 1;
    return normaliseVolumeProfile(data, keys, levelSize, suppressFieldDotNotation);
}

/** Fixed series ids of the two profile series, in both the Volume Profile Chart and the Financial Chart. */
const VOLUME_PROFILE_UP_SERIES_ID = 'volumeProfileUp';
const VOLUME_PROFILE_DOWN_SERIES_ID = 'volumeProfileDown';

// Both series give the same heading, which is what groups their rows into one tooltip.
const priceRangeHeading = ({ priceLow, priceHigh }: VolumeProfileDatum) => `${priceLow}-${priceHigh}`;

const noSymbol = { marker: { enabled: false } };

const volumeRow = ({ datum, yKey, yName }: { datum: any; yKey: string; yName?: string }) => ({
    label: yName ?? yKey,
    value: formatFixedCompact({ value: datum[yKey] }),
});

type VolumeProfileBars = Pick<AgVolumeProfileOptions, 'up' | 'down'>;

const volumeProfileBarStyleOptionsDef: OptionsDefs<AgBarSeriesStyle> = {
    ...fillOptionsDef,
    ...strokeOptionsDef,
    ...lineDashOptionsDef,
    cornerRadius: positiveNumber,
};

export const volumeProfileBarsOptionsDef: OptionsDefs<VolumeProfileBars> = {
    up: volumeProfileBarStyleOptionsDef,
    down: volumeProfileBarStyleOptionsDef,
};

// A stroke without a width is 1px wide, as in candlestick's `item.up` and `item.down`, not the bar series' 2px.
function createBarStyleOptions(
    style: AgBarSeriesStyle | undefined,
    paletteKey: 'up' | 'down',
    getTheme: () => ChartTheme
) {
    const strokeWidth = style?.stroke != null && style.strokeWidth == null ? { strokeWidth: 1 } : undefined;
    const options = { ...style, ...strokeWidth };
    const useThemeFill = style?.fill == null;
    const useThemeStroke = style?.stroke == null;
    if (!useThemeFill && !useThemeStroke) return options;

    // Runs per datum: the palette colours the user left unset, built again only when the palette changes.
    let palette: AgPaletteColors | undefined;
    let colours: AgBarSeriesStyle = {};
    const datumStyler = () => {
        const next = getTheme().palette[paletteKey];
        if (next !== palette) {
            palette = next;
            colours = {
                fill: useThemeFill ? next?.fill : undefined,
                stroke: useThemeStroke ? next?.stroke : undefined,
            };
        }
        return colours;
    };

    return { ...options, datumStyler };
}

// Without `levels`, the series read the chart's data, which must then hold the grouped levels.
export function createVolumeProfileSeries(
    getTheme: () => ChartTheme,
    priceAxisKey: string,
    levels?: VolumeProfileDatum[],
    selection?: AgVolumeProfileSelectionOptions,
    { up, down }: VolumeProfileBars = {},
    hoverable = true
) {
    const seriesData = levels == null ? {} : { data: levels };
    const seriesSelection = createSeriesSelectionOptions(selection);
    const seriesHover = hoverable ? undefined : { hoverable: false };

    return [
        {
            ...seriesData,
            ...seriesSelection,
            id: VOLUME_PROFILE_UP_SERIES_ID,
            ...seriesHover,
            type: 'bar',
            direction: 'horizontal',
            xKey: 'price',
            xName: 'Price',
            yKey: 'upVolume',
            yName: 'Up Volume',
            xKeyAxis: priceAxisKey,
            yKeyAxis: 'yVolumeProfile',
            stackGroup: 'volumeProfile',
            ...createBarStyleOptions(up, 'up', getTheme),
            tooltip: {
                enabled: true,
                renderer: (params) => {
                    return {
                        heading: priceRangeHeading(params.datum),
                        symbol: noSymbol,
                        data: [volumeRow(params)],
                    };
                },
            },
        } satisfies AgBarSeriesOptions,
        {
            ...seriesData,
            ...seriesSelection,
            id: VOLUME_PROFILE_DOWN_SERIES_ID,
            ...seriesHover,
            type: 'bar',
            direction: 'horizontal',
            xKey: 'price',
            xName: 'Price',
            yKey: 'downVolume',
            yName: 'Down Volume',
            xKeyAxis: priceAxisKey,
            yKeyAxis: 'yVolumeProfile',
            stackGroup: 'volumeProfile',
            ...createBarStyleOptions(down, 'down', getTheme),
            tooltip: {
                enabled: true,
                renderer: (params) => {
                    return {
                        heading: priceRangeHeading(params.datum),
                        symbol: noSymbol,
                        data: [
                            volumeRow(params),
                            { label: 'Total', value: formatFixedCompact({ value: params.datum.total }) },
                        ],
                    };
                },
            },
        } satisfies AgBarSeriesOptions,
    ];
}

/** The levels the status bar looks up under the pointer, by the price axis the pointer is read against. */
export function createVolumeProfileStatusBarOptions(
    levels: VolumeProfileDatum[],
    priceAxisKey: string,
    { up, down }: VolumeProfileBars
) {
    if (levels.length === 0) return undefined;

    return {
        priceAxisKey,
        upColor: typeof up?.fill === 'string' ? up.fill : undefined,
        downColor: typeof down?.fill === 'string' ? down.fill : undefined,
        levels: levels.map(({ priceLow, priceHigh, upVolume, downVolume, total }) => ({
            priceLow,
            priceHigh,
            up: upVolume,
            down: downVolume,
            total,
        })),
    };
}

/** Selection is opted into by the two profile series, never through the chart-level `enabled`. */
function createSeriesSelectionOptions(selection: AgVolumeProfileSelectionOptions | undefined) {
    if (selection?.enabled !== true) return undefined;

    const { selectedItem, unselectedItem } = selection;
    return { selection: { enabled: true, selectedItem, unselectedItem }, selectionGroup: 'volumeProfile' };
}

/** The chart-level options a preset's `selection` contributes: the click mode and drag, which are not per-series options. */
export function createSelectionChartOptions(selection: AgVolumeProfileSelectionOptions | undefined) {
    if (selection?.enabled !== true) return undefined;

    const { clickMode, enableDrag } = selection;
    const chartSelection = {
        ...(clickMode == null ? undefined : { clickMode }),
        ...(enableDrag == null ? undefined : { enableDrag }),
    };
    return Object.keys(chartSelection).length === 0 ? undefined : { selection: chartSelection };
}

/** Abbreviates a total with a suffix, such as `1.2K` or `3.4M`. */
const COMPACT_NUMBER = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
export const formatCompact = ({ value }: { value: number }) => COMPACT_NUMBER.format(value);

/** As `formatCompact`, but always with one decimal place so the totals line up, such as `1.0K` or `12.0M`. */
const FIXED_COMPACT_NUMBER = new Intl.NumberFormat('en-US', {
    notation: 'compact',
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
});
const formatFixedCompact = ({ value }: { value: number }) => FIXED_COMPACT_NUMBER.format(value);

export const volumeProfileTotalSegmentOptionsDef: OptionsDefs<AgVolumeProfileTotalSegmentOptions> = {
    enabled: boolean,
    fill: color,
    width: positiveNumber,
    minWidth: positiveNumber,
    gap: positiveNumber,
    label: {
        enabled: boolean,
        ...fontOptionsDef,
        formatter: callback,
    },
};

export const volumeProfileSelectionOptionsDef: OptionsDefs<AgVolumeProfileSelectionOptions> = {
    enabled: boolean,
    clickMode: strictUnion<AgSelectionClickMode>()('single', 'multiple'),
    enableDrag: boolean,
    selectedItem: shapeSelectionOptionsDef,
    unselectedItem: shapeSelectionOptionsDef,
    selectedBand: {
        fill: color,
        fillOpacity: ratio,
        stroke: color,
        strokeWidth: positiveNumber,
        lineDash,
    } satisfies OptionsDefs<AgVolumeProfileSelectedBandOptions>,
};

/**
 * The axis fragment that draws the total volume segment on a price axis: a column of each level's total,
 * reserved on the side of the series area the bars grow from. Spread in so it stays outside the public axis types.
 */
export function createTotalSegmentAxisOptions(
    totalSegment: AgVolumeProfileTotalSegmentOptions | undefined,
    position: 'left' | 'right'
) {
    if (totalSegment?.enabled !== true) return undefined;

    const { fill, width, minWidth, gap, label } = totalSegment;
    const { formatter, ...labelOptions } = label ?? {};

    return {
        axisInsetValue: {
            enabled: true,
            position,
            width,
            minWidth,
            gap,
            fill,
            categoryKey: 'price',
            valueKey: 'total',
            label: {
                ...labelOptions,
                formatter: formatter
                    ? (params: { category: unknown; value: number; datum: any }) =>
                          formatter({ value: params.value, price: params.category, datum: params.datum })
                    : formatFixedCompact,
            },
        },
    };
}

/** The axis fragment that draws a band behind each selected level on a price axis. */
export function createSelectedBandAxisOptions(selection: AgVolumeProfileSelectionOptions | undefined) {
    if (selection?.enabled !== true) return undefined;

    return { axisSelectedBand: { enabled: true, ...selection.selectedBand } };
}

export function createVolumeProfileAxis(
    volumeProfile: AgVolumeProfileOptions | undefined
): Record<string, InsetNumberAxisOptions> {
    if (!volumeProfile) return {};

    return {
        yVolumeProfile: {
            type: 'inset-number',
            position: 'top',
            reverse: volumeProfile.placement !== 'left',
            lengthRatio: volumeProfile.widthRatio ?? 0.5,
        } satisfies InsetNumberAxisOptions,
    };
}
