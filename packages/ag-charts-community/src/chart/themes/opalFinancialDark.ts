import type { ModuleScope } from 'ag-charts-core';
import type {
    AgAnnotationsThemeableOptions,
    AgChartAllThemeParams,
    AgChartPrivateThemeParams,
    AgChartTheme,
    WithThemeParams,
} from 'ag-charts-types';

import type { ThemeParamDefaults } from './chartTheme';
import { OpalDark } from './opalDark';
import { OPAL_FINANCIAL_COMMON_OVERRIDES, withCommonOverrides } from './opalThemeOverrides';

// The shared annotation shading and Fibonacci fill defaults are too faint on this theme's black background.
const ANNOTATION_SHADING_OPACITY = 0.25;
const FIBONACCI_FILL_OPACITY = 0.3;

const shaded = () => ({ fillOpacity: ANNOTATION_SHADING_OPACITY });
const withAxisShading = () => ({ axisShading: shaded() });
const withBackground = () => ({ ...withAxisShading(), background: shaded() });
const fibonacci = () => ({ ...withAxisShading(), fillOpacity: FIBONACCI_FILL_OPACITY });

// Covers every annotation type whose theme includes the shared `axes.axisShading` fragment.
function financialDarkAnnotationShadingOverrides(): WithThemeParams<AgAnnotationsThemeableOptions> {
    return {
        line: withAxisShading(),
        'disjoint-channel': withBackground(),
        'parallel-channel': withBackground(),
        'fibonacci-retracement': fibonacci(),
        'fibonacci-retracement-trend-based': fibonacci(),
        callout: { ...withAxisShading(), ...shaded() },
        comment: withAxisShading(),
        note: withAxisShading(),
        text: withAxisShading(),
        arrow: withAxisShading(),
        'arrow-up': withAxisShading(),
        'arrow-down': withAxisShading(),
        'date-range': withBackground(),
        'price-range': withBackground(),
        'date-price-range': withBackground(),
        'quick-date-price-range': { ...withAxisShading(), up: shaded(), down: shaded() },
    };
}

export class OpalFinancialDark extends OpalDark {
    constructor(options: AgChartTheme = {}, presetName?: string, moduleRegistry?: ModuleScope) {
        super(
            withCommonOverrides(options, {
                ...OPAL_FINANCIAL_COMMON_OVERRIDES,
                annotations: financialDarkAnnotationShadingOverrides(),
            }),
            presetName,
            moduleRegistry
        );
    }

    override getDefaultColors() {
        const colors = super.getDefaultColors();
        return { ...colors, neutral: { fill: colors.fills.PURPLE, stroke: colors.strokes.PURPLE } };
    }

    protected override getPrivateParameters(): Required<WithThemeParams<AgChartPrivateThemeParams>> {
        return { ...super.getPrivateParameters(), axisSelectedBandFillOpacity: 0.4 };
    }

    override getThemeParameters(): ThemeParamDefaults<WithThemeParams<AgChartAllThemeParams>> {
        return {
            ...super.getThemeParameters(),
            chartPadding: 0,
            captionLayoutStyle: 'overlay',
            captionAlignment: 'left',
        };
    }
}
