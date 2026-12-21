import { safeCall } from '../async/functions';
import { joinFormatted, levenshteinDistance, stringifyValue } from '../data/strings';
import {
    isArray,
    isBoolean,
    isColor,
    isDate,
    isDefined,
    isFiniteNumber,
    isFiniteNumericValue,
    isFunction,
    isHtmlElement,
    isObject,
    isObjectLike,
    isString,
    isValidDate,
} from '../data/typeGuards';
import { isLightDarkColor } from '../format/color';
import type { Logger } from '../logging/logger';
import { isEnterprise } from '../modules/registryMode';
import type { AreExact, IsUnion } from '../types/global';
import { CallbackResultMemo } from './callbackResultMemo';

const descriptionSymbol = Symbol('description');
const requiredSymbol = Symbol('required');
const markedSymbol = Symbol('marked');
const undocumentedSymbol = Symbol('undocumented');
const deprecatedSymbol = Symbol('deprecated');
const enterpriseSymbol = Symbol('enterprise');
const themeComputedSymbol = Symbol('themeComputed');
export const unionSymbol = Symbol('union');

// Memoised Object.keys per OptionsDefs node. WeakMap avoids mutating (and thus
// failing on) frozen / sealed / proxied schema objects.
const schemaKeyCache = new WeakMap<object, string[]>();

const similarOptionsMap = [
    ['placement', 'position'],
    ['padding', 'spacing', 'gap', 'itemPadding'],
    ['color', 'fill', 'stroke'],
    ['whisker', 'wick'],
    ['src', 'url'],
    ['width', 'thickness'],
    ['show', 'visible', 'enabled'],
    ['value', 'range'],
].reduce((map, words) => {
    for (const word of words) {
        map.set(word.toLowerCase(), new Set(words.filter((w) => w !== word)));
    }
    return map;
}, new Map<string, Set<string>>());

type ObjectLikeDef<T> =
    IsUnion<NonNullable<T>> extends true
        ? OptionsDefs<Exclude<T, undefined>>
        : T extends object
          ? keyof T extends never
              ? never
              : OptionsDefs<T>
          : never;

type Singular<T> = T extends any[] ? T[number] : T;

type PrivateSymbols = {
    [descriptionSymbol]?: string;
    [requiredSymbol]?: boolean;
    [undocumentedSymbol]?: boolean;
    [enterpriseSymbol]?: boolean;
    [themeComputedSymbol]?: boolean;
    [deprecatedSymbol]?: string;
    [unionSymbol]?: string;
};

// Definitions for options validation with support for nested structures.
export type OptionsDefs<T> = { [K in keyof Singular<T>]-?: Validator | ObjectLikeDef<Singular<T>[K]> } & PrivateSymbols;

export type TypeUnionDefs<T, K extends string | number | symbol> = {
    [P in K]: OptionsDefs<Omit<Extract<T, { type: P }>, 'type'>>;
};

export interface ValidationResult<T> {
    cleared: Partial<T> | null;
    invalid: ValidationError[];
}

export interface ValidatorResult extends ValidationResult<any> {
    valid: boolean;
}

export interface ValidatorContext {
    path: string;
    options: any;
    params: ValidateParams;
}

export interface ValidateParams {
    /**
     * The Logger for the advisory warnings validators emit directly (enterprise gating, deprecations,
     * callback-return diagnostics) rather than returning as `ValidationError`s. Required so that a
     * pass which fails to thread one is a compile error rather than a silently discarded warning;
     * chart-less callers pass `ambientLogger`.
     */
    logger: Logger;
    /**
     * Skip required-field and discriminant enforcement on nodes with `enabled: false`. The second
     * validation pass in `optionsModule` opts in: `removeDisabledOptions` has by then stripped a
     * disabled node down to `{ enabled: false }`, so re-validating it would warn about the
     * just-removed properties. The first pass (raw user options) leaves this off.
     */
    skipDisabledNodeValidation?: boolean;
    /**
     * When true, validators that emit advisory warnings (e.g. `deprecated()`) should stay silent.
     * Used during post-theme passes where the values originate from theme expansion rather than
     * the user — emitting a deprecation warning for a theme-injected value would be a false
     * positive. It also admits the keys that `themeComputed` rejects from user input, so a pass over
     * user input must not set it.
     */
    silentAdvisories?: boolean;
    /** Accept a theme operator (`{ $op: ... }`) wherever a value is expected, as theme templates and overrides may. */
    themeOperators?: boolean;
    /** The chart's module scope, for defs that embed another series' options. */
    moduleRegistry?: SeriesModuleLookup;
}

export interface SeriesModuleLookup {
    getSeriesModule(type: string): { readonly options?: OptionsDefs<any> } | undefined;
}

export enum ErrorType {
    Enterprise = 'enterprise',
    Invalid = 'invalid',
    Required = 'required',
    Unknown = 'unknown',
}

