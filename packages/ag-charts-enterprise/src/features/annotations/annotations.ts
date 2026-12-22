import { type AgAnnotation, type AgAnnotationsEventSource, type Direction, _ModuleSupport } from 'ag-charts-community';
import {
    AbstractModuleInstance,
    BBox,
    ChartAxisDirection,
    ChartUpdateType,
    type CurrentPoint,
    type DynamicContext,
    Group,
    type NormalisedAnnotationsOptions,
    type Point,
    Selection,
    Vec2,
    addValues,
    clamp,
    deepClone,
    generateUUID,
    isValidDate,
} from 'ag-charts-core';
import type { ClickWidgetEvent, DblClickWidgetEvent, DragWidgetEvent, KeyboardWidgetEvent } from 'ag-charts-core';
import type {
    AgAnnotationAxesButtons,
    AgAnnotationMagnet,
    AgAnnotationMagnetRange,
    AgNumericValue,
} from 'ag-charts-types';

import type { DialogCloseOutcome } from '../../components/dialog/dialog';
import { TextInput, type TextInputLayout } from '../text-input/textInput';
import type { FontFields } from './annotationDatum';
import { annotationDatums, getDefaultColor, isHoverable } from './annotationDatums';
import { AnnotationDefaults } from './annotationDefaults';
import { AnnotationOptionsToolbar } from './annotationOptionsToolbar';
import type {
    AnnotationContext,
    AnnotationLineStyleType,
    AnnotationOptionsColorPickerType,
    DataPoint,
    HasFontSizeAnnotationType,
    HasLineStyleAnnotationType,
    ValueDataPoint,
} from './annotationTypes';
import { AnnotationType, stringToAnnotationType } from './annotationTypes';
import { annotationConfigs } from './annotationsConfig';
import { AnnotationsDOMProxy, type AnnotationsDOMProxyItem } from './annotationsDOMProxy';
import { AnnotationOptions, LINE_STYLE_TYPE_ITEMS, getAnnotationLabel } from './annotationsMenuOptions';
import { AnnotationsStateMachine } from './annotationsStateMachine';
import type {
    AnnotationDatum,
    AnnotationScene as AnnotationSceneUnion,
    TextualDatumType,
} from './annotationsSuperTypes';
import { AnnotationsToolbar } from './annotationsToolbar';
import { AxisButton, DEFAULT_ANNOTATION_AXIS_BUTTON_CLASS } from './axisButton';
import { CalloutScene } from './callout/calloutScene';
import { horizontalLineDatum, verticalLineDatum } from './cross-line/crossLineDatum';
import { CrossLineScene } from './cross-line/crossLineScene';
import { type LastPrice, readLastPrice } from './cross-line/lastPriceLine';
import { EventMarkerScene } from './event-marker/eventMarkerScene';
import type { AnnotationScene as AnnotationSceneNode } from './scenes/annotationScene';
import { TextualPointScene } from './scenes/textualPointScene';
import { AnnotationSettingsDialog, type LinearSettingsDialogOptions } from './settings-dialog/settingsDialog';
import { calculateAxisLabelPadding } from './utils/axis';
import { applyAnnotationOptions, isWriteable, resetAnnotationDatum, serialiseAnnotation } from './utils/datum';
import { describeAnnotation, describeAnnotationAxis } from './utils/describe';
import { hasLineText, hasSettings } from './utils/has';
import { getKeyboardCreateOffsets } from './utils/keyboardCreate';
import { DEFAULT_MAGNET, applyMagnet, resolveMagnetRange } from './utils/magnet';
import { getMagnetPoints } from './utils/magnetSeries';
import { getGroupingValue } from './utils/scale';
import { captureColor } from './utils/styles';
import { isAnchoredType, isEphemeralType, isEventMarkerType, isTextType } from './utils/types';
import { updateAnnotation } from './utils/update';
import { validateDatumPoint } from './utils/validation';
import { invertCoords, toSeriesAreaRatios } from './utils/values';

const { InteractionState, keyProperty, valueProperty, DataSet } = _ModuleSupport;

interface AnnotationAxis {
    layout: _ModuleSupport.AxisLayout;
    context: _ModuleSupport.AxisContext;
    bounds: BBox;
    button?: AxisButton;
}

interface TextInputScene {
    getTextInputLayout(datum: TextualDatumType, context: AnnotationContext): TextInputLayout;
    getPlaceholderColor(datum: TextualDatumType): string | undefined;
}

function isTextInputScene(
    node: AnnotationSceneNode<AnnotationDatum>
): node is AnnotationSceneNode<AnnotationDatum> & TextInputScene {
    return CalloutScene.is(node) || node instanceof TextualPointScene;
}

export class Annotations extends AbstractModuleInstance {
    public readonly toolbar = new AnnotationsToolbar(this.ctx);

    public optionsToolbar = new AnnotationOptionsToolbar(this.ctx, () => {
        const active = this.state.getActive();
        if (active == null) return;
        return this.annotationData.at(active);
    });

    public axesButtons: Required<AgAnnotationAxesButtons> = { enabled: false, axes: 'y' };
    private axesButtonsSnapInterval?: number;

    /** Whether the options enable the magnet, which a change to resets `magnetEnabled`. */
    private configuredMagnetEnabled?: boolean;
    /** Whether the magnet is on, as the options or the toolbar button have set it; holding Ctrl or Cmd inverts it. */
    private magnetEnabled = false;
    private magnetRange: AgAnnotationMagnetRange = DEFAULT_MAGNET.range;
    /**
     * Whether Ctrl or Cmd is held, which inverts the magnet. Every snap follows a pointer event that has set it
     * from its own modifiers, so it cannot stick when a `keyup` is missed.
     */
    private magnetInverted = false;

    // Annotations is only created when the `annotations` subtree is configured, so assert
    // the subtree's presence here and rely on annotationsTheme for field-level defaults.
    private get opts(): NormalisedAnnotationsOptions {
        return this.ctx.chartState.getValue('options', 'annotations')!;
    }

    // State
    private readonly state: AnnotationsStateMachine;
    private annotationData: AnnotationDatum[] = [];
    private settingsTextDatum?: TextualDatumType;
    private settingsDraft = false;
    private readonly defaults = new AnnotationDefaults();
    private dataModel?: _ModuleSupport.DataModel<any, any>;
    private processedData?: _ModuleSupport.ProcessedData<any>;

    // Elements
    private seriesRect?: BBox;
    private readonly container = new Group({ name: 'static-annotations' });
    /**
     * The line the price preset's `lastPriceLine` draws. It is kept out of `annotationData`, so it is not part of the
     * annotation state or its history, cannot be selected or cleared, and is not replaced by `setState`.
     */
    private readonly lastPriceLineContainer = new Group({ name: 'last-price-line' });
    private readonly lastPriceLineScene = new CrossLineScene();
    private readonly annotations = new Selection<AnnotationDatum, AnnotationSceneNode<AnnotationDatum>>(
        this.container,
        this.createAnnotationScene.bind(this)
    );
    private readonly settingsDialog = new AnnotationSettingsDialog(this.ctx);
    private readonly textInput = new TextInput(this.ctx);
    private readonly domProxy = new AnnotationsDOMProxy(this.ctx, {
        onFocus: (id) => this.onKeyboardFocus(id),
        onBlur: () => this.onKeyboardBlur(),
        onActivate: (id) => this.openOptionsWithKeyboard(id),
        onEscape: () => this.updateMarkerTooltip(),
        onMoveKeyDown: (sourceEvent) => this.onMoveKeyDown(sourceEvent),
        onMoveEnd: () => this.endMove(),
        onMoveBlur: () => this.onMoveBlur(),
        onMoveHistoryStep: (step) => this.onMoveHistoryStep(step),
    });

    /** The id of the annotation that the arrow keys move after the Move Annotation button is pressed, if any. */
    private movingId?: string;
    /** The annotation whose list item, keyboard-opened toolbar or mover the keyboard is on, if any. */
    private keyboardFocusId?: string;

    /** The id of the event marker whose tooltip is shown, if any. */
    private markerTooltipId?: string;
    /** Whether the pointer is over an annotation, which hides the series tooltip. */
    private hoveringAnnotation = false;
    /** The annotation that the keyboard created, which starts moving once drawn, or once its text is entered. */
    private keyboardCreatedId?: string;

    private xAxis?: AnnotationAxis;
    private yAxis?: AnnotationAxis;
    private layoutVersion = 0;

    private postUpdateFns: Array<() => void> = [];
    private isRestoringMemento = false;
    /** Whether a settings dialog is open, so its changes are not yet recorded in the history. */
    private holdsHistory = false;
    /** Whether an action is recorded in the history at once, rather than after the next update. */
    private recordsNow = false;

