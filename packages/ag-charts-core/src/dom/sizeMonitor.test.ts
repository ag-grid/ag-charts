import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fake } from '../test/coreAccessors';
import type { AgDocument } from './agDocument';
import type { ElementSize } from './sizeMonitor';
import { SizeMonitor } from './sizeMonitor';

// Capture the ResizeObserver callback registered by SizeMonitor so we can
// simulate browser-fired resize events in tests.
let resizeObserverCallback: ResizeObserverCallback | undefined;

function createMockWindow() {
    const listeners = new Map<string, Set<() => void>>();
    return {
        devicePixelRatio: 1,
        addEventListener(type: string, listener: () => void) {
            if (!listeners.has(type)) listeners.set(type, new Set());
            listeners.get(type)!.add(listener);
        },
        removeEventListener(type: string, listener: () => void) {
            listeners.get(type)?.delete(listener);
        },
        // Safari: page zoom never changes the `resolution` media query, so it never fires.
        matchMedia: () => ({ addEventListener: () => {}, removeEventListener: () => {} }),
        dispatch(type: string) {
            for (const listener of [...(listeners.get(type) ?? [])]) listener();
        },
        listenerCount: (type: string) => listeners.get(type)?.size ?? 0,
    };
}

function createMockAgDocument({ ready = true, window = createMockWindow() } = {}) {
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
        matchMedia: () => window.matchMedia(),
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

    describe('AG-19553: a devicePixelRatio change with no media query event', () => {
        beforeEach(() => {
            vi.useFakeTimers();
        });

        afterEach(() => {
            vi.useRealTimers();
        });

        it.each(['normal', 'minimal'] as const)('re-emits the size at the new ratio on window resize (%s)', (mode) => {
            const window = createMockWindow();
            const sizeMonitor = new SizeMonitor(createMockAgDocument({ window }), mode);
            const element = mockElement({ clientWidth: 600, clientHeight: 400 });

            const sizes: ElementSize[] = [];
            sizeMonitor.observe(element, (size) => sizes.push({ ...size }));

            window.devicePixelRatio = 2;
            window.dispatch('resize');
            vi.runAllTimers();

            window.dispatch('resize');
            vi.runAllTimers();

            expect(sizes).toEqual([
                { width: 600, height: 400, pixelRatio: 1 },
                { width: 600, height: 400, pixelRatio: 2 },
            ]);

            sizeMonitor.unobserve(element);
        });

        it.each(['normal', 'minimal'] as const)('removes the window resize listener on teardown (%s)', (mode) => {
            const window = createMockWindow();
            const sizeMonitor = new SizeMonitor(createMockAgDocument({ window }), mode);
            const element = mockElement({ clientWidth: 600, clientHeight: 400 });

            sizeMonitor.observe(element, () => {});
            expect(window.listenerCount('resize')).toBe(1);

            sizeMonitor.unobserve(element);
            expect(window.listenerCount('resize')).toBe(0);
        });

        it('notifies an existing minimal monitor when a later one sees a new ratio', () => {
            const window = createMockWindow();
            const agDocument = createMockAgDocument({ window });
            const first = new SizeMonitor(agDocument, 'minimal');
            const firstElement = mockElement({ clientWidth: 600, clientHeight: 400 });
            const firstSizes: ElementSize[] = [];
            first.observe(firstElement, (size) => firstSizes.push({ ...size }));

            window.devicePixelRatio = 2;
            const second = new SizeMonitor(agDocument, 'minimal');
            const secondElement = mockElement({ clientWidth: 300, clientHeight: 200 });
            second.observe(secondElement, () => {});
            vi.runAllTimers();

            expect(firstSizes.at(-1)).toEqual({ width: 600, height: 400, pixelRatio: 2 });

            first.unobserve(firstElement);
            second.unobserve(secondElement);
        });
    });
});
