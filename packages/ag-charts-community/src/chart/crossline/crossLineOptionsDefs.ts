import {
    CARTESIAN_RANGE_CROSS_LINE_DEFAULTS,
    type OptionsDefs,
    type RangeCrossLineDefaults,
    boolean,
    commonCrossLineLabelOptionsDefs,
    crossLineLabelCollisionOptionsDef,
    labelAutoFontSizeOptionsDefs,
    labelFitOptionsDefs,
    number,
    rangeLabelPlacementDef,
} from 'ag-charts-core';
import type { AgCartesianCrossLineLabelOptions } from 'ag-charts-types';

export const cartesianCrossLineLabelOptionsDefs: OptionsDefs<AgCartesianCrossLineLabelOptions> = {
    ...commonCrossLineLabelOptionsDefs,
    // Which values apply depends on the cross line's type and axis, so they are checked when it is laid out.
    placement: rangeLabelPlacementDef,
    rotation: number,
    collision: crossLineLabelCollisionOptionsDef,
    reserveSpace: boolean,
    ...labelFitOptionsDefs,
    ...labelAutoFontSizeOptionsDefs,
};

export const cartesianRangeCrossLineOptions = {
    defs: { padding: number } satisfies OptionsDefs<RangeCrossLineDefaults>,
    defaults: CARTESIAN_RANGE_CROSS_LINE_DEFAULTS,
};
