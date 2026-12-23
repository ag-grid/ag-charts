import type { ModuleScope } from 'ag-charts-core';
import type {
    AgChartAllThemeParams,
    AgChartPrivateThemeParams,
    AgChartTheme,
    AgThemeOverrides,
    WithThemeParams,
} from 'ag-charts-types';

import type { ThemeParamDefaults } from './chartTheme';
import { DarkTheme } from './darkTheme';
import {
    OPAL_PRIVATE_THEME_PARAMETERS,
    OPAL_THEME_PARAMETERS,
    OPAL_THEME_TEMPLATE,
    mixHexColors,
    opalDefaultColors,
    opalPalette,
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

const OPAL_DARK_PALETTE = opalPalette(OPAL_DARK_FILLS, OPAL_DARK_STROKES);

export class OpalDark extends DarkTheme {
    constructor(options: AgChartTheme = {}, presetName?: string, moduleRegistry?: ModuleScope) {
        super({ ...options, palette: { ...OPAL_DARK_PALETTE, ...options.palette } }, presetName, moduleRegistry);
    }

    protected override getThemeTemplate(): WithThemeParams<AgThemeOverrides> {
        return OPAL_THEME_TEMPLATE;
    }

    override getDefaultColors() {
        return {
            ...super.getDefaultColors(),
            ...opalDefaultColors(OPAL_DARK_FILLS, OPAL_DARK_STROKES, OPAL_DARK_BACKGROUND),
            colorScaleFills: [
                mixHexColors(OPAL_DARK_FILLS.BLUE, OPAL_DARK_BACKGROUND, 0.6),
                mixHexColors(OPAL_DARK_FILLS.ORANGE, OPAL_DARK_FOREGROUND, 0.4),
            ],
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
