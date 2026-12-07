import { createElementId } from '../identity/id';
import {
    type BaseAttributeTypeMap,
    type StrictHTMLElement,
    setAttribute,
    setAttributes,
    setElementStyle,
} from './attributeUtil';
import { createElement } from './domElements';

type SwapChainEventMap = { focus: FocusEvent; blur: FocusEvent; swap: HTMLElement };

/**
 * The most reliable way to assertively announcer label changes on an element is
 * to fire a focus() change.  Therefore, this class uses a roving tab index on
 * two identical divs to accomplish this.
 */
export class FocusSwapChain {
    private label1: StrictHTMLElement;
    private label2: StrictHTMLElement;
    /** Created on the first description, so a swap chain that never has one keeps its element ids. */
    private descriptions?: [StrictHTMLElement, StrictHTMLElement];
    private inactiveAnnouncer: HTMLElement & { tabIndex: 0 | -1 };
    private activeAnnouncer: HTMLElement & { tabIndex: 0 | -1 };

    private focusOptions?: FocusOptions;
    private hasFocus = false;
    private skipDispatch = false;

    private readonly listeners: { [K in keyof SwapChainEventMap]: ((e: SwapChainEventMap[K]) => unknown)[] } = {
        blur: [],
        focus: [],
        swap: [],
    };
    private readonly onBlur = (e: FocusEvent) => {
        setElementStyle(e.target as HTMLElement, 'pointer-events', undefined);
        return !this.skipDispatch && this.dispatch('blur', e);
    };
    private readonly onFocus = (e: FocusEvent) => {
        setElementStyle(e.target as HTMLElement, 'pointer-events', 'auto');
        return !this.skipDispatch && this.dispatch('focus', e);
    };

    private createHiddenText(initialAltText: string) {
        const label = createElement('div');
        setAttribute(label, 'id', createElementId());
        setElementStyle(label, 'display', 'none');
        label.textContent = initialAltText;
        return label as StrictHTMLElement;
    }

    private createAnnouncer(role: BaseAttributeTypeMap['role']) {
        const announcer = createElement('div');
        announcer.role = role;
        announcer.className = 'ag-charts-swapchain';
        announcer.addEventListener('blur', this.onBlur);
        announcer.addEventListener('focus', this.onFocus);
        return announcer as typeof announcer & { tabIndex: 0 | -1 };
    }

    constructor(parent: HTMLElement, announcerRole: BaseAttributeTypeMap['role'], initialAltText: string) {
        this.label1 = this.createHiddenText(initialAltText);
        this.label2 = this.createHiddenText(initialAltText);
        this.activeAnnouncer = this.createAnnouncer(announcerRole);
        this.inactiveAnnouncer = this.createAnnouncer(announcerRole);

        setAttribute(this.activeAnnouncer, 'tabindex', 0);
        parent.append(this.label1, this.label2, this.activeAnnouncer, this.inactiveAnnouncer);
        this.swap(initialAltText);
    }

    destroy() {
        for (const announcer of [this.activeAnnouncer, this.inactiveAnnouncer]) {
            announcer.removeEventListener('blur', this.onBlur);
            announcer.removeEventListener('focus', this.onFocus);
            announcer.remove();
        }
    }

    focus(opts?: FocusOptions) {
        this.focusOptions = opts;
        this.activeAnnouncer.focus(opts);
        this.focusOptions = undefined;
    }

    /** `description` is announced after `newLabel`, through `aria-describedby`. */
    update(newLabel: string, description?: string) {
        this.skipDispatch = true;
        this.swap(newLabel, description);
        if (this.hasFocus) {
            this.activeAnnouncer.focus(this.focusOptions);
        }
        this.skipDispatch = false;
    }

    addListener<T extends keyof SwapChainEventMap>(type: T, handler: (param: SwapChainEventMap[T]) => unknown): void {
        this.listeners[type].push(handler);
        if (type === 'swap') {
            const swapHandler = handler as (p: SwapChainEventMap['swap']) => unknown;
            swapHandler(this.activeAnnouncer);
        }
    }

    private dispatch<T extends keyof SwapChainEventMap>(type: T, param: SwapChainEventMap[T]) {
        if (type === 'focus') this.hasFocus = true;
        else if (type === 'blur') this.hasFocus = false;
        for (const fn of this.listeners[type]) {
            fn(param);
        }
    }

    private swap(newLabel: string, description?: string) {
        const userTabIndex = this.activeAnnouncer.tabIndex;
        const hasDescription = description != null && description !== '';
        this.label2.textContent = newLabel;
        if (hasDescription && this.descriptions == null) {
            this.descriptions = [this.createHiddenText(''), this.createHiddenText('')];
            this.label2.after(...this.descriptions);
        }
        if (this.descriptions != null) {
            const [description1, description2] = this.descriptions;
            description2.textContent = hasDescription ? description : '';
            this.descriptions = [description2, description1];
        }
        const activeDescriptionId = hasDescription ? this.descriptions?.[0].id : undefined;

        [this.inactiveAnnouncer, this.activeAnnouncer] = [this.activeAnnouncer, this.inactiveAnnouncer];
        [this.label1, this.label2] = [this.label2, this.label1];
        setAttributes(this.inactiveAnnouncer, {
            'aria-labelledby': this.label1.id,
            'aria-describedby': undefined,
            'aria-hidden': true,
            tabindex: undefined,
        });
        setAttributes(this.activeAnnouncer, {
            'aria-labelledby': this.label1.id,
            'aria-describedby': activeDescriptionId,
            'aria-hidden': false,
            tabindex: userTabIndex,
        });

        this.dispatch('swap', this.activeAnnouncer);
    }
}
