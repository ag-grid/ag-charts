// @ag-skip-fws
import { AgCharts } from 'ag-charts-enterprise';
import type { AgCartesianChartOptions } from 'ag-charts-types';

import { getData } from './data';

const STAR_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><path d="M10 2l2.4 5.2 5.6.6-4.2 3.8 1.2 5.6L10 14.4l-5 2.8 1.2-5.6L2 7.8l5.6-.6z"/></svg>';
const BADGE_URL = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><circle cx="10" cy="10" r="9" fill="#d62728"/><rect x="6" y="6" width="8" height="8" fill="#1f77b4"/></svg>'
)}`;

const buttons = [
    { icon: 'settings', tooltip: 'Built-in', action: () => {} },
    { icon: { type: 'image', svg: STAR_SVG }, tooltip: 'Masked', action: () => {} },
    { icon: { type: 'image', url: BADGE_URL, mask: false }, tooltip: 'Image', action: () => {} },
    { icon: { type: 'font', content: 'Ab', weight: 'bold' }, tooltip: 'Font', action: () => {} },
];

const options: AgCartesianChartOptions = {
    container: document.getElementById('defaultSize'),
    width: 360,
    height: 300,
    animation: { enabled: false },
    data: getData(),
    series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
    annotations: {
        enabled: true,
        toolbar: {
            // @ts-expect-error undocumented option
            buttons,
        },
    },
};

const largeOptions: AgCartesianChartOptions = {
    ...options,
    container: document.getElementById('largeSize'),
    annotations: {
        enabled: true,
        toolbar: {
            // @ts-expect-error undocumented option
            buttons,
            buttonSize: 48,
        },
    },
};

AgCharts.create(options);
AgCharts.create(largeOptions);
