// The Angular counterparts of the React demo's Radix UI wrappers (ui.tsx) and of the Radix Tabs the
// workspace is laid out with, styled via procurement.css. Each renders the DOM Radix renders (same
// elements, classes, roles and data-* state attributes) and follows Radix's pointer and keyboard
// behaviour: the roving focus of the tabs list and the toggle group, and the select's typeahead,
// focus handling and dismissal, with the Angular CDK overlay holding the select's listbox.
import {
    CdkConnectedOverlay,
    CdkOverlayOrigin,
    type ConnectedOverlayPositionChange,
    type ConnectedPosition,
} from '@angular/cdk/overlay';
import {
    Component,
    DestroyRef,
    Directive,
    ElementRef,
    TemplateRef,
    ViewContainerRef,
    afterNextRender,
    computed,
    contentChildren,
    effect,
    inject,
    input,
    linkedSignal,
    model,
    output,
    signal,
    viewChild,
    viewChildren,
} from '@angular/core';

/**
 * Mounts its content once the first render of the page has completed, as React mounts a chart: the
 * React wrapper creates its chart in a layout effect, after the whole tree has been committed, so
 * the chart measures its container with every sibling laid out. An Angular child component's
 * `ngAfterViewInit` runs as soon as its own view is checked, before later siblings have rendered
 * their bound content, so a chart created there can measure a container whose height a later
 * sibling still changes. A container at a fractional width then snaps differently, and the port's
 * canvas comes out a pixel narrower than the reference's. Every `<ag-charts>` and `<ag-gauge>` in the
 * port mounts through this so it is created in the same phase as its React counterpart.
 */
@Directive({ selector: '[pcAfterRender]' })
export class AfterRender {
    constructor() {
        const viewContainer = inject(ViewContainerRef);
        const template = inject(TemplateRef);
        afterNextRender(() => viewContainer.createEmbeddedView(template));
    }
}

/** A styled native button (Radix has no Button): `<button pcBtn>` gets `type="button"` and the `pc-btn` class. */
@Directive({
    selector: 'button[pcBtn]',
    host: { class: 'pc-btn', type: 'button' },
})
export class PcButton {}

export interface SelectOption {
    value: string;
    label: string;
}

let nextSelectId = 0;
let nextSelectItemId = 0;

