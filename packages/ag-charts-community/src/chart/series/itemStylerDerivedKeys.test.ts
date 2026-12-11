import { afterEach, describe, expect, it } from 'vitest';

import type { AgChartInstance, AgChartOptions } from 'ag-charts-types';

import type { Marker } from '../marker/marker';
import { hoverDatum } from '../test/glowRender';
import { getSeriesAt, getSeriesSelectionNodes, spyOnPartialResolves } from '../test/seriesAccessors';
import { XY_DATA } from '../test/shadowFixtures';
import { createChart, setupMockCanvas, setupMockConsole, waitForChartStability } from '../test/utils';

// Hlc and range-area item markers read only series-level marker options, so an item result derives no keys there.
const SERIES_TYPES = ['line', 'area'] as const;

describe('marker item styler derived style keys', () => {
    setupMockConsole();
    setupMockCanvas();

    let chart: AgChartInstance | undefined;
    afterEach(() => {
        chart?.destroy();
        chart = undefined;
    });

    /** The params the tooltip renderer of the first series receives for the item at `datumIndex`. */
    function tooltipParams(datumIndex: number, received: object[]) {
        received.length = 0;
        getSeriesAt(chart!).getTooltipContent(datumIndex, undefined);
        expect(received).toHaveLength(1);
        return received[0];
    }

    function tooltipRenderer(received: object[]) {
        return {
            renderer: (params: object) => {
                received.push(params);
                return {};
            },
        };
    }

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

    it.each(SERIES_TYPES)('%s: the tooltip renderer receives the style the marker is drawn with', async (type) => {
        const received: object[] = [];
        const [, styled] = await markers(type, {}, { tooltip: tooltipRenderer(received) });
        expect(tooltipParams(1, received)).toMatchObject({ stroke: 'red', strokeWidth: styled.strokeWidth });
    });

    it('scatter: the tooltip of a hovered item reads the series styler in the highlight state it is drawn in', async () => {
        const received: object[] = [];
        chart = await createChart({
            data: XY_DATA,
            animation: { enabled: false },
            series: [
                {
                    type: 'scatter',
                    xKey: 'x',
                    yKey: 'y',
                    fill: 'blue',
                    styler: ({ highlightState }) => (highlightState === 'none' ? { fill: 'red' } : {}),
                    tooltip: tooltipRenderer(received),
                },
            ],
        });
        expect(tooltipParams(1, received)).toMatchObject({ fill: 'red' });

        await hoverDatum(chart, 0, 1);
        expect(tooltipParams(1, received)).toMatchObject({ fill: 'blue' });
    });

    it.each(SERIES_TYPES)('%s: a stroke from an item styler keeps the marker strokeWidth option', async (type) => {
        const [plain, styled] = await markers(type, { strokeWidth: 4 });
        expect(styled.strokeWidth).toBe(4);
        expect(plain.strokeWidth).toBe(4);
    });

    it.each(['scatter', 'bubble'] as const)(
        '%s: a strokeWidth from an item styler scales the named lineDash',
        async (type) => {
            const received: object[] = [];
            const created = await createChart({
                data: XY_DATA,
                animation: { enabled: false },
                series: [
                    {
                        type,
                        xKey: 'x',
                        yKey: 'y',
                        ...(type === 'bubble' ? { sizeKey: 'size' } : {}),
                        lineDash: 'dash',
                        itemStyler: ({ datum }: { datum: { x: number } }) => (datum.x === 2 ? { strokeWidth: 4 } : {}),
                        tooltip: tooltipRenderer(received),
                    },
                ],
            } as AgChartOptions);
            chart = created;
            const nodes = getSeriesSelectionNodes<Marker<{ datum: { x: number } }>>(created, 'datumSelection');
            const plain = nodes.find((node) => node.datum.datum.x === 1)!;
            const styled = nodes.find((node) => node.datum.datum.x === 2)!;
            expect(styled.strokeWidth).toBe(4);
            expect(styled.lineDash).toEqual(plain.lineDash!.map((dash) => dash * 4));
            expect(tooltipParams(styled.datum.datumIndex, received)).toMatchObject({
                strokeWidth: 4,
                lineDash: styled.lineDash,
            });
        }
    );
});
