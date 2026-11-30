import type { Page } from '@playwright/test';

type StyleScope = 'document' | 'shadow-root';

export interface StyleInsertionViolation {
    id: string;
    scope: StyleScope;
    count: number;
    url: string;
    key: string;
}

type StyleInsertionAllowance =
    | { kind: 'per-chart-in-shadow-root'; reason: string }
    | {
          kind: 'example';
          page: string;
          example: string;
          id: string;
          scope: StyleScope;
          maxCount: number;
          reason: string;
      };

/** Every known exception to the one-insertion-per-scope rule, each with the reason it is by design or tolerated. */
const STYLE_INSERTION_ALLOWLIST: StyleInsertionAllowance[] = [
    {
        kind: 'per-chart-in-shadow-root',
        reason: 'DOMManager.addStyles puts one copy in each chart in a shadow root, as the document head is outside it, so a shadow root is counted per parent element (see sparkline-detached-styles.spec.ts).',
    },
    {
        kind: 'example',
        page: 'themes-e2e',
        example: 'css-variables-shadow-root',
        id: 'ag-charts-community',
        scope: 'shadow-root',
        maxCount: 2,
        reason: 'The chart moves out of the shadow root, which removes its copy, and back in, which needs it again.',
    },
    {
        kind: 'example',
        page: 'themes-e2e',
        example: 'css-variables-attach',
        id: 'ag-charts-community',
        scope: 'document',
        maxCount: 2,
        reason: 'Known defect: a chart created in a detached container copies its stylesheet into its own tree, which is inserted on attach although the head already holds it.',
    },
    {
        kind: 'example',
        page: 'themes-e2e',
        example: 'css-variables-attach',
        id: 'ag-charts-community',
        scope: 'shadow-root',
        maxCount: 2,
        reason: 'Known defect: a chart created in a detached container and attached into a shadow root inserts its own copy, then removes and re-adds it.',
    },
    {
        kind: 'example',
        page: 'layout-test',
        example: 'layout-detached-shadow-dom',
        id: 'ag-charts-community',
        scope: 'shadow-root',
        maxCount: 2,
        reason: 'Known defect: as css-variables-attach, a chart created detached and attached into a shadow root removes and re-adds its copy.',
    },
];

const BINDING = '__agReportStyleInsertion';
const GLOBAL = '__agStyleInsertionCheck';

interface InitArgs {
    binding: string;
    global: string;
    perChartInShadowRoot: boolean;
}

// Serialised into every frame by addInitScript, so it must not reference anything outside its body.
function initStyleInsertionCheck({ binding, global, perChartInShadowRoot }: InitArgs) {
    const selector = 'style[data-ag-charts]';
    const docToken = Math.random().toString(36).slice(2);
    const keys = new WeakMap<Node, string>();
    let counts = new WeakMap<Node, Map<string, number>>();
    const violations = new Map<string, StyleInsertionViolation>();
    let nextKey = 0;

    const count = (root: Document | ShadowRoot, style: Element, parent: Node | null) => {
        const id = style.getAttribute('data-ag-charts') ?? '';
        const inShadow = root instanceof ShadowRoot;
        const scopeNode = inShadow && perChartInShadowRoot && parent != null ? parent : root;
        let byId = counts.get(scopeNode);
        if (byId == null) {
            byId = new Map();
            counts.set(scopeNode, byId);
        }
        const total = (byId.get(id) ?? 0) + 1;
        byId.set(id, total);
        if (total < 2) return;

        let key = keys.get(scopeNode);
        if (key == null) {
            key = `${docToken}:${nextKey++}`;
            keys.set(scopeNode, key);
        }
        const violation: StyleInsertionViolation = {
            id,
            scope: inShadow ? 'shadow-root' : 'document',
            count: total,
            url: location.href,
            key,
        };
        violations.set(`${key}|${id}`, violation);
        (window as any)[binding]?.(violation);
    };

    // A node removed from the observed tree stays observed until the callback, so the record's target decides the scope.
    // De-duplicated per batch: a style inserted into a just-inserted element is both a descendant and an added node.
    const observe = (root: Document | ShadowRoot) => {
        new MutationObserver((records) => {
            const seen = new Set<Element>();
            for (const record of records) {
                if (record.target.getRootNode() !== root) continue;
                for (const node of Array.from(record.addedNodes) as Element[]) {
                    if (node.nodeType !== Node.ELEMENT_NODE) continue;
                    if (node.matches(selector) && !seen.has(node)) {
                        seen.add(node);
                        count(root, node, record.target);
                    }
                    for (const style of Array.from(node.querySelectorAll(selector))) {
                        if (seen.has(style)) continue;
                        seen.add(style);
                        count(root, style, style.parentNode ?? node);
                    }
                }
            }
        }).observe(root, { childList: true, subtree: true });
    };

    // A document observer does not see into shadow trees.
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const attachShadow = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (this: Element, init: ShadowRootInit) {
        const shadowRoot = attachShadow.call(this, init);
        observe(shadowRoot);
        return shadowRoot;
    };
    observe(document);

    (window as any)[global] = {
        violations: () => Array.from(violations.values()),
        clear: () => {
            violations.clear();
            counts = new WeakMap();
        },
    };
}

