import { _ModuleSupport } from 'ag-charts-community';
import {
    ContainerWidget,
    DatalistWidget,
    type DynamicContext,
    EventEmitter,
    LabelWidget,
    type Widget,
    createElementId,
} from 'ag-charts-core';

import type { ColorPickerOptions } from '../../../components/color-picker/colorPicker';
import { Dialog, type DialogCloseOutcome, type DialogOptions } from '../../../components/dialog/dialog';
import { getDefaultColor, getDefaultOpacity } from '../annotationDatums';
import {
    type AnnotationContext,
    type AnnotationLineStyleType,
    type AnnotationOptionsColorPickerType,
    AnnotationType,
    type ChannelTextPosition,
    type FibonacciBands,
    type LineTextAlignment,
    type LineTextPosition,
} from '../annotationTypes';
import { FIBONACCI_RATIO_ITEMS, LINE_STROKE_WIDTH_ITEMS, TEXT_SIZE_ITEMS } from '../annotationsMenuOptions';
import type {
    LinearDialogDatumType,
    SettingsDialogDatumType,
    ShapeDatumType,
    TextualDatumType,
} from '../annotationsSuperTypes';
import { dateRangeDatum, priceRangeDatum } from '../measurer/measurerDatum';
import {
    type CoordinateChangeProps,
    type CoordinateField,
    type CoordinateKind,
    type CoordinateRow,
    type HeightRow,
    type PointRow,
    displayCoordinate,
    formatCoordinate,
    getCoordinateFields,
    isBandOffsetKind,
    isHeightRow,
    isPointRow,
    isPositionKind,
    parseCoordinate,
    resolveCoordinate,
} from '../utils/coordinates';
import { hasBackground, hasExtendable, hasFillColor, hasLineColor } from '../utils/has';
import { getLineStyle } from '../utils/line';
import { isChannelType, isFibonacciType, isShapeType, isTextType } from '../utils/types';

export interface LinearSettingsDialogOptions extends DialogOptions {
    initialSelectedTab: 'line' | 'text';
    getContext: () => AnnotationContext | undefined;
    onChangeCoordinates: (props: CoordinateChangeProps) => void;
    onChangeLine: (props: LinearSettingsDialogLineChangeProps) => void;
    onChangeText: (props: LinearSettingsDialogTextChangeProps) => void;
    onChangeTextContent: (text: string) => void;
    onChangeFillColor: Required<ColorPickerOptions>['onChange'];
    onChangeHideFillColor: () => void;
    onChangeLineColor: Required<ColorPickerOptions>['onChange'];
    onChangeHideLineColor: () => void;
    onChangeLineStyleType: (lineStyleType: AnnotationLineStyleType) => void;
    onChangeLineStyleWidth: (strokeWidth: number) => void;
    onChangeTextColor: Required<ColorPickerOptions>['onChange'];
    onChangeHideTextColor: () => void;
    onChangeTextFontSize: (fontSize: number) => void;
    /** Called as a colour picker opens; the function it returns puts back what the colour changes beyond the colour. */
    captureColor: (colorType: AnnotationOptionsColorPickerType) => () => void;
    /** Called as the dialog closes, with how it closed. */
    onClose?: (outcome: DialogCloseOutcome) => void;
}

/** The options of `LinearSettingsDialogOptions` that are called when the user changes something; the colours mark it themselves. */
const CHANGE_CALLBACKS = [
    'onChangeCoordinates',
    'onChangeLine',
    'onChangeText',
    'onChangeTextContent',
    'onChangeLineStyleType',
    'onChangeLineStyleWidth',
    'onChangeTextFontSize',
] as const satisfies Array<keyof LinearSettingsDialogOptions>;

export interface LinearSettingsDialogLineChangeProps {
    extendStart?: boolean;
    extendEnd?: boolean;
    extendAbove?: boolean;
    extendBelow?: boolean;
    extendLeft?: boolean;
    extendRight?: boolean;
    reverse?: boolean;
    showFill?: boolean;
    bands?: FibonacciBands;
}

