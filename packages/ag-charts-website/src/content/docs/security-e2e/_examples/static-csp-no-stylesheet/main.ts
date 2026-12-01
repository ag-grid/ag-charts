// @ag-skip-fws
import { AgChartOptions, AgCharts } from 'ag-charts-community';

// Static, but the page does not load the AG Charts stylesheet.
const options: AgChartOptions = {
    container: document.getElementById('myChart'),
    injectStyles: false,
    data: [
        { month: 'Jan', sales: 162000 },
        { month: 'Mar', sales: 302000 },
        { month: 'May', sales: 800000 },
    ],
    series: [{ type: 'bar', xKey: 'month', yKey: 'sales' }],
};

AgCharts.create(options);

// Adds an un-nonced `<style>`, which the policy must block and report.
document.getElementById('addInlineStyle')?.addEventListener('click', () => {
    const style = document.createElement('style');
    style.textContent = 'body { margin: 1px; }';
    document.head.appendChild(style);
});
