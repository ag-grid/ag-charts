import { Canvas, ImageData as SkiaImageData } from 'skia-canvas';

import { CANVAS_TO_BUFFER_DEFAULTS } from '../../util/test/mockCanvas';
import { type ChartOrProxy, deproxy } from './utils';

/** The device pixels of the chart's own canvas, whichever canvas the mock gave it. */
export function chartImageData(chartOrProxy: ChartOrProxy<any>): ImageData {
    const { canvas } = deproxy(chartOrProxy).ctx.scene;
    return canvas.context.getImageData(0, 0, canvas.width, canvas.height);
}

/** One PNG of `images` laid out left to right, then top to bottom, in cells the size of the largest image. */
export function composeContactSheet(images: readonly ImageData[], columns: number): Buffer {
    const cellWidth = Math.max(...images.map(({ width }) => width));
    const cellHeight = Math.max(...images.map(({ height }) => height));
    const sheet = new Canvas(cellWidth * columns, cellHeight * Math.ceil(images.length / columns));
    const context = sheet.getContext('2d');

    for (const [index, { data, width, height }] of images.entries()) {
        const x = (index % columns) * cellWidth;
        const y = Math.floor(index / columns) * cellHeight;
        context.putImageData(new SkiaImageData(data, width, height), x, y);
    }

    return sheet.toBufferSync('png', CANVAS_TO_BUFFER_DEFAULTS);
}
