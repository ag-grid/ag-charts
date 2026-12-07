import { describe } from 'vitest';

import {
    type CartesianTestCase,
    cartesianChartAssertions,
    clickLegendItem,
    compareImageSnapshot,
    deproxy,
    expectWarningsCalls,
    getCrossLineLabelNode,
    getSeriesRect,
    getSeriesSelectionNodes,
    prepareProcessedOptions,
    setupMockCanvas,
    setupMockConsole,
    waitForChartStability,
} from 'ag-charts-community-test';
import { RANGE_LABEL_ANCHORS, Transformable } from 'ag-charts-core';
import type {
    AgCartesianChartOptions,
    AgCartesianCrossLineLabelPlacement,
    AgChartInstance,
    AgChartOptions,
    AgCrossLineLabelCollideWithOptions,
    AgSeriesAreaBackgroundRegion,
    AgSeriesLabelCollideWithOptions,
} from 'ag-charts-types';

import {
    getBackgroundRegionBox,
    getBackgroundRegionLabelBox,
    isBackgroundRegionDrawn,
} from '../../test/featureAccessors';
import { createEnterpriseChart, prepareEnterpriseTestOptions } from '../../test/utils';

const NUMERIC: AgCartesianChartOptions = {
    data: [
        { x: 0, y: 0 },
        { x: 100, y: 100 },
    ],
    series: [{ type: 'scatter', xKey: 'x', yKey: 'y' }],
    axes: { x: { type: 'number', position: 'bottom' }, y: { type: 'number', position: 'left' } },
};

const TIME: AgCartesianChartOptions = {
    data: [
        { x: new Date('2026-01-01'), y: 0 },
        { x: new Date('2026-01-02'), y: 100 },
    ],
    series: [{ type: 'scatter', xKey: 'x', yKey: 'y' }],
    axes: { x: { type: 'time', position: 'bottom' }, y: { type: 'number', position: 'left' } },
};

const UNIT_TIME: AgCartesianChartOptions = {
    data: [
        { x: new Date('2026-01-01'), y: 0 },
        { x: new Date('2026-02-01'), y: 20 },
        { x: new Date('2026-03-01'), y: 40 },
        { x: new Date('2026-04-01'), y: 60 },
        { x: new Date('2026-05-01'), y: 40 },
        { x: new Date('2026-06-01'), y: 100 },
    ],
    series: [{ type: 'scatter', xKey: 'x', yKey: 'y' }],
    axes: {
        x: { type: 'unit-time', position: 'bottom', interval: { step: 'month' } },
        y: { type: 'number', position: 'left' },
    },
};

const ORDINAL_TIME: AgCartesianChartOptions = {
    data: [
        { x: new Date('2026-01-01'), y: 0 },
        { x: new Date('2026-02-01'), y: 20 },
        { x: new Date('2026-03-01'), y: 40 },
        { x: new Date('2026-04-01'), y: 60 },
        { x: new Date('2026-05-01'), y: 40 },
        { x: new Date('2026-06-01'), y: 100 },
    ],
    series: [{ type: 'scatter', xKey: 'x', yKey: 'y' }],
    axes: { x: { type: 'ordinal-time', position: 'bottom' }, y: { type: 'number', position: 'left' } },
};

const CATEGORY: AgCartesianChartOptions = {
    data: [
        { x: 'one', y: 20 },
        { x: 'two', y: 40 },
        { x: 'three', y: 60 },
        { x: 'four', y: 40 },
        { x: 'five', y: 100 },
    ],
    series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
    axes: { x: { type: 'category', position: 'bottom' }, y: { type: 'number', position: 'left' } },
};

const NO_RANGES_NUMERIC = {
    ...NUMERIC,
    seriesArea: {
        backgroundRegions: [
            {
                fill: 'lightsalmon',
                fillOpacity: 0.8,
            },
        ],
    },
};

const XRANGE_NUMERIC = {
    ...NUMERIC,
    seriesArea: {
        backgroundRegions: [
            {
                fill: 'lightsalmon',
                fillOpacity: 0.8,
                xRange: { start: 20, end: 80 },
            },
        ],
    },
};

const YRANGE_NUMERIC = {
    ...NUMERIC,
    seriesArea: {
        backgroundRegions: [
            {
                fill: 'lightsalmon',
                fillOpacity: 0.8,
                yRange: { start: 20, end: 80 },
            },
        ],
    },
};

const BOTH_RANGES_START_NUMERIC = {
    ...NUMERIC,
    seriesArea: {
        backgroundRegions: [
            {
                fill: 'lightsalmon',
                fillOpacity: 0.8,
                xRange: { start: 20 },
                yRange: { start: 20 },
            },
        ],
    },
};

const BOTH_RANGES_END_NUMERIC = {
    ...NUMERIC,
    seriesArea: {
        backgroundRegions: [
            {
                fill: 'lightsalmon',
                fillOpacity: 0.8,
                xRange: { end: 80 },
                yRange: { end: 80 },
            },
        ],
    },
};

const BOTH_RANGES_NUMERIC = {
    ...NUMERIC,
    seriesArea: {
        backgroundRegions: [
            {
                fill: 'lightsalmon',
                fillOpacity: 0.8,
                xRange: { start: 20, end: 80 },
                yRange: { start: 20, end: 80 },
            },
        ],
    },
};

const OVERLAPPING_RANGES_NUMERIC = {
    ...NUMERIC,
    seriesArea: {
        backgroundRegions: [
            {
                fill: 'lightsalmon',
                fillOpacity: 0.8,
                xRange: { start: 20, end: 60 },
                yRange: { start: 20, end: 60 },
            },
            {
                fill: 'thistle',
                fillOpacity: 0.8,
                xRange: { start: 40, end: 80 },
                yRange: { start: 40, end: 80 },
            },
        ],
    },
};

const SECONDARY_AXIS_NUMERIC: AgCartesianChartOptions = {
    series: [
        {
            type: 'scatter',
            legendItemName: 'one',
            xKey: 'x',
            yKey: 'y',
            data: [
                { x: 0, y: 0 },
                { x: 100, y: 100 },
            ],
        },
        {
            type: 'scatter',
            legendItemName: 'two',
            xKey: 'x',
            yKey: 'y',
            xKeyAxis: 'xSecondary',
            data: [
                { x: 0, y: 0 },
                { x: 100, y: 100 },
            ],
        },
    ],
    axes: {
        x: { type: 'number', position: 'bottom' },
        y: { type: 'number', position: 'left' },
        xSecondary: { type: 'number', position: 'top' },
    },
    seriesArea: {
        backgroundRegions: [
            {
                fill: 'lightsalmon',
                fillOpacity: 0.8,
                xRange: { axis: 'xSecondary', start: 20, end: 60 },
                yRange: { start: 20, end: 60 },
            },
            {
                fill: 'thistle',
                fillOpacity: 0.8,
                xRange: { start: 40, end: 80 },
                yRange: { start: 40, end: 80 },
            },
        ],
    },
};

const BOTH_RANGES_TIME = {
    ...TIME,
    seriesArea: {
        backgroundRegions: [
            {
                fill: 'lightsalmon',
                fillOpacity: 0.8,
                xRange: {
                    start: new Date('2026-01-01 06:00:00'),
                    end: new Date('2026-01-01 18:00:00'),
                },
                yRange: { start: 20, end: 80 },
            },
        ],
    },
};

const BOTH_RANGES_UNIT_TIME = {
    ...UNIT_TIME,
    seriesArea: {
        backgroundRegions: [
            {
                fill: 'lightsalmon',
                fillOpacity: 0.8,
                xRange: {
                    start: new Date('2026-02-01'),
                    end: new Date('2026-04-01'),
                },
                yRange: { start: 20, end: 80 },
            },
        ],
    },
};

const BOTH_RANGES_ORDINAL_TIME = {
    ...ORDINAL_TIME,
    seriesArea: {
        backgroundRegions: [
            {
                fill: 'lightsalmon',
                fillOpacity: 0.8,
                xRange: {
                    start: new Date('2026-02-01'),
                    end: new Date('2026-04-01'),
                },
                yRange: { start: 20, end: 80 },
            },
        ],
    },
};

const BOTH_RANGES_CATEGORY = {
    ...CATEGORY,
    seriesArea: {
        backgroundRegions: [
            {
                fill: 'lightsalmon',
                fillOpacity: 0.8,
                xRange: { start: 'two', end: 'four' },
                yRange: { start: 20, end: 80 },
            },
        ],
    },
};