    constructor(private readonly ctx: DynamicContext<_ModuleSupport.ChartRegistry>) {
        super();
        this.state = this.setupStateMachine();
        this.setupListeners();
        this.setupDOM();

        // Add originators to the history only when this module is enabled to prevent memory increases
        if (ctx.annotationManager) {
            this.ctx.historyManager.addMementoOriginator(ctx.annotationManager);
        }
        this.ctx.historyManager.addMementoOriginator(this.defaults);
        this.textInput.setKeyDownHandler(this.onTextInput.bind(this));

        this.cleanup.register(
            ctx.annotationManager?.setEditingProbe(() => this.isEditing()),
            // An undo or redo steps over the settings dialog's changes, so it applies them first, as one step.
            this.ctx.historyManager.onBeforeStep(() => this.applySettingsDialog()),
            this.ctx.historyManager.onBeforeStep(() => this.recordMove()),
            ctx.chartState.observe((get) => {
                const opts = get('options', 'annotations');
                const enabled = opts?.enabled ?? false;

                const { toolbar, optionsToolbar, axesButtons, magnet } = opts ?? {};
                this.applyMagnetOptions({ ...DEFAULT_MAGNET, ...magnet });
                this.toolbar.applyOptions({ ...toolbar, enabled: toolbar?.enabled ?? enabled });
                this.optionsToolbar.applyOptions({ ...optionsToolbar, enabled: optionsToolbar?.enabled ?? enabled });
                this.axesButtons = { enabled: axesButtons?.enabled ?? false, axes: axesButtons?.axes ?? 'y' };
                this.axesButtonsSnapInterval = axesButtons?.snap ? axesButtons.snapInterval : undefined;
            }),
            () => {
                this.clear();
                this.xAxis?.button?.destroy();
                this.yAxis?.button?.destroy();
                this.textInput.destroy();
                this.domProxy.destroy();
                ctx.annotationManager?.setAnnouncedCount(0);
            }
        );
    }

    private applyMagnetOptions({ enabled, range }: Required<AgAnnotationMagnet>) {
        this.magnetRange = range;
        if (enabled === this.configuredMagnetEnabled) return;

        this.configuredMagnetEnabled = enabled;
        this.magnetEnabled = enabled;
        this.toolbar.setMagnetChecked(enabled);
    }

    private toggleMagnet() {
        this.magnetEnabled = !this.magnetEnabled;
        this.toolbar.setMagnetChecked(this.magnetEnabled);
    }

    private trackMagnetModifier(sourceEvent: Pick<MouseEvent, 'ctrlKey' | 'metaKey'> | undefined) {
        if (sourceEvent != null) this.magnetInverted = sourceEvent.ctrlKey || sourceEvent.metaKey;
    }

    /** Snaps an offset in the series area to the nearest datum's position, as the magnet range allows. */
    private readonly magnetOffset = (offset: Point): Point => {
        const range = resolveMagnetRange(this.magnetEnabled, this.magnetRange, this.magnetInverted);
        const { xAxis, yAxis } = this;
        // The values of a category axis are bands, not positions to snap to.
        if (range == null || !xAxis || !yAxis?.context.continuous) return offset;

        const seriesIds = yAxis.context.seriesIds();
        const axes = { x: xAxis.context, y: yAxis.context };
        const points = this.ctx.chartService.series
            .filter((s) => s.visible && seriesIds.includes(s.id))
            .flatMap((s) => getMagnetPoints(s, offset, axes));
        return applyMagnet(offset, points, range);
    };

