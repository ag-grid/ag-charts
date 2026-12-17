import { existsSync } from 'node:fs';
import { Canvas, ImageData as SkiaImageData, loadImage } from 'skia-canvas';

import { CANVAS_TO_BUFFER_DEFAULTS } from '../../util/test/mockCanvas';
import { type ChartOrProxy, deproxy } from './utils';

/** The device pixels of the chart's own canvas, whichever canvas the mock gave it. */
export function chartImageData(chartOrProxy: ChartOrProxy<any>): ImageData {
    const { canvas } = deproxy(chartOrProxy).ctx.scene;
    return canvas.context.getImageData(0, 0, canvas.width, canvas.height);
}

function cellSize(images: readonly ImageData[]) {
    return {
        cellWidth: Math.max(...images.map(({ width }) => width)),
        cellHeight: Math.max(...images.map(({ height }) => height)),
    };
}

/** One PNG of `images` laid out left to right, then top to bottom, in cells the size of the largest image. */
export function composeContactSheet(images: readonly ImageData[], columns: number): Buffer {
    const { cellWidth, cellHeight } = cellSize(images);
    const sheet = new Canvas(cellWidth * columns, cellHeight * Math.ceil(images.length / columns));
    const context = sheet.getContext('2d');

    for (const [index, { data, width, height }] of images.entries()) {
        const x = (index % columns) * cellWidth;
        const y = Math.floor(index / columns) * cellHeight;
        context.putImageData(new SkiaImageData(data, width, height), x, y);
    }

    return sheet.toBufferSync('png', CANVAS_TO_BUFFER_DEFAULTS);
}

/** The indices of `images` whose cell in the sheet stored at `path` holds different pixels; all of them if none is. */
export async function differingContactSheetCells(
    images: readonly ImageData[],
    columns: number,
    path: string
): Promise<number[]> {
    if (!existsSync(path)) return images.map((_, index) => index);

    const stored = await loadImage(path);
    const canvas = new Canvas(stored.width, stored.height);
    const context = canvas.getContext('2d');
    context.drawImage(stored, 0, 0);

    const { cellWidth, cellHeight } = cellSize(images);
    return images.flatMap(({ data, width, height }, index) => {
        const x = (index % columns) * cellWidth;
        const y = Math.floor(index / columns) * cellHeight;
        if (x + width > stored.width || y + height > stored.height) return [index];
        const cell = context.getImageData(x, y, width, height).data;
        return cell.every((value, offset) => value === data[offset]) ? [] : [index];
    });
}
