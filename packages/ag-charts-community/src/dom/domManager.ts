import {
    AgDocument,
    BBox,
    BaseManager,
    type CanvasOrigin,
    type CanvasPoint,
    type ClientPoint,
    type ElementID,
    type ElementSize,
    type Logger,
    type PerWindowEntry,
    SizeMonitor,
    StateTracker,
    type StrictHTMLElement,
    attachListener,
    createElement,
    createId,
    createPerWindowRegistry,
    createStyleElement,
    enterpriseRegistry,
    entries,
    getAttribute,
    hasNoModifiers,
    isDirectionRtl,
    isDocumentFragment,
    isNode,
    isObject,
    joinElementIds,
    kebabCase,
    setAttribute,
    strictObjectKeys,
} from 'ag-charts-core';
import type { AgChartAllThemeParams } from 'ag-charts-types';

import type { EventsHub } from '../core/eventsHub';
import STYLES from '../styles.css';
import { DOMElementProxy, type DeferredMode } from './domElementProxy';
import NORMAL_DOM from './domLayout.html';

const DOM_ELEMENT_CLASSES = [
    'styles',
    'canvas',
    'canvas-center',
    'canvas-container',
    'canvas-overlay',
    'canvas-proxy',
    'series-area',
    'series-area-bounds',
    'tooltip-container',
    'style-sensors',
] as const;
// State borders inherit unset parts from `buttonBorder`, and `false` hides the colour rather than the width.
const BUTTON_STATE_BORDER_KEYS = new Set(['buttonHoverBorder', 'buttonActiveBorder', 'buttonDisabledBorder']);

const MINIMAL_DOM_ELEMENT_ROLES = new Set(['styles', 'canvas-container', 'canvas', 'tooltip-container']);
const CSS_VARIABLE_NAME = /^--[\w-]+$/;
const CSS_LOADED_MARKER = '--ag-charts-css-loaded';
const ENTERPRISE_CSS_LOADED_MARKER = '--ag-charts-enterprise-css-loaded';
const CSS_VERSION_MARKER = '--ag-charts-css-version';
const CONTAINER_MODIFIERS = {
    safeHorizontal: 'ag-charts-wrapper--safe-horizontal',
    safeVertical: 'ag-charts-wrapper--safe-vertical',
};
type DOMElementClass = (typeof DOM_ELEMENT_CLASSES)[number];
type DOMElementConfig = { childElementType: 'style' | 'canvas' | 'div'; style?: Partial<CSSStyleDeclaration> };
type DOMInsertOption = { where: InsertPosition; query: string };

const domElementConfig: Map<DOMElementClass, DOMElementConfig> = new Map([
    ['styles', { childElementType: 'style' }],
    ['canvas', { childElementType: 'canvas' }],
    ['canvas-proxy', { childElementType: 'div' }],
    ['canvas-overlay', { childElementType: 'div' }],
    ['canvas-center', { childElementType: 'div' }],
    ['series-area', { childElementType: 'div' }],
    ['series-area-bounds', { childElementType: 'div' }],
    ['tooltip-container', { childElementType: 'div' }],
]);

function setupObserver(agDocument: AgDocument, element: HTMLElement, cb: (intersectionRatio: number) => void) {
    // Detect when the chart becomes invisible and hide the tooltip as well.
    const observer = agDocument.createIntersectionObserver(
        (observedEntries) => {
            for (const entry of observedEntries) {
                if (entry.target === element) {
                    cb(entry.intersectionRatio);
                }
            }
        },
        { root: element }
    );
    observer?.observe(element);
    return observer;
}

// Static mode registers a watched colour once per window, however many charts or moves ask for it.
const registeredColorProperties = new WeakMap<Window, Set<string>>();

/** Registers `property` as a typed `<color>` on `window` in place of an `@property` `<style>`; no-op without the API. */
function registerColorProperty(window: Window, property: string, logger: Logger) {
    const css = (window as { CSS?: { registerProperty?: (definition: PropertyDefinition) => void } }).CSS;
    if (typeof css?.registerProperty !== 'function') return;

    let registered = registeredColorProperties.get(window);
    if (registered == null) {
        registered = new Set();
        registeredColorProperties.set(window, registered);
    }
    if (registered.has(property)) return;
    registered.add(property);

    try {
        css.registerProperty({ name: property, syntax: '<color>', inherits: true, initialValue: 'transparent' });
    } catch (e) {
        // Already registered by the page or another chart: the registration that stands is as good as ours.
        if ((e as { name?: string } | null)?.name !== 'InvalidModificationError') {
            logger.warnOnce(`unable to register the CSS property ${property}.`, e);
        }
    }
}

type StylesheetCheck = { phase: 'pending'; owner: DOMManager } | { phase: 'settled' };
const staleStylesheetWarnings = new WeakSet<Node>();
// Per root (`Document` or `ShadowRoot`) and marker, so a page of charts is checked and warned about once.
const stylesheetChecks = new WeakMap<Node, Map<string, StylesheetCheck>>();

type LiveDOMElement = {
    element: HTMLElement;
    children: Map<string, StrictHTMLElement>;
};

const ARROW_KEYS = new Set(['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp']);

function stopPageScrolling(element: HTMLElement) {
    return attachListener(element, 'keydown', (event: KeyboardEvent) => {
        if (event.defaultPrevented) return;
        const shouldPrevent = getAttribute(event.target, 'data-preventdefault', true);
        if (shouldPrevent && hasNoModifiers(event) && ARROW_KEYS.has(event.key)) {
            event.preventDefault();
        }
    });
}

const NULL_DOMRECT: DOMRect = {
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    toJSON() {
        return NULL_DOMRECT;
    },
};

// Singleton global-listener registry for minimal-mode charts — one DOM listener set per
// Window, fanned out to all subscribers. Torn down when the last subscriber unregisters.

interface GlobalListenerSubscriber {
    invalidateRects: () => void;
    invalidateAll: () => void;
}

interface GlobalListenerEntry extends PerWindowEntry<GlobalListenerSubscriber> {
    window: Window;
    document: Document;
    onScrollResize: EventListener;
    onFullscreen: EventListener;
}

const globalListenerRegistry = createPerWindowRegistry<GlobalListenerSubscriber, GlobalListenerEntry>(
    (window) => {
        const { document } = window;
        const entry: GlobalListenerEntry = {
            window,
            document,
            subscribers: new Set(),
            // Named functions so the fan-out is identifiable in flame graphs.
            onScrollResize: function invalidateRectsGlobal() {
                for (const s of globalListenerRegistry.snapshot(entry)) s.invalidateRects();
            },
            onFullscreen: function invalidateAllGlobal() {
                for (const s of globalListenerRegistry.snapshot(entry)) s.invalidateAll();
            },
        };
        // capture: true catches scroll on descendants (scroll does not bubble).
        window.addEventListener('scroll', entry.onScrollResize, { capture: true, passive: true });
        window.addEventListener('resize', entry.onScrollResize, { capture: true, passive: true });
        document.addEventListener('fullscreenchange', entry.onFullscreen);
        return entry;
    },
    (entry) => {
        entry.window.removeEventListener('scroll', entry.onScrollResize, { capture: true });
        entry.window.removeEventListener('resize', entry.onScrollResize, { capture: true });
        entry.document.removeEventListener('fullscreenchange', entry.onFullscreen);
    },
    'DOMManager.globalListeners'
);

