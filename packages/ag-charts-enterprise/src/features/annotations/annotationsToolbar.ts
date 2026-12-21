import {
    type AgAnnotationsToolbar,
    type AgAnnotationsToolbarSwitch,
    type AgToolbarButtonActionEvent,
    _ModuleSupport,
} from 'ag-charts-community';
import {
    type BoxBounds,
    ChartAxisDirection,
    CleanupRegistry,
    type DynamicContext,
    EventEmitter,
    callWithContext,
    isCustomIcon,
} from 'ag-charts-core';
import type { ClickWidgetEvent, ExpansionControllerWidget, KeyboardWidgetEvent } from 'ag-charts-core';

import type { SharedToolbar, SharedToolbarWithSection } from '../shared-toolbar/sharedToolbar';
import { AnnotationType } from './annotationTypes';
import {
    FIBONACCI_ANNOTATION_ITEMS,
    LINE_ANNOTATION_ITEMS,
    MEASURER_ANNOTATION_ITEMS,
    SHAPE_ANNOTATION_ITEMS,
    TEXT_ANNOTATION_ITEMS,
} from './annotationsMenuOptions';
import { withSwitchState } from './utils/switch';

const { LayoutElement, Menu } = _ModuleSupport;
interface EventMap {
    'cancel-create-annotation': null;
    'pressed-create-annotation': { annotation: AnnotationType };
    'pressed-place-annotation': { annotation: AnnotationType; sourceEvent: KeyboardEvent };
    'pressed-clear': null;
    'pressed-magnet': null;
    'pressed-show-menu': null;
    'pressed-unrelated': null;
}

interface AnnotationsToolbarButtonOptions extends _ModuleSupport.ToolbarButtonOptions {
    type?: 'button' | 'switch';
    value: AnnotationsToolbarButtonValue;
    checkedOverrides?: NonNullable<AgAnnotationsToolbarSwitch['checkedOverrides']>;
    action?: (event: AgToolbarButtonActionEvent) => void;
}

type AnnotationsToolbarButtonValue =
    | 'line-menu'
    | 'fibonacci-menu'
    | 'text-menu'
    | 'shape-menu'
    | 'measurer-menu'
    | 'line'
    | 'horizontal-line'
    | 'vertical-line'
    | 'parallel-channel'
    | 'disjoint-channel'
    | 'fibonacci-retracement'
    | 'fibonacci-retracement-trend-based'
    | 'text'
    | 'comment'
    | 'callout'
    | 'note'
    | 'anchored-text'
    | 'anchored-note'
    | 'magnet'
    | 'clear'
    | 'custom';

type ConfiguredButton = Omit<AnnotationsToolbarButtonOptions, 'value'> & { value?: AnnotationsToolbarButtonValue };

/** A button with an `action` and no `value` is the user's own, dispatched as `'custom'`. */
function withCustomValue(button: ConfiguredButton): AnnotationsToolbarButtonOptions {
    return { ...button, value: button.value ?? 'custom' };
}

function isCustomSwitch(button: AnnotationsToolbarButtonOptions | undefined): boolean {
    return button?.value === 'custom' && button.type === 'switch';
}

export class AnnotationsToolbar {
    private enabled: boolean = true;
    private padding: number = 20;
    /** The buttons as set in the options, without the state of the magnet switch. */
    private configuredButtons: AnnotationsToolbarButtonOptions[] = [];
    /** The buttons as shown, including any change to their icons or the state of the magnet switch. */
    private buttons: AnnotationsToolbarButtonOptions[] = [];

    readonly events = new EventEmitter<EventMap>();

    private readonly toolbar: SharedToolbarWithSection<AnnotationsToolbarButtonOptions>;
    private readonly annotationMenu = new Menu(this.ctx, 'annotations');
    private readonly cleanup = new CleanupRegistry();
    private readonly menuMargin: number = 6;
    private menuItemPicked = false;
    private magnetChecked = false;
    /** The state of each custom switch by button index, kept across option updates like the magnet's. */
    private readonly customChecked = new Map<number, boolean>();

