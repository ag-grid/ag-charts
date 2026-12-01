import type { JSHandle, Page } from '@playwright/test';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';

import { expect, test } from './fixture';
import { SELECTORS, createConsoleLogs, setupIntrinsicAssertions, toPageUrl, waitForAllChartUpdates } from './util';

// Charts on a routed non-localhost origin, served with a real `Content-Security-Policy` header. `base` (no
// header) is the only mode with stored baselines; every other mode is compared with it pixel for pixel.

const ORIGIN = 'http://csp-repro.example';
const NONCE = 'c5f7a0d3b1e94a62';
const BRAND_BEFORE = '#d33b2b';
const BRAND_BEFORE_RGB = [211, 59, 43] as const;
const BRAND_AFTER = '#2b6cd3';
const BRAND_AFTER_RGB = [43, 108, 211] as const;
/** Per channel, when matching a canvas pixel against a brand colour. */
const COLOUR_TOLERANCE = 2;

type ModeName = 'base' | 'nonce' | 'static';

interface Mode {
    /** The `Content-Security-Policy` response header, or `undefined` for none. */
    csp: string | undefined;
    /** The chart options the mode adds. */
    options: Record<string, unknown>;
    /** Whether the page links the AG Charts stylesheet. */
    linksStylesheet: boolean;
}

const policy = (styleSrc: string) =>
    `default-src 'self'; style-src ${styleSrc}; script-src 'self' 'nonce-${NONCE}'; img-src 'self' data:`;

/** `style-src 'self'` exactly: nothing a chart injects is allowed. */
const STRICT_CSP = policy(`'self'`);

/** What makes a chart static: it injects no styles and relies on the page's stylesheet. */
const STATIC_OPTIONS = { injectStyles: false };

const MODES: Record<ModeName, Mode> = {
    base: { csp: undefined, options: {}, linksStylesheet: false },
    nonce: { csp: policy(`'self' 'nonce-${NONCE}'`), options: { styleNonce: NONCE }, linksStylesheet: false },
    static: { csp: STRICT_CSP, options: STATIC_OPTIONS, linksStylesheet: true },
};

const MODE_NAMES = Object.keys(MODES) as ModeName[];

type PackageName = 'community' | 'enterprise';
const PACKAGE_NAMES: PackageName[] = ['community', 'enterprise'];

/** The routed path of a package's stylesheet. The enterprise one contains the community CSS. */
const stylesheetPath = (pkg: PackageName) => `/ag-charts-${pkg}.css`;

// The built files are proxied through the routed origin: a browser on a public origin may not fetch a local
// address itself, so Playwright fetches them from the dev server instead.
const DIST_FILES: Record<string, string> = Object.fromEntries(
    PACKAGE_NAMES.flatMap((pkg) => [
        [`/ag-charts-${pkg}.js`, toPageUrl(`dev/ag-charts-${pkg}/dist/umd/ag-charts-${pkg}.js`)],
        [stylesheetPath(pkg), toPageUrl(`dev/ag-charts-${pkg}/dist/css/ag-charts-${pkg}.css`)],
    ])
);

// Sized from a same-origin stylesheet: a `style="…"` attribute is itself a `style-src` violation.
const PAGE_CSS = `
html, body { margin: 0; padding: 0; background: #fff; }
#myChart { width: 600px; height: 400px; }
`;

// Runs from `script-src 'self'`. The chart options arrive JSON-encoded in the query string; `--brand` is set
// through CSSOM, which `style-src` does not restrict.
const PAGE_SCRIPT = `
document.documentElement.style.setProperty('--brand', '${BRAND_BEFORE}');
window.__charts = [];
const encoded = new URLSearchParams(location.search).get('options');
if (encoded != null) {
    const container = document.getElementById('myChart');
    window.__charts.push(agCharts.AgCharts.create({ ...JSON.parse(encoded), container }));
}
`;

/** `stylesheet` is linked in `<head>`, so that it blocks rendering, as a static chart's page should. */
function pageHtml(enterprise: boolean, stylesheet: string | null) {
    return `<!doctype html>
<html lang="en">
    <head>
        <meta charset="UTF-8" />
        <title>CSP routed page</title>
        ${stylesheet == null ? '' : `<link rel="stylesheet" href="${stylesheet}" />`}
        <link rel="stylesheet" href="/page.css" />
    </head>
    <body>
        <div id="myChart"></div>
        <script src="/ag-charts-community.js"></script>
        ${enterprise ? '<script src="/ag-charts-enterprise.js"></script>' : ''}
        <script src="/page.js"></script>
    </body>
</html>`;
}

