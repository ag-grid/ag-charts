import {
    type AnnotationDatumBase,
    type StartEndFields,
    createAnnotationDatumBase,
    createStartEndFields,
} from '../annotationDatum';
import type { DataPoint, ValueDataPoint } from '../annotationTypes';

export interface StartEndDatum<P extends DataPoint = DataPoint> extends AnnotationDatumBase, StartEndFields<P> {}

export function createStartEndDatum(): Omit<StartEndDatum<ValueDataPoint>, 'type'> {
    return { ...createAnnotationDatumBase(), ...createStartEndFields() };
}