const STYLED = {
    ...NUMERIC,
    seriesArea: {
        backgroundRegions: [
            {
                fill: { type: 'gradient' as const, colorStops: [{ color: 'orangered' }, { color: 'lightsalmon' }] },
                fillOpacity: 0.8,
                stroke: 'crimson',
                strokeOpacity: 0.8,
                strokeWidth: 8,
                label: {
                    border: {
                        stroke: 'indigo',
                        strokeOpacity: 0.8,
                        strokeWidth: 4,
                    },
                    color: 'indigo',
                    cornerRadius: 8,
                    fill: { type: 'gradient' as const, colorStops: [{ color: 'mediumpurple' }, { color: 'thistle' }] },
                    fontSize: 14,
                    fontWeight: 'bold' as const,
                    padding: { top: 12, right: 20, bottom: 12, left: 20 },
                    placement: 'inside' as const,
                    text: 'Styled Region',
                },
                xRange: { start: 20, end: 80 },
                yRange: { start: 20, end: 80 },
            },
        ],
    },
};

const THEMED: AgCartesianChartOptions = {
    ...NUMERIC,
    seriesArea: {
        backgroundRegions: [
            {
                xRange: { start: 20, end: 80 },
                yRange: { start: 20, end: 80 },
                label: {
                    text: 'Themed Region',
                },
            },
        ],
    },
    theme: {
        overrides: {
            scatter: {
                seriesArea: {
                    backgroundRegions: {
                        fill: {
                            type: 'gradient' as const,
                            colorStops: [{ color: 'orangered' }, { color: 'lightsalmon' }],
                        },
                        fillOpacity: 0.8,
                        stroke: 'crimson',
                        strokeOpacity: 0.8,
                        strokeWidth: 8,
                        label: {
                            border: {
                                enabled: true,
                                stroke: 'indigo',
                                strokeOpacity: 0.8,
                                strokeWidth: 4,
                            },
                            color: 'indigo',
                            cornerRadius: 8,
                            fill: {
                                type: 'gradient' as const,
                                colorStops: [{ color: 'mediumpurple' }, { color: 'thistle' }],
                            },
                            fontSize: 14,
                            fontWeight: 'bold' as const,
                            padding: { top: 4, right: 40, bottom: 4, left: 8 },
                            placement: 'inside' as const,
                        },
                    },
                },
            },
        },
    },
};

const assertions = cartesianChartAssertions({ seriesTypes: ['scatter'], axisTypes: { x: 'number', y: 'number' } });

const EXAMPLES: Record<string, CartesianTestCase> = {
    NO_RANGES_NUMERIC: { options: NO_RANGES_NUMERIC, assertions },
    XRANGE_NUMERIC: { options: XRANGE_NUMERIC, assertions },
    YRANGE_NUMERIC: { options: YRANGE_NUMERIC, assertions },
    BOTH_RANGES_START_NUMERIC: { options: BOTH_RANGES_START_NUMERIC, assertions },
    BOTH_RANGES_END_NUMERIC: { options: BOTH_RANGES_END_NUMERIC, assertions },
    BOTH_RANGES_NUMERIC: { options: BOTH_RANGES_NUMERIC, assertions },
    OVERLAPPING_RANGES_NUMERIC: { options: OVERLAPPING_RANGES_NUMERIC, assertions },
    SECONDARY_AXIS_NUMERIC: {
        options: SECONDARY_AXIS_NUMERIC,
        assertions: cartesianChartAssertions({
            seriesTypes: ['scatter', 'scatter'],
            axisTypes: { x: 'number', y: 'number', __AXIS_ID_2: 'number' },
        }),
    },
    BOTH_RANGES_TIME: {
        options: BOTH_RANGES_TIME,
        assertions: cartesianChartAssertions({ seriesTypes: ['scatter'], axisTypes: { x: 'time', y: 'number' } }),
    },
    BOTH_RANGES_UNIT_TIME: {
        options: BOTH_RANGES_UNIT_TIME,
        assertions: cartesianChartAssertions({ seriesTypes: ['scatter'], axisTypes: { x: 'unit-time', y: 'number' } }),
    },
    BOTH_RANGES_ORDINAL_TIME: {
        options: BOTH_RANGES_ORDINAL_TIME,
        assertions: cartesianChartAssertions({
            seriesTypes: ['scatter'],
            axisTypes: { x: 'ordinal-time', y: 'number' },
        }),
    },
    BOTH_RANGES_CATEGORY: {
        options: BOTH_RANGES_CATEGORY,
        assertions: cartesianChartAssertions({ seriesTypes: ['bar'], axisTypes: { x: 'category', y: 'number' } }),
    },
    STYLED: { options: STYLED, assertions },
    THEMED: { options: THEMED, assertions },

    SERIES_AREA_PADDING_AND_BORDER: {
        options: {
            ...BOTH_RANGES_NUMERIC,
            seriesArea: {
                ...BOTH_RANGES_NUMERIC.seriesArea,
                padding: { top: 20, right: 20, bottom: 20, left: 20 },
                border: { enabled: true, strokeWidth: 4 },
            },
        },
        assertions,
    },

    INVALID_TYPE_VALUE: {
        options: {
            ...NUMERIC,
            seriesArea: {
                backgroundRegions: [
                    { fill: 'lightsalmon', fillOpacity: 0.8, xRange: { start: 'not-a-number', end: 80 } },
                ],
            },
        },
        assertions,
        warnings: [
            ['AG Charts - `seriesArea.backgroundRegions[0].xRange` does not match the axis type or domain, ignoring.'],
        ],
    },

    MISSING_CATEGORY_VALUE: {
        options: {
            ...CATEGORY,
            seriesArea: {
                backgroundRegions: [{ fill: 'lightsalmon', fillOpacity: 0.8, xRange: { start: 'two', end: 'nope' } }],
            },
        },
        assertions: cartesianChartAssertions({ seriesTypes: ['bar'], axisTypes: { x: 'category', y: 'number' } }),
        warnings: [
            ['AG Charts - `seriesArea.backgroundRegions[0].xRange` does not match the axis type or domain, ignoring.'],
        ],
    },

    UNKNOWN_AXIS_KEY: {
        options: {
            ...NUMERIC,
            seriesArea: {
                backgroundRegions: [
                    { fill: 'lightsalmon', fillOpacity: 0.8, yRange: { axis: 'nope', start: 20, end: 80 } },
                ],
            },
        },
        assertions,
        warnings: [
            [
                'AG Charts - No axis found matching `seriesArea.backgroundRegions[].yRange.axis` of `nope`, using the primary axis.',
            ],
        ],
    },

    ZERO_EXTENT: {
        options: {
            ...NUMERIC,
            seriesArea: {
                backgroundRegions: [{ fill: 'lightsalmon', fillOpacity: 0.8, xRange: { start: 50, end: 50 } }],
            },
        },
        assertions,
        warnings: [
            [
                'AG Charts - `seriesArea.backgroundRegions[0]` region has no width or height, ignoring. Check that `start` and `end` differ.',
            ],
        ],
    },

    LABEL_OUTSIDE_AT_PLOT_EDGE: {
        options: {
            ...NUMERIC,
            seriesArea: {
                backgroundRegions: [
                    {
                        fill: 'lightsalmon',
                        fillOpacity: 0.8,
                        label: { placement: 'top', text: 'outside', fontSize: 20 },
                    },
                ],
            },
        },
        assertions,
    },

    ZOOMED_LABEL_STICKY: {
        options: {
            ...NUMERIC,
            zoom: { enabled: true, axes: 'xy' },
            initialState: { zoom: { ratioX: { start: 0.4, end: 0.6 }, ratioY: { start: 0.4, end: 0.6 } } },
            seriesArea: {
                backgroundRegions: [
                    {
                        fill: 'lightsalmon',
                        fillOpacity: 0.8,
                        xRange: { start: 20, end: 80 },
                        yRange: { start: 20, end: 80 },
                        label: { placement: 'top', text: 'sticky', fontSize: 20 },
                    },
                ],
            },
        },
        assertions,
    },

    ZOOMED_LABEL_OUT_OF_VIEW: {
        options: {
            ...NUMERIC,
            zoom: { enabled: true, axes: 'xy' },
            initialState: { zoom: { ratioX: { start: 0.4, end: 0.6 }, ratioY: { start: 0.4, end: 0.6 } } },
            seriesArea: {
                backgroundRegions: [
                    {
                        fill: 'lightsalmon',
                        fillOpacity: 0.8,
                        xRange: { start: 0, end: 10 },
                        yRange: { start: 0, end: 10 },
                        label: { placement: 'top', text: 'hidden', fontSize: 20 },
                    },
                ],
            },
        },
        assertions,
    },

    PANNED_SIDE_LABEL_SLIVER: {
        options: {
            ...NUMERIC,
            zoom: { enabled: true, axes: 'x' },
            initialState: { zoom: { ratioX: { start: 0.58, end: 0.78 } } },
            seriesArea: {
                backgroundRegions: [
                    {
                        fill: 'lightsalmon',
                        fillOpacity: 0.8,
                        xRange: { start: 40, end: 60 },
                        yRange: { start: 20, end: 80 },
                        label: { placement: 'top', text: 'A region label that is too long', fontSize: 16 },
                    },
                    {
                        fill: 'lightblue',
                        fillOpacity: 0.8,
                        xRange: { start: 60, end: 80 },
                        yRange: { start: 20, end: 70 },
                        label: { placement: 'top', text: 'Neighbour', fontSize: 16 },
                    },
                ],
            },
        },
        assertions,
    },

    LABEL_OFFSET_INSIDE: {
        options: {
            ...NUMERIC,
            seriesArea: {
                backgroundRegions: [
                    {
                        fill: 'lightsalmon',
                        fillOpacity: 0.8,
                        xRange: { start: 20, end: 80 },
                        yRange: { start: 20, end: 80 },
                        label: {
                            placement: 'inside-top-left',
                            text: 'offset',
                            fontSize: 20,
                            xOffset: 30,
                            yOffset: 60,
                        },
                    },
                ],
            },
        },
        assertions,
    },

    LABEL_OFFSET_NEGATIVE: {
        options: {
            ...NUMERIC,
            seriesArea: {
                backgroundRegions: [
                    {
                        fill: 'lightsalmon',
                        fillOpacity: 0.8,
                        xRange: { start: 20, end: 80 },
                        yRange: { start: 20, end: 80 },
                        label: {
                            placement: 'inside-bottom-right',
                            text: 'offset',
                            fontSize: 20,
                            xOffset: -30,
                            yOffset: -60,
                        },
                    },
                ],
            },
        },
        assertions,
    },

    LABEL_OFFSET_AT_SERIES_AREA_EDGE: {
        options: {
            ...NUMERIC,
            seriesArea: {
                backgroundRegions: [
                    {
                        fill: 'lightsalmon',
                        fillOpacity: 0.8,
                        label: { placement: 'top', text: 'outside', fontSize: 20, xOffset: 40, yOffset: 20 },
                    },
                ],
            },
        },
        assertions,
    },
};

