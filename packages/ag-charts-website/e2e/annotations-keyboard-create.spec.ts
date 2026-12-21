import type { Locator, Page } from '@playwright/test';

import { getChartState } from './agE2E';
import { expect, test } from './fixture';
import { expectChartScreenshot } from './scene-capture';
import { SELECTORS, gotoExample, setupIntrinsicAssertions, toExamplePageUrl } from './util';

// The fixture's axes both span 0 to 100, so a data value is a position as a percentage of the series area.
const THIRD = 100 / 3;
const TWO_THIRDS = 200 / 3;
const CENTRE = 50;

const MENU_ROW = '.ag-charts-menu__row';
const TEXT_INPUT = '.ag-charts-text-input__textarea';
const MOVER = '.ag-charts-annotations__mover';
// The series widget swaps between two elements; only the one currently exposed to assistive technology takes focus.
const SWAPCHAIN = '.ag-charts-swapchain[aria-hidden="false"]';

type ToolbarButtonTitle = 'Trend Lines' | 'Text Annotations' | 'Fibonacci' | 'Arrows' | 'Measurers';

interface ToolCase {
    menu: ToolbarButtonTitle;
    item: string;
    type: string;
    /** Numbers expected in the placed annotation's state, by dot-separated path. */
    expected: Record<string, number>;
    /** Text annotations open their text input instead of leaving focus on the chart. */
    opensTextInput: boolean;
    /** A key that moves the placed annotation, and the number that should increase when it does. */
    move?: { key: string; path: string };
}

const TOOLS: ToolCase[] = [
    {
        menu: 'Trend Lines',
        item: 'Trend Line',
        type: 'line',
        expected: { 'start.x': THIRD, 'start.y': THIRD, 'end.x': TWO_THIRDS, 'end.y': TWO_THIRDS },
        opensTextInput: false,
        move: { key: 'ArrowRight', path: 'start.x' },
    },
    {
        menu: 'Trend Lines',
        item: 'Horizontal Line',
        type: 'horizontal-line',
        expected: { value: CENTRE },
        opensTextInput: false,
        move: { key: 'ArrowUp', path: 'value' },
    },
    {
        menu: 'Trend Lines',
        item: 'Vertical Line',
        type: 'vertical-line',
        expected: { value: CENTRE },
        opensTextInput: false,
        move: { key: 'ArrowRight', path: 'value' },
    },
    {
        menu: 'Trend Lines',
        item: 'Parallel Channel',
        type: 'parallel-channel',
        expected: { 'start.x': THIRD, 'start.y': CENTRE, 'end.x': TWO_THIRDS, 'end.y': TWO_THIRDS },
        opensTextInput: false,
        move: { key: 'ArrowRight', path: 'start.x' },
    },
    {
        menu: 'Text Annotations',
        item: 'Text',
        type: 'text',
        expected: { x: CENTRE, y: CENTRE },
        opensTextInput: true,
    },
    {
        menu: 'Text Annotations',
        item: 'Anchored Text',
        type: 'anchored-text',
        expected: { 'x.ratio': 0.5, 'y.ratio': 0.5 },
        opensTextInput: true,
    },
    {
        menu: 'Text Annotations',
        item: 'Callout',
        type: 'callout',
        expected: {},
        opensTextInput: true,
    },
    {
        menu: 'Trend Lines',
        item: 'Disjoint Channel',
        type: 'disjoint-channel',
        expected: {
            'start.x': THIRD,
            'start.y': CENTRE + THIRD / 4,
            'end.x': TWO_THIRDS,
            'end.y': TWO_THIRDS,
            startHeight: THIRD / 2,
            endHeight: THIRD,
        },
        opensTextInput: false,
    },
    {
        menu: 'Fibonacci',
        item: 'Fib Trend Based',
        type: 'fibonacci-retracement-trend-based',
        expected: {
            'start.x': THIRD,
            'start.y': THIRD,
            'end.x': CENTRE,
            'end.y': TWO_THIRDS,
            'endRetracement.x': TWO_THIRDS,
            'endRetracement.y': CENTRE,
        },
        opensTextInput: false,
    },
    {
        menu: 'Arrows',
        item: 'Arrow Up',
        type: 'arrow-up',
        expected: { x: CENTRE, y: CENTRE },
        opensTextInput: false,
    },
    {
        menu: 'Measurers',
        item: 'Price Range',
        type: 'price-range',
        expected: { 'start.y': THIRD, 'end.y': TWO_THIRDS },
        opensTextInput: false,
    },
];

