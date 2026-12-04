import {
    AgCartesianChartOptions,
    AgChartInstance,
    AgCharts,
    BackgroundRegionsModule,
    BandHighlightModule,
    BarSeriesModule,
    CategoryAxisModule,
    ContextMenuModule,
    CrossLinesModule,
    CrosshairModule,
    ErrorBarsModule,
    LegendModule,
    ModuleRegistry,
    NumberAxisModule,
    ScrollbarModule,
    SelectionModule,
} from 'ag-charts-enterprise';

import { getData } from './data';

ModuleRegistry.registerModules([
    BackgroundRegionsModule,
    BandHighlightModule,
    BarSeriesModule,
    CategoryAxisModule,
    ContextMenuModule,
    CrossLinesModule,
    CrosshairModule,
    ErrorBarsModule,
    LegendModule,
    NumberAxisModule,
    ScrollbarModule,
    SelectionModule,
]);

const options: AgCartesianChartOptions = {
    container: document.getElementById('myChart'),
    theme: 'ag-opal',
    title: {
        text: 'Quarterly Revenue and Costs',
    },
    subtitle: {
        text: 'Cross lines, background regions, error bars, context menu, band highlight, data selection and horizontal scrollbar',
    },
    data: getData(),
    contextMenu: {
        items: [
            'download',
            {
                showOn: 'legend-item',
                label: 'Legend Controls',
                items: ['toggle-series-visibility', 'toggle-other-series'],
            },
            'separator',
            {
                label: 'Chart Actions',
                items: [
                    {
                        showOn: 'always',
                        label: 'Log Title',
                        action: () => console.log('Quarterly Revenue and Costs'),
                    },
                    {
                        showOn: 'series-node',
                        label: 'Log Datum',
                        action: ({ datum, xKey, yKey }) => console.log(datum[xKey!], datum[yKey!]),
                    },
                    {
                        showOn: 'legend-item',
                        label: 'Log Legend Item',
                        action: ({ itemId }) => console.log(itemId),
                    },
                ],
            },
        ],
    },
    scrollbar: {
        enabled: true,
        vertical: {
            enabled: false,
        },
    },
    selection: {
        enabled: true,
        enableDrag: true,
    },
    seriesArea: {
        backgroundRegions: [
            {
                yRange: { start: 60 },
                label: {
                    text: 'Stretch Target',
                },
            },
        ],
    },
    series: [
        {
            type: 'bar',
            xKey: 'quarter',
            yKey: 'revenue',
            yName: 'Revenue',
            width: 24,
            errorBar: {
                yLowerKey: 'revenueLower',
                yUpperKey: 'revenueUpper',
            },
        },
        {
            type: 'bar',
            xKey: 'quarter',
            yKey: 'costs',
            yName: 'Costs',
            width: 24,
            errorBar: {
                yLowerKey: 'costsLower',
                yUpperKey: 'costsUpper',
            },
        },
    ],
    axes: {
        x: {
            type: 'category',
            bandHighlight: {
                enabled: true,
            },
            crossLines: [
                {
                    type: 'range',
                    range: ["Q1'25", "Q2'25"],
                    label: {
                        text: 'Restructuring',
                    },
                },
            ],
        },
        y: {
            type: 'number',
            crosshair: {
                enabled: false,
            },
            crossLines: [
                {
                    type: 'line',
                    value: 50,
                    label: {
                        text: 'Target',
                    },
                },
            ],
        },
    },
};

const chart: AgChartInstance = AgCharts.create(options);

const backgroundRegions = options.seriesArea?.backgroundRegions;
const errorBars = options.series?.map((series) => (series.type === 'bar' ? series.errorBar : undefined));

let labelsEnabled = false;
let crossLinesEnabled = true;
let backgroundRegionsEnabled = true;
let errorBarsEnabled = true;

function toggleLabels() {
    labelsEnabled = !labelsEnabled;
    options.series = options.series?.map((series) => ({
        ...series,
        label: { enabled: labelsEnabled },
    })) as typeof options.series;
    chart.update(options);
    document.getElementById('toggle-labels')?.setAttribute('aria-pressed', String(labelsEnabled));
}

function toggleCrossLines() {
    crossLinesEnabled = !crossLinesEnabled;
    options.axes?.x?.crossLines?.forEach((crossLine) => (crossLine.enabled = crossLinesEnabled));
    options.axes?.y?.crossLines?.forEach((crossLine) => (crossLine.enabled = crossLinesEnabled));
    chart.update(options);
    document.getElementById('toggle-crossLines')?.setAttribute('aria-pressed', String(!!crossLinesEnabled));
}

function toggleBackgroundRegions() {
    backgroundRegionsEnabled = !backgroundRegionsEnabled;
    options.seriesArea = {
        ...options.seriesArea,
        backgroundRegions: backgroundRegionsEnabled ? backgroundRegions : [],
    };
    chart.update(options);
    document
        .getElementById('toggle-backgroundRegions')
        ?.setAttribute('aria-pressed', String(!!backgroundRegionsEnabled));
}

function toggleErrorBars() {
    errorBarsEnabled = !errorBarsEnabled;
    options.series?.forEach((series, index) => {
        if (series.type === 'bar') {
            series.errorBar = errorBarsEnabled ? errorBars?.[index] : undefined;
        }
    });
    chart.update(options);
    document.getElementById('toggle-errorBars')?.setAttribute('aria-pressed', String(!!errorBarsEnabled));
}

function toggleContextMenu() {
    options.contextMenu = { ...options.contextMenu, enabled: !(options.contextMenu?.enabled ?? true) };
    chart.update(options);
    document.getElementById('toggle-contextMenu')?.setAttribute('aria-pressed', String(!!options.contextMenu?.enabled));
}

function toggleBandHighlight() {
    if (options.axes?.x?.type === 'category') {
        options.axes.x.bandHighlight = {
            ...options.axes.x.bandHighlight,
            enabled: !options.axes.x.bandHighlight?.enabled,
        };
    }
    chart.update(options);
    document
        .getElementById('toggle-bandHighlight')
        ?.setAttribute(
            'aria-pressed',
            String(!!(options.axes?.x?.type === 'category' && options.axes.x.bandHighlight?.enabled))
        );
}

function toggleSelection() {
    options.selection = { ...options.selection, enabled: !options.selection?.enabled };
    chart.update(options);
    document.getElementById('toggle-selection')?.setAttribute('aria-pressed', String(!!options.selection?.enabled));
}

function toggleScrollbar() {
    options.scrollbar = { ...options.scrollbar, enabled: !options.scrollbar?.enabled };
    chart.update(options);
    document.getElementById('toggle-scrollbar')?.setAttribute('aria-pressed', String(!!options.scrollbar?.enabled));
}
