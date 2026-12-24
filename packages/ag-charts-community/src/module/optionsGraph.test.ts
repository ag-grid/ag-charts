import { describe, expect, it } from 'vitest';

import { type PlainObject, markThemeOperators } from 'ag-charts-core';
import { expectWarningsCalls, setupMockConsole, testLogger } from 'ag-charts-test';

import { getChartTheme } from '../chart/mapping/themes';
import { setAgChartsDebug } from '../chart/test/seriesAccessors';
import { CssColorResolver } from './cssColorResolver';
import { OptionsGraph, type PartialDerivation, createOptionsGraph } from './optionsGraph';
import { mergeThemeValues } from './optionsGraphOperations';
import { mockCssColors } from './test/moduleAccessors';

function prepareOptions(options: PlainObject) {
    return {
        axes: {
            x: { type: 'category', position: 'bottom' },
            y: { type: 'number', position: 'left' },
        },
        series: [{ type: 'line', data: [] }],
        ...options,
    };
}

describe('OptionsGraph', () => {
    setupMockConsole();

    describe('theme operators cannot read host pass-through branches', () => {
        const secret = 's3cr3t';
        const withHostData = () =>
            prepareOptions({
                data: [{ secret }],
                series: [{ type: 'line', data: [{ secret }] }],
                context: { secret },
                topology: { secret },
            });

        it.each([
            ['root data', '/data/0/secret'],
            ['series data', '/series/0/data/0/secret'],
            ['context', '/context/secret'],
            ['topology', '/topology/secret'],
        ])('$path into %s does not resolve', (_name, path) => {
            const overrides = { line: { title: { text: { $path: path } } } };
            const options = new OptionsGraph({}, withHostData(), undefined, {}, {}, overrides).resolve(testLogger);

            expect(options.title?.text).toBeUndefined();
        });

        it.each(['$merge', '$clone'])('%s of a $path into host data does not graft the data row', (operator) => {
            const overrides = { line: { title: { [operator]: { $path: '/series/0/data/0' } } } };
            const options = new OptionsGraph({}, withHostData(), undefined, {}, {}, overrides).resolve(testLogger);

            expect(options.title).toBeUndefined();
        });

        it('$isUserOption cannot probe a host pass-through key', () => {
            const overrides = {
                line: { title: { text: { $if: [{ $isUserOption: '/series/0/data/0/secret' }, 'leaked', 'safe'] } } },
            };
            const options = new OptionsGraph({}, withHostData(), undefined, {}, {}, overrides).resolve(testLogger);

            expect(options.title?.text).toBe('safe');
        });

        it('a theme operator still resolves a legitimate option path', () => {
            const userOptions = prepareOptions({ subtitle: { text: 'hello' } });
            const overrides = { line: { title: { text: { $path: '/subtitle/text' } } } };
            const options = new OptionsGraph({}, userOptions, undefined, {}, {}, overrides).resolve(testLogger);

            expect(options.title?.text).toBe('hello');
        });
    });

    describe('user option operators', () => {
        const ignoredWarning = (path: string) =>
            `AG Charts - Theme operators are only supported in themes, ignoring [${path}].`;

        it('should not interpret private operators in user options', () => {
            const userOptions = prepareOptions({
                subtitle: { text: 'secret' },
                title: { text: { $path: '/subtitle/text' } },
                footnote: { $path: '/subtitle' },
                items: [{ $path: '/subtitle/text' }, { text: { $if: [true, { $path: '/subtitle/text' }, 'no'] } }],
            });
            const options = new OptionsGraph({}, userOptions).resolve(testLogger);

            expect(options).toEqual({
                subtitle: { text: 'secret' },
                axes: expect.any(Object),
                series: expect.any(Array),
            });
            expectWarningsCalls().toStrictEqual([
                [ignoredWarning('title.text')],
                [ignoredWarning('footnote')],
                [ignoredWarning('items.0')],
                [ignoredWarning('items.1.text')],
            ]);
        });

        it('should interpret public operators and operators marked as from a theme in user options', () => {
            const marked = { $path: '/subtitle/text' };
            markThemeOperators(marked);
            const params = { accentColor: 'red' };
            const userOptions = prepareOptions({
                subtitle: { text: 'secret' },
                title: { text: marked, color: { ref: 'accentColor' } },
            });
            const options = new OptionsGraph({}, userOptions, params).resolve(testLogger);

            expect(options.title).toStrictEqual({ text: 'secret', color: 'red' });
        });

        it('should interpret operators in a literal theme operand of $merge or $clone', () => {
            const overrides = {
                line: {
                    title: { $merge: [{ text: { $ref: 'foo' } }, { color: 'red' }] },
                    footnote: { $clone: { text: { $ref: 'foo' } } },
                },
            };
            const options = new OptionsGraph({}, prepareOptions({}), { foo: 'bar' }, {}, {}, overrides).resolve(
                testLogger
            );

            expect(options.title).toStrictEqual({ text: 'bar', color: 'red' });
            expect(options.footnote).toStrictEqual({ text: 'bar' });
        });

        it('should not interpret operators in user values grafted by $applyPadding and $applyCycle', () => {
            const themeConfig = {
                line: {
                    padding: { $applyPadding: 4 },
                    items: { $applyCycle: [[]] },
                },
            };
            const userOptions = prepareOptions({
                subtitle: { text: 'secret' },
                padding: { top: { $path: '/subtitle/text' } },
                items: [{ text: { $path: '/subtitle/text' } }],
            });
            const options = new OptionsGraph(themeConfig, userOptions).resolve(testLogger);

            expect(options.padding).toStrictEqual({ top: 4, right: 4, bottom: 4, left: 4 });
            expect(options.items).toBeUndefined();
            expectWarningsCalls().toStrictEqual([[ignoredWarning('padding.top')], [ignoredWarning('items.0.text')]]);
        });

        it('should not interpret private operators in partial options', () => {
            const graph = new OptionsGraph({}, prepareOptions({ subtitle: { text: 'secret' } }));
            graph.resolve(testLogger);

            const partial = graph.resolvePartial(testLogger, ['series', '0'], {
                stroke: { $path: '/subtitle/text' },
                fill: 'blue',
            });

            expect(partial).toStrictEqual({ fill: 'blue' });
            expectWarningsCalls().toStrictEqual([[ignoredWarning('series.0.stroke')]]);
        });
    });

    it('should merge chart defaults and user options', () => {
        const themeConfig = {
            line: {
                title: { text: 'Default Title', spacing: 20 },
                legend: { enabled: true, label: { enabled: true, text: 'Default Legend' } },
            },
        };
        const userOptions = prepareOptions({
            title: { text: 'User Options Title' },
            legend: { label: { enabled: false } },
        });
        const options = new OptionsGraph(themeConfig, userOptions).resolve(testLogger);
        expect(options).toStrictEqual({
            title: { text: 'User Options Title', spacing: 20 },
            legend: { enabled: true, label: { enabled: false, text: 'Default Legend' } },
            axes: expect.any(Object),
            series: expect.any(Array),
        });
    });

    it('should prioritise user options', () => {
        const themeConfig = {
            line: {
                one: 'default-value',
                two: 'default-value',
                three: 'default-value',
            },
        };
        const userOptions = prepareOptions({
            two: undefined,
            three: 'user-value',
        });
        const options = new OptionsGraph(themeConfig, userOptions).resolve(testLogger);
        expect(options).toStrictEqual({
            one: 'default-value',
            two: undefined,
            three: 'user-value',
            axes: expect.any(Object),
            series: expect.any(Array),
        });
    });

    it('should auto-enable modules configured by the user', () => {
        const themeConfig = {
            line: {
                title: {
                    enabled: false,
                    text: 'Default Title',
                    spacing: { $if: [{ $path: '../legend/enabled' }, 10, 20] },
                },
                subtitle: { enabled: false, text: 'Default Subtitle' },
                legend: { enabled: false, label: { enabled: false, text: 'Default Legend' } },
                axes: {
                    time: { title: { enabled: false, text: 'Default Title' } },
                    number: { title: { _enabledFromTheme: true, enabled: false, text: 'Default Title' } },
                },
            },
        };
        const userOptions = prepareOptions({
            title: {},
            legend: { label: { text: 'User Options Legend' } },
            axes: {
                x: { type: 'time' },
                xSecondary: { type: 'time', title: { text: 'Time Title' } },
                y: { type: 'number', title: { text: 'Number Title' } },
            },
        });
        const options = new OptionsGraph(themeConfig, userOptions).resolve(testLogger);
        expect(options).toStrictEqual({
            title: { enabled: true, text: 'Default Title', spacing: 10 },
            subtitle: { enabled: false, text: 'Default Subtitle' },
            legend: { enabled: true, label: { enabled: true, text: 'User Options Legend' } },
            axes: {
                x: { type: 'time', title: { enabled: false, text: 'Default Title' } },
                xSecondary: { type: 'time', title: { enabled: true, text: 'Time Title' } },
                y: { type: 'number', title: { enabled: false, text: 'Number Title' } },
            },
            series: expect.any(Array),
        });
    });

    it('should auto-enable label border from a user object', () => {
        const themeConfig = {
            line: {
                label: { enabled: false, border: { enabled: false } },
            },
        };

        const autoEnabled = new OptionsGraph(
            themeConfig,
            prepareOptions({ label: { border: { strokeWidth: 5 } } })
        ).resolve(testLogger) as { label: { border: { enabled: boolean; strokeWidth: number } } };
        expect(autoEnabled.label.border).toStrictEqual({ enabled: true, strokeWidth: 5 });

        const explicitOff = new OptionsGraph(
            themeConfig,
            prepareOptions({ label: { border: { enabled: false, strokeWidth: 5 } } })
        ).resolve(testLogger) as { label: { border: { enabled: boolean; strokeWidth: number } } };
        expect(explicitOff.label.border).toStrictEqual({ enabled: false, strokeWidth: 5 });
    });

    it('should replace default strings with user objects', () => {
        const themeConfig = {
            line: {
                one: 'default-value',
            },
        };
        const userOptions = prepareOptions({
            one: { child: 'child-value' },
        });
        const options = new OptionsGraph(themeConfig, userOptions).resolve(testLogger);
        expect(options).toStrictEqual({
            one: { child: 'child-value' },
            axes: expect.any(Object),
            series: expect.any(Array),
        });
    });

    describe('resolvePartial derivation', () => {
        const themeConfig = {
            line: {
                series: {
                    strokeWidth: 2,
                    stroke: 'red',
                    size: { $if: [{ $eq: [{ $path: './strokeWidth' }, 2] }, 5, 1] },
                    opacity: { $path: './size' },
                    fill: { $isUserOption: ['./stroke', 'blue', 'green'] },
                },
            },
        };
        const graph = new OptionsGraph(themeConfig, prepareOptions({}));
        graph.resolve(testLogger);

        it.each([
            ['a key that reads a given option through $path', ['size'], { strokeWidth: 3 }, true],
            ['a key that reads a given option through another key', ['opacity'], { strokeWidth: 3 }, true],
            ['keys that do not read a given option', ['stroke', 'fill'], { strokeWidth: 3 }, false],
            ['a key that reads only whether a given option is set', ['fill'], { stroke: 'black' }, false],
        ])('answers %s', (_name, keys, partial, expected) => {
            const derivation: PartialDerivation = { keys };
            graph.resolvePartial(testLogger, ['series', '0'], partial, { pick: false, derivation });
            expect(derivation.derives === true).toBe(expected);
        });

        it('answers from the cache as from the graph', () => {
            const first: PartialDerivation = { keys: ['size'] };
            const second: PartialDerivation = { keys: ['size'] };
            graph.resolvePartial(testLogger, ['series', '0'], { strokeWidth: 4 }, { pick: false, derivation: first });
            graph.resolvePartial(testLogger, ['series', '0'], { strokeWidth: 4 }, { pick: false, derivation: second });
            expect([first.derives, second.derives]).toEqual([true, true]);
        });
    });

    describe('resolvePartial isolation', () => {
        const themeConfig = {
            line: {
                subtitle: { text: 'theme', fontSize: 9 },
                title: { $merge: [{ $path: '/subtitle' }] },
                series: { stroke: 'red', marker: { stroke: { $path: '/series/0/stroke' } } },
            },
        };

        it('leaves the resolved options as they were', () => {
            const graph = new OptionsGraph(themeConfig, prepareOptions({}));
            const options = graph.resolve(testLogger);
            const partial: PlainObject | undefined = graph.resolvePartial(
                testLogger,
                ['series', '0'],
                { stroke: 'black' },
                { pick: false }
            );

            expect(partial?.marker).toEqual({ stroke: 'black' });
            expect(options.series[0]).toMatchObject({ stroke: 'red', marker: { stroke: 'red' } });
        });

        it('keeps the user options over what the theme grafts', () => {
            const graph = new OptionsGraph(themeConfig, prepareOptions({ title: { text: 'user' } }));
            graph.resolve(testLogger);

            expect(graph.resolvePartial(testLogger, ['title'], { fontSize: 3 }, { pick: false })).toMatchObject({
                text: 'user',
                fontSize: 3,
            });
        });

        it('reads an option again once the theme has grafted the item value onto it', () => {
            const graph = new OptionsGraph(
                {
                    line: {
                        series: {
                            // Reads the label colour before the label has merged in the item's own.
                            size: { $if: [{ $path: './label/color' }, 2, 0] },
                            label: {
                                $merge: [
                                    { $path: '/series/0/itemLabel' },
                                    { border: { $path: './color' }, color: 'grey' },
                                ],
                            },
                        },
                    },
                },
                prepareOptions({})
            );
            graph.resolve(testLogger);
            const partial: PlainObject | undefined = graph.resolvePartial(
                testLogger,
                ['series', '0'],
                { itemLabel: { color: 'blue' } },
                { pick: false }
            );

            expect(partial?.label).toEqual({ border: 'blue', color: 'blue' });
        });
    });

    it('should resolve options', () => {
        const themeConfig = {
            bar: {
                background: { $ref: 'backgroundColor' },
                foreground: { $ref: 'foregroundColor' },
                series: {
                    fill: { $palette: 'fill' },
                    label: {
                        color: {
                            $if: [
                                {
                                    $or: [
                                        { $eq: [{ $path: './placement' }, 'outside-start'] },
                                        { $eq: [{ $path: './placement' }, 'outside-end'] },
                                    ],
                                },
                                'black',
                                'white',
                            ],
                        },
                        placement: 'inside-center',
                    },
                },
            },
            line: {
                background: { $ref: 'foregroundColor' },
                foreground: { $ref: 'backgroundColor' },
                legend: {
                    position: 'bottom',
                    orientation: {
                        $if: [
                            {
                                $or: [
                                    { $eq: [{ $path: './position' }, 'left'] },
                                    { $eq: [{ $path: './position' }, 'right'] },
                                ],
                            },
                            'vertical',
                            'horizontal',
                        ],
                    },
                    spacing: 30,
                },
                axes: {
                    number: {
                        title: {
                            text: 'Number Axis',
                        },
                        line: {
                            stroke: { $ref: 'axisLineColor' },
                        },
                    },
                    category: {
                        title: {
                            text: 'Category Axis',
                        },
                        line: {
                            stroke: { $ref: 'axisLineColor' },
                        },
                    },
                },
                series: {
                    stroke: { $palette: 'fill' },
                },
            },
        };

        const params = {
            backgroundColor: 'white',
            foregroundColor: 'black',
            axisLineColor: 'grey',
        };

        const palette = {
            fills: ['red', 'green', 'blue'],
        };

        const userOptions = prepareOptions({
            title: 'User Options',
            background: 'grey',
            legend: { position: 'left' },
            series: [
                { type: 'line', stroke: 'purple' },
                { type: 'bar', label: { placement: 'outside-start' } },
                { type: 'bar' },
            ],
        });

        const options = new OptionsGraph(themeConfig, userOptions, params, params, palette).resolve(testLogger);
        expect(options).toStrictEqual({
            title: 'User Options', // from user options
            background: 'grey', // from user options
            foreground: 'white', // from first series' chart defaults
            legend: {
                position: 'left',
                orientation: 'vertical',
                spacing: 30,
            },
            axes: {
                y: { type: 'number', position: 'left', title: { text: 'Number Axis' }, line: { stroke: 'grey' } },
                x: { type: 'category', position: 'bottom', title: { text: 'Category Axis' }, line: { stroke: 'grey' } },
            },
            series: [
                {
                    type: 'line',
                    stroke: 'purple', // from user options
                },
                {
                    type: 'bar',
                    fill: 'green', // from series defaults by type
                    label: {
                        color: 'black', // from series defaults by type with user options `placement`
                        placement: 'outside-start', // from user options
                    },
                },
                {
                    type: 'bar',
                    fill: 'blue', // from series defaults by type
                    label: {
                        color: 'white', // from series defaults by type with default options `placement`
                        placement: 'inside-center', // from series defaults by type
                    },
                },
            ],
        });
    });

    it.fails('fails to handle merging objects with operations that resolve to objects', () => {
        const themeConfig = {
            line: {
                item: {
                    one: 'default-one',
                    two: 'default-two',
                },
            },
        };
        const overrides = {
            line: {
                other: {
                    one: 'other-one',
                    three: 'other-three',
                },
            },
        };
        const userOptions = prepareOptions({
            item: { $path: '/other' },
        });
        const options = new OptionsGraph(themeConfig, userOptions, {}, {}, overrides).resolve(testLogger);
        expect(options).toStrictEqual({
            item: {
                one: 'other-one',
                two: 'default-two',
                three: 'other-three',
            },
            other: {
                one: 'other-one',
                three: 'other-three',
            },
            axes: expect.any(Object),
            series: expect.any(Array),
        });
    });

    describe('chart operations', () => {
        describe('$lightDark', () => {
            const themeConfig = {
                line: {
                    one: { $lightDark: ['light', 'dark'] },
                    two: { $lightDark: [{ child: 'light-child' }, { child: 'dark-child', other: 'dark-other' }] },
                    three: { $ref: 'colour' },
                    four: { $if: [true, { $lightDark: ['light-if', 'dark-if'] }, 'no'] },
                    five: { $lightDark: [{ $ref: 'colour' }, { $if: [false, 'yes', 'dark-nested'] }] },
                },
            };
            const params = { colour: { $lightDark: ['light-ref', 'dark-ref'] } };
            const resolveWith = (isDark: boolean) =>
                new OptionsGraph(themeConfig, prepareOptions({}), params, {}, {}, undefined, isDark).resolve(
                    testLogger
                );

            it('should resolve the light branch for a light theme', () => {
                expect(resolveWith(false)).toStrictEqual({
                    one: 'light',
                    two: { child: 'light-child' },
                    three: 'light-ref',
                    four: 'light-if',
                    five: 'light-ref',
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
            });

            it('should resolve the dark branch for a dark theme', () => {
                expect(resolveWith(true)).toStrictEqual({
                    one: 'dark',
                    two: { child: 'dark-child', other: 'dark-other' },
                    three: 'dark-ref',
                    four: 'dark-if',
                    five: 'dark-nested',
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
            });

            const lightDarkOverrides = { common: { title: { text: { $lightDark: ['light', 'dark'] } } } };
            const resolveTitleText = (theme: PlainObject) =>
                createOptionsGraph(getChartTheme(theme), prepareOptions({ series: [{ type: 'line' }] })).resolve(
                    testLogger
                ).title.text;

            it.each([
                ['ag-default', false],
                ['ag-default-dark', true],
                ['ag-financial', false],
                ['ag-financial-dark', true],
                ['ag-material-dark', true],
            ])('should follow the `%s` theme', (themeName, isDark) => {
                const text = resolveTitleText({ baseTheme: themeName, overrides: lightDarkOverrides });
                expect(text).toBe(isDark ? 'dark' : 'light');
            });

            it.each([
                ['ag-default', 'light'],
                ['ag-default-dark', 'dark'],
                ['ag-financial-dark', 'dark'],
            ])('should follow a custom theme with `baseTheme: %s`', (baseTheme, expected) => {
                const text = resolveTitleText({
                    baseTheme,
                    params: { fontSize: 13 },
                    overrides: lightDarkOverrides,
                });
                expect(text).toBe(expected);
            });
        });
    });

    describe('color operations', () => {
        it('should resolve `$mix` operations', () => {
            const themeConfig = {
                line: {
                    fill: { $mix: ['#ffffff', '#000000', 0.5] },
                },
            };
            const options = new OptionsGraph(themeConfig, prepareOptions({})).resolve(testLogger);
            expect(options).toStrictEqual({
                fill: '#808080',
                axes: expect.any(Object),
                series: expect.any(Array),
            });
        });

        it('should resolve `$opacity` operations ', () => {
            const themeConfig = {
                line: {
                    fill: { $opacity: ['#ff0000', 0.5] },
                },
            };
            const options = new OptionsGraph(themeConfig, prepareOptions({})).resolve(testLogger);
            expect(options).toStrictEqual({
                fill: 'rgba(255, 0, 0, 0.5)',
                axes: expect.any(Object),
                series: expect.any(Array),
            });
        });

        describe('$isTransparent', () => {
            const resolveIsTransparent = (value: unknown) =>
                new OptionsGraph({ line: { fill: { $isTransparent: { $ref: 'key' } } } }, prepareOptions({}), {
                    key: value,
                }).resolve(testLogger);

            it.each([
                'transparent',
                'Transparent',
                'transPARent',
                'TRANSPARENT',
                'rgba(0, 0, 0, 0)',
                'rgb(0 0 0 / 0)',
                'rgba(255, 255, 255, 0)',
                '#0000',
                '#00000000',
                '#ffffff00',
                'hsla(0, 0%, 0%, 0)',
            ])('should be true for the fully transparent colour `%s`', (value) => {
                expect(resolveIsTransparent(value)).toStrictEqual({
                    fill: true,
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
            });

            it.each([
                'white',
                'black',
                'rgba(0, 0, 0, 0.5)',
                'rgba(0, 0, 0, 1)',
                '#00000001',
                '#000',
                'not-a-colour',
                'var(--ag-charts-test)',
                '',
            ])('should be false for the colour string `%s`', (value) => {
                expect(resolveIsTransparent(value)).toStrictEqual({
                    fill: false,
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
            });

            it.each([
                ['a number', 0],
                ['a boolean', false],
                ['null', null],
                ['an object', { type: 'gradient', colorStops: [{ color: 'transparent', stop: 0 }] }],
            ])('should be false for %s', (_name, value) => {
                expect(resolveIsTransparent(value)).toStrictEqual({
                    fill: false,
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
            });

            it('should be false for an unset param', () => {
                const options = new OptionsGraph(
                    { line: { fill: { $isTransparent: { $ref: 'missing' } } } },
                    prepareOptions({})
                ).resolve(testLogger);
                expect(options).toStrictEqual({ fill: false, axes: expect.any(Object), series: expect.any(Array) });
            });

            it('should resolve a colour reference to a transparent colour', () => {
                const options = new OptionsGraph(
                    { line: { fill: { $isTransparent: { $ref: 'second' } } } },
                    prepareOptions({}),
                    {
                        first: 'Transparent',
                        second: { $ref: 'first' },
                    }
                ).resolve(testLogger);
                expect(options).toStrictEqual({ fill: true, axes: expect.any(Object), series: expect.any(Array) });
            });

            it('should drop the fill in an `$if` when the param is transparent and keep it otherwise', () => {
                const config = {
                    line: { fill: { $if: [{ $isTransparent: { $ref: 'key' } }, undefined, { $ref: 'key' }] } },
                };
                const transparent = new OptionsGraph(config, prepareOptions({}), { key: 'transPARent' }).resolve(
                    testLogger
                );
                const opaque = new OptionsGraph(config, prepareOptions({}), { key: 'white' }).resolve(testLogger);
                expect(transparent).toStrictEqual(expect.not.objectContaining({ fill: expect.anything() }));
                expect(opaque).toStrictEqual({ fill: 'white', axes: expect.any(Object), series: expect.any(Array) });
            });
        });
    });

    describe('location operations', () => {
        describe('$circular', () => {
            it('should resolve `$circular` operations', () => {
                const themeConfig = {
                    line: {
                        one: {
                            child: {
                                $some: [{ $eq: [{ $path: '/series/$index/fill' }, 'green'] }, { $path: '/series' }],
                            },
                            other: 'one-other-value',
                        },
                        series: {
                            two: { $circular: { $path: '/one/other' } },
                        },
                    },
                };
                const userOptions = prepareOptions({
                    series: [
                        { type: 'line', fill: 'red' },
                        { type: 'line', fill: 'green', fillOpacity: 0.5 },
                    ],
                });
                const options = new OptionsGraph(themeConfig, userOptions).resolve(testLogger);
                expect(options).toStrictEqual({
                    one: {
                        child: true,
                        other: 'one-other-value',
                    },
                    series: [
                        {
                            type: 'line',
                            fill: 'red',
                            two: 'one-other-value',
                        },
                        {
                            type: 'line',
                            fill: 'green',
                            fillOpacity: 0.5,
                            two: 'one-other-value',
                        },
                    ],
                    axes: expect.any(Object),
                });
            });
        });

        describe('$isUserOption', () => {
            const resolveWithMaxWidth = (themeConfig: PlainObject, maxWidth?: number) =>
                new OptionsGraph(themeConfig, prepareOptions(maxWidth === undefined ? {} : { maxWidth })).resolve(
                    testLogger
                );

            it('should resolve omitted branches to the check outcome', () => {
                const themeConfig = {
                    line: {
                        one: { $isUserOption: './maxWidth' },
                        two: { $isUserOption: ['./maxWidth'] },
                        three: { $isUserOption: ['./maxWidth', 2] },
                    },
                };

                expect(resolveWithMaxWidth(themeConfig, 10)).toMatchObject({ one: true, two: true, three: 2 });
                expect(resolveWithMaxWidth(themeConfig)).toMatchObject({ one: false, two: false, three: false });
            });

            it('should resolve an explicit `undefined` branch to `undefined`', () => {
                const themeConfig = { line: { one: { $isUserOption: ['./maxWidth', 2, undefined] } } };

                expect(resolveWithMaxWidth(themeConfig, 10)).toMatchObject({ one: 2 });
                expect(resolveWithMaxWidth(themeConfig)).not.toHaveProperty('one');
            });

            it.each([
                ['without', {}, 0],
                ['with', { strokes: ['red'] }, 2],
            ])(
                'should tell a cycled theme default from a user value in a partial, %s user strokes',
                (_, userStrokes, strokeWidth) => {
                    const themeConfig = {
                        line: {
                            series: {
                                strokes: { $applyCycle: [['blue', 'green']] },
                                strokeWidth: { $isUserOption: ['./strokes/0', 2, 0] },
                            },
                        },
                    };
                    const graph = new OptionsGraph(
                        themeConfig,
                        prepareOptions({ series: [{ type: 'line', ...userStrokes }] })
                    );
                    graph.resolve(testLogger);

                    const partial = graph.resolvePartial(
                        testLogger,
                        ['series', '0'],
                        { fillOpacity: 0.5 },
                        { pick: false }
                    );

                    expect(partial).toMatchObject({ fillOpacity: 0.5, strokeWidth });
                }
            );

            it('should match any path of a path list', () => {
                const themeConfig = {
                    line: {
                        one: { $isUserOption: [['./minWidth', './maxWidth']] },
                        two: { $isUserOption: [['./minWidth', './maxWidth'], 'yes'] },
                        three: { $isUserOption: [['./minWidth', './maxWidth'], 'yes', 'no'] },
                    },
                };

                expect(resolveWithMaxWidth(themeConfig, 10)).toMatchObject({
                    one: true,
                    two: 'yes',
                    three: 'yes',
                });
                expect(resolveWithMaxWidth(themeConfig)).toMatchObject({
                    one: false,
                    two: false,
                    three: 'no',
                });
            });

            it('should consider theme overrides as user options', () => {
                const themeConfig = {
                    bar: {
                        series: {
                            label: {
                                insideStyle: {
                                    color: {
                                        $isUserOption: ['../color', { $path: '../color' }, 'pink'],
                                    },
                                },
                            },
                        },
                    },
                };
                const userOptions = prepareOptions({
                    series: [
                        {
                            type: 'bar',
                            label: { enabled: true },
                        },
                    ],
                });
                const overrides = {
                    bar: {
                        series: {
                            label: {
                                color: 'blue', // This is considered a user option for the purposes of `$isUserOption`.
                            },
                        },
                    },
                };

                const options = new OptionsGraph(themeConfig, userOptions, undefined, {}, {}, overrides).resolve(
                    testLogger
                );
                expect(options).toStrictEqual({
                    series: [
                        {
                            type: 'bar',
                            label: {
                                enabled: true,
                                color: 'blue',
                                insideStyle: { color: 'blue' },
                            },
                        },
                    ],
                    axes: expect.any(Object),
                });
            });

            it.each([
                ['common', { common: { legend: { fill: 'yellow' } } }],
                ['series-type', { bar: { legend: { fill: 'yellow' } } }],
            ])('should consider %s theme overrides of chart-level options as user options', (_, overrides) => {
                const themeConfig = { bar: { legend: { padding: { $isUserOption: ['./fill', 5, 0] } } } };
                const userOptions = prepareOptions({ series: [{ type: 'bar' }] });

                const options = new OptionsGraph(themeConfig, userOptions, undefined, {}, {}, overrides).resolve(
                    testLogger
                );
                expect(options.legend).toStrictEqual({ fill: 'yellow', padding: 5 });
            });
        });

        describe('$palette', () => {
            it('should resolve `$palette` operations', () => {
                const themeConfig = {
                    line: {
                        items: [
                            {
                                fill: { $palette: 'fill' },
                            },
                        ],
                    },
                };
                const palette = {
                    fills: ['red', 'green', 'blue'],
                };
                const options = new OptionsGraph(themeConfig, prepareOptions({}), {}, {}, palette).resolve(testLogger);
                expect(options).toStrictEqual({
                    items: [{ fill: 'red' }],
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
            });

            it('should resolve `$palette` operations', () => {
                const themeConfig = {
                    line: {
                        items: [
                            { fill: { $palette: 'fill' } },
                            { fill: { $palette: 'fill' } },
                            { fill: { $palette: 'fill' } },
                            { fill: { $palette: 'fill' } },
                            { fill: { $palette: 'fill' } },
                            { fill: { $palette: 'fill' } },
                        ],
                    },
                };
                const palette = {
                    fills: ['red', 'green', 'blue'],
                };
                const options = new OptionsGraph(themeConfig, prepareOptions({}), {}, {}, palette).resolve(testLogger);
                expect(options).toStrictEqual({
                    items: [
                        { fill: 'red' },
                        { fill: 'green' },
                        { fill: 'blue' },
                        { fill: 'red' },
                        { fill: 'green' },
                        { fill: 'blue' },
                    ],
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
            });

            it('should resolve `$palette` markerShape by index and wrap', () => {
                const themeConfig = {
                    line: {
                        items: [
                            { shape: { $palette: 'markerShape' } },
                            { shape: { $palette: 'markerShape' } },
                            { shape: { $palette: 'markerShape' } },
                        ],
                    },
                };
                const palette = { markerShapes: ['square', 'triangle'] };
                const options = new OptionsGraph(themeConfig, prepareOptions({}), {}, {}, palette).resolve(testLogger);
                expect(options).toStrictEqual({
                    items: [{ shape: 'square' }, { shape: 'triangle' }, { shape: 'square' }],
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
            });
        });

        describe('$path', () => {
            it('should resolve `$path` operations', () => {
                const themeConfig = {
                    line: {
                        key: 'key-value',
                        parent: { child: 'child-value' },
                    },
                };
                const overrides = {
                    line: {
                        cousin: { $path: '/key' },
                        secondCousin: { $path: '/parent/child' },
                        olderSibling: { $path: '/sibling' },
                        youngerSibling: { $path: '/sibling' },
                        relative: {
                            relativeChild: { $path: '../parent/child' },
                        },
                    },
                };
                const userOptions = prepareOptions({ sibling: 'sibling-value' });
                const options = new OptionsGraph(themeConfig, userOptions, undefined, {}, {}, overrides).resolve(
                    testLogger
                );
                expect(options).toStrictEqual({
                    key: 'key-value',
                    parent: { child: 'child-value' },
                    cousin: 'key-value',
                    secondCousin: 'child-value',
                    olderSibling: 'sibling-value',
                    sibling: 'sibling-value',
                    youngerSibling: 'sibling-value',
                    relative: {
                        relativeChild: 'child-value',
                    },
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
            });

            it('should resolve `$path` operations that resolve to operations', () => {
                const themeConfig = {
                    line: {
                        one: { $path: './two' },
                        two: { $path: './three' },
                        three: 'three-value',
                    },
                };
                const overrides = { line: { four: { $path: './five' }, five: { $path: './six' } } };
                const userOptions = prepareOptions({ six: 'six-value' });
                const options = new OptionsGraph(themeConfig, userOptions, undefined, {}, {}, overrides).resolve(
                    testLogger
                );
                expect(options).toStrictEqual({
                    one: 'three-value',
                    two: 'three-value',
                    three: 'three-value',
                    four: 'six-value',
                    five: 'six-value',
                    six: 'six-value',
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
            });

            // Reason: requires fixing
            it.skip('should resolve `$path` operations whose path is an operation', () => {
                const themeConfig = {
                    line: {
                        one: { $path: { $path: './two' } },
                        two: './three',
                        three: 'three-value',
                    },
                };
                const options = new OptionsGraph(themeConfig, prepareOptions({})).resolve(testLogger);
                expect(options).toStrictEqual({
                    // TODO: `one` only resolves when it follows `three` in key order — the dependency is a
                    // plain value rather than an operational one.
                    one: 'three-value',
                    two: './three',
                    three: 'three-value',
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
            });

            it('should resolve `$path` operations default values', () => {
                const themeConfig = {
                    line: {
                        one: { $path: ['./invalid', { $path: ['./also/invalid', { $path: './two' }] }] },
                        two: { $path: ['./invalid', { $path: './three' }] },
                        three: { $path: ['./invalid', 'default-value'] },
                    },
                };
                const options = new OptionsGraph(themeConfig, prepareOptions({})).resolve(testLogger);
                expect(options).toStrictEqual({
                    one: 'default-value',
                    two: 'default-value',
                    three: 'default-value',
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
            });

            it('should resolve `$path` operations with custom branches', () => {
                const themeConfig = {
                    line: {
                        parent: { $path: ['/child', undefined, { child: 'child-value' }] },
                    },
                };
                const options = new OptionsGraph(themeConfig, prepareOptions({})).resolve(testLogger);
                expect(options).toStrictEqual({
                    parent: 'child-value',
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
            });

            it('should resolve `$path` operations with custom branches that are `$path` operations', () => {
                const themeConfig = {
                    line: {
                        parent: {
                            child: 'child-value',
                        },
                        sibling: { $path: ['/child', undefined, { $path: '/parent' }] },
                    },
                };
                const options = new OptionsGraph(themeConfig, prepareOptions({})).resolve(testLogger);
                expect(options).toStrictEqual({
                    parent: {
                        child: 'child-value',
                    },
                    sibling: 'child-value',
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
            });
        });

        describe('$isUserParam', () => {
            const overrides = {
                common: { title: { text: { $if: [{ $isUserParam: 'legendBackgroundColor' }, 'set', 'unset'] } } },
            };
            const resolveTitleText = (theme: PlainObject) =>
                createOptionsGraph(
                    getChartTheme({ ...theme, overrides }),
                    prepareOptions({ series: [{ type: 'line' }] })
                ).resolve(testLogger).title.text;

            it('should match only a param that the theme sets', () => {
                expect(resolveTitleText({})).toBe('unset');
                expect(resolveTitleText({ params: { legendPadding: 4 } })).toBe('unset');
                expect(resolveTitleText({ params: { legendBackgroundColor: 'red' } })).toBe('set');
                expect(resolveTitleText({ baseTheme: { params: { legendBackgroundColor: 'red' } } })).toBe('set');
            });
        });

        describe('$ref', () => {
            it('should resolve `$ref` operations', () => {
                const options = new OptionsGraph({ line: { one: { $ref: 'key' } } }, prepareOptions({}), {
                    key: 'value',
                }).resolve(testLogger);
                expect(options).toStrictEqual({
                    one: 'value',
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
            });

            it('should resolve `$ref` operation on second `$ref` operation', () => {
                const options = new OptionsGraph({ line: { one: { $ref: 'second' } } }, prepareOptions({}), {
                    first: 'value',
                    second: { $ref: 'first' },
                }).resolve(testLogger);
                expect(options).toStrictEqual({
                    one: 'value',
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
            });
        });

        describe('$value', () => {
            it('should resolve `$value` `$1` operations', () => {});

            it('should resolve `$value` `$index` operations', () => {
                const themeConfig = {
                    line: {
                        items: [
                            { index: { $value: '$index' } },
                            { index: { $value: '$index' } },
                            { index: { $value: '$index' } },
                        ],
                    },
                };
                const options = new OptionsGraph(themeConfig, prepareOptions({})).resolve(testLogger);
                expect(options).toStrictEqual({
                    items: [{ index: 0 }, { index: 1 }, { index: 2 }],
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
            });
        });
    });

    describe('logic operations', () => {
        it('should resolve `$and` operations', () => {
            const themeConfig = {
                line: {
                    one: { $and: [true, true] },
                    two: { $and: [true, false] },
                    three: { $and: [false, false] },
                    four: { $and: { $path: '/caseBoth' } },
                    five: { $and: { $path: '/caseOne' } },
                    caseBoth: [true, true],
                    caseOne: [true, false],
                },
            };
            const options = new OptionsGraph(themeConfig, prepareOptions({})).resolve(testLogger);
            expect(options).toStrictEqual({
                one: true,
                two: false,
                three: false,
                four: true,
                five: false,
                caseBoth: expect.anything(),
                caseOne: expect.anything(),
                axes: expect.any(Object),
                series: expect.any(Array),
            });
        });

        it.fails('should resolve `$and` operations with `$map`', () => {
            const themeConfig = {
                line: {
                    one: { $and: { $map: [{ $value: '$1' }, { $path: './two' }] } },
                    two: [true, false],
                },
            };
            const options = new OptionsGraph(themeConfig, prepareOptions({})).resolve(testLogger);
            expect(options).toStrictEqual({
                one: false,
                two: [true, false],
                axes: expect.any(Object),
                series: expect.any(Array),
            });
        });

        it('should resolve `$eq` operations', () => {
            const themeConfig = {
                line: {
                    one: { $eq: [1, 1] },
                    two: { $eq: [1, '1'] },
                    three: { $eq: ['hello', 'hello'] },
                },
            };
            const options = new OptionsGraph(themeConfig, prepareOptions({})).resolve(testLogger);
            expect(options).toStrictEqual({
                one: true,
                two: false,
                three: true,
                axes: expect.any(Object),
                series: expect.any(Array),
            });
        });

        it('should resolve `$if` operations', () => {
            const themeConfig = {
                line: {
                    one: { $if: [true, 'yes', 'no'] },
                    two: { $if: [false, 'yes', 'no'] },
                    three: { $if: [true, { $if: [true, 'yes-yes', 'yes-no'] }, 'no'] },
                    four: { $if: [true, { five: { $if: [true, 'yes-yes', 'yes-no'] }, six: 'six' }, 'no'] },
                },
            };
            const overrides = {
                line: { seven: { $if: [true, { $omit: [['six'], { $path: '/four' }] }, { eight: 'eight' }] } },
            };
            const options = new OptionsGraph(themeConfig, prepareOptions({}), undefined, {}, {}, overrides).resolve(
                testLogger
            );
            expect(options).toStrictEqual({
                one: 'yes',
                two: 'no',
                three: 'yes-yes',
                four: { five: 'yes-yes', six: 'six' },
                seven: { five: 'yes-yes' },
                axes: expect.any(Object),
                series: expect.any(Array),
            });
        });

        it('should resolve omitted `$if` branches to the condition outcome', () => {
            const themeConfig = {
                line: {
                    one: { $if: [true] },
                    two: { $if: [false] },
                    three: { $if: ['hello'] },
                    four: { $if: [true, 'yes'] },
                    five: { $if: [false, 'yes'] },
                    six: { $if: [false, 'yes', undefined] },
                },
            };
            const options = new OptionsGraph(themeConfig, prepareOptions({})).resolve(testLogger);
            expect(options).toStrictEqual({
                one: true,
                two: false,
                three: true,
                four: 'yes',
                five: false,
                axes: expect.any(Object),
                series: expect.any(Array),
            });
            expect(options).not.toHaveProperty('six');
        });

        it('should merge a theme-override into an object `$if` branch, keeping the keys it omits', () => {
            const themeConfig = {
                line: {
                    label: { $if: [true, { style: { color: 'red', spacing: 4 } }, {}] },
                },
            };
            const overrides = { line: { label: { style: { color: 'blue' } } } };
            const options = new OptionsGraph(themeConfig, prepareOptions({}), undefined, {}, {}, overrides).resolve(
                testLogger
            );
            expect(options.label).toStrictEqual({ style: { color: 'blue', spacing: 4 } });
        });

        it('should merge a theme-override into a nested object `$if` branch, keeping the keys it omits', () => {
            const themeConfig = {
                line: {
                    label: { $if: [true, { style: { color: 'red', spacing: { unit: 'px', amount: 4 } } }, {}] },
                },
            };
            const overrides = { line: { label: { style: { color: 'blue', spacing: { amount: 8 } } } } };
            const options = new OptionsGraph(themeConfig, prepareOptions({}), undefined, {}, {}, overrides).resolve(
                testLogger
            );
            expect(options.label).toStrictEqual({ style: { color: 'blue', spacing: { unit: 'px', amount: 8 } } });
        });

        it('should resolve `$isType` operations', () => {
            const themeConfig = {
                line: {
                    arrayValue: [1, 2],
                    objectValue: { a: 1 },
                    stringValue: 'hello',
                    numberValue: 42,
                    booleanValue: false,
                    dateValue: new Date(0),
                    functionValue: () => 'called',
                    one: { $isType: [{ $path: './arrayValue' }, 'array', 'yes', 'no'] },
                    two: { $isType: [{ $path: './objectValue' }, 'array', 'yes', 'no'] },
                    three: { $isType: [{ $path: './objectValue' }, 'object', 'yes', 'no'] },
                    four: { $isType: [{ $path: './arrayValue' }, 'object', 'yes', 'no'] },
                    five: { $isType: [{ $path: './stringValue' }, 'string', 'yes', 'no'] },
                    six: { $isType: [{ $path: './numberValue' }, 'number', 'yes', 'no'] },
                    seven: { $isType: [{ $path: './booleanValue' }, 'boolean', 'yes', 'no'] },
                    eight: { $isType: [{ $path: './dateValue' }, 'date', 'yes', 'no'] },
                    nine: { $isType: [{ $path: './functionValue' }, 'function', 'yes', 'no'] },
                    ten: { $isType: [{ $path: './missingValue' }, 'nullish', 'yes', 'no'] },
                    eleven: { $isType: [{ $path: './stringValue' }, 'nullish', 'yes', 'no'] },
                    twelve: { $isType: [{ $path: './stringValue' }, ['number', 'string'], 'yes', 'no'] },
                    thirteen: { $isType: [{ $path: './stringValue' }, ['array', 'object'], 'yes', 'no'] },
                    fourteen: { $isType: [{ $path: './numberValue' }, 'number', { $path: './stringValue' }, 'no'] },
                    fifteen: { $isType: [{ $path: './stringValue' }, 'number', 'yes'] },
                    sixteen: {
                        $isType: [
                            { $path: './arrayValue' },
                            'array',
                            {
                                seventeen: { $isType: [{ $path: '/stringValue' }, 'string', 'yes-yes', 'yes-no'] },
                                eighteen: 'eighteen',
                            },
                            'no',
                        ],
                    },
                },
            };
            const options = new OptionsGraph(themeConfig, prepareOptions({})).resolve(testLogger);
            expect(options).toStrictEqual({
                arrayValue: expect.anything(),
                objectValue: expect.anything(),
                stringValue: 'hello',
                numberValue: 42,
                booleanValue: false,
                dateValue: expect.any(Date),
                functionValue: expect.any(Function),
                one: 'yes',
                two: 'no',
                three: 'yes',
                four: 'no',
                five: 'yes',
                six: 'yes',
                seven: 'yes',
                eight: 'yes',
                nine: 'yes',
                ten: 'yes',
                eleven: 'no',
                twelve: 'yes',
                thirteen: 'no',
                fourteen: 'hello',
                fifteen: false,
                sixteen: { seventeen: 'yes-yes', eighteen: 'eighteen' },
                axes: expect.any(Object),
                series: expect.any(Array),
            });
        });

        it('should resolve omitted `$isType` branches to the match outcome', () => {
            const themeConfig = {
                line: {
                    arrayValue: [1, 2],
                    one: { $isType: [{ $path: './arrayValue' }, 'array'] },
                    two: { $isType: [{ $path: './arrayValue' }, 'string'] },
                    three: { $isType: [{ $path: './arrayValue' }, 'array', 'yes'] },
                    four: { $isType: [{ $path: './arrayValue' }, 'string', 'yes'] },
                    five: { $isType: [{ $path: './arrayValue' }, 'string', 'yes', undefined] },
                },
            };
            const options = new OptionsGraph(themeConfig, prepareOptions({})).resolve(testLogger);
            expect(options).toStrictEqual({
                arrayValue: expect.anything(),
                one: true,
                two: false,
                three: 'yes',
                four: false,
                axes: expect.any(Object),
                series: expect.any(Array),
            });
            expect(options).not.toHaveProperty('five');
        });

        it('should resolve the `else` branch of `$isType` on an unrecognised type name', () => {
            const restoreDebug = setAgChartsDebug('dev');

            try {
                const themeConfig = {
                    line: {
                        stringValue: 'hello',
                        one: { $isType: [{ $path: './stringValue' }, 'symbol', 'yes', 'no'] },
                    },
                };
                const options = new OptionsGraph(themeConfig, prepareOptions({})).resolve(testLogger);
                expect(options).toStrictEqual({
                    stringValue: 'hello',
                    one: 'no',
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
                expectWarningsCalls().toMatchInlineSnapshot(`
                  [
                    [
                      "AG Charts - \`$isType\` json operation failed on [symbol] at [one], expecting one of [array, boolean, date, function, nullish, number, object, string].",
                    ],
                  ]
                `);
            } finally {
                restoreDebug();
            }
        });

        it('should resolve `$isType` nested within `$isUserOption`', () => {
            const themeConfig = {
                line: {
                    strokeWidth: {
                        $isUserOption: ['./stroke', { $isType: [{ $path: './stroke' }, 'object', 4, 2] }, 0],
                    },
                },
            };

            const resolveWithStroke = (stroke?: unknown) =>
                new OptionsGraph(themeConfig, prepareOptions(stroke === undefined ? {} : { stroke })).resolve(
                    testLogger
                );

            expect(resolveWithStroke({ type: 'gradient' })).toMatchObject({ strokeWidth: 4 });
            expect(resolveWithStroke('red')).toMatchObject({ strokeWidth: 2 });
            expect(resolveWithStroke()).toMatchObject({ strokeWidth: 0 });
        });

        it('should resolve `$not` operations', () => {
            const themeConfig = {
                line: {
                    one: { $not: [true] },
                    two: { $not: [false] },
                    three: { $not: ['hello'] },
                },
            };
            const options = new OptionsGraph(themeConfig, prepareOptions({})).resolve(testLogger);
            expect(options).toStrictEqual({
                one: false,
                two: true,
                three: false,
                axes: expect.any(Object),
                series: expect.any(Array),
            });
        });

        it('should resolve `$or` operations', () => {
            const themeConfig = {
                line: {
                    one: { $or: [true, true] },
                    two: { $or: [true, false] },
                    three: { $or: [false, false] },
                    four: { $or: { $path: '/caseOne' } },
                    five: { $or: { $path: '/caseNeither' } },
                    caseOne: [true, false],
                    caseNeither: [false, false],
                },
            };
            const options = new OptionsGraph(themeConfig, prepareOptions({})).resolve(testLogger);
            expect(options).toStrictEqual({
                one: true,
                two: true,
                three: false,
                four: true,
                five: false,
                caseOne: expect.anything(),
                caseNeither: expect.anything(),
                axes: expect.any(Object),
                series: expect.any(Array),
            });
        });

        // TODO: This test is failing since the $or operation does not operate on the resolved value of the $map
        // operation. The precise reason for this is elusive.
        it.fails('should resolve `$or` operations with `$map`', () => {
            const themeConfig = {
                line: {
                    one: { $or: { $map: [{ $value: '$1' }, { $path: './two' }] } },
                    two: [true, false],
                },
            };
            const options = new OptionsGraph(themeConfig, prepareOptions({})).resolve(testLogger);
            expect(options).toStrictEqual({
                one: true,
                two: [true, false],
                axes: expect.any(Object),
                series: expect.any(Array),
            });
        });

        it('should resolve `$switch` operations', () => {
            const themeConfig = {
                line: {
                    one: {
                        $switch: [
                            { $path: '/two' },
                            'default-value',
                            ['case-a', 'case-a-value'],
                            ['case-b', 'case-b-value'],
                        ],
                    },
                    two: 'case-a',
                },
            };
            const options = new OptionsGraph(themeConfig, prepareOptions({})).resolve(testLogger);
            expect(options).toStrictEqual({
                one: 'case-a-value',
                two: 'case-a',
                axes: expect.any(Object),
                series: expect.any(Array),
            });
        });

        it.each(['$switch', '$applySwitch'])('should not build a graph for the cases of `%s`', (operator) => {
            const deepCase = { first: { second: [{ third: 1 }, { third: 2 }] } };
            const themeConfig = (caseValue: unknown) => ({
                line: {
                    one: { [operator]: [{ $path: '/two' }, {}, [['case-a', 'case-b'], caseValue]] },
                    two: 'case-a',
                },
            });
            const shallowGraph = new OptionsGraph(themeConfig({}), prepareOptions({}));
            const deepGraph = new OptionsGraph(themeConfig(deepCase), prepareOptions({}));

            expect(deepGraph.getVertexCount()).toBe(shallowGraph.getVertexCount());
            expect(deepGraph.resolve(testLogger).one).toStrictEqual(deepCase);
        });

        it('should resolve `$every` operations', () => {
            const themeConfig = {
                line: {
                    one: { $every: [{ $lessThan: [{ $value: '$1' }, 10] }, { $path: '/compare' }] },
                    two: { $every: [{ $lessThan: [{ $value: '$1' }, 20] }, { $path: '/compare' }] },
                    compare: [0, 5, 10],
                },
            };
            const options = new OptionsGraph(themeConfig, prepareOptions({})).resolve(testLogger);
            expect(options).toStrictEqual({
                one: false,
                two: true,
                compare: expect.anything(),
                axes: expect.any(Object),
                series: expect.any(Array),
            });
        });

        it('should resolve `$some` operations', () => {
            const themeConfig = {
                line: {
                    one: {
                        $some: [{ $greaterThan: [{ $path: '/compare/$index/value' }, 5] }, { $path: '/compare' }],
                    },
                    two: { $some: [{ $greaterThan: [{ $path: '/compare/$index/value' }, 20] }, { $path: '/compare' }] },
                    compare: [{ value: 0 }, { value: 5 }, { value: 10 }],
                },
            };
            const options = new OptionsGraph(themeConfig, prepareOptions({})).resolve(testLogger);
            expect(options).toStrictEqual({
                one: true,
                two: false,
                compare: expect.anything(),
                axes: expect.any(Object),
                series: expect.any(Array),
            });
        });
    });

    describe('transform operations', () => {
        describe('$apply', () => {
            it('should apply theme defaults to user options', () => {
                const themeConfig = {
                    line: {
                        title: 'Default Title',
                        series: {
                            items: {
                                $apply: [
                                    {
                                        other: { $path: './color' },
                                        color: 'black',
                                    },
                                ],
                            },
                        },
                    },
                };
                const userOptions = prepareOptions({
                    series: [
                        {
                            type: 'line',
                            items: [{}, { user: 'user-value' }, { user: 'user-value', color: 'red' }],
                        },
                    ],
                });
                const options = new OptionsGraph(themeConfig, userOptions).resolve(testLogger);
                expect(options).toStrictEqual({
                    title: 'Default Title',
                    axes: expect.any(Object),
                    series: [
                        {
                            type: 'line',
                            items: [
                                // We do not want to apply the defaults if the user explicitly provided an empty
                                // object, e.g. gridLine styles
                                {},
                                { user: 'user-value', color: 'black', other: 'black' },
                                { user: 'user-value', color: 'red', other: 'red' },
                            ],
                        },
                    ],
                });
            });
        });

        describe('$applyPadding', () => {
            it('should apply theme defaults', () => {
                const themeConfig = {
                    line: {
                        padding: {
                            $applyPadding: 4,
                        },
                    },
                };
                const userOptions = prepareOptions({});
                const options = new OptionsGraph(themeConfig, userOptions).resolve(testLogger);
                expect(options).toStrictEqual({
                    padding: { top: 4, right: 4, bottom: 4, left: 4 },
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
            });

            it('should expand single user number to every side', () => {
                const themeConfig = {
                    line: {
                        padding: {
                            $applyPadding: { top: 4, right: 8, bottom: 12, left: 16 },
                        },
                    },
                };
                const userOptions = prepareOptions({ padding: 3 });
                const options = new OptionsGraph(themeConfig, userOptions).resolve(testLogger);
                expect(options).toStrictEqual({
                    padding: { top: 3, right: 3, bottom: 3, left: 3 },
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
            });

            it('should apply theme defaults to partial user sides', () => {
                const themeConfig = {
                    line: {
                        padding: {
                            $applyPadding: { top: 4, right: 8, bottom: 12, left: 16 },
                        },
                    },
                };
                const userOptions = prepareOptions({ padding: { top: 3, bottom: 3 } });
                const options = new OptionsGraph(themeConfig, userOptions).resolve(testLogger);
                expect(options).toStrictEqual({
                    padding: { top: 3, right: 8, bottom: 3, left: 16 },
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
            });

            it('should expand a single-number theme-override to every side', () => {
                const themeConfig = {
                    line: {
                        padding: {
                            $applyPadding: 4,
                        },
                    },
                };
                const userOptions = prepareOptions({});
                const overrides = { line: { padding: 8 } };
                const options = new OptionsGraph(themeConfig, userOptions, undefined, {}, {}, overrides).resolve(
                    testLogger
                );
                expect(options).toStrictEqual({
                    padding: { top: 8, right: 8, bottom: 8, left: 8 },
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
            });

            it('should apply theme defaults to partial theme-override sides', () => {
                const themeConfig = {
                    line: {
                        padding: {
                            $applyPadding: { top: 4, right: 8, bottom: 4, left: 8 },
                        },
                    },
                };
                const userOptions = prepareOptions({});
                const overrides = { line: { padding: { left: 15, right: 15 } } };
                const options = new OptionsGraph(themeConfig, userOptions, undefined, {}, {}, overrides).resolve(
                    testLogger
                );
                expect(options).toStrictEqual({
                    padding: { top: 4, right: 15, bottom: 4, left: 15 },
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
            });

            it('should prefer a user option over a theme-override', () => {
                const themeConfig = {
                    line: {
                        padding: {
                            $applyPadding: 4,
                        },
                    },
                };
                const userOptions = prepareOptions({ padding: 3 });
                const overrides = { line: { padding: 8 } };
                const options = new OptionsGraph(themeConfig, userOptions, undefined, {}, {}, overrides).resolve(
                    testLogger
                );
                expect(options).toStrictEqual({
                    padding: { top: 3, right: 3, bottom: 3, left: 3 },
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
            });

            it('should merge a partial user option over a partial theme-override per side', () => {
                const themeConfig = {
                    line: {
                        padding: {
                            $applyPadding: { top: 4, right: 8, bottom: 4, left: 8 },
                        },
                    },
                };
                const userOptions = prepareOptions({ padding: { left: 20 } });
                const overrides = { common: { padding: { right: 15, bottom: 15 } } };
                const options = new OptionsGraph(themeConfig, userOptions, undefined, {}, {}, overrides).resolve(
                    testLogger
                );
                expect(options).toStrictEqual({
                    padding: { top: 4, right: 15, bottom: 15, left: 20 },
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
            });

            it('should apply an index-less theme-override to every element of an array option', () => {
                const themeConfig = {
                    line: {
                        regions: {
                            $apply: [{ label: { padding: { $applyPadding: 5 } } }, undefined, ['line', 'regions']],
                        },
                    },
                };
                const userOptions = prepareOptions({
                    regions: [{ label: { text: 'one' } }, { label: { text: 'two' } }],
                });
                const overrides = { line: { regions: { label: { padding: { left: 20 } } } } };
                const options = new OptionsGraph(themeConfig, userOptions, undefined, {}, {}, overrides).resolve(
                    testLogger
                );
                expect(options.regions[0]).toStrictEqual({
                    label: { text: 'one', padding: { top: 5, right: 5, bottom: 5, left: 20 } },
                });
                expect(options.regions[1]).toStrictEqual({
                    label: { text: 'two', padding: { top: 5, right: 5, bottom: 5, left: 20 } },
                });
            });

            it('should prefer a per-element user option over an index-less theme-override', () => {
                const themeConfig = {
                    line: {
                        regions: {
                            $apply: [{ label: { padding: { $applyPadding: 5 } } }, undefined, ['line', 'regions']],
                        },
                    },
                };
                const userOptions = prepareOptions({
                    regions: [{ label: { text: 'one', padding: { left: 30 } } }, { label: { text: 'two' } }],
                });
                const overrides = { line: { regions: { label: { padding: { left: 20 } } } } };
                const options = new OptionsGraph(themeConfig, userOptions, undefined, {}, {}, overrides).resolve(
                    testLogger
                );
                expect(options.regions[0]).toStrictEqual({
                    label: { text: 'one', padding: { top: 5, right: 5, bottom: 5, left: 30 } },
                });
                expect(options.regions[1]).toStrictEqual({
                    label: { text: 'two', padding: { top: 5, right: 5, bottom: 5, left: 20 } },
                });
            });

            it('should apply an index-less theme-override of a single number to every element', () => {
                const themeConfig = {
                    line: {
                        regions: {
                            $apply: [{ label: { padding: { $applyPadding: 5 } } }, undefined, ['line', 'regions']],
                        },
                    },
                };
                const userOptions = prepareOptions({
                    regions: [{ label: { text: 'one' } }, { label: { text: 'two' } }],
                });
                const overrides = { line: { regions: { label: { padding: 0 } } } };
                const options = new OptionsGraph(themeConfig, userOptions, undefined, {}, {}, overrides).resolve(
                    testLogger
                );
                expect(options.regions[0]).toStrictEqual({
                    label: { text: 'one', padding: { top: 0, right: 0, bottom: 0, left: 0 } },
                });
                expect(options.regions[1]).toStrictEqual({
                    label: { text: 'two', padding: { top: 0, right: 0, bottom: 0, left: 0 } },
                });
            });

            it('should merge a per-element user option over an index-less single number theme-override', () => {
                const themeConfig = {
                    line: {
                        regions: {
                            $apply: [{ label: { padding: { $applyPadding: 5 } } }, undefined, ['line', 'regions']],
                        },
                    },
                };
                const userOptions = prepareOptions({
                    regions: [{ label: { text: 'one', padding: { left: 30 } } }, { label: { text: 'two' } }],
                });
                const overrides = { line: { regions: { label: { padding: 0 } } } };
                const options = new OptionsGraph(themeConfig, userOptions, undefined, {}, {}, overrides).resolve(
                    testLogger
                );
                expect(options.regions[0]).toStrictEqual({
                    label: { text: 'one', padding: { top: 0, right: 0, bottom: 0, left: 30 } },
                });
                expect(options.regions[1]).toStrictEqual({
                    label: { text: 'two', padding: { top: 0, right: 0, bottom: 0, left: 0 } },
                });
            });

            it('should apply a per-element user option of a single number over an object theme-override', () => {
                const themeConfig = {
                    line: {
                        regions: {
                            $apply: [
                                {
                                    label: {
                                        padding: {
                                            $applyPadding: {
                                                $if: [
                                                    { $path: './border/enabled' },
                                                    { left: 12, right: 12, top: 8, bottom: 8 },
                                                    5,
                                                ],
                                            },
                                        },
                                    },
                                },
                                undefined,
                                ['line', 'regions'],
                            ],
                        },
                    },
                };
                const userOptions = prepareOptions({
                    regions: [{ label: { text: 'one', padding: 0 } }, { label: { text: 'two' } }],
                });
                const overrides = {
                    line: {
                        regions: {
                            label: { border: { enabled: true }, padding: { top: 8, right: 32, bottom: 8, left: 12 } },
                        },
                    },
                };
                const options = new OptionsGraph(themeConfig, userOptions, undefined, {}, {}, overrides).resolve(
                    testLogger
                );
                expect(options.regions[0].label.padding).toStrictEqual({ top: 0, right: 0, bottom: 0, left: 0 });
                expect(options.regions[1].label.padding).toStrictEqual({ top: 8, right: 32, bottom: 8, left: 12 });
            });

            it('should apply a per-element user option of a single number', () => {
                const themeConfig = {
                    line: {
                        regions: {
                            $apply: [{ label: { padding: { $applyPadding: 5 } } }, undefined, ['line', 'regions']],
                        },
                    },
                };
                const userOptions = prepareOptions({
                    regions: [{ label: { text: 'one', padding: 0 } }, { label: { text: 'two' } }],
                });
                const options = new OptionsGraph(themeConfig, userOptions, undefined, {}, {}, undefined).resolve(
                    testLogger
                );
                expect(options.regions[0]).toStrictEqual({
                    label: { text: 'one', padding: { top: 0, right: 0, bottom: 0, left: 0 } },
                });
                expect(options.regions[1]).toStrictEqual({
                    label: { text: 'two', padding: { top: 5, right: 5, bottom: 5, left: 5 } },
                });
            });
        });

        describe('$applySwitch', () => {
            it('should resolve to default if no user option', () => {
                const themeConfig = {
                    line: {
                        item: {
                            $applySwitch: [
                                { $path: 'type' },
                                { first: 'default' },
                                ['one', { first: 'one', second: 'one' }],
                                ['two', { first: 'two', second: 'two' }],
                                ['three', { first: 'three', second: 'three' }],
                            ],
                        },
                    },
                };
                const userOptions = prepareOptions({});
                const options = new OptionsGraph(themeConfig, userOptions).resolve(testLogger);
                expect(options).toStrictEqual({
                    item: { first: 'default' },
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
            });

            it('should resolve unmatched values to the user options', () => {
                const themeConfig = {
                    line: {
                        item: {
                            $applySwitch: [
                                { $path: 'type' },
                                { first: 'default' },
                                ['one', { first: 'one', second: 'one' }],
                                ['two', { first: 'two', second: 'two' }],
                                ['three', { first: 'three', second: 'three' }],
                            ],
                        },
                    },
                };
                const userOptions = prepareOptions({
                    item: { first: 'user' },
                });
                const options = new OptionsGraph(themeConfig, userOptions).resolve(testLogger);
                expect(options).toStrictEqual({
                    item: { first: 'user' },
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
            });

            it('should resolve matched values', () => {
                const themeConfig = {
                    line: {
                        item: {
                            $applySwitch: [
                                { $path: 'type' },
                                { first: 'default' },
                                ['one', { first: 'one', second: 'one' }],
                                ['two', { first: 'two', second: 'two' }],
                                ['three', { first: 'three', second: 'three' }],
                            ],
                        },
                    },
                };
                const userOptions = prepareOptions({
                    item: {
                        type: 'two',
                        second: 'user',
                        other: 'user',
                    },
                });
                const options = new OptionsGraph(themeConfig, userOptions).resolve(testLogger);
                expect(options).toStrictEqual({
                    item: {
                        type: 'two',
                        first: 'two',
                        second: 'user',
                        other: 'user',
                    },
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
            });
        });

        describe('$findFirstSiblingNotOperation', () => {
            it('should pick the path from the first sibling that is not an operation', () => {
                const themeConfig = {
                    line: {
                        items: {
                            $apply: [
                                {
                                    child: { $findFirstSiblingNotOperation: ['default-value'] },
                                    other: 'other-value',
                                },
                            ],
                        },
                    },
                };
                const userOptions = prepareOptions({
                    items: [
                        { other: 'user-value' },
                        { child: 'sibling-value', other: 'older-sibling' },
                        { other: 'younger-sibling' },
                    ],
                });
                const options = new OptionsGraph(themeConfig, userOptions).resolve(testLogger);
                expect(options).toStrictEqual({
                    items: [
                        { child: 'sibling-value', other: 'user-value' },
                        { child: 'sibling-value', other: 'older-sibling' },
                        { child: 'sibling-value', other: 'younger-sibling' },
                    ],
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
            });
        });

        it('should resolve `$omit` operation', () => {
            const themeConfig = {
                line: {
                    one: { $omit: [['three', 'five'], { $path: '/two' }] },
                    two: {
                        three: 'three-value',
                        four: 'four-value',
                        five: 'five-value',
                        six: 'six-value',
                    },
                },
            };
            const options = new OptionsGraph(themeConfig, prepareOptions({})).resolve(testLogger);
            expect(options).toStrictEqual({
                one: {
                    four: 'four-value',
                    six: 'six-value',
                },
                two: {
                    three: 'three-value',
                    four: 'four-value',
                    five: 'five-value',
                    six: 'six-value',
                },
                axes: expect.any(Object),
                series: expect.any(Array),
            });
        });

        it('should omit a nested key that a dotted `$omit` key names', () => {
            const two = { three: { four: 'four-value', other: 'other-value' }, five: 'five-value' };
            const themeConfig = {
                line: { one: { $omit: [['three.four', 'five.six', 'seven.eight'], { $path: '/two' }] }, two },
            };
            const options = new OptionsGraph(themeConfig, prepareOptions({})).resolve(testLogger);
            expect(options).toStrictEqual({
                one: { three: { other: 'other-value' }, five: 'five-value' },
                two,
                axes: expect.any(Object),
                series: expect.any(Array),
            });
        });

        describe('$map', () => {
            it('should map values', () => {
                const themeConfig = {
                    line: {
                        one: { $map: ['ciao', ['hello', 'bonjour']] },
                    },
                };
                const options = new OptionsGraph(themeConfig, prepareOptions({})).resolve(testLogger);
                expect(options).toStrictEqual({
                    one: ['ciao', 'ciao'],
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
            });

            it('should map values from an operation', () => {
                const themeConfig = {
                    line: {
                        one: { $map: ['ciao', { $path: '/two' }] },
                        two: ['hello', 'bonjour'],
                    },
                };
                const options = new OptionsGraph(themeConfig, prepareOptions({})).resolve(testLogger);
                expect(options).toStrictEqual({
                    one: ['ciao', 'ciao'],
                    two: ['hello', 'bonjour'],
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
            });

            it('should map values onto an operation', () => {
                const themeConfig = {
                    line: {
                        one: { $map: [{ $path: '/three' }, { $path: '/two' }] },
                        two: [{ child: 'hello' }, { child: 'bonjour' }],
                        three: 'three-value',
                    },
                };
                const options = new OptionsGraph(themeConfig, prepareOptions({})).resolve(testLogger);
                expect(options).toStrictEqual({
                    one: ['three-value', 'three-value'],
                    two: [{ child: 'hello' }, { child: 'bonjour' }],
                    three: 'three-value',
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
            });

            it('should map values onto $value: $1', () => {
                const themeConfig = {
                    line: {
                        one: { $map: [{ $value: '$1' }, { $path: '/two' }] },
                        two: ['hello', 'bonjour'],
                    },
                };
                const options = new OptionsGraph(themeConfig, prepareOptions({})).resolve(testLogger);
                expect(options).toStrictEqual({
                    one: ['hello', 'bonjour'],
                    two: ['hello', 'bonjour'],
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
            });

            it('should map values onto nested $value: $1', () => {
                const themeConfig = {
                    line: {
                        one: { $map: [{ child: { $value: '$1' } }, { $path: '/two' }] },
                        two: ['hello', 'bonjour'],
                    },
                };
                const options = new OptionsGraph(themeConfig, prepareOptions({})).resolve(testLogger);
                expect(options).toStrictEqual({
                    one: [{ child: 'hello' }, { child: 'bonjour' }],
                    two: ['hello', 'bonjour'],
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
            });

            it("should map values onto an operation with `$value: '$1`'", () => {
                const themeConfig = {
                    line: {
                        one: { $map: [{ $path: ['/child', undefined, { $value: '$1' }] }, { $path: '/two' }] },
                        two: [{ child: 'hello' }, { child: 'bonjour' }],
                        three: 'three-value',
                    },
                };
                const options = new OptionsGraph(themeConfig, prepareOptions({})).resolve(testLogger);
                expect(options).toStrictEqual({
                    one: ['hello', 'bonjour'],
                    two: [{ child: 'hello' }, { child: 'bonjour' }],
                    three: 'three-value',

                    axes: expect.any(Object),

                    series: expect.any(Array),
                });
            });

            it('should map values onto an operation with `$index` in path', () => {
                const themeConfig = {
                    line: {
                        item: {
                            enabled: true,
                            colors: {
                                $map: [{ $path: '../../strokes/$index' }, { $path: '../strokes' }],
                                // $map: [{ $path: '../../strokes/$index' }, { $path: '../fills' }], // why does this fail?
                            },
                        },
                        fills: ['black', 'grey', 'white'],
                        strokes: { $palette: 'strokes' },
                    },
                };
                const palette = {
                    strokes: ['red', 'green', 'blue'],
                };
                const options = new OptionsGraph(themeConfig, prepareOptions({}), {}, {}, palette).resolve(testLogger);
                expect(options).toStrictEqual({
                    item: {
                        enabled: true,
                        colors: ['red', 'green', 'blue'],
                    },
                    fills: ['black', 'grey', 'white'],
                    strokes: ['red', 'green', 'blue'],
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
            });
        });
    });

    describe('combinations', () => {
        it('should resolve `$omit` with `$switch`', () => {
            const themeConfig = {
                line: {
                    two: {
                        child: 'child-value',
                        other: 'other-value',
                        third: 'third-value',
                    },
                    one: {
                        $omit: [
                            {
                                $switch: [
                                    { $path: 'child' },
                                    ['child', 'other'],
                                    ['child-value', ['other']],
                                    ['other-value', ['child']],
                                ],
                            },
                            { $path: '/two' },
                        ],
                    },
                },
            };
            const options = new OptionsGraph(themeConfig, prepareOptions({})).resolve(testLogger);
            expect(options).toStrictEqual({
                one: {
                    child: 'child-value',
                    third: 'third-value',
                },
                two: {
                    child: 'child-value',
                    other: 'other-value',
                    third: 'third-value',
                },
                axes: expect.any(Object),
                series: expect.any(Array),
            });
        });
    });

    describe('css colours', () => {
        const resolverFor = (colors: Record<string, string>) => {
            mockCssColors(colors);
            return new CssColorResolver(document.body);
        };

        it('should resolve CSS expressions only in colour options', () => {
            const themeConfig = { line: { stroke: { ref: 'accentColor' } } };
            const params = { accentColor: 'var(--brand)' };
            const userOptions = prepareOptions({
                title: { text: 'var(--brand)' },
                fill: 'var(--brand)',
                fills: ['VAR(--brand)', 'color-mix(in srgb, var(--brand), white)'],
                yName: 'var(--brand)',
            });
            const cssColors = resolverFor({
                'var(--brand)': 'rgb(0, 255, 0)',
                'VAR(--brand)': 'rgb(0, 255, 0)',
                'color-mix(in srgb, var(--brand), white)': 'rgb(128, 255, 128)',
            });
            const options = new OptionsGraph(themeConfig, userOptions, params).resolve(testLogger, cssColors);
            expect(options).toStrictEqual({
                stroke: 'rgb(0, 255, 0)',
                title: { text: 'var(--brand)' },
                fill: 'rgb(0, 255, 0)',
                fills: ['rgb(0, 255, 0)', 'rgb(128, 255, 128)'],
                yName: 'var(--brand)',
                axes: expect.any(Object),
                series: expect.any(Array),
            });
            expect(cssColors.watched()).toHaveLength(3);
        });

        it('should fall through to the next source when an expression has no colour', () => {
            const themeConfig = { line: { fill: 'blue', stroke: 'var(--ag-charts-accent-color)' } };
            const userOptions = prepareOptions({ fill: 'var(--missing)' });
            const cssColors = resolverFor({ 'var(--ag-charts-accent-color)': 'rgb(2, 3, 1)' });
            const options = new OptionsGraph(themeConfig, userOptions).resolve(testLogger, cssColors);
            expect(options).toStrictEqual({
                fill: 'blue',
                stroke: 'var(--ag-charts-accent-color)',
                axes: expect.any(Object),
                series: expect.any(Array),
            });
            expect(cssColors.watched()).toEqual(['var(--missing)']);
            expectWarningsCalls().toMatchInlineSnapshot(`
              [
                [
                  "AG Charts - CSS property [var(--missing)] is not a valid color, ignoring.",
                ],
              ]
            `);
        });

        it('should leave expressions untouched without a resolver', () => {
            const options = new OptionsGraph({}, prepareOptions({ fill: 'var(--brand)' })).resolve(testLogger);
            expect(options.fill).toBe('var(--brand)');
        });

        it('should resolve a partial again when given another resolver', () => {
            const graph = new OptionsGraph({}, prepareOptions({}));
            graph.resolve(testLogger);

            const first = graph.resolvePartial(
                testLogger,
                ['series', '0'],
                { fill: 'var(--brand)' },
                undefined,
                resolverFor({ 'var(--brand)': 'rgb(0, 255, 0)' })
            );
            const second = graph.resolvePartial(
                testLogger,
                ['series', '0'],
                { fill: 'var(--brand)' },
                undefined,
                resolverFor({ 'var(--brand)': 'rgb(0, 0, 255)' })
            );

            expect([first?.fill, second?.fill]).toEqual(['rgb(0, 255, 0)', 'rgb(0, 0, 255)']);
        });
    });

    describe('public api', () => {
        describe('ref', () => {
            it('should resolve public `ref` operations', () => {
                const themeConfig = { line: { one: { ref: 'key' } } };
                const params = { key: 'value' };
                const options = new OptionsGraph(themeConfig, prepareOptions({}), params).resolve(testLogger);
                expect(options).toStrictEqual({
                    one: 'value',
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
            });

            it('should resolve a user-supplied `ref` on an axis line stroke', () => {
                const userOptions = prepareOptions({
                    axes: {
                        x: { type: 'category', position: 'bottom', line: { stroke: { ref: 'axisLineColor' } } },
                        y: { type: 'number', position: 'left' },
                    },
                });
                const params = { axisLineColor: 'grey' };
                const options = new OptionsGraph({}, userOptions, params).resolve(testLogger);
                expect(options).toStrictEqual({
                    axes: {
                        x: { type: 'category', position: 'bottom', line: { stroke: 'grey' } },
                        y: { type: 'number', position: 'left' },
                    },
                    series: expect.any(Array),
                });
            });

            it('should resolve public `ref` operation on `$ref` operation', () => {
                const themeConfig = { line: { one: { ref: 'second' } } };
                const params = { first: 'value', second: { $ref: 'first' } };
                const options = new OptionsGraph(themeConfig, prepareOptions({}), params).resolve(testLogger);
                expect(options).toStrictEqual({
                    one: 'value',
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
            });

            it('should resolve public `ref` operation with `mix` and default onto transparent', () => {
                const themeConfig = { line: { fill: { ref: 'accentColor', mix: 0.25 } } };
                const params = { accentColor: 'rgba(255, 0, 0, 1)' };
                const options = new OptionsGraph(themeConfig, prepareOptions({}), params).resolve(testLogger);
                expect(options).toStrictEqual({
                    fill: 'rgba(255, 0, 0, 0.25)',
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
            });

            it('should resolve public `ref` operation with `mix` and `onto` color', () => {
                const themeConfig = { line: { fill: { ref: 'accentColor', mix: 0.25, onto: 'backgroundColor' } } };
                const params = { accentColor: '#ff0000', backgroundColor: '#00ff00' };
                const options = new OptionsGraph(themeConfig, prepareOptions({}), params).resolve(testLogger);
                expect(options).toStrictEqual({
                    fill: '#40bf00',
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
            });

            it('should resolve public `ref` operation with `mix` and a literal `ontoColor`', () => {
                const themeConfig = { line: { fill: { ref: 'accentColor', mix: 0.25, ontoColor: '#00ff00' } } };
                const params = { accentColor: '#ff0000' };
                const options = new OptionsGraph(themeConfig, prepareOptions({}), params).resolve(testLogger);
                expect(options).toStrictEqual({
                    fill: '#40bf00',
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
            });

            it('should resolve public `ref` operation with `mix` and a `var()` `ontoColor`', () => {
                const themeConfig = { line: { fill: { ref: 'accentColor', mix: 0.25, ontoColor: 'var(--brand)' } } };
                const params = { accentColor: '#ff0000' };
                mockCssColors({ 'var(--brand)': '#00ff00' });
                const cssColors = new CssColorResolver(document.body);
                const options = new OptionsGraph(themeConfig, prepareOptions({}), params).resolve(
                    testLogger,
                    cssColors
                );
                expect(options).toStrictEqual({
                    fill: '#40bf00',
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
            });

            it('should resolve public `ref` operation with `mix` and an oklch() `ontoColor`', () => {
                const themeConfig = {
                    line: { fill: { ref: 'accentColor', mix: 0.25, ontoColor: 'oklch(0.7 0.15 200)' } },
                };
                const params = { accentColor: '#ff0000' };
                const options = new OptionsGraph(themeConfig, prepareOptions({}), params).resolve(testLogger);
                expect(options).toStrictEqual({
                    fill: '#408b92',
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
            });

            it('should resolve public `ref` operation with `mix` on an oklch() param', () => {
                const themeConfig = { line: { fill: { ref: 'accentColor', mix: 0.25 } } };
                const params = { accentColor: 'oklch(0.7 0.15 200)' };
                const options = new OptionsGraph(themeConfig, prepareOptions({}), params).resolve(testLogger);
                expect(options).toStrictEqual({
                    fill: 'rgba(0, 185, 195, 0.25)',
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
            });

            it('should warn and use `onto` when both `onto` and `ontoColor` are set', () => {
                const themeConfig = {
                    line: { fill: { ref: 'accentColor', mix: 0.25, onto: 'backgroundColor', ontoColor: '#0000ff' } },
                };
                const params = { accentColor: '#ff0000', backgroundColor: '#00ff00' };
                const options = new OptionsGraph(themeConfig, prepareOptions({}), params).resolve(testLogger);
                expect(options).toStrictEqual({
                    fill: '#40bf00',
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
                expectWarningsCalls().toMatchInlineSnapshot(`
                  [
                    [
                      "AG Charts - \`onto\` and \`ontoColor\` are mutually exclusive, ignoring \`ontoColor\`.",
                    ],
                  ]
                `);
            });

            it('should resolve public `ref` operation on params', () => {
                const themeConfig = { line: { fill: { $ref: 'accentColor' } } };
                const params = {
                    accentColor: { ref: 'foregroundColor', mix: 0.25, onto: 'backgroundColor' },
                    foregroundColor: '#ff0000',
                    backgroundColor: '#00ff00',
                };
                const options = new OptionsGraph(themeConfig, prepareOptions({}), params).resolve(testLogger);
                expect(options).toStrictEqual({
                    fill: '#40bf00',
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
            });

            it('should resolve public `ref` operation with priority over default operations', () => {
                const themeConfig = { line: { fill: { $ref: 'accentColor' } } };
                const params = {
                    accentColor: { ref: 'foregroundColor', $foregroundBackgroundMix: 0.25 },
                    foregroundColor: '#ff0000',
                    backgroundColor: '#00ff00',
                };
                const options = new OptionsGraph(themeConfig, prepareOptions({}), params).resolve(testLogger);
                expect(options).toStrictEqual({
                    fill: '#ff0000',
                    axes: expect.any(Object),
                    series: expect.any(Array),
                });
            });

            it('should warn on infinite loops', () => {
                const params = {
                    accentColor: { ref: 'gridLineColor' },
                    gridLineColor: { ref: 'foregroundColor' },
                    foregroundColor: { ref: 'accentColor' },
                };
                new OptionsGraph({}, prepareOptions({}), params).resolve(testLogger);
                expectWarningsCalls().toMatchInlineSnapshot(`
                  [
                    [
                      "AG Charts - Infinite loop cycle found in theme params [accentColor -> gridLineColor -> foregroundColor], ignoring.",
                    ],
                  ]
                `);
            });

            it('should warn on infinite loops through other operations', () => {
                const params = {
                    backgroundColor: 'white',
                    textColor: { ref: 'subtleTextColor' },
                    subtleTextColor: { $mix: [{ $ref: 'textColor' }, { $ref: 'backgroundColor' }, 0.38] },
                };
                new OptionsGraph({}, prepareOptions({}), params).resolve(testLogger);
                expectWarningsCalls().toMatchInlineSnapshot(`
                  [
                    [
                      "AG Charts - Infinite loop cycle found in theme params [textColor -> subtleTextColor], ignoring.",
                    ],
                  ]
                `);
            });
        });
    });

    describe('option sources', () => {
        const themeConfig = {
            line: {
                title: { text: 'default', spacing: { $path: '../fontSize' }, fontSize: 10 },
                padding: { $applyPadding: 4 },
                series: { stroke: 'blue', strokeWidth: 2 },
            },
        };
        const overrides = { common: { title: { fontSize: 14 } } };
        const userOptions = prepareOptions({
            title: { text: 'user', spacing: 3 },
            padding: 3,
            series: [{ type: 'line', data: [], stroke: 'red' }],
        });

        it.each([
            ['a user option', ['title', 'text'], 'user'],
            ['a user option over a theme default operation', ['title', 'spacing'], 'user'],
            ['a user option a default operation transforms', ['padding'], 'user'],
            ['a theme override', ['title', 'fontSize'], 'override'],
            ['a user series option', ['series', '0', 'stroke'], 'user'],
            ['a theme default', ['series', '0', 'strokeWidth'], undefined],
            ['an unset path', ['subtitle', 'text'], undefined],
        ])('should report %s', (_name, path, source) => {
            const graph = new OptionsGraph(themeConfig, userOptions, undefined, {}, {}, overrides);
            graph.resolve(testLogger);

            expect(graph.getOptionSource(path)).toBe(source);
        });

        it('should report a user option that a theme override operation transforms as a user option', () => {
            const transformOverrides = { line: { padding: { $applyPadding: 6 } } };
            const graph = new OptionsGraph(themeConfig, userOptions, undefined, {}, {}, transformOverrides);
            graph.resolve(testLogger);

            expect(graph.getOptionSource(['padding'])).toBe('user');
        });

        it('should report a default that copies a user option as a default', () => {
            const graph = new OptionsGraph(
                { line: { subtitle: { text: { $path: '/title/text' } } } },
                prepareOptions({ title: { text: 'user' } })
            );
            const options = graph.resolve(testLogger);

            expect(options.subtitle.text).toBe('user');
            expect(graph.getOptionSource(['subtitle', 'text'])).toBeUndefined();
        });

        describe('$clone', () => {
            const cloneConfig = {
                line: {
                    title: { color: 'title default', fontSize: 10 },
                    axes: {
                        category: {
                            label: { color: 'axis default', fontSize: 9, border: { enabled: false } },
                            bottom: { label: { $clone: { $path: '/title' } } },
                        },
                    },
                },
            };
            const resolveAxisLabel = (options: PlainObject, themeOverrides?: PlainObject) => {
                const graph = new OptionsGraph(cloneConfig, prepareOptions(options), undefined, {}, {}, themeOverrides);
                return { label: graph.resolve(testLogger).axes.x.label, graph };
            };

            it('should give a cloned default precedence over the target defaults, as a default', () => {
                const { label, graph } = resolveAxisLabel({});

                expect(label).toMatchObject({ color: 'title default', fontSize: 10 });
                expect(graph.getOptionSource(['axes', 'x', 'label', 'color'])).toBeUndefined();
            });

            it('should give a theme override of the target precedence over a cloned default', () => {
                const { label } = resolveAxisLabel({}, { line: { axes: { category: { label: { color: 'axis' } } } } });

                expect(label.color).toBe('axis');
            });

            it('should give a user option of the target precedence over a cloned default', () => {
                const { label } = resolveAxisLabel({
                    axes: {
                        x: { type: 'category', position: 'bottom', label: { color: 'user axis' } },
                        y: { type: 'number', position: 'left' },
                    },
                });

                expect(label.color).toBe('user axis');
            });

            it('should clone a user option as a user option', () => {
                const { label, graph } = resolveAxisLabel(
                    { title: { color: 'user title' } },
                    { line: { axes: { category: { label: { color: 'axis' } } } } }
                );

                expect(label.color).toBe('user title');
                expect(graph.getOptionSource(['axes', 'x', 'label', 'color'])).toBe('user');
            });

            it('should give a theme override of the target precedence under an empty user source', () => {
                const { label } = resolveAxisLabel(
                    { title: {} },
                    { line: { axes: { category: { label: { color: 'axis' } } } } }
                );

                expect(label.color).toBe('axis');
            });

            it('should let a cloned theme override enable the target container', () => {
                const { label } = resolveAxisLabel({}, { line: { title: { border: { stroke: 'red' } } } });

                expect(label.border).toEqual({ enabled: true, stroke: 'red' });
            });

            it('should let an empty cloned theme override enable the target container', () => {
                const { label } = resolveAxisLabel({}, { line: { title: { border: {} } } });

                expect(label.border).toEqual({ enabled: true });
            });

            it('should keep a user disable of the source container over a cloned theme override', () => {
                const { label } = resolveAxisLabel(
                    { title: { border: { enabled: false } } },
                    { line: { title: { border: { stroke: 'red' } } } }
                );

                expect(label.border).toEqual({ enabled: false, stroke: 'red' });
            });

            it('should not let a theme override of the target enable the target container', () => {
                const { label } = resolveAxisLabel(
                    {},
                    { line: { axes: { category: { label: { border: { stroke: 'red' } } } } } }
                );

                expect(label.border).toEqual({ enabled: false, stroke: 'red' });
            });
        });

        it('should keep the sources after the graph is cleared', () => {
            const graph = createOptionsGraph(getChartTheme(undefined), prepareOptions({ title: { text: 'user' } }));
            graph.resolve(testLogger);
            graph.clearSafe();

            expect(graph.getOptionSource(['title', 'text'])).toBe('user');
        });
    });

    describe('theme values over operation defaults', () => {
        const sides = (top: number, right: number, bottom: number, left: number) => ({ top, right, bottom, left });

        it.each([
            ['a plain default', 1, 2, undefined, 2],
            [
                'an object default, by key',
                { a: 1, b: { c: 1, d: 1 } },
                { b: { c: 2 } },
                undefined,
                { a: 1, b: { c: 2, d: 1 } },
            ],
            ['a conditional default', { $if: [true, 1, 3] }, 2, undefined, 2],
            [
                '$apply',
                { $apply: { a: 1, b: { c: 1, d: 1 } } },
                { b: { c: 2 } },
                [{ a: 5 }],
                [{ a: 5, b: { c: 2, d: 1 } }],
            ],
            [
                '$apply with another $apply',
                { $apply: { a: 1, b: { c: 1, d: 1 } } },
                { $apply: { b: { c: 2 } } },
                [{ a: 5 }],
                [{ a: 5, b: { c: 2, d: 1 } }],
            ],
            ['$applyCycle', { $applyCycle: [['x']] }, ['y', 'z'], undefined, ['y', 'z']],
            ['$applySwitch', { $applySwitch: [{ $path: 'type' }, 1, ['a', { b: 1 }]] }, 2, undefined, 2],
            [
                "$applySwitch without losing the user's case",
                { $applySwitch: [{ $path: 'type' }, 1, ['a', { b: 1 }]] },
                2,
                { type: 'a' },
                { type: 'a', b: 1 },
            ],
            ['$applyLineDash', { $applyLineDash: [[], 1] }, [4, 2], undefined, [4, 2]],
            ['$applyLineDash with a named dash', { $applyLineDash: [[4, 2], 1] }, 'solid', undefined, []],
            [
                '$applyLineDash with an operation',
                { $applyLineDash: [[4, 2], 1] },
                { $if: [true, 'solid', 'dot'] },
                undefined,
                [],
            ],
            ['$merge', { $merge: [{ a: 1, b: 1 }] }, { a: 2 }, undefined, { a: 2, b: 1 }],
            ['$applyPadding with a number', { $applyPadding: sides(1, 2, 3, 4) }, 8, undefined, sides(8, 8, 8, 8)],
            ['$applyPadding with some sides', { $applyPadding: 4 }, { top: 8 }, undefined, sides(8, 4, 4, 4)],
            [
                '$applyPadding with some sides of a conditional default',
                { $applyPadding: { $if: [true, sides(1, 2, 3, 4), 0] } },
                { top: 8 },
                undefined,
                sides(8, 2, 3, 4),
            ],
            [
                '$applyPadding beneath the user',
                { $applyPadding: 4 },
                { top: 8, left: 8 },
                { top: 1 },
                sides(1, 4, 4, 8),
            ],
        ])('should merge into %s', (_name, defaultValue, themeValue, userValue, expected) => {
            const config = { line: mergeThemeValues({ option: themeValue }, { option: defaultValue }) };
            const userOptions = prepareOptions(userValue === undefined ? {} : { option: userValue });

            expect(new OptionsGraph(config, userOptions).resolve(testLogger).option).toStrictEqual(expected);
        });

        it('should still put theme overrides above the theme values', () => {
            const config = {
                line: mergeThemeValues({ padding: { top: 8, left: 8 } }, { padding: { $applyPadding: 4 } }),
            };
            const overrides = { line: { padding: { top: 6 } } };
            const graph = new OptionsGraph(config, prepareOptions({}), undefined, {}, {}, overrides);

            expect(graph.resolve(testLogger).padding).toStrictEqual(sides(6, 4, 4, 8));
        });
    });
});
