import type { Locator, Page } from '@playwright/test';

import { getChartState, setChartState } from './agE2E';
import { expect, test } from './fixture';
import { expectChartScreenshot } from './scene-capture';
import { SELECTORS, gotoExample, setupIntrinsicAssertions, toExamplePageUrl, waitForChartUpdate } from './util';

// The series widget swaps between two elements; only the one currently exposed to assistive technology takes focus.
const SWAPCHAIN = '.ag-charts-swapchain[aria-hidden="false"]';

// The fixture's axes both span 0 to 100.
const LINE_ANNOTATIONS = [
    { type: 'horizontal-line', value: 30 },
    { type: 'horizontal-line', value: 60 },
];

// A pointer cannot select the middle line, but the keyboard lists it.
const READ_ONLY_BETWEEN_LINES = [
    { type: 'horizontal-line', value: 30 },
    { type: 'horizontal-line', value: 60, readOnly: true },
    { type: 'horizontal-line', value: 90 },
];

function annotationItems(page: Page): Locator {
    return page.getByRole('list', { name: 'Annotations' }).getByRole('button');
}

function optionsToolbar(page: Page): Locator {
    return page.getByRole('dialog', { name: 'Annotation Options' });
}

function moveButton(page: Page): Locator {
    return optionsToolbar(page).getByRole('button', { name: 'Move Annotation' });
}

async function getHorizontalLineValues(page: Page): Promise<number[]> {
    const annotations = (await getChartState(page)).annotations ?? [];
    return annotations.map((annotation) => (annotation as { value: number }).value);
}

/** Tabs from the series area to the annotations, as a keyboard user would. */
async function tabToAnnotations(page: Page) {
    await page.locator(SWAPCHAIN).focus();
    await page.keyboard.press('Tab');
}

async function setAnnotations(page: Page, annotations: object[]) {
    const state = await getChartState(page);
    await setChartState(page, { ...state, annotations: annotations as typeof state.annotations });
}

async function updateChart(page: Page, options: object) {
    await page.evaluate((delta) => (window as any).agE2E.chart.updateDelta(delta), options);
    await waitForChartUpdate(page.locator('.ag-charts-wrapper'));
}

/** Clicks the middle of the series area at a height given as a fraction of it, from the top. */
async function clickSeriesArea(page: Page, fromTop: number) {
    const seriesArea = await page.locator('.ag-charts-series-area').boundingBox();
    await page.mouse.click(seriesArea!.x + seriesArea!.width / 2, seriesArea!.y + seriesArea!.height * fromTop);
}

/** Where a data point of the fixture is on the page, as both axes span 0 to 100. */
async function toPagePoint(page: Page, { x, y }: { x: number; y: number }) {
    const seriesArea = (await page.locator('.ag-charts-series-area').boundingBox())!;
    return {
        x: seriesArea.x + (seriesArea.width * x) / 100,
        y: seriesArea.y + seriesArea.height * (1 - y / 100),
    };
}

type PageRect = { x: number; y: number; width: number; height: number };

/** The chart canvas's pixels under a rectangle of the page. */
async function canvasPixels(page: Page, rect: PageRect): Promise<number[]> {
    await waitForChartUpdate(page.locator('.ag-charts-wrapper'));
    return page.evaluate(({ x, y, width, height }) => {
        const canvas = document.querySelector<HTMLCanvasElement>('#myChart canvas')!;
        const bounds = canvas.getBoundingClientRect();
        const scale = canvas.width / bounds.width;
        const image = canvas
            .getContext('2d')!
            .getImageData((x - bounds.x) * scale, (y - bounds.y) * scale, width * scale, height * scale);
        return Array.from(image.data);
    }, rect);
}

/** How many of the canvas's pixel channels under `rect` differ from `before`. */
async function countChangedPixels(page: Page, rect: PageRect, before: number[]): Promise<number> {
    const after = await canvasPixels(page, rect);
    return after.filter((value, i) => value !== before[i]).length;
}

/** The size of an annotation's focus box, and its clockwise rotation in radians. */
async function readFocusBox(item: Locator) {
    return item.evaluate((el) => {
        // The list item that wraps the button carries its bounds and rotation.
        const { a, b } = new DOMMatrix(getComputedStyle(el.parentElement!).transform);
        return { angle: Math.atan2(b, a), width: el.offsetWidth, height: el.offsetHeight };
    });
}

/** The clockwise angle in radians of the line between two points of the page. */
function angleOnPage(from: { x: number; y: number }, to: { x: number; y: number }) {
    return Math.atan2(to.y - from.y, to.x - from.x);
}

