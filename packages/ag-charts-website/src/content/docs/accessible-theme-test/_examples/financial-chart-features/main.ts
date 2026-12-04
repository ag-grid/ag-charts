import {
    AgChartInstance,
    AgCharts,
    AgFinancialChartOptions,
    FinancialChartModule,
    ModuleRegistry,
} from 'ag-charts-enterprise';

import { getData, getVolumeProfile } from './data';

ModuleRegistry.registerModules([FinancialChartModule]);

const options: AgFinancialChartOptions = {
    container: document.getElementById('myChart'),
    theme: 'ag-opal-financial',
    data: getData(),
    navigator: true,
    toolbar: true,
    statusBar: true,
    rangeButtons: true,
    volume: true,
    lastPriceLine: true,
    zoom: true,
    volumeProfile: {
        enabled: true,
        data: getVolumeProfile(),
        upKey: 'upVolume',
        downKey: 'downVolume',
    },
};

const chart = AgCharts.createFinancialChart(options);

function toggleNavigator() {
    options.navigator = !options.navigator;
    chart.update(options);
    document.getElementById('toggle-navigator')?.setAttribute('aria-pressed', String(!!options.navigator));
}

function toggleToolbar() {
    options.toolbar = !options.toolbar;
    chart.update(options);
    document.getElementById('toggle-toolbar')?.setAttribute('aria-pressed', String(!!options.toolbar));
}

function toggleStatusBar() {
    options.statusBar = !options.statusBar;
    chart.update(options);
    document.getElementById('toggle-statusBar')?.setAttribute('aria-pressed', String(!!options.statusBar));
}

function toggleRangeButtons() {
    options.rangeButtons = !options.rangeButtons;
    chart.update(options);
    document.getElementById('toggle-rangeButtons')?.setAttribute('aria-pressed', String(!!options.rangeButtons));
}

function toggleVolume() {
    options.volume = !options.volume;
    chart.update(options);
    document.getElementById('toggle-volume')?.setAttribute('aria-pressed', String(!!options.volume));
}

function toggleLastPriceLine() {
    options.lastPriceLine = !options.lastPriceLine;
    chart.update(options);
    document.getElementById('toggle-lastPriceLine')?.setAttribute('aria-pressed', String(!!options.lastPriceLine));
}

function toggleZoom() {
    options.zoom = !options.zoom;
    chart.update(options);
    document.getElementById('toggle-zoom')?.setAttribute('aria-pressed', String(!!options.zoom));
}

function toggleVolumeProfile() {
    if (options.volumeProfile) {
        options.volumeProfile = { ...options.volumeProfile, enabled: !options.volumeProfile.enabled };
    }
    chart.update(options);
    document
        .getElementById('toggle-volumeProfile')
        ?.setAttribute('aria-pressed', String(!!options.volumeProfile?.enabled));
}
