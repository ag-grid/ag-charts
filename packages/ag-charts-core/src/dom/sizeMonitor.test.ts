import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fake } from '../test/coreAccessors';
import { MockWindow } from '../test/mockWindow';
import type { AgDocument } from './agDocument';
import type { ElementSize } from './sizeMonitor';
import { SizeMonitor } from './sizeMonitor';

// Capture the ResizeObserver callback registered by SizeMonitor so we can
// simulate browser-fired resize events in tests.
let resizeObserverCallback: ResizeObserverCallback | undefined;

class DisplayWindow extends MockWindow {
    devicePixelRatio = 1;
    // What the `resolution` media feature reports: devicePixelRatio in Chrome and Firefox, the screen scale in Safari.
    private resolution = 1;
    private readonly mediaQueries = new Set<{
        query: string;
        matches: boolean;
        listenerCount: () => number;
        dispatch: () => void;
    }>();

    matchMedia(query: string) {
        type Listener = (event: { matches: boolean }) => void;
        const listeners = new Set<Listener>();
        const mediaQuery = {
            query,
            matches: query === `(resolution: ${this.resolution}dppx)`,
            addEventListener: (_type: string, listener: Listener) => listeners.add(listener),
            removeEventListener: (_type: string, listener: Listener) => listeners.delete(listener),
            listenerCount: () => listeners.size,
            dispatch: () => {
                for (const listener of [...listeners]) listener({ matches: mediaQuery.matches });
            },
        };
        this.mediaQueries.add(mediaQuery);
        return mediaQuery;
    }

    mediaQueryListenerCount() {
        return [...this.mediaQueries].reduce((count, mediaQuery) => count + mediaQuery.listenerCount(), 0);
    }

    update({
        devicePixelRatio,
        resolution,
        resize,
    }: {
        devicePixelRatio: number;
        resolution: number;
        resize: boolean;
    }) {
        this.devicePixelRatio = devicePixelRatio;
        this.resolution = resolution;
        if (resize) this.dispatch('resize');
        for (const mediaQuery of this.mediaQueries) {
            const matches = mediaQuery.query === `(resolution: ${resolution}dppx)`;
            if (matches === mediaQuery.matches) continue;
            mediaQuery.matches = matches;
            mediaQuery.dispatch();
        }
    }
}

function createMockAgDocument({ ready = true, window = new DisplayWindow() } = {}) {
    return fake<AgDocument>({
        isReady: () => ready,
        window,
        attachListener(type: string, listener: () => void) {
            window.addEventListener(type, listener);
            return () => window.removeEventListener(type, listener);
        },
        createResizeObserver(callback: ResizeObserverCallback) {
            resizeObserverCallback = callback;
            return { observe: () => {}, unobserve: () => {}, disconnect: () => {} };
        },
        createIntersectionObserver: () => undefined,
        get devicePixelRatio() {
            return window.devicePixelRatio;
        },
        matchMedia: (query: string) => window.matchMedia(query),
    });
}

function fireResizeObserver(element: HTMLElement, width: number, height: number) {
    resizeObserverCallback?.(
        [fake<ResizeObserverEntry>({ target: element, contentRect: { width, height } })],
        fake<ResizeObserver>({})
    );
}

function mockElement(opts: {
    clientWidth: number;
    clientHeight: number;
    paddingLeft?: string;
    paddingRight?: string;
    paddingTop?: string;
    paddingBottom?: string;
}): HTMLElement {
    const element = document.createElement('div');
    Object.defineProperty(element, 'clientWidth', { value: opts.clientWidth });
    Object.defineProperty(element, 'clientHeight', { value: opts.clientHeight });

    const style = {
        paddingLeft: opts.paddingLeft ?? '0px',
        paddingRight: opts.paddingRight ?? '0px',
        paddingTop: opts.paddingTop ?? '0px',
        paddingBottom: opts.paddingBottom ?? '0px',
    };
    vi.spyOn(element.ownerDocument.defaultView!, 'getComputedStyle').mockReturnValue(fake<CSSStyleDeclaration>(style));

    return element;
}

