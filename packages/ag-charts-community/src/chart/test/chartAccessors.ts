import type { BBox, ChartAxisDirection, Mutex } from 'ag-charts-core';

import type { PreSeriesUpdateEvent } from '../../core/eventsHub';
import type { ChartCaption } from '../chartCaption';
import type { LayoutContext } from '../layout/layoutManager';
import { type ChartOrProxy, deproxy } from './utils';

// The required range is private to the cartesian chart type, and `Chart.preSeriesUpdate` is private.
interface PreSeriesUpdateHost {
    chartType: { _requiredRange: number; _requiredRangeDirection: ChartAxisDirection };
    preSeriesUpdate(): void;
}

export interface PreSeriesUpdateInput {
    seriesRect: BBox;
    requiredRange: number;
    requiredRangeDirection: ChartAxisDirection;
}

/**
 * Puts the chart in the state described by `input` and runs its pre-series update, which tells the modules listening
 * to `update:pre-series` how much of the series area a required range takes. Returns the event they received, or
 * `undefined` if the chart emitted none.
 */
export function firePreSeriesUpdate(
    chartOrProxy: ChartOrProxy<any>,
    { seriesRect, requiredRange, requiredRangeDirection }: PreSeriesUpdateInput
): PreSeriesUpdateEvent | undefined {
    const chart = deproxy(chartOrProxy);
    let received: PreSeriesUpdateEvent | undefined;
    const off = chart.ctx.eventsHub.on('update:pre-series', (event) => {
        received = event;
    });

    const host = chart as unknown as PreSeriesUpdateHost;
    chart.seriesRect = seriesRect;
    host.chartType._requiredRange = requiredRange;
    host.chartType._requiredRangeDirection = requiredRangeDirection;
    host.preSeriesUpdate();

    off();
    return received;
}

// The chart serialises its updates behind a private mutex.
interface UpdateMutexHost {
    updateMutex: Pick<Mutex, 'acquire' | 'waitForClearAcquireQueue'>;
}

/**
 * Resolves once every update the chart has queued behind its update mutex, including the teardown `destroy()` defers
 * to it, has run.
 */
export function waitForUpdateQueueDrain(chartOrProxy: ChartOrProxy<any>): Promise<void> {
    return (deproxy(chartOrProxy) as unknown as UpdateMutexHost).updateMutex.waitForClearAcquireQueue();
}

/**
 * Takes the chart's update mutex, as a running update does, so anything the chart queues behind it (an update, the
 * teardown `destroy()` defers) waits. Returns a release function that lets the held update finish and resolves once
 * it has.
 */
export function holdUpdateMutex(chartOrProxy: ChartOrProxy<any>): () => Promise<void> {
    const { updateMutex } = deproxy(chartOrProxy) as unknown as UpdateMutexHost;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const held = updateMutex.acquire(() => gate);
    return () => {
        release();
        return held;
    };
}

// The caption's accessibility proxy element is private to the caption.
interface CaptionProxyElementHost {
    proxyText?: { getElement(): HTMLElement };
}

/** The DOM element a caption exposes as its accessibility proxy (its click target), or `undefined` if it has none. */
export function getCaptionProxyElement(caption: ChartCaption): HTMLElement | undefined {
    return (caption as unknown as CaptionProxyElementHost).proxyText?.getElement();
}

/**
 * Clears a highlight and removes a tooltip as soon as the pointer leaves, as sparklines and synced charts do, so that a
 * test need not wait out the delays. Options processing can restore them, so call it before each pointer action.
 */
export function removeHoverExitDelays(chartOrProxy: ChartOrProxy<any>): void {
    const { highlightManager, tooltipManager } = deproxy(chartOrProxy).ctx;
    highlightManager.unhighlightDelay = 0;
    tooltipManager.removeDelay = 0;
}

/** Resolves on the chart's next animation frame, after the frame callbacks already scheduled, such as a hover. */
export function nextAnimationFrame(chartOrProxy: ChartOrProxy<any>): Promise<void> {
    const document = deproxy(chartOrProxy).ctx.domManager.getDocument();
    return new Promise((resolve) => document.requestAnimationFrame(() => resolve()));
}

/**
 * Runs the chart's layout listeners again, as the start of a layout pass does, and returns the context they leave:
 * the layout box, gutters and series overhang the axes are then fitted to.
 */
export function runLayoutListeners(chartOrProxy: ChartOrProxy<any>): LayoutContext {
    const { layoutManager, scene } = deproxy(chartOrProxy).ctx;
    return layoutManager.createContext(scene.width, scene.height);
}
