import { afterEach, describe, expect, it } from 'vitest';

import type { AgCartesianChartOptions, AgChartInstance, AgChartOptions } from 'ag-charts-types';

import { setupMockCanvas } from '../../util/test/mockCanvas';
import { setupMockConsole } from '../../util/test/mockConsole';
import {
    describeLabels,
    labelsBelowThreshold,
    measureSeriesLabelContrast,
    withSeriesLabelsEnabled,
} from './seriesLabelContrast';
import { countChartPixels, createChart as createSharedChart } from './utils';

/** The background and the bars: the labels cover some of it, so redrawing without them would show more. */
const BLACK = [0, 0, 0, 255];

const barOptions = (fill: string, color: string): AgCartesianChartOptions =>
    withSeriesLabelsEnabled({
        background: { fill: 'black' },
        data: [
            { x: 'a', y: 1 },
            { x: 'b', y: 2 },
        ],
        series: [{ type: 'bar', xKey: 'x', yKey: 'y', fill, label: { color, placement: 'inside-center' } }],
    });

describe('measureSeriesLabelContrast', () => {
    setupMockConsole();
    setupMockCanvas();

    const charts: AgChartInstance[] = [];
    const createChart = async (options: AgChartOptions) => {
        const chart = await createSharedChart(options);
        charts.push(chart);
        return chart;
    };

    afterEach(() => {
        for (const chart of charts.splice(0)) chart.destroy();
    });

    // White on black measures 21:1 only if the render without text holds none of the labels' white pixels.
    it.each([
        { name: 'white labels on black bars', fill: 'black', color: 'white', expected: 21 },
        { name: 'labels the colour of their bars', fill: 'red', color: 'red', expected: 1 },
    ])('measures $name against the bars, not the glyphs', async ({ fill, color, expected }) => {
        const measured = measureSeriesLabelContrast(await createChart(barOptions(fill, color)));

        expect(measured.map(({ text }) => text)).toEqual(['1', '2']);
        for (const { contrast } of measured) expect(contrast).toBeCloseTo(expected, 1);
    });

    it('measures a chart that is not the first in the test, and redraws its labels', async () => {
        await createChart(barOptions('red', 'red'));
        const chart = await createChart(barOptions('black', 'white'));
        const blackPixels = countChartPixels(chart, BLACK);

        const measured = measureSeriesLabelContrast(chart);

        expect(measured.map(({ contrast }) => contrast.toFixed(0))).toEqual(['21', '21']);
        expect(countChartPixels(chart, BLACK)).toBe(blackPixels);
    });

    it('measures a label at the glyphs that cross a line in its own colour, though most of its box is clear', async () => {
        const chart = await createChart({
            background: { fill: 'black' },
            data: [
                { x: 'a', y: 1 },
                { x: 'b', y: 1 },
            ],
            series: [
                {
                    type: 'line',
                    xKey: 'x',
                    yKey: 'y',
                    stroke: 'white',
                    strokeWidth: 40,
                    marker: { enabled: false },
                    label: { enabled: true, color: 'white', fontSize: 40 },
                },
            ],
        });

        expect(measureSeriesLabelContrast(chart).map(({ contrast }) => contrast.toFixed(0))).toEqual(['1', '1']);
    });

    const caption = { title: { text: 'Title' }, subtitle: { text: 'Subtitle' }, footnote: { text: 'Footnote' } };

    it.each([
        {
            name: 'pie sector and callout labels',
            options: {
                ...caption,
                data: [
                    { fruit: 'Apples', count: 40 },
                    { fruit: 'Pears', count: 35 },
                ],
                series: [
                    {
                        type: 'pie' as const,
                        angleKey: 'count',
                        calloutLabelKey: 'fruit',
                        sectorLabelKey: 'count',
                        legendItemKey: 'fruit',
                    },
                ],
            },
            expected: ['35', '40', 'Apples', 'Pears'],
        },
        {
            name: 'bar labels, without axis titles, legend or captions',
            options: {
                ...withSeriesLabelsEnabled(barOptions('black', 'white')),
                ...caption,
                legend: { enabled: true },
                axes: {
                    x: { type: 'category' as const, position: 'bottom' as const, title: { text: 'X title' } },
                    y: { type: 'number' as const, position: 'left' as const, title: { text: 'Y title' } },
                },
            },
            expected: ['1', '2'],
        },
    ])('measures exactly the $name', async ({ options, expected }) => {
        const measured = measureSeriesLabelContrast(await createChart(options));

        expect(measured.map(({ text }) => text).sort((a, b) => a.localeCompare(b))).toEqual(expected);
    });

    it('reports every label below a threshold, worst first', async () => {
        const measured = measureSeriesLabelContrast(await createChart(barOptions('red', 'red')));
        const below = labelsBelowThreshold(measured, { normal: 4.5, large: 3 });

        expect(below.map(({ text }) => text)).toEqual(['1', '2']);
        expect(describeLabels(below, 1)).toBe('"1" 1.00:1');
    });
});
