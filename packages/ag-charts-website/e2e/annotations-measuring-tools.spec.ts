import type { Locator, Page } from '@playwright/test';

import { expect, test } from './fixture';
import { expectChartScreenshot } from './scene-capture';
import { SELECTORS, gotoExample, setupIntrinsicAssertions, toExamplePageUrl } from './util';

// The series widget swaps between two elements; only the one currently exposed to assistive technology takes focus.
const SWAPCHAIN = '.ag-charts-swapchain[aria-hidden="false"]';

function annotationItems(page: Page): Locator {
    return page.getByRole('list', { name: 'Annotations' }).getByRole('button');
}

/** Tabs from the series area to the first annotation, as a keyboard user would. */
async function tabToAnnotations(page: Page) {
    await page.locator(SWAPCHAIN).focus();
    await page.keyboard.press('Tab');
}

/** The focus box of an annotation that has the focus, on the page. */
async function readFocusBox(item: Locator) {
    await expect(item).toBeFocused();
    return (await item.boundingBox())!;
}

// The example places its measurers left to right: Date Range, Price Range, then Date and Price Range.
test.describe('annotations measuring tools focus', () => {
    setupIntrinsicAssertions(test);

    test.beforeEach(async ({ page }) => {
        await gotoExample(page, toExamplePageUrl('annotations-e2e', 'measuring-tools', 'vanilla').url);
        await tabToAnnotations(page);
        await expect(annotationItems(page).first()).toBeFocused();
    });

    test('screenshots', async ({ page }) => {
        const chartArea = page.locator(SELECTORS.canvasCenter);

        await expectChartScreenshot(page, chartArea, 'annotations-measuring-tools-focused-date-range.png');

        await page.keyboard.press('ArrowRight');
        await expectChartScreenshot(page, chartArea, 'annotations-measuring-tools-focused-price-range.png');

        await page.keyboard.press('ArrowRight');
        await expectChartScreenshot(page, chartArea, 'annotations-measuring-tools-focused-date-price-range.png');
    });

    test('focus boxes do not reach back to the series area origin', async ({ page }) => {
        const seriesArea = (await page.locator(SELECTORS.seriesArea).boundingBox())!;

        const dateRange = await readFocusBox(annotationItems(page).nth(0));
        await page.keyboard.press('ArrowRight');
        const priceRange = await readFocusBox(annotationItems(page).nth(1));
        await page.keyboard.press('ArrowRight');
        const datePriceRange = await readFocusBox(annotationItems(page).nth(2));

        expect(dateRange.x).toBeGreaterThan(seriesArea.x);
        expect(priceRange.x).toBeGreaterThan(dateRange.x + dateRange.width);
        expect(datePriceRange.x).toBeGreaterThan(priceRange.x + priceRange.width);

        // The Date Range extends below to the bottom of the series area, but none of the measurers reach its top.
        expect(dateRange.y).toBeGreaterThan(seriesArea.y);
        expect(priceRange.y).toBeGreaterThan(seriesArea.y);
        expect(datePriceRange.y).toBeGreaterThan(seriesArea.y);
    });
});
