import type {
    AgAxisBaseIntervalOptions,
    AgAxisCaptionOptions,
    AgAxisCrossLineListeners,
    AgAxisDiscreteTimeIntervalOptions,
    AgAxisGridStyle,
    AgAxisLabelCollisionOptions,
    AgBandHighlightOptions,
    AgBaseAxisLabelOptions,
    AgBaseAxisLabelStyleOptions,
    AgBaseAxisOptions,
    AgBaseCartesianAxisLabelOptions,
    AgBaseCartesianAxisOptions,
    AgBaseCrossLineLabelOptions,
    AgBaseCrossLineOptions,
    AgBaseCrosshairLabel,
    AgCartesianAxisCaptionOptions,
    AgCartesianAxisLabelOptions,
    AgCartesianCrossLineLabelPlacement,
    AgCartesianTimeAxisLabelOptions,
    AgCategoryAxisOptions,
    AgCommonCrossLineOptions,
    AgContinuousAxisOptions,
    AgCrossLineListeners,
    AgCrosshairLabel,
    AgCrosshairLabelRendererResult,
    AgCrosshairOptions,
    AgGroupedCategoryAxisOptions,
    AgGroupedCategoryDepthOptions,
    AgLogAxisOptions,
    AgNumberAxisOptions,
    AgRangeCrossLineThemeOptions,
    AgTimeAxisFormattableLabelFormat,
    AgTimeAxisFormattableLabelUnitFormat,
    AgTimeAxisOptions,
    AgTimeAxisParentLevel,
    AgTimeAxisParentLevelLabelOptions,
    AgUnitTimeAxisOptions,
    AxisValue,
} from 'ag-charts-types';

import { without } from '../data/object';
import type { OptionsContribution } from '../modules/optionsContribution';
import type { CARTESIAN_AXIS_TYPE, POLAR_AXIS_TYPE } from '../types/themeConstants';
import { type CrossLineLabelDefaults, type RangeCrossLineDefaults, crossLinesThemeTemplate } from './axisThemeTemplate';
import { numberFormatValidator, textOrSegments, timeInterval, timeIntervalUnit } from './chartDefaults';
import {
    borderOptionsDef,
    colorOrRef,
    fillOptionsDef,
    fontOptionsDef,
    labelBoxOptionsDef,
    lineDash,
    lineDashOptionsDef,
    padding,
    strokeOptionsDef,
    textAlign,
    textWrap,
    themeOperator,
    verticalAlign,
} from './optionsDefaults';
import {
    type OptionsDefs,
    type Validator,
    and,
    arrayLength,
    arrayOf,
    arrayOfDefs,
    attachDescription,
    boolean,
    callback,
    callbackDefs,
    callbackOf,
    constant,
    date,
    defined,
    greaterThan,
    lessThan,
    lessThanOrEqual,
    number,
    numericValue,
    object,
    optionsDefs,
    or,
    positiveNumber,
    positiveNumberNonZero,
    positiveNumericValueNonZero,
    ratio,
    required,
    string,
    typeUnion,
    undocumentedDefs,
    union,
    unionOrArray,
} from './validation';

const rangeLabelPlacements: Record<AgCartesianCrossLineLabelPlacement, AgCartesianCrossLineLabelPlacement> = {
    top: 'top',
    bottom: 'bottom',
    left: 'left',
    right: 'right',
    start: 'start',
    end: 'end',
    'top-left': 'top-left',
    'top-right': 'top-right',
    'top-start': 'top-start',
    'top-end': 'top-end',
    'bottom-left': 'bottom-left',
    'bottom-right': 'bottom-right',
    'bottom-start': 'bottom-start',
    'bottom-end': 'bottom-end',
    'left-top': 'left-top',
    'left-bottom': 'left-bottom',
    'right-top': 'right-top',
    'right-bottom': 'right-bottom',
    'start-top': 'start-top',
    'start-bottom': 'start-bottom',
    'end-top': 'end-top',
    'end-bottom': 'end-bottom',
    inside: 'inside',
    'inside-top': 'inside-top',
    'inside-bottom': 'inside-bottom',
    'inside-left': 'inside-left',
    'inside-right': 'inside-right',
    'inside-start': 'inside-start',
    'inside-end': 'inside-end',
    'inside-top-left': 'inside-top-left',
    'inside-top-right': 'inside-top-right',
    'inside-top-start': 'inside-top-start',
    'inside-top-end': 'inside-top-end',
    'inside-bottom-left': 'inside-bottom-left',
    'inside-bottom-right': 'inside-bottom-right',
    'inside-bottom-start': 'inside-bottom-start',
    'inside-bottom-end': 'inside-bottom-end',
};

