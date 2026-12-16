import type { Locator, Page } from '@playwright/test';

import { evalPageFunction } from './agE2E';
import { expect, test } from './fixture';
import {
    SELECTORS,
    gotoExample,
    gotoUrl,
    setupIntrinsicAssertions,
    toExamplePageUrl,
    waitForAllChartUpdates,
} from './util';

const BLACK = 'rgb(0, 0, 0)';
const ORANGE = 'rgb(255, 109, 0)';
const GREEN = 'rgb(0, 200, 83)';
const RED = 'rgb(255, 0, 0)';
const RED_FOCUS_SHADOW = 'rgb(255, 0, 0) 0px 0px 0px 3px';

const ACTIVE_CLASS = /ag-charts-toolbar__button--active/;

// Longer than the toolbar's 0.25s border-colour transition, so a leaked colour has finished arriving.
const TRANSITION_SETTLE_MS = 400;

// Part-way through the 0.25s transition, so the colours are still between the active and default states.
const MID_TRANSITION_MS = 100;

/**
 * Waits for a CSS transition to start on `target`, then freezes every running one `ms` in, so a screenshot catches them
 * part-way. Start it before the action that causes them and await it afterwards, as polling after the action can miss
 * a 0.25s transition. Finish any earlier transitions first, so it cannot take them for the one it is waiting for.
 */
const freezeTransitions = (page: Page, target: string, ms: number) =>
    page.evaluate(
        ({ selector, time }) =>
            new Promise<void>((resolve, reject) => {
                const deadline = performance.now() + 5000;
                const poll = () => {
                    const transitions = document.getAnimations().filter((a) => a instanceof CSSTransition);
                    if (transitions.some((t) => (t.effect as KeyframeEffect).target?.matches(selector))) {
                        for (const transition of transitions) {
                            transition.pause();
                            transition.currentTime = time;
                        }
                        resolve();
                    } else if (performance.now() > deadline) {
                        reject(new Error(`No CSS transition started on ${selector}`));
                    } else {
                        requestAnimationFrame(poll);
                    }
                };
                poll();
            }),
        { selector: target, time: ms }
    );

const finishTransitions = (page: Page) =>
    page.evaluate(() => {
        for (const animation of document.getAnimations()) {
            if (animation instanceof CSSTransition) animation.finish();
        }
    });

/** Draws a horizontal line from the Trend Lines menu and selects it, which shows the annotation toolbar. */
const drawHorizontalLine = async (page: Page) => {
    await page.getByTitle('Trend Lines').click();
    await page.locator('.ag-charts-menu__row', { hasText: 'Horizontal Line' }).click();
    await page.locator(SELECTORS.seriesArea).click();
};

const zoomButtons = (page: Page) => page.locator('.ag-charts-zoom-buttons');

const gotoZoomButtonsOverBars = async (page: Page) => {
    const { url } = toExamplePageUrl('zoom-e2e', 'zoom-buttons-over-bars', 'vanilla');
    await gotoExample(page, url);
};

const expectFocusedResetRing = async (page: Page, snapshot: string) => {
    // Zooming in enables "Reset the zoom". Then a key press, so that moving focus programmatically matches
    // `:focus-visible` as it does for Tab, and the pointer leaves the button so it is not also hovered.
    await page.getByTitle('Zoom in').click();
    const reset = page.getByTitle('Reset the zoom');
    await expect(reset).toHaveAttribute('aria-disabled', 'false');
    await page.mouse.move(0, 0);
    await page.keyboard.press('Tab');
    await reset.focus();

    // The inner tone is the chrome background, as for a focused series node, not the accent.
    const chromeBackground = await reset.evaluate((el) => {
        const probe = el.appendChild(document.createElement('div'));
        probe.style.backgroundColor = 'var(--ag-charts-chrome-background-color)';
        const colour = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return colour;
    });
    await expect(reset).toHaveCSS('outline-color', chromeBackground);
    await expect(zoomButtons(page)).toHaveScreenshot(snapshot, { animations: 'disabled' });
};

