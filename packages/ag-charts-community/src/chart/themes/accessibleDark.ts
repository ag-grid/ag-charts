import { type ModuleScope, getSequentialColors } from 'ag-charts-core';
import type { AgChartAllThemeParams, AgChartPrivateThemeParams, AgChartTheme, WithThemeParams } from 'ag-charts-types';

import {
    ACCESSIBLE_THEME_PARAMETERS,
    SEPARATOR_PRIMARY,
    mixHexColors,
    withAccessibleTheme,
} from './accessibleThemeOverrides';
import type { ThemeParamDefaults } from './chartTheme';
import { DarkTheme } from './darkTheme';

const ACCESSIBLE_DARK_BACKGROUND = '#000';
const ACCESSIBLE_DARK_FOREGROUND = '#fff';

const ACCESSIBLE_DARK_FILLS = {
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

const ACCESSIBLE_DARK_STROKES = {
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

export class AccessibleDark extends DarkTheme {
    constructor(options: AgChartTheme = {}, presetName?: string, moduleRegistry?: ModuleScope) {
        super(withAccessibleTheme(options, ACCESSIBLE_DARK_FILLS, ACCESSIBLE_DARK_STROKES), presetName, moduleRegistry);
    }

    override getDefaultColors() {
        return {
            ...super.getDefaultColors(),
            fills: ACCESSIBLE_DARK_FILLS,
            fillsFallback: Object.values(ACCESSIBLE_DARK_FILLS),
            strokes: ACCESSIBLE_DARK_STROKES,
            sequentialColors: getSequentialColors(ACCESSIBLE_DARK_FILLS),
            colorScaleFills: [
                mixHexColors(ACCESSIBLE_DARK_FILLS.BLUE, ACCESSIBLE_DARK_BACKGROUND, 0.6),
                mixHexColors(ACCESSIBLE_DARK_FILLS.ORANGE, ACCESSIBLE_DARK_FOREGROUND, 0.4),
            ],
            up: { fill: ACCESSIBLE_DARK_FILLS.BLUE, stroke: ACCESSIBLE_DARK_STROKES.BLUE },
            down: { fill: ACCESSIBLE_DARK_FILLS.RED, stroke: ACCESSIBLE_DARK_STROKES.RED },
            neutral: { fill: ACCESSIBLE_DARK_FILLS.GRAY, stroke: ACCESSIBLE_DARK_STROKES.GRAY },
            altUp: { fill: ACCESSIBLE_DARK_FILLS.BLUE, stroke: ACCESSIBLE_DARK_STROKES.BLUE },
            altDown: { fill: ACCESSIBLE_DARK_FILLS.RED, stroke: ACCESSIBLE_DARK_STROKES.RED },
            altNeutral: { fill: ACCESSIBLE_DARK_FILLS.GRAY, stroke: ACCESSIBLE_DARK_STROKES.GRAY },
        };
    }

    protected override getPrivateParameters(): Required<WithThemeParams<AgChartPrivateThemeParams>> {
        return {
            ...super.getPrivateParameters(),
            annotationHandleColor: { $ref: 'backgroundColor' },
            annotationTextboxBackgroundColor: { $foregroundBackgroundMix: 0.1 },
            annotationTextboxBorderColor: SEPARATOR_PRIMARY,
        };
    }

    override getThemeParameters(): ThemeParamDefaults<WithThemeParams<AgChartAllThemeParams>> {
        return {
            ...super.getThemeParameters(),
            ...ACCESSIBLE_THEME_PARAMETERS,
            accentColor: '#a5b4fc',
            foregroundColor: ACCESSIBLE_DARK_FOREGROUND,
            backgroundColor: ACCESSIBLE_DARK_BACKGROUND,
            subtleTextColor: { $mix: [{ $ref: 'textColor' }, { $ref: 'chartBackgroundColor' }, 0.3] },
            chromeSubtleTextColor: { $mix: [{ $ref: 'chromeTextColor' }, { $ref: 'backgroundColor' }, 0.3] },
        };
    }
}
