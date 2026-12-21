import { StateMachine } from 'ag-charts-core';

type GaugeAnimationState = 'empty' | 'ready' | 'waiting' | 'clearing';
type GaugeAnimationEvent = {
    update: undefined;
    updateData: undefined;
    highlight: undefined;
    highlightMarkers: undefined;
    resize: undefined;
    clear: undefined;
    reset: undefined;
    skip: undefined;
};

export type GaugeAnimationStateMachine = StateMachine<GaugeAnimationState, GaugeAnimationEvent>;

interface AnimatedGauge {
    animateEmptyUpdateReady(): void;
    animateWaitingUpdateReady(): void;
}

export function createGaugeAnimationState(series: AnimatedGauge, onResize: () => void): GaugeAnimationStateMachine {
    return new StateMachine<GaugeAnimationState, GaugeAnimationEvent>('empty', {
        empty: {
            update: { target: 'ready', action: () => series.animateEmptyUpdateReady() },
            reset: 'empty',
            skip: 'ready',
        },
        ready: {
            updateData: 'waiting',
            clear: 'clearing',
            resize: onResize,
            reset: 'empty',
            skip: 'ready',
        },
        waiting: {
            update: { target: 'ready', action: () => series.animateWaitingUpdateReady() },
            reset: 'empty',
            skip: 'ready',
        },
        clearing: {
            update: { target: 'empty' },
            reset: 'empty',
            skip: 'ready',
        },
    });
}
