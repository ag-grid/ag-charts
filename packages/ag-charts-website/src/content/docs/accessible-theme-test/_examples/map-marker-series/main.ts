import {
    AgChartInstance,
    AgChartOptions,
    AgCharts,
    AnimationModule,
    ContextMenuModule,
    CrosshairModule,
    LegendModule,
    MapMarkerSeriesModule,
    MapShapeBackgroundSeriesModule,
    ModuleRegistry,
} from 'ag-charts-enterprise';

import { backgroundTopology } from './backgroundTopology';
import { data, stations } from './data';

ModuleRegistry.registerModules([
    AnimationModule,
    CrosshairModule,
    LegendModule,
    MapMarkerSeriesModule,
    MapShapeBackgroundSeriesModule,
    ContextMenuModule,
]);
const options: AgChartOptions = {
    container: document.getElementById('myChart'),
    theme: 'ag-opal',
    title: {
        text: 'Crime in Surrey',
    },
    data,
    legend: {
        enabled: true,
    },
    series: [
        {
            type: 'map-shape-background',
            topology: backgroundTopology,
        },
        {
            type: 'map-marker',
            title: 'Low Crime Areas',
            legendItemName: 'Low Crime Areas',
            data: data.filter((d) => d.count < 10),
            latitudeKey: 'lat',
            longitudeKey: 'lon',
        },
        {
            type: 'map-marker',
            title: 'High Crime Areas',
            legendItemName: 'High Crime Areas',
            data: data.filter((d) => d.count >= 10),
            latitudeKey: 'lat',
            longitudeKey: 'lon',
        },
        {
            type: 'map-marker',
            title: 'Police Stations',
            legendItemName: 'Police Stations',
            data: stations,
            latitudeKey: 'lat',
            longitudeKey: 'lon',
            labelKey: 'name',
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
