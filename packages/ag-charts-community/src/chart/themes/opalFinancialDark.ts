import type { AgChartAllThemeParams, AgChartPrivateThemeParams, WithThemeParams } from 'ag-charts-types';

import type { ThemeParamDefaults } from './chartTheme';
import { OpalDark } from './opalDark';
import { OPAL_FINANCIAL_THEME_PARAMETERS } from './opalThemeOverrides';

export class OpalFinancialDark extends OpalDark {
    override getDefaultColors() {
        const colors = super.getDefaultColors();
        return { ...colors, neutral: { fill: colors.fills.PURPLE, stroke: colors.strokes.PURPLE } };
    }

    protected override getPrivateParameters(): Required<WithThemeParams<AgChartPrivateThemeParams>> {
        return {
            ...super.getPrivateParameters(),
            axisSelectedBandFillOpacity: 0.4,
            // The default annotation shading is too faint on this theme's black background.
            annotationShadingOpacity: 0.25,
            annotationFibonacciFillOpacity: 0.3,
            annotationQuickMeasurerFillOpacity: 0.25,
            financialAnnotationShadingOpacity: 0.25,
        };
    }

    override getThemeParameters(): ThemeParamDefaults<WithThemeParams<AgChartAllThemeParams>> {
        return {
            ...super.getThemeParameters(),
            ...OPAL_FINANCIAL_THEME_PARAMETERS,
        };
    }
}
