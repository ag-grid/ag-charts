import type { AgChartOptions, AgTreemapSeriesOptions } from 'ag-charts-community';

import { type DataChart, createDataChart } from '../agChart';
import { THEME, pageColor } from '../chartTheme';
import { fmtInt } from '../format';
import type { PageRow } from '../types';

export function createPageTreemapChart(data: PageRow[]): DataChart<PageRow[]> {
    return createDataChart(data, (data): AgChartOptions => {
        const series: AgTreemapSeriesOptions<PageRow> = {
            type: 'treemap',
            labelKey: 'pageTitle',
            secondaryLabelKey: 'pageviews',
            sizeKey: 'pageviews',
            sizeName: 'Page views',
            tile: {
                cornerRadius: 6,
                gap: 8,
                itemPadding: 8,
                fillOpacity: 0.85,
                label: {
                    textAlign: 'left',
                    verticalAlign: 'bottom',
                    fontSize: 16,
                    fontWeight: 'bold',
                    minimumFontSize: 10,
                },
                secondaryLabel: {
                    textAlign: 'left',
                    verticalAlign: 'bottom',
                    minimumFontSize: 9,
                    formatter: ({ value }) => fmtInt(Number(value)),
                },
            },
            itemStyler: ({ datum }) => ({ fill: pageColor(datum.pageTitle) }),
        };

        return {
            theme: THEME,
            data,
            series: [series],
            padding: 0,
            formatter: {
                size: ({ value }) => fmtInt(Number(value)),
            },
        };
    });
}