function isAllowed(violation: StyleInsertionViolation) {
    const { pathname } = new URL(violation.url);
    return STYLE_INSERTION_ALLOWLIST.some(
        (entry) =>
            entry.kind === 'example' &&
            `${pathname}/`.includes(`/${entry.page}/examples/${entry.example}/`) &&
            entry.id === violation.id &&
            entry.scope === violation.scope &&
            violation.count <= entry.maxCount
    );
}

export interface StyleInsertionCheck {
    violations(): Promise<StyleInsertionViolation[]>;
    clear(): Promise<void>;
    assertNoViolations(): Promise<void>;
}

const checks = new WeakMap<Page, StyleInsertionCheck>();

export function getStyleInsertionCheck(page: Page) {
    const check = checks.get(page);
    if (check == null) throw new Error('The style insertion check is installed by the page fixture in e2e/fixture.ts');
    return check;
}

/**
 * Fails a test that inserts a `style[data-ag-charts]` stylesheet more than once into one document or shadow
 * root. Pages created outside the `page` fixture, and declarative shadow DOM, are not covered.
 */
export async function installStyleInsertionCheck(page: Page): Promise<StyleInsertionCheck> {
    const reported = new Map<string, StyleInsertionViolation>();
    const add = (violation: StyleInsertionViolation) => {
        const key = `${violation.key}|${violation.id}`;
        if ((reported.get(key)?.count ?? 0) < violation.count) {
            reported.set(key, violation);
        }
    };

    const eachFrame = async <T>(fn: (global: string) => T) => {
        if (page.isClosed()) return [];
        // Frames can detach or navigate mid-read; the binding has already reported what they held.
        return Promise.all(page.frames().map((frame) => frame.evaluate(fn, GLOBAL).catch(() => undefined)));
    };

    // The binding reports from documents that later navigate away; reading every frame at the end
    // picks up reports still in flight.
    await page.exposeBinding(BINDING, (_source, violation: StyleInsertionViolation) => add(violation));
    await page.addInitScript(initStyleInsertionCheck, {
        binding: BINDING,
        global: GLOBAL,
        perChartInShadowRoot: STYLE_INSERTION_ALLOWLIST.some((entry) => entry.kind === 'per-chart-in-shadow-root'),
    });

    const check: StyleInsertionCheck = {
        async violations() {
            for (const frameViolations of await eachFrame(
                (global) => (window as any)[global]?.violations() as StyleInsertionViolation[] | undefined
            )) {
                frameViolations?.forEach(add);
            }
            return Array.from(reported.values()).filter((violation) => !isAllowed(violation));
        },
        async clear() {
            await eachFrame((global) => (window as any)[global]?.clear());
            reported.clear();
        },
        async assertNoViolations() {
            const violations = await check.violations();
            if (violations.length === 0) return;
            throw new Error(
                violations
                    .map(
                        ({ id, count, scope, url }) =>
                            `Charts stylesheet "${id}" inserted ${count} times into one ${scope} on ${url}; add an allowlist entry with a reason in e2e/style-insertion-check.ts only if this is by design`
                    )
                    .join('\n')
            );
        },
    };
    checks.set(page, check);
    return check;
}
