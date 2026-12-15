import type { ConsoleMessage, Locator, Page } from '@playwright/test';
import glob from 'glob';

import { getChangedExamples, isExampleChanged } from './changed-examples';
import { expect, test } from './fixture';

const baseUrl = process.env.PUBLIC_SITE_URL ?? 'https://localhost:4600/charts';
const fws = ['vanilla', 'typescript', 'reactFunctional', 'reactFunctionalTs', 'angular', 'vue3'] as const;

export const SELECTORS = {
    wrapper: '.ag-charts-wrapper',
    canvas: 'canvas',
    canvasProxy: '.ag-charts-canvas-proxy',
    canvasCenter: '.ag-charts-canvas-center',
    seriesArea: '.ag-charts-series-area',
    // The series widget swaps between two elements; only the one currently exposed to assistive technology takes focus.
    swapchain: '.ag-charts-swapchain[aria-hidden="false"]',
    seriesAreaBounds: '.ag-charts-series-area-bounds',
    legendItems: 'button[role="switch"][class="ag-charts-proxy-elem"]',
    axisButton: '.ag-charts-annotations__axis-button',
    axisProxy: '.ag-charts-proxy-axis',
    tooltip: '.ag-charts-tooltip',
    crosshairLabel: '.ag-charts-crosshair-label',
    focusIndicator: '.ag-charts-focus-indicator',
} as const;

export function getExamples() {
    const examples = glob.glob.sync('./src/content/**/_examples/*/main.ts').map((e) => ({ path: e, affected: true }));
    const changedExamples = process.env.AG_FORCE_ALL_TESTS === '1' ? undefined : getChangedExamples();
    if (changedExamples != null) {
        let affectedCount = 0;
        for (const example of examples) {
            example.affected = isExampleChanged(changedExamples, example.path);
            affectedCount += example.affected ? 1 : 0;
        }

        // eslint-disable-next-line no-console
        console.warn(`NX_BASE set - applied changed example processing, ${affectedCount} changed examples found.`);
    }
    return examples;
}

export function toPageUrl(uri: string) {
    return `${baseUrl}/${uri}`;
}

export function toExamplePageUrls(page: string, example: string) {
    return fws.map((framework) => ({ framework, url: `${baseUrl}/${framework}/${page}/examples/${example}`, example }));
}

export function toExamplePageUrl(page: string, example: string, framework: (typeof fws)[number]) {
    return { url: `${baseUrl}/${framework}/${page}/examples/${example}`, example };
}

export function toGalleryPageUrls(example: string) {
    return [{ framework: 'vanilla', url: `${baseUrl}/gallery/examples/${example}`, example }];
}

/**
 * Pins non-Chromium browsers (Firefox, WebKit) to the `vanilla` framework variant.
 *
 * Call as a describe-level modifier inside the per-framework `test.describe`, passing that
 * describe's framework. Chromium keeps the full framework sweep; Firefox and WebKit run the vanilla
 * variant only, on every CI event type — their value is browser-engine coverage, which the other
 * five variants of the same example re-render identically.
 *
 * The modifier form (rather than a `test.skip(...)` call in the test body) means a skipped variant
 * never creates a browser context, so the skip costs nothing.
 */
export function pinNonChromiumToVanilla(
    testFn: { skip: (condition: (args: { browserName: string }) => boolean, description: string) => void },
    framework: string
) {
    testFn.skip(
        ({ browserName }) => browserName !== 'chromium' && framework !== 'vanilla',
        'Non-Chromium browsers cover the vanilla variant only'
    );
}