const labelPositions = [
    'top',
    'left',
    'right',
    'bottom',
    'left-top',
    'right-top',
    'left-bottom',
    'right-bottom',
    'inside',
    'inside-left',
    'inside-right',
    'inside-top',
    'inside-bottom',
    'inside-top-left',
    'inside-bottom-left',
    'inside-top-right',
    'inside-bottom-right',
    'top-left',
    'top-right',
    'bottom-left',
    'bottom-right',
] as const;

const LONG_LABEL = 'A region label that is too long';
/** The theme's gap between an unboxed label and the edge it is placed against. */
const UNBOXED_SPACING = 5;

type FitRegionOptions = Pick<AgSeriesAreaBackgroundRegion, 'xRange' | 'yRange' | 'padding' | 'stroke' | 'strokeWidth'>;

function fitLabelOptions(
    label: NonNullable<AgSeriesAreaBackgroundRegion['label']>,
    region?: FitRegionOptions
): AgCartesianChartOptions {
    return {
        ...NUMERIC,
        seriesArea: {
            backgroundRegions: [
                {
                    fill: 'lightsalmon',
                    fillOpacity: 0.8,
                    xRange: { start: 20, end: 80 },
                    yRange: { start: 20, end: 80 },
                    ...region,
                    label: { text: LONG_LABEL, fontSize: 20, placement: 'inside-top', ...label },
                },
            ],
        },
    };
}

function fitRegion(
    x: number,
    y: number,
    label: NonNullable<AgSeriesAreaBackgroundRegion['label']>
): AgSeriesAreaBackgroundRegion {
    return {
        fill: 'lightsalmon',
        fillOpacity: 0.8,
        xRange: { start: x, end: x + 30 },
        yRange: { start: y, end: y + 45 },
        label: { text: LONG_LABEL, fontSize: 16, placement: 'inside-top', ...label },
    };
}

EXAMPLES.LABEL_FIT_MODES = {
    options: {
        ...NUMERIC,
        seriesArea: {
            backgroundRegions: [
                fitRegion(0, 55, {}),
                fitRegion(35, 55, { wrapping: 'never', truncate: true }),
                fitRegion(70, 55, { maxWidth: 180, wrapping: 'never', minimumFontSize: 8 }),
                fitRegion(0, 0, { maxHeight: 20, minimumFontSize: 12 }),
                fitRegion(35, 0, { placement: 'inside-left', rotation: 270 }),
                fitRegion(70, 0, { fill: 'white', border: { enabled: true, stroke: 'black' } }),
            ],
        },
        theme: { overrides: { scatter: { seriesArea: { backgroundRegions: { label: { maxWidth: 120 } } } } } },
    },
    assertions,
};

const narrowRegion = (x: number, y: number, label: NonNullable<AgSeriesAreaBackgroundRegion['label']>) => ({
    ...fitRegion(x, y, label),
    xRange: { start: x, end: x + 15 },
});

EXAMPLES.LABEL_REGION_BOUNDS = {
    options: {
        ...NUMERIC,
        seriesArea: {
            backgroundRegions: [
                narrowRegion(5, 55, {}),
                narrowRegion(40, 55, { placement: 'bottom' }),
                narrowRegion(75, 55, { placement: 'inside-left', rotation: 270, fontSize: 20 }),
                narrowRegion(5, 0, { maxWidth: 200 }),
                narrowRegion(40, 0, { placement: 'inside', xOffset: 4 }),
                narrowRegion(75, 0, { fill: 'white', border: { enabled: true, stroke: 'black' } }),
            ],
        },
    },
    assertions,
};

const strokedRegion = { stroke: 'black', strokeWidth: 6 };

EXAMPLES.LABEL_PADDING = {
    options: {
        ...NUMERIC,
        seriesArea: {
            backgroundRegions: [
                { ...fitRegion(0, 55, { placement: 'inside' }), padding: 0 },
                fitRegion(35, 55, { placement: 'inside' }),
                { ...fitRegion(70, 55, { placement: 'inside' }), padding: 12 },
                { ...fitRegion(0, 0, { placement: 'inside-top-left', spacing: 0 }), ...strokedRegion },
                { ...fitRegion(35, 0, { placement: 'inside-top-left', spacing: 0 }), ...strokedRegion, padding: -4 },
                fitRegion(70, 0, { placement: 'inside-bottom-right', spacing: 12, fill: 'white' }),
            ],
        },
    },
    assertions,
};

const FIT_POSITIONS = [
    'top-left',
    'right',
    'left-bottom',
    'bottom',
    'inside',
    'inside-top-left',
    'inside-bottom-right',
] as const;

EXAMPLES.LABEL_FIT_POSITIONS = {
    options: {
        ...NUMERIC,
        seriesArea: {
            backgroundRegions: FIT_POSITIONS.map((position, index) => ({
                fill: 'lightsalmon',
                fillOpacity: index === 0 ? 0.8 : 0,
                xRange: { start: 30, end: 70 },
                yRange: { start: 30, end: 70 },
                label: { text: 'Wrapped region label', fontSize: 12, maxWidth: 70, placement: position },
            })),
        },
    },
    assertions,
};

for (const position of labelPositions) {
    EXAMPLES[`LABEL_${position}`] = {
        options: {
            ...NUMERIC,
            seriesArea: {
                backgroundRegions: [
                    {
                        fill: 'lightsalmon',
                        fillOpacity: 0.8,
                        xRange: { start: 20, end: 80 },
                        yRange: { start: 20, end: 80 },
                        label: {
                            placement: position,
                            text: position,
                            fontSize: 20,
                        },
                    },
                ],
            },
        },
        assertions,
    };
}

