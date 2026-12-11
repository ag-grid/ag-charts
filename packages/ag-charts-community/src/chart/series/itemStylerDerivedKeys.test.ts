import { afterEach, describe, expect, it } from 'vitest';

import type { AgChartInstance, AgChartOptions } from 'ag-charts-types';

import type { Marker } from '../marker/marker';
import { getSeriesSelectionNodes, spyOnPartialResolves } from '../test/seriesAccessors';
import { XY_DATA } from '../test/shadowFixtures';
import { createChart, setupMockCanvas, setupMockConsole, waitForChartStability } from '../test/utils';

// Area, hlc and range-area pass their styled marker as one base, which keeps derived keys out until they use a style view.
const SERIES_TYPES = ['line'] as const;

describe('marker item styler derived style keys', () => {
    setupMockConsole();
    setupMockCanvas();

    let chart: AgChartInstance | undefined;
    afterEach(() => {
        chart?.destroy();
        chart = undefined;
    });

    async function markers(type: (typeof SERIES_TYPES)[number], marker: object, series: object = {}) {
        const options: AgChartOptions = {
            data: XY_DATA,
            animation: { enabled: false },
            series: [
                {
                    type,
                    xKey: 'x',
                    yKey: 'y',
                    ...series,
                    marker: {
                        enabled: true,
                        ...marker,
                        itemStyler: ({ xValue }) => (xValue === 2 ? { stroke: 'red' } : {}),
                    },
                },
            ],
        };
        const created = await createChart(options);
        chart = created;
        return getSeriesSelectionNodes<Marker>(created, 'datumSelection');
    }

    it.each(SERIES_TYPES)(
        '%s: a stroke from an item styler gives the marker the strokeWidth its theme gives a stroke',
        async (type) => {
            const [plain, styled] = await markers(type, {});
            expect(styled.stroke).toBe('red');
            expect(styled.strokeWidth).toBe(1);
            expect(plain.strokeWidth).toBe(0);
        }
    );

    it.each(SERIES_TYPES)(
        '%s: a series styler that sets only a marker fill keeps the strokeWidth a stroke from an item styler gives',
        async (type) => {
            const [plain, styled] = await markers(type, {}, { styler: () => ({ marker: { fill: 'blue' } }) });
            expect(styled.fill).toBe('blue');
            expect(styled.strokeWidth).toBe(1);
            expect(plain.strokeWidth).toBe(0);
        }
    );

    it.each(SERIES_TYPES)(
        '%s: resolves the series styler once per state, not once for each marker that derives keys',
        async (type) => {
            const options: AgChartOptions = {
                data: XY_DATA,
                animation: { enabled: false },
                series: [
                    {
                        type,
                        xKey: 'x',
                        yKey: 'y',
                        styler: () => ({ marker: { fill: 'blue' } }),
                        marker: { enabled: true, itemStyler: () => ({ stroke: 'red' }) },
                    },
                ],
            };
            chart = await createChart(options);
            const resolves = spyOnPartialResolves(chart);
            try {
                await chart.update({ ...options, data: [...XY_DATA] });
                await waitForChartStability(chart);

                const stylerResolves = resolves.mock.calls.filter(
                    ([, partial]) => partial != null && 'marker' in partial
                );
                expect(stylerResolves).toHaveLength(1);
                expect(getSeriesSelectionNodes<Marker>(chart, 'datumSelection').map((m) => m.strokeWidth)).toEqual(
                    XY_DATA.map(() => 1)
                );
            } finally {
                resolves.mockRestore();
            }
        }
    );

    it.each(SERIES_TYPES)('%s: a stroke from an item styler keeps the marker strokeWidth option', async (type) => {
        const [plain, styled] = await markers(type, { strokeWidth: 4 });
        expect(styled.strokeWidth).toBe(4);
        expect(plain.strokeWidth).toBe(4);
    });
});
