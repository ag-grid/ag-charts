import type { _ModuleSupport } from 'ag-charts-community';
import {
    BBox,
    ButtonWidget,
    CleanupRegistry,
    DescriptionWidget,
    type DynamicContext,
    type GroupWidget,
    type KeyboardWidgetEvent,
    ListWidget,
    clamp,
    createElementId,
    mapKeyboardEventToAction,
} from 'ag-charts-core';

import { type RotatedBox, clipRotatedBox } from './utils/focus';

const ROOT_ID = 'annotations';

// Thin annotations, such as a horizontal line, would otherwise get a focus indicator too small to see.
const MIN_FOCUS_SIZE = 6;

export interface AnnotationsDOMProxyItem {
    readonly id: string;
    readonly label: string;
    /** The annotation's bounds on the canvas. */
    readonly bbox: BBox;
    /** A box along a diagonal annotation on the canvas, which fits it better than `bbox`. */
    readonly rotatedBox?: RotatedBox;
    readonly expanded: boolean;
    /** Signalled with `aria-current`, as without the Annotation Options Toolbar nothing else tells a selection apart. */
    readonly selected: boolean;
    /** Listed for screen readers, but disabled, as the keyboard cannot act on it any more than a pointer can. */
    readonly readOnly: boolean;
}

interface AnnotationsDOMProxyListener {
    onFocus(id: string): void;
    onBlur(): void;
    onActivate(id: string, sourceEvent: Event): void;
    onEscape(id: string): void;
    onMoveKeyDown(sourceEvent: KeyboardEvent): void;
    onMoveEnd(): void;
    onMoveBlur(): void;
    onMoveHistoryStep(step: 'undo' | 'redo'): void;
}

/** The root owns the other widgets, so destroying it destroys them all. */
class AnnotationsDOM {
    readonly root: GroupWidget;
    readonly mover = new ButtonWidget();
    readonly moveDescription = new DescriptionWidget();
    readonly list = new ListWidget();

    constructor(ctx: DynamicContext<_ModuleSupport.ChartRegistry>) {
        this.root = ctx.proxyInteractionService.createProxyContainer({
            type: 'group',
            domManagerId: ROOT_ID,
            classList: ['ag-charts-annotations'],
            ariaLabel: undefined,
            role: 'presentation',
            where: 'afterend',
        });

        const moveDescriptionId = createElementId();
        this.moveDescription.id = moveDescriptionId;

        this.mover.addClass('ag-charts-proxy-elem', 'ag-charts-annotations__mover');
        this.mover.setTabIndex(-1);
        this.mover.setAriaDescribedBy(moveDescriptionId);
        this.mover.setHidden(true);

        this.root.addChild(this.mover);
        this.root.addChild(this.moveDescription);
        this.root.addChild(this.list);
    }
}

/**
 * The keyboard and screen reader view of the annotations. Pointer events pass through it to the series area.
 */
export class AnnotationsDOMProxy {
    private readonly cleanup = new CleanupRegistry();
    // OPTIMIZATION: created on first use, as every chart with the annotations module creates this, such as a sparkline.
    private dom?: AnnotationsDOM;
    private readonly buttons = new Map<string, ButtonWidget>();
    private hasPopup = true;
    private movingId?: string;

    constructor(
        private readonly ctx: DynamicContext<_ModuleSupport.ChartRegistry>,
        private readonly listener: AnnotationsDOMProxyListener
    ) {
        this.cleanup.register(
            ctx.eventsHub.on('locale:change', () => this.updateLocalisedText()),
            () => this.dom?.root.destroy()
        );
    }

    destroy() {
        this.cleanup.flush();
    }

