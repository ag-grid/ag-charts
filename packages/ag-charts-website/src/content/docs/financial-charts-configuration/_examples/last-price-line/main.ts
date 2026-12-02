import { AgCharts, AgFinancialChartOptions, FinancialChartModule, ModuleRegistry } from 'ag-charts-enterprise';

import { getData } from './data';

ModuleRegistry.registerModules([FinancialChartModule]);

const TICKS_PER_BAR = 10;

let data = getData();
let ticks = 0;
let isRunning = false;
let updateInterval: ReturnType<typeof setInterval> | undefined;

const options: AgFinancialChartOptions = {
    container: document.getElementById('myChart'),
    data,
    lastPriceLine: {
        strokeWidth: 2,
        lineDash: 'dash',
    },
};

const chart = AgCharts.createFinancialChart(options);

/** inScope */
function tick() {
    const last = data[data.length - 1];
    ticks++;

    if (ticks % TICKS_PER_BAR === 0) {
        const date = new Date(last.date);
        date.setDate(date.getDate() + 1);
        data = [...data, { date, open: last.close, high: last.close, low: last.close, close: last.close, volume: 0 }];
    } else {
        const close = last.close + (Math.random() - 0.5) * 2;
        const bar = {
            ...last,
            close,
            high: Math.max(last.high, close),
            low: Math.min(last.low, close),
            volume: last.volume + Math.round(Math.random() * 1_000_000),
        };
        data = [...data.slice(0, -1), bar];
    }

    options.data = data;
    chart.update(options);
}

/** inScope */
function startUpdates() {
    if (isRunning) return;
    isRunning = true;
    updateButton();
    updateInterval = setInterval(tick, 750);
}

/** inScope */
function stopUpdates() {
    if (!isRunning) return;
    isRunning = false;
    updateButton();
    clearInterval(updateInterval);
    updateInterval = undefined;
}

/** inScope */
function updateButton() {
    const button = document.getElementById('toggleBtn');
    if (button) {
        button.textContent = isRunning ? 'Stop Updates' : 'Start Updates';
    }
}

function toggleUpdates() {
    if (isRunning) {
        stopUpdates();
    } else {
        startUpdates();
    }
}
