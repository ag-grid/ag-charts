import { Canvas } from 'skia-canvas';
import { afterAll, afterEach, beforeAll, beforeEach } from 'vitest';

import { resetIds } from 'ag-charts-core';
import { CANVAS_HEIGHT, CANVAS_WIDTH, mockCanvas } from 'ag-charts-test';

export { CANVAS_HEIGHT, CANVAS_WIDTH, toMatchImage, mockCanvas } from 'ag-charts-test';

const { extractImageData, CANVAS_TO_BUFFER_DEFAULTS } = mockCanvas;
export { extractImageData, CANVAS_TO_BUFFER_DEFAULTS };

type MockCanvasContext = ReturnType<typeof setupMockCanvas>;

/**
 * Like {@link setupMockCanvas}, but for the whole `describe` rather than each test, so that one chart created in a
 * `beforeAll` keeps drawing onto the snapshot canvas across the tests that share it.
 */
export function setupSharedMockCanvas({ width = CANVAS_WIDTH, height = CANVAS_HEIGHT } = {}): MockCanvasContext {
    const mockCtx: mockCanvas.MockContext = new mockCanvas.MockContext(width, height, document);
    mockCtx.mockText = true;

    beforeAll(() => {
        resetIds();

        mockCanvas.setup(mockCtx);
    });

    afterAll(() => {
        mockCanvas.teardown(mockCtx);
    });

    return mockCtx.ctx;
}

export function setupMockCanvas({ width = CANVAS_WIDTH, height = CANVAS_HEIGHT } = {}): {
    nodeCanvas: Canvas;
    snapshot: () => ImageData;
    getRenderContext2D: () => CanvasRenderingContext2D;
    getActiveCanvasInstances: () => Canvas[];
    getActiveOffscreenCanvasInstances: () => OffscreenCanvas[];
} {
    const mockCtx: mockCanvas.MockContext = new mockCanvas.MockContext(width, height, document);
    mockCtx.mockText = true;

    beforeEach(() => {
        resetIds();

        mockCanvas.setup(mockCtx);
    });

    afterEach(() => {
        mockCanvas.teardown(mockCtx);
    });

    return mockCtx.ctx;
}
