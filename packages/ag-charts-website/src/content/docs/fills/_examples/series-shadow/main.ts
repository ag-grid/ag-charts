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

const colours = ['#2b5c95', '#c84164', '#3a8f5c'];
const sliderDefaults = { xOffset: 3, yOffset: 3, blur: 5, spread: 0 };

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
    const key = name as keyof typeof sliderDefaults;
    (options.series as SeriesOptions[]).forEach((series) => {
        series.shadow = { ...series.shadow, [key]: Number(value) };
    });
    chart.update(options);
    document.getElementById(`${key}-value`)!.textContent = value;
}

function changeColour() {
    (options.series as SeriesOptions[]).forEach((series) => {
        const fill = colours[(colours.indexOf(series.shadow?.fill ?? '') + 1) % colours.length];
        series.shadow = { ...series.shadow, fill };
    });
    chart.update(options);
}

function resetShadow() {
    (options.series as SeriesOptions[]).forEach((series) => {
        series.shadow = { enabled: true };
    });
    chart.update(options);
    for (const [key, value] of Object.entries(sliderDefaults)) {
        (document.getElementById(`${key}-input`) as HTMLInputElement).value = String(value);
        document.getElementById(`${key}-value`)!.textContent = String(value);
    }
}
