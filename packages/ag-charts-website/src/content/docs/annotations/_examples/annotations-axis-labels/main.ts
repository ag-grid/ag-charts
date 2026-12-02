import {
    AgChartOptions,
    AgCharts,
    AnimationModule,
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
    AnimationModule,
    AnnotationsModule,
    CategoryAxisModule,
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
    subtitle: {
        text: 'Axis labels and shading are shown for every annotation',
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
                type: 'line',
                start: { x: 'Mar', y: 38 },
                end: { x: 'Jun', y: 80 },
            },
            {
                type: 'comment',
                x: 'Oct',
                y: 60,
                text: 'Single point',
            },
        ],
    },
};

AgCharts.create(options);
