import type { Page } from '@playwright/test';

import { expect, test } from './fixture';
import { SELECTORS, gotoExample, setupIntrinsicAssertions, toExamplePageUrl } from './util';

/** Draws a trend line and opens its settings dialog with a pointer click on the toolbar's Settings button. */
async function openTrendLineSettings(page: Page, url: string) {
    await gotoExample(page, url);

    await page.getByTitle('Trend Lines').click();
    await page.getByText('Trend Line').click();
    await page.click(SELECTORS.canvasProxy, { position: { x: 100, y: 100 } });
    await page.click(SELECTORS.canvasProxy, { position: { x: 200, y: 200 } });
    await page.getByTitle('Settings').click();
}

test.describe('settings dialog', () => {
    setupIntrinsicAssertions(test);

    const { url } = toExamplePageUrl('financial-charts-e2e', 'toolbar', 'vanilla');

    test('exposes its controls by role and accessible name', async ({ page }) => {
        await openTrendLineSettings(page, url);

        await expect(page.getByRole('tablist', { name: 'Settings' })).toBeVisible();
        await expect(page.getByRole('tab', { name: 'Line' })).toHaveAttribute('aria-selected', 'true');
        await expect(page.getByRole('tab', { name: 'Text' })).toHaveAttribute('aria-selected', 'false');
        await expect(page.getByRole('tabpanel', { name: 'Line' })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Close' })).toBeVisible();
        await expect(
            page.getByRole('tabpanel', { name: 'Line' }).getByRole('button', { name: 'Line Color' })
        ).toBeVisible();
        await expect(page.getByRole('combobox', { name: 'Line Weight' })).toBeVisible();
        await expect(page.getByRole('combobox', { name: 'Line Weight' })).not.toHaveAttribute('title');
        await expect(page.getByRole('radiogroup', { name: 'Dash' })).toBeVisible();
        await expect(page.getByRole('radio', { name: 'Solid' })).toHaveAttribute('aria-checked', 'true');
        await expect(page.getByRole('radio', { name: 'Long-dashed' })).toHaveAttribute('aria-checked', 'false');
        await expect(page.getByRole('switch', { name: 'Extend line start' })).not.toBeChecked();
        await expect(page.getByRole('switch', { name: 'Extend line end' })).not.toBeChecked();
    });

    test('tabs: arrow keys move focus, Enter selects, and the tab order keeps the last focused tab', async ({
        page,
    }) => {
        await openTrendLineSettings(page, url);
        const lineTab = page.getByRole('tab', { name: 'Line' });
        const textTab = page.getByRole('tab', { name: 'Text' });
        const coordinatesTab = page.getByRole('tab', { name: 'Coordinates' });

        await expect(lineTab).toBeFocused();

        await page.keyboard.press('ArrowRight');
        await expect(textTab).toBeFocused();
        await expect(lineTab).toHaveAttribute('aria-selected', 'true');

        await page.keyboard.press('ArrowRight');
        await expect(coordinatesTab).toBeFocused();
        await page.keyboard.press('ArrowRight');
        await expect(coordinatesTab).toBeFocused();

        await page.keyboard.press('ArrowLeft');
        await expect(textTab).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(textTab).toHaveAttribute('aria-selected', 'true');
        await expect(lineTab).toHaveAttribute('aria-selected', 'false');
        await expect(page.getByRole('tabpanel', { name: 'Text' })).toBeVisible();
        await expect(page.getByPlaceholder('Add Text')).toBeFocused();

        await page.keyboard.press('Shift+Tab');
        await expect(page.getByRole('button', { name: 'Close' })).toBeFocused();
        await page.keyboard.press('Shift+Tab');
        await expect(textTab).toBeFocused();

        await page.keyboard.press('ArrowLeft');
        await expect(lineTab).toBeFocused();
        await page.keyboard.press('ArrowLeft');
        await expect(lineTab).toBeFocused();
    });

    test('radio group: arrow keys move focus, Space checks, and the tab order keeps the last focused radio', async ({
        page,
    }) => {
        await openTrendLineSettings(page, url);
        const solid = page.getByRole('radio', { name: 'Solid' });
        const longDashed = page.getByRole('radio', { name: 'Long-dashed' });
        const shortDashed = page.getByRole('radio', { name: 'Short-dashed' });

        await solid.focus();
        await page.keyboard.press('ArrowRight');
        await expect(longDashed).toBeFocused();
        await expect(solid).toHaveAttribute('aria-checked', 'true');
        await expect(longDashed).toHaveAttribute('aria-checked', 'false');

        await page.keyboard.press('Space');
        await expect(longDashed).toHaveAttribute('aria-checked', 'true');
        await expect(solid).toHaveAttribute('aria-checked', 'false');

        await page.keyboard.press('ArrowRight');
        await page.keyboard.press('ArrowRight');
        await expect(shortDashed).toBeFocused();

        await page.keyboard.press('Shift+Tab');
        await expect(shortDashed).not.toBeFocused();
        await page.keyboard.press('Tab');
        await expect(shortDashed).toBeFocused();
    });

    test('checkbox: Enter and Space toggle it', async ({ page }) => {
        await openTrendLineSettings(page, url);
        const extendStart = page.getByRole('switch', { name: 'Extend line start' });

        await extendStart.focus();
        await page.keyboard.press('Enter');
        await expect(extendStart).toBeChecked();
        await page.keyboard.press('Space');
        await expect(extendStart).not.toBeChecked();
    });

    test('showing the Text tab puts the caret after the last character', async ({ page }) => {
        await openTrendLineSettings(page, url);
        const textArea = page.getByPlaceholder('Add Text');

        await page.getByRole('tab', { name: 'Text' }).click();
        await page.keyboard.type('Line 1');
        await page.keyboard.press('Home');
        await expect(textArea).toHaveJSProperty('selectionStart', 0);

        await page.getByRole('tab', { name: 'Line' }).click();
        await page.getByRole('tab', { name: 'Text' }).click();
        await expect(textArea).toBeFocused();
        await expect(textArea).toHaveJSProperty('selectionStart', 6);
        await expect(textArea).toHaveJSProperty('selectionEnd', 6);
    });

    test('Escape closes the dialog and returns focus to the Settings button', async ({ page }) => {
        await openTrendLineSettings(page, url);
        await expect(page.getByRole('tab', { name: 'Line' })).toBeFocused();

        await page.keyboard.press('Escape');
        await expect(page.getByRole('tablist', { name: 'Settings' })).toHaveCount(0);
        await expect(page.getByTitle('Settings')).toBeFocused();
    });

    test('the close button closes the dialog', async ({ page }) => {
        await openTrendLineSettings(page, url);

        await page.getByRole('button', { name: 'Close' }).click();
        await expect(page.getByRole('tablist', { name: 'Settings' })).toHaveCount(0);
    });

    test('stays within a chart too short for its default position, opened and dragged', async ({ page }) => {
        await page.setViewportSize({ width: 800, height: 300 });
        await openTrendLineSettings(page, url);
        const chart = (await page.locator(SELECTORS.wrapper).boundingBox())!;
        const dialog = page.getByRole('dialog', { name: 'Annotation Settings' });

        await expect.poll(async () => (await dialog.boundingBox())!.y).toBeGreaterThanOrEqual(chart.y);
        const opened = (await dialog.boundingBox())!;
        expect(opened.y + opened.height).toBeLessThanOrEqual(chart.y + chart.height);
        expect(opened.x + opened.width).toBeLessThanOrEqual(chart.x + chart.width);

        const handle = (await dialog.locator('.ag-charts-dialog__drag-handle').boundingBox())!;
        await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
        await page.mouse.down();
        await page.mouse.move(0, 0, { steps: 5 });
        await page.mouse.up();

        await expect.poll(async () => (await dialog.boundingBox())!).toMatchObject({ x: chart.x, y: chart.y });
    });

    test('coordinates: tick-size steps, daily dates, matching input heights and the clipped-value tooltip', async ({
        page,
    }) => {
        await openTrendLineSettings(page, toExamplePageUrl('financial-charts-e2e', 'tick-size', 'vanilla').url);
        await page.getByRole('tab', { name: 'Coordinates' }).click();
        const panel = page.getByRole('tabpanel', { name: 'Coordinates' });
        const date = page.getByLabel('Start: X');
        const price = page.getByLabel('Start: Y');

        await expect(date).toHaveAttribute('type', 'date');
        await expect(date).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
        await expect(price).toHaveAttribute('step', '0.5');
        await expect(price).toHaveValue(/^\d+\.\d$/);

        const drawn = Number(await price.inputValue());
        await price.focus();
        await page.keyboard.press('ArrowUp');
        await expect(price).toHaveValue((drawn + 0.5).toFixed(1));

        await price.fill('203.3');
        await page.keyboard.press('Tab');
        await expect(price).toHaveValue('203.3');
        await price.focus();
        await page.keyboard.press('ArrowDown');
        await expect(price).toHaveValue('202.8');
        await expect(panel.locator('input:invalid')).toHaveCount(0);

        // The date and the number input are the same height, so a row of them lines up.
        const [dateBox, priceBox] = [await date.boundingBox(), await price.boundingBox()];
        expect(dateBox!.height).toBe(priceBox!.height);

        await expect(panel).toHaveScreenshot('coordinates-tick-size.png');

        // Only a clipped number has a tooltip, the whole value: fifteen digits clearly overflow the input.
        const long = '123456789012345';
        await expect(date).not.toHaveAttribute('title');
        await expect(price).not.toHaveAttribute('title');
        await price.fill(long);
        await price.hover();
        await expect(price).toHaveAttribute('title', long);
        await page.mouse.move(0, 0);
        await expect(price).not.toHaveAttribute('title');
        await price.hover();
        await expect(price).toHaveAttribute('title', long);
        await price.fill('1');
        await expect(price).not.toHaveAttribute('title');
    });

    test('coordinates: an axis given as a position shows its percentage and pixels under its label', async ({
        page,
    }) => {
        await gotoExample(page, toExamplePageUrl('annotations-e2e', 'position-coordinates', 'vanilla').url);
        await page.getByRole('list', { name: 'Annotations' }).getByRole('button').focus();
        await page.keyboard.press('Enter');
        await page
            .getByRole('dialog', { name: 'Annotation Options' })
            .getByRole('button', { name: 'Settings' })
            .click();
        await page.getByRole('tab', { name: 'Coordinates' }).click();
        const panel = page.getByRole('tabpanel', { name: 'Coordinates' });
        const startY = panel.getByRole('group', { name: 'Start: Y' });
        const endX = panel.getByRole('group', { name: 'End: X' });

        await expect(startY.getByLabel('Start: Y position %')).toHaveValue('25');
        await expect(startY.getByLabel('Start: Y position px')).toHaveValue('10');
        await expect(endX.getByLabel('End: X position %')).toHaveValue('75');
        await expect(endX.getByLabel('End: X position px')).toHaveValue('-10');
        await expect(panel.getByLabel('Start: X', { exact: true })).toHaveValue('25');
        await expect(panel.getByLabel('End: Y', { exact: true })).toHaveValue('75');

        await expect(panel).toHaveScreenshot('coordinates-position.png');
    });

    test.describe('right-to-left', () => {
        const { url: rtlUrl } = toExamplePageUrl('rtl-e2e', 'rtl-financial-chart', 'vanilla');

        test('tabs: the arrow keys follow the reading direction', async ({ page }) => {
            await openTrendLineSettings(page, rtlUrl);
            const lineTab = page.getByRole('tab', { name: 'Line' });
            const textTab = page.getByRole('tab', { name: 'Text' });
            await expect(lineTab).toBeFocused();

            await page.keyboard.press('ArrowLeft');
            await expect(textTab).toBeFocused();
            await page.keyboard.press('ArrowRight');
            await expect(lineTab).toBeFocused();
            await page.keyboard.press('ArrowRight');
            await expect(lineTab).toBeFocused();
        });

        test('radio group: the arrow keys follow the reading direction', async ({ page }) => {
            await openTrendLineSettings(page, rtlUrl);
            const solid = page.getByRole('radio', { name: 'Solid' });
            const longDashed = page.getByRole('radio', { name: 'Long-dashed' });

            await solid.focus();
            await page.keyboard.press('ArrowLeft');
            await expect(longDashed).toBeFocused();
            await page.keyboard.press('ArrowRight');
            await expect(solid).toBeFocused();
        });
    });
});
