import { createAlternativePageSchema } from '@ag-website-shared/components/decision-pages/alternativePageSchema';
import { createComparisonPageSchema } from '@ag-website-shared/components/decision-pages/comparisonPageSchema';
import type { AlternativePageSource, ComparisonPageContent } from '@ag-website-shared/components/decision-pages/types';
import chartsFeaturesMatrix from '@ag-website-shared/content/license-features/chartsFeaturesMatrix.json';
import { TECHNICAL_REVIEWER_KEYS } from '@ag-website-shared/utils/technicalReviewers';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { alternativePagePaths, decisionRelatedPages } from './decisionPages';

const CONTENT_DIR = fileURLToPath(new URL('../content/', import.meta.url));
const DOCS_DIR = join(CONTENT_DIR, 'docs');

const readPages = (dir: string) =>
    readdirSync(join(CONTENT_DIR, dir))
        .filter((file) => file.endsWith('.json'))
        .map((file) => ({
            slug: file.replace(/\.json$/, ''),
            json: JSON.parse(readFileSync(join(CONTENT_DIR, dir, file), 'utf8')),
        }));

const COMPARE_PAGES = readPages('compare');
const ALTERNATIVE_PAGES = readPages('alternatives');

const compareSchema = createComparisonPageSchema({ reviewerKeys: TECHNICAL_REVIEWER_KEYS });
const alternativeSchema = createAlternativePageSchema({ reviewerKeys: TECHNICAL_REVIEWER_KEYS });

type MatrixValue = boolean | { value: boolean };
interface MatrixItem {
    label?: { link: string };
    items?: MatrixItem[];
    community?: MatrixValue;
    enterprise?: MatrixValue;
}

/** A docs link without its trailing slash, so `./zoom` and `./zoom/` match. */
const docsLinkKey = (link: string) => link.replace(/\/$/, '');

/** The pricing page's licence features matrix, keyed by docs link, e.g. `./zoom`. */
const LICENCE_FEATURES = new Map(
    (chartsFeaturesMatrix as Array<{ items: MatrixItem[] }>)
        .flatMap(({ items }) => items.flatMap((item) => item.items ?? [item]))
        .filter((item) => item.label?.link.startsWith('charts:'))
        .map((item) => [docsLinkKey(item.label!.link.replace(/^charts:/, '')), item])
);
const included = (value?: MatrixValue) => (typeof value === 'object' ? value.value : value === true);

/** The plan label each edition's feature cells use; `Free` is the label the shared templates render as free. */
const PLAN = { community: 'Free', enterprise: 'Enterprise' };

