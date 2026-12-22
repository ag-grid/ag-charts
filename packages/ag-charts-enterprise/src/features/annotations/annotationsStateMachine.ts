/* eslint-disable no-restricted-properties */
import { type BBox, Debug, ParallelStateMachine, type Point, StateMachine } from 'ag-charts-core';

import { type AnnotationLineStyle, type AnnotationOptionsColorPickerType, AnnotationType } from './annotationTypes';
import { annotationConfigs } from './annotationsConfig';
import type {
    AnnotationDatum,
    AnnotationScene,
    AnnotationsStateMachineContext,
    AnnotationsStateMachineHelperFns,
} from './annotationsSuperTypes';
import type { LinearSettingsDialogTextChangeProps } from './settings-dialog/settingsDialog';
import type { AnnotationStateEvents } from './states/stateTypes';
import { guardCancelAndExit, guardSaveAndExit } from './states/textualStateUtils';
import { maybeWrapText } from './text/util';
import { applyAnnotationOptions, isWriteable } from './utils/datum';
import { hasLineStyle, hasLineText, hasSettings } from './utils/has';
import { resizeFont, setColor, setLineStyle, setLineTextPosition } from './utils/styles';
import { isEphemeralType, isTextType } from './utils/types';

const ANNOTATIONS_STATE_MACHINE_INHERITED_PROPERTIES = ['snapping', 'datum', 'node'] as const;
const ANNOTATIONS_MAIN_STATE_MACHINE_INHERITED_PROPERTIES = [
    'active',
    'hovered',
    'hoverCoords',
    'copied',
    'snapping',
    'datum',
    'node',
] as const;

enum States {
    Idle = 'idle',
    Dragging = 'dragging',
    Translating = 'translating',
    TextInput = 'text-input',
}

/**
 * - AnnotationsStateMachine (runs children in parallel, distributes properties across children)
 *     - SnappingStateMachine (changes `snapping` property with shift key)
 *     - UpdateStateMachine (ensures the active `node` is set after renders)
 *     - AnnotationsMainStateMachine
 *         - Idle (most interactions, with child machine per annotation type for creating annotations)
 *         - Dragging (entered on `dragStart`, dragging interactions with child machine per annotation type)
 *         - TextInput (entered on `click` of active text node, text input interactions)
 */
export class AnnotationsStateMachine extends ParallelStateMachine<States, AnnotationStateEvents> {
    private active?: number;

    protected snapping: boolean = false;

    protected datum?: AnnotationDatum;

    protected node?: AnnotationScene;

    override inheritedProperties() {
        return ANNOTATIONS_STATE_MACHINE_INHERITED_PROPERTIES;
    }

    private idle = true;
    private keyboardSelected = false;

    constructor(ctx: AnnotationsStateMachineContext) {
        super(
            new SnappingStateMachine((snapping) => {
                this.snapping = snapping;
            }),
            new UpdateMachine(() => {
                this.node = this.active == null ? undefined : ctx.node(this.active);
            }),
            new AnnotationsMainStateMachine(
                ctx,
                (index) => {
                    this.active = index;
                    this.datum = this.active == null ? undefined : ctx.datum(this.active);
                    this.node = this.active == null ? undefined : ctx.node(this.active);
                },
                (idle) => {
                    this.idle = idle;
                },
                (keyboardSelected) => {
                    this.keyboardSelected = keyboardSelected;
                }
            )
        );
    }

    public isIdle() {
        return this.idle;
    }

    /** Whether the keyboard selected the active annotation, which adds the toolbar's keyboard-only buttons. */
    public isKeyboardSelected() {
        return this.keyboardSelected;
    }

    public getActive() {
        return this.active;
    }

    public isActive(index: number) {
        return index === this.active;
    }
}

