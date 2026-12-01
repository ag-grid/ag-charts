import type { Locator, Page } from '@playwright/test';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';

import { evalPageFunction } from './agE2E';
import { expect, test } from './fixture';
import { expectChartScreenshot } from './scene-capture';
import {
    SELECTORS,
    createConsoleLogs,
    gotoExample,
    setupIntrinsicAssertions,
    toExamplePageUrl,
    waitForAllChartUpdates,
} from './util';

// The spec also runs in Firefox and WebKit (`playwright.cross-browser.config.ts`), where every assertion but the
// screenshots runs.
const isChromium = () => test.info().project.name === 'chromium';

async function expectScreenshot(...args: Parameters<typeof expectChartScreenshot>) {
    if (isChromium()) await expectChartScreenshot(...args);
}

const exampleUrl = (example: string) => toExamplePageUrl('security-e2e', example, 'vanilla').url;

const BRAND_BLUE = [43, 124, 211] as const;
const BRAND_RED = [211, 59, 43] as const;

/** How many of the canvas's pixels are exactly `rgb`; reads the canvas, so it also runs outside Chromium. */
function countPixels(canvas: Locator, rgb: readonly number[]) {
    return canvas.evaluate((el: HTMLCanvasElement, want) => {
        const { data } = el.getContext('2d')!.getImageData(0, 0, el.width, el.height);
        let count = 0;
        for (let i = 0; i < data.length; i += 4) {
            if (data[i] === want[0] && data[i + 1] === want[1] && data[i + 2] === want[2]) count++;
        }
        return count;
    }, rgb);
}

async function expectBarsPainted(canvas: Locator, rgb: readonly number[], not: readonly number[]) {
    await expect.poll(() => countPixels(canvas, rgb), { message: `bars painted ${rgb}` }).toBeGreaterThan(100);
    expect(await countPixels(canvas, not)).toBe(0);
}

