// @ag-skip-fws
// @ag-skip-container-check
import {
    AgCartesianChartOptions,
    AgChartInstance,
    AgCharts,
    AgSparklineOptions,
    BarSeriesModule,
    CategoryAxisModule,
    LineSeriesModule,
    ModuleRegistry,
    NumberAxisModule,
} from 'ag-charts-enterprise';

ModuleRegistry.registerModules([BarSeriesModule, CategoryAxisModule, LineSeriesModule, NumberAxisModule]);

const cspViolations: string[] = [];
// The event is composed, so a violation in the shadow root reaches this listener too.
document.addEventListener('securitypolicyviolation', (e) =>
    cspViolations.push(`${e.violatedDirective} ${e.blockedURI}`)
);

const SPARKLINE_COUNT = 10;

const chartOptions: AgCartesianChartOptions = {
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

const sparklineOptions: AgSparklineOptions = {
    injectStyles: false,
    type: 'line',
    width: 200,
    height: 30,
    minWidth: 0,
    minHeight: 0,
    background: { visible: false },
    xKey: 'x',
    yKey: 'y',
    data: Array.from({ length: 10 }, (_, x) => ({ x, y: (x * 7) % 11 })),
};

AgCharts.create({ ...chartOptions, container: document.getElementById('myChart') });

// The document's stylesheets do not reach into a shadow root, so it links the page's stylesheet itself, and the
// chart is created once that has loaded, as a page would have it before its charts.
document.getElementById('createInShadowRoot')?.addEventListener('click', async () => {
    const shadowRoot = document.getElementById('shadowHost')!.attachShadow({ mode: 'open' });
    const link = document.querySelector<HTMLLinkElement>('link[href*="/styles.css"]')!.cloneNode() as HTMLLinkElement;
    const loaded = new Promise((resolve) => link.addEventListener('load', resolve));
    shadowRoot.appendChild(link);
    await loaded;
    const container = shadowRoot.appendChild(document.createElement('div'));
    container.className = 'shadow-chart';
    AgCharts.create({ ...chartOptions, container });
});

// Attached only once every sparkline has settled, so that no update is pending to notice the attach.
document.getElementById('createSparklines')?.addEventListener('click', async () => {
    const charts: AgChartInstance<AgSparklineOptions>[] = [];
    const cells = Array.from({ length: SPARKLINE_COUNT }, () => {
        const cell = document.createElement('div');
        cell.className = 'cell';
        charts.push(AgCharts.__createSparkline({ ...sparklineOptions, container: cell }));
        return cell;
    });
    await Promise.all(charts.map((chart) => chart.waitForUpdate()));
    await new Promise((resolve) => setTimeout(resolve));
    document.getElementById('cells')!.append(...cells);
});

document.getElementById('toggleVariable')?.addEventListener('click', () => {
    const current = document.body.style.getPropertyValue('--my-brand-colour');
    document.body.style.setProperty('--my-brand-colour', current === '#d33b2b' ? '#2b7cd3' : '#d33b2b');
});

(window as any).agE2E = Object.assign((window as any).agE2E ?? {}, {
    popCspViolations: () => cspViolations.splice(0),
});
