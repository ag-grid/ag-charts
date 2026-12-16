import { afterEach, describe, expect, it } from 'vitest';

import type { AgChartInstance, AgChartOptions } from 'ag-charts-types';

import type { Marker } from '../marker/marker';
import { hoverDatum } from '../test/glowRender';
import { getSeriesAt, getSeriesSelectionNodes } from '../test/seriesAccessors';
import { XY_DATA } from '../test/shadowFixtures';
import { createChart, setupMockCanvas, setupMockConsole } from '../test/utils';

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

    const secondStroke = ({ xValue }: { xValue: number }) => (xValue === 2 ? { stroke: 'red' } : {});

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

    async function markers(series: object) {
        chart = await createChart({
            data: XY_DATA,
            animation: { enabled: false },
            series: [{ xKey: 'x', yKey: 'y', ...series }],
        } as AgChartOptions);
        return getSeriesSelectionNodes<Marker<{ datum: { x: number }; datumIndex: number }>>(chart, 'datumSelection');
    }

    it.each(SERIES_TYPES)(
        '%s: a stroke from an item styler gives the marker the strokeWidth its theme gives a stroke',
        async (type) => {
            const [plain, styled] = await markers({ type, marker: { enabled: true, itemStyler: secondStroke } });
            expect(styled.stroke).toBe('red');
            expect([plain.strokeWidth, styled.strokeWidth]).toEqual([0, 1]);
        }
    );

    it.each(SERIES_TYPES)(
        '%s: a series styler that sets only a marker fill keeps the strokeWidth a stroke from an item styler gives',
        async (type) => {
            const [plain, styled] = await markers({
                type,
                styler: () => ({ marker: { fill: 'blue' } }),
                marker: { enabled: true, itemStyler: secondStroke },
            });
            expect(styled.fill).toBe('blue');
            expect([plain.strokeWidth, styled.strokeWidth]).toEqual([0, 1]);
        }
    );

    it.each(SERIES_TYPES)(
        '%s: every marker stroked by an item styler under a series styler takes the theme strokeWidth',
        async (type) => {
            const nodes = await markers({
                type,
                styler: () => ({ marker: { fill: 'blue' } }),
                marker: { enabled: true, itemStyler: () => ({ stroke: 'red' }) },
            });
            expect(nodes.map((m) => m.strokeWidth)).toEqual(XY_DATA.map(() => 1));
        }
    );

    it.each(SERIES_TYPES)('%s: the tooltip renderer receives the style the marker is drawn with', async (type) => {
        const received: object[] = [];
        await markers({
            type,
            marker: { enabled: true, itemStyler: secondStroke },
            tooltip: tooltipRenderer(received),
        });
        expect(tooltipParams(1, received)).toMatchObject({ stroke: 'red', strokeWidth: 1 });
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
        const [plain, styled] = await markers({
            type,
            marker: { enabled: true, strokeWidth: 4, itemStyler: secondStroke },
        });
        expect([plain.strokeWidth, styled.strokeWidth]).toEqual([4, 4]);
    });

    const secondWidth = ({ datum }: { datum: { x: number } }) => (datum.x === 2 ? { strokeWidth: 4 } : {});

    it('scatter: a strokeWidth from an item styler scales the named lineDash', async () => {
        const received: object[] = [];
        const nodes = await markers({
            type: 'scatter',
            lineDash: 'dash',
            itemStyler: secondWidth,
            tooltip: tooltipRenderer(received),
        });
        const styled = nodes.find((node) => node.datum.datum.x === 2)!;
        expect([styled.strokeWidth, styled.lineDash]).toEqual([4, [12, 8]]);
        expect(tooltipParams(styled.datum.datumIndex, received)).toMatchObject({ strokeWidth: 4, lineDash: [12, 8] });
    });

    it('bubble: a strokeWidth from an item styler scales the named lineDash', async () => {
        const received: object[] = [];
        const nodes = await markers({
            type: 'bubble',
            sizeKey: 'size',
            lineDash: 'dash',
            itemStyler: secondWidth,
            tooltip: tooltipRenderer(received),
        });
        const styled = nodes.find((node) => node.datum.datum.x === 2)!;
        expect([styled.strokeWidth, styled.lineDash]).toEqual([4, [12, 8]]);
        expect(tooltipParams(styled.datum.datumIndex, received)).toMatchObject({ strokeWidth: 4, lineDash: [12, 8] });
    });
});
