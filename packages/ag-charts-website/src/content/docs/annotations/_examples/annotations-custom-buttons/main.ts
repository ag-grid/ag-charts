import {
    AgCartesianChartOptions,
    AgCharts,
    AgLineSeriesOptions,
    AnimationModule,
    AnnotationsModule,
    CategoryAxisModule,
    ChartToolbarModule,
    LineSeriesModule,
    ModuleRegistry,
    NumberAxisModule,
} from 'ag-charts-enterprise';

import { SalesDatum, getData } from './data';

ModuleRegistry.registerModules([
    AnimationModule,
    AnnotationsModule,
    CategoryAxisModule,
    ChartToolbarModule,
    LineSeriesModule,
    NumberAxisModule,
]);

interface ChartContext {
    fileName: string;
}

const DOWNLOAD_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="none" stroke="black" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M10 3v10M5.5 8.5 10 13l4.5-4.5M4 17h12"/></svg>';

const lineSeries: AgLineSeriesOptions<SalesDatum, ChartContext> = {
    type: 'line',
    xKey: 'month',
    yKey: 'revenue',
    interpolation: { type: 'smooth' },
    marker: {
        enabled: false,
    },
};

const options: AgCartesianChartOptions<SalesDatum, ChartContext> = {
    container: document.getElementById('myChart'),
    data: getData(),
    context: { fileName: 'monthly-sales-revenue' },
    title: {
        text: 'Monthly Sales Revenue',
    },
    footnote: {
        text: '2024, values in $1000s',
    },
    series: [lineSeries],
    annotations: {
        enabled: true,
        toolbar: {
            buttons: [
                {
                    icon: 'trend-line-drawing',
                    value: 'line-menu',
                    tooltip: 'Lines',
                },
                {
                    type: 'switch',
                    icon: 'line-series',
                    tooltip: 'Show Markers',
                    checkedOverrides: { icon: 'line-with-markers-series' },
                    action: ({ checked }) => setMarkersEnabled(checked === true),
                },
                {
                    icon: { type: 'image', svg: DOWNLOAD_SVG },
                    tooltip: 'Download',
                    action: ({ context }) => download(context),
                },
                {
                    icon: 'delete',
                    value: 'clear',
                    tooltip: 'Clear All',
                },
            ],
        },
    },
};

const chart = AgCharts.create(options);

/** inScope */
function setMarkersEnabled(enabled: boolean) {
    options.series = [{ ...lineSeries, marker: { enabled } }];
    chart.update(options);
}

/** inScope */
function download(context?: ChartContext) {
    chart.download({ fileName: context?.fileName });
}
