import type { AgChartAllThemeParams, WithThemeParams } from 'ag-charts-types';

import type { ThemeParamDefaults } from './chartTheme';
import { OpalDark } from './opalDark';

export class OpalFinancialDark extends OpalDark {
    override getThemeParameters(): ThemeParamDefaults<WithThemeParams<AgChartAllThemeParams>> {
        return {
            ...super.getThemeParameters(),
            chartPadding: 0,
            captionLayoutStyle: 'overlay',
            captionAlignment: 'left',
        };
    }
}
