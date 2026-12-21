import { expect, test } from './fixture';
import { expectChartScreenshot } from './scene-capture';
import { gotoExample, readBounds, setupIntrinsicAssertions, toExamplePageUrl } from './util';

// The least horizontal space the layout keeps between a navigator handle and the toolbar beside it.
const HANDLE_GAP = 4;

test.describe('navigator handle room', () => {
    setupIntrinsicAssertions(test);

    for (const { theme, page: docsPage, example } of [
        { theme: 'ag-financial', page: 'range-buttons', example: 'range-buttons' },
        { theme: 'ag-opal-financial', page: 'opal-theme-test', example: 'financial-chart-features' },
    ]) {
        test(`the ${theme} minimum handle keeps clear of the toolbar beside it`, async ({ page }) => {
            // Short enough for the toolbar column to reach down beside the navigator.
            await page.setViewportSize({ width: 800, height: 440 });
            await gotoExample(page, toExamplePageUrl(docsPage, example, 'vanilla').url);

            const toolbar = await readBounds(page.locator('.ag-charts-shared-toolbar'));
            const handle = await readBounds(page.getByRole('slider', { name: 'Minimum' }));

            expect(toolbar.y + toolbar.height).toBeGreaterThan(handle.y);
            expect(handle.x - (toolbar.x + toolbar.width)).toBeGreaterThanOrEqual(HANDLE_GAP);

            await expectChartScreenshot(page, page, `${theme}-min-handle-beside-toolbar.png`, {
                clip: { x: 0, y: handle.y - 40, width: 200, height: handle.height + 80 },
            });
        });
    }
});
