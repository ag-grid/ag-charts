// @ag-skip-fws
// @ag-skip-container-check
import {
    AgCharts,
    AgSparklineOptions,
    CategoryAxisModule,
    LineSeriesModule,
    ModuleRegistry,
    NumberAxisModule,
} from 'ag-charts-community';

import { getData } from './data';

ModuleRegistry.registerModules([CategoryAxisModule, LineSeriesModule, NumberAxisModule]);

const SPARKLINE_COUNT = 5;

const options: AgSparklineOptions = {
    type: 'line',
    width: 200,
    height: 30,
    background: { visible: false },
    minHeight: 0,
    minWidth: 0,
    xKey: 'x',
    yKey: 'y',
    data: getData(),
};

AgCharts.__createSparkline({ ...options, container: document.getElementById('myChart') });

// Mirrors AG Grid's sparkline cell renderer, which creates the sparkline before the cell is attached.
const cells: HTMLElement[] = [];
for (let i = 0; i < SPARKLINE_COUNT; i++) {
    const cell = document.createElement('div');
    cell.style.width = '200px';
    cell.style.height = '30px';
    cell.style.display = 'inline-block';
    AgCharts.__createSparkline({ ...options, container: cell });
    cells.push(cell);
}
document.getElementById('cells')!.append(...cells);
