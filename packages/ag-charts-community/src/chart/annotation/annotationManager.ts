import type { DynamicContext, MementoOriginator, MementoRestoreSource, Node, OptionsDefs } from 'ag-charts-core';
import { deepClone, isArray, isObject, isPlainObject, isString, mergeDefaults, validate } from 'ag-charts-core';
import type { AgAnnotation, AgAnnotationsEventSource, AgAnnotationsThemeableOptions } from 'ag-charts-types';

import type { ChartRegistry } from '../../module/moduleContext';

type AnnotationsMemento = AgAnnotation[];

export class AnnotationManager implements MementoOriginator<AnnotationsMemento> {
    public mementoOriginatorKey = 'annotations' as const;

    private annotations: AnnotationsMemento = [];
    private styles?: AgAnnotationsThemeableOptions;
    private editingProbe?: () => boolean;
    private announcedCount = 0;

    constructor(
        private readonly ctx: DynamicContext<ChartRegistry>,
        private readonly stateDefs: OptionsDefs<AgAnnotation>
    ) {}

    public setEditingProbe(probe: () => boolean) {
        this.editingProbe = probe;
        return () => {
            if (this.editingProbe === probe) {
                this.editingProbe = undefined;
            }
        };
    }

    public isEditing() {
        return this.editingProbe?.() ?? false;
    }

    /** How many annotations the chart's accessible name announces: those the keyboard reaches, and read-only ones. */
    public getAnnouncedCount() {
        return this.announcedCount;
    }

    public setAnnouncedCount(count: number) {
        if (this.announcedCount === count) return;
        this.announcedCount = count;
        this.ctx.eventsHub.emit('annotations:announced-count-change', null);
    }

    public createMemento() {
        return this.annotations;
    }

    public guardMemento(blob: unknown): blob is AnnotationsMemento | undefined {
        return blob == null || isArray(blob);
    }

    public restoreMemento(
        _version: string,
        _mementoVersion: string,
        memento: AnnotationsMemento | undefined,
        source: MementoRestoreSource = 'api-call'
    ) {
        // Migrate state saved by older versions: `lineStyle` became a `lineDash` name.
        const migrated = (memento ?? []).map(migrateLineStyle);

        this.annotations = this.validateAnnotations(this.cleanData(migrated)).map((annotation) => {
            const annotationTheme = this.getAnnotationTypeStyles(annotation.type);
            return mergeDefaults(annotation, annotationTheme);
        });

        this.ctx.eventsHub.emit('annotations:restore', { annotations: this.annotations, source });
    }

    public updateData(annotations?: AnnotationsMemento) {
        this.annotations = this.cleanData(annotations ?? []);
    }

    public fireChangedEvent(source: AgAnnotationsEventSource) {
        this.ctx.chartService.callListener({
            type: 'annotations',
            source,
            annotations: deepClone([...this.annotations]),
        });
    }

    public attachNode(node: Node) {
        this.ctx.annotationRoot.append(node);
        return () => {
            node.remove();
            return this;
        };
    }

    public setAnnotationStyles(styles: AgAnnotationsThemeableOptions) {
        this.styles = styles;
    }

    public getAnnotationTypeStyles(
        type: keyof Omit<
            AgAnnotationsThemeableOptions,
            'axesButtons' | 'axisLabel' | 'enabled' | 'optionsToolbar' | 'toolbar' | 'snap'
        >
    ) {
        return this.styles?.[type];
    }

    private validateAnnotations(annotations: AnnotationsMemento) {
        const params = { logger: this.ctx.logger };
        const valid: AnnotationsMemento = [];
        for (const [index, annotation] of annotations.entries()) {
            const { cleared, invalid } = validate(annotation, this.stateDefs, `annotations[${index}]`, params);
            for (const error of invalid) {
                this.ctx.logger.warn(error);
            }
            if (cleared?.type != null) {
                valid.push(cleared as AgAnnotation);
            }
        }
        return valid;
    }

    private cleanData(annotations: AnnotationsMemento) {
        deleteNulls(annotations);
        // Strip text align from annotations as this is fixed by annotation type
        for (const annotation of annotations) {
            if (isObject(annotation) && 'textAlign' in annotation) {
                delete annotation.textAlign;
            }
        }
        return annotations;
    }
}

// `lineStyle` was replaced by `lineDash`, whose stock names stand for the same three styles. An explicit `lineDash`
// took priority over it, so it still does.
const LINE_STYLE_DASH_NAMES = new Map([
    ['solid', 'solid'],
    ['dashed', 'dash'],
    ['dotted', 'dot'],
]);

/** Migrates state saved by an older version. It runs before theme defaults are merged, so they cannot pass for a saved `lineDash`. */
export function migrateLineStyle<T>(annotation: T): T {
    if (!isObject(annotation) || !('lineStyle' in annotation)) return annotation;

    const { lineStyle, ...rest } = annotation as Record<string, unknown>;
    const lineDash = isString(lineStyle) ? LINE_STYLE_DASH_NAMES.get(lineStyle) : undefined;
    return (rest.lineDash == null && lineDash != null ? { ...rest, lineDash } : rest) as T;
}

// A null in restored state unsets the field, so it falls back to its default rather than failing validation.
function deleteNulls<T>(value: T): T {
    if (isArray(value)) {
        for (const item of value) {
            deleteNulls(item);
        }
    } else if (isPlainObject(value)) {
        for (const key of Object.keys(value)) {
            if (value[key] === null) {
                delete value[key];
            } else {
                deleteNulls(value[key]);
            }
        }
    }
    return value;
}
