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

const colours = ['#f5b700', '#c84164', '#3a8f5c'];
const sliderDefaults = { blur: 1, spread: 2, gap: 1 };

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
    series: barSeries({ enabled: true }),
};

const chart = AgCharts.create(options as AgChartOptions);

function setSeriesType(event: Event) {
    const glow = (options.series as SeriesOptions[])[0].glow;
    options.series = (event.target as HTMLInputElement).value === 'pie' ? pieSeries(glow) : barSeries(glow);
    chart.update(options);
}

function setGlow(event: Event) {
    const { name, value } = event.target as HTMLInputElement;
    const key = name as keyof typeof sliderDefaults;
    (options.series as SeriesOptions[]).forEach((series) => {
        series.glow = { ...series.glow, [key]: Number(value) };
    });
    chart.update(options);
    document.getElementById(`${key}-value`)!.textContent = value;
}

function changeColour() {
    (options.series as SeriesOptions[]).forEach((series) => {
        const fill = colours[(colours.indexOf(series.glow?.fill ?? '') + 1) % colours.length];
        series.glow = { ...series.glow, fill };
    });
    chart.update(options);
}

function resetGlow() {
    (options.series as SeriesOptions[]).forEach((series) => {
        series.glow = { enabled: true };
    });
    chart.update(options);
    for (const [key, value] of Object.entries(sliderDefaults)) {
        (document.getElementById(`${key}-input`) as HTMLInputElement).value = String(value);
        document.getElementById(`${key}-value`)!.textContent = String(value);
    }
}
