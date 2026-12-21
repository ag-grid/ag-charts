import type { Locator, Page } from '@playwright/test';

import type { AgCharts } from 'ag-charts-enterprise';

import { expect, test } from './fixture';
import {
    type Bounds,
    gotoExample,
    readBounds,
    setupIntrinsicAssertions,
    toExamplePageUrl,
    waitForAllChartUpdates,
} from './util';

declare const agCharts: { AgCharts: typeof AgCharts };

const TOLERANCE = 1;

function expectSize(bbox: { width: number; height: number }, width: number | undefined, height: number) {
    if (width != null) expect(Math.abs(bbox.width - width)).toBeLessThanOrEqual(TOLERANCE);
    expect(Math.abs(bbox.height - height)).toBeLessThanOrEqual(TOLERANCE);
}

function contains(outer: Bounds, inner: Bounds) {
    return (
        inner.x >= outer.x - TOLERANCE &&
        inner.y >= outer.y - TOLERANCE &&
        inner.x + inner.width <= outer.x + outer.width + TOLERANCE &&
        inner.y + inner.height <= outer.y + outer.height + TOLERANCE
    );
}

function intersects(a: Bounds, b: Bounds) {
    return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

async function hitsButtonAt(page: Page, button: Locator, x: number, y: number) {
    const handle = await button.elementHandle();
    return page.evaluate(([el, px, py]) => document.elementFromPoint(px, py)?.closest('button') === el, [
        handle,
        x,
        y,
    ] as const);
}

test.describe('toolbar button size', () => {
    setupIntrinsicAssertions(test);

    const { url } = toExamplePageUrl('financial-charts-toolbar', 'toolbar-button-size', 'vanilla');

    test('each toolbar uses its own size', async ({ page }) => {
        await gotoExample(page, url);

        const sharedButtons = page.locator('.ag-charts-shared-toolbar .ag-charts-toolbar__button');
        const count = await sharedButtons.count();
        expect(count).toBeGreaterThan(1);

        expectSize(await readBounds(sharedButtons.first()), 40, 40);
        for (let i = 1; i < count; i++) {
            expectSize(await readBounds(sharedButtons.nth(i)), 44, 44);
        }

        const zoomButtons = page.locator('.ag-charts-zoom-buttons .ag-charts-toolbar__button');
        const zoomContainer = await readBounds(page.locator('.ag-charts-zoom-buttons'));
        expect(await zoomButtons.count()).toBeGreaterThan(0);
        for (const button of await zoomButtons.all()) {
            const bbox = await readBounds(button);
            expectSize(bbox, 36, 36);
            expect(contains(zoomContainer, bbox)).toBe(true);
        }

        const rangeButtons = page.locator('.ag-charts-range-buttons--buttons .ag-charts-toolbar__button');
        expect(await rangeButtons.count()).toBeGreaterThan(0);
        for (const button of await rangeButtons.all()) {
            const bbox = await readBounds(button);
            expectSize(bbox, undefined, 48);
            expect(bbox.width).toBeGreaterThanOrEqual(48 - TOLERANCE);
            expect(await button.evaluate((el) => getComputedStyle(el).paddingTop)).toBe('0px');
        }
    });

    test('zoom buttons take a new size and keep their bottom edge when the size changes', async ({ page }) => {
        await gotoExample(page, url);
        const zoomContainer = page.locator('.ag-charts-zoom-buttons');
        const zoomButtons = page.locator('.ag-charts-zoom-buttons .ag-charts-toolbar__button');
        const before = await readBounds(zoomContainer);

        await page.evaluate(() =>
            agCharts.AgCharts.getInstance(document.getElementById('myChart')!)?.updateDelta({
                theme: { overrides: { common: { zoom: { buttons: { buttonSize: 48 } } } } },
            })
        );
        await waitForAllChartUpdates(page);

        const after = await readBounds(zoomContainer);
        expect(Math.abs(after.y + after.height - (before.y + before.height))).toBeLessThanOrEqual(TOLERANCE);
        for (const button of await zoomButtons.all()) {
            const bbox = await readBounds(button);
            expectSize(bbox, 48, 48);
            expect(contains(after, bbox)).toBe(true);
        }
    });

    test('hit area matches the rendered button and toolbars do not overlap', async ({ page }) => {
        await gotoExample(page, url);

        const sharedButtons = page.locator('.ag-charts-shared-toolbar .ag-charts-toolbar__button');
        const target = sharedButtons.nth(1);
        const bbox = await readBounds(target);
        const inset = 2;
        const corners = [
            [bbox.x + inset, bbox.y + inset],
            [bbox.x + bbox.width - inset, bbox.y + inset],
            [bbox.x + inset, bbox.y + bbox.height - inset],
            [bbox.x + bbox.width - inset, bbox.y + bbox.height - inset],
        ];
        for (const [x, y] of corners) {
            expect(await hitsButtonAt(page, target, x, y)).toBe(true);
        }

        const sharedToolbar = await readBounds(page.locator('.ag-charts-shared-toolbar'));
        const rangeToolbar = await readBounds(page.locator('.ag-charts-range-buttons--buttons'));
        expect(intersects(sharedToolbar, rangeToolbar)).toBe(false);
    });
});
