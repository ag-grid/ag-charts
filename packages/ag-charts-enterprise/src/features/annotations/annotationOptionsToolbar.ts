import { type AgAnnotationOptionsToolbar, _ModuleSupport } from 'ag-charts-community';
import {
    type BoxBounds,
    CleanupRegistry,
    Color,
    type DynamicContext,
    EventEmitter,
    attachListener,
} from 'ag-charts-core';
import type {
    AgAnnotationOptionsToolbarButtonValue,
    AgAnnotationOptionsToolbarSwitchValue,
    ToolbarButton,
} from 'ag-charts-types';

import { ColorPicker } from '../../components/color-picker/colorPicker';
import { getDefaultColor, getDefaultOpacity } from './annotationDatums';
import {
    type AnnotationLineStyleType,
    type AnnotationOptionsColorPickerType,
    type HasColorAnnotationType,
    type HasFontSizeAnnotationType,
    type HasLineStyleAnnotationType,
} from './annotationTypes';
import {
    AnnotationOptions,
    LINE_STROKE_WIDTH_ITEMS,
    LINE_STYLE_TYPE_ITEMS,
    TEXT_SIZE_ITEMS,
} from './annotationsMenuOptions';
import type { AnnotationDatum, AnnotationScene } from './annotationsSuperTypes';
import { hasFillColor, hasFontSize, hasLineColor, hasLineStyle, hasSettings, hasTextColor } from './utils/has';
import { getLineStyle } from './utils/line';
import { withSwitchState } from './utils/switch';
import { isFibonacciType, isTextType } from './utils/types';

type ButtonInteractionOptions = Parameters<_ModuleSupport.ToolbarButtonWidget['update']>[1];

const { FloatingToolbar, Menu, ToolbarButtonWidget } = _ModuleSupport;

const TOOLBAR_BUTTON_OPTIONS: Record<
    AgAnnotationOptionsToolbarButtonValue | AgAnnotationOptionsToolbarSwitchValue,
    AnnotationOptions
> = {
    delete: AnnotationOptions.Delete,
    'line-stroke-width': AnnotationOptions.LineStrokeWidth,
    'line-style-type': AnnotationOptions.LineStyleType,
    'line-color': AnnotationOptions.LineColor,
    'fill-color': AnnotationOptions.FillColor,
    lock: AnnotationOptions.Lock,
    'text-color': AnnotationOptions.TextColor,
    'text-size': AnnotationOptions.TextSize,
    settings: AnnotationOptions.Settings,
};
interface EventMap {
    'pressed-delete': null;
    'pressed-settings': { sourceEvent: Event };
    'pressed-lock': { locked: boolean };
    'pressed-move': null;
    'pointer-down': null;
    'pressed-escape': { sourceEvent: KeyboardEvent };
    'hid-overlays': null;
    'saved-color': {
        type: HasColorAnnotationType;
        colorPickerType: AnnotationOptionsColorPickerType;
        color: string | undefined;
        cancelled: boolean;
    };
    'updated-color': {
        type: HasColorAnnotationType;
        colorPickerType: AnnotationOptionsColorPickerType;
        colorOpacity: string;
        color: string;
        opacity: number;
        isMultiColor: boolean;
    };
    'updated-font-size': { type: HasFontSizeAnnotationType; fontSize: number };
    'updated-line-style': { type: HasLineStyleAnnotationType; lineStyleType: AnnotationLineStyleType };
    'updated-line-width': { type: HasLineStyleAnnotationType; strokeWidth: number };
}

interface AnnotationOptionsButtonOptions extends _ModuleSupport.ToolbarButtonOptions {
    type: 'button' | 'switch';
    value: AnnotationOptions;
    checkedOverrides?: ToolbarButton;
    color?: string;
    strokeWidth?: number;
    isMultiColor?: boolean;
    keyboardOnly?: boolean;
}

// Appended whenever the toolbar opens from the keyboard, whatever the `buttons` options say, since a keyboard user has
// no other way to move an annotation.
const KEYBOARD_ONLY_BUTTONS: AnnotationOptionsButtonOptions[] = [
    { type: 'button', value: AnnotationOptions.Move, icon: 'move', tooltip: 'toolbarAnnotationsMove', pressed: false },
];