    constructor(private readonly ctx: DynamicContext<_ModuleSupport.ChartRegistry>) {
        this.toolbar = ((ctx as any).sharedToolbar as SharedToolbar).getSharedToolbar('annotations');

        const onKeyDown = this.onKeyDown.bind(this);
        this.toolbar.addListener('keydown', onKeyDown);

        this.cleanup.register(
            this.toolbar.addToolbarListener('button-pressed', this.onToolbarButtonPress.bind(this)),
            ctx.layoutManager.registerElement(LayoutElement.ToolbarLeft, this.onLayoutStart.bind(this)),
            () => {
                this.toolbar.removeListener('keydown', onKeyDown);
                this.toolbar.destroy();
            }
        );
    }

    public destroy() {
        this.cleanup.flush();
    }

    public applyOptions(options: AgAnnotationsToolbar & { enabled: boolean }) {
        const { enabled, padding = 20, buttons = [], buttonSize } = options;
        if (enabled !== this.enabled) {
            this.enabled = enabled;
            this.toolbar.setHidden(!enabled);
        }
        this.toolbar.setButtonSize(buttonSize);
        this.padding = padding;
        this.configuredButtons = buttons.map(withCustomValue);
        for (const index of this.customChecked.keys()) {
            if (!isCustomSwitch(this.configuredButtons[index])) this.customChecked.delete(index);
        }
        for (const [index, button] of this.configuredButtons.entries()) {
            if (isCustomSwitch(button) && button.checked != null) this.customChecked.set(index, button.checked);
        }
        this.buttons = this.configuredButtons.map((button, index) => this.withSwitchStates(button, index));
    }

    /** Shows whether the magnet is on, as the switch's `checkedOverrides` say, which persists across drawing. */
    public setMagnetChecked(checked: boolean) {
        this.magnetChecked = checked;
        const index = this.configuredButtons.findIndex((button) => button.value === 'magnet');
        if (index === -1) return;

        this.refreshSwitch(index);
    }

    private refreshSwitch(index: number) {
        const button = this.withSwitchStates(this.configuredButtons[index], index);
        this.buttons[index] = button;
        this.toolbar.updateButtonByIndex(index, button);
    }

    private withSwitchStates(button: AnnotationsToolbarButtonOptions, index: number): AnnotationsToolbarButtonOptions {
        if (button.value === 'magnet') return withSwitchState(button, this.magnetChecked);
        if (isCustomSwitch(button)) {
            return withSwitchState(button, this.customChecked.get(index) ?? false);
        }
        return button;
    }

    public resetButtonIcons() {
        for (const [index, button] of this.buttons.entries()) {
            if (isCustomIcon(this.configuredButtons[index].icon)) continue;
            switch (button.value) {
                case 'line-menu':
                    this.updateButtonByIndex(index, { icon: 'trend-line-drawing', value: 'line-menu' });
                    break;

                case 'fibonacci-menu':
                    this.updateButtonByIndex(index, { icon: 'fibonacci-retracement-drawing', value: 'fibonacci-menu' });
                    break;

                case 'text-menu':
                    this.updateButtonByIndex(index, { icon: 'text-annotation', value: 'text-menu' });
                    break;

                case 'shape-menu':
                    this.updateButtonByIndex(index, { icon: 'arrow-drawing', value: 'shape-menu' });
                    break;

                case 'measurer-menu':
                    this.updateButtonByIndex(index, { icon: 'measurer-drawing', value: 'measurer-menu' });
                    break;
            }
        }
    }

    public hideOverlays() {
        this.annotationMenu.hide();
    }

    public clearActiveButton() {
        this.toolbar.clearActiveButton();
    }

    private onLayoutStart(ctx: _ModuleSupport.LayoutContext) {
        if (!this.enabled) return;
        this.toolbar.updateButtons(this.buttons);
        this.toolbar.layout(ctx, this.padding);
    }

    /**
     * Sets each button once, the clear button only while there is something to clear. Enabling it and then disabling
     * it again would force a style recalculation and restart its stacking-order transition on every update.
     */
    public refreshButtonsEnabled(enabled: boolean, hasAnnotations: boolean) {
        const clearIndex = this.buttons.findIndex((button) => button.value === 'clear');
        for (const [index, button] of this.buttons.entries()) {
            if (button == null) continue;
            this.toolbar.toggleButtonEnabledByIndex(index, enabled && (index !== clearIndex || hasAnnotations));
        }
    }