    private setupStateMachine() {
        const { ctx } = this;

        return new AnnotationsStateMachine({
            resetToIdle: () => {
                ctx.domManager.updateCursor('annotations');
                this.popAnnotationState(InteractionState.Annotations);
                this.hideOverlays();
                this.optionsToolbar.hide();
                this.deleteEphemeralAnnotations();
                this.update();
            },

            hoverAtCoords: (coords: Point | undefined, active?: number, previousHovered?: number) => {
                let hovered: number | undefined;

                this.annotations.each((annotation, datum, index) => {
                    if (!isHoverable(datum)) return;
                    const contains = coords != null && annotation.containsPoint(coords.x, coords.y);
                    if (contains) hovered ??= index;
                    annotation.toggleHovered(contains, active === index, datum.readOnly);
                });

                this.hoveringAnnotation = hovered != null;
                if (hovered != null) {
                    ctx.tooltipManager.suppressTooltip('annotations');
                } else if (!this.isAnnotationState()) {
                    ctx.tooltipManager.unsuppressTooltip('annotations');
                }
                // As for series, leaving the series area keeps the tooltip of the marker with the keyboard focus.
                const leaving = coords == null;
                if (!leaving || this.markerTooltipId !== this.keyboardFocusId) {
                    this.updateMarkerTooltip(hovered, leaving);
                }

                if (hovered == null || !this.annotationData.at(hovered)?.readOnly) {
                    this.ctx.domManager.updateCursor(
                        'annotations',
                        hovered == null ? undefined : this.annotations.at(hovered)?.getCursor()
                    );
                }

                if (hovered !== previousHovered) {
                    this.update();
                }

                return hovered;
            },

            getNodeAtCoords: (coords: Point, active: number) => {
                const node = this.annotations.at(active);
                return node?.getNodeAtCoords(coords.x, coords.y);
            },

            translate: (index: number, translation: Point) => {
                const node = this.annotations.at(index);
                const datum = this.annotationData.at(index);
                if (!node || !datum) {
                    return;
                }

                return this.translateNode(node, datum, translation);
            },

            copy: (index: number) => {
                const node = this.annotations.at(index);
                const datum = this.annotationData.at(index);
                if (!node || !datum) {
                    return;
                }

                return this.createAnnotationDatumCopy(node, datum);
            },

            paste: (datum: AnnotationDatum) => {
                this.createAnnotation(datum.type, datum, false);

                this.postUpdateFns.push(() => {
                    this.state.transitionAsync('selectLast');
                    this.state.transitionAsync('copy');
                });
            },

            select: (index?: number, previous?: number) => {
                const { annotations, optionsToolbar } = this;

                // Opening a toolbar menu hides the dialog and the reverse, so a visible dialog means no menu is open.
                const keepsDialog = index != null && index === previous && this.settingsDialog.isVisible();
                if (!keepsDialog) {
                    this.hideOverlays();
                }
                if (!this.textInput.isVisible()) {
                    this.toolbar.clearActiveButton();
                    this.toolbar.resetButtonIcons();
                }

                const selectedNode = index == null ? null : annotations.at(index);
                const previousNode = previous == null ? null : annotations.at(previous);
                const selectedDatum = index == null ? null : this.annotationData.at(index);

                // Only change anything else if a different node has been selected or when deselecting
                if (previousNode === selectedNode && selectedNode != null) return;

                previousNode?.toggleActive(false);
                // A reset deselects without naming the previous annotation, so clear every other one.
                for (const node of annotations.nodes()) {
                    if (node !== selectedNode) node.toggleSelected(false);
                }

                // Hide the annotation options so it has time to update before being shown again
                optionsToolbar.hide();

                if (selectedNode && !selectedDatum?.readOnly) {
                    this.pushAnnotationState(InteractionState.AnnotationsSelected);
                    selectedNode.toggleActive(true);
                    selectedNode.toggleSelected(true);
                    if (!isEphemeralType(selectedDatum)) {
                        optionsToolbar.updateButtons(this.annotationData.at(index!)!, this.state.isKeyboardSelected());
                        this.postUpdateFns.push(() => {
                            // Set the annotation options to be visible _before_ setting the anchor to ensure the toolbar
                            // element has a width and height that it can use in the anchor calculations.
                            optionsToolbar.show();
                            optionsToolbar.setAnchorScene(selectedNode as AnnotationSceneUnion);
                        });
                    }
                } else {
                    this.popAnnotationState(InteractionState.AnnotationsSelected);
                    this.popAnnotationState(InteractionState.Annotations);
                }

                if (!isEphemeralType(selectedDatum)) {
                    this.deleteEphemeralAnnotations();
                }
                this.update();
            },

            selectLast: () => {
                this.pushAnnotationState(InteractionState.AnnotationsSelected);
                const index = this.annotationData.length - 1;
                // A drawn annotation's scene does not exist until the next update, and no `select` reaches it.
                this.postUpdateFns.push(() => this.annotations.at(index)?.toggleSelected(true));
                return index;
            },

            startInteracting: () => {
                this.pushAnnotationState(InteractionState.Annotations);
            },

            stopInteracting: () => {
                this.popAnnotationState(InteractionState.Annotations);
            },

            startDragging: (index: number) => {
                this.onStartDragging(index);
            },

            create: (type: AnnotationType, datum: AnnotationDatum) => {
                if (isAnchoredType(datum)) {
                    const context = this.getAnnotationContext();
                    if (!context) return;
                    Object.assign(datum, toSeriesAreaRatios(datum, context));
                }
                this.createAnnotation(type, datum);
            },

            delete: (index: number) => {
                this.annotationData.splice(index, 1);
            },

            deleteAll: () => {
                // Filter the readOnly data and recreate the array since this is not a standard array.
                const readOnly = this.annotationData.filter((datum) => datum.readOnly === true);
                this.annotationData.splice(0, this.annotationData.length, ...readOnly);
            },

            validatePoint: (point: DataPoint, options?: { overflowContinuous: boolean }) => {
                const context = this.getAnnotationContext();
                return context ? validateDatumPoint(context, point, options) : true;
            },

            getAnnotationType: (index: number) => {
                return stringToAnnotationType(this.annotationData[index].type);
            },

            datum: (index: number) => {
                return this.annotationData.at(index);
            },

            node: (index: number) => {
                return this.annotations.at(index) as AnnotationSceneUnion;
            },

            recordAction: (label: string) => {
                this.recordActionAfterNextUpdate(label);
            },

            update: () => {
                this.anchorOptionsToolbarAfterUpdate();
                this.update();
            },

            showTextInput: (active: number) => {
                const datum = this.annotationData.at(active);
                const node = this.annotations.at(active);
                const context = this.getAnnotationContext();
                if (!node || !context || !isTextType(datum)) return;

                if (!isTextInputScene(node)) return;

                const layout = node.getTextInputLayout(datum, context);
                const styles = {
                    color: datum.color,
                    fontFamily: datum.fontFamily,
                    fontSize: datum.fontSize,
                    fontStyle: datum.fontStyle,
                    fontWeight: datum.fontWeight,
                    lineHeight: datum.lineHeight,
                    placeholderColor: node.getPlaceholderColor(datum),
                };

                const seriesRectOffset = Vec2.required(this.seriesRect);

                this.textInput.show({
                    ariaLabel: this.ctx.localeManager.t(getAnnotationLabel(datum.type) ?? 'inputTextareaPlaceholder'),
                    styles,
                    layout: {
                        ...layout,
                        getTextInputCoords: (height: number) =>
                            Vec2.add(layout.getTextInputCoords(height), seriesRectOffset),
                    },
                    text: datum.text,
                    onChange: (_text, bbox) => {
                        this.state.transition('updateTextInputBBox', bbox);
                    },
                });

                this.ctx.domManager.updateCursor('annotations');
            },

            hideTextInput: () => {
                this.textInput.hide();
                this.keyboardCreatedId = undefined;
            },

            updateTextInputColor: (color: string) => {
                this.textInput.updateColor(color);
            },

            updateTextInputFontSize: (font: FontFields) => {
                const bbox = this.textInput.updateFontSize(font.fontSize, font.lineHeight);
                this.state.transition('updateTextInputBBox', bbox);
            },

            updateTextInputBBox: (bbox?: BBox) => {
                this.state.transition('updateTextInputBBox', bbox);
            },

            showAnnotationOptions: (active: number) => {
                const node = this.annotations.at(active) as AnnotationSceneUnion;
                const datum = this.annotationData.at(active);
                if (node == null || datum == null || isEphemeralType(datum)) return;

                // A text annotation starts moving once its text is entered instead.
                if (datum.id === this.keyboardCreatedId && !isTextType(datum)) {
                    this.keyboardCreatedId = undefined;
                    this.startMoveOnceListed(datum.id);
                    return;
                }

                this.optionsToolbar.updateButtons(datum);
                this.optionsToolbar.show();
                this.optionsToolbar.setAnchorScene(node);
            },

            showAnnotationSettings: (
                active: number,
                sourceEvent?: Event,
                initialTab: 'line' | 'text' = 'line',
                draft = false
            ) => {
                const datum = this.annotationData.at(active);

                if (!hasSettings(datum) || isEphemeralType(datum)) return;

                this.settingsTextDatum = isTextType(datum) ? datum : undefined;
                this.settingsDraft = draft;

                const onChangeColor =
                    (colorType: AnnotationOptionsColorPickerType) =>
                    (colorOpacity: string, color: string, opacity: number, isMultiColor: boolean) => {
                        this.setColorAndDefault(datum.type, colorType, colorOpacity, color, opacity, isMultiColor);
                        this.optionsToolbar.updateColorPickerColor(colorType, color, opacity, isMultiColor);
                    };
                const onChangeHideColor = (colorType: AnnotationOptionsColorPickerType) => () =>
                    this.endColorPickerSession(
                        `Change ${datum.type} ${colorType} to ${getDefaultColor(datum, colorType)}`,
                        false
                    );

                this.holdsHistory = true;

                const options: LinearSettingsDialogOptions = {
                    initialSelectedTab: initialTab,
                    ariaLabel: this.ctx.localeManager.t('ariaLabelAnnotationSettingsDialog'),
                    sourceEvent,
                    showActionButtons: this.optionsToolbar.resolveShowActionButtons(sourceEvent),
                    onClose: (outcome) => this.endSettingsSession(datum.type, outcome),
                    onHide: () => this.optionsToolbar.setDialogExpanded(AnnotationOptions.Settings, false),
                    getContext: () => this.getAnnotationContext(),
                    onChangeCoordinates: (props) => this.state.transition('coordinates', props),
                    onChangeLine: (props) => {
                        if (!hasLineText(datum)) return;
                        this.state.transition('lineProps', props);
                        if (props.bands != null)
                            this.defaults.setDefaultFibonacciOptions(datum.type, 'bands', props.bands);
                        if (props.reverse != null)
                            this.defaults.setDefaultFibonacciOptions(datum.type, 'reverse', props.reverse);
                        if (props.showFill != null)
                            this.defaults.setDefaultFibonacciOptions(datum.type, 'showFill', props.showFill);
                    },
                    onChangeText: (props) => {
                        if (!hasLineText(datum)) return;
                        this.state.transition('lineText', props);
                        if (props.alignment != null)
                            this.defaults.setDefaultLineTextAlignment(datum.type, props.alignment);
                        if (props.position != null)
                            this.defaults.setDefaultLineTextPosition(datum.type, props.position);
                        this.recordActionAfterNextUpdate(
                            `Change ${datum.type} text ${Object.keys(props)
                                .map((key) => `${key} to ${props[key as keyof typeof props]}`)
                                .join(', ')}`
                        );
                    },
                    onChangeTextContent: (text) => {
                        this.state.transition('textContent', text);
                        this.recordActionAfterNextUpdate(`Change ${datum.type} text`);
                    },
                    onChangeFillColor: onChangeColor('fill-color'),
                    onChangeHideFillColor: onChangeHideColor('fill-color'),
                    onChangeLineColor: onChangeColor('line-color'),
                    onChangeHideLineColor: onChangeHideColor('line-color'),
                    onChangeLineStyleType: (lineStyleType) => {
                        if (!hasLineText(datum)) return;
                        this.setLineStyleTypeAndDefault(datum.type, lineStyleType);
                        this.optionsToolbar.updateLineStyleType(
                            LINE_STYLE_TYPE_ITEMS.find((item) => item.value === lineStyleType) ??
                                LINE_STYLE_TYPE_ITEMS[0]
                        );
                    },
                    onChangeLineStyleWidth: (strokeWidth) => {
                        if (!hasLineText(datum)) return;
                        this.setLineStyleWidthAndDefault(datum.type, strokeWidth);
                        this.optionsToolbar.updateStrokeWidth({
                            strokeWidth,
                            value: strokeWidth,
                            label: String(strokeWidth),
                        });
                    },
                    onChangeTextColor: onChangeColor('text-color'),
                    onChangeHideTextColor: onChangeHideColor('text-color'),
                    captureColor: (colorType) => captureColor(datum, colorType),
                    onChangeTextFontSize: (fontSize) => {
                        if (!isTextType(datum) && !hasLineText(datum)) return;
                        this.setFontSizeAndDefault(datum.type, fontSize);
                    },
                };

                this.settingsDialog.show(datum, options);
                this.optionsToolbar.setDialogExpanded(AnnotationOptions.Settings, true);
            },
        });
    }