const SELECT_POSITIONS: ConnectedPosition[] = [
    // Radix `position="popper"`, side bottom, align start, with the fallback above.
    { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top' },
    { originX: 'start', originY: 'top', overlayX: 'start', overlayY: 'bottom' },
];

const SELECT_OPEN_KEYS = [' ', 'Enter', 'ArrowUp', 'ArrowDown'];
const SELECT_SELECTION_KEYS = [' ', 'Enter'];
const SELECT_NAVIGATION_KEYS = ['ArrowUp', 'ArrowDown', 'Home', 'End'];
/** How long Radix's typeahead keeps what has been typed after the last character. */
const TYPEAHEAD_RESET_MS = 1000;

const hasModifier = (event: KeyboardEvent) => event.ctrlKey || event.altKey || event.metaKey;

/**
 * Radix's typeahead search (`useTypeaheadSearch`): characters typed within a second of each other
 * accumulate, and the search clears a second after the last. The trigger and the listbox each keep
 * one of their own.
 */
function createTypeahead() {
    let search = '';
    let timer: ReturnType<typeof setTimeout> | undefined;
    return {
        /** Whether a search is in progress, when Space extends it rather than opening or selecting. */
        get active() {
            return search !== '';
        },
        /** Add a typed character and return the search it makes. */
        add(key: string): string {
            search += key;
            clearTimeout(timer);
            timer = setTimeout(() => {
                search = '';
            }, TYPEAHEAD_RESET_MS);
            return search;
        },
    };
}

/**
 * Radix `findNextItem`: the first of `items` at or after `current` (wrapping round) whose label
 * starts with the search, case-insensitively. A run of one repeated character searches on that
 * character alone and skips `current`, so pressing it again cycles through the items starting with
 * it. Nothing is returned when the match is `current` itself.
 */
function findNextItem<T>(items: readonly T[], labelOf: (item: T) => string, search: string, current: T | undefined) {
    const repeated = search.length > 1 && Array.from(search).every((char) => char === search[0]);
    const needle = (repeated ? search[0] : search).toLowerCase();
    const start = Math.max(current ? items.indexOf(current) : -1, 0);
    let candidates = items.map((_, index) => items[(start + index) % items.length]);
    if (needle.length === 1) candidates = candidates.filter((item) => item !== current);
    const next = candidates.find((item) => labelOf(item).toLowerCase().startsWith(needle));
    return next !== current ? next : undefined;
}

/**
 * `aria-hidden`'s `hideOthers`, which Radix Select applies while its listbox is open: every element
 * under `document.body` that is not `target`, an `aria-live` region or a `script`, nor an ancestor
 * of one of those, gets `aria-hidden="true"` and a `data-aria-hidden` marker. Returns the undo.
 */
function hideOthers(target: HTMLElement): () => void {
    const kept = new Set<Element>([target, ...document.body.querySelectorAll('[aria-live], script')]);
    const ancestors = new Set<Node>();
    for (const element of kept) {
        for (let node = element.parentNode; node && !ancestors.has(node); node = node.parentNode) {
            ancestors.add(node);
        }
    }
    const hidden: { element: Element; wasHidden: boolean }[] = [];
    const hide = (parent: Element) => {
        for (const element of parent.children) {
            if (kept.has(element)) continue;
            if (ancestors.has(element)) {
                hide(element);
                continue;
            }
            const value = element.getAttribute('aria-hidden');
            const wasHidden = value !== null && value !== 'false';
            hidden.push({ element, wasHidden });
            element.setAttribute('data-aria-hidden', 'true');
            if (!wasHidden) element.setAttribute('aria-hidden', 'true');
        }
    };
    hide(document.body);
    return () => {
        for (const { element, wasHidden } of hidden) {
            if (!wasHidden) element.removeAttribute('aria-hidden');
            element.removeAttribute('data-aria-hidden');
        }
    };
}

/**
 * Radix `Select.Item`: a `role="option"` labelled by the span holding its text, `aria-selected`
 * while it is the value and has focus, `data-state` for the value and `data-highlighted` for focus.
 */
@Directive({
    selector: 'div[pcSelectItem]',
    exportAs: 'pcSelectItem',
    host: {
        role: 'option',
        tabindex: '-1',
        '[attr.aria-labelledby]': 'textId',
        '[attr.aria-selected]': 'selected() && focused()',
        '[attr.data-state]': "selected() ? 'checked' : 'unchecked'",
        '[attr.data-highlighted]': "focused() ? '' : null",
        '(focus)': 'focused.set(true)',
        '(blur)': 'focused.set(false)',
    },
})
export class SelectItem {
    readonly value = input.required<string>();
    readonly label = input.required<string>();
    readonly selected = input.required<boolean>();

    /** The id of the span holding the item's text, which labels it. */
    readonly textId = `pc-select-item-text-${nextSelectItemId++}`;
    readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    protected readonly focused = signal(false);

    focus(): void {
        this.element.focus({ preventScroll: true });
    }
}

/**
 * Radix `Label.Root` + `Select.Root`: a `<label>` host wrapping the label text and the combobox
 * trigger, with the listbox in an overlay while open. The React `Select` renders the bare trigger
 * when given no label; every select in this demo has one, so the label host is not optional here.
 * Pointer and keyboard behaviour follows Radix:
 * open on pointer down or Space/Enter/arrows, the selected item takes focus and `data-highlighted`
 * follows focus, arrows and Home/End move it, Space/Enter or pointer up select, Escape or a pointer
 * down outside closes and focus returns to the trigger. Typing searches the options: on the closed
 * trigger the value moves to the match, in the open listbox the match takes focus. While open, the
 * rest of the page is `aria-hidden` and takes no pointer events.
 */
@Component({
    selector: 'label[pcSelect]',
    imports: [CdkConnectedOverlay, CdkOverlayOrigin, SelectItem],
    host: { class: 'pc-labeled-select' },
    template: `
        <span>{{ label() }}</span>
        <button
            #trigger
            cdkOverlayOrigin
            type="button"
            role="combobox"
            [attr.aria-controls]="contentId"
            [attr.aria-expanded]="open()"
            aria-autocomplete="none"
            dir="ltr"
            [attr.data-state]="open() ? 'open' : 'closed'"
            class="pc-btn pc-select-trigger"
            [attr.aria-label]="ariaLabel()"
            (pointerdown)="onTriggerPointerdown($event)"
            (click)="onTriggerClick()"
            (keydown)="onTriggerKeydown($event)"
        >
            <span style="pointer-events: none;">{{ selectedLabel() }}</span>
            <span aria-hidden="true" class="pc-select-icon"
                ><svg
                    width="10"
                    height="10"
                    viewBox="0 0 10 10"
                    fill="currentColor"
                    aria-hidden="true"
                    focusable="false"
                >
                    <path d="M1 2.5h8L5 7.5z" /></svg
            ></span>
        </button>
        <ng-template
            cdkConnectedOverlay
            [cdkConnectedOverlayOrigin]="trigger"
            [cdkConnectedOverlayOpen]="open()"
            [cdkConnectedOverlayDisableClose]="true"
            [cdkConnectedOverlayOffsetY]="4"
            [cdkConnectedOverlayPositions]="positions"
            (positionChange)="onPositionChange($event)"
            (attach)="onAttach()"
            (detach)="onDetach()"
            (overlayKeydown)="onOverlayKeydown($event)"
        >
            <div
                #listbox
                role="listbox"
                [id]="contentId"
                data-state="open"
                [attr.data-side]="side()"
                data-align="start"
                dir="ltr"
                class="pc-portal pc-select-content"
                tabindex="-1"
                style="box-sizing: border-box; display: flex; flex-direction: column; outline: none; pointer-events: auto;"
                (keydown)="onListKeydown($event)"
            >
                <div role="presentation" style="position: relative; flex: 1 1 0%; overflow: auto;">
                    @for (option of options(); track option.value) {
                        <div
                            pcSelectItem
                            #item="pcSelectItem"
                            [value]="option.value"
                            [label]="option.label"
                            [selected]="option.value === value()"
                            class="pc-select-item"
                            (pointermove)="onItemPointermove($event, item)"
                            (pointerleave)="onItemPointerleave(item)"
                            (pointerup)="choose(option.value)"
                            (keydown)="onItemKeydown($event, option.value)"
                        >
                            <span [id]="item.textId">{{ option.label }}</span>
                        </div>
                    }
                </div>
            </div>
        </ng-template>
    `,
})
export class Select {
    readonly value = input.required<string>();
    readonly options = input.required<SelectOption[]>();
    readonly ariaLabel = input.required<string>();
    readonly label = input.required<string>();
    readonly valueChange = output<string>();

    protected readonly contentId = `pc-select-${nextSelectId++}`;
    protected readonly positions = SELECT_POSITIONS;
    protected readonly open = signal(false);
    /** The side of the trigger the listbox settled on: below unless it had to flip. */
    protected readonly side = signal<'bottom' | 'top'>('bottom');
    protected readonly selectedLabel = computed(
        () => this.options().find((option) => option.value === this.value())?.label
    );

    private readonly trigger = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');
    private readonly listbox = viewChild<ElementRef<HTMLElement>>('listbox');
    // The items live in the overlay, so they exist only while open.
    private readonly items = viewChildren(SelectItem);
    /** The value as last reported, ahead of the `value` input until the parent renders it back. */
    private readonly currentValue = linkedSignal(() => this.value());
    private readonly triggerTypeahead = createTypeahead();
    private readonly contentTypeahead = createTypeahead();
    // What last pressed the trigger: Radix opens on pointer down for a mouse, on click otherwise.
    private pointerType = 'touch';
    /** Undoes what opening did to the rest of the page: the hidden siblings and body pointer events. */
    private restorePage?: () => void;
    /** The pending hand-back of focus to the trigger after a close, cancelled on a reopen or destroy. */
    private focusTriggerTimer?: ReturnType<typeof setTimeout>;

    constructor() {
        inject(DestroyRef).onDestroy(() => {
            clearTimeout(this.focusTriggerTimer);
            this.restorePage?.();
        });
    }

    /**
     * Left mouse button only, and not with Control held (a macOS right click). Radix prevents the
     * default so the trigger does not take focus from the item the listbox focuses.
     */
    protected onTriggerPointerdown(event: PointerEvent): void {
        this.pointerType = event.pointerType;
        if (event.button === 0 && !event.ctrlKey && event.pointerType === 'mouse') {
            this.open.set(true);
            event.preventDefault();
        }
    }

    /** Reached by a label click (a mouse pointer down is prevented above): focus, and open for touch and pen. */
    protected onTriggerClick(): void {
        this.trigger().nativeElement.focus();
        if (this.pointerType !== 'mouse') this.open.set(true);
    }

    protected onTriggerKeydown(event: KeyboardEvent): void {
        const typingAhead = this.triggerTypeahead.active;
        // A character typed on the closed trigger moves the value to the option it matches.
        if (!hasModifier(event) && event.key.length === 1) {
            const options = this.options();
            const current = options.find((option) => option.value === this.currentValue());
            const search = this.triggerTypeahead.add(event.key);
            const next = findNextItem(options, (option) => option.label, search, current);
            if (next !== undefined) this.report(next.value);
        }
        // Space extends a search in progress rather than opening.
        if (typingAhead && event.key === ' ') return;
        if (SELECT_OPEN_KEYS.includes(event.key)) {
            this.open.set(true);
            event.preventDefault();
        }
    }

    protected choose(value: string): void {
        this.report(value);
        this.open.set(false);
    }

    private report(value: string): void {
        this.currentValue.set(value);
        this.valueChange.emit(value);
    }

    /**
     * Escape closes through `open`, as every other close does, rather than the overlay detaching
     * itself: a detach the binding never saw would leave it `true`, so a reopen before the next
     * render would not change it and the list would stay closed.
     */
    protected onOverlayKeydown(event: KeyboardEvent): void {
        if (event.key === 'Escape' && !event.shiftKey && !hasModifier(event)) {
            event.preventDefault();
            this.open.set(false);
        }
    }

    /** The mouse moving over an item focuses it; leaving hands focus back to the list. */
    protected onItemPointermove(event: PointerEvent, item: SelectItem): void {
        if (event.pointerType === 'mouse') item.focus();
    }

    protected onItemPointerleave(item: SelectItem): void {
        if (document.activeElement === item.element) this.listbox()?.nativeElement.focus({ preventScroll: true });
    }

    protected onItemKeydown(event: KeyboardEvent, value: string): void {
        // Space during a search extends it rather than selecting.
        if (event.key === ' ' && this.contentTypeahead.active) return;
        if (SELECT_SELECTION_KEYS.includes(event.key)) this.choose(value);
        // Space must not scroll the page.
        if (event.key === ' ') event.preventDefault();
    }

    protected onListKeydown(event: KeyboardEvent): void {
        // The list is not navigated with Tab.
        if (event.key === 'Tab') event.preventDefault();
        const items = this.items();
        // A character typed in the open list focuses the option it matches.
        if (!hasModifier(event) && event.key.length === 1) {
            const current = items.find((item) => item.element === document.activeElement);
            const search = this.contentTypeahead.add(event.key);
            const next = findNextItem(items, (item) => item.label(), search, current);
            if (next) setTimeout(() => next.focus());
        }
        if (!SELECT_NAVIGATION_KEYS.includes(event.key)) return;
        let candidates = items.slice();
        if (event.key === 'ArrowUp' || event.key === 'End') candidates.reverse();
        if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            candidates = candidates.slice(candidates.findIndex((item) => item.element === event.target) + 1);
        }
        // Focus moves on a timeout, as in Radix, so the keydown finishes first.
        setTimeout(() => candidates[0]?.focus());
        event.preventDefault();
    }

    protected onPositionChange(change: ConnectedOverlayPositionChange): void {
        this.side.set(change.connectionPair.overlayY === 'top' ? 'bottom' : 'top');
    }

    /**
     * Once the overlay holds the listbox: hide the rest of the page from assistive technology and
     * turn its pointer events off, so a pointer down anywhere outside only dismisses, then focus
     * the selected item, else the list itself.
     */
    protected onAttach(): void {
        clearTimeout(this.focusTriggerTimer);
        queueMicrotask(() => {
            const listbox = this.listbox()?.nativeElement;
            if (!listbox) return;
            const unhide = hideOthers(listbox);
            const bodyPointerEvents = document.body.style.pointerEvents;
            document.body.style.pointerEvents = 'none';
            document.addEventListener('pointerdown', this.onPointerdownOutside, true);
            this.restorePage = () => {
                unhide();
                document.body.style.pointerEvents = bodyPointerEvents;
                document.removeEventListener('pointerdown', this.onPointerdownOutside, true);
            };
            const selected = this.items().find((item) => item.selected());
            if (selected) selected.focus();
            else listbox.focus({ preventScroll: true });
        });
    }

    /**
     * The listbox has gone, `open` having turned false: restore the page and hand focus back. Radix
     * does the latter once the listbox has unmounted, on a timeout: a pointer down outside has moved
     * focus by then, and the trigger still ends up with it.
     */
    protected onDetach(): void {
        this.restorePage?.();
        this.restorePage = undefined;
        this.focusTriggerTimer = setTimeout(() => this.trigger().nativeElement.focus({ preventScroll: true }));
    }

    private readonly onPointerdownOutside = (event: PointerEvent) => {
        const listbox = this.listbox()?.nativeElement;
        if (listbox && !listbox.contains(event.target as Node)) this.open.set(false);
    };
}

