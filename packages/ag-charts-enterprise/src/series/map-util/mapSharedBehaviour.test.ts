import { afterEach, describe, expect, it } from 'vitest';

import type { AgChartOptions } from 'ag-charts-community';
import {
    type Chart,
    deproxy,
    expectWarningsCalls,
    getVisibleLabelNodes,
    hoverAction,
    setupMockCanvas,
    setupMockConsole,
    waitForChartStability,
} from 'ag-charts-community-test';

import { createEnterpriseChart } from '../../test/utils';

const ROAD = {
    type: 'LineString',
    coordinates: [
        [0, 0],
        [10, 10],
    ],
};
const FIELD = {
    type: 'Polygon',
    coordinates: [
        [
            [0, 0],
            [10, 0],
            [10, 10],
            [0, 10],
            [0, 0],
        ],
    ],
};

const topologyOf = (geometry: object) => ({
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties: { name: 'Avon' }, geometry }],
});

describe('Behaviour every data-driven map series shares', () => {
    setupMockConsole();
    setupMockCanvas();
    let chart: Chart | undefined;

    afterEach(() => {
        chart?.destroy();
        chart = undefined;
    });

    const createMap = async (options: AgChartOptions) => {
        chart = deproxy(await createEnterpriseChart(options));
        await waitForChartStability(chart);
        return chart;
    };

    const hoverCentre = async (map: Chart) => {
        const { width, height } = map.ctx.scene.canvas;
        await hoverAction(width / 2, height / 2)(map);
        await waitForChartStability(map);
    };

    const tooltipTextAtCentre = async (map: Chart) => {
        await hoverCentre(map);
        return document.querySelector('.ag-charts-tooltip')?.textContent;
    };

    describe('default tooltip', () => {
        const data = [{ name: 'Avon', region: 'South West', lanes: 4, traffic: 120 }];

        it('lists the label, size and colour of a map-line datum', async () => {
            const map = await createMap({
                data,
                topology: topologyOf(ROAD),
                series: [
                    {
                        type: 'map-line',
                        idKey: 'name',
                        labelKey: 'region',
                        labelName: 'Region',
                        sizeKey: 'lanes',
                        colorKey: 'traffic',
                        colorName: 'Traffic',
                    },
                ],
            });

            expect(await tooltipTextAtCentre(map)).toBe('Avon Region South West lanes 4 Traffic 120');
        });

        it('lists the label and colour of a map-shape datum', async () => {
            const map = await createMap({
                data,
                topology: topologyOf(FIELD),
                series: [
                    {
                        type: 'map-shape',
                        idKey: 'name',
                        labelKey: 'region',
                        labelName: 'Region',
                        colorKey: 'traffic',
                        colorName: 'Traffic',
                    },
                ],
            });

            expect(await tooltipTextAtCentre(map)).toBe('Avon Region South West Traffic 120');
        });

        it('lists the label, size and colour of a map-marker datum', async () => {
            const map = await createMap({
                data,
                topology: topologyOf(FIELD),
                series: [
                    {
                        type: 'map-marker',
                        idKey: 'name',
                        labelKey: 'region',
                        labelName: 'Region',
                        sizeKey: 'lanes',
                        colorKey: 'traffic',
                        colorName: 'Traffic',
                    },
                ],
            });

            expect(await tooltipTextAtCentre(map)).toBe('Avon Region South West lanes 4 Traffic 120');
        });
    });

    describe('label itemStyler that disables labels while an item is highlighted', () => {
        const data = [{ name: 'Avon', region: 'Bath' }];
        const itemStyler = ({ highlightState }: { highlightState?: string }) => ({
            enabled: highlightState === 'none',
        });
        const visibleLabelTexts = (map: Chart) => getVisibleLabelNodes(map).map(({ text }) => text);

        it('hides a map-line label on hover', async () => {
            const map = await createMap({
                data,
                topology: topologyOf(ROAD),
                series: [{ type: 'map-line', idKey: 'name', labelKey: 'region', label: { itemStyler } }],
            });
            expect(visibleLabelTexts(map)).toEqual(['Bath']);

            await hoverCentre(map);

            expect(visibleLabelTexts(map)).toEqual([]);
        });

        it('hides a map-marker label on hover', async () => {
            const map = await createMap({
                data,
                topology: topologyOf(FIELD),
                series: [{ type: 'map-marker', idKey: 'name', labelKey: 'region', label: { itemStyler } }],
            });
            expect(visibleLabelTexts(map)).toEqual(['Bath']);

            await hoverCentre(map);

            expect(visibleLabelTexts(map)).toEqual([]);
        });
    });

    describe('data with no matching feature', () => {
        const data = [{ name: 'Avon' }, ...Array.from({ length: 12 }, (_, i) => ({ name: `Lost ${i + 1}` }))];
        const warning = [
            'AG Charts - some data items do not have matches in the provided topology',
            [
                'Lost 1',
                'Lost 2',
                'Lost 3',
                'Lost 4',
                'Lost 5',
                'Lost 6',
                'Lost 7',
                'Lost 8',
                'Lost 9',
                'Lost 10',
                '(+2 more)',
            ],
        ];

        it.each(['map-line', 'map-shape', 'map-marker'] as const)(
            'is named in one %s warning, ten items at most',
            async (type) => {
                const topology = topologyOf(type === 'map-line' ? ROAD : FIELD);
                await createMap({ data, topology, series: [{ type, idKey: 'name' }] });

                expectWarningsCalls().toEqual([warning]);
            }
        );
    });
});
