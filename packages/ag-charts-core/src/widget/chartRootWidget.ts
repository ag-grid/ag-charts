import { DragInterpreter } from '../dom/dragInterpreter';
import { LongTapInterpreter } from '../dom/longTapInterpreter';
import { CanvasProxyWidget } from './canvasProxyWidget';
import { HostContainerWidget } from './hostContainerWidget';
import { SeriesAreaWidget } from './seriesAreaWidget';
import { Widget } from './widget';
import type { CanvasOrigin } from './widgetEvents';

export interface ChartDOMElements {
    readonly wrapper: HTMLElement;
    readonly canvasContainer: HTMLElement;
    readonly canvasProxy: HTMLElement;
    readonly seriesAreaBounds: HTMLElement;
    readonly seriesArea: HTMLElement;
    readonly canvasOverlay: HTMLElement;
}

export class ChartRootWidget extends Widget {
    readonly containerWidget: HostContainerWidget;
    readonly chartWidget: CanvasProxyWidget;
    readonly seriesBoundsWidget: HostContainerWidget;
    readonly seriesWidget: SeriesAreaWidget;
    readonly overlayWidget: HostContainerWidget;

    constructor(elements: ChartDOMElements, origin: CanvasOrigin) {
        super(elements.wrapper);
        this.seriesWidget = new SeriesAreaWidget(elements.seriesArea);
        this.seriesBoundsWidget = new HostContainerWidget(elements.seriesAreaBounds, [this.seriesWidget]);
        this.chartWidget = new CanvasProxyWidget(elements.canvasProxy, this.seriesBoundsWidget);
        this.overlayWidget = new HostContainerWidget(elements.canvasOverlay);
        this.containerWidget = new HostContainerWidget(elements.canvasContainer, [
            this.chartWidget,
            this.overlayWidget,
        ]);
        this.adoptChild(this.containerWidget);
        this.setCanvasOrigin(origin);
    }

    enableDragInterpretation() {
        this.seriesWidget.dragInterpreter ??= new DragInterpreter(this.seriesWidget);
        this.chartWidget.longTapInterpreter ??= new LongTapInterpreter(this.chartWidget);
    }

    protected override destructor() {
        // The container widgets are children, so the cascade destroys them.
    }
}
