import {
    AgChartOptions,
    AgCharts,
    AgGlowOptions,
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
const glow: AgGlowOptions = {};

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
            series: [{ type: 'pie', angleKey: 'q2', legendItemKey: 'source', glow }],
        };
    }

    return {
        ...common,
        series: [
            { type: 'bar', xKey: 'source', yKey: 'q1', yName: 'Q1', glow },
            { type: 'bar', xKey: 'source', yKey: 'q2', yName: 'Q2', glow },
        ],
    };
}

const chart = AgCharts.create(buildOptions());

function setSeriesType(event: Event) {
    seriesType = (event.target as HTMLInputElement).value;
    chart.update(buildOptions());
}

function setGlow(event: Event) {
    const { name, value } = event.target as HTMLInputElement;
    const key = name as 'blur' | 'spread' | 'gap';
    if (value === 'default') {
        delete glow[key];
    } else {
        glow[key] = Number(value);
    }
    chart.update(buildOptions());
}
