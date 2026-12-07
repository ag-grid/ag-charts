import type { DragWidgetEvent, Point, Widget } from 'ag-charts-core';
import { Vec2 } from 'ag-charts-core';

import { Popover, type PopoverOptions } from './popover';

export abstract class DraggablePopover<Options extends PopoverOptions = PopoverOptions> extends Popover<Options> {
    abstract readonly dragHandleDraggingClass: string;

    protected dragged = false;

    private dragStartState?: { client: Point; position: Point };

    public setDragHandle(dragHandle: Widget) {
        dragHandle.addListener('drag-start', (event) => {
            dragHandle.addClass(this.dragHandleDraggingClass);
            this.onDragStart(event);
        });
        dragHandle.addListener('drag-move', this.onDragMove.bind(this));
        dragHandle.addListener('drag-end', () => {
            dragHandle.removeClass(this.dragHandleDraggingClass);
            this.onDragEnd.bind(this);
        });
    }

    protected onDragStart(event: DragWidgetEvent<'drag-start'>) {
        const popover = this.getPopoverWidget();
        if (!popover) return;

        // Prevent text selection while dragging
        event.sourceEvent.preventDefault();

        this.dragged = true;

        this.dragStartState = {
            client: Vec2.from(event.clientX, event.clientY),
            position: Vec2.from(popover.cssLeft(), popover.cssTop()),
        };
    }

    protected onDragMove(event: DragWidgetEvent<'drag-move'>) {
        const { dragStartState } = this;
        if (!dragStartState) return;

        const offset = Vec2.sub(Vec2.from(event.clientX, event.clientY), dragStartState.client);
        const position = Vec2.add(dragStartState.position, offset);

        this.updatePosition(this.keepWithinBounds(position));
    }

    protected onDragEnd() {
        this.dragStartState = undefined;
    }
}