class AnnotationOptionsButtonWidget extends ToolbarButtonWidget {
    public constructor(localeManager: _ModuleSupport.LocaleManager) {
        super(localeManager, false);
    }

    public override update(options: AnnotationOptionsButtonOptions, interactionOptions: ButtonInteractionOptions) {
        super.update(options, interactionOptions);

        if (options.value === AnnotationOptions.LineStrokeWidth) {
            this.updateLineStrokeWidth(options);
        }

        if (
            options.value === AnnotationOptions.FillColor ||
            options.value === AnnotationOptions.LineColor ||
            options.value === AnnotationOptions.TextColor
        ) {
            this.updateFillColor(options);
        }
    }

    private updateFillColor(options: AnnotationOptionsButtonOptions) {
        this.addClass('ag-charts-annotations__color-picker-button');
        this.toggleClass('ag-charts-annotations__color-picker-button--multi-color', options.isMultiColor);
        this.setCSSVariable('--color', options.color ?? null);
    }

    private updateLineStrokeWidth(options: AnnotationOptionsButtonOptions) {
        this.addClass('ag-charts-annotations__stroke-width-button');
        this.setCSSVariable('--stroke-width', `${options.strokeWidth}px`);
    }
}

class FloatingAnnotationOptionsToolbar extends FloatingToolbar<
    AnnotationOptionsButtonOptions,
    AnnotationOptionsButtonWidget
> {
    protected override createButtonWidget() {
        return new AnnotationOptionsButtonWidget(this.localeManager);
    }
}

export class AnnotationOptionsToolbar {
    private enabled: boolean = true;
    private buttons: AnnotationOptionsButtonOptions[] = [];

    private readonly cleanup = new CleanupRegistry();

    readonly events = new EventEmitter<EventMap>();
    private visibleButtons: Array<AnnotationOptionsButtonOptions> = [];

    private readonly toolbar = new FloatingAnnotationOptionsToolbar(
        this.ctx,
        'ariaLabelAnnotationOptionsToolbar',
        'annotation-options'
    );
    private readonly colorPicker = new ColorPicker(this.ctx);
    private readonly textSizeMenu = new Menu(this.ctx, 'text-size');
    private readonly lineStyleTypeMenu = new Menu(this.ctx, 'annotations-line-style-type');
    private readonly lineStrokeWidthMenu = new Menu(this.ctx, 'annotations-line-stroke-width');

    /** Left unset so that opening by keyboard can default it on; an explicit value always overrides that. */
    private showActionButtons?: boolean;

    private openOverlay?: AnnotationOptions;
    private openOverlayAtPointerDown?: AnnotationOptions;

    private textSizeMenuMinWidth?: number;
    private lineStyleTypeMenuMinWidth?: number;
    private lineStrokeWidthMenuMinWidth?: number;

    constructor(
        private readonly ctx: DynamicContext<_ModuleSupport.ChartRegistry>,
        private readonly getActiveDatum: () => AnnotationDatum | undefined
    ) {
        this.cleanup.register(
            this.toolbar.addToolbarListener('button-pressed', this.onButtonPress.bind(this)),
            this.toolbar.addToolbarListener('toolbar-moved', this.onToolbarMoved.bind(this)),
            // Menus close on a window mousedown before the click lands, so capture what was open first.
            // eslint-disable-next-line aglint/widget-boundary -- Widget listeners offer no 'pointerdown' event.
            attachListener(this.toolbar.getElement(), 'pointerdown', (event: PointerEvent) => {
                this.openOverlayAtPointerDown = event.button === 0 ? this.getOpenOverlay() : undefined;
                this.events.emit('pointer-down', null);
            }),
            this.toolbar.addListener('keydown', ({ sourceEvent }) => {
                if (sourceEvent.key === 'Escape') this.events.emit('pressed-escape', { sourceEvent });
            }),
            () => {
                this.colorPicker.destroy();
                this.toolbar.destroy();
            }
        );
    }

