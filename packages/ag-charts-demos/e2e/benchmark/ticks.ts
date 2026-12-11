// Stepping trading-terminal's stream from the harness, with no change to the demo. Injected into every
// page before it loads (`context.addInitScript(installTickCapture)`), self-contained like observer.ts.
//
// The demo streams from a `window.setInterval` it creates when the stream starts
// (useStreamingMarket.ts). After `capture()`, the next interval the page creates is recorded instead
// of scheduled, so no tick runs on its own; `fire()` runs its callback once, synchronously. The
// callback advances the feeds and queues the demo's own `requestAnimationFrame` flush, which then
// reaches React and the charts as a real tick does. Every other interval is left alone.

export interface TickWindow {
    __agTicks: {
        capture(): void;
        count(): number;
        fire(): number;
    };
}

export function installTickCapture() {
    const realSet = window.setInterval.bind(window);
    const realClear = window.clearInterval.bind(window);
    const captured = new Map<number, () => void>();
    let capturing = false;
    let nextId = -1;

    window.setInterval = ((handler: TimerHandler, timeout?: number, ...args: unknown[]) => {
        if (capturing && typeof handler === 'function') {
            capturing = false;
            const id = nextId--;
            captured.set(id, () => handler(...args));
            return id;
        }
        return realSet(handler, timeout, ...args);
    }) as typeof window.setInterval;
    window.clearInterval = ((id?: number) => {
        if (id != null && captured.delete(id)) return;
        realClear(id);
    }) as typeof window.clearInterval;

    (window as unknown as TickWindow).__agTicks = {
        capture() {
            capturing = true;
        },
        count: () => captured.size,
        fire() {
            for (const callback of captured.values()) callback();
            return captured.size;
        },
    };
}