export class DOMManager extends BaseManager implements CanvasOrigin {
    static readonly className = 'DOMManager';
    private static readonly batchedUpdateContainer: DOMManager[] = [];
    // Head styles are shared per document: a chart in an iframe must not stop a chart in the main document
    // from getting its own copy.
    private static readonly headStyles = new WeakMap<HTMLHeadElement, Set<string>>();
    // Charts in one shadow root share a copy per id, removed when its last owner releases it. Owners are a
    // set, not a count, because `addStyles` re-asserts the same id on every update.
    private static readonly shadowStyles = new WeakMap<
        DocumentFragment,
        Map<string, { element?: HTMLElement; owners: Set<DOMManager> }>
    >();

    readonly anchorName = `--${createId(this)}`;

    private readonly rootElements: Record<DOMElementClass, LiveDOMElement>;
    private readonly styles = new Map<string, string>();
    private readonly element: HTMLElement;
    private pendingContainer?: HTMLElement = undefined;
    private container?: HTMLElement = undefined;
    private shadowDocumentRoot?: HTMLElement = undefined;
    private shadowStylesRoot?: DocumentFragment = undefined;
    // OPTIMIZATION: mirrors the registered CSS-variable watchers so `updateCSSVariableWatchers` skips a DOM scan.
    // Each maps to its remover, run when the shadow root changes, as a watcher suits only the root it was made for.
    private readonly cssVariableWatchers = new Map<string, () => void>();
    private readonly shadowCssVariableWatchers = new Map<string, () => void>();
    private lastThemeParameters?: AgChartAllThemeParams = undefined;
    private lastThemeParameterCount = 0;
    private initiallyConnected?: boolean = undefined;
    private hasDeferredCSSVariables = false;
    private pendingStylesheetCheck?: { checks: Map<string, StylesheetCheck>; marker: string } = undefined;
    containerSize?: ElementSize = undefined;

    /** Whether the chart injects `<style>` elements; fixed for the life of the manager. */
    get injectStyles(): boolean {
        return this.staticStyles == null;
    }

    private readonly observer?: IntersectionObserver;
    private attachObserver?: MutationObserver;
    private attachIntersectionObserver?: IntersectionObserver;
    private readonly sizeMonitor: SizeMonitor;
    private readonly cursorState = new StateTracker('default');
    private _lastCursor: string = 'default';
    private _cursorLocked = false;
    private _lastCenterSize: { visibility: string; width: string; height: string } | undefined = undefined;

    private readonly deferredProxies = new Map<string, DOMElementProxy>();
    private readonly elementProxy: DOMElementProxy;
    private readonly deferredMode: DeferredMode = { scheduleFlush: this.scheduleFlush.bind(this) };

    private minWidth: number = 0;
    private minHeight: number = 0;
    // No explicit options width/height, so the canvas is sized to fill the container rather than to
    // a size the caller chose. See updateContainerClassName().
    private autoWidth: boolean = true;
    private autoHeight: boolean = true;
    private enableRtl?: boolean;
    private _isRtl: boolean = false;

    private _cachedCanvasRect: DOMRect | undefined;
    private _cachedCanvasScale: { scaleX: number; scaleY: number } | undefined;
    private _cachedRawOverlayRect: BBox | undefined;
    private _cachedVisibleChartRect: DOMRect | null | undefined;
    private _cachedScrollableContainer: HTMLElement | null | undefined;
    private _pendingFlush?: ReturnType<typeof setTimeout>;
    private _deferring: boolean = false;

    constructor(
        private readonly eventsHub: EventsHub,
        readonly styleNonce: string | undefined,
        private readonly agDocument: AgDocument,
        initialContainer?: HTMLElement,
        private readonly styleContainer?: HTMLElement,
        private readonly skipCss?: boolean,
        readonly mode: 'normal' | 'minimal' = 'normal',
        readonly cssVariables?: Record<string, string>,
        /** Set for `injectStyles: false`: no `<style>` is ever created, and `styleNonce` and `styleContainer` are ignored. */
        private readonly staticStyles?: { logger: Logger; version: string }
    ) {
        super();

        this.sizeMonitor = new SizeMonitor(agDocument, mode);

        this.element = this.initDOM();
        this.element.style.cursor = 'default';
        this.elementProxy = new DOMElementProxy(this.element, { deferredMode: this.deferredMode });
        this.rootElements = this.initRootElements();

        this.rootElements['canvas'].element.style.setProperty('anchor-name', this.anchorName);
        this.element.addEventListener('focusin', this.onFocusIn);

        this.sizeMonitor.observe(this.rootElements['canvas'].element, () => this.invalidateRectCaches(), {
            skipInitialRead: this.mode === 'minimal',
        });

        let hidden = false;
        this.observer = setupObserver(agDocument, this.element, (intersectionRatio) => {
            if (intersectionRatio === 0 && !hidden) {
                this.eventsHub.emit('dom:hidden', null);
            }
            hidden = intersectionRatio === 0;
        });

        this.setSizeOptions();
        this.updateContainerSize();

        this.addStyles('ag-charts-community', STYLES);

        this.setContainer(initialContainer);

        this.cleanup.register(stopPageScrolling(this.element));
        this.setupGlobalListeners();

        this.updateCSSVariableWatchers(cssVariables);
    }

    private initDOM(): HTMLElement {
        if (this.mode === 'normal') {
            // Normal mode with complex DOM, use the external template.
            const templateEl = createElement('div');
            templateEl.innerHTML = NORMAL_DOM;
            return templateEl.firstChild as HTMLElement;
        }

        // Minimal mode - avoid HTML parsing and use a single element. This essentially deactivates
        // many features that rely on the complex DOM (e.g. keyboard navigation, A11y).
        const element = createElement('div');
        element.role = 'presentation';
        element.dataset.agCharts = '';
        element.classList.add('ag-charts-wrapper', 'ag-charts-theme-default');
        const seriesArea = createElement('div');
        element.appendChild(seriesArea);
        seriesArea.role = 'presentation';
        // Both classes on one element: minimal mode has nothing for the series area to offset against.
        seriesArea.classList.add('ag-charts-series-area', 'ag-charts-series-area-bounds');
        return element;
    }