export interface LinearSettingsDialogTextChangeProps {
    alignment?: LineTextAlignment;
    position?: LineTextPosition | ChannelTextPosition;
    label?: string;
}

// Each label is a whole string of its own, as a translation cannot assume the order its parts read in.
const COORDINATE_LABELS = {
    point: {
        x: 'dialogInputCoordinatesPointX',
        y: 'dialogInputCoordinatesPointY',
        xOffset: 'dialogInputCoordinatesPointOffsetX',
        yOffset: 'dialogInputCoordinatesPointOffsetY',
        xRatio: 'dialogInputCoordinatesPointRatioX',
        yRatio: 'dialogInputCoordinatesPointRatioY',
        xPixels: 'dialogInputCoordinatesPointPixelsX',
        yPixels: 'dialogInputCoordinatesPointPixelsY',
    },
    start: {
        x: 'dialogInputCoordinatesStartX',
        y: 'dialogInputCoordinatesStartY',
        xOffset: 'dialogInputCoordinatesStartOffsetX',
        yOffset: 'dialogInputCoordinatesStartOffsetY',
        xRatio: 'dialogInputCoordinatesStartRatioX',
        yRatio: 'dialogInputCoordinatesStartRatioY',
        xPixels: 'dialogInputCoordinatesStartPixelsX',
        yPixels: 'dialogInputCoordinatesStartPixelsY',
    },
    end: {
        x: 'dialogInputCoordinatesEndX',
        y: 'dialogInputCoordinatesEndY',
        xOffset: 'dialogInputCoordinatesEndOffsetX',
        yOffset: 'dialogInputCoordinatesEndOffsetY',
        xRatio: 'dialogInputCoordinatesEndRatioX',
        yRatio: 'dialogInputCoordinatesEndRatioY',
        xPixels: 'dialogInputCoordinatesEndPixelsX',
        yPixels: 'dialogInputCoordinatesEndPixelsY',
    },
    endRetracement: {
        x: 'dialogInputCoordinatesEndRetracementX',
        y: 'dialogInputCoordinatesEndRetracementY',
        xOffset: 'dialogInputCoordinatesEndRetracementOffsetX',
        yOffset: 'dialogInputCoordinatesEndRetracementOffsetY',
        xRatio: 'dialogInputCoordinatesEndRetracementRatioX',
        yRatio: 'dialogInputCoordinatesEndRetracementRatioY',
        xPixels: 'dialogInputCoordinatesEndRetracementPixelsX',
        yPixels: 'dialogInputCoordinatesEndRetracementPixelsY',
    },
    value: {
        x: 'dialogInputCoordinatesValueX',
        y: 'dialogInputCoordinatesValueY',
        xOffset: 'dialogInputCoordinatesValueOffsetX',
        yOffset: 'dialogInputCoordinatesValueOffsetY',
        xRatio: 'dialogInputCoordinatesValueRatioX',
        yRatio: 'dialogInputCoordinatesValueRatioY',
        xPixels: 'dialogInputCoordinatesValuePixelsX',
        yPixels: 'dialogInputCoordinatesValuePixelsY',
    },
} as const satisfies Record<Exclude<CoordinateRow, HeightRow>, Record<`${'x' | 'y'}${CoordinateLabelPart}`, string>>;

type CoordinateLabelPart = '' | 'Offset' | 'Ratio' | 'Pixels';

const COORDINATE_KIND_LABEL_PARTS: Partial<Record<CoordinateKind, CoordinateLabelPart>> = {
    'band-offset': 'Offset',
    ratio: 'Ratio',
    offset: 'Pixels',
};

const COORDINATE_HEIGHT_LABELS: Record<HeightRow, string> = {
    height: 'dialogInputCoordinatesHeightY',
    startHeight: 'dialogInputCoordinatesStartHeightY',
    endHeight: 'dialogInputCoordinatesEndHeightY',
};

