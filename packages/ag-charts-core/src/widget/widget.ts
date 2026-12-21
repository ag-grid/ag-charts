import type { TextAlign } from 'ag-charts-types';

import type { BaseAttributeTypeMap, BaseStyleTypeMap } from '../dom/attributeUtil';
import { getAttribute, setAttribute, setElementStyle, setElementStyles } from '../dom/attributeUtil';
import { containsFocus, getElementBBox, isFocused, setElementBBox } from '../dom/domUtil';
import { isNode } from '../dom/globalsProxy';
import type { BoxBounds } from '../geometry/boxBounds';
import type { ElementID } from '../identity/idBranding';
import type { Point } from '../types/scene';
import type {
    CanvasOrigin,
    WidgetAddListenerOptions,
    WidgetEvent,
    WidgetEventMap,
    WidgetEventMap_Internal,
} from './widgetEvents';
import { WidgetEventUtil } from './widgetEvents';
import { WidgetListenerHTML } from './widgetListenerHTML';
import { WidgetListenerInternal } from './widgetListenerInternal';

type EvType = keyof WidgetEventMap;
type EvListener<T extends EvType, C> = (ev: WidgetEventMap[T], current: C) => unknown;
type EvListenerUnknown<C> = (ev: unknown, current: C) => unknown;
type EvOpts<K extends EvType> = WidgetAddListenerOptions<K>;

type SourceTarget = { readonly sourceEvent: { readonly target: EventTarget | null } };

interface IWidget<TElement extends HTMLElement> {
    index: number;
    domIndex?: number;
    parent?: Widget;
    destroy(): void;
    getElement(): TElement;
}

export type BeforeWidget<T extends IWidget<HTMLElement>> = T & { domIndex: number };

function removeInlineStyle(style: CSSStyleDeclaration, property: string) {
    if (style.getPropertyValue(property) !== '') style.removeProperty(property);
}

enum WidgetLifetime {
    LIVE,
    DESTROYING,
    DESTROYED,
}

abstract class WidgetBounds<TElement extends HTMLElement> {
    protected elemContainer?: HTMLDivElement;
    // OPTIMIZATION: callers set bounds on every render, so bounds equal to the last ones skip the style writes. Every
    // other writer of these styles must call `invalidateBounds()`.
    private lastBounds?: Partial<BoxBounds>;

    constructor(protected readonly elem: TElement) {}

    setBounds(bounds: Partial<BoxBounds>): void {
        const { lastBounds } = this;
        if (
            lastBounds != null &&
            lastBounds.x === bounds.x &&
            lastBounds.y === bounds.y &&
            lastBounds.width === bounds.width &&
            lastBounds.height === bounds.height
        ) {
            return;
        }
        this.lastBounds = { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height };
        setElementBBox(this.elemContainer ?? this.elem, bounds);
    }

    /** Makes the next `setBounds()` write its bounds, after the styles it writes were changed some other way. */
    protected invalidateBounds() {
        this.lastBounds = undefined;
    }

    getBounds(): BoxBounds {
        return getElementBBox(this.elemContainer ?? this.elem);
    }

    /** Removes the inline width that `setBounds()` wrote, so `getBounds()` reports the rendered width. */
    clearWidth(): void {
        this.invalidateBounds();
        setElementStyle(this.elemContainer ?? this.elem, 'width', undefined);
    }

    protected static setElementContainer(widget: WidgetBounds<HTMLElement>, elemContainer: HTMLDivElement) {
        const currentBounds = widget.getBounds();
        setElementBBox(elemContainer, currentBounds);
        setElementStyles(widget.elem, { width: '100%', height: '100%' });
        widget.invalidateBounds();
        widget.elem.remove();
        widget.elemContainer = elemContainer;
        widget.elemContainer.replaceChildren(widget.elem);
    }
}

export abstract class Widget<
    TElement extends HTMLElement = HTMLElement,
    TChildWidget extends IWidget<HTMLElement> = IWidget<HTMLElement>,
