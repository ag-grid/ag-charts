import { afterEach, describe, expect, it } from 'vitest';

import { AgCharts } from 'ag-charts-community';
import {
    expectWarningsCalls,
    setupMockCanvas,
    setupMockConsole,
    waitForChartStability,
} from 'ag-charts-community-test';
import type { AgChartInstance, AgGaugeOptions } from 'ag-charts-types';

import { prepareEnterpriseTestOptions } from '../../test/utils';

describe('gauge preset', () => {
    setupMockConsole();
    setupMockCanvas();

    let chart: AgChartInstance | undefined;

    afterEach(() => {
        chart?.destroy();
        chart = undefined;
    });

    it.each(['linear-gauge', 'radial-gauge'])(
        'reports each deprecated %s series option once through createGauge',
        async (type) => {
            // Bespoke: gauges are created through `createGauge`, which the shared factories do not cover.
            const options = {
                type,
                value: 50,
                scale: { min: 0, max: 100, label: { minSpacing: 5, avoidCollisions: false } },
            } as AgGaugeOptions;
            prepareEnterpriseTestOptions(options);
            chart = AgCharts.createGauge(options);
            await waitForChartStability(chart);

            expectWarningsCalls().toEqual([
                [expect.stringContaining('scale.label.minSpacing` is deprecated')],
                [expect.stringContaining('scale.label.avoidCollisions` is deprecated')],
            ]);
        }
    );
});