// Validator interface with optional description and required flag for better error messages.
export interface Validator extends Function, PrivateSymbols {
    (value: unknown, context: ValidatorContext): ValidatorResult | boolean;
}

function extendPath(path: string, key: string | number) {
    if (isFiniteNumber(key)) {
        return `${path}[${key}]`;
    }
    return path === '' ? key : `${path}.${key}`;
}

export class ValidationError {
    protected altPath?: string;

    constructor(
        public readonly type: ErrorType | `${ErrorType}`,
        public readonly description: string | undefined,
        public readonly value: any,
        public readonly path: string,
        public readonly key?: string
    ) {}

    setUnionType(unionType: string, path: string) {
        if (this.path.startsWith(path)) {
            const suffix = this.path.slice(path.length);
            this.altPath = `${path}[type=${unionType}]${suffix}`;
        }
    }

    getPrefix(): string {
        const { altPath: path = this.path, key } = this;
        if (path === '' && (key == null || key === '')) return 'Value';
        return `Option \`${key == null || key === '' ? path : extendPath(path, key)}\``;
    }

    toString() {
        const { description = 'unknown', type, value } = this;
        if (type === ErrorType.Required && value == null) {
            return `${this.getPrefix()} is required and has not been provided; expecting ${description}, ignoring.`;
        }
        if (type === ErrorType.Enterprise) {
            return `${this.getPrefix()} is an AG Charts Enterprise feature; ignoring.`;
        }
        return `${this.getPrefix()} cannot be set to \`${stringifyValue(value, 50)}\`; expecting ${description}${lightDarkAdvice(value)}, ignoring.`;
    }
}

const lightDarkMessage =
    'light-dark() is not supported because charts are drawn on a canvas; use CSS variables or separate light and dark themes instead';

function isLightDarkValue(value: unknown): boolean {
    if (isString(value)) return isLightDarkColor(value);
    return isArray(value) && value.some((item) => isString(item) && isLightDarkColor(item));
}

function lightDarkAdvice(value: unknown): string {
    return isLightDarkValue(value) ? `. ${lightDarkMessage}` : '';
}

export class UnknownError extends ValidationError {
    constructor(
        public suggestions: string[],
        value: unknown,
        path: string,
        public override key: string
    ) {
        super(ErrorType.Unknown, undefined, value, path, key);
    }

    override getPrefix(): string {
        return `Unknown option \`${extendPath(this.altPath ?? this.path, this.key)}\``;
    }

    getPostfix() {
        const suggestions = joinFormatted(findSuggestions(this.key, this.suggestions), 'or', (val) => `\`${val}\``);
        return suggestions === '' ? ', ignoring.' : `; Did you mean ${suggestions}? Ignoring.`;
    }

    override toString() {
        return `${this.getPrefix()}${this.getPostfix()}`;
    }
}

export function isThemeOperator(value: unknown) {
    if (!isObject(value)) return false;
    const keys = Object.keys(value);
    return keys.length === 1 && keys[0].startsWith('$');
}

const themeOriginOperators = new WeakSet<object>();

/** Records the theme operators within `theme`, so options a preset merges them into still accept them. */
export function markThemeOperators(theme: unknown) {
    if (!isObjectLike(theme)) return;
    if (isThemeOperator(theme)) {
        themeOriginOperators.add(theme);
        return;
    }
    for (const value of Object.values(theme)) {
        markThemeOperators(value);
    }
}

/** Whether `value` is an operator object recorded by {@link markThemeOperators}. */
export function isThemeOriginOperator(value: unknown) {
    return typeof value === 'object' && value != null && themeOriginOperators.has(value);
}

/** Accepts a theme operator when validating a theme, or one recorded by {@link markThemeOperators}. */
export function isThemeOperatorAllowed(value: unknown, context: ValidatorContext) {
    return isThemeOperator(value) && (context.params.themeOperators === true || isThemeOriginOperator(value));
}

function callbackResultParams(params: ValidateParams): ValidateParams {
    return params.themeOperators ? { ...params, themeOperators: false } : params;
}

/**
 * Validates the provided options against the specified definitions.
 * @param options The options object to validate.
 * @param optionsDefs The definitions against which to validate the options.
 * @param path The current path in the options object, for nested properties.
 * @returns An object containing valid options and validation errors.
 */
