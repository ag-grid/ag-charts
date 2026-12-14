import type { Page } from '@playwright/test';

import { expect, test } from './fixture';
import { expectChartScreenshot } from './scene-capture';
import { SELECTORS, dragCanvas, gotoExample, setupIntrinsicAssertions, toExamplePageUrl } from './util';

const TOOLBAR = '.ag-charts-floating-toolbar';
const DRAG_HANDLE = '.ag-charts-floating-toolbar__drag-handle';

// The trend line runs from (300, 150) to (500, 300) on the canvas, so (400, 225) lies on it.
const LINE_MIDDLE = { x: 400, y: 225 };
const MOVED_MIDDLE = { x: 460, y: 285 };

/** Draws a trend line, which leaves it selected with the options toolbar showing above it. */
async function drawTrendLine(page: Page) {
    await gotoExample(page, toExamplePageUrl('annotations-e2e', 'action-buttons', 'vanilla').url);

    await page.getByTitle('Trend Lines').click();
    await page.getByText('Trend Line').click();
    for (const position of [
        { x: 300, y: 150 },
        { x: 500, y: 300 },
    ]) {
        await page.hover(SELECTORS.canvasProxy, { position });
        await page.click(SELECTORS.canvasProxy, { position });
    }
    await expect(page.locator(TOOLBAR)).toBeVisible();
}

async function toolbarBox(page: Page) {
    return (await page.locator(TOOLBAR).boundingBox())!;
}

/** Steps the history with the keyboard from the series area, as a user does. */
async function step(page: Page, key: 'Control+z' | 'Control+y') {
    await page.keyboard.press(key);
}

test.describe('annotation options toolbar and the history', () => {
    setupIntrinsicAssertions(test);

    test('follows its annotation through undo and redo of a move', async ({ page }) => {
        await drawTrendLine(page);
        const wrapper = page.locator(SELECTORS.wrapper);
        const drawn = await toolbarBox(page);
        await expectChartScreenshot(page, wrapper, 'annotations-toolbar-history-drawn.png');

        await dragCanvas(page, LINE_MIDDLE, MOVED_MIDDLE);
        await expect.poll(() => toolbarBox(page)).not.toEqual(drawn);
        const moved = await toolbarBox(page);
        await expectChartScreenshot(page, wrapper, 'annotations-toolbar-history-moved.png');

        await step(page, 'Control+z');
        await expect.poll(() => toolbarBox(page)).toEqual(drawn);
        await expectChartScreenshot(page, wrapper, 'annotations-toolbar-history-drawn.png');

        await step(page, 'Control+y');
        await expect.poll(() => toolbarBox(page)).toEqual(moved);
        await expectChartScreenshot(page, wrapper, 'annotations-toolbar-history-moved.png');
    });

    test('stays where the user dragged it through undo', async ({ page }) => {
        await drawTrendLine(page);
        const toolbar = page.locator(TOOLBAR);

        await dragCanvas(page, LINE_MIDDLE, MOVED_MIDDLE);
        const handle = (await toolbar.locator(DRAG_HANDLE).boundingBox())!;
        const handleCentre = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 };
        await page.mouse.move(handleCentre.x, handleCentre.y);
        await page.mouse.down();
        await page.mouse.move(handleCentre.x + 40, handleCentre.y - 30, { steps: 4 });
        await page.mouse.up();
        const dragged = await toolbarBox(page);

        await step(page, 'Control+z');
        // The annotation moved back, so give the toolbar time to move (it should not) before comparing.
        await expectChartScreenshot(page, page.locator(SELECTORS.wrapper), 'annotations-toolbar-history-pinned.png');
        expect(await toolbarBox(page)).toEqual(dragged);
    });
});
