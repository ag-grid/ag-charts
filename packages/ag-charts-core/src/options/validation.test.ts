import type { Mock } from 'vitest';
import { afterEach, beforeEach, describe, expect, vi } from 'vitest';

import { Logger, reset as resetLogger } from '../logging/logger';
import { RegistryMode, reset as resetRegistry, setRegistryMode } from '../modules/moduleRegistry';
import { textOrSegments } from './chartDefaults';
import {
    colorOrRef,
    colorOrRefNoOperator,
    fontFamilyFull,
    fontFamilyNoOperator,
    padding,
    themeOperator,
} from './optionsDefaults';
import {
    ErrorType,
    type OptionsDefs,
    type ValidateParams,
    ValidationError,
    type Validator,
    type ValidatorContext,
    type ValidatorResult,
    and,
    array,
    arrayLength,
    arrayOf,
    arrayOfDefs,
    attachDescription,
    boolean,
    callback,
    callbackDefs,
    callbackOf,
    color,
    constant,
    date,
    deprecated,
    enterprise,
    greaterThan,
    instanceOf,
    lessThan,
    number,
    numericValue,
    object,
    optionsDefs,
    or,
    partial,
    positiveNumber,
    ratio,
    required,
    resetRememberedResults,
    string,
    typeUnion,
    union,
    unionOrArray,
    validate as validateOptions,
} from './validation';

const validationLogger = new Logger();

// Every case validates through the suite's Logger, so advisory output is captured rather than ambient.
const validate = <T>(options: unknown, defs: OptionsDefs<T>, path = '', params: Partial<ValidateParams> = {}) =>
    validateOptions<T>(options, defs, path, { logger: validationLogger, ...params });

function isValid<T extends object>(options: unknown, defs: OptionsDefs<T>, path?: string): options is T {
    const { invalid } = validate(options, defs, path);
    return invalid.length === 0;
}

