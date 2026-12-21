// Cooperative render deadline: a module-level instant checked between update stages and inside known
// hot loops, so a CPU-bound render that a setTimeout cannot interrupt still aborts. Unset = no checks.

let currentDeadline: number | undefined;

const RENDER_DEADLINE_BRAND = 'agChartsRenderDeadlineExceeded';

export class RenderDeadlineExceededError extends Error {
    // Brand (not `instanceof`) so a duplicated core instance in dev/test is still recognised.
    readonly [RENDER_DEADLINE_BRAND] = true;

    constructor(message = 'Render deadline exceeded') {
        super(message);
        this.name = 'RenderDeadlineExceededError';
    }
}

export function isRenderDeadlineExceededError(error: unknown): error is RenderDeadlineExceededError {
    return (
        typeof error === 'object' &&
        error !== null &&
        (error as Record<string, unknown>)[RENDER_DEADLINE_BRAND] === true
    );
}

export function setRenderDeadline(deadline: number | undefined): void {
    currentDeadline = deadline;
}

export function checkRenderDeadline(): void {
    if (currentDeadline !== undefined && performance.now() >= currentDeadline) {
        throw new RenderDeadlineExceededError();
    }
}
