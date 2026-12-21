import type { Page } from '@playwright/test';

import { expect, test } from './fixture';
import { expectChartScreenshot } from './scene-capture';
import {
    SELECTORS,
    canvasToPageTransformer,
    gotoExample,
    locateCanvas,
    repeat,
    setupIntrinsicAssertions,
    toExamplePageUrl,
} from './util';

/** Picks a colour from the open colour picker by clicking part-way along its hue slider. */
async function pickHue(page: Page) {
    await page.locator('.ag-charts-color-picker__hue-input').click({ position: { x: 30, y: 5 } });
}

test.describe('toolbar', () => {
    setupIntrinsicAssertions(test);

    const { url } = toExamplePageUrl('financial-charts-e2e', 'toolbar', 'vanilla');

    test('line', async ({ page }) => {
        await gotoExample(page, url);

        const { bbox } = await locateCanvas(page);

        await page.getByTitle('Trend Lines').click();
        await expectChartScreenshot(page, page, 'line-1-popover.png', { animations: 'disabled' });

        await page.getByText('Trend Line').click();
        await expectChartScreenshot(page, page, 'line-2-button-active.png', { animations: 'disabled' });

        await page.hover(SELECTORS.canvasProxy, { position: { x: 100, y: 100 } });
        await page.click(SELECTORS.canvasProxy, { position: { x: 100, y: 100 } });
        await page.hover(SELECTORS.canvasProxy, { position: { x: 200, y: 200 } });
        await expectChartScreenshot(page, page, 'line-3-drawing.png', { animations: 'disabled' });

        await page.click(SELECTORS.canvasProxy, { position: { x: 200, y: 200 } });
        await expectChartScreenshot(page, page, 'line-4-complete.png', { animations: 'disabled' });

        // Click like a human, on the page, not a very specific DOM element.
        await page.mouse.click(bbox.x + 300, bbox.y + 300);

        await page.keyboard.press('ControlOrMeta+z');
        await expectChartScreenshot(page, page, 'line-5-undo.png', { animations: 'disabled' });

        await page.keyboard.press('ControlOrMeta+y');
        await expectChartScreenshot(page, page, 'line-6-redo.png', { animations: 'disabled' });

        // Click like a human, on the page, not a very specific DOM element.
        await page.mouse.click(bbox.x + 150, bbox.y + 150);

        await page.keyboard.press('ControlOrMeta+c');
        await expectChartScreenshot(page, page, 'line-7-copy.png', { animations: 'disabled' });

        await page.keyboard.press('ControlOrMeta+v');
        await expectChartScreenshot(page, page, 'line-8-paste.png', { animations: 'disabled' });
    });

    test('second press of an options toolbar button closes its overlay', async ({ page }) => {
        await gotoExample(page, url);

        await page.getByTitle('Trend Lines').click();
        await page.getByText('Trend Line').click();
        await page.hover(SELECTORS.canvasProxy, { position: { x: 100, y: 100 } });
        await page.click(SELECTORS.canvasProxy, { position: { x: 100, y: 100 } });
        await page.hover(SELECTORS.canvasProxy, { position: { x: 200, y: 200 } });
        await page.click(SELECTORS.canvasProxy, { position: { x: 200, y: 200 } });

        await page.getByTitle('Line Stroke Width').click();
        await expect(page.locator('.ag-charts-menu__label').first()).toBeVisible();
        await page.getByTitle('Line Stroke Width').click();
        await expect(page.locator('.ag-charts-menu__label')).toHaveCount(0);

        await page.getByTitle('Line Color').click();
        await expect(page.locator('.ag-charts-color-picker')).toBeVisible();
        await page.getByTitle('Line Color').click();
        await expect(page.locator('.ag-charts-color-picker')).toHaveCount(0);
    });

    test('text', async ({ page }) => {
        await gotoExample(page, url);

        await page.getByTitle('Text Annotations').click();
        await expectChartScreenshot(page, page, 'text-1-popover.png', { animations: 'disabled' });

        await page.getByText('Text', { exact: true }).hover();
        await expectChartScreenshot(page, page, 'text-2-button-hover.png', { animations: 'disabled' });

        await page.getByText('Text', { exact: true }).click();
        await expectChartScreenshot(page, page, 'text-3-button-active.png', { animations: 'disabled' });

        await page.hover(SELECTORS.canvasProxy, { position: { x: 200, y: 200 } });
        await page.click(SELECTORS.canvasProxy, { position: { x: 200, y: 200 } });
        await expectChartScreenshot(page, page, 'text-4-start.png', { animations: 'disabled' });

        await page.keyboard.type('@Hello, world!?');
        await page.keyboard.down('Backspace');
        await page.keyboard.down('Home');
        await page.keyboard.down('Delete');
        await expectChartScreenshot(page, page, 'text-5-input.png', { animations: 'disabled' });

        await page.keyboard.down('Enter');
        await expectChartScreenshot(page, page, 'text-6-save.png', { animations: 'disabled' });

        // Select text annotation
        await page.hover(SELECTORS.canvasProxy, { position: { x: 210, y: 190 } });
        await page.click(SELECTORS.canvasProxy, { position: { x: 210, y: 190 } });

        await page.click(SELECTORS.canvasProxy, { position: { x: 210, y: 190 } });
        await page.keyboard.type(' Editing!');
        await expectChartScreenshot(page, page, 'text-7-editing.png', { animations: 'disabled' });

        await page.keyboard.down('Enter');

        // Select text annotation
        await page.hover(SELECTORS.canvasProxy, { position: { x: 210, y: 190 } });
        await page.click(SELECTORS.canvasProxy, { position: { x: 210, y: 190 } });

        await page.getByTitle('Text Size').click();
        await expectChartScreenshot(page, page, 'text-8-font-size-popover.png', { animations: 'disabled' });

        await page.locator('.ag-charts-menu__label', { hasText: '46' }).click();
        await expectChartScreenshot(page, page, 'text-9-change-font-size.png', { animations: 'disabled' });

        await page.getByTitle('Delete').click();
        await expectChartScreenshot(page, page, 'text-10-deleted.png', { animations: 'disabled' });
    });

    test('callout', async ({ page }) => {
        await gotoExample(page, url);

        await page.getByTitle('Text Annotations').click();
        await page.getByText('Callout').click();

        await page.hover(SELECTORS.canvasProxy, { position: { x: 200, y: 200 } });
        await page.click(SELECTORS.canvasProxy, { position: { x: 200, y: 200 } });
        await expectChartScreenshot(page, page, 'callout-1-start.png', { animations: 'disabled' });

        await page.hover(SELECTORS.canvasProxy, { position: { x: 250, y: 150 } });
        await page.click(SELECTORS.canvasProxy, { position: { x: 250, y: 150 } });
        await expectChartScreenshot(page, page, 'callout-2-end.png', { animations: 'disabled' });

        await page.keyboard.type('Hello, world!');
        await expectChartScreenshot(page, page, 'callout-3-input.png', { animations: 'disabled' });

        await page.keyboard.down('Enter');
        await expectChartScreenshot(page, page, 'callout-4-save.png', { animations: 'disabled' });

        await page.hover(SELECTORS.canvasProxy, { position: { x: 270, y: 140 } });
        await page.click(SELECTORS.canvasProxy, { position: { x: 270, y: 140 } });
        await page.getByTitle('Fill Color').click();
        await expectChartScreenshot(page, page, 'callout-5-fill-color-popover.png', { animations: 'disabled' });

        await pickHue(page);
        await page.hover(SELECTORS.canvasProxy, { position: { x: 100, y: 100 } });
        await page.click(SELECTORS.canvasProxy, { position: { x: 100, y: 100 } });
        await expectChartScreenshot(page, page, 'callout-6-change-fill-color.png', { animations: 'disabled' });
    });

    test('parallel channel', async ({ page }) => {
        await gotoExample(page, url);

        await page.getByTitle('Trend Lines').click();
        await page.getByText('Parallel Channel').click();

        await page.hover(SELECTORS.canvasProxy, { position: { x: 100, y: 200 } });
        await page.click(SELECTORS.canvasProxy, { position: { x: 100, y: 200 } });
        await page.hover(SELECTORS.canvasProxy, { position: { x: 300, y: 150 } });
        await page.click(SELECTORS.canvasProxy, { position: { x: 300, y: 150 } });
        await page.hover(SELECTORS.canvasProxy, { position: { x: 300, y: 230 } });
        await expectChartScreenshot(page, page, 'parallel-channel-1-sizing.png', { animations: 'disabled' });

        await page.click(SELECTORS.canvasProxy, { position: { x: 300, y: 230 } });
        await expectChartScreenshot(page, page, 'parallel-channel-2-complete.png', { animations: 'disabled' });

        await page.getByTitle('Settings').click();
        await expectChartScreenshot(page, page, 'parallel-channel-3-settings.png', { animations: 'disabled' });
    });

    test('fibonacci retracement', async ({ page }) => {
        await gotoExample(page, url);

        await page.getByTitle('Fibonacci').click();
        await page.getByText('Fib Retracement').click();

        await page.hover(SELECTORS.canvasProxy, { position: { x: 100, y: 250 } });
        await page.click(SELECTORS.canvasProxy, { position: { x: 100, y: 250 } });
        await page.hover(SELECTORS.canvasProxy, { position: { x: 350, y: 100 } });
        await expectChartScreenshot(page, page, 'fibonacci-1-drawing.png', { animations: 'disabled' });

        await page.click(SELECTORS.canvasProxy, { position: { x: 350, y: 100 } });
        await expectChartScreenshot(page, page, 'fibonacci-2-complete.png', { animations: 'disabled' });

        await page.getByTitle('Line Color').click();
        await pickHue(page);
        await page.hover(SELECTORS.canvasProxy, { position: { x: 500, y: 350 } });
        await page.click(SELECTORS.canvasProxy, { position: { x: 500, y: 350 } });
        await expectChartScreenshot(page, page, 'fibonacci-3-change-line-color.png', { animations: 'disabled' });
    });

    test('measurer', async ({ page }) => {
        await gotoExample(page, url);

        await page.getByTitle('Measurers').click();
        await page.getByText('Date and Price').click();

        await page.hover(SELECTORS.canvasProxy, { position: { x: 150, y: 250 } });
        await page.click(SELECTORS.canvasProxy, { position: { x: 150, y: 250 } });
        await page.hover(SELECTORS.canvasProxy, { position: { x: 350, y: 120 } });
        await expectChartScreenshot(page, page, 'measurer-1-drawing.png', { animations: 'disabled' });

        await page.click(SELECTORS.canvasProxy, { position: { x: 350, y: 120 } });
        await expectChartScreenshot(page, page, 'measurer-2-complete.png', { animations: 'disabled' });

        await page.hover(SELECTORS.canvasProxy, { position: { x: 500, y: 350 } });
        await page.click(SELECTORS.canvasProxy, { position: { x: 500, y: 350 } });
        await page.hover(SELECTORS.canvasProxy, { position: { x: 250, y: 185 } });
        await page.click(SELECTORS.canvasProxy, { position: { x: 250, y: 185 } });
        await page.getByTitle('Delete').click();
        await expectChartScreenshot(page, page, 'text-10-deleted.png', { animations: 'disabled' });
    });

    test('magnet switch shows its state with its icon', async ({ page }) => {
        await gotoExample(page, url);
        const { bbox } = await locateCanvas(page);
        const magnet = page.getByTitle('Magnet');

        await expect(magnet).toHaveAttribute('aria-checked', 'false');
        await expect(magnet).toHaveScreenshot('magnet-1-off.png');

        await magnet.click();
        // Away from the button, so that neither screenshot shows its hover state.
        await page.mouse.move(bbox.x + 300, bbox.y + 300);
        await expect(magnet).toHaveAttribute('aria-checked', 'true');
        await expect(magnet).toHaveScreenshot('magnet-2-on.png');

        await magnet.click();
        await page.mouse.move(bbox.x + 300, bbox.y + 300);
        await expect(magnet).toHaveAttribute('aria-checked', 'false');
        await expect(magnet).toHaveScreenshot('magnet-1-off.png');
    });

    test('AG-13008 delete annotation', async ({ page }) => {
        await gotoExample(page, url);
        const point = await canvasToPageTransformer(page);
        const hover = point(200, 200);
        const leave = point(300, 400);

        // Test 1. Check that the Delete & Backspace keys work:
        await page.getByTitle('Text Annotations').click();
        await page.getByText('Comment').click();
        await page.mouse.move(hover.x, hover.y);
        await page.mouse.click(hover.x, hover.y, { button: 'left' });
        await page.keyboard.type('this sentence is missing a word');
        await page.keyboard.press('Backspace');
        await page.keyboard.press('Backspace');
        await page.keyboard.press('Backspace');
        await page.keyboard.press('Backspace');
        await page.keyboard.press('Backspace');
        await page.keyboard.press('Home');
        await page.keyboard.press('Delete');
        await expectChartScreenshot(page, page, 'delete-erased-text.png', { animations: 'disabled' });

        // Test 2. Check that Backspace key deletes the annotation when in idle state:
        // (Click away from the annotation, then reclick it to go into idle state)
        await page.mouse.click(leave.x, leave.y, { button: 'left' });
        await page.mouse.click(hover.x, hover.y, { button: 'left' });
        await page.keyboard.press('Backspace');
        await expectChartScreenshot(page, page, 'delete-annotation-removed.png', { animations: 'disabled' });

        // Test 3. Check that the Delete button works in text-editing state:
        await page.getByTitle('Text Annotations').click();
        await page.getByText('Comment').click();
        await page.mouse.click(hover.x, hover.y, { button: 'left' });
        await page.getByTitle('Delete').click();
        await expectChartScreenshot(page, page, 'delete-annotation-removed-no-crosshair.png', {
            animations: 'disabled',
        });

        // Test 4. Check that the Delete button works in idle state:
        // (Click away from the annotation, then reclick it to go into idle state)
        await page.getByTitle('Text Annotations').click();
        await page.getByText('Comment').click();
        await page.mouse.click(hover.x, hover.y, { button: 'left' });
        await page.keyboard.type('Delete this temporary annotation');
        await page.mouse.click(leave.x, leave.y, { button: 'left' });
        await page.mouse.click(hover.x, hover.y, { button: 'left' });
        await page.getByTitle('Delete').click();
        await expectChartScreenshot(page, page, 'delete-annotation-removed-no-crosshair.png', {
            animations: 'disabled',
        });
    });

    test('AG-12695 annotationOptions ignore hovers when dragging annotation', async ({ page }) => {
        await gotoExample(page, url);

        const [initX, initY] = [400, 300];
        await page.getByTitle('Trend Lines').click();
        await page.getByText('Horizontal Line').click();
        await page.mouse.move(initX, initY);
        await page.mouse.click(initY, initY, { button: 'left' });

        // AG-13108 annotation dragging is broken unless the mouse moves after creating an annotation.
        await page.mouse.move(0, 0);
        await page.mouse.move(initX, initY);

        const bbox = await page.getByTitle('Settings').boundingBox();
        const [dragX, dragY] = [bbox.x + bbox.width / 2, bbox.y + bbox.height / 2];
        await page.mouse.down({ button: 'left' });
        await page.mouse.move(dragX, dragY, { steps: 10 });
        await expectChartScreenshot(page, page, 'settings-button-ignored-hover-event.png', { animations: 'disabled' });
    });

    test('AG-16815 chart responds to arrow keys after axis-button click and mouseleave', async ({ page }) => {
        await gotoExample(page, url);

        await page.mouse.click(714, 154, { button: 'left' });
        await expectChartScreenshot(page, page, 'AG-16815-new-horizontal-line-annotation.png', {
            animations: 'disabled',
        });

        await page.mouse.move(393, 128);
        await expectChartScreenshot(page, page, 'AG-16815-line-dash-button-hovered.png', { animations: 'disabled' });

        await repeat(12, async () => await page.keyboard.press('ArrowDown'));
        await expectChartScreenshot(page, page, 'AG-16815-horizontal-line-moved-down.png', { animations: 'disabled' });
    });

    test('AG-17497 colour picker tracks taller than the thumb do not overlap', async ({ page }) => {
        await gotoExample(page, url);

        await page.getByTitle('Fibonacci').click();
        await page.getByText('Fib Retracement').click();
        await page.hover(SELECTORS.canvasProxy, { position: { x: 100, y: 250 } });
        await page.click(SELECTORS.canvasProxy, { position: { x: 100, y: 250 } });
        await page.hover(SELECTORS.canvasProxy, { position: { x: 350, y: 100 } });
        await page.click(SELECTORS.canvasProxy, { position: { x: 350, y: 100 } });
        await page.getByTitle('Line Color').click();

        // Equivalent to `colorPickerThumbSize: 12` and `colorPickerTrackSize: 40` in the theme params.
        const picker = page.locator('.ag-charts-color-picker');
        await picker.evaluate((el: HTMLElement) => {
            el.style.setProperty('--ag-charts-color-picker-thumb-size', '12px');
            el.style.setProperty('--ag-charts-color-picker-track-size', '40px');
        });

        await expectChartScreenshot(page, page, 'AG-17497-colour-picker-tall-tracks.png', { animations: 'disabled' });
    });

    test('colour picker keeps the colour text as typed while its input has focus', async ({ page }) => {
        await gotoExample(page, url);

        await page.getByTitle('Fibonacci').click();
        await page.getByText('Fib Retracement').click();
        await page.hover(SELECTORS.canvasProxy, { position: { x: 100, y: 250 } });
        await page.click(SELECTORS.canvasProxy, { position: { x: 100, y: 250 } });
        await page.hover(SELECTORS.canvasProxy, { position: { x: 350, y: 100 } });
        await page.click(SELECTORS.canvasProxy, { position: { x: 350, y: 100 } });
        await page.getByTitle('Line Color').click();

        // Each valid prefix (`#00f`) updates the colour; rewriting the input then would mangle the rest of the text.
        const colorInput = page.locator('.ag-charts-color-picker__color-input');
        await colorInput.fill('');
        await colorInput.pressSequentially('#00ff00');
        await expect(colorInput).toHaveValue('#00ff00');
    });
});
