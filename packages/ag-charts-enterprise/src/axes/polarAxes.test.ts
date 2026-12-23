import { afterEach, describe, expect, it } from 'vitest';

import type {
    AgChartInstance,
    AgChartOptions,
    AgRadarAreaSeriesOptions,
    AgRadarLineSeriesOptions,
    AgRadiusNumberAxisOptions,
} from 'ag-charts-community';
import {
    compareImageSnapshot,
    expectPixelsChangeAcrossUpdate,
    getResolvedAxisLabelOptions,
    setupMockCanvas,
    setupMockConsole,
} from 'ag-charts-community-test';

import { createEnterpriseChart } from '../test/utils';

describe('Polar Axes', () => {
    setupMockConsole();

    let chart: AgChartInstance;
    const ctx = setupMockCanvas();

    afterEach(() => {
        if (chart != null) {
            chart.destroy();
            (chart as unknown) = undefined;
        }
    });

    const RADAR_LINE_SERIES: AgRadarLineSeriesOptions[] = [
        {
            type: 'radar-line',
            angleKey: 'skill',
            radiusKey: 'Bob',
        },
        {
            type: 'radar-line',
            angleKey: 'skill',
            radiusKey: 'Collin',
        },
        {
            type: 'radar-line',
            angleKey: 'skill',
            radiusKey: 'Giovanni',
        },
    ];
    const RADAR_AREA_SERIES: AgChartOptions['series'] = RADAR_LINE_SERIES.map((series): AgRadarAreaSeriesOptions => {
        return {
            ...series,
            type: 'radar-area',
            fillOpacity: 0.25,
            marker: {
                enabled: true,
            },
        };
    });

    const EXAMPLE_OPTIONS: AgChartOptions = {
        data: [
            { skill: 'Communication', Bob: 7, Collin: 4, Giovanni: 10 },
            { skill: 'Technical Skills', Bob: 8, Collin: 10, Giovanni: 3 },
            { skill: 'Team Player', Bob: 6, Collin: 3, Giovanni: 8 },
            { skill: 'Punctuality', Bob: 5, Collin: 10, Giovanni: 3 },
            { skill: 'Meeting Deadlines', Bob: 9, Collin: 10, Giovanni: 2 },
            { skill: 'Problem Solving', Bob: 8, Collin: 5, Giovanni: 10 },
        ],
        title: {
            text: 'Skill Analysis',
        },
        series: RADAR_LINE_SERIES,
        legend: {
            enabled: true,
        },
    };

    const compare = async () => {
        await compareImageSnapshot(chart, ctx);
    };

    it.each([
        ['radar', RADAR_LINE_SERIES, { 'angle-category': 0, 'radius-number': 5 }],
        [
            'radial bar',
            [{ type: 'radial-bar', angleKey: 'Bob', radiusKey: 'skill' }],
            { 'angle-number': 0, 'radius-category': 5 },
        ],
    ] as const)('resolves the %s axes collision thresholds', async (_, series, thresholds) => {
        chart = await createEnterpriseChart({ ...EXAMPLE_OPTIONS, series } as AgChartOptions);

        for (const [type, threshold] of Object.entries(thresholds)) {
            expect(getResolvedAxisLabelOptions(chart, type).collision).toEqual({ alwaysShow: false, threshold });
        }
    });

    it(`should render polar axes as expected`, async () => {
        const options: AgChartOptions = { ...EXAMPLE_OPTIONS, series: RADAR_AREA_SERIES };
        chart = await createEnterpriseChart(options);
        await compare();
    });

    it(`should render polar axes with angle offset as expected`, async () => {
        const options: AgChartOptions = {
            ...EXAMPLE_OPTIONS,
            axes: {
                angle: { type: 'angle-category', startAngle: 330 },
                radius: { type: 'radius-number', title: { text: 'Skill Score' } },
            },
        };
        chart = await createEnterpriseChart(options);
        await compare();
    });

    it(`should render polar axes with a faint dashed angle axis line as expected`, async () => {
        const options: AgChartOptions = {
            ...EXAMPLE_OPTIONS,
            axes: {
                angle: {
                    type: 'angle-category',
                    line: { enabled: true, stroke: 'black', strokeOpacity: 0.2, lineDash: [4, 4] },
                },
                radius: { type: 'radius-number', title: { text: 'Skill Score' } },
            },
        };
        chart = await createEnterpriseChart(options);
        await compare();
    });

    it(`should render polar axes with a faint dashed radius axis line as expected`, async () => {
        const options: AgChartOptions = {
            ...EXAMPLE_OPTIONS,
            axes: {
                angle: { type: 'angle-category' },
                radius: {
                    type: 'radius-number',
                    title: { text: 'Skill Score' },
                    line: { enabled: true, stroke: 'black', strokeOpacity: 0.2, lineDash: [4, 4] },
                },
            },
        };
        chart = await createEnterpriseChart(options);
        await compare();
    });

    it(`should render polar axes with circle shape as expected`, async () => {
        const options: AgChartOptions = {
            ...EXAMPLE_OPTIONS,
            series: RADAR_AREA_SERIES,
            axes: {
                angle: { type: 'angle-category', shape: 'circle' },
                radius: { type: 'radius-number', shape: 'circle' },
            },
        };
        chart = await createEnterpriseChart(options);
        await compare();
    });

    it(`should render angle cross line as expected`, async () => {
        const options: AgChartOptions = {
            ...EXAMPLE_OPTIONS,
            series: RADAR_AREA_SERIES,
            axes: {
                angle: {
                    type: 'angle-category',
                    crossLines: [
                        {
                            type: 'line',
                            value: 'Meeting Deadlines',
                            strokeWidth: 2,
                            label: {
                                text: 'Useless Skill',
                                color: 'rgb(30, 122, 152)',
                                fontWeight: 'bold',
                            },
                        },
                    ],
                },
                radius: { type: 'radius-number' },
            },
        };
        chart = await createEnterpriseChart(options);
        await compare();
    });

    it(`should render angle cross line range as expected`, async () => {
        const options: AgChartOptions = {
            ...EXAMPLE_OPTIONS,
            series: RADAR_AREA_SERIES,
            axes: {
                angle: {
                    type: 'angle-category',
                    crossLines: [
                        {
                            type: 'range',
                            range: ['Communication', 'Team Player'],
                            label: {
                                text: 'Valuable Skills',
                                color: 'rgb(30, 122, 152)',
                                fontWeight: 'bold',
                            },
                        },
                    ],
                },
                radius: { type: 'radius-number' },
            },
        };
        chart = await createEnterpriseChart(options);
        await compare();
    });

    it(`should render angle cross line range with circle shape as expected`, async () => {
        const options: AgChartOptions = {
            ...EXAMPLE_OPTIONS,
            series: RADAR_AREA_SERIES,
            axes: {
                angle: {
                    type: 'angle-category',
                    shape: 'circle',
                    crossLines: [
                        {
                            type: 'range',
                            range: ['Communication', 'Team Player'],
                            label: {
                                text: 'Valuable Skills',
                                color: 'rgb(30, 122, 152)',
                                fontWeight: 'bold',
                            },
                        },
                    ],
                },
                radius: { type: 'radius-number', shape: 'circle' },
            },
        };
        chart = await createEnterpriseChart(options);
        await compare();
    });

    it(`should render radius cross line as expected`, async () => {
        const options: AgChartOptions = {
            ...EXAMPLE_OPTIONS,
            series: RADAR_AREA_SERIES,
            axes: {
                angle: { type: 'angle-category' },
                radius: {
                    type: 'radius-number',
                    crossLines: [
                        {
                            type: 'line',
                            value: 5,
                            strokeWidth: 2,
                            label: {
                                text: 'Minimal\nRequirement',
                                color: 'rgb(0, 64, 144)',
                                positionAngle: 180,
                                fontWeight: 'bold',
                            },
                        },
                    ],
                },
            },
        };
        chart = await createEnterpriseChart(options);
        await compare();
    });

    it(`should render radius cross line with circle shape as expected`, async () => {
        const options: AgChartOptions = {
            ...EXAMPLE_OPTIONS,
            series: RADAR_AREA_SERIES,
            axes: {
                angle: { type: 'angle-category', shape: 'circle', startAngle: 330 },
                radius: {
                    type: 'radius-number',
                    shape: 'circle',
                    crossLines: [
                        {
                            type: 'line',
                            value: 5,
                            strokeWidth: 2,
                            label: {
                                text: 'Minimal\nRequirement',
                                color: 'rgb(0, 64, 144)',
                                positionAngle: 180,
                                fontWeight: 'bold',
                            },
                        },
                    ],
                },
            },
        };
        chart = await createEnterpriseChart(options);
        await compare();
    });

    it(`should render radius cross line range as expected`, async () => {
        const options: AgChartOptions = {
            ...EXAMPLE_OPTIONS,
            series: RADAR_AREA_SERIES,
            axes: {
                angle: { type: 'angle-category' },
                radius: {
                    type: 'radius-number',
                    crossLines: [
                        {
                            type: 'range',
                            fill: 'rgb(224, 64, 112)',
                            fillOpacity: 0.2,
                            stroke: 'transparent',
                            range: [0, 5],
                            label: {
                                text: 'Needs\nImprovement',
                                color: 'rgb(144, 0, 64)',
                                positionAngle: 210,
                                fontWeight: 'bold',
                            },
                        },
                        {
                            type: 'range',
                            fill: 'rgb(32, 128, 192)',
                            fillOpacity: 0.2,
                            stroke: 'transparent',
                            range: [7, 10],
                            label: {
                                text: 'Excellent',
                                color: 'rgb(32, 128, 192)',
                                positionAngle: 150,
                                fontWeight: 'bold',
                            },
                        },
                    ],
                },
            },
        };
        chart = await createEnterpriseChart(options);
        await compare();
    });

    it(`should render radius cross line range with circle shape as expected`, async () => {
        const options: AgChartOptions = {
            ...EXAMPLE_OPTIONS,
            series: RADAR_AREA_SERIES,
            axes: {
                angle: { type: 'angle-category', shape: 'circle' },
                radius: {
                    type: 'radius-number',
                    shape: 'circle',
                    crossLines: [
                        {
                            type: 'range',
                            fill: 'rgb(224, 64, 112)',
                            fillOpacity: 0.2,
                            stroke: 'transparent',
                            range: [0, 5],
                            label: {
                                text: 'Needs\nImprovement',
                                color: 'rgb(144, 0, 64)',
                                positionAngle: 210,
                                fontWeight: 'bold',
                            },
                        },
                        {
                            type: 'range',
                            fill: 'rgb(32, 128, 192)',
                            fillOpacity: 0.2,
                            stroke: 'transparent',
                            range: [7, 10],
                            label: {
                                text: 'Excellent',
                                color: 'rgb(32, 128, 192)',
                                positionAngle: 150,
                                fontWeight: 'bold',
                            },
                        },
                    ],
                },
            },
        };
        chart = await createEnterpriseChart(options);
        await compare();
    });

    it(`should render axis labels with parallel orientation as expected`, async () => {
        const options: AgChartOptions = {
            ...EXAMPLE_OPTIONS,
            data: EXAMPLE_OPTIONS.data!.concat([
                { skill: 'Test 1', Bob: 7, Collin: 4, Giovanni: 10 },
                { skill: 'Test2', Bob: 8, Collin: 10, Giovanni: 3 },
            ]),
            axes: {
                angle: { type: 'angle-category', label: { orientation: 'parallel' } },
                radius: { type: 'radius-number', title: { text: 'Skill Score' } },
            },
        };
        chart = await createEnterpriseChart(options);
        await compare();
    });

    it(`should render axis labels with perpendicular orientation as expected`, async () => {
        const options: AgChartOptions = {
            ...EXAMPLE_OPTIONS,
            data: EXAMPLE_OPTIONS.data!.concat([
                { skill: 'Test 1', Bob: 7, Collin: 4, Giovanni: 10 },
                { skill: 'Test2', Bob: 8, Collin: 10, Giovanni: 3 },
            ]),
            axes: {
                angle: { type: 'angle-category', label: { orientation: 'perpendicular' } },
                radius: { type: 'radius-number', title: { text: 'Skill Score' } },
            },
        };
        chart = await createEnterpriseChart(options);
        await compare();
    });

    describe('radius axis title text wrap', () => {
        it('should wrap a long radius axis title', async () => {
            const options: AgChartOptions = {
                ...EXAMPLE_OPTIONS,
                width: 300,
                height: 300,
                axes: {
                    angle: { type: 'angle-category' },
                    radius: {
                        type: 'radius-number',
                        title: {
                            text: 'This Is A Very Long Radius Axis Title That Should Be Wrapped Across Multiple Lines',
                        },
                    },
                },
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should respect radius axis title maxWidth', async () => {
            const options: AgChartOptions = {
                ...EXAMPLE_OPTIONS,
                axes: {
                    angle: { type: 'angle-category' },
                    radius: {
                        type: 'radius-number',
                        title: {
                            text: 'This Is A Very Long Radius Axis Title That Should Be Wrapped',
                            maxWidth: 80,
                        },
                    },
                },
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should respect radius axis title maxHeight', async () => {
            const options: AgChartOptions = {
                ...EXAMPLE_OPTIONS,
                axes: {
                    angle: { type: 'angle-category' },
                    radius: {
                        type: 'radius-number',
                        title: {
                            text: 'This Is A Very Long Radius Axis Title That Should Be Truncated After A Certain Height',
                            maxWidth: 80,
                            maxHeight: 25,
                        },
                    },
                },
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should not split a long word by default, unlike "always"', async () => {
            const withTitle = (title: AgRadiusNumberAxisOptions['title']): AgChartOptions => ({
                ...EXAMPLE_OPTIONS,
                axes: { angle: { type: 'angle-category' }, radius: { type: 'radius-number', title } },
            });
            const title = { text: 'Electroencephalography', maxWidth: 80 };
            await expectPixelsChangeAcrossUpdate(
                ctx,
                createEnterpriseChart,
                withTitle(title),
                withTitle({ ...title, wrapping: 'always' })
            );
        });

        it('should not wrap radius axis title when wrapping is "never"', async () => {
            const options: AgChartOptions = {
                ...EXAMPLE_OPTIONS,
                width: 300,
                height: 300,
                axes: {
                    angle: { type: 'angle-category' },
                    radius: {
                        type: 'radius-number',
                        title: {
                            text: 'This Is A Very Long Radius Axis Title That Should Not Be Wrapped',
                            wrapping: 'never',
                        },
                    },
                },
            };
            chart = await createEnterpriseChart(options);
            await compare();
        });
    });
});