export function validate<T>(
    options: unknown,
    optionsDefs: OptionsDefs<T>,
    path: string,
    params: ValidateParams
): ValidationResult<T> {
    if (!isObject(options)) {
        return { cleared: null, invalid: [new ValidationError(ErrorType.Required, 'an object', options, path)] };
    }

    const cleared: Partial<T> = {};
    const invalid: ValidationError[] = [];
    const optionsKeys = new Set(Object.keys(options));
    const unusedKeys = [];

    // When the caller opts in, a node stripped to `{ enabled: false }` by `removeDisabledOptions`
    // skips required-field/discriminant enforcement so it does not warn about discarded properties.
    const optionsDisabled =
        params.skipDisabledNodeValidation === true && (options as { enabled?: unknown }).enabled === false;

    let schemaKeys = schemaKeyCache.get(optionsDefs);
    if (schemaKeys === undefined) {
        schemaKeys = Object.keys(optionsDefs);
        schemaKeyCache.set(optionsDefs, schemaKeys);
    }
    const defsAny = optionsDefs as any;

    if (unionSymbol in optionsDefs) {
        const validTypes = schemaKeys;
        const defaultType = optionsDefs[unionSymbol];
        if (
            (options.type != null && validTypes.includes(options.type)) ||
            (options.type == null && defaultType != null)
        ) {
            const { type = defaultType, ...rest } = options;
            const nestedResult = validate(rest, defsAny[type], path, params);
            Object.assign(cleared, { type }, nestedResult.cleared);
            for (const error of nestedResult.invalid) {
                error.setUnionType(type, path);
            }
            invalid.push(...nestedResult.invalid);
        } else if (optionsDisabled) {
            // Disabled node with no resolvable discriminant: preserve the `enabled` flag and skip
            // the `type` requirement, since its other properties have already been stripped.
            Object.assign(cleared, { enabled: false });
        } else {
            const keywords = joinFormatted(validTypes, 'or', (val) => `'${val}'`);
            invalid.push(
                new ValidationError(ErrorType.Required, `a keyword such as ${keywords}`, options.type, path, 'type')
            );
        }
        return { cleared, invalid };
    }

    for (const key of schemaKeys) {
        const validatorOrDefs: Validator | OptionsDefs<any> = optionsDefs[key as keyof T];
        const required = validatorOrDefs[requiredSymbol];
        const value = options[key as keyof object];

        optionsKeys.delete(key);
        if (value === undefined) {
            if (!validatorOrDefs[undocumentedSymbol]) {
                unusedKeys.push(key);
            }
            if (!required || optionsDisabled) continue;
        }

        if (
            params.themeOperators &&
            isThemeOperator(value) &&
            !(validatorOrDefs[themeComputedSymbol] && !params.silentAdvisories)
        ) {
            cleared[key as keyof T] = value;
            continue;
        }

        const keyPath = extendPath(path, key);
        if (isFunction(validatorOrDefs)) {
            const context: ValidatorContext = { options, path: keyPath, params };
            const validatorResult = validatorOrDefs(value, context);
            const objectResult = typeof validatorResult === 'object';

            if (objectResult) {
                invalid.push(...validatorResult.invalid);
                if (validatorResult.valid) {
                    cleared[key as keyof T] = validatorResult.cleared as any;
                    continue;
                } else if (
                    hasRequiredInPath(validatorResult.invalid, keyPath) ||
                    hasErrorAtPath(validatorResult.invalid, keyPath)
                ) {
                    continue;
                }
            } else if (validatorResult) {
                cleared[key as keyof T] = value;
                continue;
            }
            invalid.push(
                new ValidationError(
                    required ? ErrorType.Required : ErrorType.Invalid,
                    validatorOrDefs[descriptionSymbol],
                    value,
                    path,
                    key
                )
            );
        } else {
            const nestedResult = validate(value, validatorOrDefs, keyPath, params);
            if (nestedResult.cleared != null) {
                cleared[key as keyof T] = nestedResult.cleared as any;
            }
            invalid.push(...nestedResult.invalid);
        }
    }

    for (const key of optionsKeys) {
        const value = options[key as keyof object];
        if (value === undefined) continue;
        invalid.push(new UnknownError(unusedKeys, value, path, key));
    }

    return { cleared, invalid };
}

/**
 * Finds the closest matching suggestion from a list based on Levenshtein distance.
 * @param value The input string to compare against suggestions.
 * @param suggestions The list of possible suggestions.
 * @param maxDistance The maximum allowed Levenshtein distance for a match.
 * @returns The closest matching suggestion within the allowed distance, or null if none are found.
 */
function findSuggestions(value: string, suggestions: string[], maxDistance: number = 2): string[] {
    const lowerCaseValue = value.toLowerCase();
    const similarValues = similarOptionsMap.get(lowerCaseValue);
    return suggestions.filter((key) => {
        const lowerCaseKey = key.toLowerCase();
        return (
            similarValues?.has(key) === true ||
            lowerCaseKey.includes(lowerCaseValue) ||
            levenshteinDistance(lowerCaseValue, lowerCaseKey) <= maxDistance
        );
    });
}

/** The description attached to a validator or defs object, as used in its validation messages. */
export function describeValidator(validatorOrDefs: Validator | OptionsDefs<any>): string | undefined {
    return (validatorOrDefs as { [descriptionSymbol]?: string })[descriptionSymbol];
}

/**
 * Attaches a descriptive message to a validator function.
 * @param validator The validator function to which to attach a description.
 * @param description The description to attach.
 * @returns A new validator function with the attached description.
 */
