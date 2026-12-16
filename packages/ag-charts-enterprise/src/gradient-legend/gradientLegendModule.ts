import { type AgGradientLegendOptions, VERSION } from 'ag-charts-community';
import {
    FILL_GRADIENT_BLANK_DEFAULTS,
    FILL_IMAGE_BLANK_DEFAULTS,
    FILL_PATTERN_BLANK_DEFAULTS,
    LEGEND_BACKGROUND_FILL,
    LEGEND_CONTAINER_THEME,
    type PluginModuleDefinition,
    gradientLegendOptionsDefs,
    themeLineHeight,
} from 'ag-charts-core';

import { GradientLegend } from './gradientLegend';

export const GradientLegendModule: PluginModuleDefinition<AgGradientLegendOptions> = {
    type: 'plugin',
    name: 'gradientLegend',
    enterprise: true,
    version: VERSION,
    // removable: 'standalone-only',

    options: gradientLegendOptionsDefs,
    themeTemplate: {
        ...LEGEND_CONTAINER_THEME,
        enabled: false,
        position: 'bottom',
        spacing: 20,
        scale: {
            padding: 13,
            label: {
                color: { $ref: 'legendLabelColor' },
                fontSize: { $ref: 'legendLabelFontSize' },
                lineHeight: themeLineHeight('legendLabelLineHeight'),
                fontFamily: { $ref: 'legendLabelFontFamily' },
                fontWeight: { $ref: 'legendLabelFontWeight' },
                collision: {
                    alwaysShow: false,
                    threshold: { $path: ['../minSpacing', 5] },
                },
            },
            interval: {
                minSpacing: 15,
            },
        },
        gradient: {
            preferredLength: 240,
            thickness: 16,
        },
        reverseOrder: false,
        fill: {
            $applySwitch: [
                { $path: 'type' },
                LEGEND_BACKGROUND_FILL,
                ['gradient', FILL_GRADIENT_BLANK_DEFAULTS],
                ['pattern', FILL_PATTERN_BLANK_DEFAULTS],
                ['image', FILL_IMAGE_BLANK_DEFAULTS],
            ],
        },
    },

    create: (ctx) => {
        const moduleInstance = new GradientLegend(ctx);
        moduleInstance.attachLegend(ctx.scene);
        return moduleInstance;
    },
};