const toolOf = (type: string) => TOOLS.find((tool) => tool.type === type)!;
const TREND_LINE = toolOf('line');
const HORIZONTAL_LINE = toolOf('horizontal-line');
const TEXT = toolOf('text');
const CALLOUT = toolOf('callout');

type AnnotationState = Record<string, unknown>;

async function getAnnotations(page: Page): Promise<AnnotationState[]> {
    return ((await getChartState(page)).annotations ?? []) as AnnotationState[];
}

function numberAt(annotation: AnnotationState, path: string): number {
    const value = path
        .split('.')
        .reduce<unknown>((node, key) => (node as AnnotationState | undefined)?.[key], annotation);
    expect(typeof value, `${path} of ${JSON.stringify(annotation)}`).toBe('number');
    return value as number;
}

function chartArea(page: Page): Locator {
    return page.locator(SELECTORS.canvasCenter);
}

function menuButton(page: Page, { menu }: ToolCase): Locator {
    return page.getByTitle(menu);
}

function mover(page: Page): Locator {
    return page.locator(MOVER);
}

function optionsToolbar(page: Page): Locator {
    return page.getByRole('dialog', { name: 'Annotation Options' });
}

function moveButton(page: Page): Locator {
    return optionsToolbar(page).getByRole('button', { name: 'Move Annotation' });
}

function annotationItems(page: Page): Locator {
    return page.getByRole('list', { name: 'Annotations' }).getByRole('button');
}

/** Opens a toolbar menu and picks one of its items, using only the keyboard. */
async function chooseTool(page: Page, tool: ToolCase, pickKey: 'Enter' | 'Space' = 'Enter') {
    await menuButton(page, tool).focus();
    await page.keyboard.press('Enter');

    const itemIndex = (await page.locator(MENU_ROW).allTextContents()).indexOf(tool.item);
    expect(itemIndex, `menu item ${tool.item}`).toBeGreaterThanOrEqual(0);
    for (let i = 0; i < itemIndex; i++) {
        await page.keyboard.press('ArrowDown');
    }
    await expect(page.locator(MENU_ROW).nth(itemIndex)).toBeFocused();
    await page.keyboard.press(pickKey);
}

/** Chooses a non-text tool from the keyboard and waits for the new annotation to start moving. */
async function createMoving(page: Page, tool: ToolCase) {
    await chooseTool(page, tool);
    await expect(mover(page)).toBeFocused();
}

/** Chooses a text tool from the keyboard and types its text, without pressing Enter to finish. */
async function createTyping(page: Page, tool: ToolCase, text: string) {
    await chooseTool(page, tool);
    await expect(page.locator(TEXT_INPUT)).toBeFocused();
    await page.keyboard.type(text);
}

/** Draws a trend line with the mouse across the middle third of the series area. */
async function drawTrendLine(page: Page) {
    await menuButton(page, TREND_LINE).click();
    await page.locator(MENU_ROW).filter({ hasText: TREND_LINE.item }).click();
    const series = (await page.locator('.ag-charts-series-area').boundingBox())!;
    await page.mouse.click(series.x + series.width / 3, series.y + (series.height * 2) / 3);
    await page.mouse.click(series.x + (series.width * 2) / 3, series.y + series.height / 3);
}

