import { vi } from 'vitest';

import type { OffsetPoint } from 'ag-charts-core';
import { WheelDeltaMode, dispatchEvent, wheelEvent } from 'ag-charts-test';

import { nextAnimationFrame, removeHoverExitDelays } from '../chartAccessors';
import { findChartTarget } from '../findTarget';
import {
    type ChartOrProxy,
    deproxy,
    dispatchClickEvents,
    dispatchHoverEvents,
    getLegendItemCentre,
    pressKey,
    tabIntoChart,
    waitForChartStability,
} from '../utils';

/**
 * Drives a chart as a user would, and resolves once the chart is stable again rather than after a fixed sleep. Every
 * action dispatches synchronously, so the next action sees the chart the last one left. Pointer actions zero the
 * highlight and tooltip exit delays, so a case cannot assert how long either takes to leave.
 */
export interface ConformanceDriver {
    settle(): Promise<void>;
    hover(canvasX: number, canvasY: number): Promise<void>;
    /** Moves the pointer to the top-left corner of the canvas, off every series and legend item. */
    leave(): Promise<void>;
    click(canvasX: number, canvasY: number, opts?: { mousedown?: OffsetPoint }): Promise<void>;
    /** Turns the mouse wheel by `deltaY` lines at the point; a negative delta scrolls up, which zooms in. */
    scroll(canvasX: number, canvasY: number, deltaY: number): Promise<void>;
    hoverLegendItem(index: number): Promise<void>;
    /** Moves onto the legend item at `index` and clicks it; the pointer stays on the item. */
    clickLegendItem(index: number): Promise<void>;
    /**
     * Tabs into the chart as a keyboard user: the focus indicator reads `:focus-visible` as set, so the focused datum is
     * highlighted, its tooltip shown and the focus box drawn. The series area does not tell Tab from Shift+Tab.
     */
    tabIn(): Promise<void>;
    /** Moves keyboard focus off the chart, as a keyboard user tabbing out does. */
    tabOut(): Promise<void>;
    pressKey(key: string, modifiers?: KeyboardEventInit): Promise<void>;
}

/**
 * Runs `focus` with the focus indicator's parent reporting the opacity that its `:focus-visible` rule gives it, as a
 * browser does after a keyboard focus; jsdom never matches `:focus-visible`. Every other element is styled as usual, so
 * `FocusIndicator.onFocus` and the rest of the focus path run unchanged.
 */
async function withFocusVisible(focus: () => Promise<void>) {
    const getComputedStyle = globalThis.getComputedStyle.bind(globalThis);
    const spy = vi.spyOn(globalThis, 'getComputedStyle').mockImplementation((element, pseudoElement) => {
        const style = getComputedStyle(element, pseudoElement);
        if (!element.querySelector(':scope > .ag-charts-focus-indicator')) return style;
        const getPropertyValue = (name: string) => (name === 'opacity' ? '1' : style.getPropertyValue(name));
        return new Proxy(style, {
            get: (target, property) => {
                if (property === 'opacity') return '1';
                if (property === 'getPropertyValue') return getPropertyValue;
                return Reflect.get(target, property, target);
            },
        });
    });
    try {
        await focus();
    } finally {
        spy.mockRestore();
    }
}

export function createConformanceDriver(chart: ChartOrProxy<any>): ConformanceDriver {
    const settle = () => waitForChartStability(chart);
    // Pointer moves are applied on the next animation frame, and a highlight or tooltip leaves without the usual delay.
    const pointer = async (dispatch: () => void) => {
        removeHoverExitDelays(chart);
        dispatch();
        await nextAnimationFrame(chart);
        await settle();
    };
    const hover = (x: number, y: number) => pointer(() => dispatchHoverEvents(chart, x, y));

    return {
        settle,
        hover,
        leave: () => hover(0, 0),
        click: (x, y, opts) => pointer(() => dispatchClickEvents(chart, x, y, opts)),
        scroll: (x, y, deltaY) =>
            pointer(() => {
                const target = findChartTarget(deproxy(chart), x, y);
                dispatchEvent(target, wheelEvent(target, { deltaY, deltaX: 0, deltaMode: WheelDeltaMode.Lines }));
            }),
        hoverLegendItem: (index) => hover(...getLegendItemCentre(chart, index)),
        clickLegendItem: (index) =>
            pointer(() => {
                const [x, y] = getLegendItemCentre(chart, index);
                dispatchHoverEvents(chart, x, y);
                dispatchClickEvents(chart, x, y);
            }),
        tabIn: () => withFocusVisible(() => tabIntoChart(chart)),
        tabOut: async () => {
            (document.activeElement as HTMLElement | null)?.blur();
            await settle();
        },
        pressKey: (key, modifiers) => pressKey(chart, key, modifiers),
    };
}
