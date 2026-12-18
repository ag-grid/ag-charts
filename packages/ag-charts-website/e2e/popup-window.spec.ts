import type { Page } from '@playwright/test';

import { expect, test } from './fixture';
import { SELECTORS, gotoExample, setupIntrinsicAssertions, toExamplePageUrl, waitForChartUpdate } from './util';

/** Clicks the pie at an offset from its centre. */
async function clickPie(page: Page, offset: { x: number; y: number }) {
    const seriesArea = await page.locator(SELECTORS.seriesArea).boundingBox();
    expect(seriesArea).not.toBeNull();
    const { x, y, width, height } = seriesArea!;
    await page.mouse.click(x + width / 2 + offset.x, y + height / 2 + offset.y);
}

// Bitcoin is the first and largest slice, starting at 12 o'clock; NVIDIA follows it, straight below the centre.
const BITCOIN = { x: 20, y: -60 };
const NVIDIA = { x: 0, y: 60 };

/** Clicks the price-history chart. The popup is not covered by the fixture's stability waits, so wait here. */
async function clickChart(popup: Page) {
    const position = { x: 300, y: 250 };
    await popup.hover(SELECTORS.canvasProxy, { position });
    await popup.click(SELECTORS.canvasProxy, { position });
    await waitForChartUpdate(popup.locator(SELECTORS.wrapper));
}

// The window's chart is created by the opener's AG Charts, so it lives in another document than the library's.
test.describe('price history in a popup window', () => {
    setupIntrinsicAssertions(test);

    const { url } = toExamplePageUrl('popup-window-e2e', 'asset-history-popup', 'vanilla');
    let popup: Page;

    test.beforeEach(async ({ page }) => {
        await gotoExample(page, url);
        const popupOpened = page.waitForEvent('popup');
        await clickPie(page, BITCOIN);
        popup = await popupOpened;
        await waitForChartUpdate(popup.locator(SELECTORS.wrapper));
    });

    test('opens the history of the clicked asset', async ({ page }) => {
        await expect(popup).toHaveTitle('Bitcoin price history');
        await expect(page.getByRole('status')).toHaveText('Opened the price history of Bitcoin in a new window.');
    });

    test('shows another asset in the window that is already open', async ({ page, context }) => {
        await clickPie(page, NVIDIA);
        await expect(popup).toHaveTitle('NVIDIA price history');
        await expect(page.getByRole('status')).toHaveText('Showing the price history of NVIDIA in the open window.');
        expect(context.pages()).toEqual([page, popup]);
    });

    test('text annotations accept typed text', async () => {
        await popup.getByRole('button', { name: 'Text Annotations' }).click();
        await popup.getByText('Text', { exact: true }).click();
        await clickChart(popup);

        await popup.keyboard.type('Halving');
        await expect(popup.locator('.ag-charts-text-input__textarea')).toHaveText('Halving');
        await popup.keyboard.press('Enter');

        await expect(popup.getByRole('button', { name: 'Clear All' })).toBeEnabled();
    });

    test('the colour picker of a line annotation takes the focus, and a typed colour moves its hue slider', async () => {
        await popup.getByRole('button', { name: 'Trend Lines' }).click();
        await popup.getByText('Horizontal Line').click();
        await clickChart(popup);
        await popup.getByRole('button', { name: 'Line Color' }).click();

        await expect(popup.getByRole('slider', { name: 'Palette' })).toBeFocused();
        await popup.getByRole('textbox', { name: 'Color' }).fill('#0000ff');
        await expect(popup.getByRole('slider', { name: 'Hue' })).toHaveValue('240');
    });

    test('the context menu opens with the focus on its first item, and Escape closes it', async () => {
        await popup.click(SELECTORS.canvasProxy, { position: { x: 300, y: 250 }, button: 'right' });
        const menu = popup.getByRole('menu');
        await expect(menu.getByRole('menuitem').first()).toBeFocused();

        await popup.keyboard.press('Escape');
        await expect(menu).toBeHidden();
    });
});