    private initRootElements(): Record<DOMElementClass, LiveDOMElement> {
        const { mode, element } = this;

        const rootElements = {} as typeof this.rootElements;
        for (const domElement of DOM_ELEMENT_CLASSES) {
            const className = `ag-charts-${domElement}`;

            let el: HTMLElement;
            if (mode === 'normal') {
                el = element.classList.contains(className)
                    ? element
                    : (element.getElementsByClassName(className)[0] as HTMLElement);
            } else if (MINIMAL_DOM_ELEMENT_ROLES.has(domElement)) {
                el = element;
            } else {
                el = (element.getElementsByClassName(className)[0] as HTMLElement) ?? createElement('div');
            }

            if (el == null) {
                throw new Error(`AG Charts - unable to find DOM element ${className}`);
            }

            rootElements[domElement] = { element: el, children: new Map<string, StrictHTMLElement>() };
        }

        return rootElements;
    }

    // Must run before destroy(), which is queued behind any in-flight update: leftovers in the
    // container's flow displace the replacement chart's element.
    detachFromContainer() {
        if (this.container != null) {
            this.sizeMonitor.unobserve(this.container);
        }
        this.element.remove();
    }

    override destroy() {
        super.destroy();

        this.observer?.unobserve(this.element);
        this.disconnectAttachObservers();
        this.sizeMonitor.unobserve(this.rootElements['canvas'].element);
        this.element.removeEventListener('focusin', this.onFocusIn);
        if (this.container) {
            this.sizeMonitor.unobserve(this.container);
        }
        this.pendingContainer = undefined;
        this.removeCSSVariableWatchers();
        this.releaseStylesheetChecks();
        this.releaseShadowStyles();

        for (const el of Object.values(this.rootElements)) {
            for (const c of el.children.values()) {
                // A transferred canvas may already belong to the replacement chart, so only remove
                // nodes this manager still owns.
                if (c.parentNode === el.element) {
                    c.remove();
                }
            }
            el.element.remove();
        }

        this.element.remove();
    }

    private scheduleFlush() {
        if (this._deferring) return;
        if (this._pendingFlush != null) return;
        this._pendingFlush = setTimeout(() => {
            this._pendingFlush = undefined;
            if (this._deferring) return; // Abort if re-entered deferring state; next setDeferring(false) will reschedule
            this.flushDeferredProxies();
        });
    }

    private flushDeferredProxies() {
        if (this._pendingFlush != null) {
            clearTimeout(this._pendingFlush);
            this._pendingFlush = undefined;
        }

        this.elementProxy.flush();
        for (const proxy of this.deferredProxies.values()) {
            proxy.flush();
        }

        this.updateStylesLocation();

        if (this.mode === 'minimal') return;
        if (this.pendingContainer == null || this.pendingContainer === this.container) return;

        if (DOMManager.batchedUpdateContainer.length === 0) {
            setTimeout(this.applyBatchedUpdateContainer.bind(this), 0);
        }
        DOMManager.batchedUpdateContainer.push(this);
    }

    private applyBatchedUpdateContainer() {
        for (const manager of DOMManager.batchedUpdateContainer) {
            if (!manager.destroyed) {
                manager.updateContainer();
            }
        }
        DOMManager.batchedUpdateContainer.splice(0);
    }

    private disconnectAttachObservers() {
        this.attachObserver?.disconnect();
        this.attachObserver = undefined;
        this.attachIntersectionObserver?.disconnect();
        this.attachIntersectionObserver = undefined;
    }

    private readonly onAttachTransition = () => {
        if (this.container?.isConnected === true) {
            this.updateStylesLocation();
        }
    };

    // A container attached after all updates have settled schedules no further flush, so the
    // re-measure must be driven from attachment rather than from flush timing.
    private observeAttachTransition(container: HTMLElement) {
        this.disconnectAttachObservers();
        if (this.mode === 'minimal' || this.initiallyConnected !== false) return;

        // A document MutationObserver cannot see insertions into a shadow tree; the
        // IntersectionObserver observes the element itself, so it fires across shadow boundaries.
        this.attachObserver = this.agDocument.createMutationObserver(this.onAttachTransition);
        this.attachObserver?.observe(container.ownerDocument.documentElement, { childList: true, subtree: true });

        this.attachIntersectionObserver = this.agDocument.createIntersectionObserver((observedEntries) => {
            if (observedEntries.some((entry) => entry.isIntersecting)) {
                this.onAttachTransition();
            }
        });
        this.attachIntersectionObserver?.observe(container);
    }

    private updateStylesLocation(refreshSize = true) {
        // Check if we transitioned from disconnected to connected
        if (this.initiallyConnected === true || this.container?.isConnected === false) return;

        this.disconnectAttachObservers();

        if (this.container == null) {
            this.shadowDocumentRoot = undefined;
        } else {
            this.updateShadowDocumentRoot(this.container);
        }
        this.initiallyConnected = true;
        this.checkStylesheet();
        // Remove styles from our DOM tree before re-adding to correct location
        this.removeInTreeStyles();
        // Re-add styles to correct location (shadow DOM vs head)
        for (const [id, styles] of this.styles) {
            this.addStyles(id, styles);
        }

        if (this.container != null) {
            // A container observed while detached had no laid-out size, so re-measure on attachment.
            if (refreshSize) {
                this.sizeMonitor.refresh(this.container);
            }

            // A detached container has no computed style, and a watcher only reports changes made after it
            // is in place, so everything resolved while detached is re-resolved once here.
            if (
                this.hasDeferredCSSVariables ||
                this.cssVariableWatchers.size > 0 ||
                this.shadowCssVariableWatchers.size > 0
            ) {
                this.eventsHub.emit('chart:request-refresh', null);
            }
        }
    }

    private removeInTreeStyles() {
        for (const id of this.rootElements['styles'].children.keys()) {
            this.removeChild('styles', id);
        }
    }

    setSizeOptions(minWidth: number = 300, minHeight: number = 300, optionsWidth?: number, optionsHeight?: number) {
        const { style } = this.element;

        this.minWidth = optionsWidth ?? minWidth;
        this.minHeight = optionsHeight ?? minHeight;
        this.autoWidth = optionsWidth == null;
        this.autoHeight = optionsHeight == null;

        style.minWidth = `${this.minWidth}px`;
        style.minHeight = `${this.minHeight}px`;

        this.updateContainerClassName();
    }