/** Every range label placement, as a single value or an ordered list of fallbacks. */
export const rangeLabelPlacementDef = unionOrArray(rangeLabelPlacements);

export const commonCrossLineLabelOptionsDefs: OptionsDefs<AgBaseCrossLineLabelOptions> = {
    enabled: boolean,
    text: string,
    padding,
    spacing: number,
    border: borderOptionsDef,
    cornerRadius: positiveNumber,
    ...fontOptionsDef,
    ...fillOptionsDef,
    ...undocumentedDefs({ overflow: union('pad-chart', 'realign-text', 'clip-text') }),
};

// `fill`/`fillOpacity` belong to the `range` variant only, and `id` identifies rather than styles a cross line.
export const crossLineCommonStyleOptionsDefs: OptionsDefs<
    Omit<AgCommonCrossLineOptions<AgBaseCrossLineLabelOptions, unknown>, 'label' | 'id' | 'listeners'>
> = {
    enabled: boolean,
    ...strokeOptionsDef,
    ...lineDashOptionsDef,
};

const crossLineListenersOptionsDefs: OptionsDefs<AgCrossLineListeners<unknown>> = {
    click: callback,
    doubleClick: callback,
};

// Theme overrides apply to both variants, so `fill`/`fillOpacity` are valid here.
export const crossLineStyleOptionsDefs: OptionsDefs<Omit<AgRangeCrossLineThemeOptions, 'label'>> = {
    ...crossLineCommonStyleOptionsDefs,
    fill: colorOrRef,
    fillOpacity: ratio,
};

// Discriminated on `type` so each variant's value is checked with the supplied per-axis `value` validator.
export function crossLineOptionsDefs(
    value: Validator,
    labelDefs: OptionsDefs<AgBaseCrossLineLabelOptions>,
    rangeDefs?: OptionsDefs<RangeCrossLineDefaults>
): OptionsDefs<AgBaseCrossLineOptions<AxisValue, AgBaseCrossLineLabelOptions, unknown>> {
    // `id` and `listeners` are per-cross-line rather than stylistic, so they are not themeable.
    const commonStyle = {
        id: string,
        listeners: crossLineListenersOptionsDefs,
        ...crossLineCommonStyleOptionsDefs,
        label: labelDefs,
    };
    return typeUnion<AgBaseCrossLineOptions<AxisValue, AgBaseCrossLineLabelOptions, unknown>>(
        {
            line: { value: required(value), ...commonStyle },
            range: {
                range: required(and(arrayOf(value), arrayLength(2, 2))),
                fill: colorOrRef,
                fillOpacity: ratio,
                ...rangeDefs,
                ...commonStyle,
            },
        },
        'cross-line options'
    );
}

export function crossLinesArrayOptionsDefs(
    value: Validator,
    labelDefs: OptionsDefs<AgBaseCrossLineLabelOptions>,
    rangeDefs?: OptionsDefs<RangeCrossLineDefaults>
) {
    return arrayOfDefs(crossLineOptionsDefs(value, labelDefs, rangeDefs), 'a cross-line options array');
}

export type CrossLinesAxisType = `${CARTESIAN_AXIS_TYPE}` | `${POLAR_AXIS_TYPE}`;

/** The `axes[].crossLines` option and theme contribution for the given axis types. */
export function crossLinesContribution(
    axisTypes: CrossLinesAxisType[],
    value: Validator,
    labelDefs: OptionsDefs<AgBaseCrossLineLabelOptions>,
    labelDefaults?: CrossLineLabelDefaults,
    range?: { defs: OptionsDefs<RangeCrossLineDefaults>; defaults: RangeCrossLineDefaults }
): OptionsContribution {
    return {
        path: 'axes[].crossLines',
        axisTypes,
        options: crossLinesArrayOptionsDefs(value, labelDefs, range?.defs),
        themeOptions: crossLineThemeOptionsDefs(labelDefs, range?.defs),
        themeTemplate: crossLinesThemeTemplate(labelDefaults, range?.defaults),
    };
}

