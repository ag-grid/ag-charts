import {
    type BaseAttributeTypeMap,
    ButtonWidget,
    createElement,
    createIconElement,
    getIconKey,
    hasNoModifiers,
} from 'ag-charts-core';
import type { KeyboardClickBindingPredicate, KeyboardWidgetEvent } from 'ag-charts-core';
import type {
    AgAnnotationOptionsToolbarButtonValue,
    AgAnnotationOptionsToolbarSwitchValue,
    AgAnnotationsToolbarButtonValue,
    AgAnnotationsToolbarSwitchValue,
    AgIcon,
    AgIconPosition,
    AgRangesButtonValue,
    AgTimeIntervalUnit,
    AgZoomButtonValue,
} from 'ag-charts-types';

import type { LocaleManager } from '../../locale/localeManager';

type ButtonValue =
    | 'custom'
    | 'menu'
    | 'move'
    | AgAnnotationsToolbarButtonValue
    | AgAnnotationsToolbarSwitchValue
    | AgAnnotationOptionsToolbarButtonValue
    | AgAnnotationOptionsToolbarSwitchValue
    | AgZoomButtonValue
    | AgRangesButtonValue
    | AgTimeIntervalUnit;

export interface ToolbarButtonWidgetOptions {
    icon?: AgIcon;
    iconPosition?: AgIconPosition;
    label?: string;
    ariaLabel?: string;
    tooltip?: string;
    value: ButtonValue;
    buttonSize?: number;
    /** Makes the button a switch that is on when `true`; a command button when absent. */
    checked?: boolean;
    /** Makes the button a toggle button that is pressed when `true`; a command button when absent. */
    pressed?: boolean;
}

interface ToolbarButtonInteractionOptions {
    isRtl: boolean;
    buttonSize?: number;
    /** The toolbar's unsized button size, at which icons are drawn at their natural size. */
    defaultButtonSize?: number;
}

const DEFAULT_BUTTON_SIZE = 34;
const ICON_SIZE = 20;
/** Declared in `toolbar.css`: the timing function of the button's `z-index` transition. */
const Z_INDEX_TIMING_PROPERTY = '--toolbar-button-z-index-timing';

export function getToolbarIconSize(buttonSize: number, defaultButtonSize: number = DEFAULT_BUTTON_SIZE): number {
    const size = Math.round(buttonSize);
    // A whole-pixel inset keeps the icon centred on the pixel grid at any button size.
    const inset = Math.round((size * (1 - ICON_SIZE / defaultButtonSize)) / 2);
    return Math.max(0, size - 2 * inset);
}

type ButtonValueHasPopupRule = { readonly [K in Extract<ButtonValue, string>]: BaseAttributeTypeMap['aria-haspopup'] };
const ARIA_HASPOPUP = {
    'anchored-note': 'false',
    'anchored-text': 'false',
    'disjoint-channel': 'false',
    'fibonacci-menu': 'menu',
    'fibonacci-retracement': 'false',
    'fibonacci-retracement-trend-based': 'false',
    'fill-color': 'dialog',
    'horizontal-line': 'false',
    'line-color': 'dialog',
    'line-menu': 'menu',
    'line-stroke-width': 'menu',
    'line-style-type': 'menu',
    'measurer-menu': 'menu',
    'pan-end': 'false',
    'pan-left': 'false',
    'pan-right': 'false',
    'pan-start': 'false',
    'parallel-channel': 'false',
    'shape-menu': 'menu',
    'text-color': 'dialog',
    'text-menu': 'menu',
    'text-size': 'menu',
    'vertical-line': 'false',
    'zoom-in': 'false',
    'zoom-out': 'false',
    callout: 'false',
    clear: 'false',
    comment: 'false',
    custom: 'false',
    delete: 'false',
    line: 'false',
    lock: 'false',
    magnet: 'false',
    menu: 'menu',
    move: 'false',
    note: 'false',
    reset: 'false',
    settings: 'dialog',
    text: 'false',
    millisecond: 'false',
    second: 'false',
    minute: 'false',
    hour: 'false',
    day: 'false',
    month: 'false',
    year: 'false',
} as const satisfies ButtonValueHasPopupRule;

