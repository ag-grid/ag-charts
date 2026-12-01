import type { Page } from '@playwright/test';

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

                await expectChartScreenshot(page, page, 'basic-csp.png');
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

                await expectChartScreenshot(page, page, 'complex-csp.png');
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
                await expectChartScreenshot(page, page, 'strict-csp-icons-toolbar.png', { animations: 'disabled' });

                await page.locator(SELECTORS.canvasCenter).click({ button: 'right' });
                await expect(page.locator('.ag-charts-context-menu')).toBeVisible();
                await expectChartScreenshot(page, page, 'strict-csp-icons-context-menu.png', {
                    animations: 'disabled',
                });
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

                await expectChartScreenshot(page, page.locator(SELECTORS.canvas), 'csp-css-variables-initial.png');

                await page.getByText('Change CSS Variable').click();
                await waitForAllChartUpdates(page);
                await expectChartScreenshot(page, page.locator(SELECTORS.canvas), 'csp-css-variables-changed.png');
            });
        });
    });

    // `injectStyles: false` under `style-src 'self' 'nonce-123123'`, the nonce being the example runner's own:
    // the chart is styled by the page's stylesheet and may inject nothing.
    test.describe('static mode', () => {
        // The two kinds of `<style>` a chart injects: a stylesheet copy and a CSS-variable watcher.
        const INJECTED_STYLES = 'style[data-ag-charts], style[data-variable-name]';

        // Shared with the nonce twins, so a static chart must look exactly as an injecting one does.
        const TWIN_BASELINES = {
            cssVariablesInitial: 'csp-css-variables-initial.png',
            cssVariablesChanged: 'csp-css-variables-changed.png',
            iconsToolbar: 'strict-csp-icons-toolbar.png',
            iconsContextMenu: 'strict-csp-icons-context-menu.png',
        };
        const EXACT = { threshold: 0 };

        const popCspViolations = (page: Page) => evalPageFunction(page, 'popCspViolations');

        function describeStaticExample(example: string, body: () => void) {
            test.describe(`${example} example`, () => {
                test.beforeEach(async ({ page }) => {
                    await gotoExample(page, toExamplePageUrl('security-e2e', example, 'vanilla').url);
                });

                test.afterEach(async ({ page }) => {
                    expect(await popCspViolations(page)).toEqual([]);
                    await expect(page.locator(INJECTED_STYLES)).toHaveCount(0);
                });

                body();
            });
        }

        describeStaticExample('static-csp-css-variables', () => {
            test('repaints a CSS-variable colour as csp-css-variables does', async ({ page }) => {
                const canvas = page.locator(SELECTORS.canvas);
                await expectChartScreenshot(page, canvas, TWIN_BASELINES.cssVariablesInitial, EXACT);

                await page.getByText('Change CSS Variable').click();
                await waitForAllChartUpdates(page);
                await expectChartScreenshot(page, canvas, TWIN_BASELINES.cssVariablesChanged, EXACT);
            });

            test('shows the loading overlay with its spinner animating', async ({ page }) => {
                await page.getByText('Show Loading').click();
                await expect(page.locator('.ag-charts-overlay--loading')).toBeVisible();

                // The keyframes come only from the page's stylesheet.
                const animationNames = () =>
                    page.evaluate(() => document.getAnimations().map((a) => (a as CSSAnimation).animationName));
                await expect.poll(animationNames).toContain('ag-charts-loading-matrix');

                await expectChartScreenshot(page, page.locator('#myChart'), 'static-csp-loading.png');
            });
        });

        describeStaticExample('static-csp-icons', () => {
            test('renders toolbar and context-menu icons as strict-csp-icons does', async ({ page }) => {
                await expect(page.locator('.ag-charts-toolbar__icon').first()).toBeVisible();
                // An enterprise-only rule, so the enterprise stylesheet has applied and not only the community one.
                await expect(page.locator('.ag-charts-zoom-buttons')).toHaveCSS('justify-content', 'center');
                // `animations: 'disabled'` as strict-csp-icons does, so the zoom buttons are not caught mid-fade.
                await expectChartScreenshot(page, page, TWIN_BASELINES.iconsToolbar, {
                    ...EXACT,
                    animations: 'disabled',
                });

                await page.locator(SELECTORS.canvasCenter).click({ button: 'right' });
                await expect(page.locator('.ag-charts-context-menu')).toBeVisible();
                await expectChartScreenshot(page, page, TWIN_BASELINES.iconsContextMenu, {
                    ...EXACT,
                    animations: 'disabled',
                });
            });

            test('shows the keyboard tooltip', async ({ page }) => {
                await page.keyboard.press('Tab');
                await waitForAllChartUpdates(page);
                await expect(page.locator(SELECTORS.tooltip)).toHaveCount(1);
                await expect(page.locator(SELECTORS.tooltip)).toContainText('Jan');

                await expectChartScreenshot(page, page, 'static-csp-icons-tooltip.png');
            });
        });

        describeStaticExample('static-csp-shadow-sparklines', () => {
            test('styles and repaints a chart in a shadow root from a stylesheet linked there', async ({ page }) => {
                await page.getByText('Create In Shadow Root').click();
                await waitForAllChartUpdates(page);

                // The document's stylesheet does not reach into the shadow root, so only the one linked there applies.
                const shadowHost = page.locator('#shadowHost');
                await expect(shadowHost.locator('.ag-charts-wrapper')).toHaveCSS('position', 'relative');
                await expectChartScreenshot(page, shadowHost, 'static-csp-shadow-root-initial.png');

                await page.getByText('Change CSS Variable').click();
                await waitForAllChartUpdates(page);
                await expectChartScreenshot(page, shadowHost, 'static-csp-shadow-root-changed.png');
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

                await expectChartScreenshot(page, page.locator('#cells'), 'static-csp-sparklines.png');
            });
        });

        // Both cases log by design, so the intrinsic console check is off and each asserts what it expects instead.
        test.describe('static-csp-no-stylesheet example [ignoreConsoleWarnings]', () => {
            const logs = createConsoleLogs();

            test.beforeEach(async ({ page }) => {
                await gotoExample(page, toExamplePageUrl('security-e2e', 'static-csp-no-stylesheet', 'vanilla').url);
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

                await expect.poll(() => popCspViolations(page)).toEqual([expect.stringContaining('style-src-elem')]);
            });
        });
    });
});