    private onToolbarButtonPress({
        event,
        button,
        buttonBounds,
        buttonWidget,
    }: _ModuleSupport.ToolbarEventMap<AnnotationsToolbarButtonOptions>['button-pressed']) {
        const axisScale = this.ctx.axisManager.getAxisContext(ChartAxisDirection.Y)[0].scale;

        switch (button.value) {
            case 'line-menu':
                this.onToolbarButtonPressShowMenu(
                    event,
                    buttonBounds,
                    buttonWidget,
                    button.value,
                    'toolbarAnnotationsLineAnnotations',
                    LINE_ANNOTATION_ITEMS.filter((item) => (item.visible ? item.visible(axisScale) : true))
                );
                break;

            case 'fibonacci-menu':
                this.onToolbarButtonPressShowMenu(
                    event,
                    buttonBounds,
                    buttonWidget,
                    button.value,
                    'toolbarAnnotationsFibonacciAnnotations',
                    FIBONACCI_ANNOTATION_ITEMS
                );
                break;

            case 'text-menu':
                this.onToolbarButtonPressShowMenu(
                    event,
                    buttonBounds,
                    buttonWidget,
                    button.value,
                    'toolbarAnnotationsTextAnnotations',
                    TEXT_ANNOTATION_ITEMS
                );
                break;

            case 'shape-menu':
                this.onToolbarButtonPressShowMenu(
                    event,
                    buttonBounds,
                    buttonWidget,
                    button.value,
                    'toolbarAnnotationsShapeAnnotations',
                    SHAPE_ANNOTATION_ITEMS
                );
                break;

            case 'measurer-menu':
                this.onToolbarButtonPressShowMenu(
                    event,
                    buttonBounds,
                    buttonWidget,
                    button.value,
                    'toolbarAnnotationsMeasurerAnnotations',
                    MEASURER_ANNOTATION_ITEMS
                );
                break;

            case 'line':
                this.onButtonPressCreateAnnotation(event, button.value, AnnotationType.Line);
                break;

            case 'horizontal-line':
                this.onButtonPressCreateAnnotation(event, button.value, AnnotationType.HorizontalLine);
                break;

            case 'vertical-line':
                this.onButtonPressCreateAnnotation(event, button.value, AnnotationType.VerticalLine);
                break;

            case 'parallel-channel':
                this.onButtonPressCreateAnnotation(event, button.value, AnnotationType.ParallelChannel);
                break;

            case 'disjoint-channel':
                this.onButtonPressCreateAnnotation(event, button.value, AnnotationType.DisjointChannel);
                break;

            case 'fibonacci-retracement':
                this.onButtonPressCreateAnnotation(event, button.value, AnnotationType.FibonacciRetracement);
                break;

            case 'fibonacci-retracement-trend-based':
                this.onButtonPressCreateAnnotation(event, button.value, AnnotationType.FibonacciRetracementTrendBased);
                break;

            case 'text':
                this.onButtonPressCreateAnnotation(event, button.value, AnnotationType.Text);
                break;

            case 'comment':
                this.onButtonPressCreateAnnotation(event, button.value, AnnotationType.Comment);
                break;

            case 'callout':
                this.onButtonPressCreateAnnotation(event, button.value, AnnotationType.Callout);
                break;

            case 'note':
                this.onButtonPressCreateAnnotation(event, button.value, AnnotationType.Note);
                break;

            case 'anchored-text':
                this.onButtonPressCreateAnnotation(event, button.value, AnnotationType.AnchoredText);
                break;

            case 'anchored-note':
                this.onButtonPressCreateAnnotation(event, button.value, AnnotationType.AnchoredNote);
                break;

            case 'magnet':
                this.events.emit('pressed-magnet', null);
                break;

            case 'clear':
                this.events.emit('pressed-clear', null);
                break;

            case 'custom':
                this.onCustomButtonPress(event, button.index);
                break;
        }
    }

