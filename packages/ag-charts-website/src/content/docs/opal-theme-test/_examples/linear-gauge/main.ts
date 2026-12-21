import {
    AgCharts,
    AgLinearGaugeOptions,
    AnimationModule,
    ContextMenuModule,
    CrosshairModule,
    LegendModule,
    LinearGaugeModule,
    ModuleRegistry,
} from 'ag-charts-enterprise';

ModuleRegistry.registerModules([LinearGaugeModule, AnimationModule, CrosshairModule, LegendModule, ContextMenuModule]);
const options: AgLinearGaugeOptions = {
    type: 'linear-gauge',
    theme: 'ag-opal',
    container: document.getElementById('myChart'),
    direction: 'horizontal',
    value: 50,
    scale: {
        min: 0,
        max: 100,
    },
    targets: [
        {
            value: 70,
            text: 'Average',
        },
    ],
};

const chart = AgCharts.createGauge(options);

let labelsEnabled = true;

function toggleLabels() {
    labelsEnabled = !labelsEnabled;
    options.label = { ...options.label, enabled: labelsEnabled };
    options.scale = { ...options.scale, label: { ...options.scale?.label, enabled: labelsEnabled } };
    chart.update(options);
    document.getElementById('toggle-labels')?.setAttribute('aria-pressed', String(labelsEnabled));
}
