import type { Locator } from '@playwright/test';

import { expect, test } from './fixture';
import { gotoExample, setupIntrinsicAssertions, toExamplePageUrl } from './util';

const CUSTOM_TITLES = ['Masked', 'Image', 'Font'];

async function iconSize(toolbar: Locator, title: string) {
    const bbox = await toolbar.locator(`button[title="${title}"] .ag-charts-toolbar__icon`).boundingBox();
    if (bbox == null) throw new Error(`Expected the ${title} icon to have a bounding box`);
    return bbox;
}

test.describe('annotations custom icons', () => {
    setupIntrinsicAssertions(test);

    const { url } = toExamplePageUrl('annotations-e2e', 'custom-icons', 'vanilla');

    test('renders custom icons at the default and a larger button size', async ({ page }) => {
        await gotoExample(page, url);

        for (const id of ['defaultSize', 'largeSize']) {
            const toolbar = page.locator(`#${id} .ag-charts-shared-toolbar`);
            await expect(toolbar).toHaveScreenshot(`${id}.png`);
        }
    });

    test('scales custom icons with the button, like built-in icons', async ({ page }) => {
        await gotoExample(page, url);

        const defaultToolbar = page.locator('#defaultSize .ag-charts-shared-toolbar');
        const largeToolbar = page.locator('#largeSize .ag-charts-shared-toolbar');
        const defaultBuiltIn = await iconSize(defaultToolbar, 'Built-in');
        const largeBuiltIn = await iconSize(largeToolbar, 'Built-in');
        expect(largeBuiltIn.width).toBeGreaterThan(defaultBuiltIn.width);

        for (const title of CUSTOM_TITLES) {
            for (const [toolbar, builtIn] of [
                [defaultToolbar, defaultBuiltIn],
                [largeToolbar, largeBuiltIn],
            ] as const) {
                const custom = await iconSize(toolbar, title);
                expect(custom.width).toBeCloseTo(builtIn.width, 0);
                expect(custom.height).toBeCloseTo(builtIn.height, 0);
            }
        }
    });
});
