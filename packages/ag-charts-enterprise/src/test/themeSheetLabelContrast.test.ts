import { afterEach, describe, expect, it } from 'vitest';

import type { AgChartInstance, AgChartOptions, AgRadialGaugeOptions } from 'ag-charts-community';
import { AgCharts } from 'ag-charts-community';
import {
    measureSeriesLabelContrast,
    setupMockCanvas,
    setupMockConsole,
    waitForChartStability,
} from 'ag-charts-community-test';

import { createEnterpriseChart, prepareEnterpriseTestOptions } from './utils';

describe('measureSeriesLabelContrast on enterprise series', () => {
    setupMockConsole();
    setupMockCanvas();

    let chart: AgChartInstance | undefined;

    afterEach(() => {
        chart?.destroy();
        chart = undefined;
    });

    const caption = { title: { text: 'Title' }, subtitle: { text: 'Subtitle' }, footnote: { text: 'Footnote' } };

    it('measures exactly the sankey node labels', async () => {
        chart = await createEnterpriseChart({
            ...caption,
            data: [
                { from: 'Coal', to: 'Power', size: 3 },
                { from: 'Gas', to: 'Power', size: 2 },
                { from: 'Power', to: 'Homes', size: 5 },
            ],
            series: [{ type: 'sankey', fromKey: 'from', toKey: 'to', sizeKey: 'size' }],
        } satisfies AgChartOptions);

        expect(
            measureSeriesLabelContrast(chart)
                .map(({ text }) => text)
                .sort((a, b) => a.localeCompare(b))
        ).toEqual(['Coal', 'Gas', 'Homes', 'Power']);
    });

    it('measures exactly the radial gauge value and scale labels', async () => {
        const options: AgRadialGaugeOptions = {
            ...caption,
            type: 'radial-gauge',
            value: 70,
            scale: { min: 0, max: 100, interval: { values: [0, 50, 100] } },
        };
        prepareEnterpriseTestOptions(options);
        // Bespoke: gauges need `createGauge`.
        chart = AgCharts.createGauge(options);
        await waitForChartStability(chart);

        expect(
            measureSeriesLabelContrast(chart)
                .map(({ text }) => text)
                .sort((a, b) => a.localeCompare(b))
        ).toEqual(['0', '100', '50', '70']);
    });
});