    private updateContainerSize() {
        const visibility = this.containerSize == null ? 'hidden' : '';
        // Floor to the canvas's integer render size; a fractional size ping-pongs the ResizeObserver by 1px.
        const width = this.containerSize ? `${Math.floor(this.containerSize.width ?? 0)}px` : '';
        const height = this.containerSize ? `${Math.floor(this.containerSize.height ?? 0)}px` : '';

        const last = this._lastCenterSize;
        if (last?.visibility !== visibility || last?.width !== width || last?.height !== height) {
            this._lastCenterSize = { visibility, width, height };
            const { style: centerStyle } = this.rootElements['canvas-center'].element;
            centerStyle.visibility = visibility;
            centerStyle.width = width;
            centerStyle.height = height;
        }

        this.updateContainerClassName();
    }

    setContainer(newContainer?: HTMLElement) {
        if (newContainer === this.container) return;

        this.pendingContainer = newContainer;

        if (this.mode === 'minimal' || this.container == null) {
            // If not currently attached to the DOM, eagerly attach.
            // If in minimal mode, also eagerly attach to allow synchronization with Grid DOM updates.
            this.updateContainer();
        }
    }

    updateContainer() {
        const { pendingContainer } = this;
        if (pendingContainer == null || pendingContainer === this.container) return;

        if (this.container) {
            this.element.remove();
            this.sizeMonitor.unobserve(this.container);
        }

        this.container = pendingContainer;
        this.pendingContainer = undefined;
        this.agDocument.setContainer(pendingContainer);
        this.updateShadowDocumentRoot(pendingContainer);
        // A move within the same shadow root keeps the shared copy rather than removing and re-inserting it.
        if (this.getShadowRoot() !== this.shadowStylesRoot) {
            this.releaseShadowStyles();
        }
        this.registerWatchedColorProperties();
        this.initiallyConnected = pendingContainer.isConnected;
        if (this.initiallyConnected) {
            this.removeInTreeStyles();
        }
        this.observeAttachTransition(pendingContainer);

        // Re-assert the page styles: a no-op unless the move left the shadow root, or the container
        // arrived lazily and needs them in place first.
        for (const [id, styles] of this.styles) {
            this.addStyles(id, styles);
        }

        pendingContainer.appendChild(this.element);
        if (this.initiallyConnected) {
            this.checkStylesheet();
        }
        this.sizeMonitor.observe(
            pendingContainer,
            (size) => {
                // Places the styles on attach if no attach observer got there first, always the case in minimal mode.
                // This callback delivers the size, so no re-read is needed.
                this.updateStylesLocation(false);
                this.containerSize = size;
                this.updateContainerSize();
                this.invalidateRectCaches();
                this.eventsHub.emit('dom:resize', null);
            },
            { skipInitialRead: this.mode === 'minimal' }
        );

        this.invalidateAllCaches();
        this.updateRtl();
        this.eventsHub.emit('dom:container-change', null);
    }

    setDarkTheme(isDark: boolean) {
        this.element.classList.toggle('ag-charts-wrapper--dark', isDark);
    }

    setThemeParameters(params: AgChartAllThemeParams) {
        // OPTIMIZATION: called every layout, but the resolved parameters keep a stable reference
        // across data-only updates (the options fast path carries them forward). The graph also
        // lazily adds params to that same object, so the key count guards against a stale skip.
        const paramCount = Object.keys(params).length;
        if (params === this.lastThemeParameters && paramCount === this.lastThemeParameterCount) return;
        this.lastThemeParameters = params;
        this.lastThemeParameterCount = paramCount;

        const variables: Record<string, string | number | undefined> = {};

        // Flatten theme params into a single object ready for the css variables
        for (const [key, value] of entries(params as Record<string, any>)) {
            if (BUTTON_STATE_BORDER_KEYS.has(key)) {
                const { color, width } = isObject(value) ? (value as { color?: string; width?: number }) : {};
                variables[`${key}Color`] =
                    value === false ? 'transparent' : (color ?? 'var(--ag-charts-button-border-color)');
                variables[`${key}Width`] = width ?? 'var(--ag-charts-button-border-width)';
                continue;
            }
            if (!isObject(value)) {
                variables[key] = value;
                continue;
            }
            for (const [subKey, subValue] of entries(value as Record<string, any>)) {
                variables[`${key}${subKey[0].toUpperCase()}${subKey.slice(1)}`] = subValue;
            }
        }

        this.setCSSVariables('--ag-charts', undefined, undefined, variables);
        this.eventsHub.emit('theme:params-change', null);
    }

    setModuleCSSVariables(
        module: string,
        component: string | undefined,
        modifier: string | undefined,
        variables: Record<string, string | number | undefined>,
        numericKeys?: string[]
    ) {
        this.setCSSVariables(`--ag-charts-${module}`, component, modifier, variables, numericKeys);
    }

    private setCSSVariables(
        prefix: string,
        component: string | undefined,
        modifier: string | undefined,
        variables: Record<string, string | number | undefined>,
        numericKeys?: string[]
    ) {
        for (const [key, value] of entries(variables)) {
            if (value == null) {
                this.element.style.removeProperty(this.formatCSSVariableKey(prefix, component, key, modifier));
                continue;
            }
            let formattedValue = `${value}`;

            if (
                !Number.isNaN(Number(value)) &&
                (key.endsWith('Size') ||
                    key.endsWith('Radius') ||
                    key.endsWith('Width') ||
                    key.endsWith('Padding') ||
                    key.endsWith('Thickness') ||
                    numericKeys?.includes(key))
            ) {
                formattedValue = `${value}px`;
            } else if (key.endsWith('Border') && typeof value === 'boolean') {
                this.element.style.setProperty(
                    this.formatCSSVariableKey(prefix, component, `${key}Color`, modifier),
                    value ? 'var(--ag-charts-border-color)' : 'none'
                );
                this.element.style.setProperty(
                    this.formatCSSVariableKey(prefix, component, `${key}Width`, modifier),
                    value ? 'var(--ag-charts-border-width)' : '0px'
                );
                continue;
            }

            this.element.style.setProperty(this.formatCSSVariableKey(prefix, component, key, modifier), formattedValue);
        }
    }

    private formatCSSVariableKey(
        prefix: string,
        component: string | undefined,
        key: string,
        modifier: string | undefined
    ) {
        const componentPart = component == null || component === '' ? '' : `__${component}`;
        const modifierPart = modifier == null || modifier === '' ? '' : `--${modifier}`;
        return `${prefix}${componentPart}-${kebabCase(key)}${modifierPart}`;
    }

    updateCanvasLabel(ariaLabel: string) {
        setAttribute(this.rootElements['canvas-proxy'].element, 'aria-label', ariaLabel);
    }

    updateCanvasDescription(describedBy: readonly ElementID[]) {
        setAttribute(this.rootElements['canvas-proxy'].element, 'aria-describedby', joinElementIds(describedBy));
    }

    private readonly onFocusIn = ({ target }: FocusEvent) => {
        if (isNode(target) && !this.rootElements['series-area-bounds'].element.contains(target)) {
            this.eventsHub.emit('dom:series-blurred', null);
        }
    };