/** The context menu's `data:` `<img>` icon has loaded, so the policy's `img-src data:` permits it. */
async function expectMenuIconLoaded(page: Page) {
    const icon = page.locator('.ag-charts-context-menu img').first();
    await expect(icon).toBeVisible();
    await expect.poll(() => icon.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
}

/** A registered `<color>` property computes to `rgb()`; an unregistered one keeps the hex text it was given. */
async function expectRegisteredBrandColour(chart: Locator, rgb: readonly number[]) {
    const value = await chart.evaluate((el) => getComputedStyle(el).getPropertyValue('--my-brand-colour').trim());
    expect(value).toBe(`rgb(${rgb.join(', ')})`);
}

test.describe('security', () => {
    setupIntrinsicAssertions(test);

    test.describe('CSP', () => {
        test.describe('basic-csp example', () => {
            const { url } = toExamplePageUrl('security-e2e', 'basic-csp', 'vanilla');

            test('should load successfully', async ({ page }) => {
                await gotoExample(page, url);

                const tooltipLocator = page.locator(SELECTORS.tooltip);

                await page.keyboard.press('Tab');
                await waitForAllChartUpdates(page);
                await expect(tooltipLocator).toHaveCount(1);
                expect(await tooltipLocator.allTextContents()).toMatchObject(['Jan 162000']);

                await expectScreenshot(page, page, 'basic-csp.png');
            });
        });

        test.describe('complex-csp example', () => {
            const { url } = toExamplePageUrl('security-e2e', 'complex-csp', 'vanilla');

            test('should load successfully', async ({ page }) => {
                await gotoExample(page, url);

                const tooltipLocator = page.locator(SELECTORS.tooltip);

                await page.keyboard.press('Tab');
                await waitForAllChartUpdates(page);
                await expect(tooltipLocator).toHaveCount(1);
                expect(await tooltipLocator.allTextContents()).toMatchObject(['Jan 162000']);

                await expectScreenshot(page, page, 'complex-csp.png');
            });
        });

        test.describe('strict-csp-icons example', () => {
            const { url } = toExamplePageUrl('security-e2e', 'strict-csp-icons', 'vanilla');

            test('renders toolbar and context-menu icons under a strict CSP', async ({ page }) => {
                await gotoExample(page, url);
                await waitForAllChartUpdates(page);

                // The strict `img-src 'self' data:` policy must permit every toolbar and context-menu icon;
                // a blocked icon surfaces as a console error and fails the intrinsic assertions.
                await expect(page.locator('.ag-charts-toolbar__icon').first()).toBeVisible();
                await expectScreenshot(page, page, 'strict-csp-icons-toolbar.png', { animations: 'disabled' });

                await page.locator(SELECTORS.canvasCenter).click({ button: 'right' });
                await expectMenuIconLoaded(page);
                await expectScreenshot(page, page, 'strict-csp-icons-context-menu.png', { animations: 'disabled' });
            });
        });

        test.describe('csp-css-variables example', () => {
            const { url } = toExamplePageUrl('security-e2e', 'csp-css-variables', 'vanilla');

            test('watches a CSS variable under a nonce-only style-src', async ({ page }) => {
                await gotoExample(page, url);
                await waitForAllChartUpdates(page);

                // The watcher injects an `@property` <style> element per variable; under a nonce-only
                // `style-src` an un-nonced element is blocked and the chart stops seeing later changes.
                const watcher = page.locator('style[data-variable-name="--my-brand-colour"]');
                await expect(watcher).toHaveCount(1);
                // Read the IDL property, not the attribute: browsers empty the `nonce` content
                // attribute once the element is inserted, to stop it being exfiltrated via CSS.
                expect(await watcher.evaluate((el: HTMLStyleElement) => el.nonce)).toBe('9f3c21a8');

                const canvas = page.locator(SELECTORS.canvas);
                await expectBarsPainted(canvas, BRAND_BLUE, BRAND_RED);
                await expectScreenshot(page, canvas, 'csp-css-variables-initial.png');

                await page.getByText('Change CSS Variable').click();
                await waitForAllChartUpdates(page);
                await expectBarsPainted(canvas, BRAND_RED, BRAND_BLUE);
                await expectRegisteredBrandColour(page.locator('#myChart'), BRAND_RED);
                await expectScreenshot(page, canvas, 'csp-css-variables-changed.png');
            });
        });
    });

    // `injectStyles: false` under `style-src 'self' 'nonce-123123'`, the nonce being the example runner's own:
    // the chart is styled by the page's stylesheet and may inject nothing.
    test.describe('static mode', () => {
        // The two kinds of `<style>` a chart injects: a stylesheet copy and a CSS-variable watcher.
        const INJECTED_STYLES = 'style[data-ag-charts], style[data-variable-name]';
        const SHOT = { animations: 'disabled' } as const;

        const popCspViolations = (page: Page) => evalPageFunction(page, 'popCspViolations');

        type Capture = (state: string, target: Page | Locator) => Promise<void>;

        /** Before and after the CSS variable changes. */
        async function walkCssVariableStates(page: Page, capture: Capture) {
            const canvas = page.locator(SELECTORS.canvas);
            await capture('initial', canvas);
            await page.getByText('Change CSS Variable').click();
            await waitForAllChartUpdates(page);
            await capture('changed', canvas);
        }

        /** In the light then the dark theme: the toolbar, then the context menu open over it. */
        async function walkIconStates(page: Page, capture: Capture) {
            for (const prefix of ['', 'dark-']) {
                if (prefix === 'dark-') {
                    await page.getByText('Dark Theme').click();
                    await waitForAllChartUpdates(page);
                    await expect(page.locator(SELECTORS.wrapper)).toHaveClass(/ag-charts-wrapper--dark/);
                }
                // The stylesheet's toolbar colours for the theme, so its dark rules have applied too.
                await expect(page.locator('.ag-charts-toolbar__button').first()).toHaveCSS(
                    'background-color',
                    prefix === 'dark-' ? 'rgb(54, 61, 75)' : 'rgb(236, 237, 238)'
                );
                await expect(page.locator('.ag-charts-toolbar__icon').first()).toBeVisible();
                await capture(`${prefix}toolbar`, page);

                await page.locator(SELECTORS.canvasCenter).click({ button: 'right' });
                await expectMenuIconLoaded(page);
                await capture(`${prefix}context-menu`, page);
                await page.keyboard.press('Escape');
                await expect(page.locator('.ag-charts-context-menu')).toBeHidden();
            }
        }

        async function captureStates(page: Page, example: string, walk: typeof walkIconStates) {
            await gotoExample(page, exampleUrl(example));
            const images = new Map<string, Buffer>();
            await walk(page, async (state, target) => {
                await waitForAllChartUpdates(page);
                images.set(state, await target.screenshot(SHOT));
            });
            return images;
        }

        /**
         * Renders a static example and its nonce twin, which differ only in how they are styled, and requires every
         * state to match pixel for pixel, anti-aliased pixels included: a missing rule moves exactly those.
         */
        async function expectSameAsNonceTwin(page: Page, twin: string, example: string, walk: typeof walkIconStates) {
            const expected = await captureStates(page, twin, walk);
            const actual = await captureStates(page, example, walk);
            expect([...actual.keys()]).toEqual([...expected.keys()]);

            for (const [state, buffer] of actual) {
                const a = PNG.sync.read(expected.get(state)!);
                const b = PNG.sync.read(buffer);
                expect({ state, width: b.width, height: b.height }).toEqual({
                    state,
                    width: a.width,
                    height: a.height,
                });
                // A chart that failed to render would be uniform in both and compare equal.
                expect(
                    new Set(Array.from({ length: a.width * a.height }, (_, i) => a.data.readUInt32LE(i * 4))).size
                ).toBeGreaterThan(1);
                const differing = pixelmatch(a.data, b.data, null, a.width, a.height, {
                    threshold: 0,
                    includeAA: true,
                });
                expect(differing, `${example} ${state}: pixels differing from ${twin}`).toBe(0);
            }
        }

        function describeStaticExample(example: string, body: () => void) {
            test.describe(`${example} example`, () => {
                test.beforeEach(async ({ page }) => {
                    await gotoExample(page, exampleUrl(example));
                });

                test.afterEach(async ({ page }) => {
                    expect(await popCspViolations(page)).toEqual([]);
                    await expect(page.locator(INJECTED_STYLES)).toHaveCount(0);
                });

                body();
            });
        }

        describeStaticExample('static-csp-css-variables', () => {
            test('repaints a CSS-variable colour', async ({ page }) => {
                const canvas = page.locator(SELECTORS.canvas);
                await expectBarsPainted(canvas, BRAND_BLUE, BRAND_RED);
                await expectScreenshot(page, canvas, 'static-csp-css-variables-initial.png');

                await page.getByText('Change CSS Variable').click();
                await waitForAllChartUpdates(page);
                await expectBarsPainted(canvas, BRAND_RED, BRAND_BLUE);
                // Registered through `CSS.registerProperty`, as there is no `@property` style element to do it.
                await expectRegisteredBrandColour(page.locator('#myChart'), BRAND_RED);
                await expectScreenshot(page, canvas, 'static-csp-css-variables-changed.png');
            });

            test('looks the same as csp-css-variables', async ({ page, browserName }) => {
                test.skip(browserName !== 'chromium', 'Screenshots run in Chromium only');
                await expectSameAsNonceTwin(
                    page,
                    'csp-css-variables',
                    'static-csp-css-variables',
                    walkCssVariableStates
                );
            });

            test('shows the loading overlay with its spinner animating', async ({ page }) => {
                await page.getByText('Show Loading').click();
                await expect(page.locator('.ag-charts-overlay--loading')).toBeVisible();

                // The keyframes come only from the page's stylesheet.
                const animationNames = () =>
                    page.evaluate(() => document.getAnimations().map((a) => (a as CSSAnimation).animationName));
                await expect.poll(animationNames).toContain('ag-charts-loading-matrix');

                await expectScreenshot(page, page.locator('#myChart'), 'static-csp-loading.png');
            });
        });

        describeStaticExample('static-csp-icons', () => {
            test('renders toolbar and context-menu icons in the light and dark themes', async ({ page }) => {
                // An enterprise-only rule, so the enterprise stylesheet has applied and not only the community one.
                await expect(page.locator('.ag-charts-zoom-buttons')).toHaveCSS('justify-content', 'center');
                await walkIconStates(page, (state, target) =>
                    expectScreenshot(page, target, `static-csp-icons-${state}.png`, SHOT)
                );
            });

            test('looks the same as strict-csp-icons', async ({ page, browserName }) => {
                test.skip(browserName !== 'chromium', 'Screenshots run in Chromium only');
                await expectSameAsNonceTwin(page, 'strict-csp-icons', 'static-csp-icons', walkIconStates);
            });

            test('shows the keyboard tooltip', async ({ page }) => {
                // The example's control comes first in the tab order, so tab from it into the chart.
                await page.getByText('Dark Theme').focus();
                await page.keyboard.press('Tab');
                await waitForAllChartUpdates(page);
                await expect(page.locator(SELECTORS.tooltip)).toHaveCount(1);
                await expect(page.locator(SELECTORS.tooltip)).toContainText('Jan');

                await expectScreenshot(page, page, 'static-csp-icons-tooltip.png');
            });
        });

        describeStaticExample('static-csp-shadow-sparklines', () => {
            test('styles and repaints a chart in a shadow root from a stylesheet linked there', async ({ page }) => {
                await page.getByText('Create In Shadow Root').click();
                await waitForAllChartUpdates(page);

                // The document's stylesheet does not reach into the shadow root, so only the one linked there applies.
                const shadowHost = page.locator('#shadowHost');
                const canvas = shadowHost.locator('canvas').first();
                await expect(shadowHost.locator('.ag-charts-wrapper')).toHaveCSS('position', 'relative');
                await expectBarsPainted(canvas, BRAND_BLUE, BRAND_RED);
                await expectScreenshot(page, shadowHost, 'static-csp-shadow-root-initial.png');

                await page.getByText('Change CSS Variable').click();
                await waitForAllChartUpdates(page);
                await expectBarsPainted(canvas, BRAND_RED, BRAND_BLUE);
                await expectScreenshot(page, shadowHost, 'static-csp-shadow-root-changed.png');
            });

            test('attaches sparklines created in detached cells', async ({ page }) => {
                await page.getByText('Create Detached Sparklines').click();

                // A sparkline turns visible in the same size callback that would place its styles.
                const visibleSparklines = () =>
                    page
                        .locator('#cells canvas')
                        .evaluateAll(
                            (canvases) => canvases.filter((c) => getComputedStyle(c).visibility === 'visible').length
                        );
                await expect.poll(visibleSparklines).toBe(10);
                await waitForAllChartUpdates(page);

                await expectScreenshot(page, page.locator('#cells'), 'static-csp-sparklines.png');
            });
        });

        // Both cases log by design, so the intrinsic console check is off and each asserts what it expects instead.
        test.describe('static-csp-no-stylesheet example [ignoreConsoleWarnings]', () => {
            const logs = createConsoleLogs();

            test.beforeEach(async ({ page }) => {
                await gotoExample(page, exampleUrl('static-csp-no-stylesheet'));
            });

            test('warns that the stylesheet is missing, and injects nothing', async ({ page }) => {
                await logs.expectLogs([
                    'AG Charts - injectStyles is false, but the AG Charts stylesheet is not loaded. Add ag-charts-community/css/ag-charts-community.css to the page.',
                ]);
                // The community rules position the wrapper, so with no stylesheet it stays unstyled.
                await expect(page.locator('.ag-charts-wrapper')).toHaveCSS('position', 'static');
                expect(await popCspViolations(page)).toEqual([]);
                await expect(page.locator(INJECTED_STYLES)).toHaveCount(0);
            });

            // Without this, every "no violations" assertion above could pass on a policy that was never enforced.
            test('reports an un-nonced style element as a violation', async ({ page }) => {
                await page.getByText('Add Inline Style').click();

                // WebKit may name the directive the policy declares rather than the effective `style-src-elem`.
                await expect.poll(() => popCspViolations(page)).toEqual([expect.stringMatching(/^style-src(-elem)? /)]);
            });
        });
    });
});