export function attachDescription(validator: Validator, description: string): Validator;
export function attachDescription<T>(optionsDefs: OptionsDefs<T>, description: string): OptionsDefs<T>;
export function attachDescription<T extends Validator | OptionsDefs<any>>(validatorOrDefs: T, description: string): T {
    if (isFunction(validatorOrDefs)) {
        // Create a shallow clone of the function to avoid mutating shared references
        function clonedValidator(value: unknown, context: ValidatorContext) {
            return (validatorOrDefs as Validator)(value, context);
        }
        (clonedValidator as any)[descriptionSymbol] = description;
        return clonedValidator as T;
    } else {
        // Create a shallow clone of the object to avoid mutating shared references
        return { ...validatorOrDefs, [descriptionSymbol]: description };
    }
}

/**
 * Marks a validator or option definitions object as required.
 * @param validatorOrDefs The validator or option definitions to mark as required.
 * @returns The modified validator or option definitions, marked as required.
 */
export function required<T extends OptionsDefs<any>>(validatorOrDefs: T): T;
export function required<T extends OptionsDefs<any>[]>(validatorOrDefs: T): T;
export function required(validatorOrDefs: Validator): Validator;
export function required<T extends Validator | OptionsDefs<any>>(validatorOrDefs: T): T {
    if ((validatorOrDefs as PrivateSymbols)[enterpriseSymbol]) {
        throw new Error(
            '`required()` cannot wrap an `enterprise()` validator; enterprise options must remain optional.'
        );
    }
    return Object.assign(
        isFunction(validatorOrDefs)
            ? (value: unknown, context: any) => validatorOrDefs(value, context)
            : optionsDefs(validatorOrDefs),
        { [requiredSymbol]: true, [descriptionSymbol]: validatorOrDefs[descriptionSymbol] }
    ) as T;
}

export function undocumented(validatorOrDefs: Validator): Validator;
export function undocumented<T extends OptionsDefs<any>>(validatorOrDefs: T): T;
export function undocumented<T extends Validator | OptionsDefs<any>>(validatorOrDefs: T): T;
export function undocumented<T extends Validator | OptionsDefs<any>>(validatorOrDefs: T) {
    return Object.assign(
        isFunction(validatorOrDefs)
            ? (value: unknown, context: any) => validatorOrDefs(value, context)
            : optionsDefs(validatorOrDefs),
        {
            [undocumentedSymbol]: true,
            [descriptionSymbol]: validatorOrDefs[descriptionSymbol],
            [themeComputedSymbol]: validatorOrDefs[themeComputedSymbol],
        }
    ) as T;
}

/**
 * Accepts `key` only in a post-theme pass, where its value was computed by the theme. From user input it is an unknown
 * option, so that a user cannot set what the theme alone computes.
 */
export function themeComputed(key: string, validator: Validator): Validator {
    const computed = attachDescription((value: unknown, context: ValidatorContext): boolean | ValidatorResult => {
        if (context.params.silentAdvisories) return validator(value, context);

        const parentPath = context.path.slice(0, Math.max(0, context.path.length - key.length - 1));
        return { valid: false, cleared: null, invalid: [new UnknownError([], value, parentPath, key)] };
    }, validator[descriptionSymbol] ?? 'a value');
    return Object.assign(computed, { [themeComputedSymbol]: true });
}

/** Spread inside a defs literal for keys absent from its options type; typed as empty so the literal type-checks. */
export function undocumentedDefs(defs: Record<string, Validator | OptionsDefs<any>>): Record<never, never> {
    const result: Record<string, Validator | OptionsDefs<any>> = {};
    for (const key of Object.keys(defs)) {
        result[key] = undocumented(defs[key]);
    }
    return result;
}

/** `defs` with every required entry made optional, for options the theme supplies later. */
export function partial<T>(defs: OptionsDefs<T>): OptionsDefs<Partial<T>> {
    const result: Record<string | symbol, unknown> = { ...defs };
    for (const key of Object.keys(defs)) {
        const def = defs[key as keyof OptionsDefs<T>] as Validator & PrivateSymbols;
        if (!def[requiredSymbol]) continue;
        result[key] = Object.assign((value: unknown, context: any) => def(value, context), {
            [descriptionSymbol]: def[descriptionSymbol],
            [undocumentedSymbol]: def[undocumentedSymbol],
        });
    }
    return result as OptionsDefs<Partial<T>>;
}

/**
 * Marks an option as enterprise-only. When AG Charts Enterprise is not registered, supplied values
 * are stripped during validation and a one-shot warning is emitted via `warnOnce` so repeated
 * chart update cycles don't re-log the same message; the option therefore never reaches the
 * consuming class. When enterprise is registered the wrapper is transparent.
 *
 * MUST NOT be composed with `required()` — the two are incompatible. `enterprise()` strips values
 * pre-validation in community, which would make any `required()` wrapper spuriously error on a
 * missing option that the user deliberately cannot supply. Enterprise options must remain
 * optional; this is asserted at definition time when `process.env.NODE_ENV !== 'production'`.
 */
