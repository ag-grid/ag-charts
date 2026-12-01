import { expect, test } from './fixture';
import { expectChartScreenshot } from './scene-capture';
import { SELECTORS, gotoExample, setupIntrinsicAssertions, toExamplePageUrl, waitForAllChartUpdates } from './util';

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

                // The watcher styles its sensor through the CSSOM, which a nonce-only `style-src` does not govern.
                await expect(page.locator('div[data-css-color="var(--my-brand-colour)"]')).toHaveCount(1);

                await expectChartScreenshot(page, page.locator(SELECTORS.canvas), 'csp-css-variables-initial.png');

                await page.getByText('Change CSS Variable').click();
                await waitForAllChartUpdates(page);
                await expectChartScreenshot(page, page.locator(SELECTORS.canvas), 'csp-css-variables-changed.png');
            });
        });
    });
});