/** The label of a row that is named on its own, rather than by the point and axis it positions. */
const COORDINATE_ROW_LABELS: Record<Exclude<CoordinateRow, PointRow>, string> = {
    value: 'dialogInputCoordinatesValue',
    height: 'dialogInputCoordinatesHeight',
    startHeight: 'dialogInputCoordinatesStartHeight',
    endHeight: 'dialogInputCoordinatesEndHeight',
};

const COORDINATE_UNIT_LABELS: Partial<Record<CoordinateKind, string>> = {
    ratio: 'dialogInputCoordinatesUnitPercent',
    offset: 'dialogInputCoordinatesUnitPixels',
};

const COORDINATE_INPUT_TYPES = {
    number: 'number',
    time: 'datetime-local',
    'ordinal-time': 'datetime-local',
    'unit-time': 'datetime-local',
    category: 'text',
    'band-offset': 'number',
    ratio: 'number',
    offset: 'number',
} as const satisfies Record<CoordinateKind, string>;

function getCoordinateLabelKey({ row, axis, kind }: CoordinateField) {
    if (isHeightRow(row)) {
        return COORDINATE_HEIGHT_LABELS[row];
    }
    return COORDINATE_LABELS[row][`${axis}${COORDINATE_KIND_LABEL_PARTS[kind] ?? ''}`];
}

function getCoordinateInputType({ kind, timePrecision }: CoordinateField) {
    return timePrecision === 'day' ? 'date' : COORDINATE_INPUT_TYPES[kind];
}

const COLOR_PICKER_ALT_TEXT = {
    'line-color': 'toolbarAnnotationsLineColor',
    'fill-color': 'dialogInputFillColorPickerAltText',
    'text-color': 'dialogInputColorPickerAltText',
} as const satisfies Record<AnnotationOptionsColorPickerType, string>;

type SettingsTabs = Record<string, { label: string; panel: Widget; onShow?: () => void }>;

interface EventMap {
    hidden: null;
}

export class AnnotationSettingsDialog extends Dialog {
    readonly events = new EventEmitter<EventMap>();

    private refreshCoordinateInputs?: () => void;
    private onClose?: (outcome: DialogCloseOutcome) => void;
    private captureColor?: LinearSettingsDialogOptions['captureColor'];

    constructor(ctx: DynamicContext<_ModuleSupport.ChartRegistry>) {
        super(ctx, 'settings');
    }

    protected override onHide() {
        this.refreshCoordinateInputs = undefined;
        // First, as closing a colour picker in the dialog reports its change.
        super.onHide();
        const { onClose, closeOutcome } = this;
        this.onClose = undefined;
        onClose?.(closeOutcome);
        this.events.emit('hidden', null);
    }

    /** Brings the Coordinates tab up to date with its annotation, which a drag changes while the dialog is open. */
    public refreshCoordinates() {
        this.refreshCoordinateInputs?.();
    }

    public show(datum: SettingsDialogDatumType, passedOptions: LinearSettingsDialogOptions) {
        const options = this.trackChanges(passedOptions);
        this.onClose = options.onClose;
        this.captureColor = options.captureColor;
        const tabsOptions: SettingsTabs =
            isTextType(datum) || isShapeType(datum)
                ? this.createTextualTabs(datum, options)
                : this.createLinearTabs(datum, options);

        const initial = options.initialSelectedTab in tabsOptions ? options.initialSelectedTab : undefined;
        const { tabs, initialFocus } = this.createTabs(
            'ariaLabelSettingsTabBar',
            initial ?? Object.keys(tabsOptions)[0],
            tabsOptions
        );
        options.initialFocus = initialFocus;

        const popover = this.showWithChildren([tabs], options);
        popover.addClass('ag-charts-dialog--annotation-settings');
    }