const CHART = '#myChart';
const BAR_DATA = [
    { month: 'Jan', sales: 162000 },
    { month: 'Feb', sales: 230000 },
    { month: 'Mar', sales: 302000 },
    { month: 'Apr', sales: 450000 },
    { month: 'May', sales: 800000 },
];
const BAR_SERIES = [{ type: 'bar', xKey: 'month', yKey: 'sales', yName: 'Sales' }];
const BAR_OPTIONS = { data: BAR_DATA, series: BAR_SERIES };
const MENU_ICON_URL = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="black" stroke-width="1.5"><path d="M12 17V3m-6 8 6 6 6-6M19 21H5"/></svg>'
)}`;
const LINE_DATA = Array.from({ length: 30 }, (_, i) => ({ age: 15 + i, hours: 40 + ((i * 7) % 23) }));

type Theme = 'ag-default' | 'ag-default-dark';
const THEMES: Theme[] = ['ag-default', 'ag-default-dark'];

/** A row of the visual case matrix. */
interface Row {
    name: string;
    enterprise: boolean;
    options: Record<string, unknown>;
    /** Drives the chart into the state under test, then asserts what must hold in every mode. */
    arrange: (page: Page) => Promise<void>;
}

const ROWS: Row[] = [
    {
        name: 'tooltip',
        enterprise: false,
        options: BAR_OPTIONS,
        async arrange(page) {
            await page.keyboard.press('Tab');
            await waitForAllChartUpdates(page);
            await expect(page.locator(SELECTORS.tooltip)).toHaveCount(1);
            await expect(page.locator(SELECTORS.tooltip)).toContainText('Jan');
        },
    },
    {
        name: 'toolbar',
        enterprise: true,
        options: {
            data: LINE_DATA,
            series: [{ type: 'line', xKey: 'age', yKey: 'hours' }],
            axes: { x: { type: 'number' }, y: { type: 'number' } },
            zoom: { enabled: true, buttons: { visible: 'always' } },
            ranges: {
                enabled: true,
                buttons: [
                    { label: 'Early', value: [15, 25] },
                    { label: 'Late', value: [35, 44] },
                    { label: 'All', value: undefined },
                ],
            },
        },
        async arrange(page) {
            await expect(page.locator('.ag-charts-toolbar__icon').first()).toBeVisible();
            // An enterprise-only rule, so the enterprise CSS has applied and not only the community CSS.
            await expect(page.locator('.ag-charts-zoom-buttons')).toHaveCSS('justify-content', 'center');
            // Every toolbar button shares the one `:hover` rule, so hovering one puts the hover colours in the image.
            await page.locator('.ag-charts-toolbar__button', { hasText: 'Early' }).hover();
            await waitForAllChartUpdates(page);
        },
    },
    {
        name: 'context-menu',
        enterprise: true,
        options: {
            data: BAR_DATA,
            series: BAR_SERIES,
            zoom: { enabled: true },
            contextMenu: { enabled: true, items: [{ label: 'Export', iconUrl: MENU_ICON_URL }, 'defaults'] },
        },
        async arrange(page) {
            await page.locator(SELECTORS.canvasCenter).click({ button: 'right' });
            await expect(page.locator('.ag-charts-context-menu')).toBeVisible();
            await expect(page.locator('.ag-charts-context-menu__item').first()).toBeVisible();
            await expect(page.locator('.ag-charts-context-menu img').first()).toBeVisible();
        },
    },
    {
        name: 'loading-overlay',
        enterprise: false,
        options: { loading: true, series: BAR_SERIES },
        async arrange(page) {
            await expect(page.locator('.ag-charts-overlay--loading')).toBeVisible();
            // The spinner's keyframes must reach the page, or the matrix would not animate.
            await expect.poll(() => runningAnimationNames(page)).toContain('ag-charts-loading-matrix');
        },
    },
];

/** A bar chart whose fill follows `--brand`, with the animation off so a repaint is a single frame. */
const CSS_VARIABLE_OPTIONS = {
    animation: { enabled: false },
    legend: { enabled: false },
    data: BAR_DATA,
    series: [{ type: 'bar', xKey: 'month', yKey: 'sales', fill: 'var(--brand)', stroke: 'var(--brand)' }],
};

const CSS_VARIABLE_ROW: Row = {
    name: 'css-variable',
    enterprise: false,
    options: CSS_VARIABLE_OPTIONS,
    arrange: repaintFirstBar,
};

function withTheme(options: Record<string, unknown>, theme: Theme, mode: Mode) {
    return { theme, ...mode.options, ...options };
}

/** What the page script and the init script put on `window`. */
interface PageWindow {
    agCharts: any;
    __charts: { waitForUpdate(): Promise<void> }[];
    __cspViolations: string[];
    __addedStyles: string[];
    __watchStyles: (root: Node) => void;
}

async function runningAnimationNames(page: Page): Promise<string[]> {
    return page.evaluate(() =>
        document
            .getAnimations()
            .map((a) => (a as CSSAnimation).animationName)
            .filter((n) => n != null)
    );
}

async function fetchDistFile(page: Page, url: string) {
    const response = await page.request.get(url);
    // An error page served in its place would only surface as a missing global or an unstyled chart.
    expect(response.ok(), `HTTP ${response.status()} for ${url}: is the build present?`).toBe(true);
    return response.text();
}

/** Serves the routed page. The CSP header is chosen by the request's `csp` query parameter. */
async function routeOrigin(page: Page) {
    await page.route(`${ORIGIN}/**`, async (route) => {
        const url = new URL(route.request().url());
        const csp = url.searchParams.get('csp') ?? undefined;
        const headers: Record<string, string> = csp == null ? {} : { 'Content-Security-Policy': csp };

        const distFile = DIST_FILES[url.pathname];
        if (distFile != null) {
            let body = await fetchDistFile(page, distFile);
            const version = url.searchParams.get('version');
            if (version != null) {
                body = body.replace(/(--ag-charts-css-version:\s*)(["'])[^"']*\2/, `$1$2${version}$2`);
            }
            const contentType = url.pathname.endsWith('.css') ? 'text/css' : 'text/javascript';
            return route.fulfill({ contentType, headers, body });
        }
        switch (url.pathname) {
            case '/page.css':
                return route.fulfill({ contentType: 'text/css', headers, body: PAGE_CSS });
            case '/page.js':
                return route.fulfill({ contentType: 'text/javascript', headers, body: PAGE_SCRIPT });
            default:
                return route.fulfill({
                    contentType: 'text/html',
                    headers,
                    body: pageHtml(url.searchParams.get('enterprise') === '1', url.searchParams.get('stylesheet')),
                });
        }
    });
}

interface RenderOptions {
    mode: Mode;
    enterprise: boolean;
    /** The chart options; omit to load the page with no chart. */
    options?: Record<string, unknown>;
    csp?: string;
    /** The stylesheet the page links, or `null` for none. Defaults to what the mode links. */
    stylesheet?: string | null;
}