describe('Background Regions', () => {
    setupMockConsole();
    let chart: AgChartInstance;

    afterEach(async () => {
        if (chart != null) {
            await waitForChartStability(chart);
            chart.destroy();
            (chart as unknown) = undefined;
        }
    });

    const ctx = setupMockCanvas();

    const compare = async () => {
        await compareImageSnapshot(chart, ctx);
    };

    it.each(Object.entries(EXAMPLES))(
        'for %s it should create chart instance as expected',
        async (_exampleName, example) => {
            chart = await createEnterpriseChart(example.options);
            await example.assertions(chart);

            expectWarningsCalls().toEqual(example.warnings ?? []);
        }
    );

    it.each(Object.entries(EXAMPLES))(
        'for %s it should render to canvas as expected',
        async (_exampleName, example) => {
            chart = await createEnterpriseChart(example.options);
            await compare();

            if (example.extraScreenshotActions) {
                await example.extraScreenshotActions(chart);
                await compare();
            }

            expectWarningsCalls().toEqual(example.warnings ?? []);
        }
    );
});

describe('Background Regions removal', () => {
    setupMockConsole();
    setupMockCanvas();

    let chart: AgChartInstance;

    afterEach(async () => {
        if (chart != null) {
            await waitForChartStability(chart);
            chart.destroy();
            (chart as unknown) = undefined;
        }
    });

    it('removes the regions when a full update omits backgroundRegions', async () => {
        const options: AgCartesianChartOptions = {
            ...NUMERIC,
            seriesArea: { backgroundRegions: [{ fill: 'lightsalmon', xRange: { start: 20, end: 80 } }] },
        };

        chart = await createEnterpriseChart(options);

        const regions = deproxy(chart).modulesManager.getModule<any>('background-regions');
        expect(regions.regions).toHaveLength(1);

        await chart.update(prepareEnterpriseTestOptions({ ...options, seriesArea: { clip: true } }));
        await waitForChartStability(chart);

        expect(regions.regions).toHaveLength(0);
        expectWarningsCalls().toEqual([]);
    });
});

describe('Background Regions on axes with hidden series', () => {
    setupMockConsole();
    setupMockCanvas();

    let chart: AgChartInstance;

    afterEach(async () => {
        if (chart != null) {
            await waitForChartStability(chart);
            chart.destroy();
            (chart as unknown) = undefined;
        }
    });

    const MULTIPLE_AXES: AgCartesianChartOptions = {
        data: [
            { date: new Date(2025, 0, 1), rainfall: 40, capacity: 50 },
            { date: new Date(2025, 1, 1), rainfall: 80, capacity: 55 },
            { date: new Date(2025, 2, 1), rainfall: 120, capacity: 60 },
            { date: new Date(2025, 3, 1), rainfall: 160, capacity: 65 },
            { date: new Date(2025, 4, 1), rainfall: 100, capacity: 70 },
        ],
        legend: { enabled: true },
        seriesArea: {
            backgroundRegions: [
                {
                    fill: 'lightsalmon',
                    xRange: { start: new Date(2025, 0, 1), end: new Date(2025, 3, 1) },
                    yRange: { axis: 'rainfall', start: 100 },
                },
            ],
        },
        series: [
            { type: 'bar', xKey: 'date', yKey: 'rainfall', yName: 'Rainfall', yKeyAxis: 'rainfall' },
            { type: 'line', xKey: 'date', yKey: 'capacity', yName: 'Capacity', yKeyAxis: 'capacity' },
        ],
        axes: {
            x: { type: 'unit-time' },
            capacity: { type: 'number', position: 'left' },
            rainfall: { type: 'number', position: 'right' },
        },
    };

    const toggle = async (index: number) => {
        await clickLegendItem(chart, index);
        await waitForChartStability(chart);
    };

    it('hides the region without a warning while the only series on its axis is hidden', async () => {
        chart = await createEnterpriseChart(MULTIPLE_AXES);
        expect(isBackgroundRegionDrawn(chart)).toBe(true);

        await toggle(0);
        expect(isBackgroundRegionDrawn(chart)).toBe(false);

        await toggle(0);
        expect(isBackgroundRegionDrawn(chart)).toBe(true);
        expectWarningsCalls().toEqual([]);
    });

    it('draws the region while another series keeps the shared axis populated', async () => {
        chart = await createEnterpriseChart(MULTIPLE_AXES);

        await toggle(1);
        expect(isBackgroundRegionDrawn(chart)).toBe(true);
        expectWarningsCalls().toEqual([]);
    });

    it('hides the region without a warning while every series is hidden', async () => {
        chart = await createEnterpriseChart(MULTIPLE_AXES);

        await toggle(0);
        await toggle(1);
        expect(isBackgroundRegionDrawn(chart)).toBe(false);
        expectWarningsCalls().toEqual([]);
    });

    it('still warns about a bound the axis cannot resolve while it has visible series', async () => {
        chart = await createEnterpriseChart({
            ...MULTIPLE_AXES,
            seriesArea: { backgroundRegions: [{ fill: 'lightsalmon', yRange: { axis: 'rainfall', start: 'nope' } }] },
        });

        expect(isBackgroundRegionDrawn(chart)).toBe(false);
        expectWarningsCalls().toEqual([
            ['AG Charts - `seriesArea.backgroundRegions[0].yRange` does not match the axis type or domain, ignoring.'],
        ]);
    });
});

