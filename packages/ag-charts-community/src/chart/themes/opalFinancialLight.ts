import type { AgChartAllThemeParams, WithThemeParams } from 'ag-charts-types';

import type { ThemeParamDefaults } from './chartTheme';
import { OpalLight } from './opalLight';

export class OpalFinancialLight extends OpalLight {
    override getThemeParameters(): ThemeParamDefaults<WithThemeParams<AgChartAllThemeParams>> {
        return {
            ...super.getThemeParameters(),
            chartPadding: 0,
            captionLayoutStyle: 'overlay',
            captionAlignment: 'left',
        };
    }
}