async function render(page: Page, params: RenderOptions) {
    const { mode, enterprise, options, csp = mode.csp } = params;
    const modeStylesheet = mode.linksStylesheet ? stylesheetPath(enterprise ? 'enterprise' : 'community') : null;
    const { stylesheet = modeStylesheet } = params;

    const query = new URLSearchParams();
    if (csp != null) query.set('csp', csp);
    if (enterprise) query.set('enterprise', '1');
    if (stylesheet != null) query.set('stylesheet', stylesheet);
    if (options != null) query.set('options', JSON.stringify(options));

    const response = await page.goto(`${ORIGIN}/?${query.toString()}`);
    // Without this, a route that stopped sending the header would turn every policy mode into Base unnoticed.
    expect(response?.headers()['content-security-policy'], 'policy enforced on the page').toBe(csp);
    if (options != null) {
        await expect(page.locator(`${CHART} canvas`).first()).toBeVisible();
        await waitForAllChartUpdates(page);
    }
}

async function violations(page: Page): Promise<string[]> {
    return page.evaluate(() => (window as unknown as PageWindow).__cspViolations);
}

/** Every `<style>` element added since the page started to load, in the document and in watched shadow roots. */
async function addedStyles(page: Page): Promise<string[]> {
    return page.evaluate(() => (window as unknown as PageWindow).__addedStyles);
}

/**
 * Creates a further chart, in a container of its own or in a new shadow root, and waits for its first update.
 * `stylesheet` is linked inside the shadow root first, as the document's stylesheets do not reach into it.
 */
