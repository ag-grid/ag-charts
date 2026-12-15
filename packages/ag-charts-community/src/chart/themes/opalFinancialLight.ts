import type { ModuleScope } from 'ag-charts-core';
import type { AgChartAllThemeParams, AgChartTheme, WithThemeParams } from 'ag-charts-types';

import type { ThemeParamDefaults } from './chartTheme';
import { OpalLight } from './opalLight';
import { OPAL_FINANCIAL_COMMON_OVERRIDES, withCommonOverrides } from './opalThemeOverrides';

export class OpalFinancialLight extends OpalLight {
    constructor(options: AgChartTheme = {}, presetName?: string, moduleRegistry?: ModuleScope) {
        super(withCommonOverrides(options, OPAL_FINANCIAL_COMMON_OVERRIDES), presetName, moduleRegistry);
    }

    override getDefaultColors() {
        const colors = super.getDefaultColors();
        return { ...colors, neutral: { fill: colors.fills.CYAN, stroke: colors.strokes.CYAN } };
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
