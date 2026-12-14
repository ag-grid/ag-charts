import type { Locator } from '@playwright/test';

import { expect, test } from './fixture';
import { expectChartScreenshot } from './scene-capture';
import { gotoExample, setupIntrinsicAssertions, toExamplePageUrl } from './util';

// The least horizontal gap the layout keeps between a navigator handle and the toolbar beside it.
const HANDLE_GAP = 4;

async function box(locator: Locator) {
    const bbox = await locator.boundingBox();
    if (bbox == null) throw new Error('Expected element to have a bounding box');
    return bbox;
}

test.describe('navigator handle room', () => {
    setupIntrinsicAssertions(test);

    const { url } = toExamplePageUrl('opal-theme-test', 'financial-chart-features', 'vanilla');

    test('the Opal minimum handle keeps clear of the toolbar beside it', async ({ page }) => {
        // Short enough for the toolbar column to reach down beside the navigator.
        await page.setViewportSize({ width: 800, height: 480 });
        await gotoExample(page, url);

        const toolbar = await box(page.locator('.ag-charts-shared-toolbar'));
        const handle = await box(page.getByRole('slider', { name: 'Minimum' }));

        expect(toolbar.y + toolbar.height).toBeGreaterThan(handle.y);
        expect(handle.x - (toolbar.x + toolbar.width)).toBeGreaterThanOrEqual(HANDLE_GAP);

        await expectChartScreenshot(page, page, 'opal-financial-min-handle-beside-toolbar.png', {
            clip: { x: 0, y: handle.y - 40, width: 200, height: handle.height + 80 },
        });
    });
});
