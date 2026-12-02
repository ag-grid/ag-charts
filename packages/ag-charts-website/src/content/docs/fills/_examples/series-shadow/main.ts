import {
    AgChartOptions,
    AgCharts,
    AgDropShadowOptions,
    BarSeriesModule,
    CategoryAxisModule,
    LegendModule,
    ModuleRegistry,
    NumberAxisModule,
    PieSeriesModule,
} from 'ag-charts-community';

import { getData } from './data';

ModuleRegistry.registerModules([BarSeriesModule, CategoryAxisModule, LegendModule, NumberAxisModule, PieSeriesModule]);

let seriesType = 'bar';
const shadow: AgDropShadowOptions = { enabled: true };

/** inScope */
function buildOptions(): AgChartOptions {
    const common = {
        container: document.getElementById('myChart'),
        data: getData(),
        title: { text: 'Electricity Generation by Source' },
        subtitle: { text: 'TWh' },
    };

    if (seriesType === 'pie') {
        return {
            ...common,
            series: [{ type: 'pie', angleKey: 'q2', legendItemKey: 'source', shadow }],
        };
    }

    return {
        ...common,
        series: [
            { type: 'bar', xKey: 'source', yKey: 'q1', yName: 'Q1', shadow },
            { type: 'bar', xKey: 'source', yKey: 'q2', yName: 'Q2', shadow },
        ],
    };
}

const chart = AgCharts.create(buildOptions());

function setSeriesType(event: Event) {
    seriesType = (event.target as HTMLInputElement).value;
    chart.update(buildOptions());
}

function setShadow(event: Event) {
    const { name, value } = event.target as HTMLInputElement;
    const keys = name === 'offset' ? (['xOffset', 'yOffset'] as const) : [name as 'blur' | 'spread'];
    for (const key of keys) {
        if (value === 'default') {
            delete shadow[key];
        } else {
            shadow[key] = Number(value);
        }
    }
    chart.update(buildOptions());
}