    /** Wraps the options' change callbacks so that any change enables Apply. */
    private trackChanges(options: LinearSettingsDialogOptions): LinearSettingsDialogOptions {
        const tracked = { ...options };
        for (const key of CHANGE_CALLBACKS) {
            const callback = options[key] as (...args: unknown[]) => void;
            (tracked[key] as (...args: unknown[]) => void) = (...args) => {
                this.markChanged();
                callback(...args);
            };
        }
        return tracked;
    }

    private createLinearTabs(datum: LinearDialogDatumType, options: LinearSettingsDialogOptions) {
        const lineTab = this.createLinearLineTab(datum, options);
        const textTab = this.createLinearTextTab(datum, options);

        let lineLabel = 'dialogHeaderLine';
        if (isChannelType(datum)) {
            lineLabel = 'dialogHeaderChannel';
        } else if (isFibonacciType(datum)) {
            lineLabel = 'dialogHeaderFibonacciRange';
        } else if (datum.type === AnnotationType.DateRange) {
            lineLabel = 'dialogHeaderDateRange';
        } else if (datum.type === AnnotationType.PriceRange) {
            lineLabel = 'dialogHeaderPriceRange';
        } else if (datum.type === AnnotationType.DatePriceRange) {
            lineLabel = 'dialogHeaderDatePriceRange';
        }

        const coordinatesTab = this.createCoordinatesTab(datum, options);
        return {
            line: {
                label: lineLabel,
                panel: lineTab,
            },
            text: {
                label: 'dialogHeaderText',
                panel: textTab.panel,
                onShow: textTab.onShow,
            },
            ...(coordinatesTab && { coordinates: { label: 'dialogHeaderCoordinates', panel: coordinatesTab } }),
        };
    }

    private createTextualTabs(datum: TextualDatumType | ShapeDatumType, options: LinearSettingsDialogOptions) {
        const textTab = isTextType(datum) ? this.createTextualTextTab(datum, options) : undefined;
        const styleTab =
            hasFillColor(datum) || hasLineColor(datum) ? this.createTextualStyleTab(datum, options) : undefined;
        const coordinatesTab = this.createCoordinatesTab(datum, options);
        return {
            ...(textTab && { text: { label: 'dialogHeaderText', panel: textTab.panel, onShow: textTab.onShow } }),
            ...(styleTab && { style: { label: 'dialogHeaderStyle', panel: styleTab } }),
            ...(coordinatesTab && { coordinates: { label: 'dialogHeaderCoordinates', panel: coordinatesTab } }),
        };
    }

    private createTextualTextTab(datum: TextualDatumType, options: LinearSettingsDialogOptions) {
        const panel = this.createTabPanel();

        const textArea = this.createTextArea({
            placeholder: 'inputTextareaPlaceholder',
            value: datum.text,
            onChange: options.onChangeTextContent,
        });
        panel.addChild(textArea);

        const inputGroupLine = this.createInputGroupLine();
        inputGroupLine.addChild(this.createFontSizeSelect(datum.fontSize, options.onChangeTextFontSize));
        inputGroupLine.addChild(
            this.createColorPickerInput(
                'text-color',
                getDefaultColor(datum, 'text-color'),
                getDefaultOpacity(datum, 'text-color'),
                false,
                false,
                options.onChangeTextColor,
                options.onChangeHideTextColor
            )
        );
        panel.addChild(inputGroupLine);

        return { panel, onShow: () => textArea.focusCursorAtEnd() };
    }

