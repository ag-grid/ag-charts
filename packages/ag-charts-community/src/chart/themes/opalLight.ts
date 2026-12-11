import { type ModuleScope, getSequentialColors } from 'ag-charts-core';
import type { AgChartAllThemeParams, AgChartPrivateThemeParams, AgChartTheme, WithThemeParams } from 'ag-charts-types';

import { ChartTheme, type ThemeParamDefaults } from './chartTheme';
import {
    FIBONACCI_STROKES_LIGHT,
    OPAL_NAVIGATOR_TRACK_FILL_OPACITY_LIGHT,
    OPAL_PRIVATE_THEME_PARAMETERS,
    OPAL_THEME_PARAMETERS,
    mixHexColors,
    withOpalTheme,
} from './opalThemeOverrides';

const OPAL_LIGHT_BACKGROUND = '#fff';
const OPAL_LIGHT_FOREGROUND = '#000';

const OPAL_LIGHT_FILLS = {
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

const OPAL_LIGHT_STROKES = {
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

export class OpalLight extends ChartTheme {
    constructor(options: AgChartTheme = {}, presetName?: string, moduleRegistry?: ModuleScope) {
        super(
            withOpalTheme(
                options,
                OPAL_LIGHT_FILLS,
                OPAL_LIGHT_STROKES,
                FIBONACCI_STROKES_LIGHT,
                OPAL_NAVIGATOR_TRACK_FILL_OPACITY_LIGHT,
                presetName,
                moduleRegistry
            ),
            presetName,
            moduleRegistry
        );
    }

    override getDefaultColors() {
        return {
            ...super.getDefaultColors(),
            fills: OPAL_LIGHT_FILLS,
            fillsFallback: Object.values(OPAL_LIGHT_FILLS),
            strokes: OPAL_LIGHT_STROKES,
            sequentialColors: getSequentialColors(OPAL_LIGHT_FILLS),
            colorScaleFills: [
                mixHexColors(OPAL_LIGHT_FILLS.ORANGE, OPAL_LIGHT_BACKGROUND, 0.4),
                mixHexColors(OPAL_LIGHT_FILLS.BLUE, OPAL_LIGHT_FOREGROUND, 0.6),
            ],
            secondDivergingColors: [
                mixHexColors(OPAL_LIGHT_FILLS.YELLOW, OPAL_LIGHT_BACKGROUND, 0.4),
                OPAL_LIGHT_FILLS.BLUE,
            ],
            secondSequentialColors: [
                OPAL_LIGHT_FILLS.BLUE,
                mixHexColors(OPAL_LIGHT_FILLS.BLUE, OPAL_LIGHT_BACKGROUND, 0.1),
                mixHexColors(OPAL_LIGHT_FILLS.BLUE, OPAL_LIGHT_BACKGROUND, 0.2),
                mixHexColors(OPAL_LIGHT_FILLS.BLUE, OPAL_LIGHT_BACKGROUND, 0.3),
                mixHexColors(OPAL_LIGHT_FILLS.BLUE, OPAL_LIGHT_BACKGROUND, 0.4),
                mixHexColors(OPAL_LIGHT_FILLS.BLUE, OPAL_LIGHT_BACKGROUND, 0.5),
                mixHexColors(OPAL_LIGHT_FILLS.BLUE, OPAL_LIGHT_BACKGROUND, 0.6),
                mixHexColors(OPAL_LIGHT_FILLS.BLUE, OPAL_LIGHT_BACKGROUND, 0.7),
                mixHexColors(OPAL_LIGHT_FILLS.BLUE, OPAL_LIGHT_BACKGROUND, 0.8),
                mixHexColors(OPAL_LIGHT_FILLS.BLUE, OPAL_LIGHT_BACKGROUND, 0.9),
            ],
            up: { fill: OPAL_LIGHT_FILLS.BLUE, stroke: OPAL_LIGHT_STROKES.BLUE },
            down: { fill: OPAL_LIGHT_FILLS.RED, stroke: OPAL_LIGHT_STROKES.RED },
            neutral: { fill: OPAL_LIGHT_FILLS.GRAY, stroke: OPAL_LIGHT_STROKES.GRAY },
            altUp: { fill: OPAL_LIGHT_FILLS.BLUE, stroke: OPAL_LIGHT_STROKES.BLUE },
            altDown: { fill: OPAL_LIGHT_FILLS.RED, stroke: OPAL_LIGHT_STROKES.RED },
            altNeutral: { fill: OPAL_LIGHT_FILLS.GRAY, stroke: OPAL_LIGHT_STROKES.GRAY },
        };
    }

    override getThemeParameters(): ThemeParamDefaults<WithThemeParams<AgChartAllThemeParams>> {
        return {
            ...super.getThemeParameters(),
            ...OPAL_THEME_PARAMETERS,
            accentColor: '#3730a3',
            foregroundColor: OPAL_LIGHT_FOREGROUND,
            backgroundColor: OPAL_LIGHT_BACKGROUND,
            subtleTextColor: { $mix: [{ $ref: 'textColor' }, { $ref: 'chartBackgroundColor' }, 0.2] },
            chromeSubtleTextColor: { $mix: [{ $ref: 'chromeTextColor' }, { $ref: 'backgroundColor' }, 0.2] },
        };
    }

    protected override getPrivateParameters(): Required<WithThemeParams<AgChartPrivateThemeParams>> {
        return {
            ...super.getPrivateParameters(),
            ...OPAL_PRIVATE_THEME_PARAMETERS,
        };
    }
}