    private setupListeners() {
        const { ctx, optionsToolbar, settingsDialog, toolbar } = this;
        const { seriesWidget, seriesBoundsWidget, chartWidget } = ctx.widgets;
        const seriesDragInterpreter = seriesWidget.dragInterpreter;

        if (seriesDragInterpreter) {
            this.cleanup.register(
                // Interactions
                seriesDragInterpreter.events.on('click', this.hoverTouchPreHandler.bind(this)),
                seriesDragInterpreter.events.on('drag-start', this.hoverTouchPreHandler.bind(this)),
                seriesDragInterpreter.events.on('mousemove', this.onHover.bind(this)),
                seriesBoundsWidget.addListener('mouseleave', () => this.state.transition('leave')),
                seriesDragInterpreter.events.on('click', this.onClick.bind(this)),
                seriesDragInterpreter.events.on('dblclick', this.onDoubleClick.bind(this)),
                seriesDragInterpreter.events.on('drag-start', this.onDragStart.bind(this)),
                seriesDragInterpreter.events.on('drag-move', this.onDrag.bind(this)),
                seriesDragInterpreter.events.on('drag-end', this.onDragEnd.bind(this))
            );
        }
        this.cleanup.register(
            // Interactions
            seriesWidget.addListener('keydown', this.onKeyDown.bind(this)),
            seriesWidget.addListener('keyup', this.onKeyUp.bind(this)),
            chartWidget.addListener('click', this.onCancel.bind(this)),

            // Services
            ctx.eventsHub.on('annotations:restore', this.onRestoreAnnotations.bind(this)),
            ctx.eventsHub.on('layout:complete', this.onLayoutComplete.bind(this)),
            ctx.eventsHub.on('update:pre-scene-render', this.onPreRender.bind(this)),
            ctx.eventsHub.on('zoom:change-complete', () => this.onResize()),
            ctx.eventsHub.on('dom:resize', () => this.onResize()),

            // Toolbar
            toolbar.events.on('cancel-create-annotation', () => {
                this.cancel();
                this.reset();
                this.update();
            }),
            toolbar.events.on('pressed-create-annotation', ({ annotation }) => {
                this.cancel();
                this.reset();
                this.pushAnnotationState(InteractionState.Annotations);
                this.state.transition(annotation);
                this.update();
            }),
            toolbar.events.on('pressed-place-annotation', ({ annotation, sourceEvent }) => {
                this.createAnnotationAtCentre(annotation, sourceEvent);
            }),
            toolbar.events.on('pressed-magnet', () => this.toggleMagnet()),
            toolbar.events.on('pressed-clear', () => {
                this.clear();
                this.recordActionAfterNextUpdate('Clear all');
            }),
            toolbar.events.on('pressed-show-menu', () => {
                this.cancel();
                this.reset();
            }),
            toolbar.events.on('pressed-unrelated', () => {
                this.reset();
            }),

            // Annotation Options Toolbar
            optionsToolbar.events.on('pressed-delete', () => {
                this.cancel();
                this.delete();
                this.reset();
            }),
            optionsToolbar.events.on('pressed-move', () => this.startMove()),
            optionsToolbar.events.on('pointer-down', () => this.stopMove()),
            optionsToolbar.events.on('pressed-escape', ({ sourceEvent }) => this.onOptionsEscape(sourceEvent)),
            optionsToolbar.events.on('pressed-settings', ({ sourceEvent }) => {
                this.state.transition('toolbarPressSettings', {
                    sourceEvent,
                    textInputValue: this.textInput.getValue(),
                    bbox: this.textInput.getBBox(),
                });
            }),
            optionsToolbar.events.on('pressed-lock', ({ locked }) => {
                this.recordActionAfterNextUpdate(locked ? 'Locked' : 'Unlocked');
                this.update();
            }),
            optionsToolbar.events.on('hid-overlays', () => {
                this.settingsDialog.hide();
            }),
            optionsToolbar.events.on('saved-color', ({ type, colorPickerType, color, cancelled }) => {
                this.endColorPickerSession(`Change ${type} ${colorPickerType} to ${color}`, cancelled);
            }),
            optionsToolbar.events.on(
                'updated-color',
                ({ type, colorPickerType, colorOpacity, color, opacity, isMultiColor }) => {
                    this.setColorAndDefault(type, colorPickerType, colorOpacity, color, opacity, isMultiColor);
                }
            ),
            optionsToolbar.events.on('updated-font-size', ({ type, fontSize }) => {
                this.setFontSizeAndDefault(type, fontSize);
            }),
            optionsToolbar.events.on('updated-line-style', ({ type, lineStyleType }) => {
                this.setLineStyleTypeAndDefault(type, lineStyleType);
            }),
            optionsToolbar.events.on('updated-line-width', ({ type, strokeWidth }) => {
                this.setLineStyleWidthAndDefault(type, strokeWidth);
            }),

            // Settings Dialog
            settingsDialog.events.on('hidden', () => {
                this.optionsToolbar.clearActiveButton();
                this.deleteTextClearedInSettings();
            })
        );
    }

    private setupDOM() {
        const { ctx, toolbar, optionsToolbar } = this;

        this.cleanup.register(
            // Attached first, so that annotations are drawn over the line
            ctx.annotationManager!.attachNode(this.lastPriceLineContainer),
            ctx.annotationManager!.attachNode(this.container),
            () => {
                this.lastPriceLineScene.destroy();
                ctx.domManager.removeStyles(DEFAULT_ANNOTATION_AXIS_BUTTON_CLASS);
                toolbar.destroy();
                optionsToolbar.destroy();
            }
        );
    }

    async processData(dataController: _ModuleSupport.DataController) {
        const opts = this.opts;
        const enabled = opts.enabled ?? true;
        if (!enabled || opts.data == null || opts.xKey == null || opts.volumeKey == null) return;

        const props = [
            keyProperty(opts.xKey, undefined, { id: 'date' }),
            valueProperty(opts.volumeKey, 'number', { id: 'volume' }),
        ];

        // Request a data model separate from the series', so the `date` and `volume` props are always present.
        const dataSet = DataSet.wrap(opts.data as any[], this.ctx.logger) ?? DataSet.empty(this.ctx.logger);
        const { dataModel, processedData } = await dataController.request('annotations', dataSet, {
            props,
        });
        this.dataModel = dataModel;
        this.processedData = processedData;
    }

    /**
     * Create an annotation scene within the `this.annotations` scene selection. This method is automatically called by
     * the selection when a new scene is required.
     */
    private createAnnotationScene(datum: AnnotationDatum) {
        return new annotationConfigs[datum.type].scene() as AnnotationSceneNode<AnnotationDatum>;
    }

    /** Build a datum from restored options on top of the type's defaults. */
    private createAnnotationDatum(options: AgAnnotation): AnnotationDatum {
        const type = stringToAnnotationType(options.type);
        if (type == null) {
            throw new Error(
                `AG Charts - Cannot create annotation datum of unknown type [${options.type}], expected one of [${Object.keys(annotationConfigs)}], ignoring.`
            );
        }
        return applyAnnotationOptions(annotationDatums[type].create(), options);
    }

    /**
     * Append an annotation datum to `this.annotationData`, applying default styles. This method is called when a user
     * interacts with the chart to draw their own annotations.
     */
    private createAnnotation(type: AnnotationType, datum: AnnotationDatum, applyDefaults: boolean = true) {
        this.annotationData.push(datum);

        if (applyDefaults) {
            const styles = this.ctx.annotationManager?.getAnnotationTypeStyles(type);
            if (styles) applyAnnotationOptions(datum, styles);
            this.defaults.applyDefaults(datum);
        }

        this.update();
    }

    private readonly getDatumRangeVolume = (fromPoint: ValueDataPoint['x'], toPoint: ValueDataPoint['x']) => {
        const { dataModel, processedData } = this;

        let from = getGroupingValue(fromPoint);
        let to = getGroupingValue(toPoint);
        if (!isValidDate(from) || !isValidDate(to) || !dataModel || !processedData || this.opts.volumeKey == null)
            return;

        if (from > to) {
            [from, to] = [to, from];
        }

        const dateValues = dataModel.resolveKeysById<Date>({ id: 'annotations' }, 'date', processedData);
        const volumeValues = dataModel.resolveColumnById(
            { id: 'annotations' },
            'volume',
            processedData,
            'mixed-numeric'
        );

        let sum: AgNumericValue = 0;
        for (let datumIndex = 0; datumIndex < processedData.input.count; datumIndex++) {
            const key = dateValues[datumIndex];
            if (isValidDate(key) && key >= from && key <= to) {
                sum = addValues(sum, volumeValues[datumIndex]);
            }
        }
        return sum;
    };

    private translateNode(
        node: AnnotationSceneNode<AnnotationDatum>,
        datum: AnnotationDatum,
        translation: Point
    ): AnnotationDatum | undefined {
        const context = this.getAnnotationContext();
        if (!context) {
            return;
        }

        annotationConfigs[datum.type].translate?.(node, datum, translation, context);
    }

    private createAnnotationDatumCopy(
        node: AnnotationSceneNode<AnnotationDatum>,
        datum: AnnotationDatum
    ): AnnotationDatum | undefined {
        const newDatum = deepClone(datum);
        newDatum.id = generateUUID();

        const context = this.getAnnotationContext();
        if (!context) {
            return;
        }

        return annotationConfigs[datum.type].copy?.(node, datum, newDatum, context);
    }

    private onRestoreAnnotations(event: { annotations: Array<AgAnnotation>; source: AgAnnotationsEventSource }) {
        if (!(this.opts.enabled ?? true)) return;

        const { annotations, source } = event;
        const canPatchInPlace =
            this.annotationData.length === annotations.length &&
            annotations.every((annotation, index) => {
                const current = this.annotationData.at(index);
                return current?.type === (annotation.type as AnnotationType);
            });

        this.isRestoringMemento = true;
        try {
            if (canPatchInPlace) {
                for (let i = 0; i < annotations.length; i += 1) {
                    const current = this.annotationData[i];
                    resetAnnotationDatum(current, annotationDatums[current.type].create(), annotations[i]);
                }
                this.syncSelection();
            } else {
                this.reset();
                this.annotationData = annotations.map((annotation) => this.createAnnotationDatum(annotation));
            }
        } finally {
            this.isRestoringMemento = false;
        }

        this.postUpdateFns.push(() => {
            this.ctx.annotationManager?.fireChangedEvent(source);
        });
        this.update();
    }

    private syncSelection() {
        const active = this.state.getActive();
        const datum = active == null ? undefined : this.annotationData.at(active);
        if (datum?.readOnly) {
            this.reset();
        } else if (datum) {
            this.optionsToolbar.refreshButtons(datum);
            this.anchorOptionsToolbarAfterUpdate();
        }
    }

