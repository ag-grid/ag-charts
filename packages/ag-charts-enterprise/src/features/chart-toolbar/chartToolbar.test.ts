import { afterEach, describe, expect, it } from 'vitest';

import { AgCharts } from 'ag-charts-community';
import {
    clickElementAction,
    deproxy,
    prepareFinancialTestOptions,
    setupMockCanvas,
    setupMockConsole,
    waitForChartStability,
} from 'ag-charts-community-test';
import type { AgChartInstance, AgFinancialChartOptions } from 'ag-charts-types';

import { getStockData } from '../../preset/test/stockData';
import { setupEnterpriseModules } from '../../setup';

setupEnterpriseModules();

describe('ChartToolbar', () => {
    setupMockConsole();
    setupMockCanvas();

    let chart: AgChartInstance<AgFinancialChartOptions> | undefined;

    afterEach(() => {
        chart?.destroy();
        chart = undefined;
    });

    function body() {
        expect(chart).toBeDefined();
        return deproxy(chart!).ctx.agDocument.body;
    }

    function chartTypeButton() {
        const button = body().querySelector<HTMLElement>('.ag-charts-shared-toolbar button[aria-label="Chart Type"]');
        expect(button).not.toBeNull();
        return button!;
    }

    function chartTypeRow(label: string) {
        const rows = Array.from(
            body().querySelectorAll<HTMLElement>('.ag-charts-chart-toolbar__menu [role="menuitemradio"]')
        );
        const row = rows.find((r) => r.textContent === label);
        expect(row).toBeDefined();
        return row!;
    }

    it('collapses the chart type button as soon as a chart type is picked', async () => {
        chart = AgCharts.createFinancialChart(prepareFinancialTestOptions({ data: getStockData().slice(0, 40) }));
        await waitForChartStability(chart);
        await clickElementAction(chartTypeButton())(deproxy(chart));
        expect(chartTypeButton().getAttribute('aria-expanded')).toBe('true');

        // The click runs before the action's first await, so this reads the state before the next layout, which
        // would re-apply the attribute.
        const settled = clickElementAction(chartTypeRow('Line'))(deproxy(chart));
        expect(chartTypeButton().getAttribute('aria-expanded')).toBe('false');

        await settled;
        expect(chartTypeButton().getAttribute('aria-expanded')).toBe('false');
    });
});
