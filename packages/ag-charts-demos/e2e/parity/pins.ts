import type { BrowserContext, BrowserContextOptions, Route } from '@playwright/test';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// The environment pins every load of a demo shares, in the parity harness and the showcase
// benchmark (e2e/benchmark): context options, frozen CSS motion and replayed third-party responses.

// Pinned on both sides: date labels, number formats and hover behaviour all depend on these.
export const CONTEXT_OPTIONS: BrowserContextOptions = {
    locale: 'en-US',
    timezoneId: 'UTC',
    colorScheme: 'light',
    deviceScaleFactor: 1,
    hasTouch: false,
};

/**
 * Injected into every page before it loads: no CSS transitions or animations. The screenshot's own
 * `animations: 'disabled'` only acts at the moment it is taken; a transition started by the state's
 * last click (a button's hover colour) could otherwise be caught at different points on the two
 * sides. Both sides are frozen alike, and AG Charts animates in script, which `settle` waits out.
 */
export const FREEZE_MOTION_CSS = '*, *::before, *::after { transition: none !important; animation: none !important; }';

interface PinnedResponse {
    status: number;
    headers: Record<string, string>;
    body: Buffer;
}

/**
 * Third-party responses, fetched once per worker and replayed to every page after. The demos load
 * their web fonts from Google Fonts, which does not always answer the same stylesheet URL with the
 * same stylesheet: now and then it names other font files, and text drawn with them lands on
 * different pixels. Pinned here, the two sides of a comparison always get the same bytes. The
 * promise is stored, not its result, so the two sides loading at once share one fetch.
 */
const pinnedResponses = new Map<string, Promise<PinnedResponse>>();

const isThirdParty = (url: URL) => !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);

/**
 * Where a pinned response is kept on disk, when `cacheDir` is given. The benchmark runs each side in
 * a process of its own, so an in-memory pin alone would let the two sides get different bytes.
 */
const cacheFile = (cacheDir: string, url: string) =>
    join(cacheDir, `${createHash('sha256').update(url).digest('hex').slice(0, 24)}.json`);

async function fetchPinned(route: Route, cacheDir: string | undefined): Promise<PinnedResponse> {
    const url = route.request().url();
    const file = cacheDir == null ? undefined : cacheFile(cacheDir, url);
    if (file != null && existsSync(file)) {
        const stored = JSON.parse(readFileSync(file, 'utf8'));
        return { status: stored.status, headers: stored.headers, body: Buffer.from(stored.body, 'base64') };
    }
    const response = await route.fetch();
    const pinned = { status: response.status(), headers: response.headers(), body: await response.body() };
    if (file != null && cacheDir != null && pinned.status === 200) {
        mkdirSync(cacheDir, { recursive: true });
        writeFileSync(file, JSON.stringify({ url, ...pinned, body: pinned.body.toString('base64') }));
    }
    return pinned;
}

async function replayPinned(route: Route, cacheDir: string | undefined) {
    const request = route.request();
    if (request.method() !== 'GET') return route.continue();
    const url = request.url();
    let pinned = pinnedResponses.get(url);
    if (!pinned) {
        pinned = fetchPinned(route, cacheDir);
        pinnedResponses.set(url, pinned);
    }
    let response: PinnedResponse;
    try {
        response = await pinned;
    } catch {
        // A failed fetch is not pinned: a later page fetches afresh. This page sees the failure.
        if (pinnedResponses.get(url) === pinned) pinnedResponses.delete(url);
        return route.abort('failed');
    }
    return route.fulfill(response);
}

/**
 * Freeze CSS motion and replay third-party responses in `context`. With `cacheDir`, the pinned
 * responses are also kept on disk and replayed from there by later processes.
 */
export async function applyPins(context: BrowserContext, cacheDir?: string) {
    await context.addInitScript((css) => {
        const style = document.createElement('style');
        style.textContent = css;
        const insert = () => (document.head ?? document.documentElement).append(style);
        // An init script can run before the document element exists, whatever the DOM types say.
        const root: HTMLElement | null = document.documentElement;
        if (root == null) document.addEventListener('DOMContentLoaded', insert, { once: true });
        else insert();
    }, FREEZE_MOTION_CSS);
    await context.route(isThirdParty, (route) => replayPinned(route, cacheDir));
}