    /** Get the main chart area client bound rect. */
    getBoundingClientRect() {
        this._cachedCanvasRect ??= this.rootElements['canvas'].element.getBoundingClientRect();
        return this._cachedCanvasRect;
    }

    /** Ancestor CSS `scale(sx, sy)` applied to the canvas — maps canvas-local offsets to screen pixels. */
    getCanvasScale(): { scaleX: number; scaleY: number } {
        if (this._cachedCanvasScale != null) return this._cachedCanvasScale;
        const rect = this.getBoundingClientRect();
        const canvas = this.rootElements['canvas'].element;
        const layoutWidth = canvas.clientWidth;
        const layoutHeight = canvas.clientHeight;
        const scaleX = layoutWidth > 0 && rect.width > 0 ? rect.width / layoutWidth : 1;
        const scaleY = layoutHeight > 0 && rect.height > 0 ? rect.height / layoutHeight : 1;
        this._cachedCanvasScale = { scaleX, scaleY };
        return this._cachedCanvasScale;
    }

    /** Maps client (viewport) coordinates onto the canvas, using the cached rect and scale. */
    toCanvasPoint({ clientX, clientY }: ClientPoint): CanvasPoint {
        const rect = this.getBoundingClientRect();
        const { scaleX, scaleY } = this.getCanvasScale();
        return { canvasX: (clientX - rect.x) / scaleX, canvasY: (clientY - rect.y) / scaleY };
    }

    /**
     * Get the client bounding rect for overlay elements that might float outside the bounds of the
     * main chart area.
     */
    getOverlayClientRect() {
        const { innerWidth, innerHeight } = this.agDocument;
        const windowBBox = new BBox(0, 0, innerWidth, innerHeight);
        const containerBBox = this.getRawOverlayClientRect();
        return windowBBox.intersection(containerBBox)?.toDOMRect() ?? NULL_DOMRECT;
    }

    /**
     * The visible region of the chart in viewport coordinates: the canvas rect clipped to a
     * scrollable ancestor's rect, or `null` when the chart has no scrollable ancestor. A
     * popover-promoted overlay may still float out to the viewport (see `getOverlayClientRect`),
     * but its anchor should clamp to this region so it stays visually connected to the chart
     * when the chart is partly scrolled out of a scrollable container.
     */
    getVisibleChartRect(): DOMRect | null {
        if (this._cachedVisibleChartRect !== undefined) {
            return this._cachedVisibleChartRect;
        }

        const scrollableContainer = this.findScrollableContainer();
        if (scrollableContainer == null) {
            this._cachedVisibleChartRect = null;
            return null;
        }

        const canvasBBox = BBox.fromObject(this.getBoundingClientRect());
        const containerBBox = BBox.fromObject(scrollableContainer.getBoundingClientRect());
        this._cachedVisibleChartRect = canvasBBox.intersection(containerBBox)?.toDOMRect() ?? NULL_DOMRECT;
        return this._cachedVisibleChartRect;
    }

    private findScrollableContainer(): HTMLElement | null {
        if (this._cachedScrollableContainer !== undefined) {
            return this._cachedScrollableContainer;
        }

        let element: HTMLElement | null = this.element;
        const fullScreenElement = (this.element.getRootNode() as any as DocumentOrShadowRoot | undefined)
            ?.fullscreenElement;

        // Try and find a parent which will clip rendering of children - if found we should restrict
        // to that elements bounding box.
        while (element != null) {
            let isContainer: boolean;
            if (fullScreenElement != null && element === fullScreenElement) {
                isContainer = true;
            } else {
                const styleMap = element.computedStyleMap?.();
                const overflowY = styleMap?.get('overflow-y')?.toString();

                isContainer = overflowY === 'auto' || overflowY === 'scroll';
            }

            if (isContainer) {
                this._cachedScrollableContainer = element;
                return element;
            }

            element = element.parentElement;
        }

        this._cachedScrollableContainer = null;
        return null;
    }

    /**
     * Whether the active window supports the Popover API. Popover-promoted overlays
     * (e.g. tooltips with `popover="manual"`) render in the browser top layer and so
     * escape any ancestor's `overflow` clipping — meaning they should be positioned
     * against the viewport, not clamped to a scrollable ancestor.
     */
    private popoverSupported(): boolean {
        const HTMLElementCtor: typeof HTMLElement | undefined = (this.agDocument.window as any).HTMLElement;
        return typeof HTMLElementCtor?.prototype?.togglePopover === 'function';
    }

    private getRawOverlayClientRect(): BBox {
        if (this._cachedRawOverlayRect != null) {
            return this._cachedRawOverlayRect;
        }

        // Popover overlays sit in the top layer and escape ancestor `overflow` clipping, so the
        // scrollable-ancestor clamp must not apply to them.
        const scrollableContainer = this.popoverSupported() ? null : this.findScrollableContainer();

        if (scrollableContainer != null) {
            this._cachedRawOverlayRect = BBox.fromObject(scrollableContainer.getBoundingClientRect());
            return this._cachedRawOverlayRect;
        }

        // If in a shadow-DOM case, use the shadow-DOMs bounding-box, intersected with the window
        // viewport.
        if (this.shadowDocumentRoot != null) {
            this._cachedRawOverlayRect = BBox.fromObject(this.shadowDocumentRoot.getBoundingClientRect());
            return this._cachedRawOverlayRect;
        }

        // No scrollable container — cache window dimensions; invalidated on resize.
        const { innerWidth, innerHeight } = this.agDocument;
        this._cachedRawOverlayRect = new BBox(0, 0, innerWidth, innerHeight);
        return this._cachedRawOverlayRect;
    }

    /** Points `shadowDocumentRoot` at the container's shadow root, moving the CSS-variable watchers to a new root. */
    private updateShadowDocumentRoot(container: HTMLElement) {
        // A move within the same root keeps its watchers.
        const previousShadowRoot = this.getShadowRoot();
        const watchedProperties = new Set([
            ...this.cssVariableWatchers.keys(),
            ...this.shadowCssVariableWatchers.keys(),
        ]);
        this.shadowDocumentRoot = this.getShadowDocumentRoot(container);
        if (this.getShadowRoot() !== previousShadowRoot) {
            this.removeCSSVariableWatchers();
            if (watchedProperties.size > 0) {
                this.watchCSSVariables(watchedProperties);
            }
        }
    }

    private getShadowRoot(): Node | undefined {
        return this.shadowDocumentRoot?.getRootNode();
    }

    private getShadowDocumentRoot(current = this.container) {
        const docRoot = current?.ownerDocument?.body ?? this.agDocument.body;

        // For shadow-DOM cases, the root node of the shadow-DOM has no parent - we need
        // to attach listeners etc.. to that node, not the document body.
        while (current != null) {
            if (current === docRoot) {
                return undefined;
            }
            if (isDocumentFragment(current.parentNode)) {
                // parentNode is a Shadow DOM.
                return current;
            }

            current = current.parentNode as HTMLElement;
        }
    }