type FocusIntent = 'prev' | 'next' | 'first' | 'last';

const FOCUS_INTENT: Record<string, FocusIntent> = {
    ArrowLeft: 'prev',
    ArrowUp: 'prev',
    ArrowRight: 'next',
    ArrowDown: 'next',
    PageUp: 'first',
    Home: 'first',
    PageDown: 'last',
    End: 'last',
};

/**
 * Radix RovingFocusGroup, shared by the toggle group and the tabs list. The group is a tab stop (`tabindex="0"`)
 * and its items are not (`-1`) until one has been focused, when that item becomes a stop as well;
 * keyboard entry into the group lands on the active item, or the last focused, or the first, while
 * a click focuses what was clicked. Arrows move focus between items and loop, Home/End (and
 * PageUp/PageDown) jump to the ends; a group with an orientation ignores the other axis's arrows.
 * Shift+Tab from an item takes the group out of the tab order until focus has left, so it lands
 * before the group rather than on it. Focus is moved on a timeout, as Radix does, so the keydown
 * finishes before the focus events run. The host binds its events to the handlers here.
 */
class RovingFocus {
    /** The item holding the roving tab stop (`tabindex="0"`), none until one has been focused. */
    readonly tabStop = signal<HTMLElement | undefined>(undefined);
    /** Set while Shift+Tab leaves the group, so the group's own tab stop does not catch the focus. */
    readonly tabbingBackOut = signal(false);
    private clickFocus = false;

