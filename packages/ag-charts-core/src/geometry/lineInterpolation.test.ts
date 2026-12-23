import { type Span, clipSpanX } from './lineInterpolation';

describe('lineInterpolation', () => {
    describe('clipSpanX', () => {
        it('Should clip a linear span', () => {
            const out = clipSpanX(
                {
                    type: 'linear',
                    moveTo: true,
                    x0: 2,
                    y0: 3,
                    x1: 7,
                    y1: 8,
                },
                3,
                6
            );

            expect(out).toEqual({
                type: 'linear',
                moveTo: true,
                x0: 3,
                y0: 4,
                x1: 6,
                y1: 7,
            });
        });

        it('Should clip a step span before stepX', () => {
            const out = clipSpanX(
                {
                    type: 'step',
                    moveTo: true,
                    x0: 2,
                    y0: 3,
                    x1: 7,
                    y1: 8,
                    stepX: 5,
                },
                3,
                4
            );

            expect(out).toEqual({
                type: 'step',
                moveTo: true,
                x0: 3,
                y0: 3,
                x1: 4,
                y1: 3,
                stepX: 4,
            });
        });

        it('Should clip a step span after stepX', () => {
            const out = clipSpanX(
                {
                    type: 'step',
                    moveTo: true,
                    x0: 2,
                    y0: 3,
                    x1: 7,
                    y1: 8,
                    stepX: 5,
                },
                6,
                7
            );

            expect(out).toEqual({
                type: 'step',
                moveTo: true,
                x0: 6,
                y0: 8,
                x1: 7,
                y1: 8,
                stepX: 6,
            });
        });

        it('Should clip a step span containing stepX', () => {
            const out = clipSpanX(
                {
                    type: 'step',
                    moveTo: true,
                    x0: 2,
                    y0: 3,
                    x1: 7,
                    y1: 8,
                    stepX: 5,
                },
                4,
                6
            );

            expect(out).toEqual({
                type: 'step',
                moveTo: true,
                x0: 4,
                y0: 3,
                x1: 6,
                y1: 8,
                stepX: 5,
            });
        });

        it('Should clip a cubic span', () => {
            const out = clipSpanX(
                {
                    type: 'cubic',
                    moveTo: true,
                    cp0x: 2,
                    cp0y: 3,
                    cp1x: 4,
                    cp1y: 3,
                    cp2x: 5,
                    cp2y: 8,
                    cp3x: 7,
                    cp3y: 8,
                },
                4,
                5
            );

            expect(out).toEqual({
                type: 'cubic',
                moveTo: true,
                // These values were confirmed in Figma
                cp0x: 3.9996138532587793,
                cp0y: 4.684059639956104,
                cp1x: 4.336630833917063,
                cp1y: 5.209700878594312,
                cp2x: 4.662837504693517,
                cp2y: 5.78939366664167,
                cp3x: 4.999842873879458,
                cp3y: 6.315092962641593,
            });
        });

        it.each([
            { name: 'within inner segments', start: { x: 3, y: 3 }, end: { x: 7, y: 5 }, midPoints: [{ x: 5, y: 1 }] },
            {
                name: 'within the end segments',
                start: { x: 1, y: 2 },
                end: { x: 9, y: 5 },
                midPoints: [
                    { x: 2, y: 4 },
                    { x: 5, y: 1 },
                    { x: 8, y: 7 },
                ],
            },
            { name: 'on midpoints', start: { x: 2, y: 4 }, end: { x: 8, y: 7 }, midPoints: [{ x: 5, y: 1 }] },
            { name: 'within one segment', start: { x: 6, y: 3 }, end: { x: 7, y: 5 }, midPoints: [] },
        ])('Should clip a multi-line span $name in both directions', ({ start, end, midPoints }) => {
            const points = [
                { x: 0, y: 0 },
                { x: 2, y: 4 },
                { x: 5, y: 1 },
                { x: 8, y: 7 },
                { x: 10, y: 3 },
            ];
            const multiLine = (p: typeof points): Span => ({
                type: 'multi-line',
                moveTo: true,
                x0: p[0].x,
                y0: p[0].y,
                x1: p.at(-1)!.x,
                y1: p.at(-1)!.y,
                midPoints: p.slice(1, -1),
            });

            expect(clipSpanX(multiLine(points), start.x, end.x)).toEqual(multiLine([start, ...midPoints, end]));
            expect(clipSpanX(multiLine(points.toReversed()), end.x, start.x)).toEqual(
                multiLine([end, ...midPoints.toReversed(), start])
            );
        });

        it.each([
            {
                name: 'linear',
                span: { type: 'linear', moveTo: true, x0: 10, y0: 10, x1: 0, y1: 0 },
                range: [6, 4],
                expected: { type: 'linear', moveTo: true, x0: 6, y0: 6, x1: 4, y1: 4 },
            },
            {
                name: 'step',
                span: { type: 'step', moveTo: true, x0: 7, y0: 8, x1: 2, y1: 3, stepX: 5 },
                range: [6, 4],
                expected: { type: 'step', moveTo: true, x0: 6, y0: 8, x1: 4, y1: 3, stepX: 5 },
            },
            {
                name: 'cubic',
                span: {
                    type: 'cubic',
                    moveTo: true,
                    cp0x: 7,
                    cp0y: 8,
                    cp1x: 5,
                    cp1y: 8,
                    cp2x: 4,
                    cp2y: 3,
                    cp3x: 2,
                    cp3y: 3,
                },
                range: [5, 4],
                expected: {
                    type: 'cubic',
                    moveTo: true,
                    cp0x: 4.999842873879458,
                    cp0y: 6.315092962641593,
                    cp1x: 4.662837504693517,
                    cp1y: 5.78939366664167,
                    cp2x: 4.336630833917063,
                    cp2y: 5.209700878594312,
                    cp3x: 3.9996138532587793,
                    cp3y: 4.684059639956104,
                },
            },
            {
                name: 'multi-line',
                span: {
                    type: 'multi-line',
                    moveTo: true,
                    x0: 10,
                    y0: 10,
                    x1: 0,
                    y1: 0,
                    midPoints: [
                        { x: 8, y: 8 },
                        { x: 5, y: 5 },
                        { x: 2, y: 2 },
                    ],
                },
                range: [6, 4],
                expected: {
                    type: 'multi-line',
                    moveTo: true,
                    x0: 6,
                    y0: 6,
                    x1: 4,
                    y1: 4,
                    midPoints: [{ x: 5, y: 5 }],
                },
            },
        ] satisfies { name: string; span: Span; range: [number, number]; expected: Span }[])(
            'Should keep a right-to-left $name span right-to-left',
            ({ span, range, expected }) => {
                expect(clipSpanX(span, range[0], range[1])).toEqual(expected);
            }
        );
    });
});
