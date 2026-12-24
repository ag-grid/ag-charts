/** Option key carrying an update's deadline. A symbol, so options that came from JSON can never set it. */
export const RENDER_DEADLINE = Symbol.for('agChartsRenderDeadline');

const RENDER_DEADLINE_EXCEEDED = 'RenderDeadlineExceededError';

export class RenderDeadlineExceededError extends Error {
    override readonly name = RENDER_DEADLINE_EXCEEDED;
}

/** Checks the name rather than `instanceof`, as another bundle's copy of this package may have thrown it. */
export function isRenderDeadlineExceededError(error: unknown): error is RenderDeadlineExceededError {
    return error instanceof Error && error.name === RENDER_DEADLINE_EXCEEDED;
}

/** One per chart, shared by reference with everything that checks it, so each update's deadline reaches them all. */
export interface RenderDeadline {
    /** The `performance.now()` instant past which the current update aborts. */
    deadline?: number;
}

/** Throws once `performance.now()` reaches the deadline; without a deadline the clock is never read. */
export function checkRenderDeadline(renderDeadline: RenderDeadline | undefined): void {
    const deadline = renderDeadline?.deadline;
    if (deadline !== undefined && performance.now() >= deadline) {
        throw new RenderDeadlineExceededError('Render deadline exceeded');
    }
}
