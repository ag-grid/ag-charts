import { describe, expect, it, vi } from 'vitest';

import { AgDocument, EventEmitter, Logger, enterpriseRegistry, getDocument } from 'ag-charts-core';

import type { EventsHub } from '../core/eventsHub';
import { DOMManager } from './domManager';
import {
    applyContainerSize,
    captureSizeCallbacks,
    clearInjectedHeadStyles,
    flushManager,
    getManagerElement,
    getManagerSizeMonitor,
    hasDeferredProxy,
    stubScrollableOverflow,
    zeroPaddingComputedStyle,
} from './test/domAccessors';

const TEST_VERSION = '14.0.0-test';

describe('DOMManager', () => {
    const doc = new AgDocument(getDocument());

    beforeEach(() => {
        // Prevent bleed of state between tests.
        doc.head.innerHTML = '';
        clearInjectedHeadStyles(DOMManager, doc.head);
    });

    const eventsHub: EventsHub = new EventEmitter();

    // jsdom does not implement computedStyleMap(); stub it so findScrollableContainer() detects the ancestor
    // as scrollable.
    const buildScrollableContainer = (scrollableRect: DOMRect) => {
        const scrollable = doc.createElement('div');
        const container = doc.createElement('div');
        scrollable.append(container);
        doc.body.append(scrollable);
        stubScrollableOverflow(scrollable);
        vi.spyOn(scrollable, 'getBoundingClientRect').mockReturnValue(scrollableRect);
        return container;
    };

    // component (in body) > shadow root > outer > inner > container. `outer` is the element directly inside the shadow
    // root, which is what DOMManager treats as the shadow document root.
    const buildShadowTree = () => {
        const component = doc.createElement('div');
        doc.body.append(component);
        const shadow = component.attachShadow({ mode: 'open' });
        const outer = doc.createElement('div');
        const inner = doc.createElement('div');
        const container = doc.createElement('div');
        inner.append(container);
        outer.append(inner);
        shadow.append(outer);
        return { component, shadow, outer, inner, container };
    };

    const STYLE_SELECTOR = 'style[data-ag-charts]';
    const STYLE_IDS = ['ag-charts-community', 'ag-charts-enterprise'];
    const idSelector = (id: string) => `style[data-ag-charts="${id}"]`;
    const chartStyleCount = (root: ParentNode) => root.querySelectorAll(STYLE_SELECTOR).length;
    const idsIn = (root: ParentNode) => STYLE_IDS.filter((id) => root.querySelector(idSelector(id)) != null);
    const copyCounts = (root: ParentNode) => STYLE_IDS.map((id) => root.querySelectorAll(idSelector(id)).length);

    // Moving a manager that already has a container is deferred to the flush.
    const moveTo = (dm: DOMManager, container: HTMLElement) => {
        dm.setContainer(container);
        dm.updateContainer();
    };

    const shadowWatchers = (shadow: ShadowRoot, name = '--my-color') =>
        Array.from(shadow.querySelectorAll(`div[data-variable-name="${name}"]`));

    const countRefreshes = (dispatch: () => void) => {
        const refresh = vi.fn();
        const off = eventsHub.on('chart:request-refresh', refresh);
        dispatch();
        off();
        return refresh.mock.calls.length;
    };
    const transitionEnd = (target: Element) => target.dispatchEvent(new Event('transitionend', { bubbles: true }));

    describe('for normal container cases', () => {
        it('should initialize the expected DOM', () => {
            const container = doc.createElement('div');
            doc.body.append(container);

            const dm = new DOMManager(eventsHub, '416d1177', doc, container);
            dm.addStyles('test', '.test { width: 100% }');

            expect(container).toMatchSnapshot();
            expect(doc.head).toMatchSnapshot();
        });
    });

    describe('for minimal-mode containers', () => {
        it('resolves the series area and its bounds element to the same attached element', () => {
            const container = doc.createElement('div');
            doc.body.append(container);

            const dm = new DOMManager(eventsHub, '416d1178', doc, container, undefined, undefined, 'minimal');
            const seriesArea = dm.getParent('series-area');

            expect(dm.getParent('series-area-bounds')).toBe(seriesArea);
            expect(container.contains(seriesArea)).toBe(true);
        });
    });

    describe('for disconnected container cases', () => {
        it('should initialize the expected DOM', () => {
            const container = doc.createElement('div');
            const dm = new DOMManager(eventsHub, '416d1171', doc, container);
            dm.addStyles('test', '.test { width: 100% }');

            expect(container).toMatchSnapshot();
            expect(doc.head).toMatchInlineSnapshot(`<head />`);
        });
    });

    describe('for shadow-DOM container cases', () => {
        it('should initialize the expected DOM', () => {
            const component = doc.createElement('div');
            const container = doc.createElement('div');
            doc.body.append(component);
            const shadow = component.attachShadow({ mode: 'open' });
            shadow.appendChild(container);

            const dm = new DOMManager(eventsHub, '416d1177', doc, container);
            dm.addStyles('test', '.test { width: 100% }');

            expect(container).toMatchSnapshot();
            expect(doc.head).toMatchInlineSnapshot(`<head />`);
            const shared = shadow.querySelector(idSelector('test'));
            expect(shared?.parentNode).toBe(shadow);
            expect(shared?.getAttribute('nonce')).toBe('416d1177');
            expect(shared?.innerHTML).toBe('.test { width: 100% }');
            dm.destroy();
        });
    });

    describe('for charts in a second document', () => {
        // A chart in an iframe must not stop a later chart in the main document from getting its stylesheet.
        it('adds the head styles to each document', () => {
            const otherDocument = getDocument().implementation.createHTMLDocument('other');
            const otherDoc = new AgDocument(otherDocument, getDocument().defaultView!);
            const otherContainer = otherDocument.createElement('div');
            otherDocument.body.append(otherContainer);
            new DOMManager(eventsHub, 'other-doc', otherDoc, otherContainer).addStyles('test', '.test {}');

            const container = doc.createElement('div');
            doc.body.append(container);
            new DOMManager(eventsHub, 'main-doc', doc, container).addStyles('test', '.test {}');

            const selector = 'style[data-ag-charts="test"]';
            expect(otherDocument.head.querySelector(selector)).not.toBeNull();
            expect(doc.head.querySelector(selector)).not.toBeNull();
        });
    });

    // The watcher transition must carry an `!important` priority so it survives users globally disabling
    // transitions. jsdom runs no transitions, so the runtime refresh path is covered by browser e2e.
    describe('updateCSSVariableWatchers() — CSS change detection', () => {
        it('sets an important transition on the sensor element (normal DOM)', () => {
            const container = doc.createElement('div');
            doc.body.append(container);
            const dm = new DOMManager(eventsHub, 'css-watch-normal', doc, container);

            dm.updateCSSVariableWatchers({ 'var(--my-color)': 'red' });

            const sensor = dm.getParent('style-sensors').firstElementChild as HTMLElement | null;
            expect(sensor).not.toBeNull();
            expect(sensor!.style.getPropertyValue('transition')).toBe('--my-color 1ms');
            expect(sensor!.style.getPropertyPriority('transition')).toBe('important');
        });

        it('sets an important transition on the combined style element (shadow DOM)', () => {
            const component = doc.createElement('div');
            const container = doc.createElement('div');
            doc.body.append(component);
            const shadow = component.attachShadow({ mode: 'open' });
            shadow.appendChild(container);
            const dm = new DOMManager(eventsHub, 'css-watch-shadow', doc, container);

            dm.updateCSSVariableWatchers({ 'var(--my-color)': 'red' });

            const styleEl = shadow.querySelector<HTMLElement>('[data-variable-name="--my-color"]');
            expect(styleEl).not.toBeNull();
            expect(styleEl!.style.getPropertyValue('transition')).toBe('color 1ms');
            expect(styleEl!.style.getPropertyPriority('transition')).toBe('important');
        });

        // A `style-src` nonce disables `'unsafe-inline'`, so an un-nonced `@property` element is blocked and
        // the watcher never fires. The shadow-DOM path styles via the CSSOM, which CSP does not govern.
        it('sets the style nonce on the @property element of every watcher (normal DOM)', () => {
            const container = doc.createElement('div');
            doc.body.append(container);
            const dm = new DOMManager(eventsHub, 'css-watch-nonce', doc, container);

            dm.updateCSSVariableWatchers({ 'var(--my-color)': 'red', 'var(--my-other-color)': 'blue' });

            const styleEls = Array.from(container.querySelectorAll<HTMLStyleElement>('style[data-variable-name]'));
            expect(styleEls).toHaveLength(2);
            for (const styleEl of styleEls) {
                expect(styleEl.getAttribute('nonce')).toBe('css-watch-nonce');
            }
        });

        it('omits the nonce attribute when no style nonce is configured', () => {
            const container = doc.createElement('div');
            doc.body.append(container);
            const dm = new DOMManager(eventsHub, undefined, doc, container);

            dm.updateCSSVariableWatchers({ 'var(--my-color)': 'red' });

            const styleEl = container.querySelector<HTMLStyleElement>('style[data-variable-name="--my-color"]');
            expect(styleEl).not.toBeNull();
            expect(styleEl!.hasAttribute('nonce')).toBe(false);
        });

        describe('when the variable name is not a plain custom property name', () => {
            const incomplete = 'var(--x, rgb(1,2,3) junk{} .testMarker{} @property --y)';

            it.each([
                ['an incomplete value', incomplete],
                ['a fallback value', 'var(--a, red)'],
            ])('adds no watcher for %s (normal DOM)', (_name, key) => {
                const container = doc.createElement('div');
                doc.body.append(container);
                const dm = new DOMManager(eventsHub, undefined, doc, container);

                dm.updateCSSVariableWatchers({ [key]: 'red', 'var(--a)': 'red' });

                expect(
                    Array.from(container.querySelectorAll('[data-variable-name]'), (el) =>
                        el.getAttribute('data-variable-name')
                    )
                ).toEqual(['--a']);
                dm.destroy();
                container.remove();
            });

            it('still watches a fallback value (shadow DOM)', () => {
                const { shadow, container } = buildShadowTree();
                const dm = new DOMManager(eventsHub, undefined, doc, container);

                dm.updateCSSVariableWatchers({ 'var(--a, red)': 'red' });

                expect(
                    Array.from(shadow.querySelectorAll('[data-variable-name]'), (el) =>
                        el.getAttribute('data-variable-name')
                    )
                ).toEqual(['--a, red']);
                dm.destroy();
            });
        });

        describe('in a shadow root', () => {
            it('refreshes once per watched transition however often the watchers are updated', () => {
                const { shadow, container } = buildShadowTree();
                const dm = new DOMManager(eventsHub, undefined, doc, container);
                for (let i = 0; i < 3; i++) {
                    dm.updateCSSVariableWatchers({});
                    dm.updateCSSVariableWatchers({ 'var(--my-color)': 'red' });
                }

                expect(countRefreshes(() => transitionEnd(shadowWatchers(shadow)[0]))).toBe(1);
            });

            it("ignores transitions on the chart's own elements", () => {
                const { container } = buildShadowTree();
                const dm = new DOMManager(eventsHub, undefined, doc, container);
                dm.updateCSSVariableWatchers({ 'var(--my-color)': 'red' });

                expect(countRefreshes(() => transitionEnd(dm.getParent('canvas')))).toBe(0);
            });

            it("keeps the watchers in the chart's sensor container, out of the shadow root's layout", () => {
                const { shadow, container } = buildShadowTree();
                const dm = new DOMManager(eventsHub, undefined, doc, container);
                dm.updateCSSVariableWatchers({ 'var(--my-color)': 'red' });

                expect(shadowWatchers(shadow).map((watcher) => watcher.parentElement?.className)).toEqual([
                    'ag-charts-style-sensors',
                ]);
            });

            it("keeps a minimal-mode chart's watchers on the shadow root, removing them when destroyed", () => {
                const { shadow, container } = buildShadowTree();
                const dm = new DOMManager(eventsHub, undefined, doc, container, undefined, undefined, 'minimal');
                dm.updateCSSVariableWatchers({ 'var(--my-color)': 'red' });
                expect(shadowWatchers(shadow).map((watcher) => watcher.parentNode)).toEqual([shadow]);

                dm.destroy();

                expect(shadowWatchers(shadow)).toHaveLength(0);
            });
        });
    });

    describe('when connecting after initialisation', () => {
        beforeEach(() => vi.useFakeTimers());
        afterEach(() => vi.useRealTimers());

        it('should move styles to head when the container is attached to the document', () => {
            const container = doc.createElement('div');
            const dm = new DOMManager(eventsHub, 'late-416d', doc, container);
            dm.addStyles('late-test', '.test { width: 100% }');

            expect(container.querySelector('style[data-ag-charts="late-test"]')).not.toBeNull();
            expect(doc.head.querySelector('style[data-ag-charts="late-test"]')).toBeNull();

            doc.body.append(container);
            dm.setDeferring(false);
            vi.runAllTimers();

            expect(container.querySelector('style[data-ag-charts="late-test"]')).toBeNull();
            expect(doc.head.querySelector('style[data-ag-charts="late-test"]')).not.toBeNull();
            expect(doc.head.querySelector('style[data-ag-charts="ag-charts-community"]')).not.toBeNull();
        });

        it('should measure the container size when a detached small container is later attached', () => {
            const container = doc.createElement('div');
            const dm = new DOMManager(eventsHub, 'late-416d', doc, container);

            // Created detached: nothing to measure yet.
            expect(dm.containerSize).toBeUndefined();

            // jsdom never fires a layout-driven ResizeObserver callback, so the attach-transition re-measure
            // is the only thing that can produce a size here.
            doc.body.append(container);
            Object.defineProperty(container, 'clientWidth', { value: 400, configurable: true });
            Object.defineProperty(container, 'clientHeight', { value: 250, configurable: true });
            vi.spyOn(doc.window, 'getComputedStyle').mockReturnValue(zeroPaddingComputedStyle());

            dm.setDeferring(false);
            vi.runAllTimers();

            expect(dm.containerSize).toMatchObject({ width: 400, height: 250 });
        });

        it('should measure the container size when attachment happens after the deferred flush completes', async () => {
            const container = doc.createElement('div');
            const dm = new DOMManager(eventsHub, 'late-416e', doc, container);

            // The deferred flush completes while the container is still detached, mirroring an
            // async-data flow where all updates settle before the container is appended.
            dm.setDeferring(false);
            await vi.runAllTimersAsync();
            expect(dm.containerSize).toBeUndefined();

            // jsdom never fires a layout-driven ResizeObserver callback, so the attach-transition re-measure
            // is the only thing that can produce a size here.
            doc.body.append(container);
            Object.defineProperty(container, 'clientWidth', { value: 400, configurable: true });
            Object.defineProperty(container, 'clientHeight', { value: 250, configurable: true });
            vi.spyOn(doc.window, 'getComputedStyle').mockReturnValue(zeroPaddingComputedStyle());
            await vi.runAllTimersAsync();

            expect(dm.containerSize).toMatchObject({ width: 400, height: 250 });
        });

        it('should measure the container size when a detached shadow-DOM host is later attached', async () => {
            const component = doc.createElement('div');
            const shadow = component.attachShadow({ mode: 'open' });
            const container = doc.createElement('div');
            shadow.appendChild(container);

            const dm = new DOMManager(eventsHub, 'late-shadow', doc, container);

            // The deferred flush completes while the shadow host is still detached.
            dm.setDeferring(false);
            await vi.runAllTimersAsync();
            expect(dm.containerSize).toBeUndefined();

            // jsdom never fires a layout-driven ResizeObserver callback, so the attach-transition re-measure
            // is the only thing that can produce a size here.
            doc.body.append(component);
            Object.defineProperty(container, 'clientWidth', { value: 400, configurable: true });
            Object.defineProperty(container, 'clientHeight', { value: 250, configurable: true });
            vi.spyOn(doc.window, 'getComputedStyle').mockReturnValue(zeroPaddingComputedStyle());
            await vi.runAllTimersAsync();

            expect(dm.containerSize).toMatchObject({ width: 400, height: 250 });
        });

        describe('when the container is detached, its chart replaced and the container then attached', () => {
            const wrappers = (container: HTMLElement) => container.querySelectorAll('.ag-charts-wrapper');

            // Drives attachment through the deferred flush, as the other late-attach tests do.
            it('does not re-append a detached manager element when the flush runs', () => {
                const container = doc.createElement('div');
                const dm = new DOMManager(eventsHub, 'replaced-flush', doc, container);
                expect(wrappers(container)).toHaveLength(1);

                dm.detachFromContainer();
                expect(wrappers(container)).toHaveLength(0);

                doc.body.append(container);
                dm.setDeferring(false);
                vi.runAllTimers();

                expect(wrappers(container)).toHaveLength(0);
            });

            // Drives attachment through the attach MutationObserver alone (jsdom has no IntersectionObserver),
            // with no flush scheduled.
            it('does not re-append a detached manager element when the attach observer fires', async () => {
                const container = doc.createElement('div');
                const dm = new DOMManager(eventsHub, 'replaced-observer', doc, container);
                const refresh = vi.spyOn(getManagerSizeMonitor(dm), 'refresh');

                dm.detachFromContainer();
                doc.body.append(container);
                await vi.runAllTimersAsync();

                // The attach transition ran (it re-measures the container) and still left the element out.
                expect(refresh).toHaveBeenCalledWith(container);
                expect(wrappers(container)).toHaveLength(0);
            });

            it('ends up with exactly one wrapper once the replacement manager is attached and the old one destroyed', async () => {
                const container = doc.createElement('div');
                const oldDm = new DOMManager(eventsHub, 'replaced-old', doc, container);

                oldDm.detachFromContainer();
                const newDm = new DOMManager(eventsHub, 'replaced-new', doc, container);
                doc.body.append(container);

                oldDm.setDeferring(false);
                newDm.setDeferring(false);
                await vi.runAllTimersAsync();
                expect(wrappers(container)).toHaveLength(1);

                oldDm.destroy();
                await vi.runAllTimersAsync();
                expect(wrappers(container)).toHaveLength(1);
                expect(newDm.getParent('canvas').closest('.ag-charts-wrapper')).toBe(wrappers(container)[0]);
            });
        });

        it('registers the shadow-path CSS-variable watcher when a detached container is attached into a shadow root', () => {
            const component = doc.createElement('div');
            const container = doc.createElement('div');
            const dm = new DOMManager(eventsHub, 'late-watchers', doc, container);

            dm.updateCSSVariableWatchers({ 'var(--my-color)': 'red' });
            expect(container.querySelector('style[data-variable-name="--my-color"]')).not.toBeNull();

            doc.body.append(component);
            const shadow = component.attachShadow({ mode: 'open' });
            shadow.appendChild(container);
            dm.setDeferring(false);
            vi.runAllTimers();

            expect(shadowWatchers(shadow)).toHaveLength(1);
        });

        it('does not watch a variable deferred while detached, and watches it once resolved after attach', () => {
            const component = doc.createElement('div');
            const container = doc.createElement('div');
            const dm = new DOMManager(eventsHub, 'late-deferred-watchers', doc, container);

            // Watching it in the light DOM would register the variable, so it would resolve to transparent.
            dm.setDeferredCSSVariables(['var(--my-color)']);
            expect(container.querySelector('[data-variable-name]')).toBeNull();

            doc.body.append(component);
            const shadow = component.attachShadow({ mode: 'open' });
            shadow.appendChild(container);
            dm.setDeferring(false);
            vi.runAllTimers();
            expect(shadowWatchers(shadow)).toHaveLength(0);

            // The refresh re-resolves the options, which now find the variable.
            dm.updateCSSVariableWatchers({ 'var(--my-color)': 'red' });
            dm.setDeferredCSSVariables([]);

            expect(shadowWatchers(shadow)).toHaveLength(1);
            expect(countRefreshes(() => transitionEnd(shadowWatchers(shadow)[0]))).toBe(1);
        });

        describe('requests a single refresh when a detached container is attached', () => {
            const attach = (dm: DOMManager, parent: Node, container: HTMLElement) => {
                parent.appendChild(container);
                dm.setDeferring(false);
                vi.runAllTimers();
            };

            it('after the chart moved into a shadow root with several variables watched', () => {
                const component = doc.createElement('div');
                const container = doc.createElement('div');
                const dm = new DOMManager(eventsHub, 'late-refresh-shadow', doc, container);
                dm.updateCSSVariableWatchers({ 'var(--my-color)': 'red', 'var(--other-color)': 'blue' });
                doc.body.append(component);

                expect(countRefreshes(() => attach(dm, component.attachShadow({ mode: 'open' }), container))).toBe(1);
            });

            it.each(['var(--my-color)', 'var(--my-color, green)'])(
                'after the chart moved into the light DOM with %s watched',
                (key) => {
                    const container = doc.createElement('div');
                    const dm = new DOMManager(eventsHub, 'late-refresh-light', doc, container);
                    dm.updateCSSVariableWatchers({ [key]: 'red' });

                    expect(countRefreshes(() => attach(dm, doc.body, container))).toBe(1);
                }
            );

            it('after the chart moved into a shadow root with a fallback variable watched, which it then watches', () => {
                const component = doc.createElement('div');
                const container = doc.createElement('div');
                const dm = new DOMManager(eventsHub, 'late-refresh-shadow-fallback', doc, container);
                dm.updateCSSVariableWatchers({ 'var(--my-color, green)': 'green' });
                doc.body.append(component);
                const shadow = component.attachShadow({ mode: 'open' });

                expect(countRefreshes(() => attach(dm, shadow, container))).toBe(1);
                expect(shadowWatchers(shadow, '--my-color, green')).toHaveLength(1);
            });

            it('for a variable that could not be resolved while detached', () => {
                const container = doc.createElement('div');
                const dm = new DOMManager(eventsHub, 'late-refresh-deferred', doc, container);
                dm.setDeferredCSSVariables(['var(--my-color)']);

                expect(countRefreshes(() => attach(dm, doc.body, container))).toBe(1);
            });

            it('for a variable deferred while detached, after a pass that processed no CSS variables', () => {
                const container = doc.createElement('div');
                const dm = new DOMManager(eventsHub, 'late-refresh-fast-path', doc, container);
                dm.setDeferredCSSVariables(['var(--my-color)']);
                // A fast-path update while still detached passes none.
                dm.setDeferredCSSVariables();

                expect(countRefreshes(() => attach(dm, doc.body, container))).toBe(1);
            });

            it('not for a variable that a later pass resolved while detached', () => {
                const container = doc.createElement('div');
                const dm = new DOMManager(eventsHub, 'late-refresh-resolved', doc, container);
                dm.setDeferredCSSVariables(['var(--my-color)']);
                dm.setDeferredCSSVariables([]);

                expect(countRefreshes(() => attach(dm, doc.body, container))).toBe(0);
            });

            it('only when a variable is watched', () => {
                const container = doc.createElement('div');
                const dm = new DOMManager(eventsHub, 'late-refresh-none', doc, container);

                expect(countRefreshes(() => attach(dm, doc.body, container))).toBe(0);
            });

            it('and not again for a later move', () => {
                const container = doc.createElement('div');
                const dm = new DOMManager(eventsHub, 'late-refresh-once', doc, container);
                dm.updateCSSVariableWatchers({ 'var(--my-color)': 'red' });
                attach(dm, doc.body, container);
                container.remove();

                expect(countRefreshes(() => attach(dm, doc.body, container))).toBe(0);
            });
        });

        it('should keep styles inside the shadow root when attached to a shadow DOM', () => {
            const component = doc.createElement('div');
            const container = doc.createElement('div');
            doc.body.append(component);
            const shadow = component.attachShadow({ mode: 'open' });

            const dm = new DOMManager(eventsHub, 'late-416d', doc, container);
            dm.addStyles('late-test', '.test { width: 100% }');

            shadow.appendChild(container);
            dm.setDeferring(false);
            vi.runAllTimers();

            expect(shadow.querySelector('style[data-ag-charts="late-test"]')).not.toBeNull();
            expect(shadow.querySelector('style[data-ag-charts="ag-charts-community"]')).not.toBeNull();
            expect(doc.head.querySelector('style[data-ag-charts="late-test"]')).toBeNull();
            expect(doc.head.querySelector('style[data-ag-charts="ag-charts-community"]')).toBeNull();
        });
    });

    describe('when styles are placed for a detached container', () => {
        beforeEach(() => vi.useFakeTimers());
        afterEach(() => {
            vi.useRealTimers();
            vi.restoreAllMocks();
        });

        // Counts style elements inserted into the subtree, including those inside an inserted wrapper.
        const trackInsertedStyles = (root: Node) => {
            const observer = new MutationObserver(() => {});
            observer.observe(root, { childList: true, subtree: true });
            let total = 0;
            return () => {
                for (const record of observer.takeRecords()) {
                    for (const node of Array.from(record.addedNodes)) {
                        if (node instanceof Element) {
                            total +=
                                Number(node.matches(STYLE_SELECTOR)) + node.querySelectorAll(STYLE_SELECTOR).length;
                        }
                    }
                }
                return total;
            };
        };

        // jsdom has no ResizeObserver, so capture the callback the size monitor registers.
        const captureResizeCallback = () => {
            expect(doc.isReady(), 'size monitor observes immediately').toBe(true);
            let callback: ResizeObserverCallback | undefined;
            const observer: ResizeObserver = { observe() {}, unobserve() {}, disconnect() {} };
            vi.spyOn(doc, 'createResizeObserver').mockImplementation((cb) => {
                callback = cb;
                return observer;
            });
            return (target: HTMLElement) => {
                expect(callback, 'ResizeObserver callback').toBeDefined();
                const entry = { target, contentRect: { width: 200, height: 30 } };
                callback!([entry as unknown as ResizeObserverEntry], observer);
            };
        };

        const createMinimal = (container: HTMLElement) => {
            const dm = new DOMManager(eventsHub, 'detached-styles', doc, container, undefined, undefined, 'minimal');
            dm.addStyles('ag-charts-enterprise', '.test { width: 100% }');
            return dm;
        };

        it('inserts no style copy for a detached minimal chart, and places the styles in the head once sized', () => {
            const fireResize = captureResizeCallback();
            const container = doc.createElement('div');
            const inserted = trackInsertedStyles(container);
            const visibility = () => dm.getParent('canvas-center').style.visibility;

            const dm = createMinimal(container);
            expect(inserted()).toBe(0);
            expect(chartStyleCount(container)).toBe(0);

            // Attached but not yet sized, as in a hidden cell: unstyled, so it must stay hidden.
            doc.body.append(container);
            expect(chartStyleCount(doc.head)).toBe(0);
            expect(visibility()).toBe('hidden');

            fireResize(container);

            expect(dm.containerSize).toMatchObject({ width: 200, height: 30 });
            expect(visibility()).toBe('');
            expect(idsIn(doc.head)).toEqual(STYLE_IDS);
            expect(inserted()).toBe(0);
            expect(chartStyleCount(container)).toBe(0);
            dm.destroy();
            container.remove();
        });

        it('inserts no style copy when a minimal chart moves into a detached container that is then attached', () => {
            const fireResize = captureResizeCallback();
            const container = doc.createElement('div');
            doc.body.append(container);
            const dm = createMinimal(container);
            expect(idsIn(doc.head)).toEqual(STYLE_IDS);

            const cell = doc.createElement('div');
            const inserted = trackInsertedStyles(cell);
            dm.setContainer(cell);
            expect(inserted()).toBe(0);
            expect(chartStyleCount(cell)).toBe(0);

            doc.body.append(cell);
            fireResize(cell);

            expect(dm.containerSize).toMatchObject({ width: 200, height: 30 });
            expect(inserted()).toBe(0);
            expect(chartStyleCount(cell)).toBe(0);
            expect(idsIn(doc.head)).toEqual(STYLE_IDS);
            dm.destroy();
            container.remove();
            cell.remove();
        });

        it('places the styles in the shadow root when a detached minimal chart is attached into one', () => {
            const fireResize = captureResizeCallback();
            const container = doc.createElement('div');
            const dm = createMinimal(container);

            const component = doc.createElement('div');
            doc.body.append(component);
            const shadow = component.attachShadow({ mode: 'open' });
            shadow.append(container);
            expect(chartStyleCount(shadow)).toBe(0);

            fireResize(container);

            expect(dm.containerSize).toMatchObject({ width: 200, height: 30 });
            expect(idsIn(shadow)).toEqual(STYLE_IDS);
            expect(chartStyleCount(doc.head)).toBe(0);
            dm.destroy();
            component.remove();
        });

        describe('for a normal-mode chart created detached', () => {
            const create = () => {
                const container = doc.createElement('div');
                const dm = new DOMManager(eventsHub, 'detached-normal', doc, container);
                expect(idsIn(container)).toEqual(['ag-charts-community']);
                return { container, dm };
            };

            it.each([
                {
                    name: 'drops the in-tree copy when moved into an attached light-DOM container',
                    mount: () => {
                        const target = doc.createElement('div');
                        doc.body.append(target);
                        return { target, root: target, host: target };
                    },
                    inTree: [],
                    inHead: ['ag-charts-community'],
                },
                {
                    name: 'drops the in-tree copy for one on the shadow root when moved into a container inside one',
                    mount: () => {
                        const { component, shadow, container } = buildShadowTree();
                        return { target: container, root: shadow, host: component };
                    },
                    inTree: ['ag-charts-community'],
                    inHead: [],
                },
            ])('$name', ({ mount, inTree, inHead }) => {
                const { dm } = create();
                const { target, root, host } = mount();

                dm.setContainer(target);
                dm.updateContainer();

                expect(idsIn(root)).toEqual(inTree);
                expect(chartStyleCount(target)).toBe(0);
                expect(idsIn(doc.head)).toEqual(inHead);
                dm.destroy();
                host.remove();
            });
        });
    });

    describe('getBoundingClientRect() caching', () => {
        it('should return the same object reference on repeated calls', () => {
            const container = doc.createElement('div');
            doc.body.append(container);
            const dm = new DOMManager(eventsHub, undefined, doc, container);

            const rect1 = dm.getBoundingClientRect();
            const rect2 = dm.getBoundingClientRect();
            expect(rect1).toBe(rect2);
        });

        it('should not call element getBoundingClientRect on cache hit', () => {
            const container = doc.createElement('div');
            doc.body.append(container);
            const dm = new DOMManager(eventsHub, undefined, doc, container);

            const canvasEl = dm.getParent('canvas');
            const spy = vi.spyOn(canvasEl, 'getBoundingClientRect');

            // First call populates cache
            dm.getBoundingClientRect();
            const callCount = spy.mock.calls.length;

            // Second call should be a cache hit
            dm.getBoundingClientRect();
            expect(spy.mock.calls.length).toBe(callCount);
        });

        it('should invalidate cache after scroll event', () => {
            const container = doc.createElement('div');
            doc.body.append(container);
            const dm = new DOMManager(eventsHub, undefined, doc, container);

            const rect1 = dm.getBoundingClientRect();
            doc.window.dispatchEvent(new Event('scroll'));
            const rect2 = dm.getBoundingClientRect();

            expect(rect1).not.toBe(rect2);
        });

        it('should invalidate cache after resize event', () => {
            const container = doc.createElement('div');
            doc.body.append(container);
            const dm = new DOMManager(eventsHub, undefined, doc, container);

            const rect1 = dm.getBoundingClientRect();
            doc.window.dispatchEvent(new Event('resize'));
            const rect2 = dm.getBoundingClientRect();

            expect(rect1).not.toBe(rect2);
        });

        it('should only make one real getBoundingClientRect call after invalidation', () => {
            const container = doc.createElement('div');
            doc.body.append(container);
            const dm = new DOMManager(eventsHub, undefined, doc, container);

            const canvasEl = dm.getParent('canvas');
            // Populate cache first
            dm.getBoundingClientRect();

            const spy = vi.spyOn(canvasEl, 'getBoundingClientRect');

            // Invalidate
            doc.window.dispatchEvent(new Event('scroll'));

            // Two calls after invalidation
            dm.getBoundingClientRect();
            dm.getBoundingClientRect();

            // Only one real call (re-populates cache, then cache hits)
            expect(spy).toHaveBeenCalledTimes(1);
        });

        it('should re-measure the cached rect on pointer re-entry after a container move', () => {
            const container = doc.createElement('div');
            doc.body.append(container);
            const dm = new DOMManager(eventsHub, undefined, doc, container);

            const canvasEl = dm.getParent('canvas');
            const chartEl = canvasEl.closest('.ag-charts-wrapper') as HTMLElement;
            expect(chartEl).not.toBeNull();

            const rectAt = (left: number, top: number) =>
                ({ ...new DOMRect(0, 0, 0, 0).toJSON(), left, top }) as DOMRect;
            const spy = vi.spyOn(canvasEl, 'getBoundingClientRect').mockReturnValue(rectAt(0, 0));

            // Populate the cache at the original position.
            expect(dm.getBoundingClientRect().left).toBe(0);

            // Container moved within the page: no scroll/resize/fullscreenchange fires, so the cache
            // stays stale at the pre-move position.
            spy.mockReturnValue(rectAt(200, 150));
            expect(dm.getBoundingClientRect().left).toBe(0);

            // The pointer must leave and re-enter the chart to hover it again; that re-entry
            // invalidates the cache so the next positioning read re-measures the moved rect.
            chartEl.dispatchEvent(new Event('pointerenter'));

            const rect = dm.getBoundingClientRect();
            expect(rect.left).toBe(200);
            expect(rect.top).toBe(150);
        });
    });

    describe('getOverlayClientRect() scrollable container', () => {
        const proto = HTMLElement.prototype;
        const originalDescriptor = Object.getOwnPropertyDescriptor(proto, 'togglePopover');

        function stubTogglePopover(this: void) {
            return true;
        }

        const setPopoverSupported = (popoverApiAvailable: boolean) => {
            if (popoverApiAvailable) {
                Object.defineProperty(proto, 'togglePopover', { value: stubTogglePopover, configurable: true });
            } else {
                delete (proto as Partial<HTMLElement>).togglePopover;
            }
        };

        afterEach(() => {
            if (originalDescriptor == null) {
                delete (proto as Partial<HTMLElement>).togglePopover;
            } else {
                Object.defineProperty(proto, 'togglePopover', originalDescriptor);
            }
        });

        // Distinct from the jsdom viewport (innerWidth/innerHeight) so the two outcomes
        // are distinguishable.
        const scrollableRect = {
            x: 10,
            y: 20,
            width: 100,
            height: 50,
            top: 20,
            left: 10,
            right: 110,
            bottom: 70,
        } as DOMRect;

        it('returns the viewport rect (not the scrollable ancestor) when popover is supported', () => {
            setPopoverSupported(true);
            const container = buildScrollableContainer(scrollableRect);
            const dm = new DOMManager(eventsHub, undefined, doc, container);

            const rect = dm.getOverlayClientRect();
            expect(rect.left).toBe(0);
            expect(rect.top).toBe(0);
            expect(rect.width).toBe(doc.innerWidth);
            expect(rect.height).toBe(doc.innerHeight);
        });

        it('returns the scrollable ancestor rect when popover is not supported', () => {
            setPopoverSupported(false);
            const container = buildScrollableContainer(scrollableRect);
            const dm = new DOMManager(eventsHub, undefined, doc, container);

            const rect = dm.getOverlayClientRect();
            expect(rect.left).toBe(scrollableRect.left);
            expect(rect.top).toBe(scrollableRect.top);
            expect(rect.width).toBe(scrollableRect.width);
            expect(rect.height).toBe(scrollableRect.height);
        });

        it('returns the viewport rect with no scrollable ancestor regardless of popover support', () => {
            const container = doc.createElement('div');
            doc.body.append(container);

            for (const supported of [true, false]) {
                setPopoverSupported(supported);
                const dm = new DOMManager(eventsHub, undefined, doc, container);

                const rect = dm.getOverlayClientRect();
                expect(rect.left).toBe(0);
                expect(rect.top).toBe(0);
                expect(rect.width).toBe(doc.innerWidth);
                expect(rect.height).toBe(doc.innerHeight);
            }
        });

        describe('inside a shadow root', () => {
            // Within the jsdom viewport so the window intersection leaves it unchanged.
            const shadowRect = {
                x: 30,
                y: 40,
                width: 200,
                height: 100,
                top: 40,
                left: 30,
                right: 230,
                bottom: 140,
            } as DOMRect;

            const expectRect = (rect: DOMRect, expected: DOMRect) => {
                expect(rect.left).toBe(expected.left);
                expect(rect.top).toBe(expected.top);
                expect(rect.width).toBe(expected.width);
                expect(rect.height).toBe(expected.height);
            };

            it('uses the rect of the element directly inside the shadow root when there is no scrollable ancestor', () => {
                setPopoverSupported(false);
                const { outer, inner, container } = buildShadowTree();
                vi.spyOn(outer, 'getBoundingClientRect').mockReturnValue(shadowRect);
                // Nested elements and the host must not be used.
                vi.spyOn(inner, 'getBoundingClientRect').mockReturnValue(scrollableRect);
                vi.spyOn(container, 'getBoundingClientRect').mockReturnValue(scrollableRect);
                const dm = new DOMManager(eventsHub, undefined, doc, container);

                expectRect(dm.getOverlayClientRect(), shadowRect);
            });

            it('uses the container itself when it is the element directly inside the shadow root', () => {
                setPopoverSupported(false);
                const component = doc.createElement('div');
                doc.body.append(component);
                const container = doc.createElement('div');
                component.attachShadow({ mode: 'open' }).append(container);
                vi.spyOn(container, 'getBoundingClientRect').mockReturnValue(shadowRect);
                const dm = new DOMManager(eventsHub, undefined, doc, container);

                expectRect(dm.getOverlayClientRect(), shadowRect);
            });

            it('clips the shadow root element rect to the window', () => {
                setPopoverSupported(false);
                const { outer, container } = buildShadowTree();
                const overhang = { ...shadowRect, left: -50, x: -50, right: 150, width: 200 } as DOMRect;
                vi.spyOn(outer, 'getBoundingClientRect').mockReturnValue(overhang);
                const dm = new DOMManager(eventsHub, undefined, doc, container);

                const rect = dm.getOverlayClientRect();
                expect(rect.left).toBe(0);
                expect(rect.right).toBe(150);
            });

            it('prefers a scrollable ancestor inside the shadow root when popover is not supported', () => {
                setPopoverSupported(false);
                const { outer, inner, container } = buildShadowTree();
                vi.spyOn(outer, 'getBoundingClientRect').mockReturnValue(shadowRect);
                stubScrollableOverflow(inner);
                vi.spyOn(inner, 'getBoundingClientRect').mockReturnValue(scrollableRect);
                const dm = new DOMManager(eventsHub, undefined, doc, container);

                expectRect(dm.getOverlayClientRect(), scrollableRect);
            });

            it('treats the shadow root fullscreen element as the container when popover is not supported', () => {
                setPopoverSupported(false);
                const { shadow, outer, inner, container } = buildShadowTree();
                vi.spyOn(outer, 'getBoundingClientRect').mockReturnValue(shadowRect);
                vi.spyOn(inner, 'getBoundingClientRect').mockReturnValue(scrollableRect);
                Object.defineProperty(shadow, 'fullscreenElement', { value: inner, configurable: true });
                const dm = new DOMManager(eventsHub, undefined, doc, container);

                expectRect(dm.getOverlayClientRect(), scrollableRect);
            });
        });
    });

    describe('getVisibleChartRect()', () => {
        // Canvas spans x:0..200, y:0..200; scrollable window only reveals x:50..150, y:60..120.
        const canvasRect = {
            x: 0,
            y: 0,
            width: 200,
            height: 200,
            top: 0,
            left: 0,
            right: 200,
            bottom: 200,
        } as DOMRect;
        const scrollableRect = {
            x: 50,
            y: 60,
            width: 100,
            height: 60,
            top: 60,
            left: 50,
            right: 150,
            bottom: 120,
        } as DOMRect;

        it('returns null when the chart has no scrollable ancestor', () => {
            const container = doc.createElement('div');
            doc.body.append(container);
            const dm = new DOMManager(eventsHub, undefined, doc, container);

            expect(dm.getVisibleChartRect()).toBeNull();
        });

        it('returns the canvas rect clipped to the scrollable ancestor', () => {
            const container = buildScrollableContainer(scrollableRect);
            const dm = new DOMManager(eventsHub, undefined, doc, container);
            vi.spyOn(dm.getParent('canvas'), 'getBoundingClientRect').mockReturnValue(canvasRect);

            const rect = dm.getVisibleChartRect();
            expect(rect).not.toBeNull();
            expect(rect!.left).toBe(scrollableRect.left);
            expect(rect!.top).toBe(scrollableRect.top);
            expect(rect!.right).toBe(scrollableRect.right);
            expect(rect!.bottom).toBe(scrollableRect.bottom);
        });

        describe('inside a shadow root', () => {
            it('returns the canvas rect clipped to a scrollable ancestor inside the shadow root', () => {
                const { inner, container } = buildShadowTree();
                stubScrollableOverflow(inner);
                vi.spyOn(inner, 'getBoundingClientRect').mockReturnValue(scrollableRect);
                const dm = new DOMManager(eventsHub, undefined, doc, container);
                vi.spyOn(dm.getParent('canvas'), 'getBoundingClientRect').mockReturnValue(canvasRect);

                const rect = dm.getVisibleChartRect();
                expect(rect).not.toBeNull();
                expect(rect!.left).toBe(scrollableRect.left);
                expect(rect!.top).toBe(scrollableRect.top);
                expect(rect!.right).toBe(scrollableRect.right);
                expect(rect!.bottom).toBe(scrollableRect.bottom);
            });

            it('returns null when nothing inside the shadow root is scrollable', () => {
                const { container } = buildShadowTree();
                const dm = new DOMManager(eventsHub, undefined, doc, container);

                expect(dm.getVisibleChartRect()).toBeNull();
            });

            it('treats the fullscreen element of the shadow root as the container', () => {
                const { shadow, inner, container } = buildShadowTree();
                Object.defineProperty(shadow, 'fullscreenElement', { value: inner, configurable: true });
                vi.spyOn(inner, 'getBoundingClientRect').mockReturnValue(scrollableRect);
                const dm = new DOMManager(eventsHub, undefined, doc, container);
                vi.spyOn(dm.getParent('canvas'), 'getBoundingClientRect').mockReturnValue(canvasRect);

                const rect = dm.getVisibleChartRect();
                expect(rect).not.toBeNull();
                expect(rect!.left).toBe(scrollableRect.left);
                expect(rect!.top).toBe(scrollableRect.top);
                expect(rect!.right).toBe(scrollableRect.right);
                expect(rect!.bottom).toBe(scrollableRect.bottom);
            });
        });

        it('caches the result and re-computes after a scroll invalidation', () => {
            const container = buildScrollableContainer(scrollableRect);
            const dm = new DOMManager(eventsHub, undefined, doc, container);
            const canvasEl = dm.getParent('canvas');
            vi.spyOn(canvasEl, 'getBoundingClientRect').mockReturnValue(canvasRect);

            const rect1 = dm.getVisibleChartRect();
            const rect2 = dm.getVisibleChartRect();
            expect(rect1).toBe(rect2);

            doc.window.dispatchEvent(new Event('scroll'));
            const rect3 = dm.getVisibleChartRect();
            expect(rect3).not.toBe(rect1);
        });
    });

    describe('setContainer() moving between light DOM and shadow roots', () => {
        beforeEach(() => vi.useFakeTimers());
        afterEach(() => vi.useRealTimers());

        const STYLE_ID = 'move-test';
        const styleSelector = `style[data-ag-charts="${STYLE_ID}"]`;
        const cssVariables = { 'var(--my-color)': 'red' };

        const newLightContainer = () => {
            const container = doc.createElement('div');
            doc.body.append(container);
            return container;
        };

        it('moves the styles from the head into the shadow root when moving light DOM to shadow DOM', () => {
            const { shadow, container: shadowContainer } = buildShadowTree();
            const dm = new DOMManager(eventsHub, undefined, doc, newLightContainer());
            dm.addStyles(STYLE_ID, '.test { width: 100% }');
            expect(doc.head.querySelector(styleSelector)).not.toBeNull();
            expect(shadow.querySelector(styleSelector)).toBeNull();

            moveTo(dm, shadowContainer);

            expect(shadowContainer.contains(dm.getParent('canvas'))).toBe(true);
            expect(shadow.querySelector(styleSelector)).not.toBeNull();
            expect(shadow.querySelector('style[data-ag-charts="ag-charts-community"]')).not.toBeNull();
            // The head styles are shared with other charts on the page, so they stay.
            expect(doc.head.querySelector(styleSelector)).not.toBeNull();
        });

        it('moves the styles from the shadow root into the head when moving shadow DOM to light DOM', () => {
            const { shadow, container: shadowContainer } = buildShadowTree();
            const dm = new DOMManager(eventsHub, undefined, doc, shadowContainer);
            dm.addStyles(STYLE_ID, '.test { width: 100% }');
            expect(shadow.querySelector(styleSelector)).not.toBeNull();
            expect(doc.head.querySelector(styleSelector)).toBeNull();

            const lightContainer = newLightContainer();
            moveTo(dm, lightContainer);

            expect(lightContainer.contains(dm.getParent('canvas'))).toBe(true);
            expect(shadow.querySelector(styleSelector)).toBeNull();
            expect(shadow.querySelector('style[data-ag-charts]')).toBeNull();
            // The wrapper moves with its styles element, so stale shadow styles must not travel with it.
            expect(lightContainer.querySelector('style[data-ag-charts]')).toBeNull();
            expect(doc.head.querySelector(styleSelector)).not.toBeNull();
            expect(doc.head.querySelector('style[data-ag-charts="ag-charts-community"]')).not.toBeNull();
        });

        it('moves the styles to the new shadow root and leaves none in the old one when moving between shadow roots', () => {
            const { shadow: shadowA, container: containerA } = buildShadowTree();
            const { shadow: shadowB, container: containerB } = buildShadowTree();
            const dm = new DOMManager(eventsHub, undefined, doc, containerA);
            dm.addStyles(STYLE_ID, '.test { width: 100% }');
            const staleStyle = shadowA.querySelector(styleSelector);
            expect(staleStyle).not.toBeNull();

            moveTo(dm, containerB);

            expect(shadowA.querySelector('style[data-ag-charts]')).toBeNull();
            expect(shadowB.querySelector(styleSelector)).not.toBeNull();
            expect(shadowB.querySelector('style[data-ag-charts="ag-charts-community"]')).not.toBeNull();
            expect(doc.head.querySelector('style[data-ag-charts]')).toBeNull();
            expect(shadowB.querySelectorAll(styleSelector)).toHaveLength(1);
            expect(shadowB.querySelector(styleSelector)).not.toBe(staleStyle);
            expect(containerB.querySelector('style[data-ag-charts]')).toBeNull();
        });

        it('applies a deferred move through setContainer() and the flush', async () => {
            const { shadow, container: shadowContainer } = buildShadowTree();
            const dm = new DOMManager(eventsHub, undefined, doc, newLightContainer());
            dm.addStyles(STYLE_ID, '.test { width: 100% }');

            dm.setContainer(shadowContainer);
            // Not applied until the flush.
            expect(shadowContainer.contains(dm.getParent('canvas'))).toBe(false);

            dm.setDeferring(false);
            await vi.runAllTimersAsync();

            expect(shadowContainer.contains(dm.getParent('canvas'))).toBe(true);
            expect(shadow.querySelector(styleSelector)).not.toBeNull();
        });

        it('registers the CSS-variable watchers again on the new shadow root when moving between shadow roots', () => {
            const { shadow: shadowA, container: containerA } = buildShadowTree();
            const { shadow: shadowB, container: containerB } = buildShadowTree();
            const dm = new DOMManager(eventsHub, undefined, doc, containerA);
            dm.updateCSSVariableWatchers(cssVariables);
            expect(shadowWatchers(shadowA)).toHaveLength(1);
            expect(shadowWatchers(shadowB)).toHaveLength(0);

            moveTo(dm, containerB);
            dm.updateCSSVariableWatchers(cssVariables);

            expect(shadowWatchers(shadowB)).toHaveLength(1);
        });

        it('does not register duplicate CSS-variable watchers when moving within the same shadow root', () => {
            const { shadow, container: firstContainer } = buildShadowTree();
            const secondContainer = doc.createElement('div');
            shadow.append(secondContainer);
            const dm = new DOMManager(eventsHub, undefined, doc, firstContainer);
            dm.updateCSSVariableWatchers(cssVariables);

            moveTo(dm, secondContainer);
            dm.updateCSSVariableWatchers(cssVariables);

            expect(shadowWatchers(shadow)).toHaveLength(1);
        });

        it('registers the CSS-variable watchers on the shadow root when moving light DOM to shadow DOM', () => {
            const lightContainer = newLightContainer();
            const { shadow, container: shadowContainer } = buildShadowTree();
            const dm = new DOMManager(eventsHub, undefined, doc, lightContainer);
            dm.updateCSSVariableWatchers(cssVariables);
            expect(lightContainer.querySelector('style[data-variable-name="--my-color"]')).not.toBeNull();

            moveTo(dm, shadowContainer);
            dm.updateCSSVariableWatchers(cssVariables);

            expect(shadowWatchers(shadow)).toHaveLength(1);
        });

        it('does not leave shadow-path CSS-variable watchers behind when moving out of and back into a shadow root', () => {
            const { shadow, container: shadowContainer } = buildShadowTree();
            const dm = new DOMManager(eventsHub, undefined, doc, shadowContainer);
            dm.updateCSSVariableWatchers(cssVariables);
            expect(shadowWatchers(shadow)).toHaveLength(1);

            moveTo(dm, newLightContainer());
            moveTo(dm, shadowContainer);
            dm.updateCSSVariableWatchers(cssVariables);

            expect(shadowWatchers(shadow)).toHaveLength(1);
            expect(shadow.querySelectorAll('[data-variable-name]')).toHaveLength(1);
            expect(countRefreshes(() => transitionEnd(shadowWatchers(shadow)[0]))).toBe(1);
        });

        it('does not leave light-DOM CSS-variable watchers behind when moving into a shadow root', () => {
            const lightContainer = newLightContainer();
            const { shadow, container: shadowContainer } = buildShadowTree();
            const dm = new DOMManager(eventsHub, undefined, doc, lightContainer);
            dm.updateCSSVariableWatchers(cssVariables);

            moveTo(dm, shadowContainer);
            dm.updateCSSVariableWatchers(cssVariables);

            // The light-DOM `<style>` and sensor travel with the chart, so they must be dropped, not just hidden.
            expect(shadow.querySelectorAll('[data-variable-name]')).toHaveLength(1);
            expect(dm.getParent('style-sensors').children).toHaveLength(1);
            expect(countRefreshes(() => transitionEnd(dm.getParent('style-sensors').children[0]))).toBe(1);
        });

        it('keeps a single CSS-variable watcher through a round trip from the light DOM to a shadow root and back', () => {
            const lightContainer = newLightContainer();
            const { shadow, container: shadowContainer } = buildShadowTree();
            const dm = new DOMManager(eventsHub, undefined, doc, lightContainer);
            dm.updateCSSVariableWatchers(cssVariables);

            moveTo(dm, shadowContainer);
            moveTo(dm, lightContainer);
            dm.updateCSSVariableWatchers(cssVariables);

            expect(shadow.querySelectorAll('[data-variable-name]')).toHaveLength(0);
            expect(lightContainer.querySelectorAll('[data-variable-name]')).toHaveLength(1);
            expect(dm.getParent('style-sensors').children).toHaveLength(1);
        });

        it('removes the shadow-path CSS-variable watchers when moving to the light DOM', () => {
            const { container: shadowContainer } = buildShadowTree();
            const lightContainer = newLightContainer();
            const dm = new DOMManager(eventsHub, undefined, doc, shadowContainer);
            dm.updateCSSVariableWatchers(cssVariables);

            moveTo(dm, lightContainer);

            expect(lightContainer.querySelectorAll('div[data-variable-name]')).toHaveLength(0);
            expect(lightContainer.querySelector('style[data-variable-name="--my-color"]')).not.toBeNull();
        });
    });

    describe('when several charts share a shadow root', () => {
        beforeEach(() => vi.useFakeTimers());
        afterEach(() => {
            vi.useRealTimers();
            vi.restoreAllMocks();
        });

        const createChart = (container: HTMLElement, mode: 'normal' | 'minimal' = 'normal') => {
            const dm = new DOMManager(eventsHub, undefined, doc, container, undefined, undefined, mode);
            dm.addStyles('ag-charts-enterprise', '.test { width: 100% }');
            return dm;
        };

        const setup = (count = 3) => {
            const { component, shadow, outer } = buildShadowTree();
            const containers = Array.from({ length: count }, () => outer.appendChild(doc.createElement('div')));
            return { component, shadow, outer, charts: containers.map((c) => createChart(c)) };
        };

        it.each([
            { name: 'normal-mode charts', mode: 'normal' as const, createDetached: false },
            { name: 'minimal-mode charts', mode: 'minimal' as const, createDetached: false },
            {
                name: 'minimal-mode charts created detached and placed once sized',
                mode: 'minimal' as const,
                createDetached: true,
            },
        ])('holds one copy per stylesheet in the shadow root for $name', ({ mode, createDetached }) => {
            const deliverSize = captureSizeCallbacks();
            const { component, shadow, outer } = buildShadowTree();
            const containers = Array.from({ length: 3 }, () => doc.createElement('div'));
            if (!createDetached) outer.append(...containers);
            const charts = containers.map((c) => createChart(c, mode));
            if (createDetached) {
                outer.append(...containers);
                deliverSize({ width: 200, height: 30 });
            }

            expect(copyCounts(shadow)).toEqual([1, 1]);
            expect(copyCounts(outer)).toEqual([0, 0]);
            expect(copyCounts(doc.head)).toEqual([0, 0]);

            for (const dm of charts) dm.destroy();
            component.remove();
        });

        it.each([
            { name: 'destroyed', leave: (dm: DOMManager) => dm.destroy(), newRoot: () => undefined },
            {
                name: 'moved to the light DOM',
                leave: (dm: DOMManager, target: HTMLElement) => moveTo(dm, target),
                newRoot: () => {
                    const target = doc.body.appendChild(doc.createElement('div'));
                    return { target, root: doc.head, expected: [1, 1] };
                },
            },
            {
                name: 'moved to another shadow root',
                leave: (dm: DOMManager, target: HTMLElement) => moveTo(dm, target),
                newRoot: () => {
                    const { shadow, container } = buildShadowTree();
                    return { target: container, root: shadow, expected: [1, 1] };
                },
            },
            {
                name: 'moved to a detached container',
                leave: (dm: DOMManager, target: HTMLElement) => moveTo(dm, target),
                newRoot: () => {
                    // Each chart in a detached container holds its own copy until attached.
                    const target = doc.createElement('div');
                    return { target, root: target, expected: [3, 3] };
                },
            },
        ])('keeps the copy until the last chart is $name', ({ leave, newRoot }) => {
            const { component, shadow, charts } = setup();
            const [last, ...others] = charts;
            const destination = newRoot();

            for (const dm of others) leave(dm, destination?.target ?? doc.body);
            expect(copyCounts(shadow)).toEqual([1, 1]);

            leave(last, destination?.target ?? doc.body);
            expect(copyCounts(shadow)).toEqual([0, 0]);
            if (destination) {
                expect(copyCounts(destination.root)).toEqual(destination.expected);
            }

            for (const dm of charts) dm.destroy();
            component.remove();
        });

        it('keeps the same copy when a chart moves within the shadow root', () => {
            const { component, shadow, outer, charts } = setup(1);
            const copy = shadow.querySelector(idSelector('ag-charts-community'));

            moveTo(charts[0], outer.appendChild(doc.createElement('div')));

            expect(shadow.querySelector(idSelector('ag-charts-community'))).toBe(copy);
            expect(copy?.parentNode).toBe(shadow);
            charts[0].destroy();
            component.remove();
        });

        it('removes a stylesheet only once every chart has removed it', () => {
            const { component, shadow, charts } = setup(2);

            charts[0].removeStyles('ag-charts-enterprise');
            expect(copyCounts(shadow)).toEqual([1, 1]);

            charts[1].removeStyles('ag-charts-enterprise');
            expect(copyCounts(shadow)).toEqual([1, 0]);

            for (const dm of charts) dm.destroy();
            component.remove();
        });

        it('removes the copy on destroy however often the chart re-added the stylesheet', () => {
            const { component, shadow, charts } = setup(1);
            for (let i = 0; i < 5; i++) {
                charts[0].addStyles('ag-charts-enterprise', '.test { width: 100% }');
            }

            charts[0].destroy();

            expect(copyCounts(shadow)).toEqual([0, 0]);
            component.remove();
        });

        it('puts the copy back when something else removed it', () => {
            const { component, shadow, charts } = setup(1);
            shadow.querySelector(idSelector('ag-charts-enterprise'))?.remove();

            charts[0].addStyles('ag-charts-enterprise', '.test { width: 100% }');

            expect(copyCounts(shadow)).toEqual([1, 1]);
            charts[0].destroy();
            component.remove();
        });

        it('reuses a copy it did not create and leaves it in place', () => {
            const { component, shadow, outer } = buildShadowTree();
            const existing = doc.createElement('style');
            existing.setAttribute('data-ag-charts', 'ag-charts-enterprise');
            shadow.prepend(existing);
            const dm = createChart(outer.appendChild(doc.createElement('div')));

            expect(copyCounts(shadow)).toEqual([1, 1]);

            dm.destroy();
            expect(copyCounts(shadow)).toEqual([0, 1]);
            expect(existing.parentNode).toBe(shadow);
            component.remove();
        });

        it('puts a copy back when a reused copy it did not create is removed', () => {
            const { component, shadow, outer } = buildShadowTree();
            const existing = doc.createElement('style');
            existing.setAttribute('data-ag-charts', 'ag-charts-enterprise');
            shadow.prepend(existing);
            const dm = createChart(outer.appendChild(doc.createElement('div')));

            existing.remove();
            dm.addStyles('ag-charts-enterprise', '.test { width: 100% }');

            expect(copyCounts(shadow)).toEqual([1, 1]);
            dm.destroy();
            expect(copyCounts(shadow)).toEqual([0, 0]);
            component.remove();
        });
    });

    describe('deferred proxy flushing', () => {
        it('should create a proxy tracked for deferred flushing', () => {
            const container = doc.createElement('div');
            doc.body.append(container);
            const dm = new DOMManager(eventsHub, undefined, doc, container);

            const proxy = dm.addDeferredProxyChild('canvas-overlay', 'test-proxy');
            expect(proxy).toBeDefined();
        });

        it('should not apply buffered writes to DOM before flush', () => {
            const container = doc.createElement('div');
            doc.body.append(container);
            const dm = new DOMManager(eventsHub, undefined, doc, container);

            const proxy = dm.addDeferredProxyChild('canvas-overlay', 'test-proxy');
            dm.setDeferring(true); // simulate being inside performUpdate()
            proxy.setProperty('left', '10px');

            const childEl = dm.getParent('canvas-overlay').querySelector('div');
            expect(childEl!.style.getPropertyValue('left')).toBe('');
        });

        it('should apply buffered writes after setDeferring(false)', () => {
            vi.useFakeTimers();
            const container = doc.createElement('div');
            doc.body.append(container);
            const dm = new DOMManager(eventsHub, undefined, doc, container);

            const proxy = dm.addDeferredProxyChild('canvas-overlay', 'test-proxy');
            dm.setDeferring(true); // simulate being inside performUpdate()
            proxy.setProperty('left', '10px');

            dm.setDeferring(false);
            vi.runAllTimers();
            vi.useRealTimers();

            const childEl = dm.getParent('canvas-overlay').querySelector('div');
            expect(childEl!.style.getPropertyValue('left')).toBe('10px');
        });

        it('should remove proxy from deferredProxies map on removeChild', () => {
            const container = doc.createElement('div');
            doc.body.append(container);
            const dm = new DOMManager(eventsHub, undefined, doc, container);

            dm.addDeferredProxyChild('canvas-overlay', 'test-proxy');
            dm.removeChild('canvas-overlay', 'test-proxy');

            expect(hasDeferredProxy(dm, 'canvas-overlay', 'test-proxy')).toBe(false);
        });
    });

    describe('updateCursor() compare-before-write', () => {
        it('should set cursor style on first call', () => {
            const container = doc.createElement('div');
            doc.body.append(container);
            const dm = new DOMManager(eventsHub, undefined, doc, container);

            dm.updateCursor('test', 'pointer');
            expect(dm.getCursor()).toBe('pointer');
        });

        it('should skip DOM write when cursor is unchanged', () => {
            const container = doc.createElement('div');
            doc.body.append(container);
            const dm = new DOMManager(eventsHub, undefined, doc, container);

            dm.updateCursor('test', 'pointer');

            // Spy on the element style cursor setter after the first write
            const element = getManagerElement(dm);
            const descriptor = Object.getOwnPropertyDescriptor(CSSStyleDeclaration.prototype, 'cursor')!;
            const setter = vi.fn(descriptor.set!.bind(element.style));
            Object.defineProperty(element.style, 'cursor', {
                get: descriptor.get!.bind(element.style),
                set: setter,
                configurable: true,
            });

            dm.updateCursor('test', 'pointer');
            expect(setter).not.toHaveBeenCalled();

            // Restore
            Object.defineProperty(element.style, 'cursor', descriptor);
        });
    });

    describe('lockCursor()/unlockCursor() cursor-locked class', () => {
        const LOCKED_CLASS = 'ag-charts-wrapper--cursor-locked';

        const setupManager = () => {
            const container = doc.createElement('div');
            doc.body.append(container);
            const dm = new DOMManager(eventsHub, undefined, doc, container);
            return { dm, element: getManagerElement(dm) };
        };

        it('should toggle the cursor-locked class across a lock/unlock round-trip', () => {
            const { dm, element } = setupManager();

            dm.updateCursor('a', 'pointer');
            expect(element.classList.contains(LOCKED_CLASS)).toBe(false);

            dm.lockCursor('a', 'grabbing');
            expect(element.classList.contains(LOCKED_CLASS)).toBe(true);
            expect(dm.getCursor()).toBe('grabbing');

            dm.unlockCursor('a');
            expect(element.classList.contains(LOCKED_CLASS)).toBe(false);
            expect(dm.getCursor()).toBe('pointer');
        });

        it('should keep the cursor-locked class when a non-holder unlocks', () => {
            const { dm, element } = setupManager();

            dm.lockCursor('a', 'grabbing');
            expect(element.classList.contains(LOCKED_CLASS)).toBe(true);

            dm.unlockCursor('b');
            expect(element.classList.contains(LOCKED_CLASS)).toBe(true);
            expect(dm.getCursor()).toBe('grabbing');

            dm.unlockCursor('a');
            expect(element.classList.contains(LOCKED_CLASS)).toBe(false);
        });
    });

    describe('canvas-center sizing at fractional DPR', () => {
        const centerSize = (dm: DOMManager) => {
            const center = dm.getParent('canvas-center').style;
            return { width: center.width, height: center.height };
        };

        it('floors a fractional container size so the observed subtree matches the floored canvas size', () => {
            const container = doc.createElement('div');
            doc.body.append(container);
            const dm = new DOMManager(eventsHub, undefined, doc, container);

            // A fractional content-box arrives at fractional zoom (e.g. 110% → DPR 1.1).
            dm.containerSize = { width: 108.9, height: 99.9, pixelRatio: 1.1 };
            applyContainerSize(dm);

            // canvas-center must match the floored canvas size, else the observer ping-pongs by 1px.
            expect(centerSize(dm)).toEqual({ width: '108px', height: '99px' });
        });

        it('keeps canvas-center size stable across the float jitter ResizeObserver reports while dragging', () => {
            const container = doc.createElement('div');
            doc.body.append(container);
            const dm = new DOMManager(eventsHub, undefined, doc, container);

            // The observer reports sub-pixel values straddling an integer while dragging; the applied size must not oscillate.
            const heights: string[] = [];
            for (const reported of [99.9, 99.4, 99.7, 99.2, 99.8]) {
                dm.containerSize = { width: 200, height: reported, pixelRatio: 1.1 };
                applyContainerSize(dm);
                heights.push(dm.getParent('canvas-center').style.height);
            }

            expect(new Set(heights)).toEqual(new Set(['99px']));
        });
    });

    describe('setThemeParameters()', () => {
        // Consumers cache DOM measurements that the theme CSS variables feed into, so the event
        // must track the variable writes exactly: fired whenever they happen, silent otherwise.
        function setup() {
            const ownEventsHub: EventsHub = new EventEmitter();
            const container = doc.createElement('div');
            doc.body.append(container);
            const dm = new DOMManager(ownEventsHub, undefined, doc, container);
            const handler = vi.fn();
            ownEventsHub.on('theme:params-change', handler);
            return { dm, handler };
        }

        it('emits theme:params-change when the resolved parameters change', () => {
            const { dm, handler } = setup();

            dm.setThemeParameters({ chromeFontSize: 12 });
            dm.setThemeParameters({ chromeFontSize: 14 });

            expect(handler).toHaveBeenCalledTimes(2);
        });

        it('stays silent when called again with the same parameters', () => {
            const { dm, handler } = setup();
            const params = { chromeFontSize: 12 };

            dm.setThemeParameters(params);
            dm.setThemeParameters(params);

            expect(handler).toHaveBeenCalledTimes(1);
        });

        it('emits when a parameter is lazily added to the same object', () => {
            const { dm, handler } = setup();
            const params: { chromeFontSize?: number; chromeFontFamily?: string } = { chromeFontSize: 12 };

            dm.setThemeParameters(params);
            params.chromeFontFamily = 'Verdana';
            dm.setThemeParameters(params);

            expect(handler).toHaveBeenCalledTimes(2);
        });

        describe('button state borders', () => {
            const cssVar = (dm: DOMManager, name: string) =>
                getManagerElement(dm).style.getPropertyValue(`--ag-charts-button-${name}`);

            it('a state border set to true inherits the buttonBorder colour and width', () => {
                const { dm } = setup();

                dm.setThemeParameters({ buttonBorder: { color: 'black', width: 2 }, buttonHoverBorder: true });

                expect(cssVar(dm, 'hover-border-color')).toBe('var(--ag-charts-button-border-color)');
                expect(cssVar(dm, 'hover-border-width')).toBe('var(--ag-charts-button-border-width)');
            });

            it('a state border object applies its colour and width', () => {
                const { dm } = setup();

                dm.setThemeParameters({ buttonActiveBorder: { color: 'green', width: 6 } });

                expect(cssVar(dm, 'active-border-color')).toBe('green');
                expect(cssVar(dm, 'active-border-width')).toBe('6px');
            });

            it('a state border object fills an unset colour or width from buttonBorder', () => {
                const { dm } = setup();

                dm.setThemeParameters({ buttonHoverBorder: { width: 4 }, buttonDisabledBorder: { color: 'red' } });

                expect(cssVar(dm, 'hover-border-color')).toBe('var(--ag-charts-button-border-color)');
                expect(cssVar(dm, 'hover-border-width')).toBe('4px');
                expect(cssVar(dm, 'disabled-border-color')).toBe('red');
                expect(cssVar(dm, 'disabled-border-width')).toBe('var(--ag-charts-button-border-width)');
            });

            it('a state border set to false hides the colour and keeps the base width', () => {
                const { dm } = setup();

                dm.setThemeParameters({ buttonDisabledBorder: false });

                expect(cssVar(dm, 'disabled-border-color')).toBe('transparent');
                expect(cssVar(dm, 'disabled-border-width')).toBe('var(--ag-charts-button-border-width)');
            });

            // The toolbar adds this width to a length in calc(), which rejects a unitless zero.
            it('buttonBorder set to false has a zero width with a unit', () => {
                const { dm } = setup();

                dm.setThemeParameters({ buttonBorder: false });

                expect(cssVar(dm, 'border-width')).toBe('0px');
            });
        });
    });

    // The canvas is centred inside canvas-center, so a canvas whose size disagrees with that box
    // sits half the difference down the container.
    describe('AG-17927 alignment of an unreconciled canvas size', () => {
        const newManager = () => {
            const container = doc.createElement('div');
            doc.body.append(container);
            const dm = new DOMManager(eventsHub, undefined, doc, container);
            return { dm, wrapper: container.firstElementChild! };
        };
        const isTopLeftAligned = (wrapper: Element) => ({
            vertical: wrapper.classList.contains('ag-charts-wrapper--safe-vertical'),
            horizontal: wrapper.classList.contains('ag-charts-wrapper--safe-horizontal'),
        });

        it('aligns to the start when the size comes from the container', () => {
            const { dm, wrapper } = newManager();
            dm.containerSize = { width: 1666, height: 1290, pixelRatio: 1 };
            dm.setSizeOptions(0, 0);

            // Without this the placeholder-sized canvas is centred, offsetting the chart by
            // (1290 - canvasHeight) / 2.
            expect(isTopLeftAligned(wrapper)).toEqual({ vertical: true, horizontal: true });
        });

        it('still centres a canvas the caller explicitly sized smaller than its container', () => {
            const { dm, wrapper } = newManager();
            dm.containerSize = { width: 1666, height: 1290, pixelRatio: 1 };
            dm.setSizeOptions(0, 0, 600, 400);

            expect(isTopLeftAligned(wrapper)).toEqual({ vertical: false, horizontal: false });
        });

        it('keeps aligning an explicitly sized canvas to the start when it exceeds its container', () => {
            const { dm, wrapper } = newManager();
            dm.containerSize = { width: 300, height: 200, pixelRatio: 1 };
            dm.setSizeOptions(0, 0, 600, 400);

            // Centring a canvas larger than the box would hide its top-left.
            expect(isTopLeftAligned(wrapper)).toEqual({ vertical: true, horizontal: true });
        });
    });

    describe('destroy()', () => {
        it('removes children it owns but leaves a transferred (re-homed) child intact', () => {
            const container = doc.createElement('div');
            doc.body.append(container);
            const dm = new DOMManager(eventsHub, undefined, doc, container);

            // A child still parented under this manager is torn down on destroy().
            const owned = dm.addChild('canvas', 'owned');
            // A canvas re-parented into a replacement chart's DOM must survive the deferred teardown.
            const transferred = dm.addChild('canvas', 'transferred');
            const newOwner = doc.createElement('div');
            doc.body.append(newOwner);
            newOwner.append(transferred);

            dm.destroy();

            expect(transferred.isConnected).toBe(true);
            expect(newOwner.contains(transferred)).toBe(true);
            expect(owned.isConnected).toBe(false);
        });
    });

    // `injectStyles: false`: the chart never creates a `<style>`, so nothing here may depend on a CSP letting one in.
    describe('static mode', () => {
        const otherDocument = getDocument().implementation.createHTMLDocument('other');
        const otherAgDocument = new AgDocument(otherDocument, getDocument().defaultView!);

        const spyOnLogger = () => {
            const logger = new Logger();
            return { logger, warn: vi.spyOn(logger, 'warn').mockImplementation(() => {}) };
        };

        // Every document, shadow root and style container a scenario touched, to look for a `<style>` in.
        type Scenario = (create: (agDocument: AgDocument, container: HTMLElement, mode?: 'minimal') => DOMManager) => {
            parents: ParentNode[];
        };
        const attachedLater = (mode?: 'minimal'): Scenario => {
            return (create) => {
                const container = doc.createElement('div');
                const dm = create(doc, container, mode);
                dm.addStyles('late', '.late {}');
                doc.body.append(container);
                dm.setDeferring(false);
                vi.runAllTimers();
                flushManager(dm);
                return { parents: [doc.document] };
            };
        };
        const scenarios: Record<string, Scenario> = {
            'connected light DOM': (create) => {
                const container = doc.createElement('div');
                doc.body.append(container);
                const dm = create(doc, container);
                dm.addStyles('test', '.test {}');
                dm.setDeferring(false);
                vi.runAllTimers();
                return { parents: [doc.document] };
            },
            'detached then attached': attachedLater(),
            'minimal mode attached before its updates settle': attachedLater('minimal'),
            'minimal mode attached after its updates settled': (create) => {
                const deliverSize = captureSizeCallbacks();
                const container = doc.createElement('div');
                const dm = create(doc, container, 'minimal');
                flushManager(dm);
                doc.body.append(container);
                deliverSize({ width: 300, height: 300 });
                return { parents: [doc.document] };
            },
            'shadow root': (create) => {
                const { shadow, container } = buildShadowTree();
                const dm = create(doc, container);
                dm.addStyles('test', '.test {}');
                dm.setDeferring(false);
                vi.runAllTimers();
                return { parents: [doc.document, shadow] };
            },
            // The style container itself is passed to the constructor below, and inspected with the document.
            styleContainer: (create) => {
                const container = doc.createElement('div');
                doc.body.append(container);
                create(doc, container).addStyles('test', '.test {}');
                return { parents: [doc.document] };
            },
            'second document': (create) => {
                const container = otherDocument.createElement('div');
                otherDocument.body.append(container);
                const dm = create(otherAgDocument, container);
                dm.addStyles('test', '.test {}');
                return { parents: [doc.document, otherDocument] };
            },
            'moved to another parent': (create) => {
                const container = doc.createElement('div');
                const next = doc.createElement('div');
                doc.body.append(container, next);
                const dm = create(doc, container);
                dm.setContainer(next);
                dm.updateContainer();
                return { parents: [doc.document] };
            },
            'moved to another document': (create) => {
                const container = doc.createElement('div');
                const next = otherDocument.createElement('div');
                doc.body.append(container);
                otherDocument.body.append(next);
                const dm = create(doc, container);
                dm.setContainer(next);
                dm.updateContainer();
                return { parents: [doc.document, otherDocument] };
            },
            destroy: (create) => {
                const container = doc.createElement('div');
                doc.body.append(container);
                const dm = create(doc, container);
                dm.destroy();
                return { parents: [doc.document] };
            },
        };

        beforeEach(() => {
            vi.useFakeTimers();
            otherDocument.head.innerHTML = '';
            otherDocument.body.innerHTML = '';
            clearInjectedHeadStyles(DOMManager, otherDocument.head);
        });
        afterEach(() => {
            vi.useRealTimers();
            vi.restoreAllMocks();
            doc.body.innerHTML = '';
        });

        const styleCount = (parents: ParentNode[]) =>
            parents.reduce((count, parent) => count + parent.querySelectorAll('style').length, 0);

        describe.each(Object.entries(scenarios))('%s', (name, scenario) => {
            it.each([
                { injectStyles: undefined, expected: 'injects' },
                { injectStyles: true, expected: 'injects' },
                { injectStyles: false, expected: 'injects nothing' },
            ])('$expected with injectStyles $injectStyles', ({ injectStyles }) => {
                const { logger, warn } = spyOnLogger();
                const styleContainer = name === 'styleContainer' ? doc.createElement('div') : undefined;
                const { parents } = scenario((agDocument, container, mode) => {
                    const dm = new DOMManager(
                        eventsHub,
                        'a-nonce',
                        agDocument,
                        container,
                        styleContainer,
                        undefined,
                        mode,
                        undefined,
                        injectStyles === false ? { logger, version: TEST_VERSION } : undefined
                    );
                    dm.updateCSSVariableWatchers({ 'var(--static-color)': 'red' });
                    return dm;
                });
                if (styleContainer != null) parents.push(styleContainer);

                if (injectStyles === false) {
                    expect(styleCount(parents)).toBe(0);
                    // Neither the nonce nor the style container is an error: the grid passes the nonce whenever set.
                    expect(warn).not.toHaveBeenCalled();
                } else {
                    expect(styleCount(parents)).toBeGreaterThan(0);
                }
            });
        });

        describe('CSS variable watchers', () => {
            const stubRegisterProperty = (window: Window, impl: (definition: unknown) => void = () => {}) => {
                const registerProperty = vi.fn(impl);
                Object.defineProperty(window, 'CSS', { value: { registerProperty }, configurable: true });
                return registerProperty;
            };
            afterEach(() => {
                Reflect.deleteProperty(doc.window, 'CSS');
            });

            const newStaticManager = (container: HTMLElement, agDocument = doc) => {
                const { logger, warn } = spyOnLogger();
                const dm = new DOMManager(
                    eventsHub,
                    undefined,
                    agDocument,
                    container,
                    undefined,
                    undefined,
                    undefined,
                    undefined,
                    { logger, version: TEST_VERSION }
                );
                return { dm, warn };
            };

            it('registers each colour once per window, as a colour that inherits and starts transparent', () => {
                const registerProperty = stubRegisterProperty(doc.window);
                const container = doc.createElement('div');
                doc.body.append(container);
                const { dm } = newStaticManager(container);
                dm.updateCSSVariableWatchers({ 'var(--once-a)': 'red', 'var(--once-b)': 'blue' });
                const other = doc.createElement('div');
                doc.body.append(other);
                newStaticManager(other).dm.updateCSSVariableWatchers({ 'var(--once-a)': 'red' });

                expect(registerProperty.mock.calls.map(([definition]) => definition)).toEqual([
                    { name: '--once-a', syntax: '<color>', inherits: true, initialValue: 'transparent' },
                    { name: '--once-b', syntax: '<color>', inherits: true, initialValue: 'transparent' },
                ]);
                expect(container.querySelectorAll('style')).toHaveLength(0);
                expect(dm.getParent('style-sensors').children).toHaveLength(2);
            });

            it('treats an already registered property as registered', () => {
                const registerProperty = stubRegisterProperty(doc.window, () => {
                    throw Object.assign(new Error('registered'), { name: 'InvalidModificationError' });
                });
                const container = doc.createElement('div');
                doc.body.append(container);
                const { dm, warn } = newStaticManager(container);

                expect(() => dm.updateCSSVariableWatchers({ 'var(--already)': 'red' })).not.toThrow();

                expect(registerProperty).toHaveBeenCalledTimes(1);
                expect(warn).not.toHaveBeenCalled();
            });

            it('does nothing, and does not throw, where the window has no CSS.registerProperty', () => {
                const container = doc.createElement('div');
                doc.body.append(container);
                const { dm } = newStaticManager(container);

                expect(() => dm.updateCSSVariableWatchers({ 'var(--no-api)': 'red' })).not.toThrow();
                expect(container.querySelectorAll('style')).toHaveLength(0);
            });

            it('does not register a name that is not a plain custom property name', () => {
                const registerProperty = stubRegisterProperty(doc.window);
                const container = doc.createElement('div');
                doc.body.append(container);
                const { dm } = newStaticManager(container);

                dm.updateCSSVariableWatchers({ 'var(--a, fallback)': 'red' });

                expect(registerProperty).not.toHaveBeenCalled();
            });

            it('registers again on the new window when the container moves into another document', () => {
                const first = stubRegisterProperty(doc.window);
                // A document of its own with a window of its own, as an iframe has.
                const frameDocument = getDocument().implementation.createHTMLDocument('frame');
                const second = vi.fn();
                const frameWindow = {
                    CSS: { registerProperty: second },
                    document: frameDocument,
                    addEventListener: () => {},
                    removeEventListener: () => {},
                    getComputedStyle: () => ({ ...zeroPaddingComputedStyle(), getPropertyValue: () => '1' }),
                } as unknown as Window;
                Object.defineProperty(frameDocument, 'defaultView', { value: frameWindow });
                // Its own AgDocument, as the move repoints it at the new window.
                const movingDocument = new AgDocument(getDocument());
                const container = doc.createElement('div');
                doc.body.append(container);
                const { dm } = newStaticManager(container, movingDocument);
                dm.updateCSSVariableWatchers({ 'var(--moved)': 'red' });
                expect(first).toHaveBeenCalledTimes(1);

                const moved = frameDocument.createElement('div');
                frameDocument.body.append(moved);
                dm.setContainer(moved);
                dm.updateContainer();

                expect(second).toHaveBeenCalledTimes(1);
                expect(second.mock.calls[0][0]).toMatchObject({ name: '--moved' });
                expect(first).toHaveBeenCalledTimes(1);
            });

            it('keeps the registration when the chart is destroyed', () => {
                const registerProperty = stubRegisterProperty(doc.window);
                const container = doc.createElement('div');
                doc.body.append(container);
                const { dm } = newStaticManager(container);
                dm.updateCSSVariableWatchers({ 'var(--kept)': 'red' });

                dm.destroy();
                const other = doc.createElement('div');
                doc.body.append(other);
                newStaticManager(other).dm.updateCSSVariableWatchers({ 'var(--kept)': 'red' });

                expect(registerProperty).toHaveBeenCalledTimes(1);
            });

            it('still uses the colour sensor in a shadow root', () => {
                const registerProperty = stubRegisterProperty(doc.window);
                const { shadow, container } = buildShadowTree();
                const { dm } = newStaticManager(container);

                dm.updateCSSVariableWatchers({ 'var(--shadowed)': 'red' });

                expect(registerProperty).not.toHaveBeenCalled();
                expect(shadowWatchers(shadow, '--shadowed')).toHaveLength(1);
            });
        });

        describe('stylesheet check', () => {
            const COMMUNITY_FILE = 'ag-charts-community/css/ag-charts-community.css';
            const ENTERPRISE_FILE = 'ag-charts-enterprise/css/ag-charts-enterprise.css';

            // A fresh document per case, as the check runs once per root and the main document's is shared.
            const newRoot = () => {
                const rootDocument = getDocument().implementation.createHTMLDocument('check');
                return { rootDocument, agDocument: new AgDocument(rootDocument, getDocument().defaultView!) };
            };

            const setup = (markers: Record<string, string>, skipCss?: boolean) => {
                const { rootDocument, agDocument } = newRoot();
                const hub: EventsHub = new EventEmitter();
                const { logger, warn } = spyOnLogger();
                const getComputedStyle = vi.spyOn(doc.window, 'getComputedStyle').mockImplementation(() => ({
                    ...zeroPaddingComputedStyle(),
                    getPropertyValue: (name: string) => markers[name] ?? '',
                }));
                const create = (connected = true, mode?: 'minimal', parent?: ParentNode) => {
                    const container = rootDocument.createElement('div');
                    if (connected) (parent ?? rootDocument.body).append(container);
                    const dm = new DOMManager(
                        hub,
                        undefined,
                        agDocument,
                        container,
                        undefined,
                        skipCss,
                        mode,
                        undefined,
                        { logger, version: TEST_VERSION }
                    );
                    return { dm, container };
                };
                const settle = () => hub.emit('update:settled', {} as never);
                return { rootDocument, markers, warn, getComputedStyle, create, settle, hub };
            };

            afterEach(() => {
                vi.restoreAllMocks();
                enterpriseRegistry.styles = undefined;
            });

            it('warns once per root, only after the re-check still finds the stylesheet missing', () => {
                const { warn, create, settle, getComputedStyle } = setup({});
                create();
                create();
                expect(warn).not.toHaveBeenCalled();

                settle();
                settle();

                expect(warn).toHaveBeenCalledTimes(1);
                expect(warn).toHaveBeenCalledWith(
                    `injectStyles is false, but the AG Charts stylesheet is not loaded. Add ${COMMUNITY_FILE} to the page.`
                );
                // The check and its re-check, whatever the number of charts.
                const wrapperReads = getComputedStyle.mock.calls.filter(([el]) =>
                    el.classList.contains('ag-charts-wrapper')
                );
                expect(wrapperReads).toHaveLength(2);
            });

            it('does not warn when the stylesheet arrives before the re-check', () => {
                const { warn, create, settle, markers } = setup({});
                create();
                markers['--ag-charts-css-loaded'] = '1';

                settle();

                expect(warn).not.toHaveBeenCalled();
            });

            it.each<[string, Record<string, string>]>([
                ['the marker is present', { '--ag-charts-css-loaded': '1' }],
                [
                    'the stylesheet is the same version',
                    { '--ag-charts-css-loaded': '1', '--ag-charts-css-version': `"${TEST_VERSION}"` },
                ],
            ])('does not warn when %s', (_name, markers) => {
                const { warn, create, settle } = setup(markers);
                create();
                settle();
                expect(warn).not.toHaveBeenCalled();
            });

            it('names the enterprise file for a chart with enterprise styles', () => {
                enterpriseRegistry.styles = '.e {}';
                // The community marker alone does not satisfy an enterprise chart.
                const { warn, create, settle } = setup({ '--ag-charts-css-loaded': '1' });
                create();
                settle();

                expect(warn).toHaveBeenCalledTimes(1);
                expect(warn).toHaveBeenCalledWith(
                    `injectStyles is false, but the AG Charts stylesheet is not loaded. Add ${ENTERPRISE_FILE} to the page.`
                );
            });

            it('warns once when the loaded stylesheet is another version', () => {
                const { warn, create, settle } = setup({
                    '--ag-charts-css-loaded': '1',
                    '--ag-charts-css-version': '"1.2.3"',
                });
                create();
                create();
                settle();

                expect(warn).toHaveBeenCalledTimes(1);
                expect(warn).toHaveBeenCalledWith(
                    `the loaded AG Charts stylesheet is version 1.2.3, but AG Charts is version ${TEST_VERSION}. Load the stylesheet that matches this version.`
                );
            });

            it('checks each shadow root of one document on its own, and a root once', () => {
                const { rootDocument, warn, create, settle } = setup({});
                const shadowRoot = () => {
                    const host = rootDocument.createElement('div');
                    rootDocument.body.append(host);
                    const shadow = host.attachShadow({ mode: 'open' });
                    const outer = rootDocument.createElement('div');
                    shadow.append(outer);
                    return outer;
                };
                const first = shadowRoot();
                const second = shadowRoot();

                create(true, undefined, first);
                create(true, undefined, first);
                settle();
                expect(warn).toHaveBeenCalledTimes(1);

                create(true, undefined, second);
                settle();
                expect(warn).toHaveBeenCalledTimes(2);

                // The document itself is a third root, with its own check.
                create();
                settle();
                expect(warn).toHaveBeenCalledTimes(3);
            });

            it.each([
                { description: 'with skipCss', skipCss: true, connected: true },
                { description: 'a container that is not connected', skipCss: false, connected: false },
            ])('never checks $description', ({ skipCss, connected }) => {
                const { warn, create, settle, getComputedStyle } = setup({}, skipCss);
                create(connected);
                settle();
                expect(warn).not.toHaveBeenCalled();
                expect(getComputedStyle).not.toHaveBeenCalled();
            });

            // Wherever the check first sees a connected container, a missing stylesheet ends in one warning. Some of these
            // charts get no further update on their own (fixed-size sparklines), so the check asks for the re-check.
            describe.each<[string, (s: ReturnType<typeof setup>) => void | Promise<void>]>([
                [
                    'the flush',
                    ({ rootDocument, create }) => {
                        const { dm, container } = create(false);
                        rootDocument.body.append(container);
                        dm.setDeferring(false);
                        vi.runAllTimers();
                    },
                ],
                [
                    'the attach observer',
                    async ({ rootDocument, create }) => {
                        const { container } = create(false);
                        rootDocument.body.append(container);
                        await Promise.resolve();
                    },
                ],
                [
                    'the container size callback',
                    ({ rootDocument, create }) => {
                        const deliverSize = captureSizeCallbacks();
                        const { dm, container } = create(false, 'minimal');
                        flushManager(dm);
                        rootDocument.body.append(container);
                        deliverSize({ width: 300, height: 300 });
                    },
                ],
                [
                    'a move into a connected container',
                    ({ rootDocument, create }) => {
                        const { dm } = create(false);
                        const next = rootDocument.createElement('div');
                        rootDocument.body.append(next);
                        dm.setContainer(next);
                        dm.updateContainer();
                    },
                ],
            ])('when it first sees a connected container in %s', (_name, reach) => {
                beforeEach(() => vi.useFakeTimers());
                afterEach(() => vi.useRealTimers());

                it('requests the re-check and warns once', async () => {
                    const context = setup({});
                    const refresh = vi.fn();
                    context.hub.on('chart:request-refresh', refresh);

                    await reach(context);
                    expect(context.warn).not.toHaveBeenCalled();
                    expect(refresh).toHaveBeenCalledTimes(1);

                    context.settle();
                    context.settle();
                    expect(context.warn).toHaveBeenCalledTimes(1);
                    expect(context.rootDocument.querySelectorAll('style')).toHaveLength(0);
                });
            });

            it('hands the root to another chart when the chart waiting on it is destroyed', () => {
                const { warn, create, settle } = setup({});
                create().dm.destroy();
                create();
                settle();
                expect(warn).toHaveBeenCalledTimes(1);
            });
        });
    });
});