export function enterprise(validatorOrDefs: Validator): Validator;
export function enterprise<T extends OptionsDefs<any>>(validatorOrDefs: T): T;
export function enterprise<T extends Validator | OptionsDefs<any>>(validatorOrDefs: T) {
    if ((validatorOrDefs as PrivateSymbols)[requiredSymbol]) {
        throw new Error(
            '`enterprise()` cannot wrap a `required()` validator; enterprise options must remain optional.'
        );
    }
    const inner: Validator = isFunction(validatorOrDefs) ? validatorOrDefs : optionsDefs(validatorOrDefs);
    const description = (validatorOrDefs as PrivateSymbols)[descriptionSymbol];
    const gated: Validator = (value, context) => {
        if (value !== undefined && !isEnterprise()) {
            // Fire warnOnce directly rather than returning a ValidationError — the enterprise
            // gate is static within a session, so logging on every validate pass would spam.
            context.params.logger.warnOnce(
                new ValidationError(ErrorType.Enterprise, description, value, context.path).toString()
            );
            return { valid: true, cleared: null, invalid: [] };
        }
        return inner(value, context);
    };
    return Object.assign(gated, {
        [enterpriseSymbol]: true,
        [descriptionSymbol]: description,
    }) as T;
}

/**
 * Marks an option as deprecated: values still validate, with a one-shot `deprecationOnce` notice.
 * Intentionally unused for now; kept because it is needed transiently whenever an option is phased out.
 */
export function deprecated(validator: Validator, message: string): Validator;
export function deprecated<T extends OptionsDefs<any>>(validatorOrDefs: T, message: string): T;
export function deprecated<T extends Validator | OptionsDefs<any>>(validatorOrDefs: T, message: string) {
    const inner: Validator = isFunction(validatorOrDefs) ? validatorOrDefs : optionsDefs(validatorOrDefs);
    const description = (validatorOrDefs as PrivateSymbols)[descriptionSymbol];
    const gated: Validator = (value, context) => {
        if (value !== undefined && !context.params?.silentAdvisories) {
            const notice = `Option \`${context.path}\` is deprecated. ${message}`;
            context.params.logger.deprecationOnce(notice);
        }
        return inner(value, context);
    };
    return Object.assign(gated, {
        [deprecatedSymbol]: message,
        [descriptionSymbol]: description,
    }) as T;
}

/**
 * Wraps a toolbar buttons array validator. Each button that sets none of `ariaLabel`, `tooltip` or
 * `label` has no accessible name, so a one-shot warning naming its option path is emitted. The
 * buttons are still validated and used as before.
 */
export function buttonNameAdvisory(validator: Validator): Validator {
    const gated: Validator = (value, context) => {
        if (isArray(value) && !context.params?.silentAdvisories) {
            for (let i = 0; i < value.length; i++) {
                const button = value[i];
                if (isObject(button) && button.ariaLabel == null && button.tooltip == null && button.label == null) {
                    context.params.logger.warnOnce(
                        `Option \`${context.path}[${i}]\` has no accessible name; set one of \`ariaLabel\`, \`tooltip\` or \`label\`.`
                    );
                }
            }
        }
        return validator(value, context);
    };
    return Object.assign(gated, { [descriptionSymbol]: validator[descriptionSymbol] });
}

/**
 * Creates a validator for ensuring an object matches the provided option definitions.
 * @param defs The option definitions against which to validate an object.
 * @param description (Optional) A description for the validator, defaulting to 'an object'.
 * @returns A validator function for the given option definitions.
 */
export const optionsDefs = <T>(defs: OptionsDefs<T>, description = 'an object', failAll = false): Validator =>
    attachDescription((value, context) => {
        const result = validate(value, defs, context.path, context.params);
        const valid = !hasRequiredInPath(result.invalid, context.path);
        return { valid, cleared: valid || !failAll ? result.cleared : null, invalid: result.invalid };
    }, description);

export const typeUnion = <T extends { type: string }>(
    defs: TypeUnionDefs<T, T['type']>,
    description: string,
    defaultType?: T['type']
) =>
    ({
        ...defs,
        [descriptionSymbol]: description,
        [unionSymbol]: defaultType,
    }) as OptionsDefs<T>;

/**
 * Combines multiple validators, requiring all to pass.
 * @param validators An array of validators to combine.
 * @returns A validator that requires all specified validators to pass.
 */
export const and = (...validators: Validator[]): Validator =>
    attachDescription(
        (value: any, context) => {
            const invalid: ValidationError[] = [];
            for (const validator of validators) {
                const result = validator(value, context);
                if (typeof result === 'object') {
                    invalid.push(...result.invalid);
                    if (!result.valid) {
                        return { valid: false, cleared: value, invalid };
                    }
                    value = result.cleared;
                } else if (!result) {
                    return false;
                }
            }
            return { valid: true, cleared: value, invalid };
        },
        joinFormatted(
            validators
                .filter((v) => !v[undocumentedSymbol])
                .map((v) => v[descriptionSymbol])
                .filter(isDefined),
            'and'
        )
    );

