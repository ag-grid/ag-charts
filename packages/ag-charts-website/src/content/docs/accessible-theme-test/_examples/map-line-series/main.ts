import {
    AgChartInstance,
    AgChartOptions,
    AgCharts,
    AnimationModule,
    ContextMenuModule,
    CrosshairModule,
    LegendModule,
    MapLineSeriesModule,
    MapMarkerSeriesModule,
    MapShapeBackgroundSeriesModule,
    ModuleRegistry,
} from 'ag-charts-enterprise';

import { backgroundTopology } from './backgroundTopology';
import { backgroundTopologyNI } from './backgroundTopologyNI';
import { routeDataEast, routeDataSouth, routeDataWest } from './routeData';
import { routeTopology } from './routeTopology';
import { stationData } from './stationData';
import { stationTopology } from './stationTopology';

ModuleRegistry.registerModules([
    AnimationModule,
    CrosshairModule,
    LegendModule,
    MapLineSeriesModule,
    MapMarkerSeriesModule,
    MapShapeBackgroundSeriesModule,
    ContextMenuModule,
]);
const options: AgChartOptions = {
    container: document.getElementById('myChart'),
    theme: 'ag-opal',
    title: {
        text: 'Irish Rail Network',
    },
    legend: {
        enabled: true,
    },
    series: [
        {
            type: 'map-shape-background',
            topology: backgroundTopologyNI,
        },
        {
            type: 'map-shape-background',
            topology: backgroundTopology,
        },
        {
            type: 'map-line',
            title: 'Dublin and Midlands',
            topology: routeTopology,
            data: routeDataEast,
            idKey: 'name',
        },
        {
            type: 'map-line',
            title: 'South',
            topology: routeTopology,
            data: routeDataSouth,
            idKey: 'name',
        },
        {
            type: 'map-line',
            title: 'West',
            topology: routeTopology,
            data: routeDataWest,
            idKey: 'name',
        },
        {
            type: 'map-marker',
            topology: stationTopology,
            data: stationData,
            idKey: 'name',
            labelKey: 'name',
            size: 5,
        },
    ],
};

const chart: AgChartInstance = AgCharts.create(options);

let labelsEnabled = true;

function toggleLabels() {
    labelsEnabled = !labelsEnabled;
    options.series = options.series?.map((series) =>
        series.type === 'map-marker' ? { ...series, label: { enabled: labelsEnabled } } : series
    ) as typeof options.series;
    chart.update(options);
    document.getElementById('toggle-labels')?.setAttribute('aria-pressed', String(labelsEnabled));
}