    constructor(
        private readonly options: {
            group: HTMLElement;
            items: () => HTMLElement[];
            orientation?: 'horizontal' | 'vertical';
            /** The item the group considers current, which keyboard entry lands on. */
            isActive: (item: HTMLElement) => boolean;
        }
    ) {}

    /** `(mousedown)` on the group: the focus that follows is a click's, not the keyboard's. */
    onMousedown(): void {
        this.clickFocus = true;
    }

    /** `(focusin)` on the group: keyboard focus landing on the group itself moves on to an item. */
    onFocusin(event: FocusEvent): void {
        const keyboardFocus = !this.clickFocus;
        this.clickFocus = false;
        if (event.target !== this.options.group || !keyboardFocus || this.tabbingBackOut()) return;
        const items = this.options.items();
        (items.find(this.options.isActive) ?? this.tabStop() ?? items[0])?.focus();
    }

    /** `(focusout)` on the group: focus has left, or moved within it. */
    onFocusout(): void {
        this.tabbingBackOut.set(false);
    }

    /** `(focus)` on an item: it takes the tab stop. */
    onItemFocus(item: HTMLElement): void {
        this.tabStop.set(item);
    }

    /** `(keydown)` on the group, for the keys pressed on an item. */
    onKeydown(event: KeyboardEvent): void {
        const items = this.options.items();
        const item = event.target as HTMLElement;
        if (!items.includes(item)) return;
        if (event.key === 'Tab' && event.shiftKey) {
            this.tabbingBackOut.set(true);
            return;
        }
        const { orientation } = this.options;
        if (orientation === 'vertical' && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) return;
        if (orientation === 'horizontal' && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) return;
        const intent = FOCUS_INTENT[event.key];
        if (!intent || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
        event.preventDefault();
        let candidates = items.slice();
        if (intent === 'last') candidates.reverse();
        else if (intent === 'prev' || intent === 'next') {
            if (intent === 'prev') candidates.reverse();
            const index = candidates.indexOf(item);
            candidates = [...candidates.slice(index + 1), ...candidates.slice(0, index + 1)];
        }
        setTimeout(() => candidates[0]?.focus());
    }
}

/** One item of the toggle group: a tab stop while it is the one last focused. */
@Directive({
    selector: 'button[pcToggleItem]',
    host: {
        '[tabindex]': 'group.roving.tabStop() === element ? 0 : -1',
        '(focus)': 'group.roving.onItemFocus(element)',
    },
})
export class ToggleItem {
    readonly value = input.required<string>();
    readonly element = inject<ElementRef<HTMLButtonElement>>(ElementRef).nativeElement;
    protected readonly group = inject(ToggleGroup);
}

export interface ToggleOption extends SelectOption {
    /**
     * Shown in place of the text; the label is kept as the item's accessible name and tooltip. The
     * React `ToggleIcon`'s children, as the `d` of each path: a 16px filled glyph on Carbon's 32-unit
     * grid, inked in the item's text colour.
     */
    icon?: string[];
}

/**
 * Radix `ToggleGroup.Root type="single"`: a radiogroup of buttons where exactly one is on, with
 * roving focus along both axes (the React demo gives the group no orientation).
 *
 * The React `ToggleGroup` wraps the group in `<div class="pc-labeled-select"><span aria-hidden="true">`
 * when given a `label`; this component's host is the group itself, so a caller with a label writes
 * that wrapper around it.
 */
@Component({
    selector: 'div[pcToggleGroup]',
    imports: [ToggleItem],
    host: {
        class: 'pc-toggle-group',
        role: 'radiogroup',
        dir: 'ltr',
        style: 'outline: none;',
        '[attr.aria-label]': 'ariaLabel()',
        '[tabindex]': 'roving.tabbingBackOut() ? -1 : 0',
        '(mousedown)': 'roving.onMousedown()',
        '(focusin)': 'roving.onFocusin($event)',
        '(focusout)': 'roving.onFocusout()',
        '(keydown)': 'roving.onKeydown($event)',
    },
    template: `
        @for (option of options(); track option.value) {
            @if (option.icon; as icon) {
                <button
                    pcToggleItem
                    type="button"
                    [value]="option.value"
                    [attr.data-state]="option.value === value() ? 'on' : 'off'"
                    role="radio"
                    [attr.aria-checked]="option.value === value()"
                    class="pc-toggle-item pc-toggle-item--icon"
                    [attr.aria-label]="option.label"
                    [title]="option.label"
                    (click)="valueChange.emit(option.value)"
                >
                    <svg
                        width="16"
                        height="16"
                        viewBox="0 0 32 32"
                        fill="currentColor"
                        aria-hidden="true"
                        focusable="false"
                    >
                        @for (path of icon; track $index) {
                            <path [attr.d]="path" />
                        }
                    </svg>
                </button>
            } @else {
                <button
                    pcToggleItem
                    type="button"
                    [value]="option.value"
                    [attr.data-state]="option.value === value() ? 'on' : 'off'"
                    role="radio"
                    [attr.aria-checked]="option.value === value()"
                    class="pc-toggle-item"
                    (click)="valueChange.emit(option.value)"
                    >{{ option.label }}</button
                >
            }
        }
    `,
})
export class ToggleGroup {
    readonly value = input.required<string>();
    readonly options = input.required<ToggleOption[]>();
    readonly ariaLabel = input.required<string>();
    readonly valueChange = output<string>();

    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly items = viewChildren(ToggleItem);