    update(items: AnnotationsDOMProxyItem[], seriesRect: BBox) {
        if (this.dom == null && items.length === 0) return;

        const { root, list, mover } = this.getDOM();
        this.syncButtons(list, items);
        root.setBounds(seriesRect);

        for (const item of items) {
            const button = this.buttons.get(item.id);
            if (button == null) continue;
            button.setTextContent(item.label);
            const { bounds, angle } = getButtonBounds(item, seriesRect);
            button.setBounds(bounds);
            setRotation(button, angle, bounds);
            const hasPopup = this.hasPopup && !item.readOnly;
            button.setAriaHasPopup(hasPopup ? 'dialog' : undefined);
            button.setAriaExpanded(hasPopup ? item.expanded : undefined);
            button.setAriaCurrent(item.selected ? true : undefined);
            // `aria-disabled` rather than `disabled`, which would take the annotation out of the focus order.
            button.setEnabled(!item.readOnly);

            if (item.id === this.movingId) {
                mover.setBounds(bounds);
                setRotation(mover, angle, bounds);
            }
        }
    }

    clear() {
        if (this.dom == null) return;
        this.syncButtons(this.dom.list, []);
    }

    /** Whether the annotations open a popup, which is the Annotation Options Toolbar unless it is disabled. */
    setHasPopup(hasPopup: boolean) {
        this.hasPopup = hasPopup;
    }

    /** Whether the focus is on an annotation or its mover. */
    containsFocus() {
        return this.dom?.root.containsFocus() ?? false;
    }

    isListed(id: string) {
        return this.buttons.has(id);
    }

    focus(id: string) {
        this.buttons.get(id)?.focus();
    }

    /** Focuses the annotation that the arrow keys last moved to, if any annotation is listed. */
    focusList() {
        if (this.dom == null || this.buttons.size === 0) return false;
        this.dom.list.focus();
        return true;
    }

    startMove(id: string) {
        const button = this.buttons.get(id);
        const mover = this.dom?.mover;
        if (button == null || mover == null) return;

        this.movingId = id;
        mover.setTextContent(this.ctx.localeManager.t('ariaLabelMovingAnnotation'));
        mover.setBounds(button.getBounds());
        mover.setHidden(false);
        mover.focus();
    }

    /** Hides the mover without moving the focus, which the caller must move on. */
    stopMove() {
        this.movingId = undefined;
        // The next move may be of an annotation at another angle, which the mover would show until it updates.
        this.dom?.mover.setRotation(undefined);
        this.dom?.mover.setHidden(true);
    }

    announceMove(text: string) {
        this.dom?.mover.setTextContent(text);
    }

    private getDOM() {
        if (this.dom != null) return this.dom;

        const dom = new AnnotationsDOM(this.ctx);
        dom.mover.addListener('keydown', this.onMoveKeyDown);
        dom.mover.addListener('blur', () => {
            if (this.movingId != null) this.listener.onMoveBlur();
        });
        this.dom = dom;
        this.updateLocalisedText();
        return dom;
    }

    private updateLocalisedText() {
        const { dom } = this;
        if (dom == null) return;
        const { localeManager } = this.ctx;
        dom.list.setAriaLabel(localeManager.t('ariaLabelAnnotationsList'));
        dom.moveDescription.setTextContent(localeManager.t('ariaDescriptionMoveAnnotation'));
    }

    private syncButtons(list: ListWidget, items: AnnotationsDOMProxyItem[]) {
        const { buttons } = this;
        const ids = new Set(items.map((item) => item.id));
        for (const [id, button] of buttons) {
            if (!ids.has(id)) {
                button.destroy();
                buttons.delete(id);
            }
        }

        if (this.isInOrder(items)) {
            this.createButtons(list, items);
        } else {
            const focusedId = this.getFocusedId();
            for (const button of buttons.values()) {
                button.destroy();
            }
            buttons.clear();
            this.createButtons(list, items);
            if (focusedId != null) this.focus(focusedId);
        }
    }

    /** Whether the listed annotations are in the order of `items`, so any new ones can be appended. */
    private isInOrder(items: AnnotationsDOMProxyItem[]) {
        let previousIndex = -1;
        let appending = false;
        for (const { id } of items) {
            const button = this.buttons.get(id);
            if (button == null) {
                appending = true;
            } else if (appending || button.index < previousIndex) {
                return false;
            } else {
                previousIndex = button.index;
            }
        }
        return true;
    }

    private createButtons(list: ListWidget, items: AnnotationsDOMProxyItem[]) {
        for (const { id, label } of items) {
            if (this.buttons.has(id)) continue;
            this.buttons.set(id, this.createButton(list, id, label));
        }
    }

