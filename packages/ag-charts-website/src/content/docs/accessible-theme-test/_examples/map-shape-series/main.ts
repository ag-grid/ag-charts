import {
    AgChartOptions,
    AgCharts,
    AnimationModule,
    ContextMenuModule,
    CrosshairModule,
    LegendModule,
    MapShapeSeriesModule,
    ModuleRegistry,
} from 'ag-charts-enterprise';

import { central, eastern, mountain, pacific } from './data';
import { topology } from './topology';

ModuleRegistry.registerModules([
    AnimationModule,
    CrosshairModule,
    LegendModule,
    MapShapeSeriesModule,
    ContextMenuModule,
]);
const options: AgChartOptions = {
    container: document.getElementById('myChart'),
    theme: 'ag-opal',
    title: {
        text: 'Timezones Across America',
    },
    topology,
    series: [
        {
            type: 'map-shape',
            data: pacific,
            idKey: 'name',
            labelKey: 'name',
            title: 'Pacific',
        },
        {
            type: 'map-shape',
            data: mountain,
            idKey: 'name',
            labelKey: 'name',
            title: 'Mountain',
        },
        {
            type: 'map-shape',
            data: central,
            idKey: 'name',
            labelKey: 'name',
            title: 'Central',
        },
        {
            type: 'map-shape',
            data: eastern,
            idKey: 'name',
            labelKey: 'name',
            title: 'Eastern',
        },
    ],
    legend: {
        enabled: true,
    },
};

AgCharts.create(options);