    /** The node only moves in the update, so the toolbar is anchored to the active one after it. */
    private anchorOptionsToolbarAfterUpdate() {
        this.postUpdateFns.push(() => {
            const active = this.state.getActive();
            const node = active == null ? null : (this.annotations.at(active) as AnnotationSceneUnion);
            if (node == null) return;
            this.optionsToolbar.setAnchorScene(node);
        });
    }

    private onLayoutComplete(event: _ModuleSupport.LayoutCompleteEvent) {
        if (!(this.opts.enabled ?? true)) return;

        const seriesRect = event.series.paddedRect;
        this.seriesRect = seriesRect;
        this.layoutVersion++;

        // clip annotations to series padded rect
        this.container.setClipRect(seriesRect);
        this.lastPriceLineContainer.setClipRect(seriesRect);

        this.xAxis = this.getAxis(event.axes[ChartAxisDirection.X], seriesRect, this.xAxis?.button);
        this.yAxis = this.getAxis(event.axes[ChartAxisDirection.Y], seriesRect, this.yAxis?.button);

        if (this.showAnnotations()) {
            this.animateAnnotations({ from: 0, to: 1, phase: 'trailing' });
        } else {
            this.animateAnnotations({ from: 1, to: 0, phase: 'remove' });
        }
    }

    private showAnnotations() {
        if (!this.yAxis || !this.xAxis) {
            return false;
        }

        const hasData = this.ctx.chartService.series.some((s) => s.hasData);

        const seriesIds = this.yAxis.context.seriesIds();
        const anyBoundSeriesVisible = seriesIds.some((id) => {
            const series = this.ctx.chartService.series.find((s) => s.id === id);
            return series?.visible;
        });

        return hasData && anyBoundSeriesVisible;
    }

    private animateAnnotations({ from, to, phase }: { from: number; to: number; phase: 'trailing' | 'remove' }) {
        const { annotations, lastPriceLineScene } = this;
        this.ctx.animationManager?.animate({
            from,
            to,
            id: 'chart-annotations',
            phase,
            groupId: 'opacity',
            onUpdate(value) {
                annotations.each((sceneNode) => {
                    const node = sceneNode as AnnotationSceneUnion;
                    node.opacity = value;
                    node.setAxisLabelOpacity(value);
                });
                lastPriceLineScene.opacity = value;
                lastPriceLineScene.setAxisLabelOpacity(value);
            },
            onStop() {
                annotations.each((sceneNode) => {
                    const node = sceneNode as AnnotationSceneUnion;
                    node.opacity = to;
                    node.setAxisLabelOpacity(to);
                });
                lastPriceLineScene.opacity = to;
                lastPriceLineScene.setAxisLabelOpacity(to);
            },
        });
    }

    private onPreRender() {
        if (!(this.opts.enabled ?? true)) {
            this.domProxy.clear();
            this.ctx.annotationManager?.setAnnouncedCount(0);
            this.reconcileKeyboardFocus();
            return;
        }
        this.updateAnnotations();
        this.settingsDialog.refreshCoordinates();
        this.state.transition('render');
    }

    private getAxis(axisLayout: _ModuleSupport.AxisLayout, seriesRect: BBox, button?: AxisButton): AnnotationAxis {
        const axisCtx = this.ctx.axisManager.getAxisContext(axisLayout.direction)[0];

        const { position: axisPosition = 'bottom', direction } = axisCtx;
        const padding = axisLayout.gridPadding + axisLayout.seriesAreaPadding;
        const bounds = new BBox(0, 0, seriesRect.width, seriesRect.height).grow(padding, axisPosition);

        const isDirectionX = direction === ChartAxisDirection.X;
        const lineDirection = isDirectionX ? 'vertical' : 'horizontal';

        const opts = this.opts;
        const enabled = opts.enabled ?? true;
        const snap = opts.snap ?? false;
        const { axesButtons } = this;
        const buttonEnabled =
            enabled &&
            axesButtons.enabled &&
            (axesButtons.axes === 'xy' || axesButtons.axes === (isDirectionX ? 'x' : 'y'));
        if (buttonEnabled) {
            button ??= new AxisButton(
                this.ctx,
                { ...axisCtx, snapToGroup: snap },
                (coords) => this.onAxisButtonClick(coords, lineDirection),
                seriesRect
            );
            const axisLabelPadding = calculateAxisLabelPadding(axisLayout);
            button.update(seriesRect, axisLabelPadding, this.axesButtonsSnapInterval);
        } else {
            button?.destroy();
            button = undefined;
        }

        return { layout: axisLayout, context: axisCtx, bounds, button };
    }

    private recordActionAfterNextUpdate(label: string, types: Array<'annotations' | 'defaults'> = ['annotations']) {
        if (!this.ctx.annotationManager) return;

        // Suppress history records caused by side-effects of restoring a memento (undo/redo) — recording them
        // would truncate the redo stack. Likewise, the changes of a settings dialog that has yet to be applied.
        if (this.isRestoringMemento || this.holdsHistory) return;

        if (this.recordsNow) {
            this.ctx.annotationManager.updateData(this.annotationData.map(serialiseAnnotation) as AgAnnotation[]);
            this.recordNow(label, types);
            return;
        }

        this.postUpdateFns.push(() => this.recordNow(label, types));
    }

    private recordNow(label: string, types: Array<'annotations' | 'defaults'>) {
        const { defaults, ctx } = this;
        const { historyManager, annotationManager } = ctx;
        if (!annotationManager) return;

        const originators = types.map((type) => (type === 'defaults' ? defaults : annotationManager));
        historyManager.record(label, ...originators);
        annotationManager.fireChangedEvent('user-interaction');
    }

    private endSettingsSession(type: AnnotationType, outcome: DialogCloseOutcome) {
        const { defaults, ctx } = this;
        if (!this.holdsHistory) return;

        // While the history is still held, so the deletion of a cleared text is part of the record below.
        if (outcome === 'applied') this.deleteTextClearedInSettings();
        this.holdsHistory = false;
        const { annotationManager } = ctx;
        if (!annotationManager || outcome === 'unchanged') return;

        if (outcome === 'applied') {
            // At once, as an undo or redo that applied the dialog first goes on to step back over this record.
            annotationManager.updateData(this.annotationData.map(serialiseAnnotation) as AgAnnotation[]);
            this.recordNow(`Change ${type} settings`, ['annotations', 'defaults']);
        } else {
            ctx.historyManager.revert(defaults, annotationManager);
        }
    }

    /** A move made with the settings dialog open is one of its changes. */
    private markSettingsChanged() {
        if (this.holdsHistory) this.settingsDialog.markChanged();
    }

    /** Applies the settings dialog, if it holds changes back, before an action that is not one of its own. */
    private applySettingsDialog() {
        if (this.holdsHistory) this.settingsDialog.apply();
    }

    private endColorPickerSession(label: string, cancelled: boolean) {
        const { defaults, ctx } = this;
        if (cancelled) {
            if (ctx.annotationManager) ctx.historyManager.revert(defaults, ctx.annotationManager);
            return;
        }

        this.recordActionAfterNextUpdate(label, ['annotations', 'defaults']);
        this.update();
    }

    private setColorAndDefault(
        datumType: AnnotationType,
        colorPickerType: AnnotationOptionsColorPickerType,
        colorOpacity: string,
        color: string,
        opacity: number,
        isMultiColor: boolean
    ) {
        this.state.transition('color', { colorPickerType, colorOpacity, color, opacity, isMultiColor });
        this.defaults.setDefaultColor(datumType, colorPickerType, colorOpacity, color, opacity, isMultiColor);
    }

    private setFontSizeAndDefault(datumType: HasFontSizeAnnotationType, fontSize: number) {
        this.state.transition('fontSize', fontSize);
        this.defaults.setDefaultFontSize(datumType, fontSize);
        this.recordActionAfterNextUpdate(`Change ${datumType} font size to ${fontSize}`, ['annotations', 'defaults']);
    }

    private setLineStyleTypeAndDefault(datumType: HasLineStyleAnnotationType, styleType: AnnotationLineStyleType) {
        this.state.transition('lineStyle', { lineDash: styleType });
        this.defaults.setDefaultLineStyleType(datumType, styleType);
        this.recordActionAfterNextUpdate(`Change ${datumType} line style to ${styleType}`, ['annotations', 'defaults']);
    }

    private setLineStyleWidthAndDefault(datumType: HasLineStyleAnnotationType, strokeWidth: number) {
        this.state.transition('lineStyle', { strokeWidth });
        this.defaults.setDefaultLineStyleWidth(datumType, strokeWidth);
        this.recordActionAfterNextUpdate(`Change ${datumType} stroke width to ${strokeWidth}`, [
            'annotations',
            'defaults',
        ]);
    }