describe('Validation utils', () => {
    const mockContext = (): ValidatorContext => ({
        options: {},
        path: 'pathTo',
        params: { logger: validationLogger },
    });
    const isValidatorResultValid = (result: ValidatorResult | boolean) =>
        typeof result === 'object' ? result.valid : result;
    const runValidator = (validator: Validator, value: unknown, context: ValidatorContext = mockContext()) =>
        isValidatorResultValid(validator(value, context));

    beforeEach(() => {
        console.warn = vi.fn();
        resetLogger();
        validationLogger.reset();
    });

    describe('Base Validators', () => {
        describe('Primitive type validators', () => {
            test.each([
                [string, 'hello', true],
                [string, 42, false],
                [number, 42, true],
                [number, '42', false],
                [number, 42n, false],
                [numericValue, 42, true],
                [numericValue, 42n, true],
                [numericValue, '42', false],
                [numericValue, Number.NaN, false],
                [boolean, true, true],
                [boolean, 'false', false],
                [object, {}, true],
                [object, [], false],
                [array, [], true],
                [array, 'not an array', false],
                [date, new Date(), true],
                [date, 'not a date', false],
                [callback, () => {}, true],
                [callback, 'not a function', false],
            ])('%p validates %p as %p', (validator, input, expected) => {
                expect(runValidator(validator, input)).toBe(expected);
            });
        });

        describe('Specialized type validators', () => {
            test.each([
                [positiveNumber, 1, true],
                [positiveNumber, -1, false],
                [ratio, 0.5, true],
                [ratio, -0.1, false],
                [ratio, 1.1, false],
                [lessThan('contextKey'), 4.2, true],
                [lessThan('contextKey'), 420, false],
                [lessThan('contextKey'), 4n, true],
                [lessThan('contextKey'), 420n, false],
                [greaterThan('contextKey'), 420n, true],
            ])('%p validates %p as %p', (validator, input, expected) => {
                expect(
                    runValidator(validator, input, {
                        options: { contextKey: 42 },
                        path: '',
                        params: { logger: validationLogger },
                    })
                ).toBe(expected);
            });
        });

        test('numericValue rejects an out-of-range bigint cleanly without throwing (AG-16608)', () => {
            // Stringifying a bigint in the error message would otherwise crash.
            const def = { min: numericValue, max: and(numericValue, greaterThan('min')) };
            expect(() => validate({ min: 10n, max: 1n }, def)).not.toThrow();
            expect(isValid<{ min: bigint; max: bigint }>({ min: 10n, max: 1n }, def)).toBe(false);
            expect(isValid<{ min: bigint; max: bigint }>({ min: 1n, max: 10n }, def)).toBe(true);
        });
    });

    describe('Combination Validators', () => {
        const isNonEmptyString = and(string, (value) => value !== '');
        const isStringOrNumber = or(string, number);

        test('and combines validators correctly', () => {
            expect(runValidator(isNonEmptyString, 'hello')).toBe(true);
            expect(runValidator(isNonEmptyString, '')).toBe(false);
            expect(runValidator(isNonEmptyString, 42)).toBe(false);
        });

        test('or combines validators correctly', () => {
            expect(runValidator(isStringOrNumber, 'hello')).toBe(true);
            expect(runValidator(isStringOrNumber, 42)).toBe(true);
            expect(runValidator(isStringOrNumber, true)).toBe(false);
        });
    });

    describe('Complex Validators and Validation Function', () => {
        const isNonEmptyString = and(string, (value) => value !== '');
        const userOptionsDef = {
            name: isNonEmptyString,
            age: positiveNumber,
            hobbies: arrayOf(string),
        };

        test('validates complex objects correctly', () => {
            const validUser = { name: 'John', age: 30, hobbies: ['coding', 'reading'] };
            const invalidUser = { name: '', age: 30, hobbies: ['coding', 42] }; // Invalid name and one invalid hobby

            expect(isValid(validUser, userOptionsDef)).toBe(true);
            expect(isValid(invalidUser, userOptionsDef)).toBe(false);
        });
    });

    describe('Utility Functions', () => {
        test('required marks a validator as required', () => {
            expect(isValid<{ value: string }>({ value: '' }, { value: required(string) })).toBe(true);
            expect(isValid<{ value: string }>({ value: undefined }, { value: required(string) })).toBe(false);
        });

        test('partial makes required entries optional without loosening their validators', () => {
            const defs = partial<{ key: string; size: number }>({ key: required(string), size: number });
            expect(isValid({ size: 1 }, defs)).toBe(true);
            expect(isValid({ key: 'x' }, defs)).toBe(true);
            expect(isValid({ key: 1 }, defs)).toBe(false);
        });

        test('attachDescription adds a description to a validator', () => {
            const describedValidator = attachDescription(
                (value: unknown, context) => string(value, context) === true && value !== '',
                'a non-empty string'
            );
            expect(validate<{ str: string }>({ str: '' }, { str: describedValidator }).invalid).toMatchSnapshot();
        });

        describe('enterprise wrapper', () => {
            afterEach(() => resetRegistry());

            test('passes values through when enterprise is registered', () => {
                setRegistryMode(RegistryMode.Enterprise);
                const { cleared, invalid } = validate<{ key: string }>({ key: 'x' }, { key: enterprise(string) });
                expect(cleared).toEqual({ key: 'x' });
                expect(invalid).toEqual([]);
            });

            test('strips defined values and fires a single warnOnce when enterprise is not registered', () => {
                const { cleared, invalid } = validate<{ key: string }>(
                    { key: 'x' },
                    { key: enterprise(string) },
                    'series[0]',
                    { logger: validationLogger }
                );
                expect(cleared).toEqual({ key: null });
                // The gate uses warnOnce directly so the error is not propagated through the
                // invalid array (avoids repeat logging across update cycles).
                expect(invalid).toEqual([]);
                expect(console.warn).toHaveBeenCalledTimes(1);
                expect((console.warn as Mock).mock.calls[0][0]).toContain('AG Charts Enterprise');
                expect((console.warn as Mock).mock.calls[0][0]).toContain('series[0].key');
            });

            test('dedupes repeat validations of the same path', () => {
                const defs = { key: enterprise(string) };
                const params = { logger: validationLogger };
                validate<{ key: string }>({ key: 'x' }, defs, 'series[0]', params);
                validate<{ key: string }>({ key: 'x' }, defs, 'series[0]', params);
                validate<{ key: string }>({ key: 'x' }, defs, 'series[0]', params);
                // warnOnce caches by message — the same path logs once.
                expect(console.warn).toHaveBeenCalledTimes(1);
            });

            test('stays silent when the value is undefined', () => {
                const { invalid } = validate<{ key?: string }>({ key: undefined }, { key: enterprise(string) });
                expect(invalid).toEqual([]);
                expect(console.warn).not.toHaveBeenCalled();
            });

            test('strips nested enterprise option defs', () => {
                const { cleared, invalid } = validate<{ scale: { fills: string[] } }>(
                    { scale: { fills: ['#fff'] } },
                    { scale: enterprise({ fills: arrayOf(string) }) },
                    '',
                    { logger: validationLogger }
                );
                expect(cleared).toEqual({ scale: null });
                expect(invalid).toEqual([]);
                expect(console.warn).toHaveBeenCalledTimes(1);
                expect((console.warn as Mock).mock.calls[0][0]).toContain('AG Charts Enterprise');
            });

            test('throws when composed with required() in either order', () => {
                expect(() => enterprise(required(string))).toThrow(/enterprise.*required/);
                expect(() => required(enterprise(string))).toThrow(/required.*enterprise/);
            });
        });
    });

    describe('deprecated wrapper', () => {
        afterEach(() => validationLogger.setEnabledLevels(['error', 'warning', 'deprecation']));

        test('reports the notice and path once at the default console level', () => {
            const { cleared, invalid } = validate<{ colorScale: string }>(
                { colorScale: 'red' },
                { colorScale: deprecated(string, 'Use `colorScale.fills` instead.') }
            );
            expect(cleared).toEqual({ colorScale: 'red' });
            expect(invalid).toEqual([]);
            expect(console.warn).toHaveBeenCalledTimes(1);
            expect((console.warn as Mock).mock.calls[0][0]).toContain(
                'Option `colorScale` is deprecated. Use `colorScale.fills` instead.'
            );
        });

        test('silences the notice once "deprecation" is deselected from the console levels', () => {
            validationLogger.setEnabledLevels(['error', 'warning']);
            const { cleared } = validate<{ colorScale: string }>(
                { colorScale: 'red' },
                { colorScale: deprecated(string, 'Use `colorScale.range` instead.') }
            );
            expect(cleared).toEqual({ colorScale: 'red' });
            expect(console.warn).not.toHaveBeenCalled();
        });

        test('stays silent under silentAdvisories', () => {
            validate<{ colorScale: string }>(
                { colorScale: 'red' },
                { colorScale: deprecated(string, 'Use `colorScale.range` instead.') },
                '',
                { silentAdvisories: true }
            );
            expect(console.warn).not.toHaveBeenCalled();
        });
    });

    describe('Union Validator', () => {
        const isRedOrBlue = union('red', 'blue');

        test('validates correctly against multiple allowed values', () => {
            expect(runValidator(isRedOrBlue, 'red')).toBe(true);
            expect(runValidator(isRedOrBlue, 'blue')).toBe(true);
            expect(runValidator(isRedOrBlue, 'green')).toBe(false);
        });
    });

    describe('UnionOrArray Validator', () => {
        const isRedOrBlue = unionOrArray('red', 'blue');

        test('validates a single keyword or a non-empty array of keywords', () => {
            expect(runValidator(isRedOrBlue, 'red')).toBe(true);
            expect(runValidator(isRedOrBlue, ['red'])).toBe(true);
            expect(runValidator(isRedOrBlue, ['blue', 'red'])).toBe(true);
            expect(runValidator(isRedOrBlue, 'green')).toBe(false);
            expect(runValidator(isRedOrBlue, ['blue', 'green'])).toBe(false);
        });

        test('rejects an empty array', () => {
            expect(runValidator(isRedOrBlue, [])).toBe(false);

            const { invalid } = validate({ placement: [] }, { placement: isRedOrBlue });
            expect(invalid.map(String)).toEqual([
                "Option `placement` cannot be set to `[]`; expecting a keyword such as 'red' or 'blue' or a non-empty array containing these keywords, ignoring.",
            ]);
        });
    });

    describe('Constant Validator', () => {
        const isTrue = constant(true);

        test('validates only the exact value', () => {
            expect(runValidator(isTrue, true)).toBe(true);
            expect(runValidator(isTrue, false)).toBe(false);
            expect(runValidator(isTrue, 'true')).toBe(false);
        });
    });

    describe('InstanceOf Validator', () => {
        class TestClass {}

        const isInstanceOfTestClass = instanceOf(TestClass);

        test('validates instances of the specified class', () => {
            expect(runValidator(isInstanceOfTestClass, new TestClass())).toBe(true);
            expect(runValidator(isInstanceOfTestClass, {})).toBe(false);
        });
    });

    describe('ArrayOf Validator', () => {
        const isArrayOfStrings = arrayOf(string);

        test('validates arrays where every element passes the given validator', () => {
            expect(runValidator(isArrayOfStrings, ['a', 'b', 'c'])).toBe(true);
            expect(runValidator(isArrayOfStrings, ['a', 1, 'c'])).toBe(false);
            expect(runValidator(isArrayOfStrings, 'not an array')).toBe(false);
        });
    });

    describe('Callback Validators', () => {
        const warnings = () => (console.warn as Mock).mock.calls.map((call) => String(call[0]));
        const wrapFormatter = (
            validator: Validator,
            returnValue: unknown,
            path = 'formatter',
            description?: string
        ) => {
            const { cleared } = callbackOf(validator, description)(() => returnValue, {
                options: {},
                path,
                params: { logger: validationLogger },
            }) as ValidatorResult;
            return (cleared as (...args: any[]) => any)();
        };

        test('emits a targeted warning per invalid array element/property', () => {
            const validator = arrayOfDefs<{ text: string }>({ text: required(string) }, 'text segment');
            wrapFormatter(validator, [{ text: 'ok' }, { text: 123 }, 42], 'formatter', 'text segments');

            const msgs = warnings();
            expect(msgs).toHaveLength(2);
            expect(msgs[0]).toContain('invalid property `[1].text`');
            expect(msgs[0]).toContain('expecting a string');
            expect(msgs[1]).toContain('invalid value `42`');
            expect(msgs[1]).toContain('expecting text segments');
        });

        test('adds light-dark() advice when a callback returns a light-dark() colour', () => {
            wrapFormatter(color, 'light-dark(red, blue)', 'series[0].fill');

            const msgs = warnings();
            expect(msgs).toHaveLength(1);
            expect(msgs[0]).toContain('Callback `series[0].fill` returned an invalid value `"light-dark(red, blue)"`');
            expect(msgs[0]).toContain(
                'light-dark() is not supported because charts are drawn on a canvas; use CSS variables or separate light and dark themes instead, ignoring.'
            );
        });

        test('reports the offending sub-property for an invalid segment value', () => {
            const result = wrapFormatter(
                textOrSegments,
                [{ type: 'image', url: 'https://example.com/de.png', width: 20, height: 13, verticalAlign: 't0p' }],
                'axes[0].label.formatter'
            );

            const msgs = warnings();
            expect(msgs).toHaveLength(1);
            expect(msgs[0]).toContain('invalid property `[0].verticalAlign`');
            expect(msgs[0]).toContain('"t0p"');
            expect(msgs[0]).toContain("expecting a keyword such as 'baseline', 'top', 'middle' or 'bottom'");
            // The bad property is dropped; the rest of the segment is preserved so the label still renders.
            expect(result).toEqual([{ type: 'image', url: 'https://example.com/de.png', width: 20, height: 13 }]);
        });

        test('warns only about the invalid property and keeps valid sibling segments', () => {
            const result = wrapFormatter(
                textOrSegments,
                [
                    { type: 'text', text: 'Germany' },
                    { type: 'image', url: 'https://example.com/de.png', width: 20, height: 13, verticalAlign: 'nope' },
                ],
                'axes[0].label.formatter'
            );

            const msgs = warnings();
            expect(msgs).toHaveLength(1);
            expect(msgs[0]).toContain('invalid property `[1].verticalAlign`');
            expect(result).toEqual([
                { type: 'text', text: 'Germany' },
                { type: 'image', url: 'https://example.com/de.png', width: 20, height: 13 },
            ]);
        });
    });

    describe('OptionsDefs Validator', () => {
        const optionDefsValidator = optionsDefs<{ key1?: string; key2?: number }>({
            key1: string,
            key2: required(number),
        });

        test('validates objects against provided definitions', () => {
            expect(runValidator(optionDefsValidator, { key1: 'value', key2: 42 })).toBe(true);
            expect(runValidator(optionDefsValidator, { key1: 'value', key2: 'not a number' })).toBe(false);
        });
    });

    describe('TypeUnion Validator', () => {
        test('validates an object by the `type` property', () => {
            const isTypeUnionOfFoo = optionsDefs(
                typeUnion<{ type: 'a'; aa?: boolean } | { type: 'b'; bb: number }>(
                    {
                        a: { aa: boolean },
                        b: { bb: required(number) },
                    },
                    'an object'
                )
            );
            expect(runValidator(isTypeUnionOfFoo, { type: 'a', aa: true })).toBe(true);
            expect(runValidator(isTypeUnionOfFoo, { type: 'a' })).toBe(true);
            expect(runValidator(isTypeUnionOfFoo, { type: 'b', bb: 1 })).toBe(true);
            expect(runValidator(isTypeUnionOfFoo, { type: 'b' })).toBe(false);
            expect(runValidator(isTypeUnionOfFoo, { type: 'b', bb: false })).toBe(false);
            expect(runValidator(isTypeUnionOfFoo, { type: 'a', aa: 'not a boolean' })).toBe(true);
            expect(runValidator(isTypeUnionOfFoo, { type: 'a', bb: 1 })).toBe(true);
            expect(runValidator(isTypeUnionOfFoo, { type: 'c', aa: 1 })).toBe(false);
        });

        test('validates an object by the `type` property with a default type', () => {
            const isTypeUnionOfFoo = optionsDefs(
                typeUnion<{ type: 'a'; aa?: boolean } | { type: 'b'; bb: number }>(
                    {
                        a: { aa: boolean },
                        b: { bb: required(number) },
                    },
                    'an object',
                    'b' // Default type.
                )
            );

            expect(runValidator(isTypeUnionOfFoo, {})).toBe(false);
            expect(runValidator(isTypeUnionOfFoo, { aa: true })).toBe(false);
            expect(runValidator(isTypeUnionOfFoo, { bb: 1 })).toBe(true);

            expect(runValidator(isTypeUnionOfFoo, { type: 'a' })).toBe(true);
            expect(runValidator(isTypeUnionOfFoo, { type: 'a', aa: true })).toBe(true);
            expect(runValidator(isTypeUnionOfFoo, { type: 'b', bb: 1 })).toBe(true);
            expect(runValidator(isTypeUnionOfFoo, { type: 'b' })).toBe(false);
            expect(runValidator(isTypeUnionOfFoo, { type: 'b', bb: false })).toBe(false);
            expect(runValidator(isTypeUnionOfFoo, { type: 'a', aa: 'not a boolean' })).toBe(true);
            expect(runValidator(isTypeUnionOfFoo, { type: 'a', bb: 1 })).toBe(true);
            expect(runValidator(isTypeUnionOfFoo, { type: 'c', aa: 1 })).toBe(false);
        });

        test('nested warning messages should attach type to option path', () => {
            const nestedTypeUnionDefs = {
                test: typeUnion<any>(
                    {
                        a: { sub: { value: boolean } },
                        b: { sub: { value: number } },
                    },
                    'a test object'
                ),
            };
            const result = validate({ test: { type: 'b', sub: { value: true } } }, nestedTypeUnionDefs);
            expect(result.invalid.map(String)).toMatchSnapshot();
        });
    });

    describe('Disabled nodes (enabled: false)', () => {
        const defs = { enabled: boolean, value: required(number) };
        const skipDisabled = { skipDisabledNodeValidation: true };

        test('skips required-field enforcement for a disabled node when opted in', () => {
            const { cleared, invalid } = validate({ enabled: false }, defs, '', skipDisabled);
            expect(invalid).toEqual([]);
            expect(cleared).toEqual({ enabled: false });
        });

        test('still enforces required fields on a disabled node without the opt-in', () => {
            expect(validate({ enabled: false }, defs).invalid).not.toEqual([]);
        });

        test('still enforces required fields when the node is not disabled', () => {
            expect(validate({ enabled: true }, defs, '', skipDisabled).invalid).not.toEqual([]);
            expect(validate({}, defs, '', skipDisabled).invalid).not.toEqual([]);
        });

        test('skips the discriminant requirement for a disabled type-union node when opted in', () => {
            const unionDefs = typeUnion<
                { type: 'a'; enabled?: boolean; aa?: boolean } | { type: 'b'; enabled?: boolean; bb: number }
            >({ a: { enabled: boolean, aa: boolean }, b: { enabled: boolean, bb: required(number) } }, 'an object');

            // Disabled with no `type`: no "type is required" error, `enabled` flag preserved.
            const noType = validate({ enabled: false }, unionDefs, '', skipDisabled);
            expect(noType.invalid).toEqual([]);
            expect(noType.cleared).toEqual({ enabled: false });

            // Disabled, matching branch but missing its required field: no error.
            expect(validate({ type: 'b', enabled: false }, unionDefs, '', skipDisabled).invalid).toEqual([]);

            // Without the opt-in, a disabled union node still warns about the missing discriminant.
            expect(validate({ enabled: false }, unionDefs).invalid).not.toEqual([]);

            // Enabled equivalents still warn about the missing discriminant / required field.
            expect(validate({}, unionDefs, '', skipDisabled).invalid).not.toEqual([]);
            expect(validate({ type: 'b' }, unionDefs, '', skipDisabled).invalid).not.toEqual([]);
        });
    });

    describe('Conditional Validators', () => {
        const axisSchema: OptionsDefs<any> = {
            min: and(number, lessThan('max')),
            max: and(number, greaterThan('min')),
        };

        test('validates axis schema with min and max constraints', () => {
            const validAxis = { min: 0, max: 100 };
            const invalidAxis = { min: 100, max: 0 };

            expect(isValid(validAxis, axisSchema)).toBe(true);
            expect(isValid(invalidAxis, axisSchema)).toBe(false);
        });

        test('validates axis schema with optional min/max', () => {
            expect(isValid({ min: 1000 }, axisSchema)).toBe(true);
            expect(isValid({ max: 100 }, axisSchema)).toBe(true);

            const { cleared, invalid } = validate({ min: 1000, max: '100' }, axisSchema);
            expect(cleared).toEqual({ min: 1000 });
            expect(invalid).toMatchSnapshot();
        });
    });

    describe('Main Validation Function', () => {
        const userSchema: OptionsDefs<any> = {
            name: required(string),
            age: and(number, positiveNumber),
            hobbies: arrayOf(string),
            address: {
                street: string,
                city: string,
            },
        };

        test('validates a complex object with nested structures against a schema', () => {
            const validUser = {
                name: 'John Doe',
                age: 30,
                hobbies: ['reading', 'gaming'],
                address: {
                    street: '123 Elm St',
                    city: 'Springfield',
                },
            };

            const invalidUser = {
                age: -5, // positiveNumber failure
                hobbies: ['reading', 123], // arrayOf failure
                address: {
                    street: '123 Elm St',
                },
            };

            expect(isValid(validUser, userSchema)).toBe(true);
            expect(isValid(invalidUser, userSchema)).toBe(false);
        });
    });

    describe('Validate Method', () => {
        const userSchema: OptionsDefs<any> = {
            name: required(string),
            type: string,
            age: positiveNumber,
            hobbies: arrayOf(string),
            address: {
                street: string,
                city: string,
            },
        };

        test('validate returns expected validated object and errors', () => {
            const validUser = {
                name: 'John Doe',
                age: 30,
                hobbies: ['reading', 'gaming'],
                address: {
                    street: '123 Elm St',
                    city: 'Springfield',
                },
            };

            const invalidUser = {
                name: undefined, // Required failure
                age: -5, // positiveNumber failure
                hobbies: ['reading', 123], // arrayOf failure
                address: {
                    street: '123 Elm St',
                    city: '',
                },
                extraField: 'should be ignored', // Unknown option
                typo: 'should suggest fuzzy match', // Unknown option
            };

            const { cleared: validatedValidUser, invalid: errorsValidUser } = validate(validUser, userSchema);
            const { cleared: validatedInvalidUser, invalid: errorsInvalidUser } = validate(invalidUser, userSchema);

            expect(validatedValidUser).toEqual(validUser);
            expect(errorsValidUser).toEqual([]);

            expect(validatedInvalidUser).toEqual({
                address: {
                    street: '123 Elm St',
                    city: '',
                },
            });
            expect(errorsInvalidUser).toMatchSnapshot();
        });

        test('nested validations returns all levels of validation errors', () => {
            const complexOptionsDef = {
                employees: and(
                    arrayOf(
                        or(
                            string,
                            optionsDefs<any>(
                                {
                                    name: required(string),
                                    age: positiveNumber,
                                    salaries: arrayOf(positiveNumber),
                                    employers: arrayOfDefs<any>(
                                        {
                                            name: required(string),
                                            department: union('a', 'b', 'c'),
                                        },
                                        'an employers array'
                                    ),
                                },
                                'person details'
                            )
                        )
                    ),
                    arrayLength(1)
                ),
            };

            const validOptions = {
                employees: [
                    'John Doe',
                    {
                        name: 'John Doe',
                        age: 30,
                        position: 'NA',
                        salaries: [10_000, 22_000, 45_000],
                        employers: [
                            { name: 'Dave', department: 'b' },
                            { name: 'John', department: 'c' },
                        ],
                    },
                ],
            };

            const invalidOptions = {
                employees: [
                    1337,
                    {
                        age: 30,
                        position: 'NA',
                        salaries: [10_000, 22_000, '45_000'],
                        employers: [
                            { name: 'Dave', department: 'd' },
                            { employeeId: 'John', department: 'c' },
                        ],
                    },
                ],
            };

            expect(validate(validOptions, complexOptionsDef)).toMatchSnapshot();
            expect(validate(invalidOptions, complexOptionsDef)).toMatchSnapshot();
            expect(validate({ employees: [] }, complexOptionsDef)).toMatchSnapshot();
        });

        it('omits the generic error only when the validator reported one at the same path', () => {
            const selfError = attachDescription(
                (value: unknown, context: ValidatorContext): ValidatorResult => ({
                    valid: false,
                    cleared: null,
                    invalid: [new ValidationError(ErrorType.Invalid, 'a specific value', value, context.path)],
                }),
                'a generic value'
            );
            const childError = attachDescription(
                (value: unknown, context: ValidatorContext): ValidatorResult => ({
                    valid: false,
                    cleared: null,
                    invalid: [new ValidationError(ErrorType.Invalid, 'a specific value', value, context.path, 'child')],
                }),
                'a generic value'
            );

            const messages = (defs: OptionsDefs<any>) => validate({ option: 'bad' }, defs, 'root').invalid.map(String);

            expect(messages({ option: selfError })).toEqual([
                'Option `root.option` cannot be set to `"bad"`; expecting a specific value, ignoring.',
            ]);
            expect(messages({ option: childError })).toEqual([
                'Option `root.option.child` cannot be set to `"bad"`; expecting a specific value, ignoring.',
                'Option `root.option` cannot be set to `"bad"`; expecting a generic value, ignoring.',
            ]);
        });
    });

    describe('themeOperator', () => {
        const operator = { $ref: 'foregroundColor' };
        const themeContext = (): ValidatorContext => ({
            ...mockContext(),
            params: { logger: validationLogger, themeOperators: true },
        });

        it.each([
            ['themeOperator', themeOperator],
            ['colorOrRef', colorOrRef],
            ['fontFamilyFull', fontFamilyFull],
        ])('%s accepts a theme operator only when validating a theme', (_name, validator) => {
            expect(runValidator(validator, operator)).toBe(false);
            expect(runValidator(validator, operator, themeContext())).toBe(true);
        });

        it('rejects a theme operator returned by a callbackOf callback declared in a theme', () => {
            const { cleared } = callbackOf(colorOrRef)(() => operator, themeContext()) as ValidatorResult;
            expect((cleared as () => unknown)()).toBeUndefined();
            expect(console.warn).toHaveBeenCalled();
        });

        it('rejects a theme operator returned by a callbackDefs callback declared in a theme', () => {
            const { cleared } = callbackDefs<{ fill?: string }>({ fill: colorOrRef })(
                () => ({ fill: operator }),
                themeContext()
            ) as ValidatorResult;
            expect((cleared as () => unknown)()).toEqual({});
            expect(console.warn).toHaveBeenCalled();
        });
    });

    describe('colorOrRefNoOperator', () => {
        it('accepts a colour string and a colour ref', () => {
            expect(isValid({ c: 'red' }, { c: colorOrRefNoOperator })).toBe(true);
            expect(isValid({ c: { ref: 'accentColor' } }, { c: colorOrRefNoOperator })).toBe(true);
            expect(
                isValid({ c: { ref: 'accentColor', mix: 0.5, onto: 'backgroundColor' } }, { c: colorOrRefNoOperator })
            ).toBe(true);
        });

        it('rejects a theme operator', () => {
            const operator = { $ref: 'foregroundColor' };
            expect(isValid({ c: operator }, { c: colorOrRefNoOperator })).toBe(false);
            expect(validate({ c: operator }, { c: colorOrRefNoOperator }).cleared).toEqual({});
        });
    });

    describe('fontFamilyNoOperator', () => {
        it('accepts a string, a google font and a list of them', () => {
            expect(isValid({ f: 'serif' }, { f: fontFamilyNoOperator })).toBe(true);
            expect(isValid({ f: { googleFont: 'Roboto' } }, { f: fontFamilyNoOperator })).toBe(true);
            expect(isValid({ f: [{ googleFont: 'Roboto' }, 'serif'] }, { f: fontFamilyNoOperator })).toBe(true);
        });

        it('rejects a theme operator', () => {
            const operator = { $ref: 'axisLabelFontFamily' };
            expect(isValid({ f: operator }, { f: fontFamilyNoOperator })).toBe(false);
            expect(validate({ f: operator }, { f: fontFamilyNoOperator }).cleared).toEqual({});
        });
    });

    describe('colorOrRef ontoColor', () => {
        it('accepts a literal color as ontoColor', () => {
            expect(isValid({ c: { ref: 'accentColor', mix: 0.5, ontoColor: '#ff5733' } }, { c: colorOrRef })).toBe(
                true
            );
        });

        it('accepts a var() as ontoColor', () => {
            expect(isValid({ c: { ref: 'accentColor', mix: 0.5, ontoColor: 'var(--brand)' } }, { c: colorOrRef })).toBe(
                true
            );
        });

        it('accepts an oklch() ontoColor the blend engine can render', () => {
            expect(
                isValid({ c: { ref: 'accentColor', mix: 0.5, ontoColor: 'oklch(0.7 0.15 200)' } }, { c: colorOrRef })
            ).toBe(true);
        });

        it('rejects an ontoColor the blend engine cannot render (e.g. lab/color)', () => {
            expect(
                isValid({ c: { ref: 'accentColor', mix: 0.5, ontoColor: 'lab(50% 40 59.5)' } }, { c: colorOrRef })
            ).toBe(false);
            expect(
                isValid(
                    { c: { ref: 'accentColor', mix: 0.5, ontoColor: 'color(display-p3 1 0.5 0)' } },
                    { c: colorOrRef }
                )
            ).toBe(false);
        });

        it('rejects an ontoColor without a mix', () => {
            expect(isValid({ c: { ref: 'accentColor', ontoColor: '#ff5733' } }, { c: colorOrRef })).toBe(false);
        });

        it('accepts a nested var() fallback as ontoColor', () => {
            expect(
                isValid(
                    { c: { ref: 'accentColor', mix: 0.5, ontoColor: 'var(--brand, var(--fallback))' } },
                    { c: colorOrRef }
                )
            ).toBe(true);
        });

        it('rejects a malformed var() (unclosed or trailing text)', () => {
            expect(isValid({ c: { ref: 'accentColor', mix: 0.5, ontoColor: 'var(--brand' } }, { c: colorOrRef })).toBe(
                false
            );
            expect(
                isValid({ c: { ref: 'accentColor', mix: 0.5, ontoColor: 'var(--brand)junk' } }, { c: colorOrRef })
            ).toBe(false);
        });
    });

    describe('padding validator (AG-17973)', () => {
        test('rejects a negative scalar padding and warns', () => {
            const { cleared, invalid } = validate<{ padding?: number }>({ padding: -5 }, { padding });
            expect(cleared).toEqual({});
            const messages = invalid.map(String);
            expect(messages).toHaveLength(1);
            expect(messages[0]).toContain('Option `padding` cannot be set to `-5`');
            expect(messages[0]).toContain('expecting a number greater than or equal to 0');
        });

        test('drops only the invalid side of an object padding, keeping the valid sibling', () => {
            const { cleared, invalid } = validate<{ padding?: any }>({ padding: { top: -5, left: 10 } }, { padding });
            expect(cleared).toEqual({ padding: { left: 10 } });
            const messages = invalid.map(String);
            expect(messages).toHaveLength(1);
            expect(messages[0]).toContain('Option `padding.top` cannot be set to `-5`');
        });

        test('accepts zero for both scalar and object padding', () => {
            expect(isValid({ padding: 0 }, { padding })).toBe(true);
            expect(isValid({ padding: { top: 0, right: 0, bottom: 0, left: 0 } }, { padding })).toBe(true);
        });
    });

    describe('callbackDefs result memory', () => {
        type Style = { strokeWidth?: number; fill?: string };

        const warnings = () => (console.warn as Mock).mock.calls.map((call) => String(call[0]));

        /** Wraps `styler`, counting how often each property validator runs. */
        function wrap(styler: (...args: any[]) => unknown, rememberResults: boolean) {
            let validations = 0;
            const defs: OptionsDefs<Style> = {
                strokeWidth: (value, context) => {
                    validations++;
                    return number(value, context);
                },
                fill: string,
            };
            const { cleared } = callbackDefs<Style>(defs, undefined, { rememberResults })(styler, {
                options: {},
                path: 'series[0].itemStyler',
                params: { logger: validationLogger },
            }) as ValidatorResult;
            return {
                call: cleared as (...args: any[]) => Style | undefined,
                validations: () => validations,
            };
        }

        test('runs the callback on every call, remembered or not', () => {
            const styler = vi.fn(() => ({ strokeWidth: 2 }));
            const { call } = wrap(styler, true);

            call();
            call();
            call();

            expect(styler).toHaveBeenCalledTimes(3);
        });

        test('validates each distinct plain result once and returns the same cleared object for equal results', () => {
            let next = { strokeWidth: 2, fill: 'red' };
            const { call, validations } = wrap(() => ({ ...next }), true);

            const first = call();
            const afterFirst = validations();
            expect(afterFirst).toBeGreaterThan(0);
            expect(first).toEqual({ strokeWidth: 2, fill: 'red' });

            for (let i = 0; i < 5; i++) expect(call()).toBe(first);
            expect(validations()).toBe(afterFirst);

            next = { strokeWidth: 3, fill: 'red' };
            const second = call();
            expect(second).toEqual({ strokeWidth: 3, fill: 'red' });
            expect(second).not.toBe(first);
            expect(validations()).toBe(afterFirst * 2);

            // The first result is still remembered after the second was added.
            next = { strokeWidth: 2, fill: 'red' };
            expect(call()).toBe(first);
            expect(validations()).toBe(afterFirst * 2);
        });

        test('validates equal plain results every time without the option', () => {
            const { call, validations } = wrap(() => ({ strokeWidth: 2 }), false);

            call();
            const afterFirst = validations();
            call();
            call();

            expect(validations()).toBe(afterFirst * 3);
        });

        test('does not remember a result with a nested object, and still clears it', () => {
            const { call, validations } = wrap(() => ({ strokeWidth: 1, notAnOption: { a: 1 } }), true);

            expect(call()).toEqual({ strokeWidth: 1 });
            const afterFirst = validations();
            call();

            expect(validations()).toBe(afterFirst * 2);
        });

        test('remembers the cleared form of a result with an invalid property, and keeps the valid properties', () => {
            const { call, validations } = wrap(() => ({ strokeWidth: 'thick', fill: 'red' }), true);

            const first = call();
            const afterFirst = validations();
            expect(first).toEqual({ fill: 'red' });
            expect(call()).toBe(first);

            expect(validations()).toBe(afterFirst);
            expect(warnings().filter((message) => message.includes('invalid property'))).toHaveLength(1);
        });

        test('returns nothing for a result of undefined or null, and does not remember it', () => {
            const results: unknown[] = [undefined, null, { strokeWidth: 2 }, undefined];
            const { call } = wrap(() => results.shift(), true);

            expect(call()).toBeUndefined();
            expect(call()).toBeUndefined();
            expect(call()).toEqual({ strokeWidth: 2 });
            expect(call()).toBeUndefined();
        });

        test('logs a callback that throws and returns nothing, without remembering anything', () => {
            let shouldThrow = true;
            const { call } = wrap(() => {
                if (shouldThrow) throw new Error('boom');
                return { strokeWidth: 2 };
            }, true);

            expect(call()).toBeUndefined();
            expect(warnings().some((message) => message.includes('Uncaught exception in user callback'))).toBe(true);

            shouldThrow = false;
            expect(call()).toEqual({ strokeWidth: 2 });
        });

        test('validates a remembered result again after the results are reset', () => {
            const { call, validations } = wrap(() => ({ strokeWidth: 2 }), true);

            const first = call();
            const afterFirst = validations();
            resetRememberedResults(call);
            const second = call();

            expect(second).toEqual(first);
            expect(second).not.toBe(first);
            expect(validations()).toBe(afterFirst * 2);
        });

        test('ignores a reset of a callback that remembers nothing', () => {
            const { call, validations } = wrap(() => ({ strokeWidth: 2 }), false);

            call();
            const afterFirst = validations();
            resetRememberedResults(call);
            resetRememberedResults(undefined);
            call();

            expect(validations()).toBe(afterFirst * 2);
        });

        test('keeps each wrapped callback’s memory separate', () => {
            const a = wrap(() => ({ strokeWidth: 1 }), true);
            const b = wrap(() => ({ strokeWidth: 1 }), true);

            expect(a.call()).not.toBe(b.call());
            expect(b.validations()).toBeGreaterThan(0);
        });
    });

    describe('color', () => {
        it('rejects oklab(), lab(), lch(), color() and light-dark()', () => {
            expect(isValid({ c: 'oklab(0.5 0.1 0.1)' }, { c: color })).toBe(false);
            expect(isValid({ c: 'light-dark(red, blue)' }, { c: color })).toBe(false);
            expect(isValid({ c: 'lab(50% 40 59.5)' }, { c: color })).toBe(false);
            expect(isValid({ c: 'lch(50% 70 40)' }, { c: color })).toBe(false);
            expect(isValid({ c: 'color(display-p3 1 0.5 0)' }, { c: color })).toBe(false);
        });

        it('still accepts none, a named color, hex, rgb() and hsl()', () => {
            // var(--brand) is deliberately not pinned here: jsdom rejects an unresolved var() reference as a
            // specified color value, so isColor's var() passthrough is only observable via an enterprise-only shim.
            expect(isValid({ c: 'none' }, { c: color })).toBe(true);
            expect(isValid({ c: 'red' }, { c: color })).toBe(true);
            expect(isValid({ c: '#ff5733' }, { c: color })).toBe(true);
            expect(isValid({ c: 'rgb(72, 120, 208)' }, { c: color })).toBe(true);
            expect(isValid({ c: 'hsl(145, 63%, 42%)' }, { c: color })).toBe(true);
        });

        // The hwb()/color-mix()/oklch() pins live in color.test.ts, as jsdom's CSS engine rejects those
        // regardless; here only `currentColor` distinguishes a targeted rejection from a blanket one.
        it('still accepts currentColor (D1 guard: not narrowed wholesale)', () => {
            expect(isValid({ c: 'currentColor' }, { c: color })).toBe(true);
        });

        const lightDarkAdvice =
            'light-dark() is not supported because charts are drawn on a canvas; use CSS variables or separate light and dark themes instead';

        it.each([
            ['a light-dark() string', 'light-dark(red, blue)', { c: color }],
            ['an array with a light-dark() entry', ['red', 'light-dark(red, blue)'], { c: arrayOf(color) }],
        ])('appends light-dark() advice to the warning for %s', (_name, value, defs) => {
            const [error] = validate({ c: value }, defs as OptionsDefs<{ c: unknown }>).invalid;

            const message = String(error);
            expect(message).toContain('Option `c` cannot be set to');
            expect(message).toContain(`; expecting ${error.description}. ${lightDarkAdvice}, ignoring.`);
        });

        it.each([
            ['an invalid non-light-dark() string', 'lab(50% 40 59.5)', { c: color }],
            ['an object containing a light-dark() string', { x: 'light-dark(red, blue)' }, { c: color }],
        ])('leaves the warning unchanged for %s', (_name, value, defs) => {
            const [error] = validate({ c: value }, defs as OptionsDefs<{ c: unknown }>).invalid;

            expect(String(error)).not.toContain('light-dark() is not supported');
            expect(String(error)).toMatch(/; expecting [^.]+, ignoring\.$/);
        });
    });

    describe('unknown option suggestions', () => {
        const suggestionFor = (key: string, defs: OptionsDefs<any>) => String(validate({ [key]: 1 }, defs).invalid[0]);

        test.each([
            { key: 'itemPadding', defs: { padding: number, fill: string }, expected: '`padding`' },
            { key: 'padding', defs: { itemPadding: number, fill: string }, expected: '`itemPadding`' },
            { key: 'padding', defs: { itemPadding: number, spacing: number }, expected: '`itemPadding` or `spacing`' },
        ])('suggests $expected for an unknown $key', ({ key, defs, expected }) => {
            expect(suggestionFor(key, defs)).toBe(`Unknown option \`${key}\`; Did you mean ${expected}? Ignoring.`);
        });
    });
});
