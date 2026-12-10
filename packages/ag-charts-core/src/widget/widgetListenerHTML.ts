import { entries } from '../data/iterators';
import type { WidgetEventMap_HTML, WidgetSourceEventMap_HTML, WidgetTarget } from './widgetEvents';
import { WidgetEventUtil } from './widgetEvents';

type EventMap = WidgetEventMap_HTML;
type EventType = keyof WidgetEventMap_HTML;
type SourceEventMap = WidgetSourceEventMap_HTML;
type Handler<T, K extends EventType> = (event: EventMap[K], current: T) => unknown;

type WidgetListener<K extends EventType> = (widgetEvent: EventMap[K], current: WidgetTarget) => unknown;
type SourceListener<K extends EventType> = (this: HTMLElement, sourceEvent: SourceEventMap[K]) => void;

export type WidgetListenerOptions = { readonly capture?: boolean };

// The DOM keeps capture and bubble registrations apart, so each phase has its own listeners and source handlers.
class WidgetListenerPhase {
    constructor(private readonly capture: boolean) {}

    private widgetListeners?: { [K in EventType]?: WidgetListener<EventType>[] } = {};
    private sourceListeners?: { [K in EventType]?: SourceListener<K> } = {};

    private initSourceHandler<K extends EventType>(type: K, handler: SourceListener<K>): void;
    private initSourceHandler<K extends EventType>(type: K, handler: (this: HTMLElement, event: unknown) => void) {
        this.sourceListeners ??= {};
        this.sourceListeners[type] = handler;
    }

    private lazyGetWidgetListeners<T extends WidgetTarget, K extends EventType>(
        type: K,
        target: T
    ): WidgetListener<K>[] {
        if (!(type in (this.sourceListeners ?? {}))) {
            const sourceHandler = (sourceEvent: SourceEventMap[K]): void => {
                // Removing a listener leaves its source handler attached, so skip the allocation once none remain.
                if ((this.widgetListeners?.[type]?.length ?? 0) === 0) return;
                const widgetEvent = WidgetEventUtil.alloc(type, sourceEvent, target);
                this.dispatch(type, target, widgetEvent);
            };
            const opts: AddEventListenerOptions = {};
            if (type.startsWith('touch') || type === 'wheel') {
                opts.passive = false;
            }
            if (this.capture) {
                opts.capture = true;
            }
            this.initSourceHandler(type, sourceHandler);
            target.getElement().addEventListener(type, sourceHandler, opts);
        }
        this.widgetListeners ??= {};
        this.widgetListeners[type] ??= [];
        return this.widgetListeners[type] as NonNullable<(typeof this.widgetListeners)[K]>;
    }

    add<K extends EventType>(type: K, target: WidgetTarget, handler: Handler<unknown, K>): void {
        const listeners = this.lazyGetWidgetListeners(type, target);
        listeners.push(handler);
    }

    remove<K extends EventType>(type: K, target: WidgetTarget, handler: Handler<unknown, K>): void {
        const listeners = this.lazyGetWidgetListeners(type, target);
        const index = listeners.indexOf(handler);
        if (index > -1) listeners.splice(index, 1);
    }

    clear(target: WidgetTarget): void {
        this.widgetListeners = undefined;
        if (this.sourceListeners) {
            for (const [key, sourceHandler] of entries(this.sourceListeners)) {
                target.getElement().removeEventListener(key, sourceHandler as any, this.capture);
            }
            this.sourceListeners = undefined;
        }
    }

    dispatch<K extends EventType>(type: K, target: WidgetTarget, event: EventMap[K]): void {
        for (const widgetListener of this.widgetListeners?.[type] ?? []) {
            widgetListener(event, target);
        }
    }
}

export class WidgetListenerHTML {
    private readonly bubble = new WidgetListenerPhase(false);
    private capture?: WidgetListenerPhase;

    add<T extends WidgetTarget, K extends EventType>(
        type: K,
        target: T,
        handler: Handler<T, K>,
        options?: WidgetListenerOptions
    ): void;
    add<T extends WidgetTarget, K extends EventType>(
        type: K,
        target: T,
        handler: Handler<unknown, K>,
        options?: WidgetListenerOptions
    ): void {
        if (options?.capture === true) {
            this.capture ??= new WidgetListenerPhase(true);
            this.capture.add(type, target, handler);
        } else {
            this.bubble.add(type, target, handler);
        }
    }

    remove<T extends WidgetTarget, K extends EventType>(
        type: K,
        target: T,
        handler: Handler<T, K>,
        options?: WidgetListenerOptions
    ): void;
    remove<T extends WidgetTarget, K extends EventType>(
        type: K,
        target: T,
        handler: Handler<unknown, K>,
        options?: WidgetListenerOptions
    ): void {
        if (options?.capture === true) {
            this.capture?.remove(type, target, handler);
        } else {
            this.bubble.remove(type, target, handler);
        }
    }

    destroy<T extends WidgetTarget>(target: T): void {
        this.clear(target);
    }

    clear<T extends WidgetTarget>(target: T): void {
        this.bubble.clear(target);
        this.capture?.clear(target);
        this.capture = undefined;
    }

    dispatch<T extends WidgetTarget, K extends EventType>(type: K, target: T, event: EventMap[K]): void {
        this.bubble.dispatch(type, target, event);
    }
}