    readonly roving = new RovingFocus({
        group: this.host.nativeElement,
        items: () => this.items().map((item) => item.element),
        isActive: (item) => item.getAttribute('data-state') === 'on',
    });
}
let nextTabsId = 0;

/**
 * Radix `Tabs.Root orientation="vertical"`: the root element, holding the selected value and the
 * id scheme its triggers and panels are linked by. Applied as a host directive by the component
 * whose host is the root (`WorkspaceApp`), which reads and sets `value` through injection.
 */
@Directive({
    selector: 'div[pcTabs]',
    host: { dir: 'ltr', 'data-orientation': 'vertical' },
})
export class Tabs {
    /** The selected tab's value; Radix's controlled `value` + `onValueChange` as one two-way signal. */
    readonly value = model('');

    private readonly baseId = `pc-tabs-${nextTabsId++}`;

    triggerId(value: string): string {
        return `${this.baseId}-trigger-${value}`;
    }

    contentId(value: string): string {
        return `${this.baseId}-content-${value}`;
    }

    /** Radix only reports a change, so selecting the selected tab again is a no-op. */
    select(value: string): void {
        if (value !== this.value()) this.value.set(value);
    }
}

/**
 * Radix `Tabs.List`: a vertical, looping `role="tablist"` whose triggers are its content children,
 * with the roving focus above.
 */
@Directive({
    selector: 'div[pcTabsList]',
    host: {
        role: 'tablist',
        'aria-orientation': 'vertical',
        'data-orientation': 'vertical',
        style: 'outline: none;',
        '[tabindex]': 'roving.tabbingBackOut() ? -1 : 0',
        '(mousedown)': 'roving.onMousedown()',
        '(focusin)': 'roving.onFocusin($event)',
        '(focusout)': 'roving.onFocusout()',
        '(keydown)': 'roving.onKeydown($event)',
    },
})
export class TabsList {
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly triggers = contentChildren(TabTrigger);