    private createTextualStyleTab(datum: TextualDatumType | ShapeDatumType, options: LinearSettingsDialogOptions) {
        const panel = this.createTabPanel();
        const inputGroupLine = this.createInputGroupLine();

        if (hasLineColor(datum)) {
            inputGroupLine.addChild(
                this.createColorPickerInput(
                    'line-color',
                    getDefaultColor(datum, 'line-color'),
                    getDefaultOpacity(datum, 'line-color'),
                    false,
                    false,
                    options.onChangeLineColor,
                    options.onChangeHideLineColor
                )
            );
        }
        if (hasFillColor(datum)) {
            inputGroupLine.addChild(
                this.createColorPickerInput(
                    'fill-color',
                    getDefaultColor(datum, 'fill-color'),
                    getDefaultOpacity(datum, 'fill-color'),
                    false,
                    false,
                    options.onChangeFillColor,
                    options.onChangeHideFillColor
                )
            );
        }
        panel.addChild(inputGroupLine);

        return panel;
    }

    private createLinearLineTab(datum: LinearDialogDatumType, options: LinearSettingsDialogOptions) {
        const panel = this.createTabPanel();

        const groupOne = this.createInputGroupLine();
        const groupTwo = this.createInputGroupLine();

        const hasMultiColorOption = isFibonacciType(datum);
        const lineColorPicker = this.createColorPickerInput(
            'line-color',
            getDefaultColor(datum, 'line-color'),
            getDefaultOpacity(datum, 'line-color'),
            isFibonacciType(datum) ? datum.isMultiColor : false,
            hasMultiColorOption,
            options.onChangeLineColor,
            options.onChangeHideLineColor
        );

        const strokeWidth = this.createStrokeWidthSelect(datum.strokeWidth ?? 2, options.onChangeLineStyleWidth);
        const lineStyle = this.createLineStyleRadioGroup(getLineStyle(datum.lineDash), options.onChangeLineStyleType);

        groupOne.addChild(lineColorPicker);

        if (hasBackground(datum)) {
            const fillColorPicker = this.createColorPickerInput(
                'fill-color',
                getDefaultColor(datum, 'fill-color'),
                getDefaultOpacity(datum, 'fill-color'),
                false,
                false,
                options.onChangeFillColor,
                options.onChangeHideFillColor
            );

            groupOne.addChild(fillColorPicker);
            groupTwo.addChild(strokeWidth);
        } else if (isFibonacciType(datum)) {
            groupOne.addChild(
                this.createCheckbox({
                    label: 'dialogInputShowFill',
                    checked: datum.showFill ?? true,
                    onChange: (showFill) => options.onChangeLine({ showFill }),
                })
            );
            groupTwo.addChild(strokeWidth);
        } else {
            groupOne.addChild(strokeWidth);
        }

        groupTwo.addChild(lineStyle);

        panel.addChild(groupOne);
        panel.addChild(groupTwo);

        if (isFibonacciType(datum)) {
            panel.addChild(
                this.createFibonacciRatioSelect(datum.bands ?? 10, (bands) => options.onChangeLine({ bands }))
            );
        }

        if (hasExtendable(datum)) {
            panel.addChild(
                this.createCheckbox({
                    label: isChannelType(datum) ? 'dialogInputExtendChannelStart' : 'dialogInputExtendLineStart',
                    checked: datum.extendStart ?? false,
                    onChange: (extendStart) => options.onChangeLine({ extendStart }),
                })
            );
            panel.addChild(
                this.createCheckbox({
                    label: isChannelType(datum) ? 'dialogInputExtendChannelEnd' : 'dialogInputExtendLineEnd',
                    checked: datum.extendEnd ?? false,
                    onChange: (extendEnd) => options.onChangeLine({ extendEnd }),
                })
            );
        }

        if (dateRangeDatum.is(datum)) {
            panel.addChild(
                this.createCheckbox({
                    label: 'dialogInputExtendAbove',
                    checked: datum.extendAbove ?? false,
                    onChange: (extendAbove) => options.onChangeLine({ extendAbove }),
                })
            );
            panel.addChild(
                this.createCheckbox({
                    label: 'dialogInputExtendBelow',
                    checked: datum.extendBelow ?? false,
                    onChange: (extendBelow) => options.onChangeLine({ extendBelow }),
                })
            );
        }

        if (priceRangeDatum.is(datum)) {
            panel.addChild(
                this.createCheckbox({
                    label: 'dialogInputExtendLeft',
                    checked: datum.extendLeft ?? false,
                    onChange: (extendLeft) => options.onChangeLine({ extendLeft }),
                })
            );
            panel.addChild(
                this.createCheckbox({
                    label: 'dialogInputExtendRight',
                    checked: datum.extendRight ?? false,
                    onChange: (extendRight) => options.onChangeLine({ extendRight }),
                })
            );
        }

        if (isFibonacciType(datum)) {
            panel.addChild(
                this.createCheckbox({
                    label: 'dialogInputReverse',
                    checked: datum.reverse ?? false,
                    onChange: (reverse) => options.onChangeLine({ reverse }),
                })
            );
        }

        return panel;
    }