    getParent(domElementClass: DOMElementClass): HTMLElement {
        return this.rootElements[domElementClass].element;
    }

    getChildBoundingClientRect(type: DOMElementClass) {
        const { children } = this.rootElements[type];

        const childRects: BBox[] = [];
        for (const child of children.values()) {
            childRects.push(BBox.fromObject(child.getBoundingClientRect()));
        }

        return BBox.merge(childRects);
    }

    isManagedChildDOMElement(el: HTMLElement, domElementClass: DOMElementClass, id: string) {
        const { children } = this.rootElements[domElementClass];

        const search = children?.get(id);
        return search != null && el.contains(search);
    }

    addStyles(id: string, styles: string) {
        const dataAttribute = 'data-ag-charts';

        this.styles.set(id, styles);

        if (this.staticStyles != null) return;

        if (this.container == null) return;

        // Skip CSS injection in SSR - CSS is not needed for canvas-based image rendering
        // and jsdom cannot parse modern CSS features like :has(), causing console errors.
        if (this.skipCss) return;

        const checkId = (el: Element) => {
            return el.getAttribute(dataAttribute) === id;
        };

        const addStyleElement = (el: ParentNode & Node) => {
            const metaElements = new Set(['TITLE', 'META']);
            let skippingMetaElements = true;
            let insertAfterEl: HTMLElement | undefined;
            for (const child of el.children as any as Iterable<HTMLElement>) {
                if (skippingMetaElements && metaElements.has(child.tagName)) {
                    insertAfterEl = child;
                    continue;
                }

                skippingMetaElements = false;

                if (checkId(child)) return;

                if (child.hasAttribute(dataAttribute)) {
                    insertAfterEl = child;
                }
            }

            const styleEl = createStyleElement(this.styleNonce);
            if (insertAfterEl == null) {
                el.prepend(styleEl);
            } else {
                el.insertBefore(styleEl, insertAfterEl.nextSibling);
            }
            return styleEl;
        };

        let styleElement: HTMLElement | undefined;
        if (this.styleContainer) {
            // User supplied root element, don't use heuristics.
            styleElement = addStyleElement(this.styleContainer);
        } else if (this.initiallyConnected === false) {
            // Minimal mode places its styles once attached, from the container size callback.
            if (this.mode === 'minimal') return;
            // Add to our DOM tree as we don't know if this is a shadow DOM case or not, or even necessarily
            // which Document we might be attached to.
            styleElement = this.addChild('styles', id);
        } else if (this.shadowDocumentRoot == null) {
            // Add to document head as failsafe fallback.
            const { head } = this.agDocument;
            let headStyles = DOMManager.headStyles.get(head);
            if (headStyles == null) {
                headStyles = new Set();
                DOMManager.headStyles.set(head, headStyles);
            }
            if (!headStyles.has(id)) {
                styleElement = addStyleElement(head);
                headStyles.add(id);
            }
        } else {
            styleElement = this.acquireShadowStyles(id, addStyleElement);
        }

        // Avoid setting innerHTML on elements we've already configured to avoid style recalculations
        if (styleElement == null || checkId(styleElement)) return;

        styleElement.setAttribute(dataAttribute, id);
        styleElement.innerHTML = styles;
    }

    removeStyles(id: string) {
        this.removeChild('styles', id);
        this.releaseShadowStyles(id);
    }

    /** Claims the shared copy of `id` in the chart's shadow root, returning the element only when newly placed. */
    private acquireShadowStyles(id: string, addStyleElement: (root: DocumentFragment) => HTMLElement | undefined) {
        const root = this.shadowDocumentRoot!.getRootNode();
        if (!isDocumentFragment(root)) return;
        if (this.shadowStylesRoot !== root) {
            this.releaseShadowStyles();
            this.shadowStylesRoot = root;
        }

        let rootStyles = DOMManager.shadowStyles.get(root);
        if (rootStyles == null) {
            rootStyles = new Map();
            DOMManager.shadowStyles.set(root, rootStyles);
        }

        let entry = rootStyles.get(id);
        let placed: HTMLElement | undefined;
        if (entry == null) {
            // A copy already in the root that this did not create is reused, but never removed.
            placed = addStyleElement(root);
            entry = { element: placed, owners: new Set() };
            rootStyles.set(id, entry);
        } else if (entry.element != null && entry.element.parentNode !== root) {
            placed = addStyleElement(root);
            entry.element = placed;
        }
        entry.owners.add(this);
        return placed;
    }

    /** Releases this chart's claim on `id`, or on every id when omitted, removing copies left with no owner. */
    private releaseShadowStyles(id?: string) {
        const root = this.shadowStylesRoot;
        if (root == null) return;
        if (id == null) {
            this.shadowStylesRoot = undefined;
        }

        const rootStyles = DOMManager.shadowStyles.get(root);
        if (rootStyles == null) return;
        for (const styleId of id == null ? this.styles.keys() : [id]) {
            const entry = rootStyles.get(styleId);
            if (entry?.owners.delete(this) !== true || entry.owners.size > 0) continue;
            entry.element?.remove();
            rootStyles.delete(styleId);
        }
        if (rootStyles.size === 0) {
            DOMManager.shadowStyles.delete(root);
        }
    }

    updateCursor(callerId: string, style?: string) {
        this.cursorState.set(callerId, style);
        this.applyCursor();
    }

    /**
     * Pins the cursor for the duration of an interaction the caller owns, such as a drag: other
     * regions the pointer passes over cannot change it until {@link unlockCursor}. Their updates are
     * still recorded, so releasing resumes whatever the pointer is over by then.
     */
    lockCursor(callerId: string, style: string) {
        this.cursorState.lock(callerId, style);
        this.applyCursor();
    }

    unlockCursor(callerId: string) {
        this.cursorState.unlock(callerId);
        this.applyCursor();
    }

    private applyCursor() {
        const cursor = this.cursorState.stateValue()!;
        if (cursor !== this._lastCursor) {
            this._lastCursor = cursor;
            this.element.style.cursor = cursor;
        }
        // Descendants styling their own cursor must defer to the pinned one; see container.css.
        const locked = this.cursorState.isLocked();
        if (locked !== this._cursorLocked) {
            this._cursorLocked = locked;
            this.element.classList.toggle('ag-charts-wrapper--cursor-locked', locked);
        }
    }

    getCursor() {
        return this.element.style.cursor;
    }

    get isRtl(): boolean {
        return this._isRtl;
    }

    setEnableRtl(enableRtl?: boolean) {
        this.enableRtl = enableRtl;
        this.updateRtl();
    }