/**
 * Combines multiple validators, passing if any one of them does.
 * @param validators An array of validators to combine.
 * @returns A validator that passes if any one of the specified validators does.
 */
export const or = (...validators: Validator[]) =>
    attachDescription(
        (value, context) => {
            for (const validator of validators) {
                const result = validator(value, context);
                if (typeof result === 'object' ? result.valid : result) {
                    return result;
                }
            }
            return false;
        },
        joinFormatted(
            validators
                .filter((v) => !v[undocumentedSymbol])
                .map((v) => v[descriptionSymbol])
                .filter(isDefined),
            'or'
        )
    );

// Helpers
const isComparable = (value: unknown): value is number | bigint | Date =>
    isFiniteNumericValue(value) || isValidDate(value);
const isValidDateValue = (value: unknown) =>
    isDate(value) || ((isFiniteNumber(value) || isString(value)) && isValidDate(new Date(value)));

// Base type validators with descriptions.
export const array = attachDescription(isArray, 'an array');
export const boolean = attachDescription(isBoolean, 'a boolean');
export const callback = attachDescription(isFunction, 'a function');
export const color = attachDescription(
    isColor,
    'a supported color string (hex, rgb(), hsl(), oklch() or a CSS color name)'
);
export const date = attachDescription(isValidDateValue, 'a date');
export const defined = attachDescription(isDefined, 'a defined value');
export const number = attachDescription(isFiniteNumber, 'a number');
// For fields that opt into bigint; do NOT widen the global `number` validator instead.
export const numericValue = attachDescription(isFiniteNumericValue, 'a number or bigint');
export const object = attachDescription(isObject, 'an object');
export const string = attachDescription(isString, 'a string');

// SSR-safe HTML element validation using duck-typing.
export const htmlElement = attachDescription(isHtmlElement, 'an html element');

export const arrayLength = (minLength: number, maxLength = Infinity) => {
    let message: string;
    if (maxLength === Infinity) {
        message = `an array of at least ${minLength} items`;
    } else if (minLength === maxLength) {
        message = `an array of exactly ${minLength} items`;
    } else if (minLength === 0) {
        message = `an array of no more than ${maxLength} items`;
    } else {
        message = `an array of at least ${minLength} and no more than ${maxLength} items`;
    }
    return attachDescription(
        (value) => isArray(value) && value.length >= minLength && value.length <= maxLength,
        message
    );
};

export const stringLength = (minLength: number, maxLength = Infinity) => {
    let message: string;
    if (maxLength === Infinity) {
        message = `a string of at least ${minLength} characters`;
    } else if (minLength === maxLength) {
        message = `an string of exactly ${minLength} characters`;
    } else if (minLength === 0) {
        message = `an string of no more than ${maxLength} characters`;
    } else {
        message = `an string of at least ${minLength} and no more than ${maxLength} characters`;
    }
    return attachDescription(
        (value) => isString(value) && value.length >= minLength && value.length <= maxLength,
        message
    );
};

// Numeric type validators with specific conditions.
export const numberMin = (min: number, inclusive = true) =>
    attachDescription(
        (value) => isFiniteNumber(value) && (value > min || (inclusive && value === min)),
        `a number greater than ${inclusive ? 'or equal to ' : ''}${min}`
    );

export const numberRange = (min: number, max: number) =>
    attachDescription(
        (value) => isFiniteNumber(value) && value >= min && value <= max,
        `a number between ${min} and ${max} inclusive`
    );

export const positiveNumber = numberMin(0);
export const positiveNumberNonZero = numberMin(0, false);
export const nonNegativeInteger = attachDescription(
    (value) => isFiniteNumber(value) && Number.isInteger(value) && value >= 0,
    'a non-negative integer'
);
// For fields that opt into bigint; do NOT widen positiveNumber/positiveNumberNonZero instead.
export const positiveNumericValue = attachDescription(
    (value) => isFiniteNumericValue(value) && value >= 0,
    'a number or bigint greater than or equal to 0'
);
export const positiveNumericValueNonZero = attachDescription(
    (value) => isFiniteNumericValue(value) && value > 0,
    'a number or bigint greater than 0'
);

export const ratio = numberRange(0, 1);

export const lessThan = (otherField: string) =>
    attachDescription(
        (value, { options }) =>
            !isComparable(value) || !isComparable(options[otherField]) || value < options[otherField],
        `the value to be less than \`${otherField}\``
    );

export const lessThanOrEqual = (otherField: string) =>
    attachDescription(
        (value, { options }) =>
            !isComparable(value) || !isComparable(options[otherField]) || value <= options[otherField],
        `the value to be less than or equal to \`${otherField}\``
    );

export const greaterThan = (otherField: string) =>
    attachDescription(
        (value, { options }) =>
            !isComparable(value) || !isComparable(options[otherField]) || value > options[otherField],
        `the value to be greater than \`${otherField}\``
    );

