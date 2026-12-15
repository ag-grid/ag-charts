import { afterEach, describe, expect, it } from 'vitest';

import type { AgChartInstance } from 'ag-charts-types';

import type { Marker } from '../marker/marker';
import { getSeriesSelectionNodes } from '../test/seriesAccessors';
import { XY_DATA } from '../test/shadowFixtures';
import { createChart, setupMockCanvas, setupMockConsole } from '../test/utils';

// Area, hlc and range-area pass their styled marker as one base, which keeps derived keys out until they use a style view.
describe('marker item styler derived style keys', () => {
    setupMockConsole();
    setupMockCanvas();

    let chart: AgChartInstance | undefined;
    afterEach(() => {
        chart?.destroy();
        chart = undefined;
    });

    const secondStroke = ({ xValue }: { xValue: number }) => (xValue === 2 ? { stroke: 'red' } : {});

    async function lineMarkers(series: object) {
        chart = await createChart({
            data: XY_DATA,
            animation: { enabled: false },
            series: [{ type: 'line', xKey: 'x', yKey: 'y', ...series }],
        });
        return getSeriesSelectionNodes<Marker>(chart, 'datumSelection');
    }

    it('a stroke from an item styler gives the marker the strokeWidth its theme gives a stroke', async () => {
        const [plain, styled] = await lineMarkers({ marker: { enabled: true, itemStyler: secondStroke } });
        expect(styled.stroke).toBe('red');
        expect([plain.strokeWidth, styled.strokeWidth]).toEqual([0, 1]);
    });

    it('a series styler that sets only a marker fill keeps the strokeWidth a stroke from an item styler gives', async () => {
        const [plain, styled] = await lineMarkers({
            styler: () => ({ marker: { fill: 'blue' } }),
            marker: { enabled: true, itemStyler: secondStroke },
        });
        expect(styled.fill).toBe('blue');
        expect([plain.strokeWidth, styled.strokeWidth]).toEqual([0, 1]);
    });

    it('every marker stroked by an item styler under a series styler takes the theme strokeWidth', async () => {
        const markers = await lineMarkers({
            styler: () => ({ marker: { fill: 'blue' } }),
            marker: { enabled: true, itemStyler: () => ({ stroke: 'red' }) },
        });
        expect(markers.map((m) => m.strokeWidth)).toEqual(XY_DATA.map(() => 1));
    });

    it('a stroke from an item styler keeps the marker strokeWidth option', async () => {
        const [plain, styled] = await lineMarkers({
            marker: { enabled: true, strokeWidth: 4, itemStyler: secondStroke },
        });
        expect([plain.strokeWidth, styled.strokeWidth]).toEqual([4, 4]);
    });
});
