import {
    AbstractModuleInstance,
    type ContainerWidget,
    type DynamicContext,
    type Point,
    type PopoverPanelOptions,
    PopoverWidget,
    type Widget,
} from 'ag-charts-core';
import type { ExpandableWidget, ExpansionControllerWidget } from 'ag-charts-core';

import type { ChartRegistry } from '../../module/moduleContext';

const canvasOverlay = 'canvas-overlay';

type OwnedWidget = ExpandableWidget & Widget;

export interface PopoverConstructorOptions {
    // Create the popover without appending it to the canvas overlay, then it should
    // call `popover.attachTo(parentPopover)` before calling `popover.show()`.
    detached?: boolean;
}

export interface PopoverOptions extends PopoverPanelOptions {
    initialFocus?: Widget;
    sourceEvent?: Event;
    onHide?: () => void;
}

/**
 * A non-modal element that overlays the chart.
 */
export abstract class Popover<Options extends PopoverOptions = PopoverOptions> extends AbstractModuleInstance {
    private readonly moduleId: string;
    private readonly widget: PopoverWidget;
    // The `onHide` option of the current show only.
    private hideCallback?: () => void;

    constructor(
        protected readonly ctx: DynamicContext<ChartRegistry>,
        id: string,
        options?: PopoverConstructorOptions
    ) {
        super();

        this.moduleId = `popover-${id}`;

        if (options?.detached) {
            this.widget = new PopoverWidget();
        } else {
            // TODO: Phase 3 "Common Widget Ancestor" - DOMManager hands out the popover root as a raw element
            this.widget = new PopoverWidget(ctx.domManager.addChild(canvasOverlay, this.moduleId));
        }

        this.cleanup.register(() => {
            this.widget.destroy();
            ctx.domManager.removeChild(canvasOverlay, this.moduleId);
        });
    }

    public attachTo(popover: Popover) {
        this.widget.attachTo(popover.widget);
    }

    public isVisible() {
        return this.widget.getPanel() != null;
    }

    /** Hides the popover. Focus returns to the element that opened it, if one was remembered, unless `lastFocus` is `null`. */
    public hide(opts?: { lastFocus?: null }) {
        // Ensure no side-effects in `onHide()` listeners are caused by modules eagerly hiding the popover when it is
        // already hidden.
        if (!this.isVisible()) return;
        // First, so that a menu panel is destroyed before `onHide()` and the `onHide` option run.
        this.widget.removePanel();
        this.onHide();
        const { hideCallback } = this;
        this.hideCallback = undefined;
        hideCallback?.();

        if (opts?.lastFocus === null) {
            this.widget.forgetOpener();
        } else {
            this.widget.restoreFocus();
        }
    }

    protected showWidget(controller: ExpansionControllerWidget, owns: OwnedWidget, options: Options) {
        this.widget.showPanel(owns, options);
        controller.setControlled(owns);
        owns.addListener('collapse-widget', () => {
            this.hide();
            controller.setControlled(undefined);
        });
        controller.expandControlled();

        this.hideCallback = options.onHide;
    }

    /**
     * Shows `children` inside a new popover widget. The children are borrowed: hiding the popover removes them from it
     * but does not destroy them, so they can be shown again.
     */
    protected showWithChildren(children: Widget[], options: Options): ContainerWidget {
        const container = this.widget.showChildren(children, options);
        this.hideCallback = options.onHide;

        if (options.initialFocus && options.sourceEvent) {
            this.widget.setFocusOnOpen(options.sourceEvent, options.initialFocus);
        }

        return container;
    }

    /** Called when the popover hides, after its panel is removed and before the `onHide` option. */
    protected onHide(): void {
        // Nothing to clean up by default.
    }

    protected getPopoverWidget(): Widget | undefined {
        return this.widget.getPanel();
    }

    /** Moves `position` so the popover lies within the chart, keeping its top and start edges in view if it is larger. */
    protected keepWithinBounds(position: Point): Point {
        const popover = this.widget.getPanel();
        if (!popover) return position;

        const { domManager } = this.ctx;
        const { width, height } = domManager.getBoundingClientRect();
        const maxX = width - popover.offsetWidth;
        const x = domManager.isRtl ? Math.min(maxX, Math.max(0, position.x)) : Math.max(0, Math.min(position.x, maxX));
        const y = Math.max(0, Math.min(position.y, height - popover.offsetHeight));

        return { x, y };
    }

    protected updatePosition(position: Partial<Point>) {
        const popover = this.widget.getPanel();
        if (!popover) return;

        popover.setCssOffset(position);

        // AG-13167 Deferred focus() call after position have been initialised
        this.widget.focusInitial();
    }
}
