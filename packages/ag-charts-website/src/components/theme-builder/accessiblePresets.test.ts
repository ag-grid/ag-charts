// @vitest-environment jsdom
// AG Charts validates theme colours through the DOM's own colour parser.
import { describe, expect, it } from 'vitest';

import { _Theme } from 'ag-charts-community';

import { toChartTheme } from './chartsThemeOutput';
import { completePalette } from './paletteModel';
import { findPreset } from './presets';

describe('accessible presets', () => {
    it.each(['accessible-light', 'accessible-dark'])(
        'export the untouched %s preset as code that renders as its stock theme',
        (id) => {
            // The palette, patterns included, is spelt out in full in the export,
            // so this is what holds the recoloured templates to Opal's own.
            const preset = findPreset(id)!;
            const exported = toChartTheme({
                baseTheme: preset.baseTheme,
                params: preset.params,
                palette: completePalette(preset.palette),
                accessibleStyling: preset.accessibleStyling,
            });
            const stock = _Theme.getChartTheme(preset.baseTheme);
            const fromExport = _Theme.getChartTheme(exported);

            expect(fromExport).toBeInstanceOf(stock.constructor);
            expect(fromExport.palette).toEqual(stock.palette);
            expect(fromExport.params).toEqual(stock.params);
            expect(fromExport.config).toEqual(stock.config);
        }
    );
});