    private createLinearTextTab(datum: LinearDialogDatumType, options: LinearSettingsDialogOptions) {
        const panel = this.createTabPanel();

        const textArea = this.createTextArea({
            placeholder: 'inputTextareaPlaceholder',
            value: datum.text.label,
            onChange: (value) => options.onChangeText({ label: value }),
        });

        const fontSize = this.createFontSizeSelect(datum.text.fontSize, options.onChangeTextFontSize);
        const colorPicker = this.createColorPickerInput(
            'text-color',
            datum.text.color,
            1,
            false,
            false,
            options.onChangeTextColor,
            options.onChangeHideTextColor
        );

        const textPosition = datum.text.position === 'inside' ? 'center' : datum.text.position;
        const position = this.createPositionRadioGroup(textPosition ?? 'top', (value) =>
            options.onChangeText({ position: value as unknown as LineTextPosition | ChannelTextPosition })
        );
        const alignment = this.createAlignmentRadioGroup(datum.text.alignment ?? 'center', (value) =>
            options.onChangeText({ alignment: value as unknown as LineTextAlignment })
        );

        const inputGroupLine = this.createInputGroupLine();
        inputGroupLine.addChild(fontSize);
        inputGroupLine.addChild(colorPicker);
        inputGroupLine.addChild(position);
        inputGroupLine.addChild(alignment);
        panel.addChild(textArea);
        panel.addChild(inputGroupLine);

        return { panel, onShow: () => textArea.focusCursorAtEnd() };
    }

    private createCoordinatesTab(datum: SettingsDialogDatumType, options: LinearSettingsDialogOptions) {
        const context = options.getContext();
        if (!context) {
            return;
        }

        const fields = getCoordinateFields(datum, context);
        if (fields.length === 0) {
            return;
        }

        const rows = new Map<CoordinateRow, CoordinateField[]>();
        for (const field of fields) {
            const rowFields = rows.get(field.row) ?? [];
            rowFields.push(field);
            rows.set(field.row, rowFields);
        }

        const refreshes = new Map<string, (next: CoordinateField) => void>();
        const panel = this.createTabPanel();
        const createInput = (field: CoordinateField, inline: boolean) => {
            const { widget, refresh } = this.createCoordinateInput(field, inline, options);
            refreshes.set(getCoordinateLabelKey(field), refresh);
            return widget;
        };
        // A single value, band offset or height has its label alongside; a band offset is on a row of its own.
        const addRow = (rowFields: CoordinateField[], follows = false) => {
            const inline = rowFields.length === 1;
            panel.addChild(
                this.createInputRow(
                    rowFields.map((field) => createInput(field, inline)),
                    follows
                )
            );
        };
        const isPositionField = (field: CoordinateField) => isPositionKind(field.kind);
        const isBandOffsetField = (field: CoordinateField) => isBandOffsetKind(field.kind);
        for (const rowFields of rows.values()) {
            const values = rowFields.filter((field) => !isBandOffsetField(field));
            if (values.some(isPositionField)) {
                const columns = (['x', 'y'] as const).flatMap((axis) => {
                    const axisFields = values.filter((field) => field.axis === axis);
                    return axisFields.some(isPositionField)
                        ? [this.createPositionCoordinate(axisFields, (field) => createInput(field, true))]
                        : axisFields.map((field) => createInput(field, false));
                });
                panel.addChild(this.createInputRow(columns));
            } else {
                addRow(values);
            }
            for (const bandOffset of rowFields.filter(isBandOffsetField)) {
                addRow([bandOffset], true);
            }
        }

        this.refreshCoordinateInputs = () => {
            const current = options.getContext();
            for (const field of current ? getCoordinateFields(datum, current) : []) {
                refreshes.get(getCoordinateLabelKey(field))?.(field);
            }
        };

        return panel;
    }

