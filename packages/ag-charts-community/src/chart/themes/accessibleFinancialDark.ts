import type { AgChartAllThemeParams, WithThemeParams } from 'ag-charts-types';

import { AccessibleDark } from './accessibleDark';
import type { ThemeParamDefaults } from './chartTheme';

export class AccessibleFinancialDark extends AccessibleDark {
    override getThemeParameters(): ThemeParamDefaults<WithThemeParams<AgChartAllThemeParams>> {
        return {
            ...super.getThemeParameters(),
            chartPadding: 0,
            captionLayoutStyle: 'overlay',
            captionAlignment: 'left',
        };
    }
}
