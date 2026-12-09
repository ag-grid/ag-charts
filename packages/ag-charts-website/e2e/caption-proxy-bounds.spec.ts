import { expect, test } from './fixture';
import { gotoExample, setupIntrinsicAssertions, toExamplePageUrl } from './util';

// Assistive technology outlines a caption by its hidden text, so that text must fill the caption's proxy.
test.describe('caption proxy bounds', () => {
    setupIntrinsicAssertions(test);

    test.beforeEach(async ({ page }) => {
        await gotoExample(page, toExamplePageUrl('text', 'text-vertical-align', 'vanilla').url);
    });

    for (const verticalAlign of ['baseline', 'top', 'middle', 'bottom']) {
        test(`the hidden title text covers its proxy with verticalAlign '${verticalAlign}'`, async ({ page }) => {
            await page.locator(`label[for="vertical-align-${verticalAlign}"]`).click();

            const proxy = page.locator('.ag-charts-proxy-elem', { hasText: 'Quarterly Spending Growth' });
            await expect(proxy).toHaveCount(1);
            await expect
                .poll(async () => {
                    const proxyBox = await proxy.boundingBox();
                    const textBox = await proxy.locator('text').boundingBox();
                    if (proxyBox == null || textBox == null) return undefined;
                    return {
                        top: textBox.y <= proxyBox.y + 1,
                        bottom: textBox.y + textBox.height >= proxyBox.y + proxyBox.height - 1,
                    };
                })
                .toEqual({ top: true, bottom: true });
        });
    }
});