    public destroy() {
        this.cleanup.flush();
    }

    public applyOptions(options: AgAnnotationOptionsToolbar & { enabled: boolean }) {
        this.enabled = options.enabled;
        this.toolbar.setButtonSize(options.buttonSize);
        this.showActionButtons = options.showActionButtons;
        this.buttons = (options.buttons ?? []).map((button) => ({
            ...button,
            type: button.type ?? 'button',
            value: TOOLBAR_BUTTON_OPTIONS[button.value],
        }));
    }

    public isEnabled() {
        return this.enabled;
    }

    /**
     * Whether the colour picker or settings dialog opened by `sourceEvent` shows Apply and Cancel buttons: the option
     * if it is set, otherwise only when it was opened with the keyboard. A keyboard press reaches here as a `keydown`.
     */
    public resolveShowActionButtons(sourceEvent: Event | undefined) {
        return this.showActionButtons ?? sourceEvent?.type === 'keydown';
    }

    public show() {
        if (!this.enabled) return;
        this.toolbar.show({ role: 'dialog', ariaLabel: this.ctx.localeManager.t('ariaLabelAnnotationOptionsToolbar') });
    }

    public hide() {
        this.toolbar.hide();
    }

    public containsFocus() {
        return this.toolbar.containsFocus();
    }

    public focusFirstButton() {
        this.toolbar.getButtonWidget(0)?.focus();
    }

    /** Shows the Move button as pressed while the arrow keys move the annotation. */
    public setMovePressed(pressed: boolean) {
        this.updateButtonByValue(AnnotationOptions.Move, { pressed });
    }

    public focusButton(value: AnnotationOptions) {
        const index = this.visibleButtons.findIndex((button) => button.value === value);
        if (index >= 0) this.toolbar.getButtonWidget(index)?.focus();
    }

    /** `keyboard` shows the `keyboardOnly` buttons and appends Move Annotation. */
    public updateButtons(datum: AnnotationDatum, keyboard = false) {
        if (!this.enabled) return;

        const visible = {
            [AnnotationOptions.LineStyleType]: hasLineStyle(datum),
            [AnnotationOptions.LineStrokeWidth]: hasLineStyle(datum),
            [AnnotationOptions.LineColor]: hasLineColor(datum),
            [AnnotationOptions.TextColor]: hasTextColor(datum),
            [AnnotationOptions.FillColor]: hasFillColor(datum),
            [AnnotationOptions.TextSize]: hasFontSize(datum),
            [AnnotationOptions.Settings]: hasSettings(datum),
            [AnnotationOptions.Lock]: true,
            [AnnotationOptions.Delete]: true,
            [AnnotationOptions.Move]: false,
        };
        this.visibleButtons = this.buttons.filter(
            (button) => visible[button.value] && (keyboard || !button.keyboardOnly)
        );
        if (keyboard) {
            this.visibleButtons.push(...KEYBOARD_ONLY_BUTTONS);
        }

        this.toolbar.clearButtons();
        this.toolbar.updateButtons(this.visibleButtons);

        this.refreshButtons(datum);
    }

    public setAnchorScene(scene: AnnotationScene) {
        if (this.toolbar.hasBeenDragged()) return;
        this.toolbar.setAnchor(scene.getAnchor());
    }

    public hideOverlays() {
        this.openOverlay = undefined;
        this.toolbar.clearActiveButton();
        this.colorPicker.hide({ lastFocus: null });
        this.textSizeMenu.hide();
        this.lineStyleTypeMenu.hide();
        this.lineStrokeWidthMenu.hide();
        this.events.emit('hid-overlays', null);
    }

    public isMenuVisible() {
        return (
            this.colorPicker.isVisible() ||
            this.textSizeMenu.isVisible() ||
            this.lineStyleTypeMenu.isVisible() ||
            this.lineStrokeWidthMenu.isVisible()
        );
    }

    public clearActiveButton() {
        this.openOverlay = undefined;
        this.toolbar.clearActiveButton();
    }