/**
 * Creates a validator for a union of allowed values.
 * @param allowed An array of allowed values.
 * @returns A validator function that checks if a value is among the allowed ones.
 */
export function union(allowed: object): Validator;
export function union(...allowed: any[]): Validator;
export function union(...allowed: any[]) {
    if (isObject(allowed[0])) {
        allowed = Object.values(allowed[0]);
    }
    const keywords = joinFormatted(allowed, 'or', (value) => `'${value}'`);
    return attachDescription((value) => allowed.includes(value), `a keyword such as ${keywords}`);
}

/**
 * Like `union`, but also accepts a non-empty array of the allowed keywords (an ordered fallback list).
 * @param allowed The allowed keywords, or an object whose values are the allowed keywords.
 * @returns A validator accepting a single keyword or a non-empty array of keywords.
 */
export function unionOrArray(allowed: object): Validator;
export function unionOrArray(...allowed: any[]): Validator;
export function unionOrArray(...allowed: any[]) {
    const validator = union(...allowed);
    return or(
        validator,
        attachDescription(and(arrayOf(validator), arrayLength(1)), 'a non-empty array containing these keywords')
    );
}

/**
 * A defensive version of `union` that intentionally breaks compilation if a string union type is changed.
 * @example
 * type U = 'a' | 'b';
 * strictUnion<U>()('a', 'b'); // compilation breaks if U is changed to `'a' | 'b' | 'c'`.
 */
export function strictUnion<T extends string>(): <U extends readonly T[]>(
    ...args: U & (AreExact<T, U[number]> extends true ? U : never)
) => Validator {
    return union;
}

/**
 * Creates a validator for a single constant value.
 * @param allowed The allowed constant value.
 * @returns A validator function that checks for equality with the allowed value.
 */
export const constant = (allowed: boolean | number | string) =>
    attachDescription((value) => allowed === value, `the value ${JSON.stringify(allowed)}`);

/**
 * Creates a validator for instances of a specific class.
 * @param instanceType The constructor of the class to check instances against.
 * @param description An optional description string.
 * @returns A validator function that checks if a value is an instance of the specified class.
 */
export const instanceOf = (instanceType: Function, description?: string) =>
    attachDescription((value) => value instanceof instanceType, description ?? `an instance of ${instanceType.name}`);

/**
 * Creates a validator for arrays where every element must pass a given validator.
 * @param validator The validator to apply to each array element.
 * @param description An optional description string.
 * @param strict When enabled validator fails on any invalid item, otherwise invalid items are filtered.
 * @returns A validator function for arrays with elements validated by the specified validator.
 */
export const arrayOf = (validator: Validator, description?: string, strict: boolean = true) =>
    attachDescription(
        (value, context) => {
            if (!isArray(value)) return false;

            let valid: boolean = strict;

            const cleared: unknown[] = [];
            const invalid: ValidationError[] = [];
            const updateValidity = (result: boolean) => {
                valid = strict ? valid && result : valid || result;
            };

            if (value.length === 0) {
                return { valid: true, cleared, invalid };
            }

            for (let i = 0; i < value.length; i++) {
                const options = value[i];
                const result = validator(options, { options, path: `${context.path}[${i}]`, params: context.params });
                if (typeof result === 'object') {
                    updateValidity(result.valid);
                    invalid.push(...result.invalid);
                    if (result.cleared != null) {
                        cleared.push(result.cleared);
                    }
                } else {
                    updateValidity(result);
                    if (result) {
                        cleared.push(options);
                    }
                }
            }

            return { valid, cleared: valid || !strict ? cleared : null, invalid };
        },
        description ?? `${validator[descriptionSymbol]} array`
    );

/**
 * Creates a validator for a `crosshairSnapTo` list: unknown names are reported individually and dropped, while valid
 * names are kept.
 * @param values The value names the series type supports.
 */
export const crosshairSnapToValidator = (values: readonly string[]) => {
    const description = `one of ["${values.join('", "')}"]`;
    return arrayOf(
        attachDescription((value: unknown, context: ValidatorContext): boolean | ValidatorResult => {
            if (typeof value === 'string' && values.includes(value)) return true;
            return {
                valid: false,
                cleared: null,
                invalid: [new ValidationError(ErrorType.Invalid, description, value, context.path)],
            };
        }, description),
        `an array of crosshair snap values: ["${values.join('", "')}"]`,
        false
    );
};

/**
 * Creates a validator for arrays where each element is validated against a given set of definitions.
 * Allows capturing both valid and invalid values while providing detailed validation errors.
 * @param defs The validation definitions to apply to each array element.
 * @param description An optional description string.
 * @returns A validator function for arrays, storing valid elements and collecting errors for invalid ones.
 */