describe('Background Region label fitting', () => {
    setupMockConsole();
    setupMockCanvas();

    let chart: AgChartInstance;

    afterEach(async () => {
        if (chart != null) {
            await waitForChartStability(chart);
            chart.destroy();
            (chart as unknown) = undefined;
        }
    });

    async function renderLabel(
        label: NonNullable<AgSeriesAreaBackgroundRegion['label']>,
        {
            theme,
            region,
            zoom,
        }: {
            theme?: AgCartesianChartOptions['theme'];
            region?: FitRegionOptions;
            zoom?: { start: number; end: number };
        } = {}
    ) {
        chart?.destroy();
        const options: AgCartesianChartOptions = { ...fitLabelOptions(label, region), theme };
        if (zoom) {
            options.zoom = { enabled: true, axes: 'xy' };
            options.initialState = { zoom: { ratioX: zoom, ratioY: zoom } };
        }

        chart = await createEnterpriseChart(options);
        expectWarningsCalls().toEqual([]);

        const regions = deproxy(chart).modulesManager.getModule<any>('background-regions');
        const { labelNode } = regions.regions[0].instance;
        return {
            text: labelNode.text as string,
            fontSize: labelNode.fontSize as number,
            width: labelNode.getBBox().width as number,
            box: getBackgroundRegionLabelBox(chart)!,
            regionBox: getBackgroundRegionBox(chart),
        };
    }

    it('renders a label that fits its region unchanged', async () => {
        expect(await renderLabel({})).toMatchObject({ text: LONG_LABEL, fontSize: 20 });
    });

    it('wraps onto multiple lines within maxWidth', async () => {
        const { text, fontSize, width } = await renderLabel({ maxWidth: 120, truncate: false });
        expect(text.split('\n').length).toBeGreaterThan(1);
        expect(text.replaceAll('\n', ' ')).toBe(LONG_LABEL);
        expect(fontSize).toBe(20);
        expect(width).toBeLessThanOrEqual(120);
    });

    it('truncates with an ellipsis', async () => {
        const { text, width } = await renderLabel({ maxWidth: 120, wrapping: 'never', truncate: true });
        expect(text).not.toContain('\n');
        expect(text.endsWith('…')).toBe(true);
        expect(width).toBeLessThanOrEqual(120);
    });

    it('shrinks towards minimumFontSize before truncating', async () => {
        const { text, fontSize, width } = await renderLabel({ maxWidth: 200, wrapping: 'never', minimumFontSize: 8 });
        expect(text).toBe(LONG_LABEL);
        expect(fontSize).toBeLessThan(20);
        expect(fontSize).toBeGreaterThanOrEqual(8);
        expect(width).toBeLessThanOrEqual(200);
    });

    it('truncates at minimumFontSize when the label still does not fit', async () => {
        const { text, fontSize, width } = await renderLabel({ maxWidth: 60, wrapping: 'never', minimumFontSize: 12 });
        expect(text.endsWith('…')).toBe(true);
        expect(fontSize).toBe(12);
        expect(width).toBeLessThanOrEqual(60);
    });

    it('fits a label bounded through a theme override', async () => {
        const theme = { overrides: { scatter: { seriesArea: { backgroundRegions: { label: { maxWidth: 120 } } } } } };
        const { text, width } = await renderLabel({}, { theme });
        expect(text.split('\n').length).toBeGreaterThan(1);
        expect(width).toBeLessThanOrEqual(120);
    });

    it('bounds a rotated label along its own text direction', async () => {
        const { text } = await renderLabel({ maxWidth: 120, truncate: false, placement: 'inside-left', rotation: 270 });
        expect(text.split('\n').length).toBeGreaterThan(1);
        expect(text.replaceAll('\n', ' ')).toBe(LONG_LABEL);
    });

    const NARROW = { xRange: { start: 45, end: 55 }, yRange: { start: 20, end: 80 } };
    const SMALL = { xRange: { start: 45, end: 55 }, yRange: { start: 42, end: 58 } };
    const MEDIUM = { xRange: { start: 40, end: 60 }, yRange: { start: 20, end: 80 } };
    const SHORT = { xRange: { start: 20, end: 80 }, yRange: { start: 46, end: 54 } };

    it('wraps a label onto lines and truncates it to the region by default', async () => {
        const { text, box, regionBox: region } = await renderLabel({}, { region: SMALL });

        expect(text.split('\n').length).toBeGreaterThan(1);
        expect(text.endsWith('…')).toBe(true);
        expect(box.width).toBeLessThanOrEqual(region.width);
        expect(box.height).toBeLessThanOrEqual(region.height);
    });

    it.each(['inside', 'inside-top-left', 'inside-right', 'inside-bottom'] as const)(
        'holds an inside label at %s within the region',
        async (position) => {
            const { box, regionBox: region } = await renderLabel({ placement: position }, { region: SMALL });

            const epsilon = 1e-6;
            expect(box.x).toBeGreaterThanOrEqual(region.x - epsilon);
            expect(box.y).toBeGreaterThanOrEqual(region.y - epsilon);
            expect(box.x + box.width).toBeLessThanOrEqual(region.x + region.width + epsilon);
            expect(box.y + box.height).toBeLessThanOrEqual(region.y + region.height + epsilon);
        }
    );

    it.each(['top', 'bottom', 'top-left', 'top-right', 'bottom-left', 'bottom-right'] as const)(
        'bounds a label at %s by the region width only',
        async (position) => {
            const { text, box, regionBox: region } = await renderLabel({ placement: position }, { region: SMALL });

            expect(text.replaceAll('\n', ' ')).toBe(LONG_LABEL);
            expect(box.width).toBeLessThanOrEqual(region.width);
            expect(box.height).toBeGreaterThan(region.height);
        }
    );

    it.each(['left', 'right', 'left-top', 'left-bottom', 'right-top', 'right-bottom'] as const)(
        'bounds a label at %s by the region height only',
        async (position) => {
            const unrotated = await renderLabel({ placement: position }, { region: SMALL });
            expect(unrotated.text).toBe(LONG_LABEL);
            expect(unrotated.box.width).toBeGreaterThan(unrotated.regionBox.width);

            const rotated = await renderLabel({ placement: position, rotation: 270 }, { region: SHORT });
            expect(rotated.text).not.toBe(LONG_LABEL);
            expect(rotated.box.height).toBeLessThanOrEqual(rotated.regionBox.height);
        }
    );

    it('bounds a rotated inside label along its turned footprint', async () => {
        const {
            text,
            box,
            regionBox: region,
        } = await renderLabel({ placement: 'inside', rotation: 45 }, { region: NARROW });

        expect(text).not.toBe(LONG_LABEL);
        expect(box.width).toBeLessThanOrEqual(region.width);
    });

    it('anchors a rotated label by its turned footprint', async () => {
        const { box, regionBox: region } = await renderLabel(
            { placement: 'inside-left', rotation: 270 },
            { region: MEDIUM }
        );

        expect(box.x).toBeCloseTo(region.x + UNBOXED_SPACING, 0);
        expect(box.x + box.width).toBeLessThan(region.x + region.width);
    });

    it('replaces the region width with a larger maxWidth', async () => {
        const { text, box, regionBox: region } = await renderLabel({ maxWidth: 1000 }, { region: NARROW });

        expect(text).toBe(LONG_LABEL);
        expect(box.width).toBeGreaterThan(region.width);
    });

    it('replaces the region height with a larger maxHeight', async () => {
        const bounded = await renderLabel({}, { region: SMALL });
        const { text, box, regionBox: region } = await renderLabel({ maxHeight: 1000 }, { region: SMALL });

        expect(text.split('\n').length).toBeGreaterThan(bounded.text.split('\n').length);
        expect(box.height).toBeGreaterThan(region.height);
    });

    it('frees the width bound for a label with an xOffset', async () => {
        const { text, box, regionBox: region } = await renderLabel({ xOffset: 1 }, { region: NARROW });

        expect(text).toBe(LONG_LABEL);
        expect(box.width).toBeGreaterThan(region.width);
    });

    it('frees the height bound for a label with a yOffset', async () => {
        const { text, box, regionBox: region } = await renderLabel({ yOffset: 1 }, { region: SMALL });

        expect(text.replaceAll('\n', ' ')).toBe(LONG_LABEL);
        expect(box.height).toBeGreaterThan(region.height);
    });

    it('reduces the bound by the spacing along the direction the label grows', async () => {
        const label: NonNullable<AgSeriesAreaBackgroundRegion['label']> = {
            placement: 'inside-top-left',
            wrapping: 'never',
            spacing: 20,
        };
        const { box, regionBox: region } = await renderLabel(label, { region: NARROW });

        expect(box.x).toBeGreaterThanOrEqual(region.x + 20);
        expect(box.x + box.width).toBeLessThanOrEqual(region.x + region.width);
    });

    describe('padding', () => {
        it('holds an inside label `padding` clear of every edge of the region', async () => {
            const padding = 10;
            const { box, regionBox: region } = await renderLabel(
                { placement: 'inside' },
                { region: { ...SMALL, padding } }
            );

            expect(box.x).toBeGreaterThanOrEqual(region.x + padding - 0.5);
            expect(box.y).toBeGreaterThanOrEqual(region.y + padding - 0.5);
            expect(box.x + box.width).toBeLessThanOrEqual(region.x + region.width - padding + 0.5);
            expect(box.y + box.height).toBeLessThanOrEqual(region.y + region.height - padding + 0.5);
        });

        it.each([
            ['padding', 12, 4],
            ['spacing', 4, 12],
        ])('keeps the larger %s from the edges an inside label is anchored to', async (_, padding, spacing) => {
            const { box, regionBox: region } = await renderLabel(
                { placement: 'inside-top-left', spacing },
                { region: { ...NARROW, padding } }
            );

            expect(box.x - region.x).toBeCloseTo(12, 0);
            expect(box.y - region.y).toBeCloseTo(12, 0);
        });

        it('holds an inside label clear of the region stroke', async () => {
            const { box, regionBox: region } = await renderLabel(
                { placement: 'inside-top-left', spacing: 0 },
                { region: { ...NARROW, padding: 2, stroke: 'black', strokeWidth: 8 } }
            );

            expect(box.x - region.x).toBeCloseTo(8, 0);
            expect(box.y - region.y).toBeCloseTo(8, 0);
        });

        it('does not move a label placed outside the region', async () => {
            const { box, regionBox: region } = await renderLabel(
                { placement: 'top', spacing: 0 },
                { region: { ...MEDIUM, padding: 40 } }
            );

            expect(box.y + box.height).toBeCloseTo(region.y, 0);
        });
    });

    it('rewraps an inside label to the visible region under zoom', async () => {
        const unzoomed = await renderLabel({ placement: 'inside' }, { region: NARROW });
        const zoomed = await renderLabel({ placement: 'inside' }, { region: NARROW, zoom: { start: 0.4, end: 0.6 } });

        expect(zoomed.text.split('\n').length).toBeLessThan(unzoomed.text.split('\n').length);
    });

    it('keeps a side label at its zoomed-out bound under zoom', async () => {
        const unzoomed = await renderLabel({ placement: 'top' }, { region: MEDIUM });
        const zoomed = await renderLabel({ placement: 'top' }, { region: MEDIUM, zoom: { start: 0.4, end: 0.6 } });

        expect(unzoomed.text).not.toBe(LONG_LABEL);
        expect(zoomed.text).toBe(unzoomed.text);
    });

    it.each([
        ['inside-left', 0],
        ['inside-top', 0],
        ['inside-bottom-right', 0],
        ['inside-left', 90],
    ] as const)(
        'holds a boxed label with asymmetric padding at %s rotated %d within the region',
        async (position, rotation) => {
            const padding = { left: 0, right: 40, top: 0, bottom: 20 };
            const { box, regionBox: region } = await renderLabel(
                { placement: position, rotation, fill: 'white', padding },
                { region: SMALL }
            );

            const epsilon = 1e-6;
            expect(box.x).toBeGreaterThanOrEqual(region.x - epsilon);
            expect(box.y).toBeGreaterThanOrEqual(region.y - epsilon);
            expect(box.x + box.width).toBeLessThanOrEqual(region.x + region.width + epsilon);
            expect(box.y + box.height).toBeLessThanOrEqual(region.y + region.height + epsilon);
        }
    );

    it('frees only the screen axis an offset moves a rotated label along', async () => {
        const region = { xRange: { start: 20, end: 80 }, yRange: { start: 40, end: 60 } };
        const { box, regionBox } = await renderLabel({ placement: 'inside', rotation: 90, xOffset: 1 }, { region });

        expect(box.height).toBeLessThanOrEqual(regionBox.height);
    });

    it('caps a side label at the visible part of a region panned mostly out of view', async () => {
        const region = { xRange: { start: 40, end: 60 }, yRange: { start: 20, end: 80 } };
        const { box, regionBox } = await renderLabel(
            { placement: 'top' },
            { region, zoom: { start: 0.58, end: 0.78 } }
        );

        const seriesRect = getSeriesRect(chart);
        const visibleLeft = Math.max(regionBox.x, seriesRect.x);
        const visibleWidth = regionBox.x + regionBox.width - visibleLeft;
        expect(box.width).toBeLessThanOrEqual(visibleWidth);
    });

    it('keeps the lead character of a label its region has no room for', async () => {
        const { text } = await renderLabel(
            {},
            { region: { xRange: { start: 50, end: 50.5 }, yRange: { start: 50, end: 51 } } }
        );

        expect(text.startsWith('A')).toBe(true);
    });

    it('rejects a minimumFontSize above fontSize', async () => {
        const options = fitLabelOptions({ maxWidth: 120, minimumFontSize: 30 });

        chart = await createEnterpriseChart(options);

        expectWarningsCalls().toEqual([
            [
                'AG Charts - Option `seriesArea.backgroundRegions[0].label.minimumFontSize` cannot be set to `30`; expecting a number greater than 0 and the value to be less than or equal to `fontSize`, ignoring.',
            ],
        ]);
    });
});