test.describe('button state theme params', () => {
    setupIntrinsicAssertions(test);

    test('hovering a zoom button does not recolour the first button of the next group', async ({ page }) => {
        const { url } = toExamplePageUrl('financial-charts-e2e', 'button-state-borders', 'vanilla');
        await gotoExample(page, url);

        // Zooming in enables the pan and reset buttons, which each start a new group.
        const zoomIn = page.getByTitle('Zoom in');
        await zoomIn.click();
        await zoomIn.click();

        const panLeft = page.getByTitle('Pan left');
        const reset = page.getByTitle('Reset the zoom');
        await expect(panLeft).toHaveAttribute('aria-disabled', 'false');
        await expect(reset).toHaveAttribute('aria-disabled', 'false');

        await zoomIn.hover();
        await expect(zoomIn).toHaveCSS('border-inline-start-color', ORANGE);
        await page.waitForTimeout(TRANSITION_SETTLE_MS);

        await expect(panLeft).toHaveCSS('border-inline-start-color', BLACK);
        await expect(zoomButtons(page)).toHaveScreenshot('button-state-hover-zoom-in.png', { animations: 'disabled' });
    });

    test('a disabled zoom button does not recolour the first button of the next group', async ({ page }) => {
        const { url } = toExamplePageUrl('financial-charts-e2e', 'button-state-borders', 'vanilla');
        await gotoExample(page, url);

        // Fully zoomed in on the latest data, "Pan right" is disabled and "Reset the zoom" starts the next group.
        const zoomIn = page.getByTitle('Zoom in');
        await zoomIn.click();
        await zoomIn.click();
        await page.mouse.move(0, 0);

        await expect(page.getByTitle('Pan right')).toHaveAttribute('aria-disabled', 'true');
        await expect(page.getByTitle('Reset the zoom')).toHaveAttribute('aria-disabled', 'false');
        await page.waitForTimeout(TRANSITION_SETTLE_MS);

        await expect(page.getByTitle('Reset the zoom')).toHaveCSS('border-inline-start-color', BLACK);
        await expect(zoomButtons(page)).toHaveScreenshot('button-state-disabled-zoom-buttons.png', {
            animations: 'disabled',
        });
    });

    test('disabled button background follows buttonBackgroundColor', async ({ page }) => {
        const { url } = toExamplePageUrl('financial-charts-e2e', 'button-disabled-background', 'vanilla');
        await gotoExample(page, url);
        await page.mouse.move(0, 0);

        // Not zoomed in, so "Zoom in" is enabled and "Zoom out" is disabled.
        const enabled = page.getByTitle('Zoom in');
        const disabled = page.getByTitle('Zoom out');
        await expect(disabled).toHaveAttribute('aria-disabled', 'true');
        await expect(enabled).toHaveCSS('background-color', RED);

        const background = await disabled.evaluate((el) => getComputedStyle(el).backgroundColor);
        const [r, g, b] = background.match(/\d+/g)!.map(Number);

        // A faded red, not the sky-blue chrome background.
        expect(background).not.toBe(RED);
        expect(r).toBeGreaterThan(200);
        expect(g).toBeLessThan(60);
        expect(b).toBeLessThan(60);
        await expect(zoomButtons(page)).toHaveScreenshot('button-disabled-background.png', {
            animations: 'disabled',
        });
    });

    test('the edge between range buttons keeps the active colour as the active state moves across it', async ({
        page,
    }) => {
        const { url } = toExamplePageUrl('range-buttons', 'range-buttons', 'vanilla');
        await gotoExample(page, url);
        const rangeButtons = page.locator('.ag-charts-range-buttons--buttons');
        const yearToDate = page.getByRole('button', { name: 'YTD' });
        const oneYear = page.getByRole('button', { name: '1Y' });

        // Clicked with the pointer, in both directions, as a different button covers the shared edge in each. The
        // pointer rests on the button first, so the transition caught is the click's and not the hover's.
        await oneYear.click();
        for (const [button, label] of [
            [yearToDate, 'YTD'],
            [oneYear, '1Y'],
        ] as const) {
            await button.hover();
            await page.waitForTimeout(TRANSITION_SETTLE_MS);
            await finishTransitions(page);
            const frozen = freezeTransitions(page, `[aria-label="${label}"]`, MID_TRANSITION_MS);
            await button.click();
            await frozen;
            await expect(button).toHaveClass(ACTIVE_CLASS);
            await expect(rangeButtons).toHaveScreenshot(`button-state-activating-range-button-${label}.png`, {
                animations: 'allow',
            });
            await finishTransitions(page);
        }
    });

    test('a gapped range button beside the active one keeps its own border colour', async ({ page }) => {
        const { url } = toExamplePageUrl('range-buttons-e2e', 'styles', 'vanilla');
        await gotoExample(page, url);
        await page.getByText('Theme Top').click();
        const teenagers = page.getByRole('button', { name: 'Teenagers' });
        await teenagers.click();
        await expect(teenagers).toHaveClass(ACTIVE_CLASS);
        await page.mouse.move(0, 0);
        await finishTransitions(page);

        // Gapped buttons share no edge, so the neighbour's side does not take the active colour.
        const sides = await page
            .getByRole('button', { name: 'Young Adults' })
            .evaluate((el) => [getComputedStyle(el).borderInlineStartColor, getComputedStyle(el).borderInlineEndColor]);
        expect(sides[0]).toBe(sides[1]);
    });

    test('focused toolbar buttons, range buttons and menu rows use the focusShadow param', async ({ page }) => {
        // Not `gotoExample`, whose `#e2e=true` theme override replaces the example's `focusShadow`.
        const { url } = toExamplePageUrl('financial-charts-e2e', 'focus-shadow', 'vanilla');
        await gotoUrl(page, url);
        await expect(page.locator(SELECTORS.canvas).first()).toBeVisible();

        // A key press first, so that moving focus programmatically matches `:focus-visible` as it does for Tab.
        await page.keyboard.press('Tab');

        const rangeButton = page.getByRole('button', { name: '1M' });
        await rangeButton.focus();
        await expect(rangeButton).toHaveCSS('box-shadow', RED_FOCUS_SHADOW);
        await expect(page.locator('.ag-charts-range-buttons--buttons')).toHaveScreenshot(
            'focus-shadow-range-button.png',
            {
                animations: 'disabled',
            }
        );

        const toolbarButton = page.getByTitle('Trend Lines');
        await toolbarButton.focus();
        await expect(toolbarButton).toHaveCSS('box-shadow', RED_FOCUS_SHADOW);
        await toolbarButton.press('Enter');

        const menu = page.locator('.ag-charts-menu');
        await expect(menu).toBeVisible();
        const menuRow = menu.locator('.ag-charts-menu__row').first();
        await menuRow.focus();
        await expect(menuRow).toHaveCSS('box-shadow', RED_FOCUS_SHADOW);
        await expect(menu).toHaveScreenshot('focus-shadow-menu-row.png', { animations: 'disabled' });
    });

    test('a focused zoom button shows a two-tone ring that stands out over bars of the accent colour (light theme)', async ({
        page,
    }) => {
        await gotoZoomButtonsOverBars(page);
        await expectFocusedResetRing(page, 'focus-ring-zoom-button-over-bars-light.png');
    });

    test('a focused zoom button shows a two-tone ring that stands out over bars of the accent colour (dark theme)', async ({
        page,
    }) => {
        await gotoZoomButtonsOverBars(page);
        await evalPageFunction(page, 'darkTheme');
        await waitForAllChartUpdates(page);
        await expectFocusedResetRing(page, 'focus-ring-zoom-button-over-bars-dark.png');
    });

    test('selected radio buttons of the annotation settings dialog look like the active toolbar button', async ({
        page,
    }) => {
        const { url } = toExamplePageUrl('financial-charts-e2e', 'button-state-borders', 'vanilla');
        await gotoExample(page, url);
        await drawHorizontalLine(page);

        // The Settings button is active while the dialog is open, so it is the reference for the active state.
        const settings = page.getByTitle('Settings');
        await settings.click();
        await expect(settings).toHaveClass(ACTIVE_CLASS);
        await finishTransitions(page);

        const dialog = page.getByRole('dialog', { name: 'Annotation Settings' });
        const group = (name: string) => dialog.getByRole('radiogroup', { name });
        const selected = (name: string) => group(name).locator('[aria-checked=true]');
        const look = (button: Locator) =>
            button.evaluate((el) => {
                const style = getComputedStyle(el);
                return {
                    background: style.backgroundColor,
                    color: style.color,
                    borderColor: style.borderInlineStartColor,
                    borderWidth: style.borderInlineStartWidth,
                };
            });

        const active = await look(settings);
        expect(active.borderColor).toBe(GREEN);

        await expect.poll(() => look(selected('Dash'))).toEqual(active);
        await expect(group('Dash')).toHaveScreenshot('button-state-settings-dialog-dash.png', {
            animations: 'disabled',
        });

        // Hovering the selected option must not swap in the hover state.
        await selected('Dash').hover();
        await expect.poll(() => look(selected('Dash'))).toEqual(active);

        await page.mouse.move(0, 0);
        await page.getByRole('tab', { name: 'Text' }).click();
        await expect.poll(() => look(selected('Position'))).toEqual(active);
        await expect.poll(() => look(selected('Align'))).toEqual(active);
        await finishTransitions(page);
        await expect(group('Position')).toHaveScreenshot('button-state-settings-dialog-position.png', {
            animations: 'disabled',
        });
        await expect(group('Align')).toHaveScreenshot('button-state-settings-dialog-align.png', {
            animations: 'disabled',
        });
    });
});

