import { type ModuleScope, getSequentialColors } from 'ag-charts-core';
import type { AgChartAllThemeParams, AgChartPrivateThemeParams, AgChartTheme, WithThemeParams } from 'ag-charts-types';

import type { ThemeParamDefaults } from './chartTheme';
import { DarkTheme } from './darkTheme';
import {
    FIBONACCI_STROKES_DARK,
    OPAL_NAVIGATOR_TRACK_FILL_OPACITY_DARK,
    OPAL_PRIVATE_THEME_PARAMETERS,
    OPAL_THEME_PARAMETERS,
    mixHexColors,
    withOpalTheme,
} from './opalThemeOverrides';

const OPAL_DARK_BACKGROUND = '#000';
const OPAL_DARK_FOREGROUND = '#fff';

const OPAL_DARK_FILLS = {
    BLUE: '#56b4e9',
    ORANGE: '#e69f00',
    GREEN: '#2fbf8f',
    PURPLE: '#b39ddb',
    YELLOW: '#f0e442',
    PINK: '#e48bc0',
    RED: '#ff7b6b',
    GRAY: '#c0c0c0',
    LIME: '#a6d854',
    PERIWINKLE: '#8c9eff',
};

const OPAL_DARK_STROKES = {
    BLUE: '#7acdff',
    ORANGE: '#feba46',
    GREEN: '#52d9a8',
    PURPLE: '#ccb6f6',
    YELLOW: '#fdf153',
    PINK: '#ffa5da',
    RED: '#fea89c',
    GRAY: '#dadada',
    LIME: '#bff370',
    PERIWINKLE: '#adbbfe',
};

export class OpalDark extends DarkTheme {
    constructor(options: AgChartTheme = {}, presetName?: string, moduleRegistry?: ModuleScope) {
        super(
            withOpalTheme(
                options,
                OPAL_DARK_FILLS,
                OPAL_DARK_STROKES,
                FIBONACCI_STROKES_DARK,
                OPAL_NAVIGATOR_TRACK_FILL_OPACITY_DARK,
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
            fills: OPAL_DARK_FILLS,
            fillsFallback: Object.values(OPAL_DARK_FILLS),
            strokes: OPAL_DARK_STROKES,
            sequentialColors: getSequentialColors(OPAL_DARK_FILLS),
            colorScaleFills: [
                mixHexColors(OPAL_DARK_FILLS.BLUE, OPAL_DARK_BACKGROUND, 0.6),
                mixHexColors(OPAL_DARK_FILLS.ORANGE, OPAL_DARK_FOREGROUND, 0.4),
            ],
            secondDivergingColors: [
                mixHexColors(OPAL_DARK_FILLS.YELLOW, OPAL_DARK_BACKGROUND, 0.4),
                OPAL_DARK_FILLS.BLUE,
            ],
            secondSequentialColors: [
                OPAL_DARK_FILLS.BLUE,
                mixHexColors(OPAL_DARK_FILLS.BLUE, OPAL_DARK_BACKGROUND, 0.1),
                mixHexColors(OPAL_DARK_FILLS.BLUE, OPAL_DARK_BACKGROUND, 0.2),
                mixHexColors(OPAL_DARK_FILLS.BLUE, OPAL_DARK_BACKGROUND, 0.3),
                mixHexColors(OPAL_DARK_FILLS.BLUE, OPAL_DARK_BACKGROUND, 0.4),
                mixHexColors(OPAL_DARK_FILLS.BLUE, OPAL_DARK_BACKGROUND, 0.5),
                mixHexColors(OPAL_DARK_FILLS.BLUE, OPAL_DARK_BACKGROUND, 0.6),
                mixHexColors(OPAL_DARK_FILLS.BLUE, OPAL_DARK_BACKGROUND, 0.7),
                mixHexColors(OPAL_DARK_FILLS.BLUE, OPAL_DARK_BACKGROUND, 0.8),
                mixHexColors(OPAL_DARK_FILLS.BLUE, OPAL_DARK_BACKGROUND, 0.9),
            ],
            up: { fill: OPAL_DARK_FILLS.BLUE, stroke: OPAL_DARK_STROKES.BLUE },
            down: { fill: OPAL_DARK_FILLS.RED, stroke: OPAL_DARK_STROKES.RED },
            neutral: { fill: OPAL_DARK_FILLS.GRAY, stroke: OPAL_DARK_STROKES.GRAY },
            altUp: { fill: OPAL_DARK_FILLS.BLUE, stroke: OPAL_DARK_STROKES.BLUE },
            altDown: { fill: OPAL_DARK_FILLS.RED, stroke: OPAL_DARK_STROKES.RED },
            altNeutral: { fill: OPAL_DARK_FILLS.GRAY, stroke: OPAL_DARK_STROKES.GRAY },
        };
    }

    protected override getPrivateParameters(): Required<WithThemeParams<AgChartPrivateThemeParams>> {
        return {
            ...super.getPrivateParameters(),
            ...OPAL_PRIVATE_THEME_PARAMETERS,
        };
    }

    override getThemeParameters(): ThemeParamDefaults<WithThemeParams<AgChartAllThemeParams>> {
        return {
            ...super.getThemeParameters(),
            ...OPAL_THEME_PARAMETERS,
            accentColor: '#a5b4fc',
            foregroundColor: OPAL_DARK_FOREGROUND,
            backgroundColor: OPAL_DARK_BACKGROUND,
            subtleTextColor: { $mix: [{ $ref: 'textColor' }, { $ref: 'chartBackgroundColor' }, 0.3] },
            chromeSubtleTextColor: { $mix: [{ $ref: 'chromeTextColor' }, { $ref: 'backgroundColor' }, 0.3] },
        };
    }
}
