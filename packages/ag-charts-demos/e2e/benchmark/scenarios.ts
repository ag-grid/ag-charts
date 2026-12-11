import { type Page, expect } from '@playwright/test';

import { waitForAllChartUpdates } from '../chart-assertions';
import { DEMO_STATES, openTab } from '../parity/states';
import type { BenchWindow } from './observer';
import type { TickWindow } from './ticks';

// The scenarios of the showcase benchmark. Where the parity harness already drives a state
// (e2e/parity/states.ts), its driver is the step; the steps that undo one (back to ACME, back to
// 2H, back to Overview) and the date range, which parity does not photograph, follow the same
// pattern with the controls a user has.

export interface Step {
    /** Recorded as the `step` param of each result row. */
    name: string;
    /** Charts that must be mounted for the step to count as painted. */
    minCharts: number;
    /** Untimed work before the input, such as opening a select. */
    prepare?: (page: Page) => Promise<void>;
    /** The input and the driver's own wait for its outcome. */
    act: (page: Page) => Promise<void>;
    /** `act` arms the timer in-page itself (`arm('now')`), in the same task as its input. */
    armsItself?: boolean;
}

export interface Scenario {
    demo: string;
    /** The `testCase` of each result row. */
    id: string;
    /**
     * `load`: one fresh browser context and page load per iteration, timed from navigation start.
     * `steps`: one page, loaded and settled once; each iteration runs every step in order.
     */
    kind: 'load' | 'steps';
    /** Chart animation runs (the demo's theme), so painted and finished are reported apart. */
    animated: boolean;
    /** For `load`: charts that must be mounted for the page to count as painted. */
    minCharts?: number;
    steps?: Step[];
    /** Left out of a run unless BENCH_FILTER names it. */
    optIn?: boolean;
}

/** A parity state's driver, by demo and state name. */
function parityDriver(demo: string, state: string) {
    const run = DEMO_STATES[demo].states.find((s) => s.name === state)?.run;
    if (!run) throw new Error(`e2e/parity/states.ts has no driver for ${demo} ${state}`);
    return run;
}

async function selectInstrument(page: Page, ticker: string, name: string) {
    await page.locator('.fin-watchlist-grid .ag-row', { hasText: ticker }).first().click();
    await expect(page.locator('.fin-quote-symbol')).toHaveText(name);
    await waitForAllChartUpdates(page);
}

async function selectRange(page: Page, label: string) {
    const button = page.getByRole('radio', { name: label, exact: true });
    await button.click();
    await expect(button).toHaveAttribute('aria-checked', 'true');
    await waitForAllChartUpdates(page);
}

const rangeSelect = (page: Page) => page.getByRole('combobox', { name: 'Date range' });

/** Open the date-range select; the option click that follows is the timed input. */
async function openDateRange(page: Page) {
    await rangeSelect(page).click();
    await expect(page.getByRole('option').first()).toBeVisible();
}

async function pickDateRange(page: Page, label: string) {
    await page.getByRole('option', { name: label }).click();
    await expect(rangeSelect(page)).toContainText(label);
    await waitForAllChartUpdates(page);
}

/** trading-terminal at 1440×900: 6 charts outside the grid and 30 sparklines in grid cells. */
const TT_CHARTS = 36;
/** web-analytics charts per tab (e2e/web-analytics.spec.ts). */
const WA_CHARTS = { Overview: 7, Audience: 7, Behavior: 5 } as const;

export const SCENARIOS: Scenario[] = [
    { demo: 'trading-terminal', id: 'cold-load', kind: 'load', animated: false, minCharts: TT_CHARTS },
    { demo: 'web-analytics', id: 'cold-load', kind: 'load', animated: true, minCharts: WA_CHARTS.Overview },
    {
        demo: 'web-analytics',
        id: 'tab-switch',
        kind: 'steps',
        animated: true,
        steps: [
            { name: 'to-audience', minCharts: WA_CHARTS.Audience, act: parityDriver('web-analytics', 'audience') },
            { name: 'to-behavior', minCharts: WA_CHARTS.Behavior, act: parityDriver('web-analytics', 'behavior') },
            { name: 'to-overview', minCharts: WA_CHARTS.Overview, act: (page) => openTab(page, 'Overview') },
        ],
    },
    {
        demo: 'web-analytics',
        id: 'date-range',
        kind: 'steps',
        animated: true,
        steps: [
            {
                name: '7-to-90-days',
                minCharts: WA_CHARTS.Overview,
                prepare: openDateRange,
                act: (page) => pickDateRange(page, 'Last 90 days'),
            },
            {
                name: '90-to-7-days',
                minCharts: WA_CHARTS.Overview,
                prepare: openDateRange,
                act: (page) => pickDateRange(page, 'Last 7 days'),
            },
        ],
    },
    {
        demo: 'trading-terminal',
        id: 'instrument-select',
        kind: 'steps',
        animated: false,
        steps: [
            { name: 'to-nova', minCharts: TT_CHARTS, act: parityDriver('trading-terminal', 'instrument-selected') },
            { name: 'to-acme', minCharts: TT_CHARTS, act: (page) => selectInstrument(page, 'ACME', 'Acme Robotics') },
        ],
    },
    {
        demo: 'trading-terminal',
        id: 'range-button',
        kind: 'steps',
        animated: false,
        steps: [
            { name: 'to-1h', minCharts: TT_CHARTS, act: parityDriver('trading-terminal', 'range-1h') },
            { name: 'to-2h', minCharts: TT_CHARTS, act: (page) => selectRange(page, '2H') },
        ],
    },
    {
        // Feasibility check: one stream tick, stepped from the harness (ticks.ts), to all charts settled.
        demo: 'trading-terminal',
        id: 'stream-tick',
        kind: 'steps',
        animated: false,
        optIn: true,
        steps: [
            {
                name: 'one-tick',
                minCharts: TT_CHARTS,
                armsItself: true,
                act: async (page) => {
                    await page.evaluate((min) => {
                        const w = window as unknown as BenchWindow & TickWindow;
                        w.__agBench.arm(min, 'now');
                        w.__agTicks.fire();
                    }, TT_CHARTS);
                },
            },
        ],
    },
];

/** Untimed setup before a `steps` scenario's first iteration. */
export async function prepareScenario(page: Page, scenario: Scenario) {
    if (scenario.id === 'date-range') {
        // The page opens on 30 days; the steps alternate between 7 and 90.
        await openDateRange(page);
        await pickDateRange(page, 'Last 7 days');
    }
    if (scenario.id === 'stream-tick') {
        // Start the stream with its interval captured instead of scheduled: no tick runs on its own.
        await page.evaluate(() => (window as unknown as TickWindow).__agTicks.capture());
        await page.getByRole('button', { name: /Live/ }).click();
        await page.waitForFunction(() => (window as unknown as TickWindow).__agTicks.count() === 1);
    }
}
