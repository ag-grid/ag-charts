import { mapKeyboardEventToAction } from 'ag-charts-core';

export type HistoryStep = 'undo' | 'redo';

/** The undo or redo that a key press asks for, by the same key bindings as the series area. */
export function getHistoryStep(sourceEvent: KeyboardEvent): HistoryStep | undefined {
    const action = mapKeyboardEventToAction(sourceEvent)?.name;
    return action === 'undo' || action === 'redo' ? action : undefined;
}
