import { entries } from '../data/iterators';
import type {
    WidgetEventMap_HTML,
    WidgetListenerOptions,
    WidgetSourceEventMap_HTML,
    WidgetTarget,
} from './widgetEvents';
import { WidgetEventUtil } from './widgetEvents';

type EvMap = WidgetEventMap_HTML;
type EvType = keyof WidgetEventMap_HTML;
type EvTarget = WidgetTarget;
type EvOpts = WidgetListenerOptions;
type SourceEventMap = WidgetSourceEventMap_HTML;
type Handler<T, K extends EvType> = (event: EvMap[K], current: T) => unknown;
type HandlerUnknown<K extends EvType> = Handler<unknown, K>;

type WidgetListener<K extends EvType> = (widgetEvent: EvMap[K], current: EvTarget) => unknown;
type SourceListener<K extends EvType> = (this: HTMLElement, sourceEvent: SourceEventMap[K]) => void;
type SourceListenerUnknown = (this: HTMLElement, sourceEvent: unknown) => void;

// The DOM keeps capture and bubble registrations apart, so each phase has its own listeners and source handlers.
class WidgetListenerPhase {
    constructor(private readonly capture: boolean) {}

    private widgetListeners?: { [K in EvType]?: WidgetListener<EvType>[] } = {};
    private sourceListeners?: { [K in EvType]?: SourceListener<K> } = {};

    private initSourceHandler<K extends EvType>(type: K, handler: SourceListener<K>): void;
    private initSourceHandler<K extends EvType>(type: K, handler: SourceListenerUnknown) {
        this.sourceListeners ??= {};
        this.sourceListeners[type] = handler;
    }

    private lazyGetWidgetListeners<T extends EvTarget, K extends EvType>(type: K, target: T): WidgetListener<K>[] {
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

    add<K extends EvType>(type: K, target: EvTarget, handler: Handler<unknown, K>): void {
        const listeners = this.lazyGetWidgetListeners(type, target);
        listeners.push(handler);
    }

    remove<K extends EvType>(type: K, target: EvTarget, handler: Handler<unknown, K>): void {
        const listeners = this.lazyGetWidgetListeners(type, target);
        const index = listeners.indexOf(handler);
        if (index > -1) listeners.splice(index, 1);
    }

    clear(target: EvTarget): void {
        this.widgetListeners = undefined;
        if (this.sourceListeners) {
            for (const [key, sourceHandler] of entries(this.sourceListeners)) {
                target.getElement().removeEventListener(key, sourceHandler as any, this.capture);
            }
            this.sourceListeners = undefined;
        }
    }

    dispatch<K extends EvType>(type: K, target: EvTarget, event: EvMap[K]): void {
        for (const widgetListener of this.widgetListeners?.[type] ?? []) {
            widgetListener(event, target);
        }
    }
}

export class WidgetListenerHTML {
    private readonly bubble = new WidgetListenerPhase(false);
    private capture?: WidgetListenerPhase;

    add<T extends EvTarget, K extends EvType>(type: K, target: T, handler: Handler<T, K>, opts?: EvOpts): void;
    add<T extends EvTarget, K extends EvType>(type: K, target: T, handler: HandlerUnknown<K>, opts?: EvOpts): void {
        if (opts?.capture === true) {
            this.capture ??= new WidgetListenerPhase(true);
            this.capture.add(type, target, handler);
        } else {
            this.bubble.add(type, target, handler);
        }
    }

    remove<T extends EvTarget, K extends EvType>(type: K, target: T, handler: Handler<T, K>, opts?: EvOpts): void;
    remove<T extends EvTarget, K extends EvType>(type: K, target: T, handler: HandlerUnknown<K>, opts?: EvOpts): void {
        if (opts?.capture === true) {
            this.capture?.remove(type, target, handler);
        } else {
            this.bubble.remove(type, target, handler);
        }
    }

    destroy<T extends EvTarget>(target: T): void {
        this.clear(target);
    }

    clear<T extends EvTarget>(target: T): void {
        this.bubble.clear(target);
        this.capture?.clear(target);
        this.capture = undefined;
    }

    dispatch<T extends EvTarget, K extends EvType>(type: K, target: T, event: EvMap[K]): void {
        this.capture?.dispatch(type, target, event);
        this.bubble.dispatch(type, target, event);
    }
}
