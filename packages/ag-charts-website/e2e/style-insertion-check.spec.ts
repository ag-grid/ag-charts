import { expect, test } from './fixture';
import { getStyleInsertionCheck } from './style-insertion-check';

const PAGE_URL = 'http://style-insertion-check.test/';

const cases: {
    name: string;
    insert: () => void | Promise<void>;
    expected: { id: string; scope: string; count: number }[];
}[] = [
    {
        name: 'a stylesheet inserted twice into the document head',
        insert: () => {
            for (let i = 0; i < 2; i++) {
                const style = document.createElement('style');
                style.setAttribute('data-ag-charts', 'ag-charts-community');
                document.head.append(style);
            }
        },
        expected: [{ id: 'ag-charts-community', scope: 'document', count: 2 }],
    },
    {
        name: 'a stylesheet inside each of two inserted elements',
        insert: () => {
            for (let i = 0; i < 2; i++) {
                const cell = document.createElement('div');
                cell.innerHTML = '<div><style data-ag-charts="x"></style></div>';
                document.body.append(cell);
            }
        },
        expected: [{ id: 'x', scope: 'document', count: 2 }],
    },
    {
        name: 'a stylesheet inserted and removed twice in one task',
        insert: () => {
            for (let i = 0; i < 2; i++) {
                const style = document.createElement('style');
                style.setAttribute('data-ag-charts', 'x');
                document.head.append(style);
                style.remove();
            }
        },
        expected: [{ id: 'x', scope: 'document', count: 2 }],
    },
    {
        name: 'one stylesheet node inserted, removed and inserted again in one task',
        insert: () => {
            const style = document.createElement('style');
            style.setAttribute('data-ag-charts', 'x');
            document.head.append(style);
            style.remove();
            document.head.append(style);
        },
        expected: [{ id: 'x', scope: 'document', count: 2 }],
    },
    {
        name: 'two stylesheets inserted into a container emptied and detached in the same task',
        insert: () => {
            const container = document.body.appendChild(document.createElement('div'));
            container.innerHTML = '<style data-ag-charts="x"></style><style data-ag-charts="x"></style>';
            container.replaceChildren();
            container.remove();
        },
        expected: [{ id: 'x', scope: 'document', count: 2 }],
    },
    {
        name: 'a stylesheet inserted into a container while it is briefly detached',
        insert: () => {
            const container = document.body.appendChild(document.createElement('div'));
            container.remove();
            container.innerHTML = '<style data-ag-charts="x"></style>';
            document.body.append(container);
        },
        expected: [],
    },
    {
        name: 'a stylesheet inserted twice into one parent in a shadow root',
        insert: () => {
            const shadowRoot = document.body.appendChild(document.createElement('div')).attachShadow({ mode: 'open' });
            const chart = shadowRoot.appendChild(document.createElement('div'));
            chart.innerHTML = '<style data-ag-charts="x"></style>';
            chart.append(chart.firstElementChild!.cloneNode());
        },
        expected: [{ id: 'x', scope: 'shadow-root', count: 2 }],
    },
    {
        name: 'one stylesheet per chart in a shadow root',
        insert: () => {
            const shadowRoot = document.body.appendChild(document.createElement('div')).attachShadow({ mode: 'open' });
            for (let i = 0; i < 2; i++) {
                shadowRoot.appendChild(document.createElement('div')).innerHTML = '<style data-ag-charts="x"></style>';
            }
        },
        expected: [],
    },
    {
        name: 'a stylesheet inserted into an element moved from the document into a shadow root',
        insert: () => {
            document.head.innerHTML = '<style data-ag-charts="x"></style>';
            const chart = document.body.appendChild(document.createElement('div'));
            const shadowRoot = document.body.appendChild(document.createElement('div')).attachShadow({ mode: 'open' });
            return new Promise<void>((resolve) =>
                setTimeout(() => {
                    shadowRoot.append(chart);
                    chart.innerHTML = '<style data-ag-charts="x"></style>';
                    resolve();
                })
            );
        },
        expected: [],
    },
    {
        name: 'a stylesheet inserted into an element inserted in the same task',
        insert: () => {
            const chart = document.body.appendChild(document.createElement('div'));
            const style = document.createElement('style');
            style.setAttribute('data-ag-charts', 'x');
            chart.append(style);
        },
        expected: [],
    },
];

test.describe('style insertion check', () => {
    test.skip(({ browserName }) => browserName !== 'chromium', 'Chromium only');

    test.beforeEach(async ({ page }) => {
        await page.route(PAGE_URL, (route) =>
            route.fulfill({ contentType: 'text/html', body: '<!DOCTYPE html><html><head></head><body></body></html>' })
        );
        await page.goto(PAGE_URL);
    });

    for (const { name, insert, expected } of cases) {
        test(`reports ${expected.length} violation(s) for ${name}`, async ({ page }) => {
            const check = getStyleInsertionCheck(page);
            await page.evaluate(insert);

            const violations = await check.violations();
            expect(violations.map(({ id, scope, count }) => ({ id, scope, count }))).toEqual(expected);

            await check.clear();
        });
    }
});
