import type { AgChartAllThemeParams, WithThemeParams } from 'ag-charts-types';

import type { ThemeParamDefaults } from './chartTheme';
import { OpalLight } from './opalLight';

export class OpalFinancialLight extends OpalLight {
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