    /** An axis given as a series area position: its label above its percentage and pixel inputs. */
    private createPositionCoordinate(fields: CoordinateField[], createInput: (field: CoordinateField) => Widget) {
        const [{ row, axis }] = fields;
        const label = isPointRow(row) ? COORDINATE_LABELS[row][axis] : COORDINATE_ROW_LABELS[row];
        const labelWidget = new LabelWidget(this.ctx.localeManager.t(label), 'ag-charts-dialog__input-group-label');
        labelWidget.id = createElementId();
        const column = new ContainerWidget('ag-charts-dialog__position-coordinate');
        column.setAriaRole('group');
        column.setAriaLabelledBy(labelWidget.id);
        column.addChild(labelWidget);
        column.addChild(this.createInputRow(fields.map(createInput)));
        return column;
    }

    private createCoordinateInput(initial: CoordinateField, inline: boolean, options: LinearSettingsDialogOptions) {
        const { localeManager } = this.ctx;
        const ariaLabel = localeManager.t(getCoordinateLabelKey(initial));

        const suggestions = initial.suggestions && new DatalistWidget(initial.suggestions());

        let field = initial;
        let committed = field.value;
        const input = this.createInput({
            ariaLabel,
            type: getCoordinateInputType(field),
            value: displayCoordinate(field.value, field.fractionDigits),
            step: field.step,
            range: field.range,
            list: suggestions?.id,
            onChange: (text) => {
                const context = options.getContext();
                const parsed = parseCoordinate(text, field.kind);
                const resolved = parsed == null || !context ? undefined : resolveCoordinate(field, parsed, context);
                const props = resolved == null ? undefined : field.toProps(resolved);
                if (resolved == null || props == null) {
                    input.value = displayCoordinate(committed, field.fractionDigits);
                    return;
                }

                // A value that resolves to the one already set, such as a date snapped to the same bar, is not a change.
                const formatted = formatCoordinate(resolved, field.kind, field.timePrecision);
                input.value = displayCoordinate(formatted, field.fractionDigits);
                if (formatted !== committed) {
                    committed = formatted;
                    options.onChangeCoordinates(props);
                }
            },
        });

        // An input being typed into keeps its text; the datum it will be compared against is still brought up to date.
        const refresh = (next: CoordinateField) => {
            field = next;
            committed = next.value;
            const type = getCoordinateInputType(next);
            if (type === 'date' || type === 'datetime-local') {
                input.setType(type);
            }
            input.setStep(next.step);
            if (!input.isFocused()) {
                input.value = displayCoordinate(committed, field.fractionDigits);
            }
        };

        const unit = COORDINATE_UNIT_LABELS[initial.kind];
        let label = ariaLabel;
        if (unit != null) {
            label = localeManager.t(unit);
        } else if (!isBandOffsetKind(initial.kind) && !isPointRow(initial.row)) {
            label = localeManager.t(COORDINATE_ROW_LABELS[initial.row]);
        }
        const widget = this.createLabelledInput(label, input, inline, ...(suggestions ? [suggestions] : []));
        return { widget, refresh };
    }