export function setupIntrinsicAssertions(
    testFn: {
        beforeEach: (fn: ({ page }: { page: Page }, testInfo: { titlePath?: string[] }) => Promise<void>) => void;
        afterEach: (fn: () => void) => void;
    },
    opts: { viewportSize?: { width: number; height: number }; ignoreConsolePatterns?: string[] } = {}
) {
    let consoleWarnOrErrors: string[] = [];
    const config = { ignore404s: false, ignoreConsoleWarnings: false };

    function titlePathIncludes(testInfo: { titlePath?: string[] }, searchString: string): boolean {
        for (const pathComponent of testInfo.titlePath ?? []) {
            if (pathComponent.includes(searchString)) {
                return true;
            }
        }
        return false;
    }

    testFn.beforeEach(async ({ page }, testInfo) => {
        consoleWarnOrErrors = [];
        config.ignore404s = titlePathIncludes(testInfo, 'should 404 on') || titlePathIncludes(testInfo, '[ignore404s]');
        config.ignoreConsoleWarnings = titlePathIncludes(testInfo, '[ignoreConsoleWarnings]');

        if (opts?.viewportSize) {
            await page.setViewportSize(opts.viewportSize);
        }

        page.on('console', (msg: any) => {
            // Chrome emits violations/interventions as 'log', so they need capturing separately.
            if (msg.type() === 'log') {
                const text = msg.text();
                if (text.startsWith('[Violation]') || text.startsWith('[Intervention]')) {
                    consoleWarnOrErrors.push(text);
                }
                return;
            }

            if (msg.type() !== 'warning' && msg.type() !== 'error') return;

            // AG Charts licence banner.
            if (msg.text().startsWith('*')) return;

            if (msg.text().includes('This page is in Quirks Mode')) return;

            // Caller-supplied patterns to ignore (e.g. staging-specific noise not relevant to other specs).
            // Matched against the resource URL as well as the text: a failed request reports only
            // its status, so the URL is the only thing naming what actually failed.
            const messageText: string = msg.text();
            const resourceUrl: string = msg.location().url;
            if (opts.ignoreConsolePatterns?.some((p) => messageText.includes(p) || resourceUrl.includes(p))) {
                return;
            }

            // Browser/OS noise.
            if (msg.text().includes('GL Driver Message')) return;

            // Emitted when a third-party script probes a feature the server-level policy disallows.
            if (msg.text().includes('Permissions policy violation')) return;

            const notFoundMatcher = /the server responded with a status of 404/;
            if (msg.location().url.includes('/favicon.ico')) return;
            if (notFoundMatcher.test(msg.text())) {
                if (config.ignore404s) return;
                expect(`${msg.location().url} - ${msg.text()}`).not.toMatch(notFoundMatcher);
            }

            consoleWarnOrErrors.push(msg.text());
        });

        page.on('pageerror', (err: any) => {
            consoleWarnOrErrors.push(err.message);
        });
    });

    testFn.afterEach(() => {
        if (!config.ignoreConsoleWarnings) {
            expect(consoleWarnOrErrors).toHaveLength(0);
        }
    });

    return {
        ...config,
    };
}

