import { type BBox, Debug, StateMachine } from 'ag-charts-core';

import type { AnnotationOptionsColorPickerType, DataPoint } from '../annotationTypes';
import type { AnnotationsCreateStateMachineContext } from '../annotationsSuperTypes';
import type { TextualPointDatum } from '../datum/textualDatum';
import type { TextualPointScene } from '../scenes/textualPointScene';
import { maybeWrapText } from '../text/util';
import { resizeFont, setColor } from '../utils/styles';
import { isTextType } from '../utils/types';
import type { AnnotationStateEvents } from './stateTypes';
import { guardCancelAndExit, guardSaveAndExit } from './textualStateUtils';

const INHERITED_PROPERTIES = ['datum', 'node'] as const;

interface TextualPointStateMachineContext<Datum extends TextualPointDatum> extends Omit<
    AnnotationsCreateStateMachineContext,
    'create'
> {
    create: (datum: Datum) => void;
}

export abstract class TextualPointStateMachine<
    Datum extends TextualPointDatum,
    Node extends TextualPointScene<Datum>,
> extends StateMachine<
    'start' | 'waiting-first-render' | 'edit',
    Pick<
        AnnotationStateEvents,
        | 'click'
        | 'create'
        | 'dragStart'
        | 'resize'
        | 'cancel'
        | 'keyDown'
        | 'textInput'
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

    constructor(ctx: TextualPointStateMachineContext<Datum>) {
        const actionCreate = ({ point }: { point: DataPoint }) => {
            const datum = this.createDatum();
            datum.x = point.x;
            datum.y = point.y;
            ctx.create(datum);
        };

        const actionFirstRender = () => {
            this.node?.toggleActive(true);
            ctx.showAnnotationOptions();
            ctx.update();
        };

        const onStartEditing = () => {
            ctx.showTextInput();
            if (this.datum) {
                this.datum.visible = false;
            }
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
            if (bbox != null && textInputValue != null && textInputValue.length > 0) {
                const { datum } = this;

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
                    target: 'waiting-first-render',
                    action: ({ points: [point] }) => actionCreate({ point }),
                },
                cancel: StateMachine.parent,
                reset: StateMachine.parent,
            },
            'waiting-first-render': {
                render: {
                    target: 'edit',
                    action: actionFirstRender,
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
