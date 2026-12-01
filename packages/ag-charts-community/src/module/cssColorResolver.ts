import { Color, type Logger, createElement } from 'ag-charts-core';

const CSS_VAR_FUNCTION = /var\(/i;

// A value that is invalid at computed-value time inherits, so two different inherited colours tell it apart
// from a value that happens to equal one of them.
const INHERITED_A = 'rgb(1, 2, 3)';
const INHERITED_B = 'rgb(3, 2, 1)';

// The chart defines its own variables on its wrapper, out of the probe's reach, so a colour stands in for each
// one and the rest of the value is judged around it.
const OWN_VARIABLE = /--ag-charts[\w-]*/g;
const OWN_VARIABLE_STAND_IN = 'rgb(2, 3, 1)';

/** Whether a colour option's value needs the page's CSS to resolve. */
export function isCssColorExpression(value: string) {
    return CSS_VAR_FUNCTION.test(value);
}

function usesOwnVariable(expression: string) {
    return expression.includes('--ag-charts');
}

// A canvas keeps its fill style when it is given one it cannot read.
const UNPAINTED = '#030102';

// A computed colour can be in a form only the browser reads, such as `color(srgb 0.5 1 0.5)` from a
// `color-mix()`, so it is painted and read back as sRGB.
function paintedColor(color: string) {
    const canvas = createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (context == null) return;

    context.fillStyle = UNPAINTED;
    context.fillStyle = color;
    if (context.fillStyle === UNPAINTED) return;

    context.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
    return new Color(r / 255, g / 255, b / 255, a / 255).toString();
}

function readableColor(color: string) {
    return Color.validColorString(color) ? color : paintedColor(color);
}

export const CssColorProbe = {
    /** The colour the browser computes for `expression` inside `container`, or `undefined` when it is not a colour. */
    compute(this: void, container: HTMLElement, expression: string): string | undefined {
        const view = container.ownerDocument.defaultView;
        if (view == null) return;

        const holder = createElement('div');
        const probe = createElement('div');
        holder.style.display = 'none';
        probe.style.color = expression;
        if (probe.style.color === '') return;

        holder.style.color = INHERITED_A;
        if (usesOwnVariable(expression)) {
            for (const name of expression.match(OWN_VARIABLE) ?? []) {
                holder.style.setProperty(name, OWN_VARIABLE_STAND_IN);
            }
        }
        holder.appendChild(probe);
        container.appendChild(holder);
        try {
            const color = view.getComputedStyle(probe).color;
            if (color !== INHERITED_A) return readableColor(color);

            holder.style.color = INHERITED_B;
            return view.getComputedStyle(probe).color === INHERITED_B ? undefined : color;
        } finally {
            holder.remove();
        }
    },
};

/** Resolves the CSS colour expressions of one chart's options against its container, once per expression. */
export class CssColorResolver {
    private readonly colors = new Map<string, string | undefined>();
    private readonly deferred = new Set<string>();
    private readonly reported = new Set<string>();

    /** Changes whenever an expression is first seen, so a caller can tell cheaply that there is more to watch. */
    version = 0;

    constructor(readonly container: HTMLElement) {}

    /** Starts an options pass, which is told once about each expression that has no colour. */
    beginPass() {
        this.reported.clear();
    }

    /** The colour `expression` computes to, or `undefined` when it has none. */
    resolve(expression: string, logger?: Logger): string | undefined {
        const { colors } = this;
        let color = colors.get(expression);
        if (color === undefined && !colors.has(expression)) {
            // A detached element has no computed style, so the value is left out until the attach re-resolves it.
            if (!this.container.isConnected) {
                if (!this.deferred.has(expression)) {
                    this.deferred.add(expression);
                    this.version++;
                }
                return;
            }

            color = this.compute(expression);
            colors.set(expression, color);
            this.deferred.delete(expression);
            this.version++;
        }

        if (color == null && !this.reported.has(expression)) {
            this.reported.add(expression);
            logger?.warnOnce(`CSS property [${expression}] is not a valid color, ignoring.`);
        }
        return color;
    }

    /** Every expression except one left as text; one with no colour is watched for the day it has one. */
    watched(): string[] {
        const watched: string[] = [];
        for (const [expression, color] of this.colors) {
            if (color !== expression) watched.push(expression);
        }
        return watched;
    }

    /** The expressions that could not be resolved because the container was detached. */
    deferredExpressions(): string[] {
        return Array.from(this.deferred);
    }

    get size() {
        return this.colors.size + this.deferred.size;
    }

    private compute(expression: string) {
        const color = CssColorProbe.compute(this.container, expression);
        if (color == null) return;
        // Only the DOM can read the chart's own variables, so a valid value that uses one stays as text.
        if (usesOwnVariable(expression)) return expression;
        return Color.validColorString(color) ? color : undefined;
    }
}
