import {
    AgBarSeriesOptions,
    AgChartOptions,
    AgCharts,
    AgDropShadowOptions,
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

function barSeries(shadow?: AgDropShadowOptions): AgBarSeriesOptions[] {
    return [
        { type: 'bar', xKey: 'source', yKey: 'q1', yName: 'Q1', shadow },
        { type: 'bar', xKey: 'source', yKey: 'q2', yName: 'Q2', shadow },
    ];
}

function pieSeries(shadow?: AgDropShadowOptions): AgPieSeriesOptions[] {
    return [{ type: 'pie', angleKey: 'q2', legendItemKey: 'source', title: { text: 'Q2' }, shadow }];
}

const options: AgChartOptions = {
    container: document.getElementById('myChart'),
    data: getData(),
    title: { text: 'Electricity Generation by Source' },
    subtitle: { text: 'TWh' },
    series: barSeries({ enabled: true }),
};

const chart = AgCharts.create(options as AgChartOptions);

function setSeriesType(event: Event) {
    const shadow = (options.series as SeriesOptions[])[0].shadow;
    options.series = (event.target as HTMLInputElement).value === 'pie' ? pieSeries(shadow) : barSeries(shadow);
    chart.update(options);
}

function setShadow(event: Event) {
    const { name, value } = event.target as HTMLInputElement;
    const keys = name === 'offset' ? (['xOffset', 'yOffset'] as const) : [name as 'blur' | 'spread'];
    (options.series as SeriesOptions[]).forEach((series) => {
        const shadow = { ...series.shadow };
        for (const key of keys) {
            if (value === 'default') {
                delete shadow[key];
            } else {
                shadow[key] = Number(value);
            }
        }
        series.shadow = shadow;
    });
    chart.update(options);
}
