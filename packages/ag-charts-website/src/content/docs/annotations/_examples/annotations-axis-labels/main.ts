import {
    AgCartesianChartOptions,
    AgCharts,
    AnnotationsModule,
    CategoryAxisModule,
    ContextMenuModule,
    CrosshairModule,
    LegendModule,
    LineSeriesModule,
    ModuleRegistry,
    NumberAxisModule,
} from 'ag-charts-enterprise';

import { getData } from './data';

ModuleRegistry.registerModules([
    AnnotationsModule,
    CategoryAxisModule,
    ContextMenuModule,
    CrosshairModule,
    LegendModule,
    LineSeriesModule,
    NumberAxisModule,
]);

const options: AgCartesianChartOptions = {
    container: document.getElementById('myChart'),
    data: getData(),
    animation: {
        enabled: false,
    },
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
        },
    ],
    annotations: {
        enabled: true,
        axisLabel: {
            visible: 'always',
        },
    },
    initialState: {
        annotations: [
            {
                type: 'horizontal-line',
                value: 100,
            },
            {
                type: 'line',
                start: { x: 'Mar', y: 28 },
                end: { x: 'Dec', y: 88 },
            },
            {
                type: 'comment',
                x: 'Feb',
                y: 70,
                text: 'Single point',
            },
        ],
    },
};

const chart = AgCharts.create(options);

function setAxisLabelVisible(visible: 'default' | 'selected' | 'always' | 'never') {
    options.annotations!.axisLabel = visible === 'default' ? undefined : { visible };
    chart.update(options);

    // The visibility applies to annotations as they are restored, so restore them again.
    chart.setState(chart.getState());

    for (const id of ['default', 'selected', 'always', 'never']) {
        document.getElementById(`visible-${id}`)?.setAttribute('aria-pressed', String(id === visible));
    }
}
