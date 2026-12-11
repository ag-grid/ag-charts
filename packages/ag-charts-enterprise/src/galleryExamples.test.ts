import { afterEach, describe, expect, it } from 'vitest';

import type { AgChartInstance } from 'ag-charts-community';
import {
    GALLERY_EXAMPLES,
    getChartAriaLabel,
    setupMockCanvas,
    setupMockConsole,
    waitForChartStability,
} from 'ag-charts-community-test';

import { AgCharts } from './main';
import { prepareEnterpriseTestOptions } from './test/utils';

// The gallery examples are rendered and updated by the series conformance suite, as fixtures of their series types.
describe('Gallery Examples', () => {
    setupMockConsole();
    setupMockCanvas();

    let chart: AgChartInstance | undefined;
    afterEach(() => {
        chart?.destroy();
        chart = undefined;
    });

    describe('accessible name', () => {
        it.each(['SIMPLE_SANKEY_EXAMPLE', 'SIMPLE_CHORD_EXAMPLE'] as const)(
            'names %s by its series count when it has no captions',
            async (exampleName) => {
                const { options } = GALLERY_EXAMPLES[exampleName];
                chart = AgCharts.create(
                    prepareEnterpriseTestOptions({
                        ...options,
                        title: undefined,
                        subtitle: undefined,
                        footnote: undefined,
                    })
                );
                await waitForChartStability(chart);

                expect(getChartAriaLabel(chart)).toBe('chart, 1 series');
            }
        );
    });
});
