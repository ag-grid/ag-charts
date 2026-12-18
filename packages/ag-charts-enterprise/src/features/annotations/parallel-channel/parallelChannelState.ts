import { Debug, type Point, StateMachine, isNumber } from 'ag-charts-core';

import { type AnnotationContext, AnnotationType, type ValueDataPoint } from '../annotationTypes';
import type { AnnotationsCreateStateMachineContext } from '../annotationsSuperTypes';
import type { AnnotationStateEvents } from '../states/stateTypes';
import { SNAP_TO_ANGLE, snapPoint } from '../utils/coords';
import { applyAnnotationOptions } from '../utils/datum';
import { getGroupingValue } from '../utils/scale';
import { type ParallelChannelDatum, parallelChannelDatum } from './parallelChannelDatum';
import type { ParallelChannelScene } from './parallelChannelScene';

const INHERITED_PROPERTIES = ['datum', 'node', 'snapping'] as const;

interface ParallelChannelStateMachineContext extends Omit<AnnotationsCreateStateMachineContext, 'create'> {
    create: (datum: ParallelChannelDatum) => void;
}

export class ParallelChannelStateMachine extends StateMachine<
    'start' | 'waiting-first-render' | 'waiting-create-render' | 'end' | 'height',
    Pick<
        AnnotationStateEvents,
        'click' | 'create' | 'hover' | 'keyDown' | 'keyUp' | 'drag' | 'dragEnd' | 'cancel' | 'reset' | 'render'
    >
> {
    override debug = Debug.create(true, 'annotations');

    protected datum?: ParallelChannelDatum;

    protected node?: ParallelChannelScene;

    protected snapping: boolean = false;

    override inheritedProperties() {
        return INHERITED_PROPERTIES;
    }

    constructor(ctx: ParallelChannelStateMachineContext) {
        const actionCreate = ({ point }: { point: ValueDataPoint }) => {
            const datum = parallelChannelDatum.create();
            applyAnnotationOptions(datum, { start: point, end: point });
            ctx.create(datum);
        };

        const actionCreateAll = ({ points: [start, end, heightPoint] }: { points: ValueDataPoint[] }) => {
            const datum = parallelChannelDatum.create();
            applyAnnotationOptions(datum, { start, end });

            const endY = getGroupingValue(end.y);
            if (isNumber(endY) && isNumber(heightPoint.y)) datum.height = endY - heightPoint.y;

            ctx.create(datum);
        };

        const actionFirstRender = () => {
            const { node } = this;
            node?.toggleActive(true);
            node?.toggleHandles({
                topLeft: true,
                topMiddle: false,
                topRight: false,
                bottomLeft: false,
                bottomMiddle: false,
                bottomRight: false,
            });
        };

        const actionEndUpdate = ({ offset, context }: { offset: Point; context: AnnotationContext }) => {
            const { datum, snapping } = this;
            if (!datum) return;

            applyAnnotationOptions(datum, { end: snapPoint(offset, context, snapping, datum.start, SNAP_TO_ANGLE) });
            ctx.update();
        };

        const actionEndFinish = () => {
            this.node?.toggleHandles({
                topRight: true,
            });
            ctx.update();
        };

        const actionHeightUpdate = ({ point }: { point: ValueDataPoint }) => {
            const { datum, node } = this;

            const endY = getGroupingValue(datum?.end.y);
            const startY = getGroupingValue(datum?.start.y);

            const { y: pointY } = point;

            if (datum == null || !isNumber(startY) || !isNumber(endY) || !isNumber(pointY)) return;

            const height = endY - (pointY ?? 0);
            const bottomStartY = startY - height;

            node?.toggleHandles({ bottomLeft: true, bottomRight: true });

            if (
                !ctx.validatePoint({ x: datum.start.x, y: bottomStartY }, { overflowContinuous: true }) ||
                !ctx.validatePoint({ x: datum.end.x, y: point.y }, { overflowContinuous: true })
            ) {
                return;
            }

            datum.height = height;
            ctx.update();
        };

        const actionHeightFinish = ({ point }: { point: ValueDataPoint }) => {
            const { datum, node } = this;

            const endY = getGroupingValue(datum?.end.y);
            const startY = getGroupingValue(datum?.start.y);

            const { y: pointY } = point;

            if (datum == null || !isNumber(startY) || !isNumber(endY) || !isNumber(pointY)) return;

            const height = endY - (pointY ?? 0);
            const bottomStartY = startY - height;

            node?.toggleHandles(true);

            if (
                !ctx.validatePoint({ x: datum.start.x, y: bottomStartY }, { overflowContinuous: true }) ||
                !ctx.validatePoint({ x: datum.end.x, y: point.y }, { overflowContinuous: true })
            ) {
                return;
            }

            datum.height = height;
            ctx.recordAction(`Create ${AnnotationType.ParallelChannel} annotation`);
            ctx.showAnnotationOptions();
            ctx.update();
        };

        const actionCreatedRender = () => {
            this.node?.toggleActive(true);
            ctx.recordAction(`Create ${AnnotationType.ParallelChannel} annotation`);
            ctx.showAnnotationOptions();
            ctx.update();
        };

        const actionCancel = () => ctx.delete();

        super('start', {
            start: {
                click: {
                    target: 'waiting-first-render',
                    action: actionCreate,
                },
                drag: {
                    target: 'waiting-first-render',
                    action: actionCreate,
                },
                create: {
                    target: 'waiting-create-render',
                    action: actionCreateAll,
                },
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
                    target: StateMachine.parent,
                    action: actionCreatedRender,
                },
            },
            end: {
                hover: actionEndUpdate,
                drag: actionEndUpdate,
                click: {
                    target: 'height',
                    action: actionEndFinish,
                },
                dragEnd: {
                    target: 'height',
                    action: actionEndFinish,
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
            height: {
                hover: actionHeightUpdate,
                click: {
                    target: StateMachine.parent,
                    action: actionHeightFinish,
                },
                drag: {
                    target: StateMachine.parent,
                    action: actionHeightFinish,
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
        });
    }
}
