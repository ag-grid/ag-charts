import {
    AgCharts,
    AgStandaloneChartOptions,
    AnimationModule,
    ContextMenuModule,
    CrosshairModule,
    LegendModule,
    ModuleRegistry,
    PieSeriesModule,
} from 'ag-charts-enterprise';

ModuleRegistry.registerModules([AnimationModule, ContextMenuModule, CrosshairModule, LegendModule, PieSeriesModule]);
const DOWNLOAD_URL =
    'data:image/svg+xml;charset=utf-8;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIGNsYXNzPSJhZy1pY29uIiBmaWxsPSJub25lIiBzdHJva2UtbGluZWNhcD0icm91bmQiIHN0cm9rZS1saW5lam9pbj0icm91bmQiIHN0cm9rZT0iYmxhY2siIHN0cm9rZS13aWR0aD0iMS41IiB2aWV3Qm94PSIwIDAgMjQgMjQiPjxzdHlsZT4qIHsgdmVjdG9yLWVmZmVjdDogbm9uLXNjYWxpbmctc3Ryb2tlOyB9PC9zdHlsZT48cGF0aCBkPSJNMTIgMTdWMyIvPjxwYXRoIGQ9Im02IDExIDYgNiA2LTYiLz48cGF0aCBkPSJNMTkgMjFINSIvPjwvc3ZnPg==';

const JSON_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" fill="none" stroke-linecap="round" stroke-linejoin="round" stroke="black" stroke-width="1.5" viewBox="0 0 24 24"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/><path d="M8 13h2"/><path d="M8 17h2"/><path d="M14 13h2"/><path d="M14 17h2"/></svg>';

const CSV_URL = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2" fill="#1d6f42"/><path d="M3 9h18M3 15h18M9 3v18" stroke="#ffffff" stroke-width="1.5"/></svg>'
)}`;

const options: AgStandaloneChartOptions = {
    container: document.getElementById('myChart'),
    title: { text: 'My Wealth Portfolio' },
    data: [
        { asset: 'Stocks', value: 450000 },
        { asset: 'Bonds', value: 150000 },
        { asset: 'Real Estate', value: 300000 },
        { asset: 'Gold', value: 50000 },
        { asset: 'Cash', value: 50000 },
    ],
    contextMenu: {
        items: [
            {
                label: 'Download PNG',
                icon: { type: 'image', url: DOWNLOAD_URL },
                action: () => downloadPNG(),
            },
            {
                label: 'Download JSON',
                icon: { type: 'image', svg: JSON_SVG },
                action: () => downloadJSON(),
            },
            {
                label: 'Download CSV',
                icon: { type: 'image', url: CSV_URL, mask: false },
                action: () => downloadCSV(),
            },
            'separator',
            {
                label: 'Show Total',
                icon: { type: 'font', content: 'Σ', weight: 'bold' },
                action: () => showTotal(),
            },
            {
                label: 'Hide Total',
                icon: 'reset',
                action: () => hideTotal(),
            },
        ],
    },
    legend: { enabled: false },
    series: [
        {
            type: 'pie',
            angleKey: 'value',
            calloutLabelKey: 'asset',
            sectorLabelKey: 'value',
            sectorLabel: {
                formatter: ({ value }) => `$${(value / 1000).toFixed(0)}k`,
            },
        },
    ],
};

const chart = AgCharts.create(options);

/** inScope */
function showTotal() {
    const total = options.data!.reduce((sum, { value }) => sum + value, 0);
    options.subtitle = { text: `Total: $${(total / 1000).toFixed(0)}k` };
    chart.update(options);
}

/** inScope */
function hideTotal() {
    options.subtitle = undefined;
    chart.update(options);
}

/** inScope */
function downloadPNG() {
    chart.download();
}

/** inScope */
function downloadJSON() {
    const dataStr = JSON.stringify(options.data, null, 2);
    const blob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = url;
    a.download = 'chart-data.json';
    a.click();

    URL.revokeObjectURL(url);
}

/** inScope */
function downloadCSV() {
    const data = options.data!;
    const headers = Object.keys(data[0]).join(',') + '\n';
    const rows = data
        .map((row) =>
            Object.values(row)
                .map((value) => `"${String(value).replace(/"/g, '""')}"`)
                .join(',')
        )
        .join('\n');

    const csv = headers + rows;
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = url;
    a.download = 'chart-data.csv';
    a.click();

    URL.revokeObjectURL(url);
}
