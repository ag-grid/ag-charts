import { describe, expect, it } from 'vitest';

import { linearGaugeSeriesOptionsDef } from '../../series/linear-gauge/linearGaugeSeriesOptionsDef';
import { radialGaugeSeriesOptionsDef } from '../../series/radial-gauge/radialGaugeSeriesOptionsDef';
import { GaugePresetModule } from './gaugePresetModule';

function replacedDefPaths(seriesDefs: object, presetDefs: object, prefix = ''): string[] {
    const preset = new Map(Object.entries(presetDefs));
    return Object.entries(seriesDefs).flatMap(([key, def]) => {
        const presetDef = preset.get(key);
        if (presetDef === def) return [];
        const isNested = typeof def === 'object' && typeof presetDef === 'object';
        return isNested ? replacedDefPaths(def, presetDef, `${prefix}${key}.`) : [`${prefix}${key}`];
    });
}

describe('GaugePresetModule', () => {
    // `reportsSeriesAdvisories` silences the series pass, so any series def the preset replaces loses its advisories.
    it.each([
        ['linear-gauge', linearGaugeSeriesOptionsDef],
        ['radial-gauge', radialGaugeSeriesOptionsDef],
    ] as const)('keeps every %s series def so its advisories still report', (type, seriesDefs) => {
        const presetDefs = new Map(Object.entries(GaugePresetModule.options)).get(type) ?? {};

        expect(replacedDefPaths(seriesDefs, presetDefs)).toEqual([
            'context',
            'tooltip.range',
            'tooltip.position.anchorTo',
            'type',
        ]);
    });
});