function getAriaHasPopupOfValue(value: ButtonValue): BaseAttributeTypeMap['aria-haspopup'] {
    if (typeof value !== 'string') return 'false'; // value is AgRangesButtonValue
    return ARIA_HASPOPUP[value];
}

function isArrowLeftPredicate(widgetEvent: KeyboardWidgetEvent): boolean {
    return hasNoModifiers(widgetEvent.sourceEvent) && widgetEvent.sourceEvent.code === 'ArrowLeft';
}

function isArrowRightPredicate(widgetEvent: KeyboardWidgetEvent): boolean {
    return hasNoModifiers(widgetEvent.sourceEvent) && widgetEvent.sourceEvent.code === 'ArrowRight';
}

interface ToolbarButtonContent {
    icon?: AgIcon;
    iconAfter: boolean;
    label?: string;
}

function createButtonChildren({ icon, iconAfter, label }: ToolbarButtonContent): HTMLElement[] {
    const children: HTMLElement[] = [];
    if (label != null) {
        const labelElem = createElement('span', 'ag-charts-toolbar__label');
        labelElem.textContent = label;
        children.push(labelElem);
    }
    if (icon != null) {
        const iconElem = createIconElement(icon);
        iconElem.classList.add('ag-charts-toolbar__icon');
        if (iconAfter) {
            children.push(iconElem);
        } else {
            children.unshift(iconElem);
        }
    }
    return children;
}

function falsePredicate(_widgetEvent: KeyboardWidgetEvent): boolean {
    return false;
}

export class ToolbarButtonWidget extends ButtonWidget {
    public section?: string;
    private lastContent?: ToolbarButtonContent;
    private lastTooltip?: string;
    private lastButtonSize?: number;
    private lastIconSize?: number;
    private opensDialog = false;
    private dialogExpanded = false;
    private arrowKeyPredicate: KeyboardClickBindingPredicate = falsePredicate;

    constructor(
        private readonly localeManager: LocaleManager,
        opensWithArrowKey: boolean
    ) {
        super();
        if (opensWithArrowKey) {
            this.addKeyboardClickBinding((ev) => this.arrowKeyPredicate(ev));
        }
        this.addListener('blur', this.onBlur);
    }

    public update(options: ToolbarButtonWidgetOptions, interactionOptions: ToolbarButtonInteractionOptions) {
        const { localeManager } = this;

        const tooltip = options.tooltip == null ? undefined : localeManager.t(options.tooltip);
        if (tooltip !== this.lastTooltip) {
            if (tooltip == null) {
                this.elem.removeAttribute('title');
            } else {
                this.elem.title = tooltip;
            }
            this.lastTooltip = tooltip;
        }

        const content: ToolbarButtonContent = {
            icon: options.icon,
            iconAfter: options.iconPosition === 'after',
            label: options.label == null ? undefined : localeManager.t(options.label),
        };

        const ariaLabel = options.ariaLabel == null ? undefined : localeManager.t(options.ariaLabel);
        this.setAriaLabel(ariaLabel ?? tooltip ?? content.label);

        this.setAriaRole(options.checked == null ? undefined : 'switch');
        this.setAriaChecked(options.checked);
        // The tooltip can follow the switch state, which aria-checked already announces.
        this.setAriaDescription(options.checked == null ? undefined : '');
        this.setAriaPressed(options.pressed);

        const haspopup = getAriaHasPopupOfValue(options.value);
        this.opensDialog = haspopup === 'dialog';
        if (haspopup == 'false') {
            this.setAriaHasPopup(undefined);
            this.setAriaExpanded(undefined);
            this.arrowKeyPredicate = falsePredicate;
        } else {
            this.setAriaHasPopup(haspopup);
            this.setAriaExpanded(this.opensDialog && this.dialogExpanded);
            this.arrowKeyPredicate = interactionOptions.isRtl ? isArrowLeftPredicate : isArrowRightPredicate;
        }

        // Only rebuild the children if content changed - avoids style recalculation
        const last = this.lastContent;
        if (
            last == null ||
            getIconKey(last.icon) !== getIconKey(content.icon) ||
            last.iconAfter !== content.iconAfter ||
            last.label !== content.label
        ) {
            this.elem.replaceChildren(...createButtonChildren(content));
            this.lastContent = content;
        }

        this.updateButtonSize(
            options.buttonSize ?? interactionOptions.buttonSize,
            interactionOptions.defaultButtonSize,
            options
        );
    }

