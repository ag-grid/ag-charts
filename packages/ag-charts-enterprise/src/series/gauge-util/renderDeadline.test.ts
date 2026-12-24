import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AgGaugeOptions, AgLinearGaugeOptions } from 'ag-charts-community';
import { AgCharts } from 'ag-charts-community';
import {
    type ChartOrProxy,
    getSeriesAt,
    setupMockCanvas,
    setupMockConsole,
    setupSkippableClock,
} from 'ag-charts-community-test';
import { RENDER_DEADLINE } from 'ag-charts-core';

import { destroyChart } from '../../test/enterpriseSeriesAccessors';
import { prepareEnterpriseTestOptions } from '../../test/utils';

describe('gauge render deadline', () => {
    setupMockConsole();
    setupMockCanvas();
    const skipTime = setupSkippableClock();

    let chart: ChartOrProxy<any>;

    afterEach(() => {
        chart = destroyChart(chart);
    });

    it.each<[string, (scale?: AgLinearGaugeOptions['scale']) => AgGaugeOptions]>([
        ['linear', (scale) => ({ type: 'linear-gauge', direction: 'horizontal', value: 60, scale })],
        ['radial', (scale) => ({ type: 'radial-gauge', value: 60, scale })],
    ])('reaches the scale a %s gauge already has', async (_name, gaugeOptions) => {
        const options = prepareEnterpriseTestOptions(gaugeOptions());
        const proxy = AgCharts.createGauge(options);
        chart = proxy;
        await proxy.waitForUpdate();
        const series = getSeriesAt(proxy);
        const formatter = vi.fn(({ value }: { value: unknown }) => {
            skipTime(25);
            return String(value);
        });
        const scale = { min: 0, max: 100, interval: { step: 0.5 }, label: { formatter } };
        const deadline = { [RENDER_DEADLINE]: performance.now() + 2000 };

        await expect(proxy.update({ ...options, scale, ...deadline })).rejects.toThrow('Render deadline exceeded');

        expect(getSeriesAt(proxy)).toBe(series);
        expect(formatter).toHaveBeenCalled();
        expect(formatter.mock.calls.length).toBeLessThan(100);
    });
});
