import {
    AgChartOptions,
    AgCharts,
    AnimationModule,
    AnnotationsModule,
    CategoryAxisModule,
    ChartToolbarModule,
    ContextMenuModule,
    CrosshairModule,
    LegendModule,
    LineSeriesModule,
    ModuleRegistry,
    NumberAxisModule,
} from 'ag-charts-enterprise';

import { getData } from './data';

ModuleRegistry.registerModules([
    AnimationModule,
    AnnotationsModule,
    CategoryAxisModule,
    ChartToolbarModule,
    ContextMenuModule,
    CrosshairModule,
    LegendModule,
    LineSeriesModule,
    NumberAxisModule,
]);

const options: AgChartOptions = {
    container: document.getElementById('myChart'),
    data: getData(),
    title: {
        text: 'Monthly Sales Revenue',
    },
    footnote: {
        text: '2024, values in $1000s',
    },
    series: [
        {
            type: 'line',
            xKey: 'month',
            yKey: 'revenue',
            interpolation: { type: 'smooth' },
            marker: {
                enabled: false,
            },
        },
    ],
    annotations: {
        enabled: true,
        optionsToolbar: {
            showActionButtons: true,
        },
    },
    initialState: {
        annotations: [
            {
                type: 'horizontal-line',
                value: 72,
            },
        ],
    },
};

const chart = AgCharts.create(options);

function showActionButtons() {
    chart.updateDelta({ annotations: { optionsToolbar: { showActionButtons: true } } });
}

function hideActionButtons() {
    chart.updateDelta({ annotations: { optionsToolbar: { showActionButtons: false } } });
}