    private updateAnnotations() {
        const { annotationData, annotations, seriesRect, keyboardFocusId, ctx } = this;
        const annotationManager = ctx.annotationManager;

        const context = this.getAnnotationContext();
        if (!seriesRect || !context) return;

        annotationManager?.updateData(annotationData.map(serialiseAnnotation) as AgAnnotation[]);

        const showAnnotations = this.showAnnotations();
        this.toolbar.refreshButtonsEnabled(showAnnotations, annotationData.length > 0);

        annotations
            .update(annotationData ?? [], undefined, (datum) => datum.id)
            .each((sceneNode, datum) => {
                const node = sceneNode as AnnotationSceneUnion;
                if (!showAnnotations) {
                    node.visible = false;
                    node.setAxisLabelVisible(false);
                    return;
                }

                node.setAxisLabelVisible(true);
                node.toggleFocused(datum.id === keyboardFocusId);
                updateAnnotation(node, datum, context);
            });

        this.updateLastPriceLine(context, showAnnotations);
        this.updateDOMProxy(context, seriesRect, showAnnotations);

        for (const fn of this.postUpdateFns) {
            fn();
        }
        this.postUpdateFns = [];
        this.reconcileKeyboardFocus();
        if (this.markerTooltipId != null) this.updateMarkerTooltip(this.findIndexById(this.markerTooltipId));
    }

    private updateLastPriceLine(context: AnnotationContext, showAnnotations: boolean) {
        const { lastPriceLineScene: scene, opts } = this;
        const options = opts.lastPriceLine;
        const series = options?.enabled
            ? this.ctx.chartService.series.find((s) => s.id === options.seriesId)
            : undefined;
        const price = showAnnotations && options ? readLastPrice(series, options.closeKey, options.openKey) : undefined;

        if (options == null || price == null) {
            scene.visible = false;
            scene.setAxisLabelVisible(false);
            return;
        }

        // Attached when first drawn, so that a chart without a last price line has no node for it in the scene graph.
        if (scene.parentNode == null) this.lastPriceLineContainer.append(scene);

        // The scene hides the axis label itself while the line is out of range.
        scene.setAxisLabelVisible(true);
        scene.update(this.createLastPriceLineDatum(options, price), context);
    }

    private createLastPriceLineDatum(
        {
            enabled: _enabled,
            seriesId: _seriesId,
            closeKey: _closeKey,
            openKey: _openKey,
            up,
            down,
            ...styles
        }: NonNullable<NormalisedAnnotationsOptions['lastPriceLine']>,
        { value, up: isUp }: LastPrice
    ) {
        const datum = horizontalLineDatum.create();
        const themeStyles = this.ctx.annotationManager?.getAnnotationTypeStyles(AnnotationType.HorizontalLine);
        if (themeStyles) applyAnnotationOptions(datum, themeStyles);
        applyAnnotationOptions(datum, styles);

        // The colour of the last bar's direction is the default of the line and its axis label, unless they are set.
        const colour = isUp ? up : down;
        if (colour != null) {
            applyAnnotationOptions(datum, {
                stroke: styles.stroke ?? colour,
                axisLabel: { fill: styles.axisLabel?.fill ?? colour },
            });
        }
        datum.axisLabel.visible = 'always';
        return Object.assign(datum, { value, locked: true, readOnly: true });
    }

    private getAnnotationContext(): AnnotationContext | undefined {
        const { seriesRect, xAxis, yAxis, ctx } = this;
        if (!seriesRect || !xAxis || !yAxis) return;

        const snap = this.opts.snap ?? false;
        return {
            logger: ctx.logger,
            localeManager: ctx.localeManager,
            seriesRect,
            layoutVersion: this.layoutVersion,
            isRtl: ctx.domManager.isRtl,
            getVolume: this.getDatumRangeVolume,
            magnet: this.magnetOffset,
            xAxis: {
                ...xAxis.context,
                bounds: xAxis.bounds,
                labelPadding: calculateAxisLabelPadding(xAxis.layout),
                thickness: xAxis.layout.labelThickness ?? 0,
                snapToGroup: snap,
                seriesAreaSize: seriesRect.width,
            },
            yAxis: {
                ...yAxis.context,
                bounds: yAxis.bounds,
                labelPadding: calculateAxisLabelPadding(yAxis.layout),
                thickness: yAxis.layout.labelThickness ?? 0,
                snapToGroup: snap,
                seriesAreaSize: seriesRect.height,
            },
        };
    }

    private onHover(event: CurrentPoint & { sourceEvent: MouseEvent | TouchEvent }) {
        const { state } = this;

        const context = this.getAnnotationContext();
        if (!context) return;

        const shiftKey = event.sourceEvent.shiftKey;
        this.trackMagnetModifier(event.sourceEvent);

        const offset = Vec2.from(event);
        const point = this.placementPoint(offset, context);

        state.transition('hover', { offset, point, shiftKey, context });
    }

    private onClick(event: ClickWidgetEvent) {
        const { state } = this;

        const context = this.getAnnotationContext();
        if (!context || event.device === 'keyboard') return;

        this.keyboardFocusId = undefined;

        // The states finish an endpoint from the last hover, so it is refreshed to the click's own point and modifiers.
        if (!state.isIdle()) this.onHover(event);

        const shiftKey = event.sourceEvent.shiftKey;
        this.trackMagnetModifier(event.sourceEvent);
        const offset = Vec2.from(event);
        const point = this.placementPoint(offset, context);
        const textInputValue = this.textInput.getValue();
        const bbox = this.textInput.getBBox();

        state.transition('click', { point, shiftKey, textInputValue, bbox });
    }

    private onDoubleClick(event: DblClickWidgetEvent) {
        const { state } = this;

        const context = this.getAnnotationContext();
        if (!context) return;

        const offset = Vec2.from(event);

        state.transition('dblclick', { offset });
    }

    private onAxisButtonClick(coords?: Point, direction?: Direction) {
        this.cancel();
        this.reset();

        const context = this.getAnnotationContext();
        if (this.annotationData == null || !context) return;

        const { state } = this;

        this.pushAnnotationState(InteractionState.Annotations);
        // Keep the focus on the series-area element: the axis button can disappear on 'mouseleave', which would
        // otherwise clear the current focus.
        this.ctx.widgets.seriesWidget.focus({ preventScroll: true });

        const isHorizontal = direction === 'horizontal';
        state.transition(isHorizontal ? AnnotationType.HorizontalLine : AnnotationType.VerticalLine);

        this.optionsToolbar.hide();

        if (!coords) {
            return;
        }

        const point = invertCoords(coords, context);

        if (!validateDatumPoint(context, point)) {
            return;
        }

        state.transition('click', { point, shiftKey: false });

        this.update();
    }

    private onResize() {
        const textInputValue = this.textInput.getValue();
        const bbox = this.textInput.getBBox();

        this.state.transition('resize', { textInputValue, bbox });
    }

    private hoverTouchPreHandler(event: ClickWidgetEvent | DragWidgetEvent) {
        if (event.device === 'touch') {
            this.onHover(event);
        }
    }

    private onDragStart(event: DragWidgetEvent<'drag-start'>) {
        if (!this.ctx.interactionManager.isState(InteractionState.AnnotationsDraggable)) return;

        this.keyboardFocusId = undefined;

        const context = this.getAnnotationContext();
        if (!context) return;

        this.trackMagnetModifier(event.sourceEvent);

        const offset = Vec2.from(event);
        const point = this.placementPoint(offset, context);

        const textInputValue = this.textInput.getValue();
        const bbox = this.textInput.getBBox();

        this.markSettingsChanged();
        this.state.transition('dragStart', { context, offset, point, textInputValue, bbox });
    }

    private onDrag(event: DragWidgetEvent<'drag-move'>) {
        if (!this.ctx.interactionManager.isState(InteractionState.AnnotationsDraggable)) return;

        const context = this.getAnnotationContext();
        if (!context) return;

        this.trackMagnetModifier(event.sourceEvent);

        const offset = Vec2.from(event);
        const point = this.placementPoint(offset, context);
        const shiftKey = (event.sourceEvent as MouseEvent).shiftKey;
        const textInputValue = this.textInput.getValue();
        const bbox = this.textInput.getBBox();

        this.state.transition('drag', { context, offset, point, shiftKey, textInputValue, bbox });
    }

    private onDragEnd() {
        this.state.transition('dragEnd');
    }

    private onCancel(widgetEvent?: ClickWidgetEvent) {
        const { sourceEvent } = widgetEvent ?? {};
        if (sourceEvent?.currentTarget !== sourceEvent?.target) return;
        this.cancel();
        this.reset();
    }

    /** Create the annotation at the centre of the chart at once, without a pointer. */
    private createAnnotationAtCentre(type: AnnotationType, sourceEvent: KeyboardEvent) {
        const context = this.getAnnotationContext();
        if (!context) return;

        sourceEvent.preventDefault();

        const { width, height } = context.seriesRect;
        const points = getKeyboardCreateOffsets(type, { width, height }).map((offset) => invertCoords(offset, context));

        // The tool's button can be a menu item that is gone, so focus must land where the arrow keys work.
        const { seriesWidget } = this.ctx.widgets;
        seriesWidget.focus({ preventScroll: true });
        const label = getAnnotationLabel(type);
        if (label != null) seriesWidget.swapChain.update(this.ctx.localeManager.t(label));

        const created = this.annotationData.length;
        this.state.transition('create', { points });
        this.keyboardCreatedId = this.annotationData.length > created ? this.annotationData.at(-1)?.id : undefined;
        this.update();
    }

