import {
    type OptionsDefs,
    type WithoutCrossLineOptions,
    cartesianAxisCrosshairOptions,
    constant,
    numberAxisOptionsDefs,
    ratio,
    required,
} from 'ag-charts-core';

import type { InsetNumberAxisOptions } from './insetNumberAxisTypes';

export const insetNumberAxisOptionsDefs: OptionsDefs<WithoutCrossLineOptions<InsetNumberAxisOptions>> = {
    ...numberAxisOptionsDefs,
    type: constant('inset-number'),
    crosshair: cartesianAxisCrosshairOptions(true),
    lengthRatio: required(ratio),
};
