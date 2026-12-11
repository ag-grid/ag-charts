import { LABEL_CONTRAST_THRESHOLDS, labelsBelowThreshold, measureSeriesLabelContrast } from 'ag-charts-community-test';

import type { ThemeSheetCheck } from './themeContactSheet';

type ContrastTheme = keyof typeof LABEL_CONTRAST_THRESHOLDS;

/**
 * Tiles whose labels are below the theme's threshold today, by theme and tile name, with the ticket or reason. An entry
 * fails once the labels pass, so that it is removed.
 */
export const LABEL_CONTRAST_EXEMPTIONS: Partial<Record<ContrastTheme, Record<string, string>>> = {
    'ag-default-dark': {
        area: "AG-19811: labels over the theme's own area fill",
        heatmap: "AG-19811: labels over the theme's own cell colours",
    },
};

export const LABEL_CONTRAST_CHECK: ThemeSheetCheck = {
    name: 'series labels contrast with what they are drawn over',
    run: ({ theme, tile, chart }) => {
        const measured = measureSeriesLabelContrast(chart);
        const threshold = LABEL_CONTRAST_THRESHOLDS[theme as ContrastTheme];
        const below = threshold == null ? [] : labelsBelowThreshold(measured, threshold);
        const exemption = LABEL_CONTRAST_EXEMPTIONS[theme as ContrastTheme]?.[tile.name];

        expect(measured.length).toBeGreaterThan(0);
        expect({ exempt: exemption != null, below }).toEqual({ exempt: below.length > 0, below });
    },
};
