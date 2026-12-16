import type { BBox } from 'ag-charts-core';

import { maybeWrapText } from '../text/util';
import { isTextType } from '../utils/types';
import type { AnnotationStateEvents } from './stateTypes';

export function guardCancelAndExit({ key }: { key: string }) {
    return key === 'Escape';
}

export function guardSaveAndExit({ key, shiftKey }: { key: string; shiftKey: boolean }) {
    return !shiftKey && key === 'Enter';
}

interface TextSaveContext {
    update: () => void;
    recordAction: (label: string) => void;
    delete: () => void;
    showSettingsAfterEdit: (sourceEvent: Event, draft: boolean) => void;
}

/** The actions that save the text of an annotation being created, shared by the machines that create one. */
export function createTextSaveActions(ctx: TextSaveContext, getDatum: () => unknown) {
    /** Returns whether the annotation was kept, which it is not when its text is empty. */
    const save = ({ textInputValue, bbox }: { textInputValue?: string; bbox?: BBox }) => {
        if (bbox != null && textInputValue != null && textInputValue.length > 0) {
            const datum = getDatum();
            if (!isTextType(datum)) return false;

            datum.text = maybeWrapText(datum, textInputValue, bbox.width);

            ctx.update();
            ctx.recordAction(`Create ${datum.type} annotation`);
            return true;
        }
        ctx.delete();
        return false;
    };

    // Opens the dialog on the annotation being created. With nothing typed yet it is kept as a draft, which the
    // dialog deletes when it closes still empty.
    const saveAndOpenSettings = ({ sourceEvent, ...saved }: AnnotationStateEvents['toolbarPressSettings']) => {
        const draft = saved.textInputValue == null || saved.textInputValue.length === 0;
        if (draft || save(saved)) ctx.showSettingsAfterEdit(sourceEvent, draft);
    };

    return { save, saveAndOpenSettings };
}