export const crossLineListenerContributions: OptionsContribution[] = [
    { path: 'axes[].listeners.crossLineClick', options: callback },
    { path: 'axes[].listeners.crossLineDoubleClick', options: callback },
    { path: 'listeners.crossLineClick', options: callback },
    { path: 'listeners.crossLineDoubleClick', options: callback },
];

type CrossLineFreeListeners<T> = Omit<NonNullable<T>, keyof AgAxisCrossLineListeners>;

/** Axis options less the locations the cross-lines modules contribute. */
export type WithoutCrossLineOptions<T extends { listeners?: object }> = Omit<T, 'crossLines' | 'listeners'> &
    (keyof CrossLineFreeListeners<T['listeners']> extends never
        ? unknown
        : { listeners?: CrossLineFreeListeners<T['listeners']> });

const axisLabelCollisionOptionsDefs: OptionsDefs<AgAxisLabelCollisionOptions> = {
    threshold: number,
    alwaysShow: boolean,
};

export const axisLabelRotationList = or(number, and(arrayLength(1), arrayOf(number)));

export const commonAxisLabelOptionsDefs: OptionsDefs<AgBaseAxisLabelOptions> = {
    enabled: boolean,
    textAlign,
    verticalAlign,
    collision: axisLabelCollisionOptionsDefs,
    spacing: positiveNumber,
    formatter: callbackOf(textOrSegments),
    itemStyler: callbackDefs<AgBaseAxisLabelStyleOptions>({
        ...fontOptionsDef,
        ...labelBoxOptionsDef,
        spacing: number,
    }),
    ...fontOptionsDef,
    ...labelBoxOptionsDef,
};

type AxisLabelFitKeys = 'maxWidth' | 'maxHeight' | 'minimumFontSize';

const cartesianAxisLabelBaseDefs: OptionsDefs<Omit<AgBaseCartesianAxisLabelOptions, AxisLabelFitKeys>> = {
    rotation: axisLabelRotationList,
    wrapping: textWrap,
    truncate: boolean,
    ...commonAxisLabelOptionsDefs,
};

const axisLabelFitDefs: OptionsDefs<Pick<AgBaseCartesianAxisLabelOptions, AxisLabelFitKeys>> = {
    maxWidth: positiveNumber,
    maxHeight: positiveNumber,
    minimumFontSize: and(positiveNumberNonZero, lessThanOrEqual('fontSize')),
};

export const cartesianAxisLabelOptionsDefs: OptionsDefs<AgBaseCartesianAxisLabelOptions> = {
    ...cartesianAxisLabelBaseDefs,
    ...axisLabelFitDefs,
};

export const cartesianNumericAxisLabel: OptionsDefs<AgCartesianAxisLabelOptions> = {
    format: numberFormatValidator,
    ...cartesianAxisLabelOptionsDefs,
};

export const cartesianTimeAxisLabel: OptionsDefs<AgCartesianTimeAxisLabelOptions> = {
    format: or(string, object),
    ...cartesianAxisLabelOptionsDefs,
};

const cartesianTimeAxisParentLevelLabel: OptionsDefs<AgTimeAxisParentLevelLabelOptions> = {
    format: or(string, object),
    ...cartesianAxisLabelBaseDefs,
};

const cartesianAxisTick = {
    enabled: boolean,
    width: positiveNumber,
    size: positiveNumber,
    stroke: colorOrRef,
};

export const cartesianTimeAxisParentLevel: OptionsDefs<AgTimeAxisParentLevel> = {
    enabled: boolean,
    label: cartesianTimeAxisParentLevelLabel,
    tick: cartesianAxisTick,
};

export const commonAxisIntervalOptionsDefs: OptionsDefs<AgAxisBaseIntervalOptions> = {
    values: arrayOf(defined),
    minSpacing: positiveNumber,
};

