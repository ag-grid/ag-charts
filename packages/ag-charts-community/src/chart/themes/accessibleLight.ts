import { type ModuleScope, getSequentialColors } from 'ag-charts-core';
import type { AgChartAllThemeParams, AgChartTheme, WithThemeParams } from 'ag-charts-types';

import { ACCESSIBLE_THEME_PARAMETERS, mixHexColors, withAccessibleTheme } from './accessibleThemeOverrides';
import { ChartTheme, type ThemeParamDefaults } from './chartTheme';

const ACCESSIBLE_LIGHT_BACKGROUND = '#fff';
const ACCESSIBLE_LIGHT_FOREGROUND = '#000';

const ACCESSIBLE_LIGHT_FILLS = {
    BLUE: '#4884cb',
    ORANGE: '#be6503',
    GREEN: '#257a38',
    CYAN: '#0f99b6',
    YELLOW: '#a59302',
    VIOLET: '#5a2e86',
    GRAY: '#606060',
    MAGENTA: '#8a2e78',
    BROWN: '#442c01',
    RED: '#d53a3c',
};

const ACCESSIBLE_LIGHT_STROKES = {
    BLUE: '#346cae',
    ORANGE: '#9c5204',
    GREEN: '#016222',
    CYAN: '#09768d',
    YELLOW: '#7f7001',
    VIOLET: '#44156d',
    GRAY: '#4a4a4a',
    MAGENTA: '#711261',
    BROWN: '#2b1a00',
    RED: '#b81724',
};

export class AccessibleLight extends ChartTheme {
    constructor(options: AgChartTheme = {}, presetName?: string, moduleRegistry?: ModuleScope) {
        super(
            withAccessibleTheme(options, ACCESSIBLE_LIGHT_FILLS, ACCESSIBLE_LIGHT_STROKES),
            presetName,
            moduleRegistry
        );
    }

    override getDefaultColors() {
        return {
            ...super.getDefaultColors(),
            fills: ACCESSIBLE_LIGHT_FILLS,
            fillsFallback: Object.values(ACCESSIBLE_LIGHT_FILLS),
            strokes: ACCESSIBLE_LIGHT_STROKES,
            sequentialColors: getSequentialColors(ACCESSIBLE_LIGHT_FILLS),
            colorScaleFills: [
                mixHexColors(ACCESSIBLE_LIGHT_FILLS.ORANGE, ACCESSIBLE_LIGHT_BACKGROUND, 0.4),
                mixHexColors(ACCESSIBLE_LIGHT_FILLS.BLUE, ACCESSIBLE_LIGHT_FOREGROUND, 0.6),
            ],
            up: { fill: ACCESSIBLE_LIGHT_FILLS.BLUE, stroke: ACCESSIBLE_LIGHT_STROKES.BLUE },
            down: { fill: ACCESSIBLE_LIGHT_FILLS.RED, stroke: ACCESSIBLE_LIGHT_STROKES.RED },
            neutral: { fill: ACCESSIBLE_LIGHT_FILLS.GRAY, stroke: ACCESSIBLE_LIGHT_STROKES.GRAY },
            altUp: { fill: ACCESSIBLE_LIGHT_FILLS.BLUE, stroke: ACCESSIBLE_LIGHT_STROKES.BLUE },
            altDown: { fill: ACCESSIBLE_LIGHT_FILLS.RED, stroke: ACCESSIBLE_LIGHT_STROKES.RED },
            altNeutral: { fill: ACCESSIBLE_LIGHT_FILLS.GRAY, stroke: ACCESSIBLE_LIGHT_STROKES.GRAY },
        };
    }

    override getThemeParameters(): ThemeParamDefaults<WithThemeParams<AgChartAllThemeParams>> {
        return {
            ...super.getThemeParameters(),
            ...ACCESSIBLE_THEME_PARAMETERS,
            accentColor: '#3730a3',
            foregroundColor: ACCESSIBLE_LIGHT_FOREGROUND,
            backgroundColor: ACCESSIBLE_LIGHT_BACKGROUND,
            subtleTextColor: { $mix: [{ $ref: 'textColor' }, { $ref: 'chartBackgroundColor' }, 0.2] },
            chromeSubtleTextColor: { $mix: [{ $ref: 'chromeTextColor' }, { $ref: 'backgroundColor' }, 0.2] },
        };
    }
}
