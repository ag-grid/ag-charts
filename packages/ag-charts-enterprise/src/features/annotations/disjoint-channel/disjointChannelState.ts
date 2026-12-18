import { Debug, type Point, StateMachine, isNumber } from 'ag-charts-core';

import { type AnnotationContext, AnnotationType, type ValueDataPoint } from '../annotationTypes';
import type { AnnotationsCreateStateMachineContext } from '../annotationsSuperTypes';
import type { AnnotationStateEvents } from '../states/stateTypes';
import { SNAP_TO_ANGLE, snapPoint } from '../utils/coords';
import { applyAnnotationOptions } from '../utils/datum';
import { getGroupingValue } from '../utils/scale';
import { type DisjointChannelDatum, disjointChannelDatum } from './disjointChannelDatum';
import type { DisjointChannelScene } from './disjointChannelScene';

const INHERITED_PROPERTIES = ['datum', 'node', 'snapping'] as const;

interface DisjointChannelStateMachineContext extends Omit<AnnotationsCreateStateMachineContext, 'create'> {
    create: (datum: DisjointChannelDatum) => void;
}

export class DisjointChannelStateMachine extends StateMachine<
    'start' | 'waiting-first-render' | 'waiting-create-render' | 'end' | 'height',
    Pick<
        AnnotationStateEvents,
        'click' | 'create' | 'hover' | 'keyDown' | 'keyUp' | 'drag' | 'dragEnd' | 'cancel' | 'reset' | 'render'
    >
> {
    override debug = Debug.create(true, 'annotations');

    protected datum?: DisjointChannelDatum;

    protected node?: DisjointChannelScene;

    protected snapping: boolean = false;

    override inheritedProperties() {
        return INHERITED_PROPERTIES;
    }

    constructor(ctx: DisjointChannelStateMachineContext) {
        const actionCreate = ({ point }: { point: ValueDataPoint }) => {
            const datum = disjointChannelDatum.create();
            applyAnnotationOptions(datum, { start: point, end: point });
            ctx.create(datum);
        };

        const actionCreateAll = ({ points: [start, end, heightPoint] }: { points: ValueDataPoint[] }) => {
            const datum = disjointChannelDatum.create();
            applyAnnotationOptions(datum, { start, end });

            const startY = getGroupingValue(start.y);
            const endY = getGroupingValue(end.y);
            if (isNumber(startY) && isNumber(endY) && isNumber(heightPoint.y)) {
                datum.endHeight = endY - heightPoint.y;
                datum.startHeight = (startY - endY) * 2 + datum.endHeight;
            }

            ctx.create(datum);
        };

        const actionFirstRender = () => {
            const { node } = this;
            node?.toggleActive(true);
            node?.toggleHandles({ topLeft: true, topRight: false, bottomLeft: false, bottomRight: false });
        };

        const actionEndUpdate = ({ offset, context }: { offset: Point; context: AnnotationContext }) => {
            const { datum, snapping } = this;
            if (!datum) return;

            applyAnnotationOptions(datum, { end: snapPoint(offset, context, snapping, datum.start, SNAP_TO_ANGLE) });
            ctx.update();
        };

        const actionEndFinish = () => {
            this.node?.toggleHandles({ topRight: true });
            ctx.update();
        };

        const actionHeightUpdate = ({ point }: { point: ValueDataPoint }) => {
            const { datum, node } = this;

            const endY = getGroupingValue(datum?.end.y);
            const startY = getGroupingValue(datum?.start.y);

            const { y: pointY } = point;

            if (datum == null || !isNumber(startY) || !isNumber(endY) || !isNumber(pointY)) return;

            const endHeight = endY - (pointY ?? 0);
            const startHeight = (startY - endY) * 2 + endHeight;

            const bottomStart = { x: datum?.start.x, y: startY - startHeight };
            const bottomEnd = { x: datum?.end.x, y: point.y };

            node?.toggleHandles({ bottomLeft: true, bottomRight: true });

            if (
                !ctx.validatePoint(bottomStart, { overflowContinuous: true }) ||
                !ctx.validatePoint(bottomEnd, { overflowContinuous: true })
            ) {
                return;
            }

            datum.startHeight = startHeight;
            datum.endHeight = endHeight;
            ctx.update();
        };

        const actionHeightFinish = ({ point }: { point: ValueDataPoint }) => {
            const { datum, node } = this;

            const endY = getGroupingValue(datum?.end.y);
            const startY = getGroupingValue(datum?.start.y);

            const { y: pointY } = point;

            if (datum == null || !isNumber(startY) || !isNumber(endY) || !isNumber(pointY)) return;

            const endHeight = endY - (pointY ?? 0);
            const startHeight = (startY - endY) * 2 + endHeight;

            const bottomStart = { x: datum.start.x, y: startY - endHeight };
            const bottomEnd = { x: datum.end.x, y: point.y };

            node?.toggleHandles(true);

            if (
                !ctx.validatePoint(bottomStart, { overflowContinuous: true }) ||
                !ctx.validatePoint(bottomEnd, { overflowContinuous: true })
            ) {
                return;
            }

            datum.startHeight = startHeight;
            datum.endHeight = endHeight;
            ctx.recordAction(`Create ${AnnotationType.DisjointChannel} annotation`);
            ctx.showAnnotationOptions();
            ctx.update();
        };

        const actionCreatedRender = () => {
            this.node?.toggleActive(true);
            ctx.recordAction(`Create ${AnnotationType.DisjointChannel} annotation`);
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
