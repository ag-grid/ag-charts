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
            if (color !== INHERITED_A) return color;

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

    /** Changes whenever an expression is first seen, so a caller can tell cheaply that there is more to watch. */
    version = 0;

    constructor(
        private readonly container: HTMLElement,
        private readonly logger: Logger
    ) {}

    /** The colour `expression` computes to, or `undefined` when it has none. */
    resolve(expression: string): string | undefined {
        const { colors } = this;
        const known = colors.get(expression);
        if (known !== undefined || colors.has(expression)) return known;

        // A detached element has no computed style, so the value is left out until the attach re-resolves it.
        if (!this.container.isConnected) {
            if (!this.deferred.has(expression)) {
                this.deferred.add(expression);
                this.version++;
            }
            return;
        }

        let color = CssColorProbe.compute(this.container, expression);
        if (color != null && usesOwnVariable(expression)) {
            // Only the DOM can read the chart's own variables, so a valid value that uses one stays as text.
            color = expression;
        } else if (color != null && !Color.validColorString(color)) {
            color = undefined;
        }
        if (color == null) {
            this.logger.warnOnce(`CSS property [${expression}] is not a valid color, ignoring.`);
        }
        colors.set(expression, color);
        this.version++;
        return color;
    }

    /** The expressions that resolved to a colour, which are the ones worth watching; one left as text is not. */
    watched(): string[] {
        const watched: string[] = [];
        for (const [expression, color] of this.colors) {
            if (color != null && color !== expression) watched.push(expression);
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
}