/** The mouse cursor over the chart once the pointer has moved to a point of the page and the chart has updated. */
async function hoverAndReadCursor(page: Page, { x, y }: { x: number; y: number }) {
    await page.mouse.move(x, y);
    const wrapper = page.locator('.ag-charts-wrapper');
    await waitForChartUpdate(wrapper);
    return wrapper.evaluate((el) => getComputedStyle(el).cursor);
}

function chartArea(page: Page): Locator {
    return page.locator(SELECTORS.canvasCenter);
}

async function openOptionsFromKeyboard(page: Page) {
    await tabToAnnotations(page);
    await page.keyboard.press('Enter');
    await expect(optionsToolbar(page)).toBeVisible();
}

async function clickFirstLine(page: Page) {
    // The first line is at 30 on a 0 to 100 y axis.
    await clickSeriesArea(page, 0.7);
    await expect(optionsToolbar(page)).toBeVisible();
}

async function getBackground(locator: Locator) {
    return locator.evaluate((el) => getComputedStyle(el).backgroundColor);
}

function deleteButton(page: Page): Locator {
    return optionsToolbar(page).getByRole('button', { name: 'Delete' });
}

/**
 * Moves the first annotation up in one move ended with Enter, as `setState()` leaves nothing in the history to undo
 * back to, then up three times in a second move, ending it with Enter if asked. Returns the value after each move.
 */
async function moveTwice(page: Page, { endSecond }: { endSecond: boolean }) {
    await startMove(page);
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Enter');
    const [first] = await getHorizontalLineValues(page);

    await page.keyboard.press('Enter');
    for (let i = 0; i < 3; i++) {
        await page.keyboard.press('ArrowUp');
    }
    if (endSecond) await page.keyboard.press('Enter');
    const [second] = await getHorizontalLineValues(page);
    expect(second).toBeGreaterThan(first);
    return { first, second };
}

/** Moves the focus to the read-only line of `READ_ONLY_BETWEEN_LINES` with the arrow keys. */
async function focusReadOnlyLine(page: Page) {
    await tabToAnnotations(page);
    await page.keyboard.press('ArrowDown');
    await expect(annotationItems(page).nth(1)).toBeFocused();
}

/** Starts the Move Annotation flow on the first annotation, leaving the focus on the annotation's mover. */
async function startMove(page: Page) {
    await openOptionsFromKeyboard(page);
    await moveButton(page).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator(':focus')).toHaveAccessibleName('Moving annotation');
}