async function createChart(
    page: Page,
    options: Record<string, unknown>,
    { shadow = false, stylesheet }: { shadow?: boolean; stylesheet?: string } = {}
) {
    await page.evaluate(
        async ({ chartOptions, inShadow, shadowStylesheet }) => {
            const win = window as unknown as PageWindow;
            const host = document.body.appendChild(document.createElement('div'));
            const root = inShadow ? host.attachShadow({ mode: 'open' }) : host;
            if (inShadow) win.__watchStyles(root);
            if (shadowStylesheet != null) {
                const link = document.createElement('link');
                link.rel = 'stylesheet';
                link.href = shadowStylesheet;
                const loaded = new Promise((resolve, reject) => {
                    link.onload = resolve;
                    link.onerror = reject;
                });
                root.appendChild(link);
                await loaded;
            }
            const container = root.appendChild(document.createElement('div'));
            // Through CSSOM, as a `style` attribute is a violation.
            container.style.width = '600px';
            container.style.height = '400px';
            const chart = win.agCharts.AgCharts.create({ ...chartOptions, container });
            win.__charts.push(chart);
            await chart.waitForUpdate();
        },
        { chartOptions: options, inShadow: shadow, shadowStylesheet: stylesheet }
    );
}

/** Lets the charts' updates, and the stylesheet re-check that rides on one, finish. */
async function settle(page: Page) {
    await page.evaluate(async () => {
        await Promise.all((window as unknown as PageWindow).__charts.map((chart) => chart.waitForUpdate()));
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
}

/** Every `<style>` element in the document must carry the page's nonce. */
async function expectNonceOnInjectedStyles(page: Page) {
    const nonces = await page.evaluate(() => Array.from(document.querySelectorAll('style'), (el) => el.nonce));
    expect(nonces.length).toBeGreaterThan(0);
    // Read the IDL property, not the attribute: browsers empty the `nonce` content attribute once inserted.
    expect(nonces.filter((n) => n !== NONCE)).toEqual([]);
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

/** Lets a licence watermark play out, so that it is gone before pixels are taken. */
async function settleWatermark(page: Page) {
    await page.evaluate(() => {
        for (const el of document.querySelectorAll('.ag-watermark')) {
            el.getAnimations().forEach((a) => a.finish());
        }
    });
    await expect(page.locator('.ag-watermark')).toHaveCount(0);
}

function decode(buffer: Buffer) {
    return PNG.sync.read(buffer);
}

/** Fails on any differing pixel, anti-aliased ones included: a missing font or border moves exactly those. */
function expectPixelIdentical(actual: Buffer, reference: Buffer, label: string) {
    const a = decode(reference);
    const b = decode(actual);
    expect({ label, width: b.width, height: b.height }).toEqual({ label, width: a.width, height: a.height });

    // A chart that failed to render would be uniform in both modes and compare equal.
    expect(
        new Set(Array.from({ length: a.width * a.height }, (_, i) => a.data.readUInt32LE(i * 4))).size
    ).toBeGreaterThan(1);

    const differing = pixelmatch(a.data, b.data, null, a.width, a.height, { threshold: 0, includeAA: true });
    expect(differing, `${label}: pixels differing from Base`).toBe(0);
}

const SCREENSHOT = { animations: 'disabled' } as const;

/** Renders the row in every mode, stores only Base as a baseline and requires the other modes to match it. */
async function compareModesWithBase(page: Page, row: Row, theme: Theme) {
    async function capture(modeName: ModeName) {
        const mode = MODES[modeName];
        await render(page, { mode, enterprise: row.enterprise, options: withTheme(row.options, theme, mode) });
        await row.arrange(page);
        if (row.enterprise) await settleWatermark(page);

        const chart = page.locator(CHART);
        if (modeName === 'base') {
            await expect(chart).toHaveScreenshot(`${row.name}-${theme}.png`);
        }
        const buffer = await chart.screenshot(SCREENSHOT);
        expect(await violations(page), `${modeName} CSP violations`).toEqual([]);
        if (modeName === 'nonce') {
            await expectNonceOnInjectedStyles(page);
        } else if (modeName === 'static') {
            expect(await addedStyles(page), 'style elements added in static mode').toEqual([]);
        }
        return buffer;
    }

    const base = await capture('base');
    for (const modeName of ['nonce', 'static'] as const) {
        const buffer = await capture(modeName);
        expectPixelIdentical(buffer, base, `${row.name} (${theme}) in ${modeName} mode`);
    }
}

/** Changes `--brand`, then waits for the pixel at the first bar's centre to take the new colour. */
async function repaintFirstBar(page: Page) {
    const centre = await firstBarCentre(page, BRAND_BEFORE_RGB);
    expect(centre, 'first bar in the initial colour').toBeDefined();

    await page.evaluate((v) => document.documentElement.style.setProperty('--brand', v), BRAND_AFTER);
    await waitForAllChartUpdates(page);

    await expect
        .poll(
            async () => {
                const pixel = await pixelAt(page, centre!);
                return pixel.every((c, k) => Math.abs(c - BRAND_AFTER_RGB[k]) <= COLOUR_TOLERANCE);
            },
            { message: 'first bar repaints in the new colour' }
        )
        .toBe(true);
}

/** The first chart canvas on the page; a locator pierces open shadow roots, so it also finds one there. */
const firstCanvas = (page: Page) => page.locator('canvas').first();

/** The centre, in device pixels, of the left-most region of `rgb` on the chart's canvas. */
async function firstBarCentre(page: Page, rgb: readonly number[]) {
    return firstCanvas(page).evaluate(
        (canvas: HTMLCanvasElement, { target, tolerance }) => {
            const { width, height } = canvas;
            const { data } = canvas.getContext('2d')!.getImageData(0, 0, width, height);
            const near = (x: number, y: number) => {
                const i = (y * width + x) * 4;
                return target.every((c, k) => Math.abs(data[i + k] - c) <= tolerance);
            };
            const columns: number[] = [];
            for (let x = 0; x < width; x++) {
                let any = false;
                for (let y = 0; y < height && !any; y++) any = near(x, y);
                if (any) columns.push(x);
                else if (columns.length > 0) break;
            }
            if (columns.length === 0) return undefined;
            const [x0, x1] = [columns[0], columns[columns.length - 1]];
            let [y0, y1] = [height, -1];
            for (let y = 0; y < height; y++) {
                for (let x = x0; x <= x1; x++) {
                    if (near(x, y)) {
                        y0 = Math.min(y0, y);
                        y1 = Math.max(y1, y);
                    }
                }
            }
            return { x: Math.round((x0 + x1) / 2), y: Math.round((y0 + y1) / 2) };
        },
        { target: [...rgb], tolerance: COLOUR_TOLERANCE }
    );
}

async function pixelAt(page: Page, point: { x: number; y: number }) {
    return firstCanvas(page).evaluate(
        (canvas: HTMLCanvasElement, { x, y }) =>
            Array.from(canvas.getContext('2d')!.getImageData(x, y, 1, 1).data.slice(0, 3)),
        point
    );
}

const SPARKLINE_COUNT = 10;
const SPARKLINE_OPTIONS = {
    ...STATIC_OPTIONS,
    type: 'line',
    width: 200,
    height: 30,
    minWidth: 0,
    minHeight: 0,
    background: { visible: false },
    xKey: 'x',
    yKey: 'y',
    data: Array.from({ length: 10 }, (_, x) => ({ x, y: (x * 7) % 11 })),
};

/** Creates static sparklines in detached cells, and lets their updates and deferred flush finish there. */
async function createDetachedSparklines(page: Page) {
    return page.evaluateHandle(
        async ({ count, options }) => {
            const win = window as unknown as PageWindow;
            const cells = Array.from({ length: count }, () => {
                const cell = document.createElement('div');
                cell.style.width = `${options.width}px`;
                cell.style.height = `${options.height}px`;
                win.__charts.push(win.agCharts.AgCharts.__createSparkline({ ...options, container: cell }));
                return cell;
            });
            await Promise.all(win.__charts.map((chart) => chart.waitForUpdate()));
            // One more macrotask, so that the flush has run while the cells are detached.
            await new Promise((resolve) => setTimeout(resolve));
            return cells;
        },
        { count: SPARKLINE_COUNT, options: SPARKLINE_OPTIONS }
    );
}

/** Attaches the cells after their updates have settled, so that no further update is pending to notice it. */
async function attachSparklines(page: Page, cells: JSHandle<HTMLElement[]>) {
    await cells.evaluate((els) => document.body.append(...els));
    const visibleCanvases = () =>
        cells.evaluate(
            (els) =>
                els
                    .flatMap((el) => Array.from(el.querySelectorAll('canvas')))
                    .filter((canvas) => getComputedStyle(canvas).visibility === 'visible').length
        );
    await expect.poll(visibleCanvases).toBe(SPARKLINE_COUNT);
    await settle(page);
}

/** Registered before any page script, so a violation during the first parse is still seen. */
function setupRoutedOrigin() {
    test.beforeEach(async ({ page }) => {
        await page.addInitScript(() => {
            const win = window as unknown as PageWindow;
            const seen: string[] = [];
            win.__cspViolations = seen;
            document.addEventListener('securitypolicyviolation', (e) => {
                seen.push(`${e.violatedDirective} ${e.blockedURI} ${e.sample}`.trim());
            });
            const added: string[] = [];
            win.__addedStyles = added;
            const observer = new MutationObserver((records) => {
                for (const node of records.flatMap((r) => Array.from(r.addedNodes))) {
                    if (!(node instanceof Element)) continue;
                    for (const el of [node, ...Array.from(node.querySelectorAll('style'))]) {
                        if (el.localName === 'style') added.push(el.outerHTML.slice(0, 120));
                    }
                }
            });
            win.__watchStyles = (root) => observer.observe(root, { childList: true, subtree: true });
            win.__watchStyles(document);
        });
        await routeOrigin(page);
    });
}

test.describe('security: routed origin', () => {
    setupIntrinsicAssertions(test);
    setupRoutedOrigin();

    test.describe('visual cases: nonce and static match Base', () => {
        for (const theme of THEMES) {
            for (const row of ROWS) {
                test(`${row.name} (${theme})`, async ({ page, browserName }) => {
                    test.skip(browserName !== 'chromium', 'Screenshots run in Chromium only');
                    await compareModesWithBase(page, row, theme);
                });
            }
        }
    });

    test.describe('licence watermark', () => {
        for (const modeName of MODE_NAMES) {
            test(`displays in ${modeName} mode`, async ({ page, browserName }) => {
                test.skip(browserName !== 'chromium', 'Chromium only: outside it the spec runs the repaint cases');
                const mode = MODES[modeName];
                await holdWatermarkFade(page);
                await render(page, {
                    mode,
                    enterprise: true,
                    options: withTheme(BAR_OPTIONS, 'ag-default', mode),
                });

                // No screenshot: animations fast-forward in one, ending the fade and removing the watermark.
                const watermark = page.locator('.ag-watermark');
                await expect(watermark).toBeVisible();
                const style = await watermark.evaluate((el) => {
                    const own = getComputedStyle(el);
                    const logo = getComputedStyle(el, '::before');
                    return {
                        position: own.position,
                        fontFamily: own.fontFamily,
                        logo: logo.backgroundImage,
                        animations: el.getAnimations().map((a) => (a as CSSAnimation).animationName),
                    };
                });
                expect(style.position).toBe('absolute');
                expect(style.fontFamily).toContain('Impact');
                expect(style.logo).toContain('data:image/svg+xml');
                expect(style.animations).toContain('ag-watermark-fadeout');

                // Removed from the DOM once its fade-out ends.
                await settleWatermark(page);
                expect(await violations(page)).toEqual([]);
                if (modeName === 'static') {
                    expect(await addedStyles(page)).toEqual([]);
                }
            });
        }
    });

    test.describe('CSS-variable colour', () => {
        for (const modeName of MODE_NAMES) {
            // Reads the canvas, not a screenshot, so that it also runs in Firefox and WebKit.
            test(`repaints when --brand changes in ${modeName} mode`, async ({ page }) => {
                const mode = MODES[modeName];
                await render(page, {
                    mode,
                    enterprise: false,
                    options: withTheme(CSS_VARIABLE_OPTIONS, 'ag-default', mode),
                });

                await repaintFirstBar(page);

                // A registered `<color>` property resolves to rgb(); an unregistered one returns the hex text.
                const registered = await page.evaluate(() =>
                    getComputedStyle(document.getElementById('myChart')!).getPropertyValue('--brand').trim()
                );
                expect(registered).toBe(`rgb(${BRAND_AFTER_RGB.join(', ')})`);

                expect(await violations(page)).toEqual([]);
                if (modeName === 'static') {
                    // Registered through `CSS.registerProperty`, so there is no `style[data-variable-name]` either.
                    expect(await addedStyles(page)).toEqual([]);
                }
            });
        }

        test('looks the same in nonce and static modes as in Base', async ({ page, browserName }) => {
            test.skip(browserName !== 'chromium', 'Screenshots run in Chromium only');
            await compareModesWithBase(page, CSS_VARIABLE_ROW, 'ag-default');
        });
    });

    test.describe('without an injecting chart', () => {
        test('Playwright screenshots add no style element and trigger no violation under style-src self', async ({
            page,
            browserName,
        }) => {
            test.skip(browserName !== 'chromium', 'Screenshots run in Chromium only');

            await render(page, { mode: MODES.base, enterprise: false, csp: STRICT_CSP });

            await page.locator(CHART).screenshot(SCREENSHOT);
            await page.screenshot(SCREENSHOT);

            expect(await violations(page)).toEqual([]);
            expect(await addedStyles(page)).toEqual([]);
        });
    });

    test.describe('packaged stylesheets', () => {
        for (const pkg of PACKAGE_NAMES) {
            test(`the ${pkg} stylesheet is the text a Base chart injects`, async ({ page, browserName }) => {
                test.skip(browserName !== 'chromium', 'Chromium only: it compares build output');
                await render(page, { mode: MODES.base, enterprise: pkg === 'enterprise', options: BAR_OPTIONS });

                const injected = await page.evaluate(() =>
                    Array.from(document.querySelectorAll('style[data-ag-charts]'), (el) => ({
                        id: el.getAttribute('data-ag-charts'),
                        css: el.textContent,
                    }))
                );
                const packages = pkg === 'community' ? ['community'] : ['community', 'enterprise'];
                expect(injected.map(({ id }) => id)).toEqual(packages.map((name) => `ag-charts-${name}`));

                const served = await fetchDistFile(page, DIST_FILES[stylesheetPath(pkg)]);
                expect(served).toBe(injected.map(({ css }) => css).join('\n'));
            });
        }
    });

    test('mixed modes: a static chart beside an injecting one adds no style element', async ({ page }) => {
        // No stylesheet is linked: the injected copy has to satisfy the static chart's check, or it would warn.
        const mode = MODES.nonce;
        await render(page, { mode, enterprise: true, options: withTheme(BAR_OPTIONS, 'ag-default', mode) });
        await expectNonceOnInjectedStyles(page);
        const injected = await addedStyles(page);

        // With a CSS-variable colour, for which an injecting chart would add an `@property` style of its own.
        await createChart(page, { ...CSS_VARIABLE_OPTIONS, ...STATIC_OPTIONS });
        await settle(page);

        expect(await violations(page)).toEqual([]);
        expect(await addedStyles(page)).toEqual(injected);
    });

    test('a static chart in a shadow root is styled by a stylesheet linked there, and repaints', async ({ page }) => {
        await render(page, { mode: MODES.static, enterprise: true });
        await createChart(page, withTheme(CSS_VARIABLE_OPTIONS, 'ag-default', MODES.static), {
            shadow: true,
            stylesheet: stylesheetPath('enterprise'),
        });
        await settle(page);

        // The document's stylesheet does not reach into the shadow root, so only the one linked there positions it.
        await expect(page.locator('.ag-charts-wrapper')).toHaveCSS('position', 'relative');
        await repaintFirstBar(page);

        expect(await violations(page)).toEqual([]);
        expect(await addedStyles(page)).toEqual([]);
    });

    test('detached sparklines attached after settling add no style element', async ({ page }) => {
        await render(page, { mode: MODES.static, enterprise: true });
        await attachSparklines(page, await createDetachedSparklines(page));

        expect(await violations(page)).toEqual([]);
        expect(await addedStyles(page)).toEqual([]);
    });

    test('nonce mode: every injected style carries the nonce and nothing is blocked', async ({ page }) => {
        // Runs in every browser: no screenshot, only the policy and the nonce.
        const mode = MODES.nonce;
        await render(page, {
            mode,
            enterprise: false,
            options: withTheme(BAR_OPTIONS, 'ag-default', mode),
        });
        await expectNonceOnInjectedStyles(page);
        expect(await violations(page)).toEqual([]);
    });
});

const missingStylesheet = (pkg: PackageName) =>
    `AG Charts - injectStyles is false, but the AG Charts stylesheet is not loaded. Add ag-charts-${pkg}/css/ag-charts-${pkg}.css to the page.`;

// The cases that expect a warning. Everywhere else, any console warning or error fails the test.
test.describe('security: routed origin static-mode warnings', () => {
    setupIntrinsicAssertions(test, {
        ignoreConsolePatterns: [
            'loadGoogleFonts has no effect when injectStyles is false',
            'but the AG Charts stylesheet is not loaded',
            'the loaded AG Charts stylesheet is version',
        ],
    });
    setupRoutedOrigin();
    const logs = createConsoleLogs();
    const options = withTheme(BAR_OPTIONS, 'ag-default', MODES.static);

    /** The console holds exactly `warnings`, both when they arrive and after the charts have settled again. */
    async function expectWarnings(page: Page, warnings: string[]) {
        await logs.expectLogs(warnings);
        await settle(page);
        expect(logs.getLogs()).toEqual(warnings);
    }

    const MISSING: { name: string; pkg: PackageName; linked: PackageName | null }[] = [
        { name: 'a community chart with no stylesheet', pkg: 'community', linked: null },
        { name: 'an enterprise chart with no stylesheet', pkg: 'enterprise', linked: null },
        { name: 'an enterprise chart with only the community stylesheet', pkg: 'enterprise', linked: 'community' },
    ];

    for (const { name, pkg, linked } of MISSING) {
        test(`${name} warns once per root and injects nothing`, async ({ page }) => {
            const stylesheet = linked == null ? null : stylesheetPath(linked);
            await render(page, { mode: MODES.static, enterprise: pkg === 'enterprise', stylesheet, options });
            await createChart(page, options);
            await createChart(page, options, { shadow: true });
            await settle(page);

            // The community rules position the wrapper, so with no stylesheet it stays unstyled.
            await expect(page.locator(`${CHART} .ag-charts-wrapper`)).toHaveCSS(
                'position',
                linked == null ? 'static' : 'relative'
            );
            expect(await violations(page)).toEqual([]);
            expect(await addedStyles(page)).toEqual([]);
            // One for the document, which two of the charts share, and one for the shadow root.
            await expectWarnings(page, [missingStylesheet(pkg), missingStylesheet(pkg)]);
        });
    }

    test('detached sparklines with no stylesheet warn once, and only when attached', async ({ page }) => {
        await render(page, { mode: MODES.static, enterprise: true, stylesheet: null });
        const cells = await createDetachedSparklines(page);
        expect(logs.getLogs(), 'a detached container is never checked').toEqual([]);

        await attachSparklines(page, cells);

        expect(await violations(page)).toEqual([]);
        expect(await addedStyles(page)).toEqual([]);
        await expectWarnings(page, [missingStylesheet('enterprise')]);
    });

    test('loadGoogleFonts loads no fonts and warns once', async ({ page, browserName }) => {
        test.skip(browserName !== 'chromium', 'Chromium only: outside it, only the missing-stylesheet warning runs');
        const fontRequests: string[] = [];
        page.on('request', (request) => {
            if (/fonts\.(googleapis|gstatic)\.com/.test(request.url())) fontRequests.push(request.url());
        });
        const axes = {
            x: { type: 'category', label: { fontFamily: { googleFont: 'Orbitron' } } },
            y: { type: 'number' },
        };
        await render(page, {
            mode: MODES.static,
            enterprise: true,
            options: { ...options, axes, loadGoogleFonts: true },
        });
        await settle(page);

        expect(await violations(page)).toEqual([]);
        expect(await addedStyles(page)).toEqual([]);
        expect(fontRequests).toEqual([]);
        await expectWarnings(page, [
            "AG Charts - loadGoogleFonts has no effect when injectStyles is false. Load the fonts from the page's own stylesheet.",
        ]);
    });

    test('a stylesheet of another version warns once per root', async ({ page, browserName }) => {
        test.skip(browserName !== 'chromium', 'Chromium only: outside it, only the missing-stylesheet warning runs');
        const stale = '0.0.0';
        const stylesheet = `${stylesheetPath('enterprise')}?version=${stale}`;
        await render(page, { mode: MODES.static, enterprise: true, stylesheet, options });
        await createChart(page, options);
        await settle(page);
        const version = await page.evaluate(() => (window as unknown as PageWindow).agCharts.VERSION as string);

        expect(await violations(page)).toEqual([]);
        expect(await addedStyles(page)).toEqual([]);
        await expectWarnings(page, [
            `AG Charts - the loaded AG Charts stylesheet is version ${stale}, but AG Charts is version ${version}. Load the stylesheet that matches this version.`,
        ]);
    });
});

// Positive control: a blocked `<style>` must reach the listener, or every "no violations" assertion proves nothing.
test.describe('security: routed origin policy is enforced', () => {
    setupIntrinsicAssertions(test, {
        ignoreConsolePatterns: ['violates the following Content Security Policy directive'],
    });
    setupRoutedOrigin();

    test('an un-nonced style element is reported as a style-src-elem violation', async ({ page, browserName }) => {
        test.skip(browserName !== 'chromium', 'The ignored console wording is Chromium-specific');
        await render(page, { mode: MODES.base, enterprise: false, csp: STRICT_CSP });

        await page.evaluate(() => {
            const style = document.createElement('style');
            style.textContent = 'body { margin: 1px; }';
            document.head.appendChild(style);
        });

        await expect.poll(() => violations(page)).toEqual([expect.stringContaining('style-src-elem')]);
        // The same control for the `<style>` recorder.
        expect(await addedStyles(page)).toHaveLength(1);
    });
});
