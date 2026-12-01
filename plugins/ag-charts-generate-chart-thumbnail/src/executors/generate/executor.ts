/* eslint-disable no-console */
import type { ExecutorContext } from '@nx/devkit';
import { consolePrefix, ensureDirectory, readJSONFile } from 'ag-shared/plugin-utils';
import path from 'path';
import { Canvas, DOMMatrix, Image, Path2D } from 'skia-canvas';

import type { AgChartThemeName } from 'ag-charts-community';
import { ConfiguredCanvasMixin } from 'ag-charts-core';

import { registerThumbnailFonts } from './generator/fonts';
import { generateThumbnail, prepareExample } from './generator/thumbnailGenerator';

global.Path2D = Path2D;
global.DOMMatrix = DOMMatrix as any;
global.Image = Image as any;
global.OffscreenCanvas = ConfiguredCanvasMixin(Canvas) as any;

registerThumbnailFonts();

export type ExecutorOptions = {
    outputPath: string;
    generatedExamplePath: string;
};

const THEMES: Record<AgChartThemeName, boolean> = {
    'ag-default': true,
    'ag-default-dark': true,
    'ag-material': true,
    'ag-material-dark': true,
    'ag-polychroma': true,
    'ag-polychroma-dark': true,
    'ag-sheets': true,
    'ag-sheets-dark': true,
    'ag-vivid': true,
    'ag-vivid-dark': true,
    'ag-financial': false,
    'ag-financial-dark': false,
    'ag-accessible': true,
    'ag-accessible-dark': true,
    'ag-accessible-financial': false,
    'ag-accessible-financial-dark': false,
};

export default async function (options: ExecutorOptions, ctx: ExecutorContext) {
    try {
        await generateFiles(options, ctx);

        return { success: true, terminalOutput: `Generating thumbnails for [${options.generatedExamplePath}]` };
    } catch (e) {
        console.error(e);
        return { success: false };
    }
}

export async function generateFiles(
    options: ExecutorOptions,
    ctx: Pick<ExecutorContext, 'projectName' | 'targetName' | 'configurationName'>
) {
    const { generatedExamplePath, outputPath } = options;
    const name = `${ctx.projectName}:${ctx.targetName}:${ctx.configurationName ?? ''}`;
    const jsonPath = path.join(generatedExamplePath, 'plain', 'vanilla', 'contents.json');
    const example = await readJSONFile(jsonPath);
    const production = ['production', 'staging', 'archive'].includes(ctx.configurationName ?? '');
    const dpiOutputs = production ? [1, 2] : [1];

    if (example == null) {
        throw new Error(`Unable to read generated example: [${jsonPath}]`);
    }

    await ensureDirectory(outputPath);

    const timesCalled = await consolePrefix(`[${ctx.projectName}] `, async () => {
        const prepared = prepareExample(example);

        for (const theme of Object.keys(THEMES) as AgChartThemeName[]) {
            if (!THEMES[theme]) continue;

            for (const dpi of dpiOutputs) {
                try {
                    await generateThumbnail({ prepared, theme, outputPath, dpi, mockText: false });
                } catch (e) {
                    console.error(`Unable to render example [${name}] with theme [${theme}]`, e);
                    throw e;
                }
            }
        }

        // Generate a platform agnostic (font-wise) rendering for visual comparison purposes.
        await generateThumbnail({ prepared, theme: 'ag-default', outputPath, dpi: 1, mockText: true });
    });

    if (timesCalled.error > 0) {
        throw new Error(`Error when rendering example [${name}] - see console output.`);
    }
}
