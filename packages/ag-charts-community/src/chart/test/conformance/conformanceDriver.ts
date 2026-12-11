import type { OffsetPoint } from 'ag-charts-core';

import {
    type ChartOrProxy,
    dispatchClickEvents,
    dispatchHoverEvents,
    getLegendItemCentre,
    pressKey,
    tabIntoChart,
    waitForChartStability,
} from '../utils';

/**
 * Drives a chart as a user would, and resolves once the chart is stable again rather than after a fixed sleep. Every
 * action dispatches synchronously, so the next action sees the chart the last one left.
 */
export interface ConformanceDriver {
    settle(): Promise<void>;
    hover(canvasX: number, canvasY: number): Promise<void>;
    /** Moves the pointer to the top-left corner of the canvas, off every series and legend item. */
    leave(): Promise<void>;
    click(canvasX: number, canvasY: number, opts?: { mousedown?: OffsetPoint }): Promise<void>;
    hoverLegendItem(index: number): Promise<void>;
    /** Moves onto the legend item at `index` and clicks it; the pointer stays on the item. */
    clickLegendItem(index: number): Promise<void>;
    tabIn(): Promise<void>;
    pressKey(key: string, modifiers?: KeyboardEventInit): Promise<void>;
}

export function createConformanceDriver(chart: ChartOrProxy<any>): ConformanceDriver {
    const settle = () => waitForChartStability(chart);
    const hover = (x: number, y: number) => {
        dispatchHoverEvents(chart, x, y);
        return settle();
    };

    return {
        settle,
        hover,
        leave: () => hover(0, 0),
        click: (x, y, opts) => {
            dispatchClickEvents(chart, x, y, opts);
            return settle();
        },
        hoverLegendItem: (index) => hover(...getLegendItemCentre(chart, index)),
        clickLegendItem: async (index) => {
            const [x, y] = getLegendItemCentre(chart, index);
            dispatchHoverEvents(chart, x, y);
            dispatchClickEvents(chart, x, y);
            await settle();
        },
        tabIn: () => tabIntoChart(chart),
        pressKey: (key, modifiers) => pressKey(chart, key, modifiers),
    };
}
