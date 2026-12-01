import type { AgChartAllThemeParams, WithThemeParams } from 'ag-charts-types';

import { AccessibleLight } from './accessibleLight';
import type { ThemeParamDefaults } from './chartTheme';

export class AccessibleFinancialLight extends AccessibleLight {
    override getThemeParameters(): ThemeParamDefaults<WithThemeParams<AgChartAllThemeParams>> {
        return {
            ...super.getThemeParameters(),
            chartPadding: 0,
            captionLayoutStyle: 'overlay',
            captionAlignment: 'left',
        };
    }
}
