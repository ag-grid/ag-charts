import { afterEach, describe, it } from 'vitest';

import type { AgCartesianChartOptions, IntegratedModule } from 'ag-charts-types';

import { prepareTestOptions, setupMockCanvas, setupMockConsole, waitForChartStability } from './utils';

/** Standalone mode warns about a legend item shared by series with different fills; integrated mode does not. */
export const sharedLegendItemOptions = (): AgCartesianChartOptions =>
    prepareTestOptions({
        data: [{ x: 'a', y: 1, z: 2 }],
        series: [
            { type: 'bar', xKey: 'x', yKey: 'y', yName: 'shared', fill: 'red' },
            { type: 'bar', xKey: 'x', yKey: 'z', yName: 'shared', fill: 'blue' },
        ],
    });

/** The contract every Integrated Charts module's `create` meets. */
export function testIntegratedModuleCreate(module: IntegratedModule) {
    describe('create', () => {
        setupMockConsole();
        setupMockCanvas();

        let chart: ReturnType<IntegratedModule['create']> | undefined;
        afterEach(() => {
            chart?.destroy();
            chart = undefined;
        });

        // `setupMockConsole` fails the test on the standalone-only warning.
        it('creates charts in integrated mode when the options set no mode', async () => {
            const created = module.create(sharedLegendItemOptions());
            chart = created;
            await waitForChartStability(created);

            await created.update(sharedLegendItemOptions());
            await waitForChartStability(created);
        });
    });
}
