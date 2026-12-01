import type { AgAnnotationAxisVisibility } from 'ag-charts-types';

/** Whether axis labels and shading are shown, which depends on whether the annotation is selected. */
export function isShown(visible: AgAnnotationAxisVisibility, selected: boolean) {
    return visible === 'always' || (visible === 'selected' && selected);
}