    private updateRtl() {
        // Skip getComputedStyle for minimal mode (sparklines) to avoid forced style recalculation.
        // If RTL is needed, it should be set explicitly via enableRtl in the chart options.
        const isRtl =
            this.enableRtl ??
            (this.mode === 'minimal' ? false : isDirectionRtl(this.container ?? this.pendingContainer));
        if (isRtl === this._isRtl) return;
        this._isRtl = isRtl;
        this.element.dir = isRtl ? 'rtl' : 'ltr';
        this.eventsHub.emit('rtl:change', null);
    }

    addChild(domElementClass: DOMElementClass, id: string, child?: HTMLElement, insert?: DOMInsertOption) {
        const { element, children } = this.rootElements[domElementClass];

        if (children == null) {
            throw new Error('AG Charts - unable to create DOM elements after destroy()');
        }
        if (children.has(id)) {
            return children.get(id)!;
        }

        const { childElementType = 'div' } = domElementConfig.get(domElementClass) ?? {};
        if (child && child.tagName.toLowerCase() !== childElementType.toLowerCase()) {
            throw new Error('AG Charts - mismatching DOM element type');
        }

        // Only allow return values from createElementId() to be used for newChild.id
        const newChild = (child ?? (createElement(childElementType) satisfies HTMLElement)) as StrictHTMLElement;
        children.set(id, newChild);
        if (childElementType === 'style' && this.styleNonce != null) {
            newChild.nonce = this.styleNonce;
        }
        if (insert) {
            const queryResult = element.querySelector(insert.query);
            if (queryResult == null) {
                throw new Error(`AG Charts - addChild query failed ${insert.query}`);
            }
            queryResult.insertAdjacentElement(insert.where, newChild);
        } else {
            element?.appendChild(newChild);
        }
        return newChild;
    }

    addProxyChild(domElementClass: DOMElementClass, id: string): DOMElementProxy {
        const element = this.addChild(domElementClass, id);
        const skipInitialRead = this.mode === 'minimal';
        return new DOMElementProxy(element, { sizeMonitor: this.sizeMonitor, skipInitialRead });
    }

    addDeferredProxyChild(domElementClass: DOMElementClass, id: string): DOMElementProxy {
        const element = this.addChild(domElementClass, id);
        const skipInitialRead = this.mode === 'minimal';
        const proxy = new DOMElementProxy(element, {
            deferredMode: this.deferredMode,
            sizeMonitor: this.sizeMonitor,
            skipInitialRead,
        });
        this.deferredProxies.set(`${domElementClass}:${id}`, proxy);
        return proxy;
    }

    public setDeferring(active: boolean): void {
        if (this.mode === 'minimal') return; // Sparklines: skip deferring to avoid concentrated flush
        this._deferring = active;
        if (!active) {
            this.flushDeferredProxies();
        }
    }

    removeChild(domElementClass: DOMElementClass, id: string) {
        const { children } = this.rootElements[domElementClass];
        if (children == null) return;

        children.get(id)?.remove();
        children.delete(id);
        this.deferredProxies.delete(`${domElementClass}:${id}`);
    }

    incrementDataCounter(name: string) {
        const current = this.elementProxy.getData(name) ?? '0';
        this.elementProxy.setData(name, String(Number(current) + 1));
    }

    setDataBoolean(name: string, value: boolean) {
        this.elementProxy.setData(name, String(value));
    }

    setDataNumber(name: string, value: number) {
        this.elementProxy.setData(name, String(value));
    }

    getDocument() {
        return this.agDocument;
    }

    private invalidateRectCaches() {
        this._cachedCanvasRect = undefined;
        this._cachedCanvasScale = undefined;
        this._cachedRawOverlayRect = undefined;
        this._cachedVisibleChartRect = undefined;
    }

    private invalidateAllCaches() {
        this.invalidateRectCaches();
        this._cachedScrollableContainer = undefined;
    }

    private setupGlobalListeners() {
        const document = this.element.ownerDocument;
        const window = document.defaultView;
        if (window == null) return;

        if (this.mode === 'minimal') {
            const unregister = globalListenerRegistry.subscribe(window, {
                invalidateRects: () => this.invalidateRectCaches(),
                invalidateAll: () => this.invalidateAllCaches(),
            });
            this.cleanup.register(unregister);
            return;
        }

        // A container move with no resize fires no invalidation event; re-entry re-measures the rect.
        const invalidateOnPointerEnter = () => this.invalidateRectCaches();
        this.element.addEventListener('pointerenter', invalidateOnPointerEnter);
        this.cleanup.register(() => this.element.removeEventListener('pointerenter', invalidateOnPointerEnter));

        const invalidateRects = () => this.invalidateRectCaches();
        const invalidateAll = () => this.invalidateAllCaches();

        // capture: true — the scroll event doesn't bubble, but capture-phase listeners
        // fire for scroll events on any descendant, including nested scrollable containers.
        window.addEventListener('scroll', invalidateRects, { capture: true, passive: true });
        // resize only fires on window itself; capture: true kept for consistency with scroll.
        window.addEventListener('resize', invalidateRects, { capture: true, passive: true });
        document.addEventListener('fullscreenchange', invalidateAll);

        this.cleanup.register(() => {
            window.removeEventListener('scroll', invalidateRects, { capture: true });
            window.removeEventListener('resize', invalidateRects, { capture: true });
            document.removeEventListener('fullscreenchange', invalidateAll);
        });
    }

    updateCSSVariableWatchers(cssVariables?: Record<string, string>) {
        if (!cssVariables) return;

        this.watchCSSVariables(strictObjectKeys(cssVariables).map((key) => key.slice(4, -1)));
    }

    /**
     * Records that variables could not be resolved on a detached container. They are not watched, as watching an
     * undefined variable in the light DOM registers it with `initial-value: transparent`, which makes it resolve to
     * transparent instead of staying undefined. The attach re-resolves them. A pass that did not process CSS variables
     * passes none, and leaves what an earlier pass deferred pending.
     */
    setDeferredCSSVariables(deferred?: readonly string[]) {
        if (deferred == null) return;

        this.hasDeferredCSSVariables = deferred.length > 0;
    }