export const commonAxisOptionsDefs: OptionsDefs<Omit<AgBaseAxisOptions, 'type'>> = {
    reverse: boolean,
    gridLine: {
        enabled: boolean,
        width: positiveNumber,
        style: arrayOfDefs<AgAxisGridStyle>(
            {
                fill: colorOrRef,
                fillOpacity: positiveNumber,
                stroke: or(colorOrRef, themeOperator), // TODO: is `themeOperator` still needed?
                strokeWidth: positiveNumber,
                lineDash,
            },
            'a grid-line style object array'
        ),
    },
    interval: commonAxisIntervalOptionsDefs,
    label: commonAxisLabelOptionsDefs,
    line: {
        enabled: boolean,
        stroke: colorOrRef,
        strokeWidth: positiveNumber,
        strokeOpacity: ratio,
        lineDash,
    },
    tick: cartesianAxisTick,
    context: () => true,
};

export const commonAxisCaptionOptionsDefs: OptionsDefs<AgAxisCaptionOptions> = {
    enabled: boolean,
    text: textOrSegments,
    spacing: positiveNumber,
    maxWidth: positiveNumber,
    maxHeight: positiveNumber,
    wrapping: union('never', 'always', 'hyphenate', 'on-space'),
    truncate: boolean,
    formatter: callbackOf(textOrSegments),
    ...fontOptionsDef,
};

export const cartesianAxisCaptionOptionsDefs: OptionsDefs<AgCartesianAxisCaptionOptions> = {
    ...commonAxisCaptionOptionsDefs,
    orientation: union('horizontal', 'vertical', 'vertical-reversed'),
    ...undocumentedDefs({ _enabledFromTheme: boolean }),
};

export const cartesianAxisOptionsDefs: OptionsDefs<
    WithoutCrossLineOptions<Omit<AgBaseCartesianAxisOptions<any>, 'type' | 'label' | 'primaryLabel' | 'crosshair'>>
> = {
    ...commonAxisOptionsDefs,
    title: cartesianAxisCaptionOptionsDefs,
    crossAt: {
        value: required(or(numericValue, date, string, arrayOf(string))),
        sticky: boolean,
        titlePlacement: union('crossing', 'edge'),
        labelPlacement: union('crossing', 'edge'),
        crosshairLabelPlacement: union('crossing', 'edge'),
    },
    position: union('top', 'right', 'bottom', 'left'),
    thickness: positiveNumber,
    maxThicknessRatio: ratio,
    listeners: {
        click: callback,
        doubleClick: callback,
    },
    ariaLabel: string,
    ...undocumentedDefs({ spacing: positiveNumber }),
};

export const cartesianAxisBandHighlightOptions: OptionsDefs<AgBandHighlightOptions> = {
    enabled: boolean,
    ...fillOptionsDef,
    ...strokeOptionsDef,
    ...lineDashOptionsDef,
};

export function cartesianAxisCrosshairOptions(): OptionsDefs<AgCrosshairOptions<AgBaseCrosshairLabel>>;
export function cartesianAxisCrosshairOptions(
    canFormat: true
): OptionsDefs<AgCrosshairOptions<AgCrosshairLabel<string>>>;
export function cartesianAxisCrosshairOptions(
    canFormat: true,
    timeFormat: true
): OptionsDefs<AgCrosshairOptions<AgCrosshairLabel<AgTimeAxisFormattableLabelFormat>>>;
export function cartesianAxisCrosshairOptions(
    canFormat?: boolean,
    timeFormat?: boolean
): OptionsDefs<AgCrosshairOptions<AgCrosshairLabel<any> | AgBaseCrosshairLabel>> {
    const baseCrosshairLabel: OptionsDefs<AgBaseCrosshairLabel> = {
        enabled: boolean,
        xOffset: number,
        yOffset: number,
        formatter: callbackOf(string),
        renderer: callbackOf(
            or(
                string,
                number,
                date,
                optionsDefs<AgCrosshairLabelRendererResult>(
                    {
                        text: string,
                        color: colorOrRef,
                        backgroundColor: colorOrRef,
                        opacity: ratio,
                    },
                    'crosshair label renderer result object'
                )
            )
        ),
    };
    let crosshairLabel: OptionsDefs<AgCrosshairLabel<any>> | undefined;
    if (canFormat) {
        crosshairLabel = {
            ...baseCrosshairLabel,
            format: timeFormat
                ? or(
                      string,
                      optionsDefs<AgTimeAxisFormattableLabelUnitFormat>({
                          millisecond: string,
                          second: string,
                          hour: string,
                          day: string,
                          month: string,
                          year: string,
                      })
                  )
                : string,
        };
    }
    return {
        enabled: boolean,
        snap: boolean,
        label: crosshairLabel ?? baseCrosshairLabel,
        ...strokeOptionsDef,
        ...lineDashOptionsDef,
    };
}

