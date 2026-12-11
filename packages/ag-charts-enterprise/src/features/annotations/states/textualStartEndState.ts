import { type BBox, Debug, StateMachine } from 'ag-charts-core';

import type { AnnotationOptionsColorPickerType, DataPoint } from '../annotationTypes';
import type { AnnotationsStateMachineContext } from '../annotationsSuperTypes';
import type { TextualStartEndDatum } from '../datum/textualDatum';
import type { TextualStartEndScene } from '../scenes/textualStartEndScene';
import { maybeWrapText } from '../text/util';
import { applyAnnotationOptions } from '../utils/datum';
import { resizeFont, setColor } from '../utils/styles';
import { isTextType } from '../utils/types';
import type { AnnotationStateEvents } from './stateTypes';
import { guardCancelAndExit, guardSaveAndExit } from './textualStateUtils';

const INHERITED_PROPERTIES = ['datum', 'node'] as const;

interface TextualStartEndStateMachineContext<Datum extends TextualStartEndDatum> extends Omit<
    AnnotationsStateMachineContext,
    'create' | 'delete' | 'datum' | 'node' | 'showTextInput'
> {
    create: (datum: Datum) => void;
    delete: () => void;
    showTextInput: () => void;
    deselect: () => void;
    showAnnotationOptions: () => void;
    showSettingsAfterEdit: (sourceEvent: Event) => void;
}

export abstract class TextualStartEndStateMachine<
    Datum extends TextualStartEndDatum,
    Node extends TextualStartEndScene<Datum>,
> extends StateMachine<
    'start' | 'waiting-first-render' | 'waiting-create-render' | 'edit' | 'end',
    Pick<
        AnnotationStateEvents,
        | 'click'
        | 'create'
        | 'drag'
        | 'dragEnd'
        | 'dragStart'
        | 'resize'
        | 'cancel'
        | 'hover'
        | 'textInput'
        | 'keyDown'
        | 'updateTextInputBBox'
        | 'color'
        | 'fontSize'
        | 'render'
        | 'reset'
        | 'toolbarPressSettings'
    >
> {
    override debug = Debug.create(true, 'annotations');

    protected datum?: Datum;

    protected node?: Node;

    override inheritedProperties() {
        return INHERITED_PROPERTIES;
    }

    constructor(ctx: TextualStartEndStateMachineContext<Datum>) {
        const actionCreate = ({ point }: { point: DataPoint }) => {
            const datum = this.createDatum();
            applyAnnotationOptions(datum, { start: point, end: point, visible: true });
            ctx.create(datum);
        };

        const actionCreateAll = ({ points: [start, end] }: { points: DataPoint[] }) => {
            const datum = this.createDatum();
            applyAnnotationOptions(datum, { start, end, visible: true });
            ctx.create(datum);
        };

        const actionFirstRender = () => {
            const { node } = this;
            node?.toggleActive(true);
            node?.toggleHandles({ start: true });
        };

        const actionCreatedRender = () => {
            this.node?.toggleActive(true);
            ctx.showAnnotationOptions();
        };

        const onStartEditing = () => {
            ctx.showTextInput();
            if (this.datum) this.datum.visible = false;
        };

        const onStopEditing = () => {
            ctx.hideTextInput();
            this.node?.setTextInputBBox();
            if (this.datum) this.datum.visible = true;
            ctx.deselect();
        };

        const actionUpdateTextInputBBox = (bbox?: BBox) => {
            this.node?.setTextInputBBox(bbox);
            ctx.update();
        };

        const onEndHover = ({ point }: { point: DataPoint }) => {
            const { datum, node } = this;
            if (datum) applyAnnotationOptions(datum, { end: point });
            node?.toggleActive(true);
            node?.toggleHandles({ end: false });
            ctx.update();
        };

        const onEndClick = () => {
            ctx.showAnnotationOptions();
            this.node?.toggleHandles({ end: true });
        };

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
            const { datum } = this;
            if (!isTextType(datum)) return;

            if (colorPickerType === 'text-color') {
                ctx.updateTextInputColor(color);
            }
            setColor(datum, colorPickerType, colorOpacity, color, opacity, isMultiColor);
            ctx.update();
        };

        const actionFontSize = (fontSize: number) => {
            const { datum, node } = this;
            if (!datum || !node || !isTextType(datum)) return;

            resizeFont(datum, fontSize);
            ctx.updateTextInputFontSize(datum);
            ctx.update();
        };

        const actionCancel = () => {
            ctx.delete();
        };

        /** Returns whether the annotation was kept, which it is not when its text is empty. */
        const actionSave = ({ textInputValue, bbox }: { textInputValue?: string; bbox?: BBox }) => {
            const { datum } = this;
            if (bbox != null && textInputValue != null && textInputValue.length > 0) {
                if (!isTextType(datum)) {
                    return false;
                }

                const wrappedText = maybeWrapText(datum, textInputValue, bbox.width);
                datum.text = wrappedText;

                ctx.update();
                ctx.recordAction(`Create ${datum.type} annotation`);
                return true;
            }
            ctx.delete();
            return false;
        };

        // Opens the dialog on the annotation being created. With nothing typed yet it is kept as a draft, which the
        // dialog deletes when it closes still empty.
        const actionSettings = ({ sourceEvent, ...saved }: AnnotationStateEvents['toolbarPressSettings']) => {
            if (saved.textInputValue == null || saved.textInputValue.length === 0 || actionSave(saved)) {
                ctx.showSettingsAfterEdit(sourceEvent);
            }
        };

        super('start', {
            start: {
                click: {
                    target: 'waiting-first-render',
                    action: actionCreate,
                },
                dragStart: {
                    target: 'waiting-first-render',
                    action: actionCreate,
                },
                create: {
                    target: 'waiting-create-render',
                    action: actionCreateAll,
                },
                cancel: StateMachine.parent,
                reset: StateMachine.parent,
            },
            'waiting-first-render': {
                render: {
                    target: 'end',
                    action: actionFirstRender,
                },
            },
            'waiting-create-render': {
                render: {
                    target: 'edit',
                    action: actionCreatedRender,
                },
            },
            end: {
                hover: onEndHover,
                drag: onEndHover,
                click: {
                    target: 'edit',
                    action: onEndClick,
                },
                dragEnd: {
                    target: 'edit',
                    action: onEndClick,
                },
                reset: {
                    target: StateMachine.parent,
                    action: actionCancel,
                },
                cancel: {
                    target: StateMachine.parent,
                    action: actionCancel,
                },
            },
            edit: {
                onEnter: onStartEditing,
                updateTextInputBBox: actionUpdateTextInputBBox,
                color: actionColor,
                fontSize: actionFontSize,
                textInput: [
                    {
                        guard: guardCancelAndExit,
                        target: StateMachine.parent,
                        action: actionCancel,
                    },
                    {
                        guard: guardSaveAndExit,
                        target: StateMachine.parent,
                        action: actionSave,
                    },
                ],
                click: {
                    target: StateMachine.parent,
                    action: actionSave,
                },
                toolbarPressSettings: {
                    target: StateMachine.parent,
                    action: actionSettings,
                },
                dragStart: {
                    target: StateMachine.parent,
                    action: actionSave,
                },
                resize: {
                    target: StateMachine.parent,
                    action: actionSave,
                },
                onExit: onStopEditing,
                cancel: {
                    target: StateMachine.parent,
                    action: actionCancel,
                },
            },
        });
    }

    protected abstract createDatum(): Datum;
}