describe('SizeMonitor', () => {
    beforeEach(() => {
        resizeObserverCallback = undefined;
    });

    describe('CRT-1065: synchronous initial read must use content-box dimensions', () => {
        it('should report content-box size matching ResizeObserver contentRect', () => {
            const sizeMonitor = new SizeMonitor(createMockAgDocument());

            // clientWidth/clientHeight include padding, so the content box is 1166 by 586.
            const element = mockElement({
                clientWidth: 1200,
                clientHeight: 620,
                paddingLeft: '17px',
                paddingRight: '17px',
                paddingTop: '17px',
                paddingBottom: '17px',
            });

            const sizes: ElementSize[] = [];
            sizeMonitor.observe(element, (size) => sizes.push({ ...size }));

            // Synchronous initial read should report content-box: 1166×586.
            expect(sizes).toHaveLength(1);
            expect(sizes[0]).toMatchObject({ width: 1166, height: 586 });

            // ResizeObserver fires with identical content-box dimensions.
            fireResizeObserver(element, 1166, 586);

            // No second callback — sizes match, no spurious resize.
            expect(sizes).toHaveLength(1);
        });

        it('should report exact size when element has no padding', () => {
            const sizeMonitor = new SizeMonitor(createMockAgDocument());

            const element = mockElement({ clientWidth: 800, clientHeight: 600 });

            const sizes: ElementSize[] = [];
            sizeMonitor.observe(element, (size) => sizes.push({ ...size }));

            expect(sizes).toHaveLength(1);
            expect(sizes[0]).toMatchObject({ width: 800, height: 600 });

            // ResizeObserver fires with same dimensions — no second callback.
            fireResizeObserver(element, 800, 600);
            expect(sizes).toHaveLength(1);
        });

        it('should still fire callback when ResizeObserver reports a genuinely different size', () => {
            const sizeMonitor = new SizeMonitor(createMockAgDocument());

            const element = mockElement({ clientWidth: 800, clientHeight: 600 });

            const sizes: ElementSize[] = [];
            sizeMonitor.observe(element, (size) => sizes.push({ ...size }));
            expect(sizes).toHaveLength(1);

            // ResizeObserver fires with a genuinely different size (e.g. container resized).
            fireResizeObserver(element, 900, 700);
            expect(sizes).toHaveLength(2);
            expect(sizes[1]).toMatchObject({ width: 900, height: 700 });
        });
    });

    describe('AG-18087: a fractional container size does not fire a spurious resize', () => {
        it('should not fire a second resize when the container width is fractional', () => {
            const sizeMonitor = new SizeMonitor(createMockAgDocument());

            // A 345.5px container: clientWidth is spec-rounded to 346, contentRect stays 345.5.
            const element = mockElement({ clientWidth: 346, clientHeight: 400 });

            const sizes: ElementSize[] = [];
            sizeMonitor.observe(element, (size) => sizes.push({ ...size }));

            expect(sizes).toHaveLength(1);
            expect(sizes[0]).toMatchObject({ width: 346, height: 400 });

            fireResizeObserver(element, 345.5, 400);

            expect(sizes).toHaveLength(1);
        });

        it('should fire, with the exact size, when a fractional size crosses a pixel', () => {
            const sizeMonitor = new SizeMonitor(createMockAgDocument());

            const element = mockElement({ clientWidth: 346, clientHeight: 400 });

            const sizes: ElementSize[] = [];
            sizeMonitor.observe(element, (size) => sizes.push({ ...size }));
            expect(sizes).toHaveLength(1);

            fireResizeObserver(element, 344.4, 400);

            expect(sizes).toHaveLength(2);
            // The change test rounds; the size handed to consumers stays exact.
            expect(sizes[1]).toMatchObject({ width: 344.4, height: 400 });
        });

        it('should not fire again when the observer confirms the initial content box', () => {
            const sizeMonitor = new SizeMonitor(createMockAgDocument());

            const element = mockElement({ clientWidth: 346, clientHeight: 400, paddingLeft: '0.5px' });

            const sizes: ElementSize[] = [];
            sizeMonitor.observe(element, (size) => sizes.push({ ...size }));

            // clientWidth is spec-rounded to 346; minus the 0.5px padding the content box is 345.5.
            expect(sizes[0]).toMatchObject({ width: 345.5, height: 400 });

            // The ResizeObserver's view of the same content box.
            fireResizeObserver(element, 345.5, 400);

            expect(sizes).toHaveLength(1);
        });
    });

    describe('refresh() re-reads an observed element after it gains a size', () => {
        it('emits the laid-out size when a detached element is later attached', () => {
            const sizeMonitor = new SizeMonitor(createMockAgDocument());

            // Observed while detached: clientWidth/Height 0, so the initial read emits nothing.
            let measured = { width: 0, height: 0 };
            const element = document.createElement('div');
            Object.defineProperty(element, 'clientWidth', { get: () => measured.width });
            Object.defineProperty(element, 'clientHeight', { get: () => measured.height });
            vi.spyOn(element.ownerDocument.defaultView!, 'getComputedStyle').mockReturnValue(
                fake<CSSStyleDeclaration>({
                    paddingLeft: '0px',
                    paddingRight: '0px',
                    paddingTop: '0px',
                    paddingBottom: '0px',
                })
            );

            const sizes: ElementSize[] = [];
            sizeMonitor.observe(element, (size) => sizes.push({ ...size }));
            expect(sizes).toHaveLength(0);

            // Element is attached and laid out; refresh() re-reads the now-available size.
            measured = { width: 400, height: 250 };
            sizeMonitor.refresh(element);

            expect(sizes).toHaveLength(1);
            expect(sizes[0]).toMatchObject({ width: 400, height: 250 });
        });

        it('is a no-op for an element that is not observed', () => {
            const sizeMonitor = new SizeMonitor(createMockAgDocument());
            const element = mockElement({ clientWidth: 400, clientHeight: 250 });

            expect(() => sizeMonitor.refresh(element)).not.toThrow();
        });
    });

    describe('AG-19553: devicePixelRatio changes', () => {
        const modes = ['normal', 'minimal'] as const;

        beforeEach(() => {
            vi.useFakeTimers();
        });

        afterEach(() => {
            vi.useRealTimers();
        });

        function observe(window: DisplayWindow, mode: (typeof modes)[number]) {
            const sizeMonitor = new SizeMonitor(createMockAgDocument({ window }), mode);
            const element = mockElement({ clientWidth: 600, clientHeight: 400 });
            const pixelRatios: number[] = [];
            sizeMonitor.observe(element, (size) => pixelRatios.push(size.pixelRatio));
            const changeDisplay = (update: Parameters<DisplayWindow['update']>[0]) => {
                window.update(update);
                vi.runAllTimers();
            };
            return { pixelRatios, changeDisplay, unobserve: () => sizeMonitor.unobserve(element) };
        }

        it.each(modes)('picks up a Safari page zoom from the window resize alone (%s)', (mode) => {
            const { pixelRatios, changeDisplay, unobserve } = observe(new DisplayWindow(), mode);

            changeDisplay({ devicePixelRatio: 2, resolution: 1, resize: true });

            expect(pixelRatios).toEqual([1, 2]);
            unobserve();
        });

        it.each(modes)('picks up a screen change from the media query alone (%s)', (mode) => {
            const { pixelRatios, changeDisplay, unobserve } = observe(new DisplayWindow(), mode);

            changeDisplay({ devicePixelRatio: 2, resolution: 2, resize: false });
            changeDisplay({ devicePixelRatio: 3, resolution: 3, resize: false });

            expect(pixelRatios).toEqual([1, 2, 3]);
            unobserve();
        });

        it.each(modes)('redraws once when a zoom fires both the resize and the media query (%s)', (mode) => {
            const { pixelRatios, changeDisplay, unobserve } = observe(new DisplayWindow(), mode);

            changeDisplay({ devicePixelRatio: 2, resolution: 2, resize: true });
            changeDisplay({ devicePixelRatio: 2, resolution: 2, resize: true });

            expect(pixelRatios).toEqual([1, 2]);
            unobserve();
        });

        it.each(modes)('still sees a screen change after a Safari page zoom (%s)', (mode) => {
            const { pixelRatios, changeDisplay, unobserve } = observe(new DisplayWindow(), mode);

            changeDisplay({ devicePixelRatio: 1.5, resolution: 1, resize: true });
            changeDisplay({ devicePixelRatio: 3, resolution: 2, resize: false });
            changeDisplay({ devicePixelRatio: 1.5, resolution: 1, resize: false });

            expect(pixelRatios).toEqual([1, 1.5, 3, 1.5]);
            unobserve();
        });

        it.each(modes)('sees a screen change after refreshing zoomed out and zooming back in (%s)', (mode) => {
            const window = new DisplayWindow();
            window.devicePixelRatio = 0.5;
            const { pixelRatios, changeDisplay, unobserve } = observe(window, mode);

            changeDisplay({ devicePixelRatio: 1, resolution: 1, resize: true });
            changeDisplay({ devicePixelRatio: 2, resolution: 2, resize: false });

            expect(pixelRatios).toEqual([0.5, 1, 2]);
            unobserve();
        });

        it.each(modes)('removes its window and media query listeners on teardown (%s)', (mode) => {
            const window = new DisplayWindow();
            const { unobserve } = observe(window, mode);
            expect(window.listenerCount('resize')).toBe(1);
            expect(window.mediaQueryListenerCount()).toBe(1);

            unobserve();
            expect(window.listenerCount('resize')).toBe(0);
            expect(window.mediaQueryListenerCount()).toBe(0);
        });

        it('notifies an existing minimal monitor when a later one sees a new ratio', () => {
            const window = new DisplayWindow();
            const first = observe(window, 'minimal');

            window.devicePixelRatio = 2;
            const second = observe(window, 'minimal');
            vi.runAllTimers();

            expect(first.pixelRatios).toEqual([1, 2]);
            expect(second.pixelRatios).toEqual([2]);
            first.unobserve();
            second.unobserve();
        });
    });
});