    readonly roving = new RovingFocus({
        group: this.host.nativeElement,
        items: () => this.triggers().map((trigger) => trigger.element),
        orientation: 'vertical',
        isActive: (item) => item.getAttribute('data-state') === 'active',
    });
}

/**
 * Radix `Tabs.Trigger`: a `role="tab"` button that activates on focus (automatic activation),
 * primary mouse down or Enter/Space, linked to its panel by id. The tab last focused keeps the
 * roving tab stop.
 */
@Directive({
    selector: 'button[pcTabTrigger]',
    host: {
        type: 'button',
        role: 'tab',
        'data-orientation': 'vertical',
        '[attr.aria-selected]': 'selected()',
        '[attr.aria-controls]': 'tabs.contentId(value())',
        '[attr.data-state]': "selected() ? 'active' : 'inactive'",
        '[id]': 'tabs.triggerId(value())',
        '[tabindex]': 'list.roving.tabStop() === element ? 0 : -1',
        '(mousedown)': 'onMousedown($event)',
        '(keydown)': 'onKeydown($event)',
        '(focus)': 'onFocus()',
    },
})
export class TabTrigger {
    readonly value = input.required<string>();
    readonly element = inject<ElementRef<HTMLButtonElement>>(ElementRef).nativeElement;

    protected readonly tabs = inject(Tabs);
    protected readonly list = inject(TabsList);
    protected readonly selected = computed(() => this.value() === this.tabs.value());

