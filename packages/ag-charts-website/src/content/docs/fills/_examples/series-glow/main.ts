import {
    AgBarSeriesOptions,
    AgChartOptions,
    AgCharts,
    AgGlowOptions,
    AgPieSeriesOptions,
    BarSeriesModule,
    CategoryAxisModule,
    LegendModule,
    ModuleRegistry,
    NumberAxisModule,
    PieSeriesModule,
} from 'ag-charts-community';

import { getData } from './data';

ModuleRegistry.registerModules([BarSeriesModule, CategoryAxisModule, LegendModule, NumberAxisModule, PieSeriesModule]);

type SeriesOptions = AgBarSeriesOptions | AgPieSeriesOptions;

function barSeries(glow?: AgGlowOptions): AgBarSeriesOptions[] {
    return [
        { type: 'bar', xKey: 'source', yKey: 'q1', yName: 'Q1', glow },
        { type: 'bar', xKey: 'source', yKey: 'q2', yName: 'Q2', glow },
    ];
}

function pieSeries(glow?: AgGlowOptions): AgPieSeriesOptions[] {
    return [{ type: 'pie', angleKey: 'q2', legendItemKey: 'source', title: { text: 'Q2' }, glow }];
}

const options: AgChartOptions = {
    container: document.getElementById('myChart'),
    data: getData(),
    title: { text: 'Electricity Generation by Source' },
    subtitle: { text: 'TWh' },
    series: barSeries({}),
};

const chart = AgCharts.create(options as AgChartOptions);

function setSeriesType(event: Event) {
    const glow = (options.series as SeriesOptions[])[0].glow;
    options.series = (event.target as HTMLInputElement).value === 'pie' ? pieSeries(glow) : barSeries(glow);
    chart.update(options);
}

function setGlow(event: Event) {
    const { name, value } = event.target as HTMLInputElement;
    const key = name as 'blur' | 'spread' | 'gap';
    (options.series as SeriesOptions[]).forEach((series) => {
        const glow = { ...series.glow };
        if (value === 'default') {
            delete glow[key];
        } else {
            glow[key] = Number(value);
        }
        series.glow = glow;
    });
    chart.update(options);
}
