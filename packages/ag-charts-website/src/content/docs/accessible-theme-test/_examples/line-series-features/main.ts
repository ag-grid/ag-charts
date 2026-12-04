import {
    AgCartesianChartOptions,
    AgChartInstance,
    AgCharts,
    AnnotationsModule,
    CrosshairModule,
    LegendModule,
    LineSeriesModule,
    ModuleRegistry,
    NavigatorModule,
    NumberAxisModule,
    RangesModule,
    UnitTimeAxisModule,
    ZoomModule,
} from 'ag-charts-enterprise';

import { getData } from './data';

ModuleRegistry.registerModules([
    AnnotationsModule,
    CrosshairModule,
    LegendModule,
    LineSeriesModule,
    NavigatorModule,
    NumberAxisModule,
    RangesModule,
    UnitTimeAxisModule,
    ZoomModule,
]);

const options: AgCartesianChartOptions = {
    container: document.getElementById('myChart'),
    theme: 'ag-opal',
    title: {
        text: 'Daily Sales by Region',
    },
    subtitle: {
        text: 'Annotations, crosshairs, navigator, range controls and zoom',
    },
    data: getData(),
    series: [
        {
            type: 'line',
            xKey: 'date',
            yKey: 'north',
            yName: 'North',
        },
        {
            type: 'line',
            xKey: 'date',
            yKey: 'south',
            yName: 'South',
        },
    ],
    axes: {
        x: {
            type: 'unit-time',
            crosshair: {
                enabled: true,
            },
        },
        y: {
            type: 'number',
            crosshair: {
                enabled: true,
            },
        },
    },
    annotations: {
        enabled: true,
    },
    initialState: {
        annotations: [
            {
                type: 'horizontal-line',
                value: 100,
            },
        ],
    },
    navigator: {
        enabled: true,
        miniChart: {
            enabled: true,
        },
    },
    ranges: {
        enabled: true,
    },
    zoom: {
        enabled: true,
    },
};

const chart: AgChartInstance = AgCharts.create(options);

let labelsEnabled = false;

function toggleLabels() {
    labelsEnabled = !labelsEnabled;
    options.series = options.series?.map((series) => ({
        ...series,
        label: { enabled: labelsEnabled },
    })) as typeof options.series;
    chart.update(options);
    document.getElementById('toggle-labels')?.setAttribute('aria-pressed', String(labelsEnabled));
}

function toggleAnnotations() {
    options.annotations = { ...options.annotations, enabled: !options.annotations?.enabled };
    chart.update(options);
    document.getElementById('toggle-annotations')?.setAttribute('aria-pressed', String(!!options.annotations?.enabled));
}

function toggleCrosshairs() {
    const { x, y } = options.axes ?? {};
    if (x?.type === 'unit-time' && y?.type === 'number') {
        const enabled = !x.crosshair?.enabled;
        x.crosshair = { ...x.crosshair, enabled };
        y.crosshair = { ...y.crosshair, enabled };
    }
    chart.update(options);
    document
        .getElementById('toggle-crosshairs')
        ?.setAttribute('aria-pressed', String(!!options.axes?.x?.crosshair?.enabled));
}

function toggleNavigator() {
    options.navigator = { ...options.navigator, enabled: !options.navigator?.enabled };
    chart.update(options);
    document.getElementById('toggle-navigator')?.setAttribute('aria-pressed', String(!!options.navigator?.enabled));
}

function toggleRanges() {
    options.ranges = { ...options.ranges, enabled: !options.ranges?.enabled };
    chart.update(options);
    document.getElementById('toggle-ranges')?.setAttribute('aria-pressed', String(!!options.ranges?.enabled));
}

function toggleZoom() {
    options.zoom = { ...options.zoom, enabled: !options.zoom?.enabled };
    chart.update(options);
    document.getElementById('toggle-zoom')?.setAttribute('aria-pressed', String(!!options.zoom?.enabled));
}
