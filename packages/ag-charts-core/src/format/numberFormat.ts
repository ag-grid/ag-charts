import type { AgNumericValue } from 'ag-charts-types';

import { absValue, clamp } from '../data/numbers';
import { isString } from '../data/typeGuards';
import { warnOnce } from '../logging/logger';

interface FormatterOptions {
    prefix?: string;
    fill?: string;
    align?: string;
    sign?: string;
    symbol?: string;
    zero?: string;
    width?: number;
    comma?: string;
    precision?: number;
    trim?: boolean;
    type?: string;
    suffix?: string;
}

// formatRegEx structure: (fill? + align)? sign? symbol? zero? width? comma? precision? tilde? type?
const formatRegEx = /^(?:(.)?([<>=^]))?([+\-( ])?([$€£¥₣₹#])?(0)?(\d+)?(,)?(?:\.(\d+))?(~)?([%a-z])?$/i;
const surroundedRegEx = /^((?:[^#]|#[^{])*)#{([^}]+)}(.*)$/;

export function isValidNumberFormat(value: unknown): boolean {
    if (!isString(value)) return false;
    const match = surroundedRegEx.exec(value);
    return formatRegEx.test(match ? match[2] : value);
}

export function parseNumberFormat(format: string): FormatterOptions | undefined {
    let prefix: string | undefined;
    let suffix: string | undefined;
    const surrounded = surroundedRegEx.exec(format);
    if (surrounded) {
        [, prefix, format, suffix] = surrounded;
    }

    const match = formatRegEx.exec(format);
    if (!match) {
        warnOnce(`The number formatter is invalid: ${format}`);
        return;
    }

    const [, fill, align, sign, symbol, zero, width, comma, precision, trim, type] = match;
    return {
        fill,
        align,
        sign,
        symbol,
        zero,
        width: Number.parseInt(width),
        comma,
        precision: Number.parseInt(precision),
        trim: Boolean(trim),
        type,
        prefix,
        suffix,
    };
}

export function createNumberFormatter(format: FormatterOptions): (n: AgNumericValue, fractionDigits?: number) => string;
export function createNumberFormatter(
    format: string
): ((n: AgNumericValue, fractionDigits?: number) => string) | undefined;
export function createNumberFormatter(format: string | FormatterOptions) {
    const options = typeof format === 'string' ? parseNumberFormat(format) : format;
    if (options == null) return;
    const { fill, align, sign = '-', symbol, zero, width, comma, type, prefix = '', suffix = '', precision } = options;
    let { trim } = options;

    const precisionIsNaN = precision == null || Number.isNaN(precision);
    let formatBody: (n: number, f: number) => string;
    if (type == null) {
        formatBody = decimalTypes['g'];
        trim = true;
    } else if (type in decimalTypes && type in integerTypes) {
        formatBody = precisionIsNaN ? integerTypes[type] : decimalTypes[type];
    } else if (type in decimalTypes) {
        formatBody = decimalTypes[type];
    } else if (type in integerTypes) {
        formatBody = integerTypes[type];
    } else {
        throw new Error(`The number formatter type is invalid: ${type}`);
    }

    const defaultFormatterPrecision = type == null ? 12 : 6;
    let formatterPrecision: number | undefined;
    if (!precisionIsNaN) {
        formatterPrecision = precision;
    }

    let padAlign = align;
    let padFill = fill;
    if (zero != null) {
        padFill ??= '0';
        padAlign ??= '=';
    }

    return (n: AgNumericValue, fractionDigits?: number) => {
        // `fractionDigits` is decimal places for 'f'/'%' and untyped formats, but a tick step elsewhere.
        let effectivePrecision: number;
        if (formatterPrecision != null) {
            effectivePrecision = formatterPrecision;
        } else if (type == null || type === 'f' || type === '%') {
            effectivePrecision = fractionDigits ?? defaultFormatterPrecision;
        } else {
            effectivePrecision = defaultFormatterPrecision;
        }
        const value = Number(n);
        const bigIntDigits =
            typeof n === 'bigint' ? formatBigIntDigits(n, type, precisionIsNaN, effectivePrecision) : undefined;
        let result = bigIntDigits ?? formatBody(value, effectivePrecision);
        if (trim) {
            result = removeTrailingZeros(result);
        }
        if (comma != null) {
            result = insertSeparator(result, comma);
        }

        const symbolPrefix = getSymbolPrefix(symbol, type);
        const symbolPrefixLength = symbolPrefix?.length ?? 0;
        if (symbolPrefix !== '') {
            result = `${symbolPrefix}${result}`;
        }

        if (type === 's') {
            result = `${result}${getSIPrefix(bigIntDigits == null ? value : n)}`;
        }
        if (type === '%' || type === 'p') {
            result = `${result}%`;
        }
        const { value: signedResult, prefixLength: signPrefixLength } = addSign(value, result, sign);
        const totalPrefixLength = signPrefixLength + symbolPrefixLength;
        let output = signedResult;
        if (width != null && !Number.isNaN(width)) {
            output = addPadding(output, width, padFill ?? ' ', padAlign, totalPrefixLength);
        }
        output = `${prefix}${output}${suffix}`;
        return output;
    };
}

/** Formats a bigint from its digits, or returns `undefined` when rounding it as a number is exact enough. */
function formatBigIntDigits(
    n: bigint,
    type: string | undefined,
    precisionIsNaN: boolean,
    precision: number
): string | undefined {
    const abs = n < 0n ? -n : n;
    const digits = type === '%' || type === 'p' ? abs * 100n : abs;
    switch (type) {
        case 'f':
        case 'F':
            return addFractionZeros(digits, precision);
        case '%':
            return addFractionZeros(digits, precisionIsNaN ? 0 : precision);
        case 'd':
            return digits.toString();
        case 'b':
            return digits.toString(2);
        case 'o':
            return digits.toString(8);
        case 'x':
            return digits.toString(16);
        case 'X':
            return digits.toString(16).toUpperCase();
    }
    if (precisionIsNaN && (type == null || type === 'n')) {
        return digits.toString();
    }
    // Narrowing an unsafe integer rounds it once before the format rounds it again.
    return digits > Number.MAX_SAFE_INTEGER ? roundBigInt(digits, type, precision) : undefined;
}

function roundBigInt(n: bigint, type: string | undefined, precision: number): string | undefined {
    const integerDigits = n.toString().length;
    switch (type) {
        case 'e':
            return bigIntToExponential(n, precision);
        case 'E':
            return bigIntToExponential(n, precision).toUpperCase();
        case 'p':
        case 'r':
            return bigIntToFixed(n, 0, precision - integerDigits);
        case 's': {
            const power = getSIPrefixPower(n);
            return bigIntToFixed(n, power, precision - (integerDigits - power));
        }
        case 'G':
            return roundBigInt(n, 'g', precision)?.toUpperCase();
        case 'g':
        case 'n':
        case undefined:
            return integerDigits <= precision
                ? addFractionZeros(n, precision - integerDigits)
                : bigIntToExponential(n, Math.max(precision - 1, 0));
    }
}

/** `n / 10 ** power` to a number of decimals, where negative decimals round to tens, hundreds and so on. */
function bigIntToFixed(n: bigint, power: number, decimals: number) {
    const dropped = power - decimals;
    const unit = 10n ** BigInt(Math.abs(dropped));
    const rounded = dropped > 0 ? (n + unit / 2n) / unit : n * unit;
    if (decimals <= 0) {
        return (rounded * 10n ** BigInt(-decimals)).toString();
    }
    const text = rounded.toString();
    return `${text.slice(0, -decimals)}.${text.slice(-decimals)}`;
}

function bigIntToExponential(n: bigint, decimals: number) {
    const power = n.toString().length - 1;
    const mantissa = bigIntToFixed(n, power, decimals);
    // Rounding can carry into another digit, as in 9.99 to 10.0.
    return mantissa.startsWith('10')
        ? `${bigIntToFixed(n, power + 1, decimals)}e+${power + 1}`
        : `${mantissa}e+${power}`;
}

function addFractionZeros(n: bigint, precision: number) {
    return precision > 0 ? `${n}.${'0'.repeat(precision)}` : n.toString();
}

const integerTypes: Record<string, (n: number) => string> = {
    b: (n) => absFloor(n).toString(2),
    c: (n) => String.fromCodePoint(n),
    d: (n) => Math.round(Math.abs(n)).toFixed(0),
    o: (n) => absFloor(n).toString(8),
    x: (n) => absFloor(n).toString(16),
    X: (n) => integerTypes.x(n).toUpperCase(),
    n: (n) => integerTypes.d(n),
    '%': (n) => `${absFloor(n * 100).toFixed(0)}`,
};

const decimalTypes: Record<string, (n: number, f: number) => string> = {
    e: (n, f) => Math.abs(n).toExponential(f),
    E: (n, f) => decimalTypes.e(n, f).toUpperCase(),
    f: (n, f) => Math.abs(n).toFixed(f),
    F: (n, f) => decimalTypes.f(n, f).toUpperCase(),
    g: (n, f) => {
        if (n === 0) {
            return '0';
        }
        const a = Math.abs(n);
        const p = Math.floor(Math.log10(a));
        if (p >= -4 && p < f) {
            return a.toFixed(f - 1 - p);
        }
        return a.toExponential(f - 1);
    },
    G: (n, f) => decimalTypes.g(n, f).toUpperCase(),
    n: (n, f) => decimalTypes.g(n, f),
    p: (n, f) => decimalTypes.r(n * 100, f),
    r: (n, f) => {
        if (n === 0) {
            return '0';
        }
        const a = Math.abs(n);
        const p = Math.floor(Math.log10(a));
        const q = p - (f - 1);
        if (q <= 0) {
            return a.toFixed(-q);
        }
        const x = 10 ** q;
        return (Math.round(a / x) * x).toFixed();
    },
    s: (n, f) => {
        const p = getSIPrefixPower(n);
        return decimalTypes.r(n / 10 ** p, f);
    },
    '%': (n, f) => decimalTypes.f(n * 100, f),
};

const minSIPrefix = -24;
const maxSIPrefix = 24;
const siPrefixes: Record<number, string> = {
    [minSIPrefix]: 'y',
    [-21]: 'z',
    [-18]: 'a',
    [-15]: 'f',
    [-12]: 'p',
    [-9]: 'n',
    [-6]: 'µ',
    [-3]: 'm',
    [0]: '',
    [3]: 'k',
    [6]: 'M',
    [9]: 'G',
    [12]: 'T',
    [15]: 'P',
    [18]: 'E',
    [21]: 'Z',
    [maxSIPrefix]: 'Y',
};

const minusSign = '\u2212';

function absFloor(n: number) {
    return Math.floor(Math.abs(n));
}

function removeTrailingZeros(numString: string) {
    if (!numString.endsWith('0') || !numString.includes('.') || /e/i.test(numString)) return numString;

    let endIndex = numString.length - 1;
    while (endIndex > 0) {
        if (numString[endIndex] == '0') {
            endIndex -= 1;
        } else if (numString[endIndex] == '.') {
            endIndex -= 1;
            break;
        } else {
            break;
        }
    }

    return numString.substring(0, endIndex + 1);
}

function insertSeparator(numString: string, separator: string) {
    let dotIndex = numString.indexOf('.');
    if (dotIndex < 0) {
        dotIndex = numString.length;
    }
    const integerChars = numString.substring(0, dotIndex).split('');
    const fractionalPart = numString.substring(dotIndex);

    for (let i = integerChars.length - 3; i > 0; i -= 3) {
        integerChars.splice(i, 0, separator);
    }
    return `${integerChars.join('')}${fractionalPart}`;
}

function getSIPrefix(n: AgNumericValue) {
    return siPrefixes[getSIPrefixPower(n)];
}

function getSIPrefixPower(n: AgNumericValue) {
    let power = 0;
    if (typeof n === 'bigint') {
        power = Math.floor((absValue(n).toString().length - 1) / 3) * 3;
    } else if (n !== 0 && !Number.isNaN(n)) {
        power = Math.floor(Math.log10(Math.abs(n)) / 3) * 3;
    }
    return clamp(minSIPrefix, power, maxSIPrefix);
}

function addSign(num: number, numString: string, signType = ''): { value: string; prefixLength: number } {
    if (signType === '(') {
        if (num >= 0) {
            return { value: numString, prefixLength: 0 };
        }
        return { value: `(${numString})`, prefixLength: 1 };
    }

    let signPrefix = '';
    if (num < 0) {
        signPrefix = minusSign;
    } else if (signType === '+') {
        signPrefix = '+';
    } else if (signType === ' ') {
        signPrefix = ' ';
    }

    return { value: `${signPrefix}${numString}`, prefixLength: signPrefix.length };
}

function addPadding(numString: string, width: number, fill = ' ', align = '>', prefixLength = 0) {
    const padSize = width - numString.length;
    if (padSize <= 0) {
        return numString;
    }
    const padding = fill.repeat(padSize);

    if (align === '=') {
        const clampedPrefix = Math.min(Math.max(prefixLength, 0), numString.length);
        const start = numString.slice(0, clampedPrefix);
        const rest = numString.slice(clampedPrefix);
        return `${start}${padding}${rest}`;
    }

    if (align === '>' || align === '') {
        return padding + numString;
    } else if (align === '<') {
        return `${numString}${padding}`;
    } else if (align === '^') {
        const padLeft = Math.ceil(padSize / 2);
        const padRight = Math.floor(padSize / 2);
        return `${fill.repeat(padLeft)}${numString}${fill.repeat(padRight)}`;
    }
    return padding + numString;
}

function getSymbolPrefix(symbol: string | undefined, type: string | undefined) {
    if (symbol === '#') {
        switch (type) {
            case 'b':
                return '0b';
            case 'o':
                return '0o';
            case 'x':
                return '0x';
            case 'X':
                return '0X';
            default:
                return '';
        }
    }
    return symbol ?? '';
}