export function continuousAxisOptions(
    validDatum: Validator,
    supportTimeInterval?: boolean
): OptionsDefs<AgContinuousAxisOptions> {
    return {
        min: and(validDatum, lessThan('max')),
        max: and(validDatum, greaterThan('min')),
        preferredMin: and(validDatum, lessThan('preferredMax'), lessThan('max')),
        preferredMax: and(validDatum, greaterThan('preferredMin'), greaterThan('min')),
        nice: boolean,
        interval: {
            step: supportTimeInterval
                ? or(positiveNumberNonZero, timeIntervalUnit, timeInterval)
                : positiveNumericValueNonZero,
            values: arrayOf(validDatum),
            minSpacing: and(positiveNumber, lessThan('maxSpacing')),
            maxSpacing: and(positiveNumber, greaterThan('minSpacing')),
        },
    };
}

export const discreteTimeAxisIntervalOptionsDefs: OptionsDefs<AgAxisDiscreteTimeIntervalOptions> = {
    step: or(positiveNumberNonZero, timeIntervalUnit, timeInterval),
    values: arrayOf(or(number, date)),
    minSpacing: and(positiveNumber, lessThan('maxSpacing')),
    maxSpacing: and(positiveNumber, greaterThan('minSpacing')),
    placement: union('on', 'between'),
};

// Set by the Volume Profile presets for the enterprise `axisInsetValue` plugin, which draws a column of
// per-level values between the axis and the series area.
const axisInsetValueOptionsDefs = {
    enabled: boolean,
    position: union('left', 'right', 'top', 'bottom'),
    width: positiveNumber,
    minWidth: positiveNumber,
    gap: positiveNumber,
    fill: colorOrRef,
    fillOpacity: ratio,
    categoryKey: string,
    valueKey: string,
    label: {
        enabled: boolean,
        ...fontOptionsDef,
        padding: positiveNumber,
        formatter: callback,
    },
};

export const categoryAxisOptionsDefs: OptionsDefs<WithoutCrossLineOptions<AgCategoryAxisOptions>> = {
    ...cartesianAxisOptionsDefs,
    type: constant('category'),
    label: cartesianAxisLabelOptionsDefs,
    paddingInner: ratio,
    paddingOuter: ratio,
    groupPaddingInner: ratio,
    crosshair: cartesianAxisCrosshairOptions(),
    bandAlignment: union('justify', 'start', 'center', 'end'),
    bandHighlight: cartesianAxisBandHighlightOptions,
    interval: {
        ...commonAxisIntervalOptionsDefs,
        placement: union('on', 'between'),
    },
    skipNullBars: boolean,
    ...undocumentedDefs({
        axisInsetValue: axisInsetValueOptionsDefs,
        axisSelectedBand: {
            enabled: boolean,
            fill: colorOrRef,
            fillOpacity: ratio,
            stroke: colorOrRef,
            strokeWidth: positiveNumber,
            lineDash,
        },
    }),
};

export const groupedCategoryAxisOptionsDefs: OptionsDefs<WithoutCrossLineOptions<AgGroupedCategoryAxisOptions>> = {
    ...cartesianAxisOptionsDefs,
    type: constant('grouped-category'),
    label: { ...cartesianAxisLabelBaseDefs, ...axisLabelFitDefs },
    crosshair: cartesianAxisCrosshairOptions(),
    bandHighlight: cartesianAxisBandHighlightOptions,
    paddingInner: ratio,
    groupPaddingInner: ratio,
    depthOptions: arrayOfDefs<AgGroupedCategoryDepthOptions>(
        {
            label: {
                enabled: boolean,
                collision: axisLabelCollisionOptionsDefs,
                wrapping: union('never', 'always', 'hyphenate', 'on-space'),
                truncate: boolean,
                rotation: axisLabelRotationList,
                spacing: number,
                ...axisLabelFitDefs,
                ...fontOptionsDef,
                ...labelBoxOptionsDef,
            },
            tick: {
                enabled: boolean,
                stroke: colorOrRef,
                width: positiveNumber,
            },
        },
        'depth options objects array'
    ),
};