test.describe('annotations keyboard navigation', () => {
    setupIntrinsicAssertions(test);

    const { url } = toExamplePageUrl('annotations-e2e', 'keyboard-create', 'vanilla');

    test.beforeEach(async ({ page }) => {
        await gotoExample(page, url);
        const state = await getChartState(page);
        await setChartState(page, { ...state, annotations: LINE_ANNOTATIONS as typeof state.annotations });
    });

    test('Tab moves from the series area to the first annotation, and the arrow keys to the next', async ({ page }) => {
        await tabToAnnotations(page);

        await expect(annotationItems(page).first()).toBeFocused();
        await expect(annotationItems(page).first()).toHaveAccessibleName('30, Horizontal Line annotation');
        await expect(annotationItems(page).first()).toHaveAttribute('aria-haspopup', 'dialog');
        await expect(annotationItems(page).first()).toHaveAttribute('aria-expanded', 'false');

        await page.keyboard.press('ArrowDown');

        await expect(annotationItems(page).nth(1)).toBeFocused();
        await expect(annotationItems(page).nth(1)).toHaveAccessibleName('60, Horizontal Line annotation');
    });

    test('A line annotation is named by its text label before its value', async ({ page }) => {
        const state = await getChartState(page);
        const annotations = [{ type: 'horizontal-line', value: 30, text: { label: 'Resistance' } }];
        await setChartState(page, { ...state, annotations: annotations as typeof state.annotations });

        await tabToAnnotations(page);

        await expect(annotationItems(page).first()).toHaveAccessibleName('Resistance, 30, Horizontal Line annotation');
    });

    test("The chart's accessible name includes both its caption and its annotation count", async ({ page }) => {
        await page.evaluate(() => (window as any).agE2E.chart.updateDelta({ title: { text: 'Prices' } }));

        await expect(page.locator('.ag-charts-canvas-proxy')).toHaveAttribute(
            'aria-label',
            'chart, Prices, 1 series, 2 annotations'
        );
    });

    test('Enter opens the Annotation Options Toolbar, and Escape returns to the annotation', async ({ page }) => {
        await tabToAnnotations(page);

        await page.keyboard.press('Enter');

        await expect(optionsToolbar(page)).toBeVisible();
        await expect(optionsToolbar(page).getByRole('button').first()).toBeFocused();
        await expect(annotationItems(page).first()).toHaveAttribute('aria-expanded', 'true');

        await page.keyboard.press('Escape');

        await expect(optionsToolbar(page)).toHaveCount(0);
        await expect(annotationItems(page).first()).toBeFocused();
        await expect(annotationItems(page).first()).toHaveAttribute('aria-expanded', 'false');
    });

    test('Move Annotation moves the annotation with the arrow keys, and Escape returns to the button', async ({
        page,
    }) => {
        await tabToAnnotations(page);
        await page.keyboard.press('Enter');
        await moveButton(page).focus();

        await page.keyboard.press('Enter');

        await expect(page.locator(':focus')).toHaveAccessibleName('Moving annotation');
        await expect(page.locator(':focus')).toHaveAccessibleDescription(/arrow keys/);

        await page.keyboard.press('ArrowUp');

        const [moved, unmoved] = await getHorizontalLineValues(page);
        expect(moved).toBeGreaterThan(30);
        expect(unmoved).toBe(60);
        // Only what the move changed is announced: the line's new value.
        await expect(page.locator(':focus')).toHaveAccessibleName(/^3\d\.\d+$/);

        await page.keyboard.press('Escape');

        await expect(moveButton(page)).toBeFocused();
    });

    test('Enter ends a move, keeping it, and returns to the Move button, which is pressed until then', async ({
        page,
    }) => {
        await startMove(page);
        await page.keyboard.press('ArrowUp');

        await expect(optionsToolbar(page)).toBeVisible();
        await expect(moveButton(page)).toHaveAttribute('aria-pressed', 'true');
        await expect(moveButton(page)).not.toBeFocused();
        // Polled, as the background fades in.
        await expect
            .poll(async () => (await getBackground(moveButton(page))) === (await getBackground(deleteButton(page))))
            .toBe(false);

        await page.keyboard.press('Enter');

        await expect(moveButton(page)).toBeFocused();
        await expect(moveButton(page)).toHaveAttribute('aria-pressed', 'false');
        expect((await getHorizontalLineValues(page))[0]).toBeGreaterThan(30);
    });

    test('Space ends a move, keeping it, and returns to the Move button, which is pressed until then', async ({
        page,
    }) => {
        await startMove(page);
        await page.keyboard.press('ArrowUp');

        await expect(optionsToolbar(page)).toBeVisible();
        await expect(moveButton(page)).toHaveAttribute('aria-pressed', 'true');
        await expect(moveButton(page)).not.toBeFocused();
        // Polled, as the background fades in.
        await expect
            .poll(async () => (await getBackground(moveButton(page))) === (await getBackground(deleteButton(page))))
            .toBe(false);

        await page.keyboard.press('Space');

        await expect(moveButton(page)).toBeFocused();
        await expect(moveButton(page)).toHaveAttribute('aria-pressed', 'false');
        expect((await getHorizontalLineValues(page))[0]).toBeGreaterThan(30);
    });

    test('Escape ends a move, keeping it, and returns to the Move button, which is pressed until then', async ({
        page,
    }) => {
        await startMove(page);
        await page.keyboard.press('ArrowUp');

        await expect(optionsToolbar(page)).toBeVisible();
        await expect(moveButton(page)).toHaveAttribute('aria-pressed', 'true');
        await expect(moveButton(page)).not.toBeFocused();
        // Polled, as the background fades in.
        await expect
            .poll(async () => (await getBackground(moveButton(page))) === (await getBackground(deleteButton(page))))
            .toBe(false);

        await page.keyboard.press('Escape');

        await expect(moveButton(page)).toBeFocused();
        await expect(moveButton(page)).toHaveAttribute('aria-pressed', 'false');
        expect((await getHorizontalLineValues(page))[0]).toBeGreaterThan(30);
    });

    test('the Annotation Options Toolbar follows a moving annotation', async ({ page }) => {
        await startMove(page);
        const before = (await optionsToolbar(page).boundingBox())!;

        await page.keyboard.press('Shift+ArrowUp');

        await expect.poll(async () => (await optionsToolbar(page).boundingBox())!.y).toBeLessThan(before.y - 2);
    });

    test('Shift+Tab ends a move, keeping it, and returns to the Move button', async ({ page }) => {
        await startMove(page);
        await page.keyboard.press('ArrowUp');

        await page.keyboard.press('Shift+Tab');

        await expect(moveButton(page)).toBeFocused();
        await expect(moveButton(page)).toHaveAttribute('aria-pressed', 'false');
        expect((await getHorizontalLineValues(page))[0]).toBeGreaterThan(30);
    });

    test('clicking Lock in the toolbar ends a move, keeping it, and locks the annotation', async ({ page }) => {
        await startMove(page);
        await page.keyboard.press('ArrowUp');

        await optionsToolbar(page).getByRole('switch', { name: 'Lock' }).click();

        await expect(moveButton(page)).toHaveAttribute('aria-pressed', 'false');
        await expect(page.getByRole('button', { name: 'Moving annotation' })).toHaveCount(0);
        await expect.poll(async () => (await getChartState(page)).annotations?.[0]?.locked).toBe(true);
        expect((await getHorizontalLineValues(page))[0]).toBeGreaterThan(30);
    });

    test('clicking Line Color in the toolbar ends a move, keeping it, and opens the colour picker', async ({
        page,
    }) => {
        await startMove(page);
        await page.keyboard.press('ArrowUp');

        await optionsToolbar(page).getByRole('button', { name: 'Line Color' }).click();

        await expect(moveButton(page)).toHaveAttribute('aria-pressed', 'false');
        await expect(page.getByRole('button', { name: 'Moving annotation' })).toHaveCount(0);
        await expect(optionsToolbar(page).getByRole('button', { name: 'Line Color' })).toHaveAttribute(
            'aria-expanded',
            'true'
        );
        expect((await getHorizontalLineValues(page))[0]).toBeGreaterThan(30);
    });

    test('undo and redo during a move step over the whole move so far, and announce the annotation', async ({
        page,
    }) => {
        const values = await moveTwice(page, { endSecond: false });

        await page.keyboard.press('ControlOrMeta+z');

        expect((await getHorizontalLineValues(page))[0]).toBe(values.first);
        await expect(page.locator(':focus')).toHaveAccessibleName(/^Undo, 3\d\.\d+, Horizontal Line annotation$/);

        await page.keyboard.press('ControlOrMeta+Shift+z');

        expect((await getHorizontalLineValues(page))[0]).toBe(values.second);
        await expect(page.locator(':focus')).toHaveAccessibleName(/^Redo, 3\d\.\d+, Horizontal Line annotation$/);
    });

    test('a move ended with Enter is undone in one step', async ({ page }) => {
        const values = await moveTwice(page, { endSecond: true });

        await page.locator(SWAPCHAIN).focus();
        await page.keyboard.press('ControlOrMeta+z');

        expect((await getHorizontalLineValues(page))[0]).toBe(values.first);
    });

    test('Escape in a toolbar opened by a pointer deselects the annotation and focuses it in the list', async ({
        page,
    }) => {
        // The first line is at 30 on a 0 to 100 y axis.
        await clickSeriesArea(page, 0.7);
        await optionsToolbar(page).getByRole('button').first().focus();

        await page.keyboard.press('Escape');

        await expect(optionsToolbar(page)).toHaveCount(0);
        await expect(annotationItems(page).first()).toBeFocused();
        await expect(annotationItems(page).first()).not.toHaveAttribute('aria-current');
    });

    const toolbarOpeners = [
        { opener: 'the keyboard', open: openOptionsFromKeyboard },
        { opener: 'a pointer', open: clickFirstLine },
    ];
    for (const { opener, open } of toolbarOpeners) {
        for (const name of ['Line Style', 'Line Stroke Width']) {
            test(`The ${name} dropdown of a toolbar opened by ${opener} returns focus to its button`, async ({
                page,
            }) => {
                await open(page);
                const button = optionsToolbar(page).getByRole('button', { name });
                const menu = page.getByRole('menu');
                await button.focus();
                const before = await getChartState(page);

                await page.keyboard.press('Enter');
                await expect(menu).toBeVisible();
                await page.keyboard.press('Escape');

                await expect(menu).toHaveCount(0);
                await expect(button).toBeFocused();

                await page.keyboard.press('Enter');
                // The dropdown opens on its first item, which may be the current value.
                await page.keyboard.press('ArrowDown');
                await page.keyboard.press('ArrowDown');
                await page.keyboard.press('Enter');

                await expect(menu).toHaveCount(0);
                await expect(button).toBeFocused();
                expect((await getChartState(page)).annotations?.[0]).not.toEqual(before.annotations?.[0]);
            });
        }
    }

    test('The Text Size dropdown returns focus to its button after Enter picks a size', async ({ page }) => {
        const state = await getChartState(page);
        const text = { type: 'text', text: 'Hello', x: 50, y: 50 };
        await setChartState(page, { ...state, annotations: [text] as typeof state.annotations });
        await openOptionsFromKeyboard(page);
        const button = optionsToolbar(page).getByRole('button', { name: 'Text Size' });
        await button.focus();

        await page.keyboard.press('Enter');
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('Enter');

        await expect(page.getByRole('menu')).toHaveCount(0);
        await expect(button).toBeFocused();
    });

    test('An update that removes the focused annotation moves the focus to the next one', async ({ page }) => {
        await tabToAnnotations(page);

        const state = await getChartState(page);
        await setChartState(page, { ...state, annotations: [LINE_ANNOTATIONS[1]] as typeof state.annotations });

        await expect(annotationItems(page)).toHaveCount(1);
        await expect(annotationItems(page).first()).toBeFocused();
    });

    test('An update that removes an annotation after the focus left it leaves the focus alone', async ({ page }) => {
        await tabToAnnotations(page);
        await annotationItems(page).first().blur();

        const state = await getChartState(page);
        await setChartState(page, { ...state, annotations: [] });

        await expect(annotationItems(page)).toHaveCount(0);
        expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
    });

    for (const { name, select } of [
        {
            name: 'the keyboard',
            select: async (page: Page) => {
                await tabToAnnotations(page);
                await page.keyboard.press('ArrowDown');
                await page.keyboard.press('Enter');
            },
        },
        // The second line is at 60 on a 0 to 100 y axis.
        { name: 'a pointer', select: (page: Page) => clickSeriesArea(page, 0.4) },
    ]) {
        test(`marks the annotation selected with ${name} as current until it is deselected`, async ({ page }) => {
            await updateChart(page, { annotations: { optionsToolbar: { enabled: false } } });

            await select(page);

            await expect(annotationItems(page).first()).not.toHaveAttribute('aria-current');
            await expect(annotationItems(page).nth(1)).toHaveAttribute('aria-current', 'true');

            await clickSeriesArea(page, 0.1);

            await expect(annotationItems(page).nth(1)).not.toHaveAttribute('aria-current');
        });
    }

    for (const annotation of [
        { type: 'comment', text: 'Note', x: 30, y: 50 },
        { type: 'callout', text: 'Note', start: { x: 20, y: 20 }, end: { x: 30, y: 40 } },
        { type: 'arrow', start: { x: 20, y: 20 }, end: { x: 40, y: 40 } },
    ]) {
        test(`the focus box of a moving ${annotation.type} annotation moves with it at the same size`, async ({
            page,
        }) => {
            await setAnnotations(page, [annotation]);
            await startMove(page);
            const before = (await page.locator(':focus').boundingBox())!;

            for (let i = 0; i < 3; i++) {
                await page.keyboard.press('ArrowUp');
            }

            await expect.poll(async () => (await page.locator(':focus').boundingBox())!.y).toBeLessThan(before.y - 2);
            const after = (await page.locator(':focus').boundingBox())!;
            expect(after.x).toBeCloseTo(before.x, 0);
            expect(after.width).toBeCloseTo(before.width, 0);
            expect(after.height).toBeCloseTo(before.height, 0);
        });
    }

    test('focusing an annotation longer than the viewport outside it pans to its nearest end', async ({ page }) => {
        await updateChart(page, { zoom: { enabled: true } });
        const state = await getChartState(page);
        await setChartState(page, {
            ...state,
            zoom: { ratioX: { start: 0, end: 0.2 } },
            annotations: [
                { type: 'parallel-channel', start: { x: 50, y: 30 }, end: { x: 80, y: 60 }, height: 10 },
            ] as typeof state.annotations,
        });

        await tabToAnnotations(page);

        await expect(annotationItems(page).first()).toBeFocused();
        // The channel spans 0.5 to 0.8 of the x axis, so the viewport pans to show its start.
        await expect.poll(async () => (await getChartState(page)).zoom?.ratioX?.start).toBeCloseTo(0.5, 1);
        const { start = 0, end = 0 } = (await getChartState(page)).zoom?.ratioX ?? {};
        expect(end - start).toBeCloseTo(0.2);
    });

    test('annotations stay invisible under host button styles', async ({ page }) => {
        await page.addStyleTag({ content: 'button { color: rgb(0, 0, 0); text-shadow: 1px 1px rgb(0, 0, 0); }' });

        const style = await annotationItems(page)
            .first()
            .evaluate((el) => {
                const { color, textShadow } = getComputedStyle(el);
                return { color, textShadow };
            });

        expect(style).toEqual({ color: 'rgba(0, 0, 0, 0)', textShadow: 'none' });
    });

    test('Clicking an annotation still selects it without the Move Annotation button', async ({ page }) => {
        await clickFirstLine(page);

        await expect(optionsToolbar(page)).toBeVisible();
        await expect(optionsToolbar(page).getByRole('button', { name: 'Move Annotation' })).toHaveCount(0);

        await page.keyboard.press('ArrowUp');

        expect((await getHorizontalLineValues(page))[0]).toBeGreaterThan(30);
    });

    test.describe('with keyboardOnly buttons', () => {
        // Omits Move Annotation, which a keyboard user must still get.
        const buttons = [
            { icon: 'settings', tooltip: 'toolbarAnnotationsSettings', value: 'settings' },
            {
                type: 'switch',
                icon: 'unlocked',
                tooltip: 'toolbarAnnotationsLock',
                ariaLabel: 'toolbarAnnotationsLock',
                checkedOverrides: { icon: 'locked', tooltip: 'toolbarAnnotationsUnlock' },
                value: 'lock',
                keyboardOnly: true,
            },
            { icon: 'delete', tooltip: 'toolbarAnnotationsDelete', value: 'delete', keyboardOnly: true },
        ];

        test.beforeEach(async ({ page }) => {
            await page.evaluate(
                (optionsButtons) =>
                    (window as any).agE2E.chart.updateDelta({
                        annotations: { optionsToolbar: { buttons: optionsButtons } },
                    }),
                buttons
            );
            const state = await getChartState(page);
            await setChartState(page, { ...state, annotations: LINE_ANNOTATIONS as typeof state.annotations });
        });

        const keyboardOnlyItems = (page: Page) => [
            optionsToolbar(page).getByRole('switch', { name: 'Lock' }),
            optionsToolbar(page).getByRole('button', { name: 'Delete' }),
            optionsToolbar(page).getByRole('button', { name: 'Move Annotation' }),
        ];

        test('opening the toolbar with the keyboard shows them, and Move Annotation', async ({ page }) => {
            await tabToAnnotations(page);
            await page.keyboard.press('Enter');

            await expect(optionsToolbar(page).getByRole('button', { name: 'Settings' })).toBeVisible();
            for (const item of keyboardOnlyItems(page)) {
                await expect(item).toBeVisible();
            }
        });

        test('opening the toolbar with a pointer hides them', async ({ page }) => {
            const seriesArea = await page.locator('.ag-charts-series-area').boundingBox();
            await page.mouse.click(seriesArea!.x + seriesArea!.width / 2, seriesArea!.y + seriesArea!.height * 0.7);

            await expect(optionsToolbar(page).getByRole('button', { name: 'Settings' })).toBeVisible();
            for (const item of keyboardOnlyItems(page)) {
                await expect(item).toHaveCount(0);
            }
        });
    });

    test.describe('with a read-only annotation', () => {
        test.beforeEach(async ({ page }) => {
            await setAnnotations(page, READ_ONLY_BETWEEN_LINES);
        });

        test('the arrow keys reach it as a disabled item, named by its description, and pass on', async ({ page }) => {
            await focusReadOnlyLine(page);

            const item = annotationItems(page).nth(1);
            await expect(item).toHaveAccessibleName('60, Horizontal Line annotation');
            await expect(item).toHaveAccessibleDescription('');
            await expect(item).toHaveAttribute('aria-disabled', 'true');
            await expect(item).not.toHaveAttribute('aria-haspopup');
            await expect(annotationItems(page).first()).toHaveAttribute('aria-disabled', 'false');
            await expectChartScreenshot(page, chartArea(page), 'annotations-keyboard-nav-focused-read-only-line.png');

            await page.keyboard.press('ArrowDown');

            await expect(annotationItems(page).nth(2)).toBeFocused();
            expect(await getHorizontalLineValues(page)).toEqual([30, 60, 90]);
        });

        test("the chart's annotation count matches the list, which includes it", async ({ page }) => {
            await expect(annotationItems(page)).toHaveCount(3);
            await expect(page.locator('.ag-charts-canvas-proxy')).toHaveAttribute(
                'aria-label',
                'chart, 1 series, 3 annotations'
            );
        });

        for (const key of ['Enter', 'Space']) {
            test(`${key} does not open the Annotation Options Toolbar`, async ({ page }) => {
                await focusReadOnlyLine(page);

                await page.keyboard.press(key);

                await expect(optionsToolbar(page)).toHaveCount(0);
                await expect(annotationItems(page).nth(1)).toBeFocused();
                await expect(annotationItems(page).nth(1)).not.toHaveAttribute('aria-current');
            });
        }

        for (const key of ['Delete', 'Backspace']) {
            test(`${key} does not delete it`, async ({ page }) => {
                await focusReadOnlyLine(page);

                await page.keyboard.press(key);

                await expect(annotationItems(page)).toHaveCount(3);
                await expect(annotationItems(page).nth(1)).toBeFocused();
                expect(await getHorizontalLineValues(page)).toEqual([30, 60, 90]);
            });
        }

        test('an update that makes the annotation read-only moves the focus from its toolbar to it', async ({
            page,
        }) => {
            await openOptionsFromKeyboard(page);

            await setAnnotations(page, [{ ...READ_ONLY_BETWEEN_LINES[0], readOnly: true }]);

            await expect(optionsToolbar(page)).toHaveCount(0);
            await expect(annotationItems(page).first()).toBeFocused();
            await expect(annotationItems(page).first()).toHaveAttribute('aria-disabled', 'true');
        });

        test('an update that makes a moving annotation read-only ends the move and focuses it', async ({ page }) => {
            await startMove(page);

            await setAnnotations(page, [{ ...READ_ONLY_BETWEEN_LINES[0], readOnly: true }]);

            await expect(optionsToolbar(page)).toHaveCount(0);
            await expect(annotationItems(page).first()).toBeFocused();
            await expect(annotationItems(page).first()).toHaveAttribute('aria-disabled', 'true');
        });

        test('focusing it outside the viewport pans to it', async ({ page }) => {
            await updateChart(page, { zoom: { enabled: true } });
            const state = await getChartState(page);
            await setChartState(page, {
                ...state,
                zoom: { ratioX: { start: 0, end: 0.2 } },
                annotations: [
                    {
                        type: 'parallel-channel',
                        start: { x: 50, y: 30 },
                        end: { x: 80, y: 60 },
                        height: 10,
                        readOnly: true,
                    },
                ] as typeof state.annotations,
            });

            await tabToAnnotations(page);

            await expect(annotationItems(page).first()).toBeFocused();
            // The channel spans 0.5 to 0.8 of the x axis, so the viewport pans to show its start.
            await expect.poll(async () => (await getChartState(page)).zoom?.ratioX?.start).toBeCloseTo(0.5, 1);
        });
    });
});