    public setDialogExpanded(value: AnnotationOptions, expanded: boolean) {
        const index = this.visibleButtons.findIndex((button) => button.value === value);
        this.toolbar.setDialogExpandedByIndex(index, expanded);
    }

    private getOpenOverlay() {
        switch (this.openOverlay) {
            case AnnotationOptions.LineStyleType:
                return this.lineStyleTypeMenu.isVisible() ? this.openOverlay : undefined;
            case AnnotationOptions.LineStrokeWidth:
                return this.lineStrokeWidthMenu.isVisible() ? this.openOverlay : undefined;
            case AnnotationOptions.TextSize:
                return this.textSizeMenu.isVisible() ? this.openOverlay : undefined;
            case AnnotationOptions.LineColor:
            case AnnotationOptions.FillColor:
            case AnnotationOptions.TextColor:
                return this.colorPicker.isVisible() ? this.openOverlay : undefined;
            default:
                return this.openOverlay;
        }
    }

    private updateColors(datum: AnnotationDatum) {
        this.updateColorPickerColor(
            AnnotationOptions.LineColor,
            getDefaultColor(datum, AnnotationOptions.LineColor),
            getDefaultOpacity(datum, AnnotationOptions.LineColor),
            isFibonacciType(datum) && datum.isMultiColor
        );
        this.updateColorPickerColor(
            AnnotationOptions.FillColor,
            getDefaultColor(datum, AnnotationOptions.FillColor),
            getDefaultOpacity(datum, AnnotationOptions.FillColor),
            isFibonacciType(datum) && datum.isMultiColor
        );
        this.updateColorPickerColor(
            AnnotationOptions.TextColor,
            getDefaultColor(datum, AnnotationOptions.TextColor),
            getDefaultOpacity(datum, AnnotationOptions.TextColor),
            isFibonacciType(datum) && datum.isMultiColor
        );
    }

    public updateColorPickerColor(
        colorPickerType: AnnotationOptionsColorPickerType,
        color?: string,
        opacity?: number,
        isMultiColor?: boolean
    ) {
        if (color != null && opacity != null) {
            const { r, g, b } = Color.fromString(color);
            color = Color.fromArray([r, g, b, opacity]).toHexString();
        }
        this.updateButtonByValue(colorPickerType as any, { color, isMultiColor });
    }

    private updateFontSize(fontSize: number | undefined) {
        this.updateButtonByValue(AnnotationOptions.TextSize, {
            label: fontSize == null ? undefined : String(fontSize),
        });
    }

    public updateLineStyleType(item: _ModuleSupport.MenuItem<AnnotationLineStyleType>) {
        this.updateButtonByValue(AnnotationOptions.LineStyleType, {
            icon: item.icon,
        });
    }

    public updateStrokeWidth(item: _ModuleSupport.MenuItem<number>) {
        this.updateButtonByValue(AnnotationOptions.LineStrokeWidth, {
            label: item.label,
            strokeWidth: item.value,
        });
    }

