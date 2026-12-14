import type { AxisID, EventListener } from 'ag-charts-core';
import { BBox } from 'ag-charts-core';
import type { AgCartesianAxisPosition, AgScrollbarPlacement } from 'ag-charts-types';

import type { AxisLayout, EventsHub } from '../../core/eventsHub';

export interface LayoutContext {
    width: number;
    height: number;
    layoutBox: BBox;
    /**
     * Free space just outside `layoutBox` on each side, below the series area: the chart padding at the canvas edge, or
     * the gap left by the element that last took space from that side. An element that takes space from the left or
     * right must set it.
     */
    clearance: HorizontalSpaceMap;
    /** How far elements draw beyond the series area's left and right edges, including the gap they keep. */
    seriesOverhang: Partial<HorizontalSpaceMap>;
    scrollbars: ScrollbarLayoutMap;
    seriesInsets: SeriesInsetMap;
}

export type HorizontalSpaceMap = Record<'left' | 'right', number>;

export interface ScrollbarLayout {
    enabled: boolean;
    thickness: number;
    spacing: number;
    tickSpacing: number;
    placement: AgScrollbarPlacement;
}

export type ScrollbarLayoutMap = Partial<Record<AxisID, ScrollbarLayout>>;

/** The width reserved between the axes at each position and the series area. */
export type SeriesInsetMap = Partial<Record<AgCartesianAxisPosition, number>>;

interface LayoutState {
    axes?: Record<string, AxisLayout>;
    clipSeries?: boolean;
    series: { rect: BBox; paddedRect: BBox; visible: boolean };
    layoutBox: BBox;
}

export enum LayoutElement {
    Caption,
    Legend,
    GradientLegend,
    ToolbarLeft,
    ToolbarBottom,
    Scrollbar,
    Navigator,
    SeriesInset,
    Overlay,
}

export class LayoutManager {
    private readonly elements = new Map<LayoutElement, Set<EventListener<LayoutContext>>>();

    constructor(private readonly eventsHub: EventsHub) {}

    registerElement(element: LayoutElement, listener: EventListener<LayoutContext>) {
        if (this.elements.has(element)) {
            this.elements.get(element)!.add(listener);
        } else {
            this.elements.set(element, new Set([listener]));
        }
        return () => this.elements.get(element)?.delete(listener);
    }

    createContext(width: number, height: number): LayoutContext {
        const context: LayoutContext = {
            width,
            height,
            layoutBox: new BBox(0, 0, width, height),
            clearance: { left: 0, right: 0 },
            seriesOverhang: {},
            scrollbars: {},
            seriesInsets: {},
        };
        for (const element of Object.values(LayoutElement)) {
            if (typeof element !== 'number') continue;
            const listeners = this.elements.get(element);
            if (listeners) {
                for (const listener of listeners) {
                    listener(context);
                }
            }
        }
        return context;
    }

    emitLayoutComplete({ width, height }: LayoutContext, options: LayoutState) {
        this.eventsHub.emit('layout:complete', {
            axes: options.axes ?? {},
            chart: { width, height },
            clipSeries: options.clipSeries ?? false,
            series: options.series,
            layoutBox: options.layoutBox,
        });
    }
}