    private watchCSSVariables(properties: Iterable<string>) {
        if (this.shadowDocumentRoot) {
            this.updateCSSVariableWatchersShadowDOM(properties);
            return;
        }

        for (const property of properties) {
            if (this.cssVariableWatchers.has(property)) continue;

            // Only a plain name can be written into an `@property` rule. Anything else, such as `--name, fallback`, is
            // tracked without a rule so the attach still re-resolves it and a move into a shadow root still watches it.
            if (!CSS_VARIABLE_NAME.test(property)) {
                this.cssVariableWatchers.set(property, () => {});
                continue;
            }

            // Static mode registers the property on the window instead, as an `@property` rule would need a `<style>`.
            let styleElement: HTMLStyleElement | undefined;
            if (this.staticStyles == null) {
                styleElement = createStyleElement(this.styleNonce);
                styleElement.dataset.variableName = property;
                styleElement.textContent = `@property ${property} { syntax: '<color>'; inherits: true; initial-value: transparent; }`;
                this.element.prepend(styleElement);
            } else {
                registerColorProperty(this.agDocument.window, property, this.staticStyles.logger);
            }

            const sensorElement = createElement('div');
            sensorElement.style.setProperty('transition', `${property} 1ms`, 'important');
            this.rootElements['style-sensors'].element.appendChild(sensorElement);

            const handleTransitionEnd = () => {
                this.eventsHub.emit('chart:request-refresh', null);
            };
            sensorElement.addEventListener('transitionend', handleTransitionEnd);
            this.cssVariableWatchers.set(property, () => {
                sensorElement.removeEventListener('transitionend', handleTransitionEnd);
                sensorElement.remove();
                // A registration made in static mode stays for the life of the window.
                styleElement?.remove();
            });
        }
    }

    /** A container moved into another document needs the watched colours registered on that document's window. */
    private registerWatchedColorProperties() {
        if (this.staticStyles == null || this.shadowDocumentRoot != null) return;

        for (const property of this.cssVariableWatchers.keys()) {
            if (CSS_VARIABLE_NAME.test(property)) {
                registerColorProperty(this.agDocument.window, property, this.staticStyles.logger);
            }
        }
    }

    /** Static mode: warns once per root if the page's stylesheet is missing; never injects it. Re-checks on `update:settled`. */
    private checkStylesheet() {
        const { staticStyles, container } = this;
        if (staticStyles == null || this.skipCss || container?.isConnected !== true) return;

        const marker = enterpriseRegistry.styles == null ? CSS_LOADED_MARKER : ENTERPRISE_CSS_LOADED_MARKER;
        const root = container.getRootNode();
        let checks = stylesheetChecks.get(root);
        if (checks == null) {
            checks = new Map();
            stylesheetChecks.set(root, checks);
        }
        if (checks.has(marker)) return;

        if (this.readStylesheetMarkers(root, marker, staticStyles)) {
            checks.set(marker, { phase: 'settled' });
            return;
        }

        checks.set(marker, { phase: 'pending', owner: this });
        this.pendingStylesheetCheck = { checks, marker };
        const stopWaiting = this.eventsHub.on('update:settled', () => {
            stopWaiting();
            this.pendingStylesheetCheck = undefined;
            if (this.destroyed || checks.get(marker)?.phase !== 'pending') return;

            checks.set(marker, { phase: 'settled' });
            if (container.isConnected && !this.readStylesheetMarkers(root, marker, staticStyles)) {
                const file =
                    marker === CSS_LOADED_MARKER
                        ? 'ag-charts-community/css/ag-charts-community.css'
                        : 'ag-charts-enterprise/css/ag-charts-enterprise.css';
                staticStyles.logger.warn(
                    `injectStyles is false, but the AG Charts stylesheet is not loaded. Add ${file} to the page.`
                );
            }
        });
        this.cleanup.register(stopWaiting);
        // A chart attached after its updates settled gets no further update, so ask for the one that re-checks.
        this.eventsHub.emit('chart:request-refresh', null);
    }

    /** One `getComputedStyle` read: whether the marker is set, and the version warning when the stylesheet is stale. */
    private readStylesheetMarkers(
        root: Node,
        marker: string,
        { logger, version }: { logger: Logger; version: string }
    ): boolean {
        const computed = this.agDocument.getComputedStyle(this.element);
        if (computed.getPropertyValue(marker).trim() === '') return false;

        const cssVersion = computed
            .getPropertyValue(CSS_VERSION_MARKER)
            .trim()
            .replace(/^(["'])(.*)\1$/, '$2');
        if (cssVersion !== '' && cssVersion !== version && !staleStylesheetWarnings.has(root)) {
            staleStylesheetWarnings.add(root);
            logger.warn(
                `the loaded AG Charts stylesheet is version ${cssVersion}, but AG Charts is version ${version}. Load the stylesheet that matches this version.`
            );
        }
        return true;
    }

    /** A chart destroyed before its re-check hands the root back, so that another chart can check it. */
    private releaseStylesheetChecks() {
        const { checks, marker } = this.pendingStylesheetCheck ?? {};
        this.pendingStylesheetCheck = undefined;
        const check = checks?.get(marker!);
        if (check?.phase === 'pending' && check.owner === this) {
            checks!.delete(marker!);
        }
    }

    private updateCSSVariableWatchersShadowDOM(properties: Iterable<string>) {
        const shadowRoot = this.getShadowRoot() as HTMLElement | undefined;
        if (!shadowRoot || !('addEventListener' in shadowRoot)) return;

        // Minimal mode has no laid-out sensor container, so its watchers sit on the shadow root.
        const sensorParent = this.mode === 'normal' ? this.rootElements['style-sensors'].element : shadowRoot;
        for (const property of properties) {
            if (this.shadowCssVariableWatchers.has(property)) continue;

            // Unlike normal DOM, here we transition directly on the color property since we need to combine the style
            // and sensor into a single element.
            const styleElement = createElement('div');
            styleElement.style.color = `var(${property})`;
            styleElement.style.setProperty('transition', 'color 1ms', 'important');
            styleElement.dataset.variableName = property;
            sensorParent.prepend(styleElement);

            const handleTransitionEnd = () => {
                this.eventsHub.emit('chart:request-refresh', null);
            };
            styleElement.addEventListener('transitionend', handleTransitionEnd);
            this.shadowCssVariableWatchers.set(property, () => {
                styleElement.removeEventListener('transitionend', handleTransitionEnd);
                styleElement.remove();
            });
        }
    }

    private removeCSSVariableWatchers() {
        for (const watchers of [this.cssVariableWatchers, this.shadowCssVariableWatchers]) {
            for (const removeWatcher of watchers.values()) {
                removeWatcher();
            }
            watchers.clear();
        }
    }

    private updateContainerClassName() {
        const { element, containerSize, minWidth, minHeight, autoWidth, autoHeight } = this;
        // The canvas is centred in this box, which offsets the chart whenever the two disagree. On
        // an auto size that disagreement is only ever an unreconciled size, so align to the start.
        element.classList.toggle(
            CONTAINER_MODIFIERS.safeHorizontal,
            containerSize != null && (autoWidth || minWidth >= containerSize.width)
        );
        element.classList.toggle(
            CONTAINER_MODIFIERS.safeVertical,
            containerSize != null && (autoHeight || minHeight >= containerSize.height)
        );
    }
}
