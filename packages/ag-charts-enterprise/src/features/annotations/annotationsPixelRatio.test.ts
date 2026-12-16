import { afterEach, describe, it } from 'vitest';

import type { AgChartInstance } from 'ag-charts-community';
import { setupMockCanvas, withUndocumentedChartOptions } from 'ag-charts-community-test';
import { CANVAS_HEIGHT, CANVAS_WIDTH } from 'ag-charts-test';

import { ANNOTATIONS_EXAMPLE_OPTIONS, compareAnnotationsSnapshot, createAnnotationsChart } from './test/fixture';

const PIXEL_RATIO = 0.5;

describe('Annotations at a device pixel ratio below 1', () => {
    // The mock canvas is the device size of the chart, so it shrinks with the ratio; annotations.test.ts fixes it at 1.
    const ctx = setupMockCanvas({ width: CANVAS_WIDTH * PIXEL_RATIO, height: CANVAS_HEIGHT * PIXEL_RATIO });
    let chart: AgChartInstance;

    afterEach(() => {
        chart?.destroy();
        (chart as unknown) = undefined;
    });

    it('should keep lines with text full length', async () => {
        const text = { label: 'Lorem ipsum', position: 'center', alignment: 'center' } as const;
        const date = (value: string) => ({ __type: 'date' as const, value });

        chart = await createAnnotationsChart({
            ...withUndocumentedChartOptions(ANNOTATIONS_EXAMPLE_OPTIONS, { overrideDevicePixelRatio: PIXEL_RATIO }),
            initialState: {
                annotations: [
                    { type: 'horizontal-line', value: 90, text },
                    { type: 'horizontal-line', value: 70, text: { ...text, alignment: 'left' } },
                    { type: 'vertical-line', value: date('2024-08-01'), text },
                    {
                        type: 'line',
                        start: { x: date('2024-02-01'), y: 20 },
                        end: { x: date('2024-12-01'), y: 50 },
                        text,
                    },
                    {
                        type: 'date-price-range',
                        start: { x: date('2024-03-01'), y: 30 },
                        end: { x: date('2024-06-01'), y: 60 },
                        text,
                    },
                ],
            },
        });

        await compareAnnotationsSnapshot(chart, ctx);
    });
});
