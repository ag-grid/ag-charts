import type { ModuleScope } from 'ag-charts-core';
import type {
    AgAnnotationsThemeableOptions,
    AgChartAllThemeParams,
    AgChartTheme,
    WithThemeParams,
} from 'ag-charts-types';

import type { ThemeParamDefaults } from './chartTheme';
import { OpalDark } from './opalDark';
import { withCommonOverrides } from './opalThemeOverrides';

// The shared annotation shading defaults are too faint on this theme's black background.
const ANNOTATION_SHADING_OPACITY = 0.25;

const shaded = () => ({ fillOpacity: ANNOTATION_SHADING_OPACITY });
const withAxisShading = () => ({ axisShading: shaded() });
const withBackground = () => ({ ...withAxisShading(), background: shaded() });

// Covers every annotation type whose theme includes the shared `axes.axisShading` fragment.
function financialDarkAnnotationShadingOverrides(): WithThemeParams<AgAnnotationsThemeableOptions> {
    return {
        line: withAxisShading(),
        'disjoint-channel': withBackground(),
        'parallel-channel': withBackground(),
        'fibonacci-retracement': withAxisShading(),
        'fibonacci-retracement-trend-based': withAxisShading(),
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
            withCommonOverrides(options, { annotations: financialDarkAnnotationShadingOverrides() }),
            presetName,
            moduleRegistry
        );
    }

    override getDefaultColors() {
        const colors = super.getDefaultColors();
        return { ...colors, neutral: { fill: colors.fills.PURPLE, stroke: colors.strokes.PURPLE } };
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