    private onButtonPress({
        event,
        button,
        buttonWidget,
    }: _ModuleSupport.ToolbarEventMap<AnnotationOptionsButtonOptions>['button-pressed']) {
        const datum = this.getActiveDatum();
        // A pointer click is always preceded by its own pointerdown; a keyboard press must ignore a stale snapshot.
        const atPointerDown = event.device === 'keyboard' ? undefined : this.openOverlayAtPointerDown;
        const wasOpen = (atPointerDown ?? this.getOpenOverlay()) === button.value;
        this.openOverlayAtPointerDown = undefined;
        if (!datum) return;

        this.hideOverlays();
        if (wasOpen) return;

        switch (button.value) {
            case AnnotationOptions.LineStyleType: {
                const lineStyle = hasLineStyle(datum) ? getLineStyle(datum.lineDash) : undefined;
                this.openOverlay = button.value;
                this.lineStyleTypeMenu.show<AnnotationLineStyleType>(buttonWidget, {
                    items: LINE_STYLE_TYPE_ITEMS,
                    ariaLabel: this.ctx.localeManager.t('toolbarAnnotationsLineStyle'),
                    value: lineStyle,
                    minWidth: this.lineStyleTypeMenuMinWidth,
                    onPress: (item) => this.onLineStyleTypeMenuPress(item, datum),
                    class: 'ag-charts-annotations__line-style-type-menu',
                });
                break;
            }

            case AnnotationOptions.LineStrokeWidth: {
                const strokeWidth = hasLineStyle(datum) ? datum.strokeWidth : undefined;
                this.openOverlay = button.value;
                this.lineStrokeWidthMenu.show<number>(buttonWidget, {
                    items: LINE_STROKE_WIDTH_ITEMS,
                    ariaLabel: this.ctx.localeManager.t('toolbarAnnotationsLineStrokeWidth'),
                    value: strokeWidth,
                    minWidth: this.lineStrokeWidthMenuMinWidth,
                    onPress: (item) => this.onLineStrokeWidthMenuPress(item, datum),
                    class: 'ag-charts-annotations__line-stroke-width-menu',
                });
                break;
            }

            case AnnotationOptions.LineColor:
            case AnnotationOptions.FillColor:
            case AnnotationOptions.TextColor: {
                this.openOverlay = button.value;
                this.toolbar.toggleActiveButtonByIndex(button.index);
                this.setDialogExpanded(button.value, true);
                this.colorPicker.show({
                    color: getDefaultColor(datum, button.value),
                    opacity: getDefaultOpacity(datum, button.value),
                    sourceEvent: event.sourceEvent,
                    showActionButtons: this.resolveShowActionButtons(event.sourceEvent),
                    hasMultiColorOption: isFibonacciType(datum),
                    isMultiColor: isFibonacciType(datum) && datum.isMultiColor,
                    onChange: datum == null ? undefined : this.onColorPickerChange.bind(this, button.value, datum),
                    onChangeHide: ((type: AnnotationOptionsColorPickerType, cancelled: boolean) => {
                        this.events.emit('saved-color', {
                            type: datum.type,
                            colorPickerType: button.value as AnnotationOptionsColorPickerType,
                            color: getDefaultColor(datum, type),
                            cancelled,
                        });
                    }).bind(this, button.value),
                    onHide: () => this.setDialogExpanded(button.value, false),
                });
                break;
            }

            case AnnotationOptions.TextSize: {
                const fontSize = isTextType(datum) ? datum.fontSize : undefined;
                this.openOverlay = button.value;
                this.textSizeMenu.show<number>(buttonWidget, {
                    items: TEXT_SIZE_ITEMS,
                    ariaLabel: this.ctx.localeManager.t('toolbarAnnotationsTextSize'),
                    value: fontSize,
                    minWidth: this.textSizeMenuMinWidth,
                    onPress: (item) => this.onTextSizeMenuPress(item, datum),
                    class: 'ag-charts-annotations__text-size-menu',
                });
                break;
            }

            case AnnotationOptions.Delete: {
                this.events.emit('pressed-delete', null);
                break;
            }

            case AnnotationOptions.Lock: {
                datum.locked = !datum.locked;
                this.refreshButtons(datum);
                this.events.emit('pressed-lock', { locked: datum.locked });
                break;
            }

            case AnnotationOptions.Settings: {
                this.openOverlay = button.value;
                this.toolbar.toggleActiveButtonByIndex(button.index);
                this.events.emit('pressed-settings', event);
                break;
            }

            case AnnotationOptions.Move: {
                this.events.emit('pressed-move', null);
                break;
            }
        }
    }

