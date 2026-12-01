import { describe, expect, it, onTestFinished, vi } from 'vitest';

import { Logger } from 'ag-charts-core';

import { CssColorResolver, isCssColorExpression } from './cssColorResolver';
import { mockCssColors } from './test/moduleAccessors';

describe('CssColorResolver', () => {
    const attachedContainer = () => {
        const container = document.createElement('div');
        document.body.append(container);
        onTestFinished(() => container.remove());
        return container;
    };
    const createResolver = (container: HTMLElement) => {
        const logger = new Logger();
        const warnOnce = vi.spyOn(logger, 'warnOnce').mockImplementation(() => {});
        const resolver = new CssColorResolver(container);
        return { resolver, warnOnce, resolve: (expression: string) => resolver.resolve(expression, logger) };
    };

    it.each([
        ['var(--brand)', true],
        ['VAR( --brand )', true],
        ['color-mix(in srgb, var(--brand), white)', true],
        ['var(--ag-charts-accent-color)', true],
        ['#ff0000', false],
        ['variable', false],
    ])('isCssColorExpression(%s) is %s', (value, expected) => {
        expect(isCssColorExpression(value)).toBe(expected);
    });

    it('asks the browser once per expression across passes, and reports one with no colour once a pass', () => {
        const probe = mockCssColors({ 'var(--brand)': 'rgb(0, 255, 0)' });
        const { resolver, warnOnce, resolve } = createResolver(attachedContainer());
        const expressions = ['var(--brand)', 'var(--missing)', 'var(--brand)', 'var(--missing)'];

        expect(expressions.map(resolve)).toEqual(['rgb(0, 255, 0)', undefined, 'rgb(0, 255, 0)', undefined]);
        resolver.beginPass();
        expect(expressions.map(resolve)).toEqual(['rgb(0, 255, 0)', undefined, 'rgb(0, 255, 0)', undefined]);

        expect(probe).toHaveBeenCalledTimes(2);
        expect(resolver.watched()).toEqual(['var(--brand)', 'var(--missing)']);
        expect(resolver.version).toBe(2);
        const warning = ['CSS property [var(--missing)] is not a valid color, ignoring.'];
        expect(warnOnce.mock.calls).toEqual([warning, warning]);
    });

    it('treats a colour the canvas cannot parse as having no colour', () => {
        mockCssColors({ 'var(--x)': 'lch(50% 70 40)' });
        const { warnOnce, resolve } = createResolver(attachedContainer());

        expect(resolve('var(--x)')).toBeUndefined();
        expect(warnOnce).toHaveBeenCalledTimes(1);
    });

    it("leaves a valid value that uses the chart's own variables as text, and rejects an invalid one", () => {
        mockCssColors({ 'var(--ag-charts-accent-color)': 'rgb(2, 3, 1)' });
        const { resolver, warnOnce, resolve } = createResolver(attachedContainer());

        expect(resolve('var(--ag-charts-accent-color)')).toBe('var(--ag-charts-accent-color)');
        expect(resolve('var(--ag-charts-accent-color) red')).toBeUndefined();
        expect(resolver.watched()).toEqual(['var(--ag-charts-accent-color) red']);
        expect(warnOnce.mock.calls).toEqual([
            ['CSS property [var(--ag-charts-accent-color) red] is not a valid color, ignoring.'],
        ]);
    });

    it('defers an expression on a detached container, without asking the browser or warning', () => {
        const probe = mockCssColors({ 'var(--brand)': 'rgb(0, 255, 0)' });
        const container = document.createElement('div');
        const { resolver, warnOnce, resolve } = createResolver(container);

        expect([resolve('var(--brand)'), resolve('var(--brand)')]).toEqual([undefined, undefined]);
        expect(resolver.deferredExpressions()).toEqual(['var(--brand)']);
        expect(resolver.version).toBe(1);
        expect(probe).not.toHaveBeenCalled();
        expect(warnOnce).not.toHaveBeenCalled();

        document.body.append(container);
        onTestFinished(() => container.remove());
        expect(resolve('var(--brand)')).toBe('rgb(0, 255, 0)');
        expect(resolver.deferredExpressions()).toEqual([]);
    });
});
