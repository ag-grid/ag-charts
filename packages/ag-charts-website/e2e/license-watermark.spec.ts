import type { Locator, Page } from '@playwright/test';

import { evalPageFunction } from './agE2E';
import { expect, test } from './fixture';
import { setupIntrinsicAssertions, toPageUrl } from './util';

// The e2e host is treated as the website and is never watermarked, so the repro page is served from a
// host of its own and only the UMD bundles come from the dev server.
const REPRO_ORIGIN = 'http://licence-repro.example';

const REPRO_SCRIPT = `
const { AgCharts, LicenseManager } = agCharts;

const communityOnlyOptions = {
    title: { text: 'Community-only chart (no licence key)' },
    data: [
        { month: 'Jan', value: 4 },
        { month: 'Feb', value: 7 },
        { month: 'Mar', value: 3 },
    ],
    series: [{ type: 'bar', xKey: 'month', yKey: 'value' }],
};

// Step 1: a community-only chart inside a separate document (an iframe), before any licence key is set.
const iframe = document.createElement('iframe');
iframe.style.width = '100%';
iframe.style.height = '220px';
document.getElementById('iframeHost').appendChild(iframe);

const iframeDoc = iframe.contentDocument;
iframeDoc.open();
iframeDoc.write('<div id="iframeChart" style="width:100%;height:200px"></div>');
iframeDoc.close();

AgCharts.create({
    ...communityOnlyOptions,
    container: iframeDoc.getElementById('iframeChart'),
});

// Step 2: only now set an invalid Enterprise licence key, and create a chart in the main document.
LicenseManager.setLicenseKey('invalid-license-key');

AgCharts.create({
    container: document.getElementById('myChart'),
    title: { text: 'Main-document chart, invalid Enterprise licence key' },
    data: [
        { month: 'Jan', value: 10 },
        { month: 'Feb', value: 15 },
        { month: 'Mar', value: 8 },
    ],
    series: [{ type: 'bar', xKey: 'month', yKey: 'value' }],
});
`;

// The bundles are proxied through the repro origin: a browser on a public origin may not fetch a local
// address itself, so Playwright fetches them from the dev server instead.
const BUNDLES: Record<string, string> = {
    '/ag-charts-community.js': toPageUrl('dev/ag-charts-community/dist/umd/ag-charts-community.js'),
    '/ag-charts-enterprise.js': toPageUrl('dev/ag-charts-enterprise/dist/umd/ag-charts-enterprise.js'),
    '/ag-charts-enterprise.css': toPageUrl('dev/ag-charts-enterprise/dist/css/ag-charts-enterprise.css'),
};

// Ahead of the stylesheet, so a violation while it loads is recorded too.
const CSP_VIOLATION_RECORDER = `
const violations = [];
document.addEventListener('securitypolicyviolation', (e) => violations.push(e.violatedDirective + ' ' + e.blockedURI));
window.agE2E = { popCspViolations: () => violations.splice(0) };
`;

// A static chart under `style-src 'self'`: styled by the linked stylesheet, so the policy allows no injected style.
const STATIC_REPRO_SCRIPT = `
// Sized through CSSOM, as a \`style\` attribute is itself a \`style-src\` violation.
const container = document.getElementById('myChart');
container.style.width = '600px';
container.style.height = '400px';

agCharts.AgCharts.create({
    container,
    injectStyles: false,
    data: [
        { month: 'Jan', value: 10 },
        { month: 'Feb', value: 15 },
    ],
    series: [{ type: 'bar', xKey: 'month', yKey: 'value' }],
});
`;

function staticReproPage() {
    return `<!doctype html>
<html lang="en">
    <head>
        <meta charset="UTF-8" />
        <meta http-equiv="Content-Security-Policy" content="style-src 'self'" />
        <title>Static licence watermark repro</title>
        <script>${CSP_VIOLATION_RECORDER}</script>
        <link rel="stylesheet" href="/ag-charts-enterprise.css" />
    </head>
    <body>
        <div id="myChart"></div>
        <script src="/ag-charts-community.js"></script>
        <script src="/ag-charts-enterprise.js"></script>
        <script>${STATIC_REPRO_SCRIPT}</script>
    </body>
</html>`;
}

async function routeRepro(page: Page, html: string) {
    await page.route(`${REPRO_ORIGIN}/**`, async (route) => {
        const pathname = new URL(route.request().url()).pathname;
        const bundle = BUNDLES[pathname];
        if (bundle == null) {
            return route.fulfill({ contentType: 'text/html', body: html });
        }
        const response = await page.request.get(bundle);
        const contentType = pathname.endsWith('.css') ? 'text/css' : 'text/javascript';
        return route.fulfill({ contentType, body: await response.body() });
    });
    await page.goto(`${REPRO_ORIGIN}/`);
}

async function watermarkStyle(watermark: Locator) {
    return watermark.evaluate((el) => {
        const own = getComputedStyle(el);
        const logo = getComputedStyle(el, '::before');
        return {
            position: own.position,
            fontFamily: own.fontFamily,
            logo: logo.backgroundImage,
            animations: el.getAnimations().map((a) => (a as CSSAnimation).animationName),
        };
    });
}

/** Pauses the watermark's fade as it is inserted: left running, it removes the element after a few seconds. */
async function holdWatermarkFade(page: Page) {
    await page.addInitScript(() => {
        new MutationObserver((_, observer) => {
            const animations = document.querySelector('.ag-watermark')?.getAnimations() ?? [];
            if (animations.length === 0) return;
            animations.forEach((a) => a.pause());
            observer.disconnect();
        }).observe(document, { childList: true, subtree: true });
    });
}

function reproPage() {
    return `<!doctype html>
<html lang="en">
    <head><meta charset="UTF-8" /><title>Licence watermark repro</title></head>
    <body>
        <div id="iframeHost"></div>
        <div id="myChart" style="width: 600px; height: 400px"></div>
        <script src="/ag-charts-community.js"></script>
        <script src="/ag-charts-enterprise.js"></script>
        <script>${REPRO_SCRIPT}</script>
    </body>
</html>`;
}

test.describe('licence watermark', () => {
    setupIntrinsicAssertions(test);

    // A chart created in a second document must not stop a later chart in the main document from being watermarked.
    test('watermarks a main-document chart after a community-only chart was created in an iframe', async ({ page }) => {
        await routeRepro(page, reproPage());

        const watermark = page.locator('#myChart .ag-watermark');
        await expect(watermark).toBeVisible();
        await expect(watermark).toContainText('Invalid License');

        // The banner is only a watermark once the enterprise stylesheet reaches the main document.
        const style = await watermarkStyle(watermark);
        expect(style.position).toBe('absolute');
        expect(style.fontFamily).toContain('Impact');
        expect(style.logo).toContain('data:image/svg+xml');
    });

    test('styles the watermark of a static chart from the linked stylesheet under style-src self', async ({ page }) => {
        await holdWatermarkFade(page);
        await routeRepro(page, staticReproPage());

        const watermark = page.locator('#myChart .ag-watermark');
        await expect(watermark).toBeVisible();
        const style = await watermarkStyle(watermark);
        expect(style.position).toBe('absolute');
        expect(style.fontFamily).toContain('Impact');
        expect(style.logo).toContain('data:image/svg+xml');
        // The fade-out keyframes come only from the stylesheet.
        expect(style.animations).toContain('ag-watermark-fadeout');

        expect(await evalPageFunction(page, 'popCspViolations')).toEqual([]);
        await expect(page.locator('style[data-ag-charts]')).toHaveCount(0);
    });
});