    private createButton(list: ListWidget, id: string, label: string) {
        const button = new ButtonWidget();
        button.addClass('ag-charts-proxy-elem', 'ag-charts-annotations__item');
        button.setTextContent(label);
        button.addListener('focus', () => this.listener.onFocus(id));
        button.addListener('blur', () => this.listener.onBlur());
        button.addListener('click', (event) => this.listener.onActivate(id, event.sourceEvent));
        button.addListener('keydown', ({ sourceEvent }) => {
            if (sourceEvent.key === 'Escape') this.listener.onEscape(id);
        });
        list.addChild(button);
        return button;
    }

    private getFocusedId() {
        for (const [id, button] of this.buttons) {
            if (button.isFocused()) return id;
        }
    }

    private readonly onMoveKeyDown = ({ sourceEvent }: KeyboardWidgetEvent<'keydown'>) => {
        const action = mapKeyboardEventToAction(sourceEvent)?.name;
        if (action === 'undo' || action === 'redo') {
            this.listener.onMoveHistoryStep(action);
            sourceEvent.preventDefault();
            return;
        }

        switch (sourceEvent.key) {
            case 'ArrowUp':
            case 'ArrowDown':
            case 'ArrowLeft':
            case 'ArrowRight':
                this.listener.onMoveKeyDown(sourceEvent);
                break;
            case 'Escape':
            case 'Enter':
            case ' ':
                this.listener.onMoveEnd();
                break;
            case 'Tab':
                // The toolbar is not before the mover in the DOM, so Shift+Tab would not reach it.
                if (!sourceEvent.shiftKey) return;
                this.listener.onMoveEnd();
                break;
            default:
                return;
        }
        sourceEvent.preventDefault();
    };
}

function getButtonBounds({ bbox, rotatedBox }: AnnotationsDOMProxyItem, seriesRect: BBox) {
    const clipped = rotatedBox == null ? undefined : clipRotatedBox(growToMinFocusSize(rotatedBox), seriesRect);
    // A box too short to see once clipped, such as a channel zoomed in until it is wider than the series area,
    // falls back to the axis-aligned box.
    if (clipped != null && clipped.width >= MIN_FOCUS_SIZE) {
        const { x, y, width, height, angle } = clipped;
        return { bounds: new BBox(x - seriesRect.x, y - seriesRect.y, width, height), angle };
    }

    const x1 = Math.max(bbox.x, seriesRect.x);
    const y1 = Math.max(bbox.y, seriesRect.y);
    const x2 = Math.min(bbox.x + bbox.width, seriesRect.x + seriesRect.width);
    const y2 = Math.min(bbox.y + bbox.height, seriesRect.y + seriesRect.height);
    return { bounds: getMinFocusBox(x1, y1, x2, y2, seriesRect), angle: undefined };
}

/**
 * Grows the box to the minimum focus size about its centre, relative to the series area, and keeps it inside.
 * An annotation outside the series area, such as one zoomed out of view, has crossed edges: its box goes to the
 * nearest edge, as a button outside could extend a scrolling container and resize the chart in a loop.
 */
function getMinFocusBox(x1: number, y1: number, x2: number, y2: number, seriesRect: BBox) {
    const width = Math.max(x2 - x1, MIN_FOCUS_SIZE);
    const height = Math.max(y2 - y1, MIN_FOCUS_SIZE);
    const x = clamp(0, (x1 + x2 - width) / 2 - seriesRect.x, seriesRect.width - width);
    const y = clamp(0, (y1 + y2 - height) / 2 - seriesRect.y, seriesRect.height - height);
    return new BBox(x, y, width, height);
}

/** Thickens a rotated box about its centre to the minimum size, before it is clipped, so it stays clipped. */
function growToMinFocusSize(box: RotatedBox): RotatedBox {
    if (box.height >= MIN_FOCUS_SIZE) return box;
    return { ...box, y: box.y - (MIN_FOCUS_SIZE - box.height) / 2, height: MIN_FOCUS_SIZE };
}

function setRotation(widget: ButtonWidget, angle: number | undefined, { width, height }: BBox) {
    widget.setRotation(angle, width / 2, height / 2);
}
