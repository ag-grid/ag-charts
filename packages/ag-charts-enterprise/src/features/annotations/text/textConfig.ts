import { AnnotationType } from '../annotationTypes';
import type { AnnotationTypeConfig } from '../annotationsSuperTypes';
import { DragStateMachine } from '../states/dragState';
import { type AnchoredTextDatum, type TextDatum, anchoredTextDatum, textDatum } from './textDatum';
import { TextScene } from './textScene';
import { AnchoredTextStateMachine, TextStateMachine } from './textState';

export const textConfig: AnnotationTypeConfig<TextDatum, TextScene> = {
    scene: TextScene,
    translate: (node, datum, transition, context) => {
        if (textDatum.is(datum) && TextScene.is(node)) node.translate(datum, transition, context);
    },
    copy: (node, datum, copiedDatum, context) => {
        if (textDatum.is(datum) && textDatum.is(copiedDatum) && TextScene.is(node)) {
            return node.copy(datum, copiedDatum, context);
        }
    },
    update: (node, datum, context) => {
        if (textDatum.is(datum) && TextScene.is(node)) {
            node.update(datum, context);
        }
    },
    createState: (ctx, { createDatum }) =>
        new TextStateMachine({
            ...ctx,
            create: createDatum(AnnotationType.Text),
        }),
    dragState: (ctx) => new DragStateMachine<TextDatum, TextScene>(ctx),
};

export const anchoredTextConfig: AnnotationTypeConfig<AnchoredTextDatum, TextScene> = {
    scene: TextScene,
    translate: (node, datum, transition, context) => {
        if (anchoredTextDatum.is(datum) && TextScene.is(node)) node.translate(datum, transition, context);
    },
    copy: (node, datum, copiedDatum, context) => {
        if (anchoredTextDatum.is(datum) && anchoredTextDatum.is(copiedDatum) && TextScene.is(node)) {
            return node.copy(datum, copiedDatum, context);
        }
    },
    update: (node, datum, context) => {
        if (anchoredTextDatum.is(datum) && TextScene.is(node)) {
            node.update(datum, context);
        }
    },
    createState: (ctx, { createDatum }) =>
        new AnchoredTextStateMachine({
            ...ctx,
            create: createDatum(AnnotationType.AnchoredText),
        }),
    dragState: (ctx) => new DragStateMachine<AnchoredTextDatum, TextScene>(ctx),
};