    private onDelete() {
        if (this.textInput.isVisible()) return;
        this.applySettingsDialog();
        this.cancel();
        this.delete();
        this.reset();
        this.update();
    }

    private onTextInput(event: KeyboardEvent) {
        const { state } = this;

        const context = this.getAnnotationContext();
        if (!context) return;

        const { key, shiftKey } = event;
        const textInputValue = this.textInput.getValue();
        const bbox = this.textInput.getBBox();

        const createdId = this.keyboardCreatedId;
        state.transition('textInput', { key, shiftKey, textInputValue, bbox, context });

        // Entering the text keeps the annotation, while Escape or empty text deletes it, leaving nothing to move.
        if (createdId != null && !this.textInput.isVisible() && this.findIndexById(createdId) >= 0) {
            this.startMoveOnceListed(createdId);
        }
    }

    private onKeyDown(event: KeyboardWidgetEvent<'keydown'>) {
        const { state } = this;
        const context = this.getAnnotationContext();
        if (!context) {
            return;
        }

        const { sourceEvent } = event;
        const { shiftKey, ctrlKey, metaKey } = sourceEvent;
        this.trackMagnetModifier(sourceEvent);
        const ctrlMeta = ctrlKey || metaKey;

        state.transition('keyDown', { shiftKey, context });

        switch (sourceEvent.key) {
            case 'Escape':
                this.onCancel();
                return;
            case 'Backspace':
            case 'Delete':
                this.onDelete();
                return;
        }

        const translation = getKeyboardTranslation(sourceEvent, context);
        if (translation.x !== 0 || translation.y !== 0) {
            this.markSettingsChanged();
            state.transition('translate', { translation });
            sourceEvent.preventDefault();
        }

        if (!ctrlMeta) {
            return;
        }

        switch (sourceEvent.key) {
            case 'c':
                state.transition('copy');
                return;
            case 'x':
                this.applySettingsDialog();
                state.transition('cut');
                this.recordActionAfterNextUpdate('Cut annotation');
                return;
            case 'v':
                this.applySettingsDialog();
                state.transition('paste');
                this.recordActionAfterNextUpdate('Paste annotation');
                return;
        }
    }

    private onKeyUp(event: Pick<KeyboardWidgetEvent<'keyup'>, 'sourceEvent'>) {
        const { shiftKey } = event.sourceEvent;
        this.trackMagnetModifier(event.sourceEvent);
        const context = this.getAnnotationContext();
        if (!context) {
            return;
        }

        this.state.transition('keyUp', { shiftKey, context });
        this.state.transition('translateEnd');
    }

    private updateDOMProxy(context: AnnotationContext, seriesRect: BBox, showAnnotations: boolean) {
        const { domProxy, optionsToolbar, ctx } = this;
        if (!showAnnotations) {
            domProxy.clear();
            ctx.annotationManager?.setAnnouncedCount(0);
            return;
        }

        const domainBBox = getDomainBBox(context);
        const active = this.state.getActive();
        const items: AnnotationsDOMProxyItem[] = [];
        this.annotations.each((node, datum, index) => {
            if (!node.visible || isEphemeralType(datum)) return;

            // Pointer users cannot reach an annotation outside the domain, so neither does the keyboard. The
            // intersection is inclusive, as a horizontal or vertical line has no height or width.
            const bbox = node.getFocusBBox();
            if (bbox.intersection(domainBBox) == null) return;

            items.push({
                id: datum.id,
                label: describeAnnotation(datum, context),
                bbox,
                rotatedBox: node.getRotatedFocusBox(),
                expanded: index === active,
                selected: index === active,
                readOnly: datum.readOnly === true,
            });
        });

        domProxy.setHasPopup(optionsToolbar.isEnabled());
        domProxy.update(items, seriesRect);
        ctx.annotationManager?.setAnnouncedCount(items.length);
    }

    /** Keeps the keyboard on a listed annotation's control, and on one that can still move for the mover. */
    private reconcileKeyboardFocus() {
        const { keyboardFocusId: id, domProxy } = this;
        if (id == null) return;

        const datum = domProxy.isListed(id) ? this.annotationData.find((d) => d.id === id) : undefined;
        const moving = this.movingId === id;
        if (datum != null && (!moving || isWriteable(datum))) return;

        this.keyboardFocusId = undefined;
        // The mover had the focus, which hiding it loses.
        const focusLost = moving || this.ctx.agDocument.hasNoFocus();
        if (moving) this.stopMove();
        this.cancel();
        this.reset();
        if (!focusLost) return;

        if (datum == null) {
            if (!domProxy.focusList()) this.ctx.widgets.seriesWidget.focus({ preventScroll: true });
        } else {
            domProxy.focus(id);
        }
    }

    private findIndexById(id: string) {
        return this.annotationData.findIndex((datum) => datum.id === id);
    }

    /** Shows the focus on an annotation, and pans it into view as keyboard navigation of the series does. */
    private onKeyboardFocus(id: string) {
        this.keyboardFocusId = id;
        this.update();
        this.updateMarkerTooltip(this.findIndexById(id));
        const context = this.getAnnotationContext();
        const node = this.annotations.at(this.findIndexById(id));
        if (context == null || node == null) return;

        const target = node.getFocusBBox().intersection(getDomainBBox(context));
        if (target == null) return;

        const { seriesRect } = context;
        const { x, y } = target.computeCenter();
        if (!seriesRect.containsPoint(x, y)) {
            this.ctx.zoomManager?.panToBBox(seriesRect, fitPanTarget(target, seriesRect));
        }
    }

    /** Forgets the annotation once the focus leaves its controls, so that a later update leaves the focus alone. */
    private onKeyboardBlur() {
        // Chrome also blurs a removed or hidden item, so let `reconcileKeyboardFocus()` move the focus on first.
        queueMicrotask(() => {
            if (this.keyboardFocusId == null) return;
            if (this.domProxy.containsFocus() || this.optionsToolbar.containsFocus()) return;
            this.keyboardFocusId = undefined;
            this.updateMarkerTooltip();
            this.update();
        });
    }

    /** Show the tooltip of the event marker at `index` while it is in view, or hide the one shown if there is none. */
    private updateMarkerTooltip(index = -1, delayed = false) {
        const { seriesRect, ctx } = this;
        const datum = index < 0 ? undefined : this.annotationData.at(index);
        const node = index < 0 ? undefined : this.annotations.at(index);
        const point = EventMarkerScene.is(node) && node.visible ? node.getTooltipPoint() : undefined;
        const inView = point != null && seriesRect?.containsPoint(point.canvasX, point.canvasY);
        if (datum == null || !isEventMarkerType(datum) || datum.tooltip == null || point == null || !inView) {
            if (this.markerTooltipId == null) return;
            this.markerTooltipId = undefined;
            ctx.tooltipManager.removeTooltip('annotations', undefined, delayed);
            return;
        }

        this.markerTooltipId = datum.id;
        const { canvasX, canvasY } = point;
        ctx.tooltipManager.updateTooltipResult(
            'annotations',
            {
                canvasX,
                canvasY,
                nodeCanvasX: canvasX,
                nodeCanvasY: canvasY,
                position: { anchorTo: 'node', placement: 'top' },
            },
            datum.tooltip
        );
    }

    private openOptionsWithKeyboard(id: string) {
        const index = this.findIndexById(id);
        if (index < 0) return;

        if (!this.state.isIdle()) {
            this.cancel();
            this.reset();
        }

        const wasActive = this.state.getActive() === index;
        this.keyboardFocusId = id;
        this.state.transition('selectWithKeyboard', index);

        if (!this.optionsToolbar.isEnabled()) return;

        if (wasActive) {
            this.showOptionsToolbar(index);
        }
        this.postUpdateFns.push(() => this.optionsToolbar.focusFirstButton());
        this.update();
    }

    private showOptionsToolbar(index: number) {
        const datum = this.annotationData.at(index);
        const node = this.annotations.at(index) as AnnotationSceneUnion | undefined;
        if (datum == null || node == null) return;

        this.optionsToolbar.updateButtons(datum, this.state.isKeyboardSelected());
        this.optionsToolbar.show();
        this.optionsToolbar.setAnchorScene(node);
    }

    /**
     * Escape closes the toolbar and returns focus to the annotation's list item, also when a pointer opened the
     * toolbar, which hands the annotation over to the keyboard.
     */
    private onOptionsEscape(sourceEvent: KeyboardEvent) {
        const active = this.state.getActive();
        const datum = active == null ? undefined : this.annotationData.at(active);
        if (datum == null || !this.domProxy.isListed(datum.id)) return;

        sourceEvent.preventDefault();
        this.cancel();
        this.reset();
        this.domProxy.focus(datum.id);
    }