describe('Background Region label avoidance', () => {
    setupMockConsole();
    const ctx = setupMockCanvas();

    let chart: AgChartInstance;

    afterEach(async () => {
        if (chart != null) {
            await waitForChartStability(chart);
            chart.destroy();
            (chart as unknown) = undefined;
        }
    });

    // Every datum shares a y value, so the series labels form one row across the region label.
    type AvoidanceOptions = {
        seriesCollideWith?: AgSeriesLabelCollideWithOptions;
        crossLineCollideWith?: AgCrossLineLabelCollideWithOptions;
        regionCollideWith?: AgCrossLineLabelCollideWithOptions;
        crossLinePlacement?: AgCartesianCrossLineLabelPlacement | AgCartesianCrossLineLabelPlacement[];
        regionPlacement?: AgCartesianCrossLineLabelPlacement | AgCartesianCrossLineLabelPlacement[];
        seriesLabels?: boolean;
        markers?: boolean;
    };

    function avoidanceChart({
        seriesCollideWith,
        crossLineCollideWith,
        regionCollideWith,
        crossLinePlacement,
        regionPlacement = 'inside',
        seriesLabels = crossLinePlacement == null,
        markers = seriesLabels,
    }: AvoidanceOptions): AgCartesianChartOptions {
        const crossLines =
            crossLinePlacement == null
                ? undefined
                : [
                      {
                          type: 'line' as const,
                          value: 50,
                          label: {
                              text: 'CROSS LINE',
                              placement: crossLinePlacement,
                              collision: { collideWith: crossLineCollideWith },
                          },
                      },
                  ];
        return {
            data: Array.from({ length: 11 }, (_, i) => ({ x: i, y: 50 })),
            series: [
                {
                    type: 'line',
                    xKey: 'x',
                    yKey: 'y',
                    marker: { enabled: markers },
                    label: {
                        enabled: seriesLabels,
                        placement: ['bottom', 'top'],
                        collision: { collideWith: seriesCollideWith },
                    },
                },
            ],
            axes: {
                x: { type: 'number', position: 'bottom' },
                y: { type: 'number', position: 'left', min: 0, max: 100, crossLines },
            },
            seriesArea: {
                backgroundRegions: [
                    {
                        label: {
                            text: 'REGION LABEL',
                            fontSize: 40,
                            placement: regionPlacement,
                            collision: { collideWith: regionCollideWith },
                        },
                    },
                ],
            },
        };
    }

    function regionLabelBox() {
        const box = getBackgroundRegionLabelBox(chart);
        expect(box).toBeDefined();
        return box!;
    }

    function seriesLabelsOverlapping() {
        const region = regionLabelBox();
        const shown = getSeriesSelectionNodes(chart, 'labelSelection')
            .filter((node) => node.visible)
            .map((node) => Transformable.toCanvas(node));
        expect(shown.length).toBeGreaterThan(0);
        return shown.filter((box) => box.collidesBBox(region)).length;
    }

    it.each([
        ['a single placement', 'inside'],
        ['a placement list', ['inside', 'inside-left']],
    ] as const)(
        'keeps series labels clear of a region label with %s unless they may overlap it',
        async (_name, regionPlacement) => {
            chart = await createEnterpriseChart(
                avoidanceChart({
                    seriesCollideWith: { regionLabels: true },
                    regionPlacement: [...[regionPlacement].flat()],
                })
            );
            const allowed = seriesLabelsOverlapping();
            await chart.update(
                prepareEnterpriseTestOptions(avoidanceChart({ regionPlacement: [...[regionPlacement].flat()] }))
            );
            await waitForChartStability(chart);

            expect(allowed).toBeGreaterThan(0);
            expect(seriesLabelsOverlapping()).toBe(0);
        }
    );

    it('moves a cross line label off a region label', async () => {
        const crossLineOverlaps = () => {
            const node = getCrossLineLabelNode(deproxy(chart).axes.findById('y')!);
            expect(node?.visible).toBe(true);
            return Transformable.toCanvas(node!).collidesBBox(regionLabelBox());
        };

        chart = await createEnterpriseChart(avoidanceChart({ crossLinePlacement: 'inside' }));
        const sole = crossLineOverlaps();
        await chart.update(
            prepareEnterpriseTestOptions(avoidanceChart({ crossLinePlacement: ['inside', 'inside-left'] }))
        );
        await waitForChartStability(chart);

        expect(sole).toBe(true);
        expect(crossLineOverlaps()).toBe(false);
    });

    function crossLineLabelBox() {
        const node = getCrossLineLabelNode(deproxy(chart).axes.findById('y')!);
        expect(node?.visible).toBe(true);
        return Transformable.toCanvas(node!);
    }

    it('moves the cross line label when both labels could move', async () => {
        chart = await createEnterpriseChart(
            avoidanceChart({ crossLinePlacement: ['inside', 'inside-left'], regionPlacement: ['inside', 'inside-top'] })
        );

        const region = regionLabelBox();
        const seriesRect = getSeriesRect(chart);
        expect(region.y + region.height / 2).toBeCloseTo(seriesRect.y + seriesRect.height / 2, 0);
        expect(crossLineLabelBox().collidesBBox(region)).toBe(false);
    });

    const crossLineOverRegion = () => crossLineLabelBox().collidesBBox(regionLabelBox());
    it.each([
        [
            'a cross line label overlap a region label',
            { crossLinePlacement: ['inside', 'inside-left'] },
            { crossLineCollideWith: { regionLabels: true } },
            crossLineOverRegion,
        ],
        [
            'a region label overlap a cross line label',
            { crossLinePlacement: 'inside', regionPlacement: ['inside', 'inside-top'] },
            { regionCollideWith: { crossLineLabels: true } },
            crossLineOverRegion,
        ],
        [
            'a region label overlap series labels',
            {
                seriesCollideWith: { regionLabels: true },
                regionPlacement: ['inside', 'inside-top'],
                regionCollideWith: { markers: true },
            },
            { regionCollideWith: { markers: true, labels: true } },
            () => seriesLabelsOverlapping() > 0,
        ],
    ] satisfies [string, AvoidanceOptions, AvoidanceOptions, () => boolean][])(
        'lets %s only when it may',
        async (_name, avoiding, allowing, overlaps) => {
            chart = await createEnterpriseChart(avoidanceChart({ ...avoiding, ...allowing }));
            const allowed = overlaps();
            await chart.update(prepareEnterpriseTestOptions(avoidanceChart(avoiding)));
            await waitForChartStability(chart);

            expect(allowed).toBe(true);
            expect(overlaps()).toBe(false);
        }
    );

    it('moves the label off the markers of a series without labels unless it may overlap them', async () => {
        const regionCentred = () => {
            const region = regionLabelBox();
            const seriesRect = getSeriesRect(chart);
            return Math.abs(region.y + region.height / 2 - (seriesRect.y + seriesRect.height / 2)) < 1;
        };
        const options = (regionCollideWith?: AgCrossLineLabelCollideWithOptions) =>
            avoidanceChart({
                seriesLabels: false,
                markers: true,
                regionPlacement: ['inside', 'inside-top'],
                regionCollideWith,
            });

        chart = await createEnterpriseChart(options({ markers: true }));
        const allowed = regionCentred();
        await chart.update(prepareEnterpriseTestOptions(options()));
        await waitForChartStability(chart);

        expect(allowed).toBe(true);
        expect(regionCentred()).toBe(false);
    });

    it('keeps the label off the markers of a series without labels when a later label moves it', async () => {
        const chartOptions: AgCartesianChartOptions = {
            series: [
                {
                    type: 'line',
                    data: Array.from({ length: 11 }, (_, i) => ({ x: i, y: 50 })),
                    xKey: 'x',
                    yKey: 'y',
                },
                {
                    type: 'scatter',
                    data: [{ x: 5, y: 92, label: 'SERIES LABEL' }],
                    xKey: 'x',
                    yKey: 'y',
                    labelKey: 'label',
                    size: 0,
                    label: { placement: 'bottom', collision: { alwaysShow: true } },
                },
            ],
            legend: { enabled: false },
            axes: {
                x: { type: 'number', position: 'bottom', min: 0, max: 10 },
                y: { type: 'number', position: 'left', min: 0, max: 100 },
            },
            seriesArea: {
                backgroundRegions: [
                    {
                        label: {
                            text: 'REGION LABEL',
                            fontSize: 40,
                            placement: ['inside', 'inside-top', 'inside-bottom'],
                        },
                    },
                ],
            },
        };
        chart = await createEnterpriseChart(chartOptions);

        const region = regionLabelBox();
        const seriesRect = getSeriesRect(chart);
        // Clear of the series label at the top and the markers across the middle.
        expect(region.y).toBeGreaterThan(seriesRect.y + seriesRect.height * 0.6);
    });

    it('keeps the label inside the series area only when it may not extend outside it', async () => {
        const topRegion = (seriesArea: boolean): AgCartesianChartOptions => ({
            padding: { top: 60 },
            data: Array.from({ length: 11 }, (_, i) => ({ x: i, y: i })),
            series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
            seriesArea: {
                backgroundRegions: [
                    {
                        label: {
                            text: 'REGION',
                            placement: ['top', 'inside'],
                            collision: { collideWith: { seriesArea } },
                        },
                    },
                ],
            },
        });
        const aboveSeriesArea = () => regionLabelBox().y < getSeriesRect(chart).y;

        chart = await createEnterpriseChart(topRegion(true));
        const allowed = aboveSeriesArea();
        await chart.update(prepareEnterpriseTestOptions(topRegion(false)));
        await waitForChartStability(chart);

        expect(allowed).toBe(true);
        expect(aboveSeriesArea()).toBe(false);
    });

    it('moves the region label off a cross line label with a single placement', async () => {
        chart = await createEnterpriseChart(
            avoidanceChart({ crossLinePlacement: 'inside', regionPlacement: ['inside', 'inside-top'] })
        );

        const region = regionLabelBox();
        const crossLine = crossLineLabelBox();
        const seriesRect = getSeriesRect(chart);
        expect(crossLine.y + crossLine.height / 2).toBeCloseTo(seriesRect.y + seriesRect.height / 2, 0);
        expect(region.y).toBeCloseTo(seriesRect.y + UNBOXED_SPACING, 0);
        expect(crossLine.collidesBBox(region)).toBe(false);
    });

    it('falls back to a placement clear of the axis labels unless it may overlap them', async () => {
        const droughtRegion = (collideWith?: AgCrossLineLabelCollideWithOptions): AgCartesianChartOptions => ({
            data: [92, 95, 93, 88, 79, 67, 54, 42, 38, 49, 68, 86].map((capacity, month) => ({
                date: new Date(2025, month, 1),
                capacity,
            })),
            seriesArea: {
                backgroundRegions: [
                    {
                        yRange: { start: 20, end: 60 },
                        label: {
                            placement: ['right', 'left', 'bottom'],
                            text: 'Drought Risk',
                            collision: { collideWith },
                        },
                    },
                ],
            },
            series: [{ type: 'line', xKey: 'date', yKey: 'capacity', yName: 'Capacity' }],
            axes: {
                x: { type: 'unit-time' },
                y: { type: 'number', title: { text: 'Capacity (%)' }, min: 0 },
            },
        });

        chart = await createEnterpriseChart(droughtRegion());
        const region = getBackgroundRegionBox(chart);
        expect(regionLabelBox().y).toBeGreaterThanOrEqual(region.y + region.height);
        await compareImageSnapshot(chart, ctx);

        await chart.update(prepareEnterpriseTestOptions(droughtRegion({ axisLabels: true })));
        await waitForChartStability(chart);
        const left = regionLabelBox();
        expect(left.x + left.width).toBeLessThanOrEqual(getSeriesRect(chart).x);
    });
});