export const arrayOfDefs = <T>(defs: OptionsDefs<T>, description = 'an object array') =>
    attachDescription((value, context) => {
        if (!isArray(value)) return false;

        const cleared: unknown[] = [];
        const invalid: ValidationError[] = [];

        for (let i = 0; i < value.length; i++) {
            const indexPath = `${context.path}[${i}]`;
            const result = validate(value[i], defs, indexPath, context.params);
            if (!hasRequiredInPath(result.invalid, indexPath)) {
                cleared.push(result.cleared);
            }
            invalid.push(...result.invalid);
        }

        return { valid: true, cleared, invalid };
    }, description);

/** Validates against `defs`, accepting a theme operator in place of any value. */
export const withThemeOperators = <T>(defs: OptionsDefs<T>) =>
    attachDescription((value, context) => {
        if (!isObject(value)) return false;
        const { cleared, invalid } = validate(value, defs, context.path, { ...context.params, themeOperators: true });
        return { valid: true, cleared, invalid };
    }, 'an object');

export const callbackOf = (validator: Validator, description?: string) =>
    attachDescription((value, context) => {
        if (!isFunction(value)) return false;
        if (markedSymbol in value) return true;

        const validatorDescription = description ?? validator[descriptionSymbol];
        const params = callbackResultParams(context.params);

        const cbWithValidation = Object.assign(
            (...args: any[]) => {
                const result = safeCall(value, args, context.params.logger, context.path);
                if (result == null) return;
                const validatorResult = validator(result, { options: result, path: '', params });
                if (typeof validatorResult === 'object') {
                    warnCallbackErrors(validatorResult, context, validatorDescription);
                    if (validatorResult.valid) {
                        return validatorResult.cleared;
                    }
                } else if (validatorResult) {
                    return result;
                } else {
                    context.params.logger.warnOnce(
                        `Callback \`${context.path}\` returned an invalid value \`${stringifyValue(result, 50)}\`; expecting ${validatorDescription}${lightDarkAdvice(result)}, ignoring.`
                    );
                }
            },
            { [markedSymbol]: true }
        );

        return { valid: true, cleared: cbWithValidation, invalid: [] };
    }, 'a function');

const resetResultsSymbol = Symbol('resetResults');

/** Forgets the results a `rememberResults` callback has remembered; any other callback is left alone. */
export function resetRememberedResults(fn: unknown) {
    if (isFunction(fn)) (fn as { [resetResultsSymbol]?: () => void })[resetResultsSymbol]?.();
}

/**
 * With `rememberResults`, a result of only plain values is validated once and the same cleared object is returned for
 * every equal result after it, so the caller must treat it as read-only. `resetRememberedResults` clears them.
 */
export const callbackDefs = <T>(
    defs: OptionsDefs<T>,
    description = 'an object',
    { rememberResults = false }: { rememberResults?: boolean } = {}
) =>
    attachDescription((value, context) => {
        if (!isFunction(value)) return false;
        if (markedSymbol in value) return true;

        const validatorDescription = description;
        const memo = rememberResults ? new CallbackResultMemo<Partial<T>>() : undefined;
        const params = callbackResultParams(context.params);

        const cbWithValidation = Object.assign(
            (...args: any[]) => {
                const result = safeCall(value, args, context.params.logger, context.path);
                if (result == null) return;

                const remembered = memo?.recall(result);
                if (remembered !== undefined) return remembered;

                const validatorResult = validate(result, defs, context.path, params);
                warnCallbackErrors(validatorResult, context, validatorDescription);
                if (validatorResult.cleared != null) memo?.remember(result, validatorResult.cleared);
                return validatorResult.cleared;
            },
            { [markedSymbol]: true, [resetResultsSymbol]: () => memo?.clear() }
        );

        return { valid: true, cleared: cbWithValidation, invalid: [] };
    }, 'a function');

export function hasRequiredInPath(errors: ValidationError[], rootPath: string) {
    return errors.some((error: ValidationError) => error.type === ErrorType.Required && error.path === rootPath);
}

function hasErrorAtPath(errors: ValidationError[], path: string) {
    return errors.some(
        ({ path: errorPath, key }) => (key == null || key === '' ? errorPath : extendPath(errorPath, key)) === path
    );
}

function warnCallbackErrors(
    validatorResult: Pick<ValidatorResult, 'invalid'>,
    context: ValidatorContext,
    description: string | undefined
) {
    if (validatorResult.invalid.length === 0) return;

    for (const error of validatorResult.invalid) {
        if (error instanceof UnknownError) {
            return context.params.logger.warnOnce(
                `Callback \`${context.path}\` returned an unknown property \`${extendPath(error.path, error.key)}\`${error.getPostfix()}`
            );
        }
        const errorValue = stringifyValue(error.value, 50);
        const advice = lightDarkAdvice(error.value);
        context.params.logger.warnOnce(
            error.key == null || error.key === ''
                ? `Callback \`${context.path}\` returned an invalid value \`${errorValue}\`; expecting ${description ?? error.description}${advice}, ignoring.`
                : `Callback \`${context.path}\` returned an invalid property \`${extendPath(error.path, error.key)}\`: \`${errorValue}\`; expecting ${error.description}${advice}, ignoring.`
        );
    }
}