    private updateButtonSize(
        buttonSize: number | undefined,
        defaultButtonSize: number | undefined,
        options: ToolbarButtonWidgetOptions
    ) {
        const sized = buttonSize != null;
        this.toggleClass('ag-charts-toolbar__button--sized', sized);
        this.toggleClass(
            'ag-charts-toolbar__button--icon-only',
            sized && options.icon != null && options.label == null
        );

        const iconSize = sized ? getToolbarIconSize(buttonSize, defaultButtonSize) : undefined;
        if (buttonSize === this.lastButtonSize && iconSize === this.lastIconSize) return;
        this.lastButtonSize = buttonSize;
        this.lastIconSize = iconSize;
        setToolbarSizeProperties(this.elem, buttonSize, iconSize);
    }

    /**
     * Enabling raises the button's stacking order, which must not wait for the border colours to fade. The stylesheet
     * cannot tell it from lowering back to the default state, so it names the immediate timing for that one change.
     */
    public override setEnabled(enabled: boolean) {
        const raising = enabled && this.isDisabled();
        if (raising) this.setCSSVariable(Z_INDEX_TIMING_PROPERTY, 'step-start');
        super.setEnabled(enabled);
        if (raising) this.flushZIndexTiming();
    }

    /**
     * Chrome restyles inside `focus()`, after the old button blurs and before the new one is focused, so the sibling
     * rules in the stylesheet cannot see the new focus yet. The old button would then keep the focus ring's stacking
     * order over the new button's ring for the transition, so its drop is made immediate.
     */
    private readonly onBlur = () => {
        this.setCSSVariable(Z_INDEX_TIMING_PROPERTY, 'step-start');
        this.flushZIndexTiming();
    };

    /** The transition takes its timing from the style recalculated here, before the override is removed. */
    private flushZIndexTiming() {
        this.elem.ownerDocument.defaultView?.getComputedStyle(this.elem).getPropertyValue('z-index');
        this.setCSSVariable(Z_INDEX_TIMING_PROPERTY, null);
    }

    /** Reports whether the dialog this button opens is open. Ignored by buttons that do not open a dialog. */
    public setDialogExpanded(expanded: boolean) {
        this.dialogExpanded = expanded;
        if (this.opensDialog) this.setAriaExpanded(expanded);
    }

    /** Marks the button as the current one in its set, such as the selected range. */
    public setCurrent(current: boolean) {
        this.setAriaCurrent(current ? true : undefined);
    }
}

export function setToolbarSizeProperties(
    elem: HTMLElement,
    buttonSize: number | undefined,
    iconSize: number | undefined
) {
    if (buttonSize == null) {
        elem.style.removeProperty('--toolbar-button-size');
    } else {
        elem.style.setProperty('--toolbar-button-size', `${buttonSize}px`);
    }
    if (iconSize == null) {
        elem.style.removeProperty('--toolbar-icon-size');
    } else {
        elem.style.setProperty('--toolbar-icon-size', `${iconSize}px`);
    }
}