describe('Background Region label placement', () => {
    setupMockConsole();
    const ctx = setupMockCanvas();

    let chart: AgChartInstance;

    afterEach(async () => {
        if (chart != null) {
            await waitForChartStability(chart);
            chart.destroy();
            (chart as unknown) = undefined;
        }
    });

    const EPSILON = 1e-6;
    type RegionLabel = NonNullable<AgSeriesAreaBackgroundRegion['label']>;

    // The region reaches the top of the series area, so a label above it overflows the chart.
    function placementOptions(label: RegionLabel, region: Partial<AgSeriesAreaBackgroundRegion> = {}) {
        const options: AgCartesianChartOptions = {
            ...NUMERIC,
            seriesArea: {
                backgroundRegions: [
                    {
                        fill: 'lightsalmon',
                        fillOpacity: 0.8,
                        xRange: { start: 20, end: 80 },
                        yRange: { start: 50 },
                        ...region,
                        label: { text: 'PLACED', fontSize: 40, ...label },
                    },
                ],
            },
        };
        return options;
    }

    async function renderPlaced(options: AgCartesianChartOptions) {
        chart = await createEnterpriseChart(options);
        return { box: getBackgroundRegionLabelBox(chart), region: getBackgroundRegionBox(chart) };
    }

    it('falls back to the next placement when one does not fit', async () => {
        const { box, region } = await renderPlaced(placementOptions({ placement: ['top', 'bottom'] }));

        expectWarningsCalls().toEqual([]);
        expect(box!.y).toBeGreaterThanOrEqual(region.y + region.height - EPSILON);
    });

    it('keeps a single placement that does not fit where it is', async () => {
        const { box, region } = await renderPlaced(placementOptions({ placement: 'top' }));

        expectWarningsCalls().toEqual([]);
        expect(box!.y + box!.height).toBeLessThanOrEqual(region.y + EPSILON);
    });

    it('keeps a label no placement fits at its best placement by default', async () => {
        const { box, region } = await renderPlaced(placementOptions({ placement: ['top', 'top-left'] }));

        expectWarningsCalls().toEqual([]);
        expect(box!.y + box!.height).toBeLessThanOrEqual(region.y + EPSILON);
    });

    it('hides a label no placement fits when alwaysShow is false', async () => {
        const { box } = await renderPlaced(
            placementOptions({ placement: ['top', 'top-left'], collision: { alwaysShow: false } })
        );

        expectWarningsCalls().toEqual([]);
        expect(box).toBeUndefined();
    });

    it('falls back from a placement its text does not fit when alwaysShow is false', async () => {
        const label: RegionLabel = {
            placement: ['inside-top', 'top'],
            collision: { alwaysShow: false },
            truncate: false,
        };
        const { box, region } = await renderPlaced(placementOptions(label, { yRange: { start: 48, end: 52 } }));

        expectWarningsCalls().toEqual([]);
        expect(box!.y + box!.height).toBeLessThanOrEqual(region.y + EPSILON);
    });

    it('never hides a region label by default, even where no placement fits', async () => {
        const { box } = await renderPlaced(placementOptions({ fontSize: 100 }, { yRange: undefined }));

        expectWarningsCalls().toEqual([]);
        expect(box).toBeDefined();
    });

    it('takes its placement from a theme override', async () => {
        const theme = {
            overrides: { scatter: { seriesArea: { backgroundRegions: { label: { placement: 'bottom' } } } } },
        };
        const options = placementOptions({}, { yRange: { start: 20, end: 80 } });
        const { box, region } = await renderPlaced({ ...options, theme } as AgCartesianChartOptions);

        expectWarningsCalls().toEqual([]);
        expect(box!.y).toBeGreaterThanOrEqual(region.y + region.height - EPSILON);
    });

    it.each([
        ['unboxed', UNBOXED_SPACING, {}],
        ['fill-only', 0, { fill: 'white' }],
        ['bordered', 0, { border: { enabled: true, stroke: 'black' } }],
    ])('defaults the spacing of a %s label to %ipx', async (_, expected, boxing) => {
        const options = placementOptions({ placement: 'top', ...boxing }, { yRange: { start: 20, end: 80 } });
        const { box, region } = await renderPlaced(options);

        expectWarningsCalls().toEqual([]);
        expect(region.y - (box!.y + box!.height)).toBeCloseTo(expected, 0);
    });

    it.each([
        ['left', false],
        ['right', true],
    ] as const)('aligns a top-start label with the region %s edge when enableRtl is %s', async (_edge, enableRtl) => {
        const options = placementOptions({ placement: 'top-start', fontSize: 20 }, { yRange: { start: 20, end: 80 } });
        const { box, region } = await renderPlaced({ ...options, enableRtl });
        const startEdge = enableRtl ? region.x + region.width - UNBOXED_SPACING : region.x + UNBOXED_SPACING;
        const labelStart = enableRtl ? box!.x + box!.width : box!.x;

        expectWarningsCalls().toEqual([]);
        expect(labelStart).toBeCloseTo(startEdge, 0);
    });

    it.each([
        ['a single placement', 'top'],
        ['a placement list', ['top', 'bottom']],
    ] as const)('keeps the default wrapping and truncate for %s', async (_name, placement) => {
        chart = await createEnterpriseChart(placementOptions({ placement: [placement].flat() }));

        expectWarningsCalls().toEqual([]);
        expect(deproxy(chart).chartOptions.processedOptions.seriesArea).toMatchObject({
            backgroundRegions: [{ label: { wrapping: 'on-space', truncate: true } }],
        });
    });

    it('renders a fallback, a single placement and a hidden label', async () => {
        const region = (start: number, label: RegionLabel): AgSeriesAreaBackgroundRegion => ({
            fill: 'lightsalmon',
            fillOpacity: 0.8,
            xRange: { start, end: start + 30 },
            yRange: { start: 60 },
            label: { fontSize: 24, ...label },
        });
        chart = await createEnterpriseChart({
            ...NUMERIC,
            seriesArea: {
                backgroundRegions: [
                    region(0, { text: 'Falls below', placement: ['top', 'bottom'] }),
                    region(35, { text: 'Stays on top', placement: 'top' }),
                    region(70, { text: 'Hidden', placement: 'top', collision: { alwaysShow: false } }),
                ],
            },
        });

        expectWarningsCalls().toEqual([]);
        await compareImageSnapshot(chart, ctx);
    });
});