export const numberAxisOptionsDefs: OptionsDefs<WithoutCrossLineOptions<AgNumberAxisOptions>> = {
    ...cartesianAxisOptionsDefs,
    ...continuousAxisOptions(numericValue),
    type: constant('number'),
    label: cartesianNumericAxisLabel,
    crosshair: { ...cartesianAxisCrosshairOptions(true), snapInterval: positiveNumberNonZero },
    ...undocumentedDefs({ axisInsetValue: axisInsetValueOptionsDefs, tickSize: positiveNumberNonZero }),
};

export const logAxisOptionsDefs: OptionsDefs<WithoutCrossLineOptions<AgLogAxisOptions>> = {
    ...cartesianAxisOptionsDefs,
    ...continuousAxisOptions(numericValue),
    type: constant('log'),
    base: and(
        positiveNumberNonZero,
        attachDescription((value) => value !== 1, 'not equal to 1')
    ),
    label: cartesianNumericAxisLabel,
    crosshair: { ...cartesianAxisCrosshairOptions(true), snapInterval: positiveNumberNonZero },
    ...undocumentedDefs({ tickSize: positiveNumberNonZero }),
};

export const timeAxisOptionsDefs: OptionsDefs<WithoutCrossLineOptions<AgTimeAxisOptions>> = {
    ...cartesianAxisOptionsDefs,
    ...continuousAxisOptions(or(number, date), true),
    type: constant('time'),
    label: cartesianTimeAxisLabel,
    parentLevel: cartesianTimeAxisParentLevel,
    crosshair: {
        ...cartesianAxisCrosshairOptions(true, true),
        snapInterval: or(positiveNumberNonZero, timeIntervalUnit, timeInterval),
    },
    ...undocumentedDefs({ tickSize: or(positiveNumberNonZero, timeIntervalUnit, timeInterval) }),
};

export const unitTimeAxisOptionsDefs: OptionsDefs<WithoutCrossLineOptions<AgUnitTimeAxisOptions>> = {
    ...cartesianAxisOptionsDefs,
    type: constant('unit-time'),
    unit: or(timeInterval, timeIntervalUnit),
    label: cartesianTimeAxisLabel,
    parentLevel: cartesianTimeAxisParentLevel,
    paddingInner: ratio,
    paddingOuter: ratio,
    groupPaddingInner: ratio,
    crosshair: cartesianAxisCrosshairOptions(true, true),
    bandAlignment: union('justify', 'start', 'center', 'end'),
    bandHighlight: cartesianAxisBandHighlightOptions,
    skipNullBars: boolean,
    min: and(or(number, date), lessThan('max')),
    max: and(or(number, date), greaterThan('min')),
    preferredMin: and(or(number, date), lessThan('preferredMax'), lessThan('max')),
    preferredMax: and(or(number, date), greaterThan('preferredMin'), greaterThan('min')),
    interval: discreteTimeAxisIntervalOptionsDefs,
};

/** Theme overrides for cross-lines, styled by kind. */
export function crossLineThemeOptionsDefs(
    label: OptionsDefs<any>,
    rangeDefs?: OptionsDefs<RangeCrossLineDefaults>
): OptionsDefs<any> {
    const shared = { ...crossLineStyleOptionsDefs, label };
    return { ...shared, line: { ...crossLineCommonStyleOptionsDefs, label }, range: { ...shared, ...rangeDefs } };
}

export const cartesianAxisThemePositions = ['top', 'right', 'bottom', 'left'] as const;

/** Theme overrides for a cartesian axis type: its options plus per-position overrides. */
export function cartesianAxisThemeOptionsDefs(axisDefs: OptionsDefs<any>): OptionsDefs<any> {
    // `ariaLabel` names one axis, so it is not themeable.
    const defs: OptionsDefs<any> = without(axisDefs, ['type', 'ariaLabel']);
    const positioned = without(axisDefs, ['type', 'position', 'ariaLabel']);
    for (const position of cartesianAxisThemePositions) {
        defs[position] = positioned;
    }
    return defs;
}

/** Theme overrides for a polar axis type. */
export function polarAxisThemeOptionsDefs(axisDefs: OptionsDefs<any>): OptionsDefs<any> {
    return without(axisDefs, ['type']);
}