    private onToolbarMoved(event: { buttonBounds: BoxBounds[]; popoverBounds: BoxBounds }) {
        const { buttonBounds, popoverBounds } = event;

        const colorPickerAnchor = { x: popoverBounds.x, y: popoverBounds.y + popoverBounds.height + 4 };
        const colorPickerFallbackAnchor = { y: popoverBounds.y - 4 };
        this.colorPicker.setAnchor(colorPickerAnchor, colorPickerFallbackAnchor);

        for (const [index, bounds] of buttonBounds.entries()) {
            const button = this.visibleButtons.at(index);
            if (!button) continue;

            const anchor = { x: bounds.x, y: bounds.y + bounds.height - 1 };
            const fallbackAnchor = { y: bounds.y };

            switch (button.value) {
                case AnnotationOptions.LineStrokeWidth: {
                    this.lineStrokeWidthMenuMinWidth = bounds.width;
                    this.lineStrokeWidthMenu.setAnchor(anchor, fallbackAnchor);
                    break;
                }

                case AnnotationOptions.LineStyleType: {
                    this.lineStyleTypeMenuMinWidth = bounds.width;
                    this.lineStyleTypeMenu.setAnchor(anchor, fallbackAnchor);
                    break;
                }

                case AnnotationOptions.TextSize: {
                    this.textSizeMenuMinWidth = bounds.width;
                    this.textSizeMenu.setAnchor(anchor, fallbackAnchor);
                    break;
                }
            }
        }
    }

    private onColorPickerChange(
        colorPickerType: AnnotationOptionsColorPickerType,
        datum: AnnotationDatum,
        colorOpacity: string,
        color: string,
        opacity: number,
        isMultiColor: boolean
    ) {
        this.events.emit('updated-color', {
            type: datum.type,
            colorPickerType,
            colorOpacity,
            color,
            opacity,
            isMultiColor,
        });
        this.updateColorPickerColor(colorPickerType, colorOpacity, opacity, isMultiColor);
    }

    private onTextSizeMenuPress(item: _ModuleSupport.MenuItem<number>, datum?: AnnotationDatum) {
        if (!hasFontSize(datum)) return;

        const fontSize = item.value;
        this.events.emit('updated-font-size', { type: datum.type, fontSize });
        this.updateFontSize(fontSize);
    }

    private onLineStyleTypeMenuPress(item: _ModuleSupport.MenuItem<AnnotationLineStyleType>, datum?: AnnotationDatum) {
        if (!hasLineStyle(datum)) return;

        const type = item.value;
        this.events.emit('updated-line-style', { type: datum.type, lineStyleType: type });
        this.updateLineStyleType(item);
    }

    private onLineStrokeWidthMenuPress(item: _ModuleSupport.MenuItem<number>, datum?: AnnotationDatum) {
        if (!hasLineStyle(datum)) {
            return;
        }

        const strokeWidth = item.value;
        this.events.emit('updated-line-width', { type: datum.type, strokeWidth });
        this.updateStrokeWidth(item);
    }

    public refreshButtons(datum: AnnotationDatum) {
        const locked = datum.locked ?? false;

        for (const [index, button] of this.visibleButtons.entries()) {
            if (button == null) continue;
            if (button.type === 'switch') {
                this.updateButtonByIndex(index, withSwitchState(button, locked));
            } else {
                this.toolbar.toggleButtonEnabledByIndex(index, !locked);
            }
        }

        if (hasFontSize(datum)) this.updateFontSize(datum.fontSize);
        this.updateColors(datum);
        this.updateLineStyles(datum);
    }

    private updateLineStyles(datum: AnnotationDatum) {
        if (!hasLineStyle(datum)) return;

        const strokeWidth = datum.strokeWidth ?? 1;
        const lineStyleType = getLineStyle(datum.lineDash);

        this.updateStrokeWidth({
            strokeWidth,
            value: strokeWidth,
            label: String(strokeWidth),
        });

        this.updateLineStyleType(
            LINE_STYLE_TYPE_ITEMS.find((item) => item.value === lineStyleType) ?? LINE_STYLE_TYPE_ITEMS[0]
        );
    }

    private updateButtonByValue(value: AnnotationOptions, change: Partial<AnnotationOptionsButtonOptions>) {
        const index = this.visibleButtons.findIndex((button) => button.value === value);
        if (index === -1) return;
        this.updateButtonByIndex(index, change);
    }

    private updateButtonByIndex(index: number, change: Partial<AnnotationOptionsButtonOptions>) {
        const button = this.visibleButtons.at(index);
        if (!button) return;
        this.toolbar.updateButtonByIndex(index, {
            ...button,
            ...change,
            type: change.type ?? button.type,
            value: change.value ?? button.value,
        });
    }
}