type DerivedAnchor = { rangeH: number; rangeV: number; labelH: number; labelV: number };

function axisDirection(position: string, negative: string, positive: string): number {
    if (position.includes(negative)) {
        return -1;
    }
    if (position.includes(positive)) {
        return 1;
    }
    return 0;
}

/**
 * The naming contract: for an outside position the first token is the side of the region the label
 * sits on (so on that axis the label is pushed out of the region) and the second is its alignment
 * along that side (so on the other axis the label matches the region). An `inside` label is flush
 * to both named edges.
 */
function deriveAnchor(position: string): DerivedAnchor {
    const rangeH = axisDirection(position, 'left', 'right');
    const rangeV = axisDirection(position, 'top', 'bottom');

    if (position.startsWith('inside')) {
        return { rangeH, rangeV, labelH: rangeH, labelV: rangeV };
    }

    const side = position.split('-')[0];
    const outwardIsHorizontal = side === 'left' || side === 'right';
    return {
        rangeH,
        rangeV,
        labelH: outwardIsHorizontal ? -rangeH : rangeH,
        labelV: outwardIsHorizontal ? rangeV : -rangeV,
    };
}

describe('Background Region label positions', () => {
    it('places every position where its own name says it should', () => {
        const expected: Record<string, DerivedAnchor> = {};
        const actual: Record<string, DerivedAnchor> = {};
        for (const [position, anchor] of Object.entries(RANGE_LABEL_ANCHORS)) {
            expected[position] = deriveAnchor(position);
            actual[position] = anchor;
        }

        expect(actual).toEqual(expected);
    });
});

describe('Background Regions on unsupported chart types', () => {
    setupMockConsole();
    setupMockCanvas();

    let chart: AgChartInstance;

    afterEach(async () => {
        if (chart != null) {
            await waitForChartStability(chart);
            chart.destroy();
            (chart as unknown) = undefined;
        }
    });

    it('reports the chart type rather than an unknown option', async () => {
        const options: AgChartOptions = {
            data: [
                { label: 'one', value: 20 },
                { label: 'two', value: 40 },
            ],
            series: [{ type: 'pie', angleKey: 'value', calloutLabelKey: 'label' }],
            seriesArea: {
                backgroundRegions: [{ fill: 'lightsalmon', xRange: { start: 20, end: 80 } }],
            },
        } as AgChartOptions;

        chart = await createEnterpriseChart(options);

        expectWarningsCalls().toEqual([
            ['AG Charts - Option `seriesArea.backgroundRegions` is not supported by `pie` series, ignoring.'],
        ]);
    });
});

describe('Background Regions under the enterprise registry', () => {
    setupMockConsole();
    setupMockCanvas();

    let chart: AgChartInstance;

    afterEach(async () => {
        if (chart != null) {
            await waitForChartStability(chart);
            chart.destroy();
            (chart as unknown) = undefined;
        }
    });

    it('emits no enterprise-feature warning', async () => {
        const options: AgCartesianChartOptions = {
            ...NUMERIC,
            seriesArea: { backgroundRegions: [{ fill: 'lightsalmon', xRange: { start: 20, end: 80 } }] },
        };

        chart = await createEnterpriseChart(options);

        expectWarningsCalls().toEqual([]);
    });
});

describe('Background Regions theme overrides', () => {
    setupMockConsole();
    setupMockCanvas();

    let chart: AgChartInstance;

    afterEach(async () => {
        if (chart != null) {
            await waitForChartStability(chart);
            chart.destroy();
            (chart as unknown) = undefined;
        }
    });

    it('applies nothing to a chart without background regions', async () => {
        const options: AgCartesianChartOptions = {
            data: [
                { x: 1, y: 1 },
                { x: 2, y: 2 },
            ],
            series: [{ type: 'line', xKey: 'x', yKey: 'y' }],
            theme: { overrides: { line: { seriesArea: { backgroundRegions: { fill: 'lightsalmon' } } } } },
        };

        chart = await createEnterpriseChart(options);

        expect(deproxy(chart).chartOptions.processedOptions.seriesArea ?? {}).not.toHaveProperty('backgroundRegions');
    });
});

describe('Background Region theme operators', () => {
    setupMockConsole();

    it('does not interpret a private theme operator in a region range', () => {
        const { processedOptions } = prepareProcessedOptions({
            title: { text: 'secret-title' },
            data: [{ x: 'a', y: 1 }],
            series: [{ type: 'bar', xKey: 'x', yKey: 'y' }],
            seriesArea: { backgroundRegions: [{ xRange: { start: { $path: '/title/text' } } }] },
        });

        expect(JSON.stringify(processedOptions.seriesArea)).not.toContain('secret-title');
        expectWarningsCalls().toEqual([[expect.stringContaining('Theme operators are only supported in themes')]]);
    });
});
