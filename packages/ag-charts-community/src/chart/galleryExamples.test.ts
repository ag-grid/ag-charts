import { afterEach, describe, expect, it } from 'vitest';

import type { AgChartInstance } from 'ag-charts-types';

import { AgCharts } from '../api/agCharts';
import { EXAMPLES } from './test/examples-gallery';
import { setupMockCanvas, setupMockConsole, waitForChartStability } from './test/utils';

// The gallery examples are rendered and updated by the series conformance suite, as fixtures of their series types.
describe('Gallery Examples', () => {
    setupMockConsole();
    setupMockCanvas();

    let chart: AgChartInstance | undefined;
    afterEach(() => {
        chart?.destroy();
        chart = undefined;
    });

    it('should execute with London timezone', () => {
        expect(new Date(2023, 0, 1).getTimezoneOffset()).toEqual(0);
    });

    // The conformance suite prepares every chart's options; this keeps one chart on the options a user passes.
    it('creates a chart from unprepared example options', async () => {
        const example = EXAMPLES.BAR_CHART_EXAMPLE;
        // Bespoke: the example options are deliberately created unprepared.
        chart = AgCharts.create(example.options);
        await waitForChartStability(chart);
        await example.assertions(chart);
    });
});
