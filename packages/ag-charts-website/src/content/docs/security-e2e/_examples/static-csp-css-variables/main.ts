// @ag-skip-fws
import { AgChartOptions, AgCharts } from 'ag-charts-community';

const cspViolations: string[] = [];
document.addEventListener('securitypolicyviolation', (e) =>
    cspViolations.push(`${e.violatedDirective} ${e.blockedURI}`)
);

// The same chart as csp-css-variables, styled by the page's stylesheet instead of a nonced injected one.
const options: AgChartOptions = {
    container: document.getElementById('myChart'),
    injectStyles: false,
    animation: { enabled: false },
    data: [
        { month: 'Jan', sales: 162000 },
        { month: 'Mar', sales: 302000 },
        { month: 'May', sales: 800000 },
        { month: 'Jul', sales: 1254000 },
        { month: 'Sep', sales: 950000 },
        { month: 'Nov', sales: 200000 },
    ],
    series: [{ type: 'bar', xKey: 'month', yKey: 'sales', fill: 'var(--my-brand-colour)' }],
};

const chart = AgCharts.create(options);

// A strict `script-src` blocks inline `onclick` attributes, so the controls are wired up here.
document.getElementById('toggleVariable')?.addEventListener('click', () => {
    const current = document.body.style.getPropertyValue('--my-brand-colour');
    document.body.style.setProperty('--my-brand-colour', current === '#d33b2b' ? '#2b7cd3' : '#d33b2b');
});
document.getElementById('showLoading')?.addEventListener('click', () => {
    chart.updateDelta({ loading: true });
});

(window as any).agE2E = Object.assign((window as any).agE2E ?? {}, {
    popCspViolations: () => cspViolations.splice(0),
});