test.describe('shared toolbar button state', () => {
    setupIntrinsicAssertions(test);

    test.beforeEach(async ({ page }) => {
        const { url } = toExamplePageUrl('financial-charts-e2e', 'button-state-borders', 'vanilla');
        await gotoExample(page, url);
    });

    test('the button below an open menu keeps its button border colour', async ({ page }) => {
        await page.getByTitle('Chart Type').click();
        await page.mouse.move(0, 0);
        await page.waitForTimeout(TRANSITION_SETTLE_MS);
        await expect(page.getByTitle('Trend Lines')).toHaveCSS('border-inline-start-color', BLACK);

        await page.keyboard.press('Escape');
        await page.getByTitle('Trend Lines').click();
        await page.mouse.move(0, 0);
        await page.waitForTimeout(TRANSITION_SETTLE_MS);
        await expect(page.getByTitle('Fibonacci')).toHaveCSS('border-inline-start-color', BLACK);
    });

    test('the button below an open menu takes its hover border colour', async ({ page }) => {
        await page.getByTitle('Chart Type').click();
        const below = page.getByTitle('Trend Lines');
        await below.hover();
        await expect(below).toHaveCSS('border-inline-start-color', ORANGE);
    });

    test('toolbar buttons keep a complete border beside disabled ones and as they change state', async ({ page }) => {
        // The data spans less than a year, so the longer ranges are disabled.
        await expect(page.getByRole('button', { name: '1Y' })).toHaveAttribute('aria-disabled', 'true');
        await expect(page.locator('.ag-charts-range-buttons--buttons')).toHaveScreenshot(
            'button-state-disabled-range-buttons.png',
            { animations: 'disabled' }
        );

        await drawHorizontalLine(page);

        const lineColor = page.getByTitle('Line Color');
        const settings = page.getByTitle('Settings');
        const toolbar = page.locator('.ag-charts-floating-toolbar');

        // Raising a button above its neighbours must not wait for the colours to finish moving. The pointer is away
        // from the toolbar, as hovering a button would raise it too.
        await page.mouse.move(0, 0);
        await finishTransitions(page);
        let frozen = freezeTransitions(page, '[title="Line Color"]', MID_TRANSITION_MS);
        await lineColor.dispatchEvent('click');
        await frozen;
        await expect(lineColor).toHaveClass(ACTIVE_CLASS);
        await expect(toolbar).toHaveScreenshot('button-state-activating-annotation-button.png', {
            animations: 'allow',
        });
        await finishTransitions(page);

        await settings.click();
        await expect(settings).toHaveClass(ACTIVE_CLASS);
        await page.mouse.move(0, 0);
        await page.waitForTimeout(TRANSITION_SETTLE_MS);

        // Lowering it must wait, or the next button covers the fading border. Closing with the pointer, as keyboard
        // focus would return to the button and raise it above its neighbours.
        frozen = freezeTransitions(page, '[title="Settings"]', MID_TRANSITION_MS);
        await page.getByRole('button', { name: 'Close' }).click();
        await frozen;
        await expect(settings).not.toHaveClass(ACTIVE_CLASS);
        await expect(settings).not.toHaveCSS('border-inline-end-color', BLACK);
        await expect(toolbar).toHaveScreenshot('button-state-deactivating-annotation-button.png', {
            animations: 'allow',
        });
        await finishTransitions(page);

        // Locking an annotation disables its other options.
        await page.getByTitle('Lock').click();
        await expect(page.getByTitle('Line Stroke Width')).toHaveAttribute('aria-disabled', 'true');
        await page.mouse.move(0, 0);
        await page.waitForTimeout(TRANSITION_SETTLE_MS);
        await expect(toolbar).toHaveScreenshot('button-state-locked-annotation-toolbar.png', {
            animations: 'disabled',
        });

        // Sweeping the keyboard focus right to left, the button just left lowers at once, or it covers the focus ring.
        // Left to right the later button wins the stacking tie anyway, so that direction cannot show the fault.
        const unlock = page.getByTitle('Unlock');
        await unlock.focus();
        await page.keyboard.press('ArrowRight');
        await expect(page.getByTitle('Delete')).toBeFocused();
        await finishTransitions(page);
        frozen = freezeTransitions(page, '[title="Delete"]', MID_TRANSITION_MS);
        await page.keyboard.press('ArrowLeft');
        await frozen;
        await expect(unlock).toBeFocused();
        await expect(toolbar).toHaveScreenshot('button-state-keyboard-sweep-annotation-toolbar.png', {
            animations: 'allow',
        });
    });

    test('zoom buttons keep a complete border as they are enabled and as the pointer sweeps along them', async ({
        page,
    }) => {
        const zoomIn = page.getByTitle('Zoom in');
        const zoomOut = page.getByTitle('Zoom out');
        const panLeft = page.getByTitle('Pan left');
        const panRight = page.getByTitle('Pan right');
        await expect(zoomOut).toHaveAttribute('aria-disabled', 'true');

        // Zooming with the wheel at the right edge of the data enables "Zoom out" and "Pan left", leaving "Pan right"
        // disabled beside the newly enabled one, which must not wait for its border to fade to take the shared edge.
        const seriesArea = (await page.locator(SELECTORS.seriesArea).boundingBox())!;
        await page.mouse.move(seriesArea.x + seriesArea.width * 0.95, seriesArea.y + seriesArea.height / 3);
        const frozen = freezeTransitions(page, '[title="Pan left"]', MID_TRANSITION_MS);
        await page.mouse.wheel(0, -100);
        await frozen;
        await expect(panLeft).toHaveAttribute('aria-disabled', 'false');
        await expect(panRight).toHaveAttribute('aria-disabled', 'true');
        await expect(zoomButtons(page)).toHaveScreenshot('button-state-enabling-zoom-buttons.png', {
            animations: 'allow',
        });
        await finishTransitions(page);

        // Sweeping right to left, the button just left lowers at once, or it covers the one being entered.
        await zoomIn.hover();
        await page.waitForTimeout(TRANSITION_SETTLE_MS);
        await finishTransitions(page);
        const sweeping = freezeTransitions(page, '[title="Zoom out"]', MID_TRANSITION_MS);
        await zoomOut.hover();
        await sweeping;
        await expect(zoomButtons(page)).toHaveScreenshot('button-state-sweeping-zoom-buttons.png', {
            animations: 'allow',
        });
    });

    test('an annotation menu button is no longer active once its menu is dismissed', async ({ page }) => {
        const fibonacci = page.getByTitle('Fibonacci');

        await fibonacci.click();
        await expect(fibonacci).toHaveClass(ACTIVE_CLASS);
        await page.mouse.click(0, 0);
        await expect(fibonacci).not.toHaveClass(ACTIVE_CLASS);

        await fibonacci.click();
        await expect(fibonacci).toHaveClass(ACTIVE_CLASS);
        await page.keyboard.press('Escape');
        await expect(fibonacci).not.toHaveClass(ACTIVE_CLASS);
    });

    test('switching between toolbar menus activates only the pressed button', async ({ page }) => {
        const chartType = page.getByTitle('Chart Type');
        const trendLines = page.getByTitle('Trend Lines');
        const fibonacci = page.getByTitle('Fibonacci');

        await chartType.click();
        await trendLines.click();
        await expect(trendLines).toHaveClass(ACTIVE_CLASS);
        await expect(chartType).not.toHaveClass(ACTIVE_CLASS);

        await fibonacci.click();
        await expect(fibonacci).toHaveClass(ACTIVE_CLASS);
        await expect(trendLines).not.toHaveClass(ACTIVE_CLASS);

        await chartType.click();
        await expect(chartType).toHaveClass(ACTIVE_CLASS);
        await expect(fibonacci).not.toHaveClass(ACTIVE_CLASS);
    });

    test('an annotation menu button stays active after picking a menu item', async ({ page }) => {
        const trendLines = page.getByTitle('Trend Lines');
        await trendLines.click();
        await page.locator('.ag-charts-menu__row').first().click();
        await expect(trendLines).toHaveClass(ACTIVE_CLASS);
    });
});