    private onCustomButtonPress(event: ClickWidgetEvent, index: number) {
        const { action, type } = this.configuredButtons[index];
        if (action == null) return;

        if (type !== 'switch') {
            callWithContext(this.ctx.chartService, action, { event: event.sourceEvent });
            return;
        }

        const checked = !(this.customChecked.get(index) ?? false);
        callWithContext(this.ctx.chartService, action, { event: event.sourceEvent, checked });
        this.customChecked.set(index, checked);
        this.refreshSwitch(index);
    }

    private onToolbarButtonPressShowMenu(
        event: ClickWidgetEvent,
        buttonBounds: BoxBounds,
        controller: ExpansionControllerWidget,
        menu: AnnotationsToolbarButtonValue,
        ariaLabel: string,
        items: Array<_ModuleSupport.MenuItem<AnnotationType>>
    ) {
        this.events.emit('pressed-show-menu', null);

        const anchorX = this.ctx.domManager.isRtl
            ? buttonBounds.x - this.menuMargin
            : buttonBounds.x + buttonBounds.width + this.menuMargin;

        this.annotationMenu.setAnchor({ x: anchorX, y: buttonBounds.y });
        this.annotationMenu.show<AnnotationType>(controller, {
            items,
            ariaLabel: this.ctx.localeManager.t(ariaLabel),
            class: 'ag-charts-annotations__toolbar-menu',
            sourceEvent: event.sourceEvent,
            onPress: (item, pressEvent) => this.onButtonPressMenuCreateAnnotation(menu, item, pressEvent),
            onHide: this.onMenuHide,
        });

        // Must run after `show()`, which hides the previous menu and so clears the active button.
        this.menuItemPicked = false;
        const index = this.buttons.findIndex((button) => button.value === menu);
        this.toolbar.toggleActiveButtonByIndex(index);
    }

    // Picking an item keeps the button active while drawing.
    private readonly onMenuHide = () => {
        if (!this.menuItemPicked) {
            this.toolbar.clearActiveButton();
        }
    };

    private onButtonPressMenuCreateAnnotation(
        menu: AnnotationsToolbarButtonValue,
        item: _ModuleSupport.MenuItem<AnnotationType>,
        event: ClickWidgetEvent
    ) {
        const index = this.buttons.findIndex((button) => button.value === menu);
        this.menuItemPicked = true;
        this.events.emit('pressed-create-annotation', { annotation: item.value });
        // Must run after the reset, which clears the active button and icons.
        if (!isCustomIcon(this.configuredButtons[index].icon)) this.updateButtonByIndex(index, { icon: item.icon });
        this.toolbar.toggleActiveButtonByIndex(index);
        this.annotationMenu.hide();
        // Must run after the menu is hidden, which would otherwise drop the focus placing moves to the chart.
        this.placeOnKeyboardPress(event, item.value);
    }

    private onButtonPressCreateAnnotation(
        event: ClickWidgetEvent,
        item: AnnotationsToolbarButtonValue,
        annotation: AnnotationType
    ) {
        const index = this.buttons.findIndex((button) => button.value === item);
        this.events.emit('pressed-create-annotation', { annotation });
        this.toolbar.toggleActiveButtonByIndex(index);
        this.placeOnKeyboardPress(event, annotation);
    }

    private placeOnKeyboardPress(event: ClickWidgetEvent, annotation: AnnotationType) {
        if (event.device !== 'keyboard') return;
        this.events.emit('pressed-place-annotation', { annotation, sourceEvent: event.sourceEvent });
    }

    private onKeyDown({ sourceEvent }: KeyboardWidgetEvent) {
        if (sourceEvent.key === 'Escape') {
            this.events.emit('cancel-create-annotation', null);
        }
    }

    private updateButtonByIndex(index: number, change: Partial<AnnotationsToolbarButtonOptions>) {
        const button = this.buttons.at(index);
        if (!button) return;
        const updated = { ...button, ...change, value: change.value ?? button.value };
        this.buttons[index] = updated;
        this.toolbar.updateButtonByIndex(index, updated);
    }
}
