import {
    AgCartesianSeriesOptions,
    AgChartOptions,
    AgCharts,
    AgDonutSeriesOptions,
    AgHeatmapSeriesOptions,
    AgTreemapSeriesOptions,
    AreaSeriesModule,
    BarSeriesModule,
    CategoryAxisModule,
    DonutSeriesModule,
    GradientLegendModule,
    HeatmapSeriesModule,
    LegendModule,
    LineSeriesModule,
    ModuleRegistry,
    NumberAxisModule,
    TreemapSeriesModule,
} from 'ag-charts-enterprise';

import { getData, getDonutData, getHeatmapData, getTreemapData } from './data';

ModuleRegistry.registerModules([
    AreaSeriesModule,
    BarSeriesModule,
    CategoryAxisModule,
    DonutSeriesModule,
    GradientLegendModule,
    HeatmapSeriesModule,
    LegendModule,
    LineSeriesModule,
    NumberAxisModule,
    TreemapSeriesModule,
]);

const BAR: AgCartesianSeriesOptions[] = [
    { type: 'bar', xKey: 'quarter', yKey: 'mac', yName: 'Mac', label: { enabled: true } },
    { type: 'bar', xKey: 'quarter', yKey: 'ipad', yName: 'iPad', label: { enabled: true } },
    { type: 'bar', xKey: 'quarter', yKey: 'wearables', yName: 'Wearables', label: { enabled: true } },
    { type: 'bar', xKey: 'quarter', yKey: 'services', yName: 'Services', label: { enabled: true } },
];

const LINE: AgCartesianSeriesOptions[] = [
    { type: 'line', xKey: 'quarter', yKey: 'mac', yName: 'Mac', marker: { enabled: true } },
    { type: 'line', xKey: 'quarter', yKey: 'ipad', yName: 'iPad', marker: { enabled: true } },
    { type: 'line', xKey: 'quarter', yKey: 'wearables', yName: 'Wearables', marker: { enabled: true } },
    { type: 'line', xKey: 'quarter', yKey: 'services', yName: 'Services', marker: { enabled: true } },
];

const AREA: AgCartesianSeriesOptions[] = [
    { type: 'area', xKey: 'quarter', yKey: 'mac', yName: 'Mac', stacked: true },
    { type: 'area', xKey: 'quarter', yKey: 'ipad', yName: 'iPad', stacked: true },
    { type: 'area', xKey: 'quarter', yKey: 'wearables', yName: 'Wearables', stacked: true },
    { type: 'area', xKey: 'quarter', yKey: 'services', yName: 'Services', stacked: true },
];

const DONUT: AgDonutSeriesOptions[] = [
    {
        type: 'donut',
        angleKey: 'revenue',
        calloutLabelKey: 'category',
        sectorLabelKey: 'revenue',
        legendItemKey: 'category',
        innerRadiusRatio: 0.5,
    },
];

const TREEMAP: AgTreemapSeriesOptions[] = [
    {
        type: 'treemap',
        labelKey: 'label',
        secondaryLabelKey: 'revenue',
        sizeKey: 'revenue',
    },
];

const HEATMAP: AgHeatmapSeriesOptions[] = [
    {
        type: 'heatmap',
        xKey: 'quarter',
        yKey: 'category',
        colorKey: 'revenue',
        colorName: 'Revenue',
        label: { enabled: true },
    },
];

const options: AgChartOptions = {
    container: document.getElementById('myChart'),
    theme: 'ag-opal',
    loadGoogleFonts: true,
    title: {
        text: "Apple's Revenue by Product Category",
    },
    subtitle: {
        text: 'In Billion U.S. Dollars',
    },
    data: getData(),
    series: BAR,
};

const chart = AgCharts.create(options as AgChartOptions);

function seriesTypeChange(event: Event) {
    const type = (event.target as HTMLInputElement).value;
    if (type === 'donut') {
        options.data = getDonutData();
    } else if (type === 'treemap') {
        options.data = getTreemapData();
    } else if (type === 'heatmap') {
        options.data = getHeatmapData();
    } else {
        options.data = getData();
    }
    if (type === 'line') {
        options.series = LINE;
    } else if (type === 'area') {
        options.series = AREA;
    } else if (type === 'donut') {
        options.series = DONUT;
    } else if (type === 'treemap') {
        options.series = TREEMAP;
    } else if (type === 'heatmap') {
        options.series = HEATMAP;
    } else {
        options.series = BAR;
    }
    chart.update(options);
}

function themeChange(event: Event) {
    options.theme = (event.target as HTMLInputElement).value as AgChartOptions['theme'];
    chart.update(options);
}
