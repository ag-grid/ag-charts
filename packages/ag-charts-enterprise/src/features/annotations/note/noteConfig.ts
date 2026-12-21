import { AnnotationType } from '../annotationTypes';
import type { AnnotationTypeConfig } from '../annotationsSuperTypes';
import { DragStateMachine } from '../states/dragState';
import { type AnchoredNoteDatum, type NoteDatum, anchoredNoteDatum, noteDatum } from './noteDatum';
import { NoteScene } from './noteScene';
import { AnchoredNoteStateMachine, NoteStateMachine } from './noteState';

export const noteConfig: AnnotationTypeConfig<NoteDatum, NoteScene> = {
    scene: NoteScene,
    translate: (node, datum, transition, context) => {
        if (noteDatum.is(datum) && NoteScene.is(node)) node.translate(datum, transition, context);
    },
    copy: (node, datum, copiedDatum, context) => {
        if (noteDatum.is(datum) && noteDatum.is(copiedDatum) && NoteScene.is(node)) {
            return node.copy(datum, copiedDatum, context);
        }
    },
    update: (node, datum, context) => {
        if (noteDatum.is(datum) && NoteScene.is(node)) {
            node.update(datum, context);
        }
    },
    createState: (ctx, { createDatum }) =>
        new NoteStateMachine({
            ...ctx,
            create: createDatum(AnnotationType.Note),
        }),
    dragState: (ctx) => new DragStateMachine<NoteDatum, NoteScene>(ctx),
};

export const anchoredNoteConfig: AnnotationTypeConfig<AnchoredNoteDatum, NoteScene> = {
    scene: NoteScene,
    translate: (node, datum, transition, context) => {
        if (anchoredNoteDatum.is(datum) && NoteScene.is(node)) node.translate(datum, transition, context);
    },
    copy: (node, datum, copiedDatum, context) => {
        if (anchoredNoteDatum.is(datum) && anchoredNoteDatum.is(copiedDatum) && NoteScene.is(node)) {
            return node.copy(datum, copiedDatum, context);
        }
    },
    update: (node, datum, context) => {
        if (anchoredNoteDatum.is(datum) && NoteScene.is(node)) {
            node.update(datum, context);
        }
    },
    createState: (ctx, { createDatum }) =>
        new AnchoredNoteStateMachine({
            ...ctx,
            create: createDatum(AnnotationType.AnchoredNote),
        }),
    dragState: (ctx) => new DragStateMachine<AnchoredNoteDatum, NoteScene>(ctx),
};