class SnappingStateMachine extends StateMachine<States, AnnotationStateEvents> {
    constructor(setSnapping: (snapping: boolean) => void) {
        super(States.Idle, {
            [States.Idle]: {
                hover: ({ shiftKey }) => setSnapping(shiftKey),
                keyDown: ({ shiftKey }) => setSnapping(shiftKey),
                keyUp: ({ shiftKey }) => setSnapping(shiftKey),
                click: ({ shiftKey }) => setSnapping(shiftKey),
                drag: ({ shiftKey }) => setSnapping(shiftKey),
            },
            [States.Dragging]: {},
            [States.Translating]: {},
            [States.TextInput]: {},
        });
    }
}

class UpdateMachine extends StateMachine<States, AnnotationStateEvents> {
    constructor(update: () => void) {
        super(States.Idle, {
            [States.Idle]: {
                onEnter: update,
                render: update,
            },
            [States.Dragging]: {
                onEnter: update,
                render: update,
            },
            [States.Translating]: {
                onEnter: update,
                render: update,
            },
            [States.TextInput]: {
                render: update,
            },
        });
    }
}

class AnnotationsMainStateMachine extends StateMachine<States, AnnotationStateEvents> {
    override debug = Debug.create(true, 'annotations');

    protected active?: number;

    protected hovered?: number;

    private updateActive(index: number | undefined, keyboard = false) {
        this.setKeyboardSelected(index != null && keyboard);
        if (index === this.active) return;
        this.active = index;
        this.setActive(index);
    }

    protected hoverCoords?: Point;

    protected copied?: AnnotationDatum;

    protected snapping: boolean = false;

    protected datum?: AnnotationDatum;

    protected node?: AnnotationScene;

    /**
     * Set by the Settings transition of a text input, whether of an existing annotation or one being created, so that
     * its exit keeps the annotation selected under the dialog. Relies on a transition's action running before the exit
     * of the state it leaves; the exit clears it.
     */
    private keepsSelectionOnEditExit = false;

    override inheritedProperties() {
        return ANNOTATIONS_MAIN_STATE_MACHINE_INHERITED_PROPERTIES;
    }