    private createColorPickerInput(
        colorType: AnnotationOptionsColorPickerType,
        color: string | undefined,
        opacity: number | undefined,
        isMultiColor: boolean | undefined,
        hasMultiColorOption: boolean,
        onChange: Required<ColorPickerOptions>['onChange'],
        onChangeHide: () => void
    ) {
        const label = colorType === 'fill-color' ? 'dialogInputFillColorPicker' : 'dialogInputColorPicker';
        const altText = COLOR_PICKER_ALT_TEXT[colorType];
        return this.createColorPicker({
            label,
            altText,
            color: color,
            opacity,
            isMultiColor,
            hasMultiColorOption,
            onChange,
            onChangeHide,
            captureColor: () => this.captureColor?.(colorType) ?? (() => {}),
        });
    }

    private createStrokeWidthSelect(strokeWidth: number, onChange: (value: number) => void) {
        return this.createSelect({
            label: 'dialogInputStrokeWidth',
            altText: 'dialogInputStrokeWidthAltText',
            options: LINE_STROKE_WIDTH_ITEMS.map(({ label, value }) => ({ label: label!, value: `${value}` })),
            value: String(strokeWidth),
            onChange: (value) => onChange(Number(value)),
        });
    }

    private createFibonacciRatioSelect(bands: number, onChange: (value: FibonacciBands) => void) {
        return this.createSelect({
            label: 'dialogInputFibonacciBands',
            altText: 'dialogInputFibonacciBandsAltText',
            options: FIBONACCI_RATIO_ITEMS.map(({ label, value }) => ({ label: label!, value: `${value}` })),
            value: String(bands),
            onChange: (value) => onChange(Number(value) as FibonacciBands),
        });
    }

    private createLineStyleRadioGroup(
        lineStyle: AnnotationLineStyleType,
        onChange: (value: AnnotationLineStyleType) => void
    ) {
        return this.createRadioGroup({
            label: 'dialogInputLineStyle',
            options: [
                { icon: 'line-style-solid', altText: 'iconAltTextLineStyleSolid', value: 'solid' },
                { icon: 'line-style-dashed', altText: 'iconAltTextLineStyleDashed', value: 'dash' },
                { icon: 'line-style-dotted', altText: 'iconAltTextLineStyleDotted', value: 'dot' },
            ],
            value: lineStyle,
            onChange,
        });
    }

    private createFontSizeSelect(fontSize: number, onChange: (value: number) => void) {
        return this.createSelect({
            label: 'dialogInputFontSize',
            altText: 'dialogInputFontSizeAltText',
            options: TEXT_SIZE_ITEMS.map(({ label, value }) => ({ label: label!, value: String(value) })),
            value: String(fontSize),
            onChange: (value) => onChange(Number(value)),
        });
    }

    private createPositionRadioGroup(position: string, onChange: (value: string) => void) {
        return this.createRadioGroup({
            label: 'dialogInputPosition',
            options: [
                { icon: 'position-top', altText: 'iconAltTextPositionTop', value: 'top' },
                { icon: 'position-center', altText: 'iconAltTextPositionCenter', value: 'center' },
                { icon: 'position-bottom', altText: 'iconAltTextPositionBottom', value: 'bottom' },
            ],
            value: position,
            onChange,
        });
    }

    private createAlignmentRadioGroup(alignment: string, onChange: (value: string) => void) {
        const dynamicOptions = [
            ['iconAltTextAlignLeft', 'left'],
            ['iconAltTextAlignRight', 'right'],
        ];
        if (this.ctx.domManager.isRtl) {
            dynamicOptions.reverse();
        }
        const [[startText, startValue], [endText, endValue]] = dynamicOptions;
        return this.createRadioGroup({
            label: 'dialogInputAlign',
            options: [
                { icon: 'align-left', altText: startText, value: startValue },
                { icon: 'align-center', altText: 'iconAltTextAlignCenter', value: 'center' },
                { icon: 'align-right', altText: endText, value: endValue },
            ],
            value: alignment,
            onChange,
        });
    }
}
