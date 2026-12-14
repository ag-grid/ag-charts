import type { Page } from '@playwright/test';

import { getChartState } from './agE2E';
import { expect, test } from './fixture';
import { expectChartScreenshot } from './scene-capture';
import { SELECTORS, dragCanvas, drawTrendLine, gotoExample, setupIntrinsicAssertions, toExamplePageUrl } from './util';

const TOOLBAR = '.ag-charts-floating-toolbar';
const DRAG_HANDLE = '.ag-charts-floating-toolbar__drag-handle';

// The trend line runs from (300, 150) to (500, 300) on the canvas, so (400, 225) lies on it.
const LINE_MIDDLE = { x: 400, y: 225 };
const MOVED_MIDDLE = { x: 460, y: 285 };

async function openExampleWithTrendLine(page: Page) {
    await gotoExample(page, toExamplePageUrl('annotations-e2e', 'action-buttons', 'vanilla').url);
    await drawTrendLine(page);
    await expect(page.locator(TOOLBAR)).toBeVisible();
}

async function toolbarBox(page: Page) {
    return (await page.locator(TOOLBAR).boundingBox())!;
}

async function getAnnotations(page: Page) {
    return (await getChartState(page)).annotations;
}

test.describe('annotation options toolbar and the history', () => {
    setupIntrinsicAssertions(test);

    test('follows its annotation through undo and redo of a move, by pointer and by keyboard', async ({ page }) => {
        await openExampleWithTrendLine(page);
        const wrapper = page.locator(SELECTORS.wrapper);
        const drawn = await toolbarBox(page);
        await expectChartScreenshot(page, wrapper, 'annotations-toolbar-history-drawn.png');

        await dragCanvas(page, LINE_MIDDLE, MOVED_MIDDLE);
        await expect.poll(() => toolbarBox(page)).not.toEqual(drawn);
        const moved = await toolbarBox(page);
        await expectChartScreenshot(page, wrapper, 'annotations-toolbar-history-moved.png');

        await page.keyboard.press('ControlOrMeta+z');
        await expect.poll(() => toolbarBox(page)).toEqual(drawn);
        await expectChartScreenshot(page, wrapper, 'annotations-toolbar-history-drawn.png');

        await page.keyboard.press('ControlOrMeta+y');
        await expect.poll(() => toolbarBox(page)).toEqual(moved);
        await expectChartScreenshot(page, wrapper, 'annotations-toolbar-history-moved.png');

        // An undo during a keyboard move steps back over the move so far, and the toolbar goes with it.
        await page.locator(SELECTORS.swapchain).focus();
        await page.keyboard.press('Tab');
        await page.keyboard.press('Enter');
        const options = page.getByRole('dialog', { name: 'Annotation Options' });
        await expect(options).toBeVisible();
        await options.getByRole('button', { name: 'Move Annotation' }).focus();
        await page.keyboard.press('Enter');
        await expect(page.locator(':focus')).toHaveAccessibleName('Moving annotation');
        const beforeKeyboardMove = await toolbarBox(page);

        for (let i = 0; i < 3; i++) {
            await page.keyboard.press('ArrowDown');
        }
        await expect.poll(() => toolbarBox(page)).not.toEqual(beforeKeyboardMove);

        await page.keyboard.press('ControlOrMeta+z');
        await expect.poll(() => toolbarBox(page)).toEqual(beforeKeyboardMove);
        await expectChartScreenshot(page, wrapper, 'annotations-toolbar-history-keyboard-undone.png');
    });

    test('stays where the user dragged it through undo', async ({ page }) => {
        await openExampleWithTrendLine(page);
        const toolbar = page.locator(TOOLBAR);
        const drawn = await getAnnotations(page);

        await dragCanvas(page, LINE_MIDDLE, MOVED_MIDDLE);
        await expect.poll(() => getAnnotations(page)).not.toEqual(drawn);

        const handle = (await toolbar.locator(DRAG_HANDLE).boundingBox())!;
        const handleCentre = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 };
        await page.mouse.move(handleCentre.x, handleCentre.y);
        await page.mouse.down();
        await page.mouse.move(handleCentre.x + 40, handleCentre.y - 30, { steps: 4 });
        await page.mouse.up();
        const dragged = await toolbarBox(page);

        await page.keyboard.press('ControlOrMeta+z');
        await expect.poll(() => getAnnotations(page)).toEqual(drawn);
        expect(await toolbarBox(page)).toEqual(dragged);
        await expectChartScreenshot(page, page.locator(SELECTORS.wrapper), 'annotations-toolbar-history-pinned.png');
    });
});