test.describe('annotations keyboard focus visuals', () => {
    setupIntrinsicAssertions(test);

    const { url } = toExamplePageUrl('annotations-e2e', 'keyboard-create', 'vanilla');

    // A comment draws nothing more when focused, so moving the focus from it to another annotation shows only what
    // that annotation draws on focus.
    const COMMENT = { type: 'comment', text: 'Start here', x: 5, y: 95 };
    const LINE = { type: 'line', start: { x: 10, y: 20 }, end: { x: 90, y: 60 } };
    const CHANNEL = { type: 'parallel-channel', start: { x: 10, y: 40 }, end: { x: 80, y: 70 }, height: 15 };
    const NOTE = { type: 'note', text: 'Note text', x: 50, y: 70 };

    test.beforeEach(async ({ page }) => {
        await gotoExample(page, url);
    });

    test('a focused diagonal line has a focus box along it', async ({ page }) => {
        await setAnnotations(page, [LINE]);
        const start = await toPagePoint(page, LINE.start);
        const end = await toPagePoint(page, LINE.end);

        await tabToAnnotations(page);

        const item = annotationItems(page).first();
        await expect(item).toBeFocused();
        const focusBox = await readFocusBox(item);
        expect(focusBox.angle).toBeCloseTo(angleOnPage(start, end), 2);
        expect(focusBox.width).toBeCloseTo(Math.hypot(end.x - start.x, end.y - start.y), -1);
        expect(focusBox.height).toBeLessThan(10);
        // The box rotates about its centre, so its bounds on the page stay centred on the line.
        const bounds = (await item.boundingBox())!;
        expect(bounds.x + bounds.width / 2).toBeCloseTo((start.x + end.x) / 2, 0);
        expect(bounds.y + bounds.height / 2).toBeCloseTo((start.y + end.y) / 2, 0);
        await expectChartScreenshot(page, chartArea(page), 'annotations-keyboard-nav-focused-line.png');
    });

    test('a focused parallel channel has a focus box along it', async ({ page }) => {
        await setAnnotations(page, [CHANNEL]);
        const start = await toPagePoint(page, CHANNEL.start);
        const end = await toPagePoint(page, CHANNEL.end);

        await tabToAnnotations(page);

        const item = annotationItems(page).first();
        await expect(item).toBeFocused();
        expect((await readFocusBox(item)).angle).toBeCloseTo(angleOnPage(start, end), 2);
        await expectChartScreenshot(page, chartArea(page), 'annotations-keyboard-nav-focused-channel.png');
    });

    test('a focused channel zoomed in until it is wider than the chart keeps its focus box in the series area', async ({
        page,
    }) => {
        await updateChart(page, { zoom: { enabled: true } });
        await setAnnotations(page, [CHANNEL]);
        await tabToAnnotations(page);
        const item = annotationItems(page).first();
        await expect(item).toBeFocused();

        // Only the channel's top line crosses this view; the line midway between its lines runs below it.
        const state = await getChartState(page);
        await setChartState(page, {
            ...state,
            zoom: { ratioX: { start: 0.4, end: 0.6 }, ratioY: { start: 0.56, end: 0.76 } },
        });

        await expect(item).toBeFocused();
        const seriesArea = (await page.locator('.ag-charts-series-area').boundingBox())!;
        const focusBox = (await item.boundingBox())!;
        expect(focusBox.x).toBeGreaterThanOrEqual(seriesArea.x - 1);
        expect(focusBox.y).toBeGreaterThanOrEqual(seriesArea.y - 1);
        expect(focusBox.x + focusBox.width).toBeLessThanOrEqual(seriesArea.x + seriesArea.width + 1);
        expect(focusBox.y + focusBox.height).toBeLessThanOrEqual(seriesArea.y + seriesArea.height + 1);
        await expectChartScreenshot(page, chartArea(page), 'annotations-keyboard-nav-focused-zoomed-channel.png');
    });

    test('a focused Note shows its text', async ({ page }) => {
        await setAnnotations(page, [COMMENT, NOTE]);
        const icon = await toPagePoint(page, NOTE);
        // The text shows above the icon.
        const text = { x: icon.x - 50, y: icon.y - 70, width: 100, height: 40 };
        await tabToAnnotations(page);
        const before = await canvasPixels(page, text);

        await page.keyboard.press('ArrowDown');

        await expect(annotationItems(page).nth(1)).toBeFocused();
        await expect.poll(() => countChangedPixels(page, text, before)).toBeGreaterThan(100);
        await expectChartScreenshot(page, chartArea(page), 'annotations-keyboard-nav-focused-note.png');
    });

    test('the pointer passes through the text that keyboard focus shows on a Note', async ({ page }) => {
        await setAnnotations(page, [NOTE]);
        const icon = await toPagePoint(page, NOTE);
        const emptyCursor = await hoverAndReadCursor(page, await toPagePoint(page, { x: 50, y: 95 }));
        await tabToAnnotations(page);
        await expect(annotationItems(page).first()).toBeFocused();

        // The text is left-aligned in its box above the icon, clear of it.
        const cursor = await hoverAndReadCursor(page, { x: icon.x - 72, y: icon.y - 47 });

        expect(cursor).toBe(emptyCursor);
        await expect(annotationItems(page).first()).toBeFocused();
    });

    test('the pointer still reaches the text that hovering a Note shows', async ({ page }) => {
        await setAnnotations(page, [NOTE]);
        const icon = await toPagePoint(page, NOTE);
        await hoverAndReadCursor(page, { x: icon.x, y: icon.y - 8 });

        const cursor = await hoverAndReadCursor(page, { x: icon.x - 72, y: icon.y - 47 });

        expect(cursor).toBe('pointer');
    });

    test('a Note shows its text below a large pin marker where it would fit above a default one', async ({ page }) => {
        const note = { ...NOTE, y: 77 };
        const point = await toPagePoint(page, note);
        const above = { x: point.x - 50, y: point.y - 60, width: 100, height: 20 };
        const below = { x: point.x - 50, y: point.y + 25, width: 100, height: 25 };

        await setAnnotations(page, [note]);
        const beforeAbove = await canvasPixels(page, above);
        await hoverAndReadCursor(page, { x: point.x, y: point.y - 8 });
        await expect.poll(() => countChangedPixels(page, above, beforeAbove)).toBeGreaterThan(100);

        await hoverAndReadCursor(page, await toPagePoint(page, { x: 50, y: 95 }));
        await setAnnotations(page, [{ ...note, marker: { shape: 'pin', size: 48, label: { text: 'A' } } }]);
        const beforeBelow = await canvasPixels(page, below);
        // The middle of the pin's head.
        const cursor = await hoverAndReadCursor(page, { x: point.x, y: point.y - 29 });

        expect(cursor).toBe('pointer');
        await expect.poll(() => countChangedPixels(page, below, beforeBelow)).toBeGreaterThan(100);
        await expectChartScreenshot(page, chartArea(page), 'annotations-keyboard-nav-hovered-pin-note.png');
    });

    test('a focused annotation shows its axis shading', async ({ page }) => {
        await setAnnotations(page, [COMMENT, LINE]);
        const seriesArea = (await page.locator('.ag-charts-series-area').boundingBox())!;
        // The y axis is left of the series area, clear of the series' first marker on its edge.
        const yAxis = { x: 0, y: seriesArea.y, width: seriesArea.x - 12, height: seriesArea.height };
        await tabToAnnotations(page);
        const before = await canvasPixels(page, yAxis);

        await page.keyboard.press('ArrowDown');

        await expect(annotationItems(page).nth(1)).toBeFocused();
        await expect.poll(() => countChangedPixels(page, yAxis, before)).toBeGreaterThan(100);
    });
});
