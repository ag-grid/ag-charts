import { buildComparisonPageMarkdown } from '@ag-website-shared/markdown-pages/decision-pages/buildComparisonPageMarkdown';
import { DISABLE_MARKDOWN_DOCS, SITE_URL } from '@constants';
import { getDecisionPageCollections } from '@utils/decisionPageCollections';
import { CHARTS_DECISION_SITE, comparePagePaths } from '@utils/decisionPages';
import { chartsSiteFrontmatter } from '@utils/markdown-pages/chartsFrontmatter';

// Served at /compare/<slug>.md, the markdown twin of each comparison page. It renders from the same
// collection entry and related links as the page, so the two cannot drift.
export async function getStaticPaths() {
    if (DISABLE_MARKDOWN_DOCS) {
        return [];
    }

    return comparePagePaths(await getDecisionPageCollections());
}

export function GET({ props }: { props: ReturnType<typeof comparePagePaths>[number]['props'] }) {
    const markdown = buildComparisonPageMarkdown({
        content: props.content,
        site: CHARTS_DECISION_SITE,
        related: props.related,
        siteRoot: SITE_URL,
        siteFrontmatter: chartsSiteFrontmatter({ siteRoot: SITE_URL }),
    });

    return new Response(markdown, {
        status: 200,
        headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
    });
}
