type Listener = EventListenerOrEventListenerObject;
type ListenerRegistration = { listener: Listener; capture: boolean; once: boolean };

export class MockWindow {
    private readonly listeners = new Map<string, Set<ListenerRegistration>>();

    addEventListener(type: string, listener: Listener, options?: boolean | AddEventListenerOptions) {
        const capture = this.getCapture(options);
        const once = this.getOnce(options);
        let typeListeners = this.listeners.get(type);
        if (typeListeners == null) {
            typeListeners = new Set();
            this.listeners.set(type, typeListeners);
        }

        if ([...typeListeners].some((entry) => entry.listener === listener && entry.capture === capture)) return;
        typeListeners.add({ listener, capture, once });
    }

    removeEventListener(type: string, listener: Listener, options?: boolean | EventListenerOptions) {
        const capture = this.getCapture(options);
        const typeListeners = this.listeners.get(type);
        if (typeListeners == null) return;

        for (const entry of typeListeners) {
            if (entry.listener === listener && entry.capture === capture) {
                typeListeners.delete(entry);
                break;
            }
        }

        if (typeListeners.size === 0) {
            this.listeners.delete(type);
        }
    }

    hasEventListener(type: string, listener: Listener, options?: boolean | EventListenerOptions) {
        const capture = this.getCapture(options);
        return [...(this.listeners.get(type) ?? [])].some(
            (entry) => entry.listener === listener && entry.capture === capture
        );
    }

    listenerCount(type: string) {
        return this.listeners.get(type)?.size ?? 0;
    }

    dispatch(type: string) {
        const typeListeners = this.listeners.get(type);
        if (typeListeners == null) return;

        for (const entry of [...typeListeners]) {
            if (typeof entry.listener === 'function') {
                entry.listener(new Event(type));
            } else {
                entry.listener.handleEvent(new Event(type));
            }

            if (entry.once) {
                typeListeners.delete(entry);
            }
        }

        if (typeListeners.size === 0) {
            this.listeners.delete(type);
        }
    }

    private getCapture(options?: boolean | EventListenerOptions): boolean {
        return typeof options === 'boolean' ? options : !!options?.capture;
    }

    private getOnce(options?: boolean | AddEventListenerOptions): boolean {
        return options != null && typeof options !== 'boolean' && options.once === true;
    }
}