    constructor(
        ctx: AnnotationsStateMachineContext,
        private readonly setActive: (index?: number) => void,
        setIdle: (idle: boolean) => void,
        private readonly setKeyboardSelected: (keyboardSelected: boolean) => void
    ) {
        const createDatum =
            <T extends AnnotationDatum>(type: AnnotationType) =>
            (datum: T) => {
                ctx.create(type, datum);
                this.updateActive(ctx.selectLast());
            };

        const deleteDatum = () => {
            if (this.active != null) ctx.delete(this.active);
            this.updateActive(undefined);
            ctx.select();
        };

        const stateMachineHelpers: AnnotationsStateMachineHelperFns = {
            createDatum,
        };

        const createStateMachineContext = {
            ...ctx,
            delete: deleteDatum,
            showTextInput: () => {
                if (this.active != null) ctx.showTextInput(this.active);
            },
            showSettingsAfterEdit: (sourceEvent: Event, draft: boolean) => {
                const { active, datum } = this;
                if (active == null || !datum || !hasSettings(datum) || isEphemeralType(datum)) return;
                this.keepsSelectionOnEditExit = true;
                ctx.showAnnotationSettings(active, sourceEvent, undefined, draft);
            },
            deselect: () => {
                if (this.keepsSelectionOnEditExit) {
                    this.keepsSelectionOnEditExit = false;
                    return;
                }
                const prevActive = this.active;
                this.updateActive(undefined);
                this.hovered = undefined;
                ctx.select(this.active, prevActive);
            },
            showAnnotationOptions: () => {
                if (this.active != null) ctx.showAnnotationOptions(this.active);
            },
        };
        const createStateMachines = Object.fromEntries(
            Object.entries(annotationConfigs).flatMap(([type, config]) =>
                config.createState ? [[type, config.createState(createStateMachineContext, stateMachineHelpers)]] : []
            )
        ) as Record<AnnotationType, StateMachine<any, any>>;

        const dragStateMachines = Object.fromEntries(
            Object.entries(annotationConfigs).flatMap(([type, config]) =>
                config.dragState ? [[type, config.dragState(ctx, stateMachineHelpers)]] : []
            )
        ) as Record<Partial<AnnotationType>, StateMachine<any, any>>;

        const actionColor = ({
            colorPickerType,
            colorOpacity,
            color,
            opacity,
            isMultiColor,
        }: {
            colorPickerType: AnnotationOptionsColorPickerType;
            colorOpacity: string;
            color: string;
            opacity: number;
            isMultiColor: boolean;
        }) => {
            if (!this.datum) return;

            if (colorPickerType === 'text-color') {
                ctx.updateTextInputColor(color);
            }
            setColor(this.datum, colorPickerType, colorOpacity, color, opacity, isMultiColor);
            ctx.update();
        };

        const actionFontSize = (fontSize: number) => {
            const { datum, node } = this;
            if (!datum || !node) return;

            if (isTextType(datum)) {
                resizeFont(datum, fontSize);
                ctx.updateTextInputFontSize(datum);
            } else if (hasLineText(datum)) {
                resizeFont(datum.text, fontSize);
            }

            ctx.update();
        };

        const actionApplyProps = (props: object) => {
            const { datum } = this;
            if (datum) {
                applyAnnotationOptions(datum, props);
            }
            ctx.update();
            ctx.recordAction(`Change ${datum?.type}`);
        };

        const actionLineStyle = (lineStyle: AnnotationLineStyle) => {
            const { datum, node } = this;
            if (!datum || !node || !hasLineStyle(datum)) return;

            setLineStyle(datum, lineStyle);
            ctx.update();
        };

        const actionUpdateTextInputBBox = (bbox?: BBox) => {
            const { node } = this;
            if (!node || !('setTextInputBBox' in node)) return;
            node.setTextInputBBox(bbox);
            ctx.update();
        };

        /** Returns whether the annotation was kept, which it is not when its text is empty. */
        const actionSaveText = ({ textInputValue, bbox }: { textInputValue?: string; bbox?: BBox }) => {
            const { datum } = this;
            if (bbox != null && textInputValue != null && textInputValue.length > 0) {
                if (!isTextType(datum)) {
                    return false;
                }

                const wrappedText = maybeWrapText(datum, textInputValue, bbox.width);
                datum.text = wrappedText;

                ctx.update();
                ctx.recordAction(`Change ${datum.type} annotation text`);
                return true;
            } else {
                ctx.delete(this.active!);
                ctx.recordAction(`Delete ${datum?.type} annotation`);
                return false;
            }
        };

        const actionCancel = () => {
            ctx.updateTextInputBBox(undefined);
        };

        const guardActive = () => this.active != null;
        const guardCopied = () => this.copied != null;
        const guardActiveHasLineText = () => {
            const { active, datum } = this;
            if (active == null) return false;
            if (!datum) return false;
            return hasLineText(datum) && isWriteable(datum);
        };
        const guardActiveHasSettings = () => {
            const { active, datum } = this;
            if (active == null) return false;
            if (!datum) return false;
            return hasSettings(datum) && isWriteable(datum);
        };
        const guardActiveNotEphemeral = () => this.active != null && !isEphemeralType(this.datum);
        const guardActiveRemovable = () => guardActiveNotEphemeral() && !this.datum?.readOnly;
        const guardHovered = () => this.hovered != null;

        super(States.Idle, {
            [States.Idle]: {
                onEnter: () => {
                    setIdle(true);
                    ctx.select(this.active, this.active);

                    if (this.hoverCoords) {
                        this.hovered = ctx.hoverAtCoords(this.hoverCoords, this.active, this.hovered);
                    }
                },

                onExit: () => setIdle(false),

                hover: ({ offset }) => {
                    this.hovered = ctx.hoverAtCoords(offset, this.active, this.hovered);
                    this.hoverCoords = offset;
                },

                leave: () => {
                    this.hovered = ctx.hoverAtCoords(undefined, this.active, this.hovered);
                    this.hoverCoords = undefined;
                },

                translate: {
                    guard: guardActive,
                    target: States.Translating,
                    action: ({ translation }) => {
                        ctx.startInteracting();
                        ctx.translate(this.active!, translation);
                        ctx.update();
                    },
                },

                copy: {
                    guard: guardActiveNotEphemeral,
                    action: () => {
                        this.copied = ctx.copy(this.active!);
                    },
                },

                cut: {
                    guard: guardActiveRemovable,
                    action: () => {
                        this.copied = ctx.copy(this.active!);
                        deleteDatum();
                    },
                },

                paste: {
                    guard: guardCopied,
                    action: () => {
                        ctx.paste(this.copied!);
                    },
                },

                selectLast: () => {
                    const previousActive = this.active;
                    this.updateActive(ctx.selectLast());
                    ctx.select(this.active, previousActive);
                },

                selectWithKeyboard: (index) => {
                    const previousActive = this.active;
                    this.updateActive(index, true);
                    ctx.select(this.active, previousActive);
                },

                click: [
                    {
                        guard: () => {
                            const { active, hovered, datum } = this;
                            if (active == null || hovered !== active) return false;
                            if (!datum) return false;
                            return isTextType(datum) && isWriteable(datum);
                        },
                        target: States.TextInput,
                        action: () => this.setKeyboardSelected(false),
                    },
                    {
                        action: () => {
                            const prevActive = this.active;
                            this.updateActive(this.hovered);
                            ctx.select(this.active, prevActive);
                        },
                    },
                ],

                dblclick: {
                    guard: guardActiveHasLineText,
                    action: ({ offset }) => {
                        const nodeAtCoords = ctx.getNodeAtCoords(offset, this.active!) === 'text' ? 'text' : 'line';
                        ctx.showAnnotationSettings(this.active!, undefined, nodeAtCoords);
                    },
                },

                dragStart: [
                    {
                        guard: guardHovered,
                        target: States.Dragging,
                        action: () => {
                            const prevActive = this.active;
                            this.updateActive(this.hovered);
                            ctx.select(this.active, prevActive);
                            ctx.startInteracting();
                        },
                    },
                    {
                        action: () => {
                            const prevActive = this.active;
                            this.updateActive(this.hovered);
                            ctx.select(this.active, prevActive);
                        },
                    },
                ],

                color: {
                    guard: guardActive,
                    action: actionColor,
                },

                fontSize: {
                    guard: guardActive,
                    action: actionFontSize,
                },

                coordinates: {
                    guard: guardActive,
                    action: actionApplyProps,
                },

                lineProps: {
                    guard: guardActive,
                    action: actionApplyProps,
                },

                lineStyle: {
                    guard: guardActive,
                    action: actionLineStyle,
                },

                lineText: {
                    guard: guardActive,
                    action: (props: LinearSettingsDialogTextChangeProps) => {
                        const { datum } = this;
                        if (!hasLineText(datum)) return;
                        const { position, ...textProps } = props;
                        applyAnnotationOptions(datum.text, textProps);
                        if (position != null) setLineTextPosition(datum, position);
                        ctx.update();
                    },
                },

                updateTextInputBBox: {
                    guard: guardActive,
                    action: actionUpdateTextInputBBox,
                },

                textContent: {
                    guard: guardActive,
                    action: (text: string) => {
                        const { datum } = this;
                        if (!isTextType(datum)) return;
                        datum.text = text;
                        ctx.update();
                    },
                },

                toolbarPressSettings: {
                    guard: guardActiveHasSettings,
                    action: ({ sourceEvent }: AnnotationStateEvents['toolbarPressSettings']) => {
                        ctx.showAnnotationSettings(this.active!, sourceEvent);
                    },
                },

                reset: () => {
                    if (this.active != null) {
                        this.node?.toggleActive(false);
                    }

                    this.hovered = undefined;
                    this.updateActive(undefined);

                    ctx.select();
                    ctx.resetToIdle();
                },

                delete: () => {
                    if (this.active == null || this.datum?.readOnly) return;
                    ctx.delete(this.active);
                    if (isEphemeralType(this.datum)) return;
                    ctx.recordAction(`Delete ${this.datum?.type} annotation`);
                },

                deleteAll: () => {
                    ctx.deleteAll();
                },

                ...createStateMachines,
            },

            [States.Dragging]: {
                onEnter: (_, data: any) => {
                    if (this.active == null) return;

                    const type = ctx.getAnnotationType(this.active);
                    if (type == null) return;

                    ctx.startDragging(this.active);
                    this.transitionRoot(type);
                    this.transitionRoot('dragStart', data);
                },

                ...dragStateMachines,
            },

            [States.Translating]: {
                onEnter: () => {},
                translate: {
                    guard: guardActive,
                    target: States.Translating,
                    action: ({ translation }) => {
                        ctx.startInteracting();
                        ctx.translate(this.active!, translation);
                        ctx.update();
                    },
                },
                translateEnd: {
                    guard: guardActive,
                    target: States.Idle,
                },
                onExit: () => {
                    // Exit the state and prevent additional keyUp events from triggering secondary updates and records
                    ctx.stopInteracting();
                    ctx.update();
                    ctx.recordAction('Translate annotation');
                },
            },

            [States.TextInput]: {
                onEnter: () => {
                    if (this.active == null) return;

                    const { datum } = this;
                    if (!isTextType(datum)) return;

                    ctx.startInteracting();
                    ctx.showTextInput(this.active);
                    datum.visible = false;

                    ctx.update();
                },

                updateTextInputBBox: {
                    guard: guardActive,
                    action: actionUpdateTextInputBBox,
                },

                resize: {
                    target: States.Idle,
                    action: actionSaveText,
                },

                click: {
                    target: States.Idle,
                    action: actionSaveText,
                },

                drag: {
                    target: States.Idle,
                    action: actionSaveText,
                },

                textInput: [
                    {
                        guard: guardCancelAndExit,
                        target: States.Idle,
                        action: actionCancel,
                    },
                    {
                        guard: guardSaveAndExit,
                        target: States.Idle,
                        action: actionSaveText,
                    },
                ],

                color: {
                    guard: guardActive,
                    action: actionColor,
                },

                fontSize: {
                    guard: guardActive,
                    action: actionFontSize,
                },

                cancel: {
                    target: States.Idle,
                    action: actionCancel,
                },

                // Saves the text and opens the dialog on the same annotation, as pressing it outside editing does.
                toolbarPressSettings: {
                    guard: guardActiveHasSettings,
                    target: States.Idle,
                    action: ({ sourceEvent, ...saved }: AnnotationStateEvents['toolbarPressSettings']) => {
                        // Saving empty text deletes the annotation, leaving nothing to open the dialog on, so the
                        // exit deselects as it does for every other way out.
                        if (!actionSaveText(saved) || this.active == null) return;
                        this.keepsSelectionOnEditExit = true;
                        ctx.showAnnotationSettings(this.active, sourceEvent);
                    },
                },

                onExit: () => {
                    ctx.stopInteracting();
                    ctx.hideTextInput();

                    const wasActive = this.active;
                    if (!this.keepsSelectionOnEditExit) {
                        this.hovered = undefined;
                        this.updateActive(undefined);
                        ctx.select(this.active, wasActive);
                    }
                    this.keepsSelectionOnEditExit = false;

                    if (wasActive == null) return;

                    const datum = ctx.datum(wasActive);
                    const node = ctx.node(wasActive);
                    if (!datum || !node) return;

                    if ('setTextInputBBox' in node) {
                        node.setTextInputBBox();
                    }
                    datum.visible = true;
                },
            },
        });
    }
}