describe('comparison page content', () => {
    test('there is content to check', () => {
        expect(COMPARE_PAGES.length).toBeGreaterThan(0);
    });

    describe.each(COMPARE_PAGES)('$slug', ({ slug, json }) => {
        const result = compareSchema.safeParse(json);
        const rows = (json as ComparisonPageContent).features.groups.flatMap((group) => group.rows);

        test('matches the schema, with every competitor claim sourced', () => {
            expect(result.error?.issues ?? []).toEqual([]);
        });

        test('targets its search term in the title, the H1 and the intro', () => {
            const content = result.data as ComparisonPageContent;
            const term = content.meta.targetTerm.toLowerCase();
            const intro = `${content.hero.subHeading} ${content.shortAnswer}`;

            expect(content.meta.title.toLowerCase()).toContain(term);
            expect(content.hero.heading.toLowerCase()).toContain(term);
            expect(intro.toLowerCase()).toContain(term);
        });

        test('is named after the competitor it compares against', () => {
            expect(slug).toBe(`ag-charts-vs-${json.competitor.slug}`);
        });

        test('links each feature to a docs page that exists', () => {
            const missing = rows
                .map(({ docsUrl }) => docsUrl)
                .filter((url): url is string => url != null)
                .filter((url) => !existsSync(join(DOCS_DIR, url.replace(/^\.\//, '').split(/[/#]/)[0], 'index.mdoc')));

            expect(missing).toEqual([]);
        });

        test('shows each AG Charts feature in the edition the pricing page licence matrix does', () => {
            const mismatches = rows
                .filter(({ docsUrl }) => docsUrl != null && LICENCE_FEATURES.has(docsLinkKey(docsUrl)))
                .map(({ feature, docsUrl, product }) => {
                    const item = LICENCE_FEATURES.get(docsLinkKey(docsUrl!))!;
                    const expected = included(item.community) ? PLAN.community : PLAN.enterprise;
                    return { feature, expected, actual: product.plan };
                })
                .filter(({ expected, actual }) => expected !== actual);

            expect(mismatches).toEqual([]);
        });

        test('states no price', () => {
            expect(JSON.stringify(json)).not.toMatch(/(?:USD|US\$|\$)\s?\d|\d\s?(?:USD|dollars)/i);
        });
    });
});

describe('alternative page content', () => {
    test('there is content to check', () => {
        expect(ALTERNATIVE_PAGES.length).toBeGreaterThan(0);
    });

    describe.each(ALTERNATIVE_PAGES)('$slug', ({ slug, json }) => {
        const result = alternativeSchema.safeParse(json);

        test('matches the schema, with every competitor claim sourced', () => {
            expect(result.error?.issues ?? []).toEqual([]);
        });

        test('targets its search term in the title, the H1 and the intro', () => {
            const content = result.data as AlternativePageSource;
            const term = content.meta.targetTerm.toLowerCase();

            expect(content.meta.title.toLowerCase()).toContain(term);
            expect(content.hero.heading.toLowerCase()).toContain(term);
            expect(content.hero.subHeading.toLowerCase()).toContain(term);
        });

        test('is named after the competitor it replaces', () => {
            expect(slug).toBe(`${json.competitor.slug}-alternative`);
        });

        test('states no price', () => {
            expect(JSON.stringify(json)).not.toMatch(/(?:USD|US\$|\$)\s?\d|\d\s?(?:USD|dollars)/i);
        });
    });

    test('each takes its features and pricing from its comparison page', () => {
        const paths = alternativePagePaths({
            comparePages: COMPARE_PAGES.map(({ slug, json }) => ({ id: slug, data: compareSchema.parse(json) })),
            alternativePages: ALTERNATIVE_PAGES.map(({ slug, json }) => ({
                id: slug,
                data: alternativeSchema.parse(json),
            })),
        });

        expect(paths.map(({ params }) => params.alternativePage)).toEqual(ALTERNATIVE_PAGES.map(({ slug }) => slug));
    });
});

describe('decisionRelatedPages', () => {
    const comparison = (slug: string, heading: string) => ({
        slug,
        content: { hero: { heading } } as ComparisonPageContent,
    });
    const alternative = (slug: string, name: string) => ({
        slug,
        content: { competitor: { name } } as AlternativePageSource,
    });

    const clusters = {
        comparisons: [
            comparison('ag-charts-vs-recharts', 'AG Charts vs Recharts'),
            comparison('ag-charts-vs-highcharts', 'AG Charts vs Highcharts'),
        ],
        alternatives: [
            alternative('recharts-alternative', 'Recharts'),
            alternative('highcharts-alternative', 'Highcharts'),
        ],
    };

    test('lists the other comparisons and every alternative alphabetically, then the AG Charts links', () => {
        const related = decisionRelatedPages({ current: '/compare/ag-charts-vs-recharts/', clusters });

        expect(related.map(({ name }) => name)).toEqual(['Compare', 'Alternatives', 'AG Charts']);
        expect(related[0].links).toEqual([
            { title: 'AG Charts vs Highcharts', url: '/compare/ag-charts-vs-highcharts/' },
        ]);
        expect(related[1].links).toEqual([
            { title: 'Highcharts alternative', url: '/alternatives/highcharts-alternative/' },
            { title: 'Recharts alternative', url: '/alternatives/recharts-alternative/' },
        ]);
    });

    test('links every page to the React charts hub, pricing and the gallery', () => {
        const related = decisionRelatedPages({ current: '/compare/ag-charts-vs-recharts/', clusters });
        const productLinks = related.at(-1)!.links.map(({ url }) => url);

        expect(productLinks).toEqual(expect.arrayContaining(['/react/', '/license-pricing/', '/gallery/']));
    });

    test('omits a group with no other pages', () => {
        const related = decisionRelatedPages({
            current: '/compare/ag-charts-vs-recharts/',
            clusters: { comparisons: [clusters.comparisons[0]], alternatives: [] },
        });

        expect(related.map(({ name }) => name)).toEqual(['AG Charts']);
    });
});

describe('alternativePagePaths', () => {
    const entry = <T>(id: string, data: unknown) => ({ id, data: data as T });
    const comparePage = entry<ComparisonPageContent>('ag-charts-vs-highcharts', {
        competitor: { slug: 'highcharts' },
        hero: { heading: 'AG Charts vs Highcharts' },
        features: {
            groups: [
                { name: 'Platform', rows: [{ feature: 'Rendering' }] },
                { name: 'Chart types', rows: [{ feature: 'Heatmap' }, { feature: 'Candlestick' }] },
            ],
        },
        pricing: { subHeading: 'The plans each library offers.' },
    });

    test('takes the named features and the pricing from the comparison with the same competitor, and links to it', () => {
        const [path] = alternativePagePaths({
            comparePages: [comparePage],
            alternativePages: [
                entry<AlternativePageSource>('highcharts-alternative', {
                    competitor: { name: 'Highcharts', slug: 'highcharts' },
                    features: ['Candlestick'],
                }),
            ],
        });

        expect(path.params.alternativePage).toBe('highcharts-alternative');
        expect(path.props.content.features.groups).toEqual([
            { name: 'Chart types', rows: [{ feature: 'Candlestick' }] },
        ]);
        expect(path.props.content.pricing).toBe(comparePage.data.pricing);
        expect(path.props.comparison).toEqual({
            title: 'AG Charts vs Highcharts',
            url: '/compare/ag-charts-vs-highcharts/',
        });
    });

    test('fails the build for an alternative page with no comparison page', () => {
        expect(() =>
            alternativePagePaths({
                comparePages: [comparePage],
                alternativePages: [
                    entry<AlternativePageSource>('amcharts-alternative', {
                        competitor: { name: 'amCharts 5', slug: 'amcharts' },
                        features: ['Heatmap'],
                    }),
                ],
            })
        ).toThrow('alternatives/amcharts-alternative has no comparison page');
    });
});