>
    extends WidgetBounds<TElement>
    implements IWidget<TElement>
{
    public index: number = Number.NaN;
    // WARNING (not implemented): setting domIndex will not move it in the DOM. This property is currently only used
    // when adding child widgets.
    public domIndex?: number;
    public parent?: Widget;

    protected readonly children: TChildWidget[] = [];
    protected htmlListener?: WidgetListenerHTML;
    protected internalListener?: WidgetListenerInternal;
    private canvasOrigin?: CanvasOrigin;
    // How the browser serialised a written style value that does not read back as written (e.g. a number with reduced
    // precision), keyed by property. It maps a value to its serialisation, so it stays right whoever writes the style.
    private serialisedStyles?: Map<string, { value: string; serialised: string }>;
    // Likewise for `setRotation()`, keyed by its numbers so that an unchanged rotation formats no strings.
    private serialisedRotation?: {
        angle: number;
        originX: number;
        originY: number;
        transform: string;
        transformOrigin: string;
    };
    private lifetime = WidgetLifetime.LIVE;
    public destroyListener?: () => void; // Temporary fix for RTI-2977

    protected abstract destructor(): void;

    /** Writes the inline style `property`, or removes it when `value` is `undefined`, unless it already has that value. */
    protected setStyleIfChanged(property: string, value: string | undefined) {
        const { style } = this.elem;
        if (value == null) {
            removeInlineStyle(style, property);
            return;
        }
        // Comparing with the element, not a copy of the last write, keeps this right whoever wrote last; reading the
        // inline style does not force a layout.
        const current = style.getPropertyValue(property);
        if (current === value) return;
        const known = this.serialisedStyles?.get(property);
        if (known?.value === value && known.serialised === current) return;
        style.setProperty(property, value);
        const serialised = style.getPropertyValue(property);
        if (serialised !== value) {
            this.serialisedStyles ??= new Map();
            this.serialisedStyles.set(property, { value, serialised });
        }
    }

    protected setAttributeIfChanged<A extends keyof BaseAttributeTypeMap>(
        name: A,
        value: BaseAttributeTypeMap[A] | undefined
    ) {
        const next = value == null || value === '' ? null : value.toString();
        if (this.elem.getAttribute(name) !== next) setAttribute(this.elem, name, value);
    }

    set id(elementId: ElementID | undefined) {
        this.setAttributeIfChanged('id', elementId);
    }

    get id(): ElementID | undefined {
        return getAttribute(this.elem, 'id');
    }

    getElement(): TElement {
        return this.elem;
    }

    setCanvasOrigin(origin: CanvasOrigin | undefined): void {
        this.canvasOrigin = origin;
    }

    getCanvasOrigin(): CanvasOrigin | undefined {
        return this.canvasOrigin ?? this.parent?.getCanvasOrigin();
    }

    getBoundingClientRect(): DOMRect {
        return this.elem.getBoundingClientRect();
    }

    get clientWidth(): number {
        return this.elem.clientWidth;
    }

    get clientHeight(): number {
        return this.elem.clientHeight;
    }

    get offsetWidth(): number {
        return this.elem.offsetWidth;
    }

    get offsetHeight(): number {
        return this.elem.offsetHeight;
    }

    /** Destroys this widget and every child widget. Calls after the first do nothing. */
    public readonly destroy = (): void => {
        if (this.lifetime !== WidgetLifetime.LIVE) return;
        this.lifetime = WidgetLifetime.DESTROYING;
        this.nonReentrantDestruction();
        this.lifetime = WidgetLifetime.DESTROYED;
    };

    /** Whether `destroy()` has started, including while it is still running. A destroyed widget must not be reused. */
    isDestroyed(): boolean {
        return this.lifetime !== WidgetLifetime.LIVE;
    }

    private nonReentrantDestruction() {
        this.destroyListener?.();
        this.destroyListener = undefined;
        this.destructor();
        this.remove();
        for (const child of this.children) {
            child.parent = undefined;
            child.destroy();
        }
        this.children.length = 0;
        this.internalListener?.destroy();
        this.htmlListener?.destroy(this);
    }

    remove(): void {
        this.elem.remove();
        this.elemContainer?.remove();
        this.parent?.removeChildWidget(this);
    }

    setHidden(hidden: boolean): void {
        this.setStyleIfChanged('display', hidden ? 'none' : undefined);
    }

    isHidden(): boolean {
        const { defaultView } = this.elem.ownerDocument;
        return defaultView?.getComputedStyle(this.elem).display === 'none';
    }

    setCursor(cursor: BaseStyleTypeMap['cursor'] | undefined) {
        this.setStyleIfChanged('cursor', cursor);
    }

    setTextContent(textContent = '') {
        // Writing `textContent` also replaces child elements, so only text-only content can skip the write.
        if (this.elem.childElementCount === 0 && this.elem.textContent === textContent) return;
        this.elem.textContent = textContent;
    }

    getTextContent(): string {
        return this.elem.textContent ?? '';
    }

    /**
     * Sets the text through `innerText`, which renders each line break in `text` as a `<br>`. `setTextContent` keeps
     * line breaks as plain characters, which collapse to spaces under normal white-space rules.
     */
    setInnerText(text: string) {
        this.elem.innerText = text;
    }

    /** Sets the inline `opacity`, from 0 (transparent) to 1 (opaque), or removes it when `undefined`. */
    setOpacity(opacity: number | undefined) {
        this.setStyleIfChanged('opacity', opacity == null ? undefined : String(opacity));
    }

    setAriaRole(role: BaseAttributeTypeMap['role'] | undefined) {
        this.setAttributeIfChanged('role', role);
    }

    setAriaDescribedBy(ariaDescribedBy: BaseAttributeTypeMap['aria-describedby'] | undefined) {
        this.setAttributeIfChanged('aria-describedby', ariaDescribedBy);
    }

    setAriaHidden(ariaHidden: BaseAttributeTypeMap['aria-hidden'] | undefined) {
        this.setAttributeIfChanged('aria-hidden', ariaHidden);
    }

    setAriaLabel(ariaLabel: BaseAttributeTypeMap['aria-label'] | undefined) {
        this.setAttributeIfChanged('aria-label', ariaLabel);
    }

    setAriaExpanded(ariaExpanded: BaseAttributeTypeMap['aria-expanded'] | undefined) {
        this.setAttributeIfChanged('aria-expanded', ariaExpanded);
    }

    setAriaControls(ariaControls: BaseAttributeTypeMap['aria-controls'] | undefined) {
        this.setAttributeIfChanged('aria-controls', ariaControls);
    }

    setAriaHasPopup(ariaHasPopup: BaseAttributeTypeMap['aria-haspopup'] | undefined) {
        this.setAttributeIfChanged('aria-haspopup', ariaHasPopup);
    }

    setAriaChecked(ariaChecked: BaseAttributeTypeMap['aria-checked'] | undefined) {
        this.setAttributeIfChanged('aria-checked', ariaChecked);
    }

    setAriaCurrent(ariaCurrent: BaseAttributeTypeMap['aria-current'] | undefined) {
        this.setAttributeIfChanged('aria-current', ariaCurrent);
    }

    /** An empty string stops the `title` being announced as the description. */
    setAriaDescription(ariaDescription: string | undefined) {
        if (ariaDescription == null) {
            this.elem.removeAttribute('aria-description');
        } else if (this.elem.getAttribute('aria-description') !== ariaDescription) {
            this.elem.setAttribute('aria-description', ariaDescription);
        }
    }

    setAriaPressed(ariaPressed: BaseAttributeTypeMap['aria-pressed'] | undefined) {
        this.setAttributeIfChanged('aria-pressed', ariaPressed);
    }

    setAriaSelected(ariaSelected: BaseAttributeTypeMap['aria-selected'] | undefined) {
        this.setAttributeIfChanged('aria-selected', ariaSelected);
    }

    setAriaLabelledBy(ariaLabelledBy: BaseAttributeTypeMap['aria-labelledby'] | undefined) {
        this.setAttributeIfChanged('aria-labelledby', ariaLabelledBy);
    }

    /** Sets the `title` attribute (the native tooltip), or removes it when `undefined` or empty. */
    setTitle(title: BaseAttributeTypeMap['title'] | undefined) {
        this.setAttributeIfChanged('title', title);
    }

    /**
     * Sets a `data-*` attribute through `dataset`, or removes it when `value` is `undefined`.
     * @param name - The camelCase `dataset` key, e.g. `popoverId` for `data-popover-id`.
     */
    setData(name: string, value: string | undefined) {
        if (this.elem.dataset[name] === value) return;
        if (value === undefined) {
            delete this.elem.dataset[name];
        } else {
            this.elem.dataset[name] = value;
        }
    }

    /** Positions the element with a CSS `translate()` transform, in CSS pixels, replacing any existing transform. */
    setTranslate(x: number, y: number) {
        this.setStyleIfChanged('transform', `translate(${x}px, ${y}px)`);
    }

    /** Sets the inline `transition-duration` in milliseconds, or removes it when `undefined`. */
    setTransitionDuration(ms: number | undefined) {
        this.setStyleIfChanged('transition-duration', ms == null ? undefined : `${ms}ms`);
    }

    /**
     * Rotates the element clockwise by `angle` radians about (`originX`, `originY`), in CSS pixels from its top-left
     * corner, or removes the rotation when `angle` is `undefined`. Replaces any transform from `setTranslate()`.
     */
    setRotation(angle: number | undefined, originX = 0, originY = 0) {
        const { style } = this.elemContainer ?? this.elem;
        if (angle == null) {
            removeInlineStyle(style, 'transform');
            removeInlineStyle(style, 'transform-origin');
            return;
        }
        const known = this.serialisedRotation;
        if (
            known?.angle === angle &&
            known.originX === originX &&
            known.originY === originY &&
            style.transform === known.transform &&
            style.transformOrigin === known.transformOrigin
        ) {
            return;
        }
        style.setProperty('transform', `rotate(${angle}rad)`);
        style.setProperty('transform-origin', `${originX}px ${originY}px`);
        this.serialisedRotation = {
            angle,
            originX,
            originY,
            transform: style.transform,
            transformOrigin: style.transformOrigin,
        };
    }

    /** Sets the CSS `border-radius` in CSS pixels, or removes it when `undefined`. */
    setBorderRadius(radius: number | undefined) {
        this.setStyleIfChanged('border-radius', radius == null ? undefined : `${radius}px`);
    }

    /**
     * Moves the element through its inline `left`/`top`, in CSS pixels. An omitted coordinate keeps its current value.
     * Inline `right`/`bottom` are set to `unset` so they cannot pull against the new position.
     */
    setCssOffset(position: Partial<Point>) {
        this.invalidateBounds();
        this.setStyleIfChanged('right', 'unset');
        this.setStyleIfChanged('bottom', 'unset');
        if (position.x != null) this.setStyleIfChanged('left', `${position.x}px`);
        if (position.y != null) this.setStyleIfChanged('top', `${position.y}px`);
    }

    /** Sets the inline `min-width` in CSS pixels, or removes it when `undefined`. */
    setMinWidth(minWidth: number | undefined) {
        this.setStyleIfChanged('min-width', minWidth == null ? undefined : `${minWidth}px`);
    }

    /** Sets the inline `width` in CSS pixels, or removes it when `undefined`. */
    setWidth(width: number | undefined) {
        this.invalidateBounds();
        if (width == null) {
            this.elem.style.removeProperty('width');
        } else {
            this.elem.style.setProperty('width', `${width}px`);
        }
    }

    /** Sets the inline `max-width` in CSS pixels, or removes it when `undefined`. */
    setMaxWidth(maxWidth: number | undefined) {
        this.setStyleIfChanged('max-width', maxWidth == null ? undefined : `${maxWidth}px`);
    }

    /** Sets the inline `text-align`, or removes it when `undefined`. */
    setTextAlign(textAlign: TextAlign | undefined) {
        this.setStyleIfChanged('text-align', textAlign);
    }

    setInnerHTML(html: string) {
        this.elem.innerHTML = html;
    }

    /** Sets the CSS `position` property, or removes it when `undefined`. */
    setCSSPosition(position: BaseStyleTypeMap['position'] | undefined) {
        this.setStyleIfChanged('position', position);
    }

    setPointerEvents(pointerEvents: BaseStyleTypeMap['pointer-events'] | undefined) {
        this.setStyleIfChanged('pointer-events', pointerEvents);
    }

    setTouchAction(touchAction: BaseStyleTypeMap['touch-action'] | undefined) {
        // Assign via camelCase — jsdom silently drops `style.setProperty('touch-action', …)`.
        const { style } = this.elem;
        const value = touchAction ?? '';
        if (style.touchAction !== value) style.touchAction = value;
    }

    setCSSVariable(key: `--${string}`, value: string | null) {
        this.setStyleIfChanged(key, value ?? undefined);
    }

    isDisabled() {
        return getAttribute(this.elem, 'aria-disabled', false);
    }

    containsTarget(event: SourceTarget) {
        return isNode(event.sourceEvent.target) && this.elem.contains(event.sourceEvent.target);
    }

    /** Whether the event was dispatched to this widget's own element, excluding its descendants. */
    isEventTarget(event: Pick<WidgetEvent, 'sourceEvent'>): boolean {
        return event.sourceEvent.target === this.elem;
    }

    /** Whether the event is being handled by a listener on this widget's own element. */
    isEventCurrentTarget(event: Pick<WidgetEvent, 'sourceEvent'>): boolean {
        return event.sourceEvent.currentTarget === this.elem;
    }

    /**
     * Whether `other`'s element is this widget's element or one of its DOM descendants. This checks the DOM, not the
     * widget tree.
     */
    contains(other: Pick<Widget, 'getElement'>): boolean {
        return this.elem.contains(other.getElement());
    }

    /** Whether this widget's element is the active element of its document or shadow root. */
    isFocused(): boolean {
        return isFocused(this.elem);
    }

    /** Whether the focus is on this widget's element or one of its descendants. */
    containsFocus(): boolean {
        return containsFocus(this.elem);
    }

    /** Whether the pointer is over this widget's element (the CSS `:hover` state). */
    isHovered(): boolean {
        return this.elem.matches(':hover');
    }

    /** Whether this widget's element has keyboard-visible focus (the CSS `:focus-visible` state). */
    isFocusVisible(): boolean {
        return this.elem.matches(':focus-visible');
    }

    hasPopup(): boolean {
        const ariaHasPopup = getAttribute(this.elem, 'aria-haspopup');
        return ariaHasPopup !== undefined && ariaHasPopup !== 'false';
    }

    private parseFloat(s: string) {
        return s === '' ? 0 : Number.parseFloat(s);
    }
    cssLeft(): number {
        return this.parseFloat(this.elem.style.left);
    }
    cssTop(): number {
        return this.parseFloat(this.elem.style.top);
    }
    cssWidth(): number {
        return this.parseFloat(this.elem.style.width);
    }
    cssHeight(): number {
        return this.parseFloat(this.elem.style.height);
    }

    focus(opts?: Parameters<HTMLElement['focus']>[0]): void {
        this.elem.focus(opts);
    }

    setFocusOverride(focus: boolean | undefined) {
        this.setAttributeIfChanged('data-focus-override', focus);
    }

    setPreventsDefault(preventDefault: boolean) {
        this.setAttributeIfChanged('data-preventdefault', preventDefault);
    }

    setTabIndex(tabIndex: BaseAttributeTypeMap['tabindex'] | undefined) {
        this.setAttributeIfChanged('tabindex', tabIndex);
    }

    /**
     * Appends `child`. A widget has one parent: a child of another widget is removed from that widget first, and a
     * child of this widget is moved to the end, as DOM `appendChild()` does.
     */
    addChild(child: TChildWidget) {
        if (child.parent === this) {
            this.repositionChild(child, 'end');
            return;
        }
        this.detachFromOtherParent(child);
        this.addChildToDOM(child, this.getBefore(child));
        this.children.push(child);
        child.index = this.children.length - 1;
        child.parent = this;
        this.onChildAdded(child);
    }

    /**
     * Makes `child` the last child of this widget in the widget tree only: its element stays where it is in the DOM.
     * Only for wrapping elements that are already in place; use `addChild()` otherwise.
     */
    protected adoptChild(child: TChildWidget) {
        if (child.parent != null) {
            throw new Error('AG Charts - cannot adopt a widget that already has a parent');
        }
        this.children.push(child);
        child.index = this.children.length - 1;
        child.parent = this;
        this.onChildAdded(child);
    }

    removeChildWidget(child: TChildWidget) {
        const i = this.children.indexOf(child);
        if (i < 0) return;
        this.children.splice(i, 1);
        for (let j = i; j < this.children.length; j++) {
            this.children[j].index = j;
        }
        child.parent = undefined;
        this.removeChildFromDOM(child);
        // `child.index` still holds its old position here, for subclasses that track one.
        this.onChildRemoved(child);
        child.index = Number.NaN;
    }

    moveChild(child: TChildWidget, domIndex: number) {
        if (child.domIndex === domIndex) return;

        child.domIndex = domIndex;
        this.removeChildFromDOM(child);
        this.addChildToDOM(child, this.getBefore(child));
    }

    /** Inserts `child` first. Like `addChild()`, this removes it from any other parent, or moves a current child. */
    prependChild(child: TChildWidget) {
        if (child.parent === this) {
            this.repositionChild(child, 'start');
            return;
        }
        this.detachFromOtherParent(child);
        this.addChildToDOM(child, this.children.at(0));
        for (const c of this.children) {
            c.index++;
        }
        this.children.unshift(child);
        child.index = 0;
        child.parent = this;
        this.onChildAdded(child);
    }

    /**
     * Inserts `child` directly after `reference`, a current child, in the widget tree and the DOM. Like `addChild()`,
     * this removes it from any other parent, or moves a current child. `domIndex` is not consulted.
     */
    protected addChildAfter(child: TChildWidget, reference: TChildWidget) {
        if (reference.parent !== this || child === reference) {
            throw new Error('AG Charts - the reference must be another child of this widget');
        }
        const { children } = this;
        const fromIndex = child.parent === this ? children.indexOf(child) : -1;
        if (fromIndex < 0) {
            this.detachFromOtherParent(child);
        } else {
            children.splice(fromIndex, 1);
            this.removeChildFromDOM(child);
        }
        const toIndex = children.indexOf(reference) + 1;
        children.splice(toIndex, 0, child);
        const [low, high] =
            fromIndex < 0
                ? [toIndex, children.length - 1]
                : [Math.min(fromIndex, toIndex), Math.max(fromIndex, toIndex)];
        for (let i = low; i <= high; i++) {
            children[i].index = i;
        }
        const next = children.at(toIndex + 1);
        if (next == null) {
            reference.getElement().insertAdjacentElement('afterend', child.getElement());
        } else {
            this.addChildToDOM(child, next);
        }
        if (fromIndex < 0) {
            child.parent = this;
            this.onChildAdded(child);
        } else {
            this.onChildMoved(child, fromIndex);
        }
    }

    private detachFromOtherParent(child: TChildWidget) {
        child.parent?.removeChildWidget(child);
    }

    /** Moves a current child to the start or end of `children` and repositions its element to match. */
    private repositionChild(child: TChildWidget, to: 'start' | 'end') {
        const { children } = this;
        const fromIndex = children.indexOf(child);
        children.splice(fromIndex, 1);
        if (to === 'start') {
            children.unshift(child);
        } else {
            children.push(child);
        }
        const [low, high] = to === 'start' ? [0, fromIndex] : [fromIndex, children.length - 1];
        for (let i = low; i <= high; i++) {
            children[i].index = i;
        }
        this.removeChildFromDOM(child);
        this.addChildToDOM(child, to === 'start' ? children[1] : this.getBefore(child));
        this.onChildMoved(child, fromIndex);
    }

    iterateChildren(): Iterable<TChildWidget> {
        return this.children;
    }

    addClass(...tokens: string[]) {
        const { classList } = this.elem;
        for (const token of tokens) {
            if (!classList.contains(token)) {
                classList.add(...tokens);
                return;
            }
        }
    }

    removeClass(...tokens: string[]) {
        const { classList } = this.elem;
        for (const token of tokens) {
            if (classList.contains(token)) {
                classList.remove(...tokens);
                return;
            }
        }
    }

    /** With `force`, this does nothing when the class is already in that state; without it, the class always flips. */
    toggleClass(token: string, force?: boolean) {
        this.elem.classList.toggle(token, force);
    }

    /**
     * Moves `sibling`'s element into the DOM immediately after this widget's element. Only the DOM changes: the widget
     * tree is not updated, so `sibling` keeps its current `parent` (if any).
     */
    insertSiblingAfter(sibling: Pick<Widget, 'getElement'>): void {
        this.elem.insertAdjacentElement('afterend', sibling.getElement());
    }

    protected appendOrInsert(child: HTMLElement, before: TChildWidget | undefined) {
        if (before) {
            before.getElement().insertAdjacentElement('beforebegin', child);
        } else {
            this.elem.appendChild(child);
        }
    }

    protected addChildToDOM(child: TChildWidget, before: TChildWidget | undefined) {
        this.appendOrInsert(child.getElement(), before);
    }

    protected removeChildFromDOM(child: TChildWidget): void {
        child.getElement().remove();
    }

    protected onChildAdded(_child: TChildWidget): void {}
    protected onChildRemoved(_child: TChildWidget): void {}
    protected onChildMoved(_child: TChildWidget, _fromIndex: number): void {}

    private getBefore({ domIndex }: TChildWidget) {
        type R = BeforeWidget<TChildWidget>;

        if (domIndex === undefined) return undefined;
        return this.children
            .filter((child): child is R => child.domIndex !== undefined && child.domIndex > domIndex)
            .reduce<R | undefined>((prev, curr) => (!prev || curr.domIndex < prev.domIndex ? curr : prev), undefined);
    }

    addListener<K extends EvType>(type: K, listener: EvListener<K, typeof this>, options?: EvOpts<K>): () => void;
    addListener<K extends EvType>(type: K, listener: EvListenerUnknown<typeof this>, options?: EvOpts<K>): () => void {
        if (WidgetEventUtil.isHTMLEvent(type)) {
            this.htmlListener ??= new WidgetListenerHTML();
            this.htmlListener.add(type, this, listener, options);
        } else {
            this.internalListener ??= new WidgetListenerInternal(this.onDispatch.bind(this));
            this.internalListener.add(type, this, listener);
        }
        return () => this.removeListener(type, listener, options);
    }

    removeListener<K extends EvType>(type: K, listener: EvListener<K, typeof this>, options?: EvOpts<K>): void;
    removeListener<K extends EvType>(type: K, listener: EvListenerUnknown<typeof this>, options?: EvOpts<K>): void {
        if (WidgetEventUtil.isHTMLEvent(type)) {
            this.htmlListener?.remove(type, this, listener, options);
        } else {
            this.internalListener?.remove(type, this, listener);
        }
    }

    setDragTouchEnabled(dragTouchEnabled: boolean) {
        this.internalListener ??= new WidgetListenerInternal(this.onDispatch.bind(this));
        this.internalListener.dragTouchEnabled = dragTouchEnabled;
    }

    private onDispatch<K extends keyof WidgetEventMap_Internal>(type: K, event: WidgetEventMap_Internal[K]) {
        // Handle event bubbling for drag events.
        if (!event.sourceEvent?.bubbles) return;
        let { parent } = this;
        while (parent != null) {
            const { internalListener } = parent;
            if (internalListener != null) {
                const parentEvent = { ...event, ...WidgetEventUtil.calcCurrentXY(parent, event) };
                internalListener.dispatch(type, parent, parentEvent);
            }
            parent = parent.parent;
        }
    }
}