    /**
     * Selects a just-created annotation as the keyboard does and starts moving it, once the next update lists it. A
     * move ends on the toolbar's Move button, so without the toolbar the annotation is left as a pointer creates it.
     */
    private startMoveOnceListed(id: string) {
        if (!this.optionsToolbar.isEnabled()) return;

        this.postUpdateFns.push(() => {
            const index = this.findIndexById(id);
            if (index < 0) return;

            const wasActive = this.state.getActive() === index;
            this.state.transition('selectWithKeyboard', index);
            if (wasActive) this.showOptionsToolbar(index);
            this.startMove();
        });
        this.update();
    }

    private startMove() {
        const active = this.state.getActive();
        const datum = active == null ? undefined : this.annotationData.at(active);
        if (datum == null || !isWriteable(datum)) return;

        this.movingId = datum.id;
        this.keyboardFocusId = datum.id;
        this.optionsToolbar.setMovePressed(true);
        this.domProxy.startMove(datum.id);
        this.update();
    }

    private onMoveKeyDown(sourceEvent: KeyboardEvent) {
        const context = this.getAnnotationContext();
        const active = this.state.getActive();
        if (context == null || active == null) return;

        const translation = getKeyboardTranslation(sourceEvent, context);
        this.state.transition('translate', { translation });

        const datum = this.annotationData.at(active);
        const change = datum && describeAnnotationAxis(datum, context, translation.x === 0 ? 'y' : 'x');
        if (change != null) {
            this.domProxy.announceMove(change);
        }
    }

    /** Ends the move, keeping it as one action in the history, without moving the focus. */
    private stopMove() {
        if (this.movingId == null) return;
        this.movingId = undefined;
        this.domProxy.stopMove();
        this.optionsToolbar.setMovePressed(false);
        this.state.transition('translateEnd');
    }

    /** Ends the move, keeping it, and returns focus to the Move button of the toolbar. */
    private endMove() {
        this.stopMove();
        this.optionsToolbar.focusButton(AnnotationOptions.Move);
        this.update();
    }

    /** Records the moves made so far, at once, as an undo or redo steps over them next. The move goes on. */
    private recordMove() {
        if (this.movingId == null) return;
        this.recordsNow = true;
        try {
            this.state.transition('translateEnd');
        } finally {
            this.recordsNow = false;
        }
    }

    private onMoveHistoryStep(step: 'undo' | 'redo') {
        const id = this.movingId;
        const { historyManager, localeManager } = this.ctx;
        const stepped = step === 'undo' ? historyManager.undo() : historyManager.redo();
        if (!stepped || id == null) return;

        const active = this.state.getActive();
        const datum = active == null ? undefined : this.annotationData.at(active);
        if (datum?.id !== id) {
            // Restoring a different number of annotations deselects the moving one, which ends the move.
            this.stopMove();
            this.domProxy.focus(id);
            return;
        }

        const context = this.getAnnotationContext();
        if (context == null) return;

        const description = describeAnnotation(datum, context);
        const key = step === 'undo' ? 'ariaAnnounceAnnotationUndo' : 'ariaAnnounceAnnotationRedo';
        this.domProxy.announceMove(localeManager.t(key, { description }));
    }

    /** Leaving the annotation while it moves, such as with Tab, keeps the move and deselects the annotation. */
    private onMoveBlur() {
        this.keyboardFocusId = undefined;
        this.stopMove();
        this.cancel();
        this.reset();
    }

    private clear() {
        this.cancel();
        this.deleteAll();
        this.reset();
    }

    private reset() {
        this.state.transition('reset');
    }

    private cancel() {
        this.state.transition('cancel');
    }

    private delete() {
        this.state.transition('delete');
    }

    /** As the inline editor does, deletes a text annotation left empty once the settings dialog closes. */
    private deleteTextClearedInSettings() {
        const datum = this.settingsTextDatum;
        const draft = this.settingsDraft;
        this.settingsTextDatum = undefined;
        this.settingsDraft = false;
        if (datum?.text !== '') return;

        const index = this.annotationData.indexOf(datum);
        if (index < 0) return;

        const wasActive = this.state.isActive(index);
        this.annotationData.splice(index, 1);
        // A draft was never recorded, so there is nothing to undo.
        if (!draft) this.recordActionAfterNextUpdate(`Delete ${datum.type} annotation`);
        if (wasActive) this.reset();
        this.update();
    }

    private deleteAll() {
        this.state.transition('deleteAll');
    }

    private deleteEphemeralAnnotations() {
        let deletedEphemeral = false;
        for (const [index, datum] of this.annotationData.entries()) {
            if (isEphemeralType(datum)) {
                this.annotationData.splice(index, 1);
                deletedEphemeral = true;
            }
        }
        if (deletedEphemeral) {
            this.recordActionAfterNextUpdate('Delete ephemeral annotations');
        }
    }

    private hideOverlays() {
        this.settingsDialog.hide();
        this.toolbar.hideOverlays();
        this.optionsToolbar.hideOverlays();
    }

    // A cross-line's own axis label already reports the value being dragged, so the crosshair label on that axis
    // would only cover it.
    private onStartDragging(index: number) {
        const datum = this.annotationData.at(index);
        const isHorizontal = horizontalLineDatum.is(datum);
        if (!isHorizontal && !verticalLineDatum.is(datum)) return;
        if (!datum.axisLabel.enabled) return;

        const axis = isHorizontal ? this.yAxis : this.xAxis;
        if (!axis) return;

        this.ctx.eventsHub.emit('annotations:axis-label-drag-start', { axisId: axis.context.axisId });
    }

    private pushAnnotationState(
        state: _ModuleSupport.InteractionState.Annotations | _ModuleSupport.InteractionState.AnnotationsSelected
    ) {
        this.ctx.interactionManager.pushState(state);
        this.ctx.tooltipManager.suppressTooltip('annotations');
    }

    private popAnnotationState(
        state: _ModuleSupport.InteractionState.Annotations | _ModuleSupport.InteractionState.AnnotationsSelected
    ) {
        this.ctx.interactionManager.popState(state);
        if (!this.hoveringAnnotation) this.ctx.tooltipManager.unsuppressTooltip('annotations');
    }

    private isEditing() {
        return !this.state.isIdle() || this.settingsDialog.isVisible() || this.optionsToolbar.isMenuVisible();
    }

    /**
     * The data point at a pointer position. While an annotation is being drawn the pointer position is the point to
     * place, so the magnet applies, including when drawing by dragging. Otherwise it is only a position to move from, and
     * the scenes apply the magnet to the point that a handle ends on.
     */
    private placementPoint(offset: Point, context: AnnotationContext) {
        return invertCoords(this.isCreating() ? context.magnet(offset) : offset, context);
    }

    /** Whether an annotation is being drawn, which is when a pointer position is read as a point to place. */
    private isCreating() {
        return this.ctx.interactionManager.isState(InteractionState.Annotations);
    }

    private isAnnotationState() {
        return (
            this.ctx.interactionManager.isState(InteractionState.Annotations) ||
            this.ctx.interactionManager.isState(InteractionState.AnnotationsSelected)
        );
    }

    private update(type = ChartUpdateType.PRE_SCENE_RENDER) {
        this.ctx.eventsHub.emit('chart:request-update', { type });
    }
}

function getKeyboardTranslation(sourceEvent: KeyboardEvent, context: AnnotationContext): Point {
    const { ctrlKey, shiftKey } = sourceEvent;
    const ctrlShift = ctrlKey || shiftKey;
    const xStep = Math.max(context.xAxis.scale.bandwidth ?? 0, ctrlShift ? 10 : 1);
    const yStep = Math.max(context.yAxis.scale.bandwidth ?? 0, ctrlShift ? 10 : 1);
    switch (sourceEvent.key) {
        case 'ArrowDown':
            return { x: 0, y: yStep };
        case 'ArrowUp':
            return { x: 0, y: -yStep };
        case 'ArrowLeft':
            return { x: -xStep, y: 0 };
        case 'ArrowRight':
            return { x: xStep, y: 0 };
        default:
            return { x: 0, y: 0 };
    }
}

/**
 * `panToBBox()` does not pan along an axis that the target is longer than the viewport on, which would leave a long
 * annotation outside the viewport. Shortens such a target to the part of it nearest to the viewport instead.
 */
function fitPanTarget(target: BBox, viewport: BBox) {
    const [x, width] = fitPanTargetAxis(target.x, target.width, viewport.x, viewport.width);
    const [y, height] = fitPanTargetAxis(target.y, target.height, viewport.y, viewport.height);
    return new BBox(x, y, width, height);
}

function fitPanTargetAxis(start: number, length: number, viewportStart: number, viewportLength: number) {
    if (length <= viewportLength) return [start, length];
    return [clamp(start, viewportStart, start + length - viewportLength), viewportLength];
}

/** The canvas area that the axis domains span, which extends past the series area while the chart is zoomed. */
function getDomainBBox({ seriesRect, xAxis, yAxis }: AnnotationContext) {
    const [x1, x2] = xAxis.scale.range;
    const [y1, y2] = yAxis.scale.range;
    return new BBox(
        seriesRect.x + Math.min(x1, x2),
        seriesRect.y + Math.min(y1, y2),
        Math.abs(x2 - x1),
        Math.abs(y2 - y1)
    );
}