    /** A primary click selects; Radix suppresses the others so they do not move focus either. */
    protected onMousedown(event: MouseEvent): void {
        if (event.button === 0 && !event.ctrlKey) this.tabs.select(this.value());
        else event.preventDefault();
    }

    protected onKeydown(event: KeyboardEvent): void {
        if (event.target !== event.currentTarget) return;
        if (event.key === ' ' || event.key === 'Enter') this.tabs.select(this.value());
    }

    /** Automatic activation: the focused trigger takes the tab stop and is selected. */
    protected onFocus(): void {
        this.list.roving.onItemFocus(this.element);
        this.tabs.select(this.value());
    }
}

/**
 * Radix `Tabs.Content`: the panel for one tab. Radix keeps every panel in the DOM, `hidden` while
 * inactive, and mounts children only into the active one; the parent template does the latter with
 * an `@if` on the same value.
 */
@Directive({
    selector: 'div[pcTabContent]',
    host: {
        role: 'tabpanel',
        'data-orientation': 'vertical',
        tabindex: '0',
        '[attr.data-state]': "active() ? 'active' : 'inactive'",
        '[attr.aria-labelledby]': 'tabs.triggerId(value())',
        '[id]': 'tabs.contentId(value())',
    },
})
export class TabContent {
    readonly value = input.required<string>();
    protected readonly tabs = inject(Tabs);
    protected readonly active = computed(() => this.tabs.value() === this.value());

    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

    constructor() {
        // `hidden` is not a host binding: Angular applies those only after checking the `@if`
        // views, so the charts mounted into a newly selected panel would measure it while it was
        // still hidden. React unhides the panel and mounts the view in one commit, before any chart
        // is created. A view's effects run before its `@if` views are checked, keeping that order.
        effect(() => this.host.toggleAttribute('hidden', !this.active()));
    }
}
