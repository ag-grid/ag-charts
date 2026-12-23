import { describe, it } from 'vitest';

import { type AgChartOptions, AgCharts } from 'ag-charts-community';
import {
    canvasImage,
    expectNonBlank,
    expectSamePixels,
    prepareTestOptions,
    setupMockCanvas,
    setupMockConsole,
    waitForChartStability,
} from 'ag-charts-community-test';

import ukTopology from '../series/map-test/ukTopology.json';

const DATA = [
    { id: 'a', x: 4, y: 5, low: 4, size: 10, lat: 53, lon: -2.5, fill: 'crimson' },
    { id: 'b', x: 5, y: 5, low: 4, size: 10, lat: 53, lon: -2, fill: 'seagreen' },
    { id: 'c', x: 6, y: 5, low: 4, size: 10, lat: 53, lon: -1.5, fill: 'royalblue' },
];

const itemStyler = ({ datum }: { datum: (typeof DATA)[number] }) => ({ fill: datum.fill });
const marker = { enabled: true, size: 90, fillOpacity: 1, itemStyler };
const bubbleMarker = { sizeKey: 'size', minSize: 90, maxSize: 90, fillOpacity: 1, itemStyler };
const cartesian = (series: object) => ({
    series: [{ xKey: 'x', yKey: 'y', ...series }],
    axes: { x: { type: 'number', min: 0, max: 10 }, y: { type: 'number', min: 0, max: 10 } },
});
const radar = (type: string) => ({
    series: [{ type, angleKey: 'id', radiusKey: 'y', marker: { ...marker, size: 450 } }],
});

const CASES: Record<string, object> = {
    bubble: cartesian({ type: 'bubble', ...bubbleMarker }),
    line: cartesian({ type: 'line', marker }),
    area: cartesian({ type: 'area', marker }),
    'range-area': cartesian({ type: 'range-area', yKey: undefined, yLowKey: 'low', yHighKey: 'y', marker }),
    'map-marker': {
        topology: ukTopology,
        series: [
            { type: 'map-shape-background' },
            { type: 'map-marker', latitudeKey: 'lat', longitudeKey: 'lon', ...bubbleMarker },
        ],
    },
    'radar-line': radar('radar-line'),
    'radar-area': radar('radar-area'),
};

describe('marker draw order after a data update', () => {
    setupMockConsole();
    setupMockCanvas();

    const [a, b, c] = DATA;
    describe.each(Object.keys(CASES))('%s', (type) => {
        it.each([
            { change: 'reversed', from: DATA, to: [c, b, a] },
            { change: 'given an item in the middle', from: [a, c], to: DATA },
        ])('matches a new chart when the data is $change', async ({ from, to }) => {
            const create = async (data: typeof DATA) => {
                const options = { ...CASES[type], data, animation: { enabled: false } } as AgChartOptions;
                const chart = AgCharts.create(prepareTestOptions(options));
                await waitForChartStability(chart);
                return chart;
            };
            const updated = await create(from);
            await updated.updateDelta({ data: to });
            await waitForChartStability(updated);
            const updatedImage = canvasImage(updated);
            updated.destroy();
            const fresh = await create(to);

            expectNonBlank(updatedImage);
            expectSamePixels(updatedImage, canvasImage(fresh));

            fresh.destroy();
        });
    });
});
