import { afterEach, describe, it } from 'vitest';

import { AgCharts } from 'ag-charts-community';
import type { AgChartInstance, AgChartOptions } from 'ag-charts-community';
import {
    compareImageSnapshot,
    describeSeriesConformance,
    setupMockCanvas,
    setupMockConsole,
} from 'ag-charts-community-test';

import { ENTERPRISE_SERIES_FIXTURES } from '../../test/conformance/enterpriseSeriesFixtures';
import { createEnterpriseChart } from '../../test/utils';
import { ukRoadData } from '../map-test/ukRoadData';
import ukRoadTopology from '../map-test/ukRoadTopology.json';

const SIMPLIFIED_EXAMPLE: AgChartOptions = {
    data: ukRoadData,
    topology: ukRoadTopology,
    series: [
        {
            type: 'map-line-background',
        },
    ],
};

describe('MapLineBackgroundSeries', () => {
    setupMockConsole();
    let chart: AgChartInstance;

    afterEach(() => {
        if (chart != null) {
            chart.destroy();
            (chart as unknown) = undefined;
        }
    });

    const ctx = setupMockCanvas();

    const compare = async () => {
        await compareImageSnapshot(chart, ctx);
    };

    describe('Simple Chart', () => {
        it('should render a simple chart', async () => {
            const options: AgChartOptions = { ...SIMPLIFIED_EXAMPLE };

            chart = await createEnterpriseChart(options);
            await compare();
        });
    });
});

describeSeriesConformance(ENTERPRISE_SERIES_FIXTURES['map-line-background'], AgCharts);