const ignoreMessageRegexes = [
    // Vite messages
    /^\[vite].*/,
    // Astro dev-server debug output, e.g. the client router's "Initializing prefetch script".
    // Emitted via debug() and so absent from a production build.
    /^\[astro].*/,
    // AG Charts license error message
    /^\*.*/,
    // Firefox's own warnings about the page (Quirks Mode, layout forced before load), not anything it logged.
    /^\[JavaScript Warning: /,
];
export function createConsoleLogs() {
    const consoleLogs: string[] = [];
    const clear = () => {
        consoleLogs.length = 0;
    };

    test.beforeEach(({ page }) => {
        page.on('console', (msg) => {
            const text = msg.text();
            const ignore = ignoreMessageRegexes.some((regex) => regex.test(text));
            if (ignore) {
                return;
            }

            consoleLogs.push(text);
        });
    });

    test.afterEach(() => {
        clear();
    });

    return {
        clear,
        async expectLogs(calls: string[]) {
            const expectedCount: number = calls.length;
            await expect
                .poll(() => consoleLogs.length, { message: `Waiting for ${expectedCount} console logs` })
                .toBeGreaterThanOrEqual(expectedCount);
            expect(consoleLogs).toEqual(calls);
        },
        getLogs() {
            return consoleLogs;
        },
    };
}

// A variant of createConsoleLogs that offer more fine-tuned config & assertions
export function createConsoleTracker(page: Page) {
    type Message = {
        args: ReturnType<ConsoleMessage['args']>;
        text: ReturnType<ConsoleMessage['text']>;
        type: ReturnType<ConsoleMessage['type']>;
    };
    type ConsoleTracker = {
        init(): void;
        teardown(): void;
        popMessages(expectedCount: number): Promise<Message[]>;
    };
    const messages: Message[] = [];
    function onConsoleMessage(msg: ConsoleMessage): void {
        const args = msg.args();
        const text = msg.text();
        const type = msg.type();
        const ignore = ignoreMessageRegexes.some((regex) => regex.test(text));
        if (!ignore) {
            messages.push({ type, args, text });
        }
    }

    const consoleTracker: ConsoleTracker = {
        init() {
            page.on('console', onConsoleMessage);
        },
        teardown() {
            page.off('console', onConsoleMessage);
        },
        async popMessages(expectedCount: number) {
            await waitForChartUpdate(page.locator(SELECTORS.wrapper));
            const pollopts = { message: `Waiting for ${expectedCount} console logs` };
            await expect.poll(() => messages.length, pollopts).toBeGreaterThanOrEqual(expectedCount);
            return messages.splice(0, messages.length);
        },
    };
    return consoleTracker;
}

export async function repeat(repCount: number, fn: () => Promise<void>): Promise<void>;
export function repeat(repCount: number, fn: () => void): void;
export async function repeat(repCount: number, fn: () => void | Promise<void>): Promise<void> {
    for (let i = 0; i < repCount; i++) {
        await fn();
    }
}

/**
 * Example pages request the chart font only once the chart has initialised, and loading it
 * triggers a re-render, so the network can reopen long after `load` and never go idle on pages
 * holding several charts. Bound the wait instead of letting it run to the test timeout: pages
 * that do settle are unaffected, and the rest still get the settling time that callers relying
 * on a quiet page expect.
 */
const NETWORK_IDLE_TIMEOUT_MS = 5_000;

export async function gotoUrl(page: Page, url: string) {
    // 'commit' rather than Playwright's default 'load'. The load event does not fire until every
    // subresource in the document's delay-the-load-event set has settled, and on the deployed site
    // that set reaches hosts nobody here controls - plausible.io and Google Tag Manager are on
    // every page. One slow vendor otherwise times out a navigation to a page that rendered
    // perfectly well: post-deploy verification lost 15 navigations that way on 2 September 2026,
    // every one of them "waiting until load" against a site that was serving correctly.
    //
    // 'domcontentloaded' would not be enough - the Plausible tag is `defer`, and deferred scripts
    // block DOMContentLoaded too. The bounded networkidle wait below is what settles the page, and
    // a page that does settle still reaches it, so nothing here loosens for a healthy page.
    await page.goto(url, { waitUntil: 'commit' });
    // The title assertion reads the parsed document, and 'commit' resolves before the parser has
    // reached <title>. readyState leaves 'loading' at the end of parsing, ahead of the deferred
    // scripts that block DOMContentLoaded, so this waits for the document, not for a vendor.
    await page.waitForFunction(() => document.readyState !== 'loading');
    await page.waitForLoadState('networkidle', { timeout: NETWORK_IDLE_TIMEOUT_MS }).catch(() => {});
    expect(await page.title()).not.toMatch(/Page Not Found/);
}

export async function gotoExample(page: Page, url: string, opts = { skipStabilityChecks: false }) {
    // gotoUrl settles the page as far as it can and asserts the page was found.
    await gotoUrl(page, url + '#e2e=true');

    // Wait for synchronous JS execution to complete before we start waiting
    // for <canvas/> to appear.
    await page.evaluate(() => 1);
    await expect(page.locator(SELECTORS.canvas).first()).toBeVisible({ timeout: 10_000 });
    for (const elements of await page.locator(SELECTORS.canvas).all()) {
        await expect(elements).toBeVisible();
    }

    if (opts.skipStabilityChecks) return;
    await waitForAllChartUpdates(page);
}

export async function waitForAllChartUpdates(page: Page) {
    for (const elements of await page.locator(SELECTORS.wrapper).all()) {
        const count: number = await elements.count();
        for (let i = 0; i < count; i++) {
            await expect(elements.nth(i)).toHaveAttribute('data-scene-renders', { timeout: 5_000 });
            await waitForChartUpdate(elements.nth(i));
        }
    }
}

export async function waitForChartUpdate(wrapper: Locator) {
    await expect(wrapper).toHaveAttribute('data-update-pending', 'false', { timeout: 5_000 });
    await expect(wrapper).toHaveAttribute('data-animating', 'false', { timeout: 5_000 });
}

export async function getAnimationTime(wrapper: Locator): Promise<number> {
    const timeAttr = await wrapper.getAttribute('data-animation-time-ms');
    return timeAttr == null || timeAttr === '' ? 0 : parseFloat(timeAttr);
}

export async function expectAnimationOccurred(wrapper: Locator, minTimeMs: number = 10) {
    const animationTime = await getAnimationTime(wrapper);
    expect(animationTime).toBeGreaterThan(minTimeMs);
}

/**
 * Draws a trend line from the Trend Lines menu, which leaves it selected with the options toolbar showing. Both points
 * lie in the series area: the left axis occupies the first ~130px, and a click there adds a line.
 */
export async function drawTrendLine(page: Page) {
    await page.getByTitle('Trend Lines').click();
    await page.getByText('Trend Line').click();
    for (const position of [
        { x: 300, y: 150 },
        { x: 500, y: 300 },
    ]) {
        await page.hover(SELECTORS.canvasProxy, { position });
        await page.click(SELECTORS.canvasProxy, { position });
    }
}

// `.ag-charts-canvas-proxy` is `pointer-events: none`, so Playwright's hit-test resolves to <html> and
// `locator.hover()` times out on WebKit; move the mouse directly, as `dragCanvas` below does.
export async function hoverCanvas(page: Page, position: { x: number; y: number }) {
    const point = await canvasToPageTransformer(page);
    const p = point(position.x, position.y);
    await page.mouse.move(p.x, p.y);
}

// The in-built `page.dragAndDrop()` methods do not trigger our canvas drag events
export async function dragCanvas(
    page: Page,
    start: { x: number; y: number },
    end: { x: number; y: number },
    // `stepDelay` paces the moves. Panning only engages once the chart has processed a move, so a drag
    // whose moves arrive back-to-back is swallowed and the chart never moves.
    options: { steps?: number; stepDelay?: number } = {}
) {
    const { steps = 4, stepDelay = 0 } = options;
    const point = await canvasToPageTransformer(page);
    let p = point(start.x, start.y);

    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    for (let step = 0; step < steps; step++) {
        const x = start.x + ((end.x - start.x) * step) / steps;
        const y = start.y + ((end.y - start.y) * step) / steps;
        p = point(x, y);
        await page.mouse.move(Math.round(p.x), Math.round(p.y));
        if (stepDelay > 0) await delay(stepDelay);
    }
    await page.mouse.up();
}

export async function locateCanvas(page: Page) {
    const canvasElem = page.locator('canvas');
    const canvas = page.locator(SELECTORS.canvasProxy);
    const wrapper = page.locator(SELECTORS.wrapper);
    const width = Number(await canvasElem.getAttribute('width'));
    const height = Number(await canvasElem.getAttribute('height'));
    const bbox = await canvas.boundingBox();

    if ([width, height].some((n) => [-Infinity, 0, Infinity].includes(n) || Number.isNaN(n))) {
        throw new Error(`Invalid canvasDims: { width: ${width}, height: ${height} }`);
    }
    if (bbox == null) {
        throw new Error(`Invalid canvas bbox!`);
    }

    return { wrapper, canvas, width, height, bbox };
}

type PointTransformer = (x: number, y: number) => { x: number; y: number };

export async function canvasToPageTransformer(page: Page): Promise<PointTransformer> {
    const offset = await (await page.$(SELECTORS.canvasProxy))?.boundingBox();
    if (!offset) throw new Error("Couldn't get the canvas bbox");
    return (x: number, y: number) => {
        return { x: offset.x + x, y: offset.y + y };
    };
}

export async function delay(ms: number) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function readSwapchainText(page: Page): Promise<string | null> {
    const activeAnnouncer = page.locator('.ag-charts-series-area [aria-hidden="false"]');
    const activeLabelId = await activeAnnouncer.getAttribute('aria-labelledby');
    const activeLabel = page.locator(`#${activeLabelId}`);
    return await activeLabel.textContent();
}

export type Bounds = { x: number; y: number; width: number; height: number };

/** Viewport bounds of an element, failing when it is not displayed. */
export async function readBounds(locator: Locator): Promise<Bounds> {
    const bounds = await locator.boundingBox();
    if (bounds == null) throw new Error('Expected element to have a bounding box');
    return bounds;
}

/** Viewport bounds of the focus indicator's outline: a box (`<div>`) or a shape (SVG path), excluding its stroke. */
export async function readFocusIndicatorBounds(scope: Page | Locator): Promise<Bounds> {
    return scope.locator(SELECTORS.focusIndicator).evaluate((indicator) => {
        const path = indicator.querySelector<SVGGraphicsElement>('.ag-charts-focus-svg-outer-path');
        if (path == null) {
            const { x, y, width, height } = indicator.firstElementChild!.getBoundingClientRect();
            return { x, y, width, height };
        }
        // `getBBox()` excludes the stroke; `boundingBox()` and Firefox's `getBoundingClientRect()` include it.
        const { x, y, width, height } = path.getBBox();
        const { a, d, e, f } = path.getScreenCTM()!;
        return { x: e + a * x, y: f + d * y, width: a * width, height: d * height };
    });
}

/** Matches bounds to within `precision` decimal places, as `expect.closeTo` does. */
export function closeToBounds(bounds: Bounds, precision: number): Bounds {
    const closeTo = (v: number) => expect.closeTo(v, precision) as unknown as number;
    return {
        x: closeTo(bounds.x),
        y: closeTo(bounds.y),
        width: closeTo(bounds.width),
        height: closeTo(bounds.height),
    };
}
