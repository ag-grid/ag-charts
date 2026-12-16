import { sortHubCards } from '@ag-website-shared/components/decision-pages/decisionHub';
import { findStaleClaims } from '@ag-website-shared/components/decision-pages/decisionPageSchema';
import { alternativePageName, toIsoDate } from '@ag-website-shared/components/decision-pages/decisionPageText';
import { resolveAlternativePage } from '@ag-website-shared/components/decision-pages/resolveAlternativePage';
import type {
    AlternativePageSource,
    ClaimBearingContent,
    ComparisonPageContent,
    DecisionHubLink,
    DecisionPageSite,
    RelatedPageGroup,
    RelatedPageLink,
} from '@ag-website-shared/components/decision-pages/types';
import { ENTERPRISE_TRIAL_PATH } from '@ag-website-shared/components/license-pricing/pricingContent';
import agChartsLogoMark from '@ag-website-shared/images/inline-svgs/ag-charts-logomark.svg?url';
import { urlWithPrefix } from '@utils/urlWithPrefix';

/**
 * AG Charts' binding of the shared comparison and alternative page templates. Kept free of
 * `astro:content`, so the page and its `.md` twin take the same values and stay unit-testable.
 */

/** Docs links go to the React docs, the framework the React charts hub serves. */
const DECISION_PAGE_FRAMEWORK = 'react';

const EDITIONS_URL = './community-vs-enterprise/';

export const CHARTS_DECISION_SITE: DecisionPageSite = {
    productName: 'AG Charts',
    productKey: 'charts',
    productLogo: agChartsLogoMark,
    framework: DECISION_PAGE_FRAMEWORK,
    resolveUrl: (url) => urlWithPrefix({ url, framework: DECISION_PAGE_FRAMEWORK }),
    urls: {
        home: '/',
        pricing: '/license-pricing/',
        getStarted: './quick-start/',
        demo: '/gallery/',
        trial: ENTERPRISE_TRIAL_PATH,
        editions: EDITIONS_URL,
    },
    getStarted: {
        heading: 'Try AG Charts with your own data',
        body: 'Start with AG Charts Community for free, and request a 30-day trial licence when you want to evaluate Enterprise features.',
    },
};

/**
 * The cluster has no hub of its own: the React charts hub is the page it rolls up to, so it is
 * every page's breadcrumb parent.
 */
export const REACT_CHARTS_HUB_LINK: DecisionHubLink = { name: 'React Charts', url: '/react/' };

const COMPARE_PATH = '/compare/';
const ALTERNATIVES_PATH = '/alternatives/';

export const comparePageUrl = (slug: string): string => `${COMPARE_PATH}${slug}/`;
export const alternativePageUrl = (slug: string): string => `${ALTERNATIVES_PATH}${slug}/`;

interface DecisionPageEntry<Content> {
    slug: string;
    content: Content;
}

/** Every page in the two clusters, so each page can link to the others. */
export interface DecisionPageClusters {
    comparisons: Array<DecisionPageEntry<ComparisonPageContent>>;
    alternatives: Array<DecisionPageEntry<AlternativePageSource>>;
}

/** The decision page content collections, as `getDecisionPageCollections` loads them. */
export interface DecisionPageCollections {
    comparePages: Array<{ id: string; data: ComparisonPageContent }>;
    alternativePages: Array<{ id: string; data: AlternativePageSource }>;
}

const comparisonLink = ({ slug, content }: DecisionPageEntry<ComparisonPageContent>): RelatedPageLink => ({
    title: content.hero.heading,
    url: comparePageUrl(slug),
});

const alternativeLink = ({ slug, content }: DecisionPageEntry<AlternativePageSource>): RelatedPageLink => ({
    title: alternativePageName(content.competitor),
    url: alternativePageUrl(slug),
});

const PRODUCT_LINKS: RelatedPageGroup = {
    name: CHARTS_DECISION_SITE.productName,
    links: [
        { title: REACT_CHARTS_HUB_LINK.name, url: REACT_CHARTS_HUB_LINK.url },
        { title: 'Community vs Enterprise', url: EDITIONS_URL },
        { title: 'Pricing', url: CHARTS_DECISION_SITE.urls.pricing },
        { title: 'Gallery', url: CHARTS_DECISION_SITE.urls.demo },
        { title: 'Documentation', url: CHARTS_DECISION_SITE.urls.getStarted },
    ],
};

/**
 * The related-page links shown at the end of a decision page: every comparison and alternative
 * page except the current one, then where to go next on the site.
 */
export function decisionRelatedPages({
    current,
    clusters,
}: {
    /** The page's own URL, left out of its links. */
    current: string;
    clusters: DecisionPageClusters;
}): RelatedPageGroup[] {
    const groups: RelatedPageGroup[] = [
        { name: 'Compare', links: sortHubCards(clusters.comparisons.map(comparisonLink)) },
        { name: 'Alternatives', links: sortHubCards(clusters.alternatives.map(alternativeLink)) },
    ]
        .map((group) => ({ ...group, links: group.links.filter(({ url }) => url !== current) }))
        .filter((group) => group.links.length > 0);

    return [...groups, PRODUCT_LINKS];
}

const toEntries = <Content>(entries: Array<{ id: string; data: Content }>): Array<DecisionPageEntry<Content>> =>
    entries.map(({ id, data }) => ({ slug: id, content: data }));

const toClusters = (collections: DecisionPageCollections): DecisionPageClusters => ({
    comparisons: toEntries(collections.comparePages),
    alternatives: toEntries(collections.alternativePages),
});

/**
 * `getStaticPaths` for a comparison page and its `.md` twin, so both build from the same entries
 * and related links.
 */
export function comparePagePaths(collections: DecisionPageCollections) {
    const clusters = toClusters(collections);
    return clusters.comparisons.map(({ slug, content }) => ({
        params: { comparePage: slug },
        props: { content, related: decisionRelatedPages({ current: comparePageUrl(slug), clusters }) },
    }));
}

/**
 * `getStaticPaths` for an alternative page and its `.md` twin. Each page takes its feature rows and
 * pricing from the comparison with the same competitor, and links to it; an alternative page with
 * no comparison fails the build.
 */
export function alternativePagePaths(collections: DecisionPageCollections) {
    const clusters = toClusters(collections);
    return clusters.alternatives.map(({ slug, content }) => {
        const comparison = clusters.comparisons.find(
            (page) => page.content.competitor.slug === content.competitor.slug
        );
        if (!comparison) {
            throw new Error(
                `alternatives/${slug} has no comparison page: add compare/ag-charts-vs-${content.competitor.slug}, which it takes its features and pricing from`
            );
        }
        return {
            params: { alternativePage: slug },
            props: {
                content: resolveAlternativePage(content, comparison.content),
                comparison: comparisonLink(comparison),
                related: decisionRelatedPages({ current: alternativePageUrl(slug), clusters }),
            },
        };
    });
}

/**
 * Warns, without failing the build, about competitor claims due a re-check against their source.
 * Dates are judged against the build date. `cluster` names the pages in the warning, e.g. `compare`.
 */
export function warnStaleClaims(cluster: string, entries: Array<{ id: string; data: ClaimBearingContent }>): void {
    for (const { id, data } of entries) {
        for (const { path, sourceUrl, checkedOn } of findStaleClaims(data)) {
            // eslint-disable-next-line no-console
            console.warn(
                `[${cluster}/${id}] ${path} was last checked on ${toIsoDate(checkedOn)}: re-verify it against ${sourceUrl} and update checkedOn`
            );
        }
    }
}
