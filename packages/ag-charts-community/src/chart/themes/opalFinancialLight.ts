import type { AgChartAllThemeParams, WithThemeParams } from 'ag-charts-types';

import type { ThemeParamDefaults } from './chartTheme';
import { OpalLight } from './opalLight';
import { OPAL_FINANCIAL_THEME_PARAMETERS } from './opalThemeOverrides';

export class OpalFinancialLight extends OpalLight {
    override getDefaultColors() {
        const colors = super.getDefaultColors();
        return { ...colors, neutral: { fill: colors.fills.CYAN, stroke: colors.strokes.CYAN } };
    }

    override getThemeParameters(): ThemeParamDefaults<WithThemeParams<AgChartAllThemeParams>> {
        return {
            ...super.getThemeParameters(),
            ...OPAL_FINANCIAL_THEME_PARAMETERS,
        };
    }
}