test.describe('annotations keyboard create', () => {
    setupIntrinsicAssertions(test);

    const { url } = toExamplePageUrl('annotations-e2e', 'keyboard-create', 'vanilla');

    test.beforeEach(async ({ page }) => {
        await gotoExample(page, url);
    });

    for (const tool of TOOLS) {
        test(`Choosing ${tool.type} from its menu creates it centred in the series area`, async ({ page }) => {
            await chooseTool(page, tool);

            const annotations = await getAnnotations(page);
            expect(annotations).toHaveLength(1);
            expect(annotations[0].type).toBe(tool.type);
            for (const [path, expected] of Object.entries(tool.expected)) {
                expect(numberAt(annotations[0], path), path).toBeCloseTo(expected, 3);
            }

            // Text annotations take their text before they start moving.
            const focused = page.locator(tool.opensTextInput ? TEXT_INPUT : MOVER);
            await expect(focused).toBeFocused();
            await expect(focused).toHaveAccessibleName(tool.opensTextInput ? tool.item : 'Moving annotation');
            await expectChartScreenshot(page, chartArea(page), `annotations-keyboard-create-${tool.type}.png`);
        });
    }

    test('Choosing a tool with Space creates it too', async ({ page }) => {
        await chooseTool(page, TREND_LINE, 'Space');

        expect((await getAnnotations(page)).map((a) => a.type)).toEqual(['line']);
        await expect(page.locator(MOVER)).toBeFocused();
    });

    test('The tool button is no longer highlighted once the annotation is created', async ({ page }) => {
        await chooseTool(page, TREND_LINE);

        await expect(menuButton(page, TREND_LINE)).not.toHaveClass(/ag-charts-toolbar__button--active/);
    });

    test('Choosing a callout creates one about 20px across, unlike the third of the chart of other drawings', async ({
        page,
    }) => {
        await chooseTool(page, toolOf('callout'));

        const series = await page.locator('.ag-charts-series-area').boundingBox();
        const [annotation] = await getAnnotations(page);
        const width = ((numberAt(annotation, 'end.x') - numberAt(annotation, 'start.x')) * series!.width) / 100;
        const height = ((numberAt(annotation, 'end.y') - numberAt(annotation, 'start.y')) * series!.height) / 100;
        expect(width).toBeCloseTo(20, 0);
        expect(height).toBeCloseTo(20, 0);
        expect(numberAt(annotation, 'start.x') + numberAt(annotation, 'end.x')).toBeCloseTo(100, 3);
    });

    for (const tool of TOOLS.filter((t) => t.move)) {
        const { key, path } = tool.move!;
        test(`${key} moves the created ${tool.type} annotation`, async ({ page }) => {
            await chooseTool(page, tool);
            await expect(page.locator(MOVER)).toBeFocused();

            const [before] = await getAnnotations(page);
            await page.keyboard.press(key);

            const annotations = await getAnnotations(page);
            expect(annotations).toHaveLength(1);
            expect(numberAt(annotations[0], path)).toBeGreaterThan(numberAt(before, path));
            await expectChartScreenshot(page, chartArea(page), `annotations-keyboard-create-${tool.type}-moved.png`);
        });
    }

    test('Choosing a tool with the mouse waits for the drawing instead of creating it', async ({ page }) => {
        await menuButton(page, TREND_LINE).click();
        await page.locator(MENU_ROW).filter({ hasText: TREND_LINE.item }).click();

        expect(await getAnnotations(page)).toHaveLength(0);
        await expect(menuButton(page, TREND_LINE)).toHaveClass(/ag-charts-toolbar__button--active/);
    });

    test('Ctrl+Z and Ctrl+Y in the series area undo and redo each created annotation in turn', async ({ page }) => {
        await createMoving(page, HORIZONTAL_LINE);
        await createMoving(page, TREND_LINE);
        expect((await getAnnotations(page)).map((a) => a.type)).toEqual(['horizontal-line', 'line']);
        await page.locator(SWAPCHAIN).focus();

        await page.keyboard.press('Control+z');
        expect((await getAnnotations(page)).map((a) => a.type)).toEqual(['horizontal-line']);

        await page.keyboard.press('Control+z');
        expect(await getAnnotations(page)).toHaveLength(0);

        await page.keyboard.press('Control+y');
        expect((await getAnnotations(page)).map((a) => a.type)).toEqual(['horizontal-line']);
    });
});

test.describe('annotations keyboard create with directly configured buttons', () => {
    setupIntrinsicAssertions(test);

    const { url } = toExamplePageUrl('annotations-e2e', 'keyboard-create-buttons', 'vanilla');

    test.beforeEach(async ({ page }) => {
        await gotoExample(page, url);
    });

    test('Enter on one tool button after another creates each annotation', async ({ page }) => {
        await page.getByTitle('Parallel Channel', { exact: true }).focus();
        await page.keyboard.press('Enter');
        await page.getByTitle('Text', { exact: true }).focus();
        await page.keyboard.press('Enter');

        const annotations = await getAnnotations(page);
        expect(annotations.map((a) => a.type)).toEqual(['parallel-channel', 'text']);
        await expect(page.locator(TEXT_INPUT)).toBeFocused();
    });
});

test.describe('annotations keyboard create starts a move', () => {
    setupIntrinsicAssertions(test);

    const { url } = toExamplePageUrl('annotations-e2e', 'keyboard-create', 'vanilla');

    test.beforeEach(async ({ page }) => {
        await gotoExample(page, url);
    });

    test('A trend line created with the keyboard starts moving, with its toolbar shown and Move pressed', async ({
        page,
    }) => {
        await chooseTool(page, TREND_LINE);

        await expect(mover(page)).toBeFocused();
        await expect(mover(page)).toHaveAccessibleName('Moving annotation');
        await expect(optionsToolbar(page)).toBeVisible();
        await expect(moveButton(page)).toHaveAttribute('aria-pressed', 'true');
    });

    test('The arrow keys move a new trend line, and its toolbar follows it', async ({ page }) => {
        await createMoving(page, TREND_LINE);
        const [before] = await getAnnotations(page);
        const toolbarBefore = (await optionsToolbar(page).boundingBox())!;

        await page.keyboard.press('Shift+ArrowUp');

        const [after] = await getAnnotations(page);
        expect(numberAt(after, 'start.y')).toBeGreaterThan(numberAt(before, 'start.y'));
        expect(numberAt(after, 'end.y')).toBeGreaterThan(numberAt(before, 'end.y'));
        await expect.poll(async () => (await optionsToolbar(page).boundingBox())!.y).toBeLessThan(toolbarBefore.y - 2);
    });

    test('Shift+ArrowRight moves a new trend line 10px right, ten times the plain arrow step', async ({ page }) => {
        await createMoving(page, TREND_LINE);
        const series = (await page.locator('.ag-charts-series-area').boundingBox())!;
        const [before] = await getAnnotations(page);

        await page.keyboard.press('Shift+ArrowRight');

        const [after] = await getAnnotations(page);
        const pixelsRight = (path: string) => ((numberAt(after, path) - numberAt(before, path)) * series.width) / 100;
        expect(pixelsRight('start.x')).toBeCloseTo(10, 0);
        expect(pixelsRight('end.x')).toBeCloseTo(10, 0);
        expect(numberAt(after, 'start.y')).toBeCloseTo(numberAt(before, 'start.y'), 3);
        await expect(mover(page)).toBeFocused();
        await expect(moveButton(page)).toHaveAttribute('aria-pressed', 'true');
        await expectChartScreenshot(page, chartArea(page), 'annotations-keyboard-create-line-shift-moved.png');
    });

    test('Enter ends the move of a new trend line, keeping it, and focuses Move Annotation', async ({ page }) => {
        await createMoving(page, TREND_LINE);
        await page.keyboard.press('ArrowUp');
        const [moved] = await getAnnotations(page);

        await page.keyboard.press('Enter');

        await expect(moveButton(page)).toBeFocused();
        await expect(moveButton(page)).toHaveAttribute('aria-pressed', 'false');
        expect(await getAnnotations(page)).toEqual([moved]);
    });

    test('Space ends the move of a new trend line, keeping it, and focuses Move Annotation', async ({ page }) => {
        await createMoving(page, TREND_LINE);
        await page.keyboard.press('ArrowUp');
        const [moved] = await getAnnotations(page);

        await page.keyboard.press('Space');

        await expect(moveButton(page)).toBeFocused();
        await expect(moveButton(page)).toHaveAttribute('aria-pressed', 'false');
        expect(await getAnnotations(page)).toEqual([moved]);
    });

    test('Escape ends the move of a new trend line, keeping it, and focuses Move Annotation', async ({ page }) => {
        await createMoving(page, TREND_LINE);
        await page.keyboard.press('ArrowUp');
        const [moved] = await getAnnotations(page);

        await page.keyboard.press('Escape');

        await expect(moveButton(page)).toBeFocused();
        await expect(moveButton(page)).toHaveAttribute('aria-pressed', 'false');
        expect(await getAnnotations(page)).toEqual([moved]);
    });

    test('A second Escape closes the toolbar and focuses the new trend line in the annotations list', async ({
        page,
    }) => {
        await createMoving(page, TREND_LINE);
        await page.keyboard.press('Escape');
        await expect(moveButton(page)).toBeFocused();

        await page.keyboard.press('Escape');

        await expect(optionsToolbar(page)).toBeHidden();
        await expect(annotationItems(page)).toHaveCount(1);
        await expect(annotationItems(page).first()).toBeFocused();
        await expect(annotationItems(page).first()).toHaveAttribute('aria-expanded', 'false');
    });

    test('A new trend line has the keyboardOnly toolbar buttons', async ({ page }) => {
        await page.evaluate(() =>
            (window as any).agE2E.chart.updateDelta({
                annotations: {
                    optionsToolbar: {
                        buttons: [
                            { icon: 'settings', tooltip: 'toolbarAnnotationsSettings', value: 'settings' },
                            {
                                icon: 'delete',
                                tooltip: 'toolbarAnnotationsDelete',
                                value: 'delete',
                                keyboardOnly: true,
                            },
                        ],
                    },
                },
            })
        );

        await createMoving(page, TREND_LINE);

        await expect(optionsToolbar(page).getByRole('button', { name: 'Settings' })).toBeVisible();
        await expect(optionsToolbar(page).getByRole('button', { name: 'Delete' })).toBeVisible();
        await expect(moveButton(page)).toBeVisible();
    });

    test('Enter after typing the text of a new text annotation keeps it and starts moving it', async ({ page }) => {
        await createTyping(page, TEXT, 'Breakout');

        await page.keyboard.press('Enter');

        await expect(mover(page)).toBeFocused();
        await expect(optionsToolbar(page)).toBeVisible();
        await expect(moveButton(page)).toHaveAttribute('aria-pressed', 'true');
        const annotations = await getAnnotations(page);
        expect(annotations.map((a) => [a.type, a.text])).toEqual([['text', 'Breakout']]);
        await expectChartScreenshot(page, chartArea(page), 'annotations-keyboard-create-text-moving.png');
    });

    test('The arrow keys move a new text annotation once its text is entered', async ({ page }) => {
        await createTyping(page, TEXT, 'Breakout');
        await page.keyboard.press('Enter');
        await expect(mover(page)).toBeFocused();

        await page.keyboard.press('ArrowRight');

        const [annotation] = await getAnnotations(page);
        expect(numberAt(annotation, 'x')).toBeGreaterThan(CENTRE);
        expect(numberAt(annotation, 'y')).toBeCloseTo(CENTRE, 3);
    });

    test('Enter ends the move of a new text annotation and focuses Move Annotation', async ({ page }) => {
        await createTyping(page, TEXT, 'Breakout');
        await page.keyboard.press('Enter');
        await expect(mover(page)).toBeFocused();

        await page.keyboard.press('Enter');

        await expect(moveButton(page)).toBeFocused();
        await expect(moveButton(page)).toHaveAttribute('aria-pressed', 'false');
        expect((await getAnnotations(page)).map((a) => a.text)).toEqual(['Breakout']);
    });

    test('Enter after typing the text of a new callout keeps it and starts moving it', async ({ page }) => {
        await createTyping(page, CALLOUT, 'Peak');

        await page.keyboard.press('Enter');

        await expect(mover(page)).toBeFocused();
        await expect(moveButton(page)).toHaveAttribute('aria-pressed', 'true');
        expect((await getAnnotations(page)).map((a) => [a.type, a.text])).toEqual([['callout', 'Peak']]);
    });

    test('Shift+Enter in the text of a new text annotation adds a line instead of starting a move', async ({
        page,
    }) => {
        await createTyping(page, TEXT, 'Breakout');

        await page.keyboard.press('Shift+Enter');

        await expect(page.locator(TEXT_INPUT)).toBeFocused();
        await expect(mover(page)).toBeHidden();
    });

    test('Escape in the text of a new text annotation deletes it without starting a move', async ({ page }) => {
        await createTyping(page, TEXT, 'Breakout');

        await page.keyboard.press('Escape');

        expect(await getAnnotations(page)).toHaveLength(0);
        await expect(mover(page)).toBeHidden();
        await expect(optionsToolbar(page)).toBeHidden();
    });

    test('Enter with no text in a new text annotation deletes it without starting a move', async ({ page }) => {
        await chooseTool(page, TEXT);
        await expect(page.locator(TEXT_INPUT)).toBeFocused();

        await page.keyboard.press('Enter');

        expect(await getAnnotations(page)).toHaveLength(0);
        await expect(mover(page)).toBeHidden();
        await expect(optionsToolbar(page)).toBeHidden();
    });

    test('A trend line drawn with the mouse does not start moving, nor gets Move Annotation', async ({ page }) => {
        await drawTrendLine(page);

        await expect(optionsToolbar(page)).toBeVisible();
        expect((await getAnnotations(page)).map((a) => a.type)).toEqual(['line']);
        await expect(moveButton(page)).toHaveCount(0);
        await expect(mover(page)).toBeHidden();
    });
});
