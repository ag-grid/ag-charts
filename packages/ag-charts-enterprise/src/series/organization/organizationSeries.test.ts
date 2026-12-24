import type { MatchImageSnapshotOptions } from 'jest-image-snapshot';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type {
    AgChartOptions,
    AgOrganizationSeriesNodeTextStyle,
    AgOrganizationSeriesOptions,
    AgOrganizationSeriesOptionsNodeImagePosition,
    AgStandaloneChartOptions,
    TextAlign,
} from 'ag-charts-community';
import { AgCharts } from 'ag-charts-community';
import {
    type ChartOrProxy,
    type ChartTestCase,
    type SceneGeometrySample,
    clickAction,
    compareImageSnapshot,
    createSceneGeometrySampler,
    deproxy,
    describeSeriesConformance,
    doubleClickAction,
    dragAction,
    expectSceneSamplesMatch,
    expectWarningsCalls,
    getChartAriaLabel,
    getSeriesAt,
    getSeriesContextNodeData,
    getSeriesRect,
    hoverAction,
    looserSnapshotDefaults,
    scrollAction,
    setupMockCanvas,
    setupMockConsole,
    spyOnAnimationFrames,
    standaloneChartAssertions,
    waitForChartStability,
} from 'ag-charts-community-test';
import { BBox, Group, Rect, Text, Transformable } from 'ag-charts-core';
import type { Node } from 'ag-charts-core';
import { Caster } from 'ag-charts-test';

import { ENTERPRISE_SERIES_FIXTURES } from '../../test/conformance/enterpriseSeriesFixtures';
import {
    getNetworkContentBBox,
    getNetworkLayout,
    getNetworkSeriesRect,
    getNetworkViewport,
    getOrganizationCardContentHeight,
    getOrganizationCardTexts,
    getOrganizationCards,
    getOrganizationGraph,
    getOrganizationLinks,
    getOrganizationNodeDatumIndex,
    getSeriesInstance,
} from '../../test/enterpriseSeriesAccessors';
import { createEnterpriseChart, prepareEnterpriseTestOptions } from '../../test/utils';
import { OrganizationNode, OrganizationNodeTag } from './organizationNode';
import { MIN_DETAIL_CARD_HEIGHT, OrganizationSeries } from './organizationSeries';
import type { OrganizationDatum } from './organizationTypes';

const SIMPLE_ORG_CHART: AgChartOptions & { series: { type: 'organization' }[] } = {
    data: [
        {
            id: 'ceo',
            name: 'Alice Chen',
            job: 'Chief Executive Officer',
            location: 'London',
            tenure: 1,
            avatar: `${process.cwd()}/packages/ag-charts-website/public/example-assets/docs-images/brandColorsTile.png`,
            parentId: null,
        },
        {
            id: 'cto',
            name: 'Bob Smith',
            job: 'Chief Technology Officer',
            location: 'London',
            tenure: 2,
            avatar: `${process.cwd()}/packages/ag-charts-website/public/example-assets/docs-images/brandColorsTile.png`,
            parentId: 'ceo',
        },
        {
            id: 'cfo',
            name: 'Carol Wu',
            job: 'Chief Financial Officer',
            location: 'London',
            tenure: 3,
            avatar: `${process.cwd()}/packages/ag-charts-website/public/example-assets/docs-images/brandColorsTile.png`,
            parentId: 'ceo',
        },
        { id: 'dev', name: 'Dave Jones', job: 'Developer', location: 'New York', tenure: 2, parentId: 'cto' },
        { id: 'qa', name: 'Eve Park', job: 'Quality Assurance', location: 'London', tenure: 3, parentId: 'cto' },
        { id: 'acc', name: 'Frank Cash', job: 'Accountant', location: 'London', tenure: 4, parentId: 'cfo' },
    ],
    series: [
        {
            type: 'organization' as const,
            idKey: 'id',
            parentIdKey: 'parentId',
            node: {
                title: { key: 'name' },
                subtitle: { key: 'job' },
                labels: [{ key: 'location' }],
            },
        },
    ],
};

const NUMERIC_ID_ORG_CHART: AgChartOptions = {
    data: [
        { id: 1, name: 'Alice Chen', job: 'Chief Executive Officer', location: 'London', parentId: null },
        { id: 2, name: 'Bob Smith', job: 'Chief Technology Officer', location: 'London', parentId: 1 },
        { id: 3, name: 'Carol Wu', job: 'Chief Financial Officer', location: 'London', parentId: 1 },
        { id: 4, name: 'Dave Jones', job: 'Developer', location: 'New York', parentId: 2 },
        { id: 5, name: 'Eve Park', job: 'Quality Assurance', location: 'London', parentId: 2 },
        { id: 6, name: 'Frank Cash', job: 'Accountant', location: 'London', parentId: 3 },
    ],
    series: [
        {
            type: 'organization',
            idKey: 'id',
            parentIdKey: 'parentId',
            node: {
                title: { key: 'name' },
                subtitle: { key: 'job' },
                labels: [{ key: 'location' }],
            },
        },
    ],
};

const SIMPLE_ORG_CHART_THEMED: AgChartOptions = {
    ...SIMPLE_ORG_CHART,
    theme: {
        overrides: {
            organization: {
                series: {
                    link: { stroke: '#ff7faa', lineDash: [2, 4] },
                    node: {
                        fill: '#fff1e5',
                        stroke: '#006f9b',
                        lineDash: [8, 2],
                        cornerRadius: 30,
                        title: { color: '#006f9b' },
                        subtitle: { color: '#ff7faa', fontStyle: 'italic' },
                        labels: [{ color: '#00994d' }],
                    },
                    expander: {
                        text: {
                            showAllChildren: true,
                            showDirectChildren: true,
                        },
                    },
                },
            },
        },
    },
};

// Wide enough that toggling `vp-1` changes the fit, so the viewport moves after each toggle.
const REFITTING_ORG_CHART_DATA = (() => {
    const rows: { id: string; name: string; job: string; parentId: string | null }[] = [
        { id: 'ceo', name: 'CEO', job: 'Chief', parentId: null },
    ];
    for (const [i, leafCount] of [4, 8, 3].entries()) {
        rows.push({ id: `vp-${i}`, name: `VP ${i}`, job: 'VP', parentId: 'ceo' });
        for (let j = 0; j < leafCount; j++) {
            rows.push({ id: `lead-${i}-${j}`, name: `Lead ${i}.${j}`, job: 'Lead', parentId: `vp-${i}` });
        }
    }
    return rows;
})();

// Overflows the mock canvas on both axes: content that already fits is held at the native-pixel
// cap, so SIMPLE_ORG_CHART cannot drive non-fit zoom behaviour.
const OVERFLOWING_ORG_CHART: AgChartOptions = {
    data: (() => {
        const data: { id: string; name: string; job: string; location: string; parentId: string | null }[] = [
            { id: 'ceo', name: 'Alice Chen', job: 'Chief Executive Officer', location: 'London', parentId: null },
        ];
        for (let i = 0; i < 8; i++) {
            const vp = `vp-${i}`;
            data.push({ id: vp, name: `VP ${i}`, job: 'Vice President', location: 'London', parentId: 'ceo' });
            for (let j = 0; j < 8; j++) {
                const leaf = `leaf-${i}-${j}`;
                data.push({ id: leaf, name: `Lead ${i}.${j}`, job: 'Team Lead', location: 'London', parentId: vp });
            }
        }
        let parent = 'leaf-0-0';
        for (let k = 0; k < 6; k++) {
            const id = `chain-${k}`;
            data.push({ id, name: `Chain ${k}`, job: 'Senior Developer', location: 'London', parentId: parent });
            parent = id;
        }
        return data;
    })(),
    series: [
        {
            type: 'organization',
            idKey: 'id',
            parentIdKey: 'parentId',
            node: {
                title: { key: 'name' },
                subtitle: { key: 'job' },
                labels: [{ key: 'location' }],
            },
        },
    ],
};

// Fits the canvas horizontally but overflows vertically, so y-only zoom and vertical pan visibly
// clip a card at the series-area boundary.
const TALL_ORG_CHART: AgChartOptions = {
    data: (() => {
        const data: { id: string; name: string; job: string; location: string; parentId: string | null }[] = [
            { id: 'ceo', name: 'Alice Chen', job: 'Chief Executive Officer', location: 'London', parentId: null },
        ];
        const branches = 3;
        const chainDepth = 12;
        for (let i = 0; i < branches; i++) {
            const vp = `vp-${i}`;
            data.push({ id: vp, name: `VP ${i}`, job: 'Vice President', location: 'London', parentId: 'ceo' });
            let parent: string = vp;
            for (let k = 0; k < chainDepth; k++) {
                const id = `chain-${i}-${k}`;
                data.push({
                    id,
                    name: `Lead ${i}.${k}`,
                    job: 'Senior Developer',
                    location: 'London',
                    parentId: parent,
                });
                parent = id;
            }
        }
        return data;
    })(),
    series: [
        {
            type: 'organization',
            idKey: 'id',
            parentIdKey: 'parentId',
            node: {
                title: { key: 'name' },
                subtitle: { key: 'job' },
                labels: [{ key: 'location' }],
            },
        },
    ],
};

// Square-aspect overflow: both axes share one scale from the least-zoomed axis, so tests asserting
// symmetric x/y zoom need comparable fits on both axes.
const SQUARE_OVERFLOW_ORG_CHART: AgChartOptions = {
    data: (() => {
        const data: { id: string; name: string; job: string; location: string; parentId: string | null }[] = [
            { id: 'ceo', name: 'Alice Chen', job: 'Chief Executive Officer', location: 'London', parentId: null },
        ];
        const vpCount = 4;
        const leavesPerVp = 4;
        const chainDepth = 20;
        for (let i = 0; i < vpCount; i++) {
            const vp = `vp-${i}`;
            data.push({ id: vp, name: `VP ${i}`, job: 'Vice President', location: 'London', parentId: 'ceo' });
            for (let j = 0; j < leavesPerVp; j++) {
                const leaf = `leaf-${i}-${j}`;
                data.push({ id: leaf, name: `Lead ${i}.${j}`, job: 'Team Lead', location: 'London', parentId: vp });
                let parent: string = leaf;
                for (let k = 0; k < chainDepth; k++) {
                    const id = `chain-${i}-${j}-${k}`;
                    data.push({
                        id,
                        name: `${i}.${j}.${k}`,
                        job: 'Senior Developer',
                        location: 'London',
                        parentId: parent,
                    });
                    parent = id;
                }
            }
        }
        return data;
    })(),
    series: [
        {
            type: 'organization',
            idKey: 'id',
            parentIdKey: 'parentId',
            node: {
                title: { key: 'name' },
                subtitle: { key: 'job' },
                labels: [{ key: 'location' }],
            },
        },
    ],
};

const TEAM_DIRECTORY_ORG_CHART: AgChartOptions = {
    data: [
        { id: 'Ashley Rivers', parentId: null, job: 'CEO', status: 'In Office' },
        { id: 'Joseph Howe', parentId: 'Ashley Rivers', job: 'CTO', status: 'Hybrid' },
        { id: 'Jeffrey Brown', parentId: 'Joseph Howe', job: 'Engineering Lead', status: 'In Office' },
        { id: 'Melissa Vazquez', parentId: 'Jeffrey Brown', job: 'Software Engineer', status: 'Hybrid' },
        { id: 'John Thomas', parentId: 'Jeffrey Brown', job: 'Software Engineer', status: 'Hybrid' },
        { id: 'Susan Hernandez', parentId: 'Jeffrey Brown', job: 'Dev Ops', status: 'In Office' },
        { id: 'Aisha Khan', parentId: 'Jeffrey Brown', job: 'Software Engineer', status: 'Remote' },
        { id: 'Justin Contreras', parentId: 'Joseph Howe', job: 'Engineering Lead', status: 'In Office' },
        { id: 'Rachel Ibarra', parentId: 'Justin Contreras', job: 'Software Engineer', status: 'Remote' },
        { id: 'John Gomez', parentId: 'Justin Contreras', job: 'Software Engineer', status: 'In Office' },
        { id: 'Sam Carter', parentId: 'Justin Contreras', job: 'QA Engineer', status: 'Hybrid' },
        { id: 'Priya Nair', parentId: 'Joseph Howe', job: 'Data Lead', status: 'In Office' },
        { id: 'Lena Fischer', parentId: 'Priya Nair', job: 'Data Scientist', status: 'Remote' },
        { id: 'Mark Daniels', parentId: 'Priya Nair', job: 'Data Engineer', status: 'Hybrid' },
        { id: 'Gary Garcia', parentId: 'Ashley Rivers', job: 'CPO', status: 'In Office' },
        { id: 'Lawrence Martinez', parentId: 'Gary Garcia', job: 'Product Manager', status: 'Hybrid' },
        { id: 'Tom Whitfield', parentId: 'Lawrence Martinez', job: 'Product Analyst', status: 'In Office' },
        { id: 'Olivia Bennett', parentId: 'Lawrence Martinez', job: 'UX Researcher', status: 'Hybrid' },
        { id: 'Devin Pittman', parentId: 'Gary Garcia', job: 'Design Lead', status: 'In Office' },
        { id: 'Emily Barajas', parentId: 'Devin Pittman', job: 'Visual Designer', status: 'Hybrid' },
        { id: 'Noah Kim', parentId: 'Devin Pittman', job: 'Product Designer', status: 'Remote' },
        { id: 'Eric Jensen', parentId: 'Ashley Rivers', job: 'CFO/COO', status: 'Remote' },
        { id: 'Hannah Lee', parentId: 'Eric Jensen', job: 'Finance Manager', status: 'In Office' },
        { id: 'Carlos Mendez', parentId: 'Hannah Lee', job: 'Accountant', status: 'Hybrid' },
        { id: 'Grace Liu', parentId: 'Hannah Lee', job: 'Financial Analyst', status: 'Remote' },
        { id: 'Cynthia Frank', parentId: 'Eric Jensen', job: 'Operations Manager', status: 'In Office' },
        { id: 'Sofia Russo', parentId: 'Cynthia Frank', job: 'Operations Coordinator', status: 'Hybrid' },
    ],
    initialState: {
        collapsed: [
            'Jeffrey Brown',
            'Justin Contreras',
            'Priya Nair',
            'Lawrence Martinez',
            'Devin Pittman',
            'Hannah Lee',
            'Cynthia Frank',
        ],
    },
    series: [
        {
            type: 'organization',
            idKey: 'id',
            parentIdKey: 'parentId',
            node: {
                title: { key: 'id' },
                subtitle: { key: 'job' },
                labels: [{ key: 'status' }],
            },
        },
    ],
};

const LINKS_ROUNDED_INTERPOLATION: AgChartOptions = {
    ...SIMPLE_ORG_CHART,
    theme: {
        overrides: {
            organization: {
                series: {
                    link: { interpolation: { type: 'step', cornerRadius: 8 } },
                },
            },
        },
    },
};

const ITEM_STYLERS: AgChartOptions = {
    ...SIMPLE_ORG_CHART,
    series: [
        {
            type: 'organization',
            idKey: 'id',
            parentIdKey: 'parentId',
            link: {
                itemStyler: (params: any) => {
                    if (params.fromDatum.job === 'Chief Technology Officer' && params.toDatum.job === 'Developer') {
                        return { stroke: '#00994d' };
                    } else if (params.fromDatum.job === 'Chief Executive Officer') {
                        return {
                            stroke: '#006f9b',
                            strokeWidth: 4,
                            lineDash: [],
                            interpolation: {
                                type: 'step',
                                cornerRadius: 8,
                            },
                        };
                    }
                },
            },
            node: {
                itemStyler: (params: any) => {
                    if (params.datum.job === 'Chief Financial Officer') {
                        return {
                            fill: '#fff1e5',
                            stroke: '#006f9b',
                            lineDash: [8, 2],
                            cornerRadius: 30,
                        };
                    } else if (params.depth === 3) {
                        return { fill: '#c1d9e3' };
                    }
                },
                title: { key: 'name' },
                subtitle: {
                    key: 'job',
                    itemStyler: (params: any) => {
                        if (params.datum.job === 'Developer') {
                            return {
                                color: '#006f9b',
                                fontStyle: 'italic',
                            };
                        }
                    },
                },
                labels: [
                    { key: 'location' },
                    {
                        key: 'tenure',
                        itemStyler: (params: any) => {
                            if (params.datum.tenure > 2) {
                                return {
                                    color: '#ff7faa',
                                    fontWeight: 'bold',
                                };
                            }
                        },
                    },
                ],
            },
        },
    ],
};

const FORMATTERS: AgChartOptions = {
    ...SIMPLE_ORG_CHART,
    series: [
        {
            type: 'organization',
            idKey: 'id',
            parentIdKey: 'parentId',
            node: {
                title: {
                    key: 'name',
                    formatter: ({ value }) => {
                        if (value === 'Bob Smith') {
                            return [{ text: 'Bob' }, { text: ' "John" ', fontStyle: 'italic' }, { text: 'Smith' }];
                        }
                    },
                },
                subtitle: {
                    key: 'job',
                    formatter: ({ value }) => {
                        if (value === 'Quality Assurance') {
                            return [
                                { text: 'Quality', color: 'red', fontSize: 14, fontWeight: 'bold' },
                                { text: ' Assurance', color: 'green', fontStyle: 'italic' },
                            ];
                        }
                    },
                },
                labels: [{ key: 'location' }],
            },
            expander: {
                text: {
                    formatter: ({ allChildren, directChildren }) => {
                        return `${allChildren} (${directChildren})`;
                    },
                },
            },
        },
    ],
};

const segmentTitleFormatter = ({ value }: { value: any }) => {
    const parts = String(value).split(' ');
    return [
        { text: parts[0] + ' ', color: 'red' },
        { text: parts.slice(1).join(' '), color: 'blue' },
    ];
};

function createSegmentAlignmentExample(textAlign: TextAlign, mode: 'property' | 'itemStyler'): any {
    const align = mode === 'property' ? { textAlign } : { itemStyler: () => ({ textAlign }) };
    return {
        ...SIMPLE_ORG_CHART,
        series: [
            {
                type: 'organization',
                idKey: 'id',
                parentIdKey: 'parentId',
                node: {
                    title: { key: 'name', formatter: segmentTitleFormatter, ...align },
                    subtitle: { key: 'job', ...align },
                    labels: [{ key: 'location', ...align }],
                },
            },
        ],
    };
}

function createAsymmetricTextPaddingExample(textAlign: TextAlign): any {
    return {
        ...SIMPLE_ORG_CHART,
        series: [
            {
                type: 'organization',
                idKey: 'id',
                parentIdKey: 'parentId',
                expander: { padding: { top: 2, right: 22, bottom: 2, left: 4 } },
                node: {
                    fill: 'aliceblue',
                    stroke: 'dodgerblue',
                    strokeWidth: 2,
                    title: {
                        key: 'name',
                        fill: 'pink',
                        padding: { top: 4, right: 40, bottom: 4, left: 10 },
                        textAlign,
                    },
                    subtitle: {
                        key: 'job',
                        fill: 'lavender',
                        padding: { top: 2, right: 16, bottom: 2, left: 4 },
                        textAlign,
                    },
                    labels: [{ key: 'location', textAlign }],
                },
            },
        ],
    };
}

interface StandaloneTestCase extends ChartTestCase {
    options: AgStandaloneChartOptions;
}

function createTextImageExample(
    textAlign: TextAlign,
    imagePosition: AgOrganizationSeriesOptionsNodeImagePosition,
    imageCornerRadius?: number
): any {
    return {
        ...SIMPLE_ORG_CHART,
        series: [
            {
                type: 'organization',
                idKey: 'id',
                parentIdKey: 'parentId',
                node: {
                    image: {
                        position: imagePosition,
                        key: 'avatar',
                        ...(imageCornerRadius == null ? {} : { cornerRadius: imageCornerRadius }),
                    },
                    title: { key: 'name', textAlign },
                    subtitle: { key: 'job', textAlign },
                    labels: [{ key: 'location', textAlign }],
                },
            },
        ],
    };
}

const assertions = standaloneChartAssertions({ seriesTypes: ['organization'] });

const EXAMPLES: Record<string, StandaloneTestCase> = {
    SIMPLE_ORG_CHART: {
        options: SIMPLE_ORG_CHART,
        assertions,
    },
    SIMPLE_ORG_CHART_THEMED: {
        options: SIMPLE_ORG_CHART_THEMED,
        assertions,
    },
    SIMPLE_ORG_CHART_RTL: {
        options: { ...SIMPLE_ORG_CHART, enableRtl: true },
        assertions,
    },
    LINKS_ROUNDED_INTERPOLATION: {
        options: LINKS_ROUNDED_INTERPOLATION,
        assertions,
    },
    ITEM_STYLERS: {
        options: ITEM_STYLERS,
        assertions,
    },
    FORMATTERS: {
        options: FORMATTERS,
        assertions,
    },
    TEXT_CENTER_IMAGE_TOP: {
        options: createTextImageExample('center', 'top'),
        assertions,
    },
    TEXT_RIGHT_IMAGE_RIGHT: {
        options: createTextImageExample('right', 'right'),
        assertions,
    },
    TEXT_CENTER_IMAGE_RIGHT: {
        options: createTextImageExample('center', 'right'),
        assertions,
    },
    IMAGE_CIRCLE_TOP: {
        options: createTextImageExample('center', 'top', 20),
        assertions,
    },
    IMAGE_CIRCLE_BOTTOM: {
        options: createTextImageExample('left', 'bottom', 20),
        assertions,
    },
    IMAGE_CIRCLE_LEFT: {
        options: createTextImageExample('left', 'left', 20),
        assertions,
    },
    IMAGE_CIRCLE_RIGHT: {
        options: createTextImageExample('right', 'right', 20),
        assertions,
    },
    SEGMENT_TITLE_LEFT_ALIGNED: {
        options: createSegmentAlignmentExample('left', 'property'),
        assertions,
    },
    SEGMENT_TITLE_RIGHT_ALIGNED: {
        options: createSegmentAlignmentExample('right', 'property'),
        assertions,
    },
    SEGMENT_TITLE_CENTER_ALIGNED: {
        options: createSegmentAlignmentExample('center', 'property'),
        assertions,
    },
    SEGMENT_TITLE_LEFT_ALIGNED_VIA_ITEM_STYLER: {
        options: createSegmentAlignmentExample('left', 'itemStyler'),
        assertions,
    },
    SEGMENT_TITLE_CENTER_ALIGNED_VIA_ITEM_STYLER: {
        options: createSegmentAlignmentExample('center', 'itemStyler'),
        assertions,
    },
    SEGMENT_TITLE_PER_DATUM_ALIGNMENT_VIA_ITEM_STYLER: {
        // Cached per-datum styles must not be shared between OrganizationNodes.
        options: {
            ...SIMPLE_ORG_CHART,
            series: [
                {
                    type: 'organization',
                    idKey: 'id',
                    parentIdKey: 'parentId',
                    node: {
                        title: {
                            key: 'name',
                            itemStyler: ({ datum }: { datum: any }) => {
                                if (datum.job === 'Chief Executive Officer') return { textAlign: 'left' };
                                if (datum.job === 'Chief Technology Officer') return { textAlign: 'center' };
                                return { textAlign: 'right' };
                            },
                        },
                        subtitle: { key: 'job' },
                        labels: [{ key: 'location' }],
                    },
                },
            ],
        },
        assertions,
    },
    SEGMENT_TITLE_RIGHT_ALIGNED_VIA_ITEM_STYLER: {
        options: createSegmentAlignmentExample('right', 'itemStyler'),
        assertions,
    },
    TEXT_TIER_BACKING_BOX: {
        options: {
            ...SIMPLE_ORG_CHART,
            series: [
                {
                    type: 'organization',
                    idKey: 'id',
                    parentIdKey: 'parentId',
                    node: {
                        title: {
                            key: 'name',
                            fill: '#fff1e5',
                            stroke: '#006f9b',
                            strokeWidth: 1,
                            cornerRadius: 4,
                            padding: 4,
                        },
                        subtitle: {
                            key: 'job',
                            fill: '#e0e8ff',
                            cornerRadius: 8,
                            padding: 6,
                        },
                        labels: [
                            {
                                key: 'location',
                                stroke: '#999',
                                strokeWidth: 1,
                                cornerRadius: 2,
                                padding: 2,
                            },
                        ],
                    },
                },
            ],
        },
        assertions,
    },
    TEXT_TIER_BACKING_BOX_LARGE_PADDING: {
        // With sizable padding the text-box layout must reserve the full padded bounds so siblings
        // do not overlap each other or the card edges.
        options: {
            ...SIMPLE_ORG_CHART,
            series: [
                {
                    type: 'organization',
                    idKey: 'id',
                    parentIdKey: 'parentId',
                    node: {
                        title: {
                            key: 'name',
                            fill: 'dodgerblue',
                            fillOpacity: 0.15,
                            stroke: 'dodgerblue',
                            strokeWidth: 1,
                            strokeOpacity: 0.8,
                            cornerRadius: 6,
                            padding: 20,
                            fontWeight: 'bold',
                        },
                        subtitle: {
                            key: 'job',
                            fill: 'seagreen',
                            fillOpacity: 0.12,
                            stroke: 'seagreen',
                            strokeWidth: 1,
                            strokeOpacity: 0.6,
                            cornerRadius: 4,
                            padding: 20,
                        },
                        labels: [
                            {
                                key: 'location',
                                fill: 'tomato',
                                fillOpacity: 0.18,
                                stroke: 'tomato',
                                strokeWidth: 1,
                                strokeOpacity: 0.7,
                                cornerRadius: 8,
                                padding: 30,
                                fontSize: 11,
                            },
                        ],
                    },
                },
            ],
        },
        assertions,
    },
    TEXT_TIER_BACKING_BOX_ASYMMETRIC_PADDING: {
        options: createAsymmetricTextPaddingExample('center'),
        assertions: standaloneChartAssertions({ seriesTypes: ['organization'] }),
    },
    TEXT_TIER_BACKING_BOX_ASYMMETRIC_PADDING_LEFT_ALIGNED: {
        options: createAsymmetricTextPaddingExample('left'),
        assertions: standaloneChartAssertions({ seriesTypes: ['organization'] }),
    },
    TEXT_TIER_BACKING_BOX_ASYMMETRIC_PADDING_RIGHT_ALIGNED: {
        options: createAsymmetricTextPaddingExample('right'),
        assertions: standaloneChartAssertions({ seriesTypes: ['organization'] }),
    },
    TEXT_TIER_BACKING_BOX_VIA_ITEM_STYLER: {
        options: {
            ...SIMPLE_ORG_CHART,
            series: [
                {
                    type: 'organization',
                    idKey: 'id',
                    parentIdKey: 'parentId',
                    node: {
                        title: {
                            key: 'name',
                            itemStyler: ({ datum }: { datum: any }) =>
                                datum.job === 'Chief Executive Officer'
                                    ? { fill: '#ffd700', cornerRadius: 12, padding: 6 }
                                    : { fill: '#e0e8ff', cornerRadius: 4, padding: 4 },
                        },
                        subtitle: { key: 'job' },
                        labels: [{ key: 'location' }],
                    },
                },
            ],
        },
        assertions,
    },
    NODE_ITEM_STYLER_USES_IS_COLLAPSED: {
        // 'cto' is collapsed via initialState, so its itemStyler must see isCollapsed true.
        options: {
            ...SIMPLE_ORG_CHART,
            initialState: { collapsed: ['cto'] },
            series: [
                {
                    type: 'organization',
                    idKey: 'id',
                    parentIdKey: 'parentId',
                    node: {
                        itemStyler: ({ isCollapsed }: { isCollapsed: boolean }) =>
                            isCollapsed
                                ? { fill: '#fff1e5', stroke: '#ff7faa', strokeWidth: 2, lineDash: [4, 2] }
                                : undefined,
                        title: { key: 'name' },
                        subtitle: { key: 'job' },
                        labels: [{ key: 'location' }],
                    },
                },
            ],
        },
        assertions,
    },
    TEXT_TIER_ITEM_STYLER_USES_IS_COLLAPSED: {
        // The styler lives on the title tier, so isCollapsed must reach text-tier styler params.
        options: {
            ...SIMPLE_ORG_CHART,
            initialState: { collapsed: ['cto'] },
            series: [
                {
                    type: 'organization',
                    idKey: 'id',
                    parentIdKey: 'parentId',
                    node: {
                        title: {
                            key: 'name',
                            itemStyler: ({ isCollapsed }: { isCollapsed: boolean }) =>
                                isCollapsed ? { color: '#ff7faa', fontStyle: 'italic' } : undefined,
                        },
                        subtitle: { key: 'job' },
                        labels: [{ key: 'location' }],
                    },
                },
            ],
        },
        assertions,
    },
    NODE_TEXT_FORMATTER_USES_IS_COLLAPSED: {
        options: {
            ...SIMPLE_ORG_CHART,
            initialState: { collapsed: ['cto'] },
            series: [
                {
                    type: 'organization',
                    idKey: 'id',
                    parentIdKey: 'parentId',
                    node: {
                        title: {
                            key: 'name',
                            formatter: ({ isCollapsed, value }: { isCollapsed: boolean; value: string }) =>
                                isCollapsed ? `${value} (collapsed)` : value,
                        },
                        subtitle: {
                            key: 'job',
                            formatter: ({ isCollapsed, value }: { isCollapsed: boolean; value: string }) =>
                                isCollapsed ? `${value} +` : value,
                        },
                        labels: [
                            {
                                key: 'location',
                                formatter: ({ isCollapsed, value }: { isCollapsed: boolean; value: string }) =>
                                    isCollapsed ? `${value} *` : value,
                            },
                        ],
                    },
                },
            ],
        },
        assertions,
    },
    TEXT_TIER_BACKING_BOX_PARTIAL_OVERRIDE: {
        // Defaults, property-level values and itemStyler results must accumulate per datum.
        options: {
            ...SIMPLE_ORG_CHART,
            series: [
                {
                    type: 'organization',
                    idKey: 'id',
                    parentIdKey: 'parentId',
                    node: {
                        title: {
                            key: 'name',
                            stroke: '#006f9b',
                            strokeWidth: 1,
                            cornerRadius: 4,
                            padding: 4,
                            itemStyler: ({ datum }: { datum: any }) =>
                                datum.job === 'Chief Executive Officer' ? { fill: '#ffd700' } : undefined,
                        },
                        subtitle: { key: 'job' },
                        labels: [{ key: 'location' }],
                    },
                },
            ],
        },
        assertions,
    },
    DIRECTION_HORIZONTAL: {
        options: {
            ...SIMPLE_ORG_CHART,
            theme: { overrides: { organization: { series: { direction: 'horizontal' } } } },
        },
        assertions,
    },
    EXPANDER_ALL_AND_DIRECT_CHILDREN: {
        options: {
            ...SIMPLE_ORG_CHART,
            series: [
                {
                    ...SIMPLE_ORG_CHART.series[0],
                    expander: {
                        text: {
                            showDirectChildren: true,
                            showAllChildren: true,
                        },
                    },
                },
            ],
        },
        assertions,
    },
    EXPANDER_NO_CHILDREN: {
        options: {
            ...SIMPLE_ORG_CHART,
            series: [
                {
                    ...SIMPLE_ORG_CHART.series[0],
                    expander: {
                        text: {
                            showDirectChildren: false,
                            showAllChildren: false,
                        },
                    },
                },
            ],
        },
        assertions,
    },
    DIRECTION_HORIZONTAL_IMAGE_TOP: {
        options: {
            ...createTextImageExample('center', 'top'),
            theme: { overrides: { organization: { series: { direction: 'horizontal' } } } },
        },
        assertions,
    },
    DIRECTION_HORIZONTAL_IMAGE_RIGHT: {
        options: {
            ...createTextImageExample('left', 'right'),
            theme: { overrides: { organization: { series: { direction: 'horizontal' } } } },
        },
        assertions,
    },
    DIRECTION_HORIZONTAL_REVERSE: {
        options: {
            ...SIMPLE_ORG_CHART,
            theme: { overrides: { organization: { series: { direction: 'horizontal', reverse: true } } } },
        },
        assertions,
    },
    DIRECTION_VERTICAL_REVERSE: {
        options: {
            ...SIMPLE_ORG_CHART,
            theme: { overrides: { organization: { series: { direction: 'vertical', reverse: true } } } },
        },
        assertions,
    },
    STACKED: {
        options: {
            ...TEAM_DIRECTORY_ORG_CHART,
            initialState: { collapsed: [] },
            theme: { overrides: { organization: { series: { layout: { type: 'stacked', stackFromDepth: 3 } } } } },
        },
        assertions,
    },
    STACKED_VERTICAL_REVERSE: {
        options: {
            ...TEAM_DIRECTORY_ORG_CHART,
            initialState: { collapsed: [] },
            theme: {
                overrides: {
                    organization: {
                        series: {
                            layout: { type: 'stacked', stackFromDepth: 3 },
                            direction: 'vertical',
                            reverse: true,
                        },
                    },
                },
            },
        },
        assertions,
    },
    STACKED_HORIZONTAL: {
        options: {
            ...TEAM_DIRECTORY_ORG_CHART,
            initialState: { collapsed: [] },
            theme: {
                overrides: {
                    organization: {
                        series: { layout: { type: 'stacked', stackFromDepth: 3 }, direction: 'horizontal' },
                    },
                },
            },
        },
        assertions,
    },
    STACKED_HORIZONTAL_REVERSE: {
        options: {
            ...TEAM_DIRECTORY_ORG_CHART,
            initialState: { collapsed: [] },
            theme: {
                overrides: {
                    organization: {
                        series: {
                            layout: { type: 'stacked', stackFromDepth: 3 },
                            direction: 'horizontal',
                            reverse: true,
                        },
                    },
                },
            },
        },
        assertions,
    },
};

describe('OrganizationSeries', () => {
    // Bespoke: the bare creates here apply `setState` straight after creation, or set a size after preparation.
    setupMockConsole();
    let chart: any;

    afterEach(async () => {
        if (chart) {
            await waitForChartStability(chart);
            chart.destroy();
            (chart as unknown) = undefined;
        }
    });

    const ctx = setupMockCanvas();

    const compare = async (options?: MatchImageSnapshotOptions) => {
        await compareImageSnapshot(chart, ctx, options);
    };

    function getZoomRatios(c: any) {
        return c.getState()?.zoom as
            { ratioX?: { start?: number; end?: number }; ratioY?: { start?: number; end?: number } } | undefined;
    }

    // Bypasses the memento path's theme-template projection so the tests can assert exact zoom
    // states; `chart.setState({zoom: ...})` exercises the full state-restore pipeline instead.
    function setZoom(c: any, xMin: number, xMax: number, yMin: number, yMax: number) {
        deproxy(c).ctx.zoomManager?.updateZoom(
            { source: 'state-change', sourceDetail: 'unspecified' },
            { x: { min: xMin, max: xMax }, y: { min: yMin, max: yMax } }
        );
    }

    /** Every descendant of `node` (including itself) tagged `searchTag`, in DFS/paint order. */
    function findAllDescendantsByTag(node: Node, searchTag: number): Node[] {
        const found: Node[] = node.tag === searchTag ? [node] : [];
        if (node instanceof Group) {
            for (const child of node.children()) {
                found.push(...findAllDescendantsByTag(child, searchTag));
            }
        }
        return found;
    }

    function findCardNode(itemId: string): Node {
        const card = getOrganizationCards(chart).find(({ datum }) => datum.itemId === itemId);
        expect(card).toBeDefined();
        return card!.node;
    }

    /** The first scene node tagged `tag` within the card for `itemId` (the expander's own pill `Rect`). */
    function findTaggedNode(itemId: string, tag: OrganizationNodeTag): Node {
        const target = findAllDescendantsByTag(findCardNode(itemId), tag)[0];
        expect(target).toBeDefined();
        return target;
    }

    /** Canvas-space centre of the scene node tagged `tag` within the card for `itemId`. */
    function centreOf(itemId: string, tag: OrganizationNodeTag): { x: number; y: number } {
        return Transformable.toCanvas(findTaggedNode(itemId, tag)).computeCenter();
    }

    async function clickItem(itemId: string, tag: OrganizationNodeTag, opts?: { ctrlKey: boolean }): Promise<void> {
        const expander = centreOf(itemId, tag);
        await clickAction(expander.x, expander.y, opts)(chart);
        await waitForChartStability(chart);
    }

    async function hoverItem(itemId: string, tag = OrganizationNodeTag.Card): Promise<void> {
        const { x, y } = centreOf(itemId, tag);
        await hoverAction(x, y)(chart);
        await waitForChartStability(chart);
    }

    describe('#create', () => {
        it.each(Object.entries(EXAMPLES))(
            'for %s it should create chart instance as expected',
            async (_exampleName, example) => {
                const options: AgChartOptions = { ...example.options };

                chart = await createEnterpriseChart(options);
                await example.assertions(chart);

                if (example.warnings) {
                    for (const [index, message] of example.warnings.entries()) {
                        expect(console.warn).toHaveBeenNthCalledWith(
                            index + 1,
                            ...(Array.isArray(message) ? message : [message])
                        );
                    }
                }
                if (example.warnings == null || example.warnings.length === 0) {
                    expect(console.warn).not.toHaveBeenCalled();
                }
            }
        );

        it.each(Object.entries(EXAMPLES))(
            'for %s it should render to canvas as expected',
            async (_exampleName, example) => {
                const options: AgChartOptions = { ...example.options };

                chart = await createEnterpriseChart(options);
                await compare();

                if (example.extraScreenshotActions) {
                    await example.extraScreenshotActions(chart);
                    await compare();
                }
            }
        );
    });

    describe('node.itemStyler dimension params', () => {
        const createWithNodeStyler = (node: Record<string, unknown>) => {
            const captured: any[] = [];
            const options: AgChartOptions = {
                ...SIMPLE_ORG_CHART,
                series: [
                    {
                        type: 'organization',
                        idKey: 'id',
                        parentIdKey: 'parentId',
                        node: {
                            title: { key: 'name' },
                            subtitle: { key: 'job' },
                            labels: [{ key: 'location' }],
                            ...node,
                            itemStyler: (params: any) => {
                                captured.push(params);
                                return undefined;
                            },
                        },
                    },
                ],
            };
            return { options, captured };
        };

        it('AG-17992 passes undefined, not NaN/Infinity, for unconstrained width/height/maxWidth/maxHeight', async () => {
            const { options, captured } = createWithNodeStyler({});

            chart = await createEnterpriseChart(options);

            expect(captured.length).toBeGreaterThan(0);
            for (const params of captured) {
                expect(params.width).toBeUndefined();
                expect(params.height).toBeUndefined();
                expect(params.maxWidth).toBeUndefined();
                expect(params.maxHeight).toBeUndefined();
            }
        });

        it('AG-17992 reflects configured width/maxHeight and leaves the unset dimensions undefined', async () => {
            const { options, captured } = createWithNodeStyler({ width: 200, maxHeight: 150 });

            chart = await createEnterpriseChart(options);

            expect(captured.length).toBeGreaterThan(0);
            for (const params of captured) {
                expect(params.width).toBe(200);
                expect(params.maxHeight).toBe(150);
                expect(params.height).toBeUndefined();
                expect(params.maxWidth).toBeUndefined();
            }
        });
    });

    describe('expander chevron', () => {
        it('should render a point-down chevron when a node is expanded', async () => {
            const options: AgChartOptions = { ...SIMPLE_ORG_CHART };

            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should render a point-up chevron when a node is collapsed', async () => {
            const options: AgChartOptions = { ...SIMPLE_ORG_CHART };
            prepareEnterpriseTestOptions(options);

            chart = AgCharts.create(options);
            await chart.setState({ version: '13.3.0', collapsed: ['cto'] });
            await compare();
        });
    });

    describe('numeric ids', () => {
        const renderedItemIds = (c: ChartOrProxy<any>): number[] => {
            const ids: number[] = [];
            for (const { datum } of getOrganizationCards(c)) {
                if (!datum.collapsedByAncestor) {
                    expect(datum.itemId).toBeTypeOf('number');
                    ids.push(Number(datum.itemId));
                }
            }
            return ids.sort((a, b) => a - b);
        };

        it('should accept a numeric id in initialState.collapsed and collapse that node', async () => {
            const options: AgChartOptions = {
                ...NUMERIC_ID_ORG_CHART,
                initialState: { collapsed: [2] },
            };

            chart = await createEnterpriseChart(options);

            // setupMockConsole's afterEach fails the test on any console warning.
            expect(renderedItemIds(chart)).toEqual([1, 2, 3, 6]);
        });

        it('should round-trip a numeric collapsed id through setState', async () => {
            const options: AgChartOptions = { ...NUMERIC_ID_ORG_CHART };
            prepareEnterpriseTestOptions(options);

            chart = AgCharts.create(options);
            await chart.setState({ version: '13.3.0', collapsed: [2] });
            await waitForChartStability(chart);
            expect(renderedItemIds(chart)).toEqual([1, 2, 3, 6]);

            await chart.setState({ version: '13.3.0', collapsed: [] });
            await waitForChartStability(chart);
            expect(renderedItemIds(chart)).toEqual([1, 2, 3, 4, 5, 6]);
        });

        it('should toggle a numeric-id node via collapseItem then expandItem', async () => {
            const options: AgChartOptions = { ...NUMERIC_ID_ORG_CHART };

            chart = await createEnterpriseChart(options);

            const series = getSeriesInstance(chart, OrganizationSeries);
            const { collapsedManager } = series.ctx;

            series.collapseItem(2, 'api-call');
            expect(collapsedManager.isCollapsed(2)).toBe(true);

            // Expand must target node 2 by id, not misread the numeric id as a datumSelection index.
            series.expandItem(2, 'api-call');
            expect(collapsedManager.isCollapsed(2)).toBe(false);
        });

        it('should resolve a numeric id to the matching node, not a positional index', async () => {
            const options: AgChartOptions = { ...NUMERIC_ID_ORG_CHART };

            chart = await createEnterpriseChart(options);

            const node = getSeriesInstance(chart, OrganizationSeries).findNodeDatum(2);
            expect(node?.itemId).toBe(2);
            expect(node?.datum).toMatchObject({ name: 'Bob Smith' });
        });
    });

    describe('expand collapse', () => {
        describe('initialState', () => {
            it('should not show collapsed nodes', async () => {
                const options: AgChartOptions = {
                    ...SIMPLE_ORG_CHART,
                    initialState: {
                        collapsed: ['cto'],
                    },
                };

                chart = await createEnterpriseChart(options);
                await compare();
            });
        });

        describe('setState', () => {
            it('should collapse nodes', async () => {
                const options: AgChartOptions = { ...SIMPLE_ORG_CHART };
                prepareEnterpriseTestOptions(options);

                chart = AgCharts.create(options);
                await chart.setState({ version: '13.3.0', collapsed: ['cto'] });

                await compare();
            });

            it('should expand nodes', async () => {
                const options: AgChartOptions = {
                    ...SIMPLE_ORG_CHART,
                    initialState: {
                        collapsed: ['cto'],
                    },
                };
                prepareEnterpriseTestOptions(options);

                chart = AgCharts.create(options);
                await chart.setState({ version: '13.3.0', collapsed: [] });

                await compare();
            });

            it('should collapse and expand multiple states', async () => {
                const options: AgChartOptions = {
                    ...SIMPLE_ORG_CHART,
                    initialState: {
                        collapsed: ['cfo'],
                    },
                };
                prepareEnterpriseTestOptions(options);

                chart = AgCharts.create(options);
                await chart.setState({ version: '13.3.0', collapsed: ['cfo', 'cto'] });
                await chart.setState({ version: '13.3.0', collapsed: ['cfo'] });

                await compare();
            });

            it('should not leak labels onto sparse-tier nodes after collapse reuses scene nodes', async () => {
                // Collapsing forces Selection reuse: a scene node whose previous datum had labels
                // retains that text unless trailing nodes are trimmed.
                const options: AgChartOptions = {
                    data: [
                        { id: 'henry7', name: 'Henry VII', reign: 'King 1485 - 1509', parentId: null },
                        { id: 'henry8', name: 'Henry VIII', reign: 'King 1509 - 1547', parentId: 'henry7' },
                        { id: 'margaret', name: 'Margaret Tudor', reign: 'Queen of Scots', parentId: 'henry7' },
                        { id: 'mary1', name: 'Mary I', reign: 'Queen 1553 - 1558', parentId: 'henry8' },
                        { id: 'elizabeth1', name: 'Elizabeth I', reign: 'Queen 1558 - 1603', parentId: 'henry8' },
                        { id: 'frances', name: 'Frances Brandon', parentId: 'margaret' },
                        { id: 'jane', name: 'Lady Jane Grey', parentId: 'frances' },
                    ],
                    series: [
                        {
                            type: 'organization',
                            idKey: 'id',
                            parentIdKey: 'parentId',
                            node: {
                                title: { key: 'name' },
                                labels: [{ key: 'reign' }],
                            },
                        },
                    ],
                };

                chart = await createEnterpriseChart(options);
                await chart.setState({ version: '13.3.0', collapsed: ['henry8'] });
                await waitForChartStability(chart);

                const cards = getOrganizationCards(chart);
                const expectedReign: Record<string, string | undefined> = {
                    henry7: 'King 1485 - 1509',
                    henry8: 'King 1509 - 1547',
                    margaret: 'Queen of Scots',
                    frances: undefined,
                    jane: undefined,
                };
                const collapsedNodeIds = cards
                    .filter(({ datum }) => datum.collapsedByAncestor)
                    .map(({ datum }) => datum.itemId);
                expect(collapsedNodeIds).toEqual(['mary1', 'elizabeth1']);
                for (const { node, datum } of cards) {
                    if (datum.collapsedByAncestor) continue;
                    const renderedTexts = getOrganizationCardTexts(node).labels.filter((text) => text != null);
                    const expected = expectedReign[datum.itemId];
                    if (expected === undefined) {
                        expect(renderedTexts).toEqual([]);
                    } else {
                        expect(renderedTexts).toEqual([expected]);
                    }
                }
            });

            it('AG-17250 should keep node bbox stable across repeated programmatic toggles', async () => {
                // Card height must not grow on each expand/collapse cycle.
                const options: AgChartOptions = { ...SIMPLE_ORG_CHART };

                chart = await createEnterpriseChart(options);

                const captureBBoxes = () =>
                    getOrganizationCards(chart).map(({ node, datum }) => {
                        const { width, height } = node.getShapeBBox();
                        return { itemId: datum.itemId, width, height };
                    });

                const initial = captureBBoxes();
                expect(initial.length).toBeGreaterThan(0);

                for (let i = 0; i < 3; i++) {
                    await chart.setState({ version: '13.3.0', collapsed: ['cto'] });
                    await waitForChartStability(chart);
                    await chart.setState({ version: '13.3.0', collapsed: [] });
                    await waitForChartStability(chart);
                }

                expect(captureBBoxes()).toEqual(initial);
            });

            it('should respect text-tier itemStyler `enabled: false` (AG-17243)', async () => {
                // Auto-enable must not overwrite a styler's `enabled: false`.
                const options: AgChartOptions = {
                    ...SIMPLE_ORG_CHART,
                    initialState: { collapsed: ['cto'] },
                    series: [
                        {
                            type: 'organization',
                            idKey: 'id',
                            parentIdKey: 'parentId',
                            node: {
                                title: { key: 'name' },
                                subtitle: {
                                    key: 'job',
                                    itemStyler: ({ isCollapsed }: { isCollapsed: boolean }) =>
                                        isCollapsed ? { enabled: false } : undefined,
                                },
                                labels: [
                                    {
                                        key: 'location',
                                        itemStyler: ({ isCollapsed }: { isCollapsed: boolean }) =>
                                            isCollapsed ? { enabled: false } : undefined,
                                    },
                                ],
                            },
                        },
                    ],
                };
                chart = await createEnterpriseChart(options);
                await compare();
            });

            it('should re-evaluate isCollapsed-aware itemStylers across collapse/expand toggles', async () => {
                // Catches a stale-cache defect where `isCollapsed` is omitted from the style key.
                const options: AgChartOptions = {
                    ...SIMPLE_ORG_CHART,
                    series: [
                        {
                            type: 'organization',
                            idKey: 'id',
                            parentIdKey: 'parentId',
                            node: {
                                itemStyler: ({ isCollapsed }: { isCollapsed: boolean }) =>
                                    isCollapsed ? { fill: '#fff1e5', stroke: '#ff7faa', strokeWidth: 2 } : undefined,
                                title: { key: 'name' },
                                subtitle: { key: 'job' },
                                labels: [{ key: 'location' }],
                            },
                        },
                    ],
                };
                prepareEnterpriseTestOptions(options);

                chart = AgCharts.create(options);
                await chart.setState({ version: '13.3.0', collapsed: ['cto'] });
                await compare();
                await chart.setState({ version: '13.3.0', collapsed: [] });
                await compare();
            });
        });

        const linkVisibility = (c: ChartOrProxy<any>): Record<string, boolean> => {
            const out: Record<string, boolean> = {};
            for (const { node, datum } of getOrganizationLinks(c)) {
                out[`${String(datum.from.value)}->${String(datum.to.value)}`] = node.visible;
            }
            return out;
        };

        it('resolves a link parent by node-selection index, not data order, when collapsing', async () => {
            const options: AgChartOptions = { ...SIMPLE_ORG_CHART };

            chart = await createEnterpriseChart(options);

            const { nodeData } = getSeriesContextNodeData<OrganizationDatum>(chart);
            const graph = getOrganizationGraph(chart);
            const cfoVertex = graph.findVertexById('cfo')!;

            // Selection order and graph datumIndex only diverge when render order differs from data
            // order, so a reordered fixture must fail loudly rather than pass silently.
            expect(nodeData.map((d) => d.itemId)).toEqual(['ceo', 'cto', 'dev', 'qa', 'cfo', 'acc']);
            expect(getOrganizationNodeDatumIndex(chart, cfoVertex)).toBe(4);
            expect(graph.findNeighbourValue(cfoVertex, 'datumIndex')).toBe(2);
            expect(nodeData[2].itemId).toBe('dev');

            expect(linkVisibility(chart)).toEqual({
                'root->ceo': true,
                'ceo->cto': true,
                'cto->dev': true,
                'cto->qa': true,
                'ceo->cfo': true,
                'cfo->acc': true,
            });

            await clickItem('cfo', OrganizationNodeTag.Expander);

            expect(linkVisibility(chart)).toEqual({
                'root->ceo': true,
                'ceo->cto': true,
                'cto->dev': true,
                'cto->qa': true,
                'ceo->cfo': true,
                'cfo->acc': false,
            });
        });

        it('does not hide a link whose parent is uncollapsed but shares a graph datumIndex with a collapsed node', async () => {
            const options: AgChartOptions = {
                ...SIMPLE_ORG_CHART,
                data: [
                    ...new Caster(SIMPLE_ORG_CHART.data).assertNonNullish().value,
                    { id: 'intern', name: 'Grace Lee', job: 'Intern', location: 'London', parentId: 'dev' },
                ],
            };

            chart = await createEnterpriseChart(options);

            expect(getSeriesContextNodeData<OrganizationDatum>(chart).nodeData.map((d) => d.itemId)).toEqual([
                'ceo',
                'cto',
                'dev',
                'intern',
                'qa',
                'cfo',
                'acc',
            ]);

            await clickItem('dev', OrganizationNodeTag.Expander);

            expect(linkVisibility(chart)).toEqual({
                'root->ceo': true,
                'ceo->cto': true,
                'ceo->cfo': true,
                'cto->dev': true,
                'cto->qa': true,
                'dev->intern': false,
                'cfo->acc': true,
            });
        });
    });

    describe('item styler derived keys', () => {
        const cardDash = (c: any, itemId: string) => {
            const card = getOrganizationCards(c).find(({ datum }) => datum.itemId === itemId)!;
            return (findAllDescendantsByTag(card.node, OrganizationNodeTag.Card)[0] as Rect).lineDash;
        };
        // A link from the root has no parent node for a link styler to style.
        const linkDashes = (c: any) =>
            getOrganizationLinks(c)
                .filter(({ node }) => node.fromNode != null)
                .map(({ node }) => node.getPath()?.lineDash);

        async function dashes({ node, link }: { node?: object; link?: object }) {
            const created = await createEnterpriseChart({
                data: SIMPLE_ORG_CHART.data,
                series: [
                    {
                        type: 'organization',
                        idKey: 'id',
                        parentIdKey: 'parentId',
                        node: { title: { key: 'name' }, ...node },
                        link,
                    },
                ],
            });
            const result = { ceo: cardDash(created, 'ceo'), cto: cardDash(created, 'cto'), links: linkDashes(created) };
            created.destroy();
            return result;
        }

        it('scales a named node dash by the strokeWidth a node item styler returns', async () => {
            const styled = await dashes({
                node: {
                    lineDash: 'dash',
                    itemStyler: ({ datum }: any) => (datum.id === 'ceo' ? { strokeWidth: 4 } : {}),
                },
            });
            const wide = await dashes({ node: { lineDash: 'dash', strokeWidth: 4 } });
            const plain = await dashes({ node: { lineDash: 'dash' } });

            expect(styled.ceo).toEqual(wide.ceo);
            expect(styled.ceo).not.toEqual(plain.ceo);
            expect(styled.cto).toEqual(plain.cto);
        });

        it('scales each node dash by the strokeWidth its own item styler result returns', async () => {
            const widths: Record<string, number> = { ceo: 4, cto: 2 };
            const styled = await dashes({
                node: { lineDash: 'dash', itemStyler: ({ datum }: any) => ({ strokeWidth: widths[datum.id] ?? 1 }) },
            });
            const four = await dashes({ node: { lineDash: 'dash', strokeWidth: 4 } });
            const two = await dashes({ node: { lineDash: 'dash', strokeWidth: 2 } });

            expect(styled.ceo).toEqual(four.ceo);
            expect(styled.cto).toEqual(two.cto);
        });

        it('scales a named link dash by the strokeWidth a link item styler returns', async () => {
            const styled = await dashes({ link: { lineDash: 'dash', itemStyler: () => ({ strokeWidth: 4 }) } });
            const wide = await dashes({ link: { lineDash: 'dash', strokeWidth: 4 } });
            const plain = await dashes({ link: { lineDash: 'dash' } });

            expect(styled.links).toEqual(wide.links);
            expect(styled.links).not.toEqual(plain.links);
        });
    });

    describe('theme defaults', () => {
        it('should apply default highlight stroke when a node is hovered', async () => {
            // cornerRadius=0 lets JSDOM bbox-hit-test the rect; without the theme stroke default the
            // hovered node would render identically to its neighbours.
            const options: AgChartOptions = {
                ...SIMPLE_ORG_CHART,
                theme: {
                    overrides: {
                        organization: { series: { node: { cornerRadius: 0 } } },
                    },
                },
            };

            chart = await createEnterpriseChart(options);

            // Root card centre on the 800x600 mock canvas (card spans ~x=357-523, ~y=112-202).
            await hoverAction(440, 155)(chart);
            await compare();
        });

        it('should apply default highlight stroke when a node is set active', async () => {
            const options: AgChartOptions = {
                ...SIMPLE_ORG_CHART,
                series: SIMPLE_ORG_CHART.series.map((series) => ({ ...series, id: 'org' })),
                theme: {
                    overrides: {
                        organization: { series: { node: { cornerRadius: 0 } } },
                    },
                },
            };

            chart = await createEnterpriseChart(options);

            await chart.setState({
                version: chart.getState().version,
                active: { activeItem: { type: 'series-node', seriesId: 'org', itemId: 'cto' } },
            });
            // The state-driven highlight lands on a debounced animation frame, after the update
            // `setState` itself triggers has settled.
            await waitForChartStability(chart);
            await waitForChartStability(chart, 50);
            // Centring on the active item puts its card at a fractional x, where the accent
            // stroke's vertical edges antialias differently between skia builds — 12 pixels
            // between macOS and Linux, none of them structural.
            await compare(looserSnapshotDefaults());
        });
    });

    describe('active item highlight', () => {
        const buildOptions = (seriesOverrides: Record<string, unknown> = {}): AgChartOptions => ({
            ...SIMPLE_ORG_CHART,
            series: [
                {
                    type: 'organization',
                    id: 'org',
                    idKey: 'id',
                    parentIdKey: 'parentId',
                    node: { title: { key: 'name' }, subtitle: { key: 'job' }, cornerRadius: 0 },
                    ...seriesOverrides,
                },
            ],
        });

        async function setActive(itemId: string | number | undefined): Promise<void> {
            await chart.setState({
                version: chart.getState().version,
                active: {
                    activeItem: itemId == null ? undefined : { type: 'series-node', seriesId: 'org', itemId },
                },
            });
            // The state-driven highlight is applied on a debounced animation frame, which lands
            // after the update that `setState` itself triggers has settled.
            await waitForChartStability(chart);
            await waitForChartStability(chart, 50);
        }

        /** The card `Rect`'s paint style, which is what the highlight alters. */
        function cardStyle(itemId: string) {
            const card = new Caster(findTaggedNode(itemId, OrganizationNodeTag.Card)).cast(Rect).value;
            const { fill, stroke, strokeWidth, strokeOpacity } = card;
            return { fill, stroke, strokeWidth, strokeOpacity };
        }

        it('should style the active node exactly as hovering styles it', async () => {
            chart = await createEnterpriseChart(buildOptions());

            // Every card shares the default node style, so an untouched sibling is the reference.
            const defaultStyle = cardStyle('cfo');

            await setActive('cto');
            const activeStyle = cardStyle('cto');
            expect(activeStyle).not.toEqual(defaultStyle);
            expect(cardStyle('cfo')).toEqual(defaultStyle);

            await hoverItem('cto');
            expect(cardStyle('cto')).toEqual(activeStyle);
        });

        it('should resolve a numeric item id to its node', async () => {
            chart = await createEnterpriseChart(buildOptions());
            const defaultStyle = cardStyle('cfo');

            await setActive(1);

            expect(cardStyle('cto')).not.toEqual(defaultStyle);
        });

        it('should drop the highlight when the active item is cleared', async () => {
            chart = await createEnterpriseChart(buildOptions());
            const defaultStyle = cardStyle('cto');

            await setActive('cto');
            expect(cardStyle('cto')).not.toEqual(defaultStyle);

            await setActive(undefined);
            expect(cardStyle('cto')).toEqual(defaultStyle);
        });

        it('should drop the highlight when the pointer moves over empty space', async () => {
            chart = await createEnterpriseChart(buildOptions());
            const defaultStyle = cardStyle('cto');

            await setActive('cto');
            expect(cardStyle('cto')).not.toEqual(defaultStyle);

            // Chart background, clear of every card on the 800x600 mock canvas.
            await hoverAction(20, 580)(chart);
            // The unhighlight is delayed by `highlightManager.unhighlightDelay`.
            await waitForChartStability(chart, 150);

            expect(cardStyle('cto')).toEqual(defaultStyle);
        });

        // Organization tooltips are off by default, so a tooltip case has to opt in.
        it('should show the tooltip for the active node', async () => {
            chart = await createEnterpriseChart(buildOptions({ tooltip: { enabled: true } }));

            await setActive('cto');

            const tooltip = document.querySelector('.ag-charts-tooltip');
            expect(tooltip).toBeInstanceOf(HTMLElement);
            expect(tooltip?.hasAttribute('data-presented-as-popover')).toBe(true);
            expect(tooltip?.textContent).toContain('Bob Smith');
        });

        it('should hide the tooltip when the active item is cleared', async () => {
            chart = await createEnterpriseChart(buildOptions({ tooltip: { enabled: true } }));

            await setActive('cto');
            await setActive(undefined);
            // Removal is delayed, as it is for a hover leaving a node.
            await waitForChartStability(chart, 150);

            expect(document.querySelector('.ag-charts-tooltip')?.hasAttribute('data-presented-as-popover')).toBe(false);
        });

        it('should move the highlight to a hovered node, leaving the previously active one unstyled', async () => {
            chart = await createEnterpriseChart(buildOptions());
            const defaultStyle = cardStyle('cto');

            await setActive('cto');
            await hoverItem('cfo');

            expect(cardStyle('cto')).toEqual(defaultStyle);
            expect(cardStyle('cfo')).not.toEqual(defaultStyle);
        });

        it('should not style the active node when highlighting is disabled', async () => {
            chart = await createEnterpriseChart(buildOptions({ highlight: { enabled: false } }));
            const defaultStyle = cardStyle('cto');

            await setActive('cto');

            expect(cardStyle('cto')).toEqual(defaultStyle);
        });

        it('should style an active node whose ancestry was collapsed', async () => {
            chart = await createEnterpriseChart(buildOptions());
            const defaultStyle = cardStyle('cfo');

            await chart.setState({ version: chart.getState().version, collapsed: ['cto'] });
            await waitForChartStability(chart);
            await setActive('dev');

            expect(findCardNode('dev').visible).toBe(true);
            expect(cardStyle('dev')).not.toEqual(defaultStyle);
        });
    });

    describe('highlight updates', () => {
        const buildOptions = (nodeOverrides: Record<string, unknown> = {}): AgChartOptions => ({
            ...SIMPLE_ORG_CHART,
            series: [
                {
                    type: 'organization',
                    idKey: 'id',
                    parentIdKey: 'parentId',
                    node: { title: { key: 'name' }, subtitle: { key: 'job' }, ...nodeOverrides },
                },
            ],
        });

        function cardSize(itemId: string) {
            const { width, height } = getOrganizationCards(chart)
                .find(({ datum }) => datum.itemId === itemId)!
                .node.getShapeBBox();
            return { width, height };
        }

        it('should not lay the nodes out again when the highlight moves between nodes', async () => {
            chart = await createEnterpriseChart(buildOptions());
            const layoutUpdate = vi.spyOn(getNetworkLayout(chart), 'update');

            await hoverItem('cto');
            await hoverItem('cfo');

            expect(layoutUpdate).not.toHaveBeenCalled();
            const { stroke } = new Caster(findTaggedNode('cfo', OrganizationNodeTag.Card)).cast(Rect).value;
            expect(stroke).not.toEqual(
                new Caster(findTaggedNode('cto', OrganizationNodeTag.Card)).cast(Rect).value.stroke
            );
        });

        it('should keep a highlighted card the size every other card is laid out at', async () => {
            chart = await createEnterpriseChart(buildOptions());
            // The shortest card is the one a layout clamp stretches, so it shows a lost clamp.
            const before = cardSize('dev');
            expect(cardSize('ceo')).toEqual(before);

            await hoverItem('dev');

            expect(cardSize('dev')).toEqual(before);
        });

        it('should lay the nodes out again when a styler can restyle any node', async () => {
            chart = await createEnterpriseChart(buildOptions({ itemStyler: () => ({}) }));
            const layoutUpdate = vi.spyOn(getNetworkLayout(chart), 'update');

            await hoverItem('cto');

            expect(layoutUpdate).toHaveBeenCalled();
        });
    });

    describe('collapse updates', () => {
        // A square card makes the card and expander pill hit-testable in JSDOM (see .claude/rules/testing.md).
        const buildOptions = (
            nodeOverrides: Record<string, unknown> = {},
            data = SIMPLE_ORG_CHART.data
        ): AgChartOptions => ({
            ...SIMPLE_ORG_CHART,
            data,
            series: [
                {
                    type: 'organization',
                    idKey: 'id',
                    parentIdKey: 'parentId',
                    node: { title: { key: 'name' }, subtitle: { key: 'job' }, cornerRadius: 0, ...nodeOverrides },
                },
            ],
        });

        const visibleCardCount = () =>
            getOrganizationCards(chart).filter(({ datum }) => !datum.collapsedByAncestor).length;

        function restyledItemIds(restyled: { mock: { contexts: unknown[] } }) {
            const ids = new Map(getOrganizationCards(chart).map(({ node, datum }) => [node, datum.itemId]));
            return restyled.mock.contexts.map((node) => ids.get(node as OrganizationNode));
        }

        it('should toggle on every click at one point while toggling refits the viewport', async () => {
            chart = await createEnterpriseChart(buildOptions({}, REFITTING_ORG_CHART_DATA));

            await clickItem('vp-1', OrganizationNodeTag.Expander);
            await clickItem('vp-1', OrganizationNodeTag.Expander);

            const { x, y } = centreOf('vp-1', OrganizationNodeTag.Expander);
            const visibleCounts: number[] = [];
            for (let i = 0; i < 5; i++) {
                await clickAction(x, y)(chart);
                await waitForChartStability(chart);
                visibleCounts.push(visibleCardCount());
            }

            expect(visibleCounts).toEqual([11, 19, 11, 19, 11]);
        });

        it('should restyle only the card whose collapsed state changed', async () => {
            chart = await createEnterpriseChart(buildOptions());
            const restyled = vi.spyOn(OrganizationNode.prototype, 'update');

            await clickItem('cto', OrganizationNodeTag.Expander);
            expect(restyledItemIds(restyled)).toEqual(['cto']);

            restyled.mockClear();
            await clickItem('cto', OrganizationNodeTag.Expander);
            expect(restyledItemIds(restyled)).toEqual(['cto']);
        });

        it('should restyle every visible card when a styler can restyle any of them', async () => {
            chart = await createEnterpriseChart(buildOptions({ itemStyler: () => ({}) }));
            const restyled = vi.spyOn(OrganizationNode.prototype, 'update');

            await clickItem('cto', OrganizationNodeTag.Expander);

            expect(restyled).toHaveBeenCalledTimes(visibleCardCount());
        });

        it('should restyle every visible card when the options change', async () => {
            chart = await createEnterpriseChart(buildOptions());
            const restyled = vi.spyOn(OrganizationNode.prototype, 'update');

            await chart.update(prepareEnterpriseTestOptions(buildOptions({ fill: 'red' })));
            await waitForChartStability(chart);

            expect(restyled).toHaveBeenCalledTimes(visibleCardCount());
        });
    });

    describe('node part item stylers', () => {
        function textNode(itemId: string, text: string): Text {
            const walk = (node: Node): Text | undefined => {
                if (node instanceof Text && node.text === text) return node;
                if (!(node instanceof Group)) return;
                for (const child of node.children()) {
                    const found = walk(child);
                    if (found) return found;
                }
            };
            const found = walk(findCardNode(itemId));
            expect(found).toBeDefined();
            return found!;
        }

        it('draws a label itemStyler colour and an expander itemStyler style', async () => {
            chart = await createEnterpriseChart({
                ...SIMPLE_ORG_CHART,
                series: [
                    {
                        ...SIMPLE_ORG_CHART.series[0],
                        node: {
                            title: { key: 'name' },
                            subtitle: { key: 'job' },
                            labels: [{ key: 'location', itemStyler: () => ({ color: 'red' }) }],
                        },
                        expander: { lineDash: 'dash', itemStyler: () => ({ fill: 'lime', strokeWidth: 4 }) },
                    },
                ],
            } as AgChartOptions);

            const expander = new Caster(findTaggedNode('cfo', OrganizationNodeTag.Expander)).cast(Rect).value;
            expect(textNode('dev', 'New York').fill).toBe('red');
            expect([expander.fill, expander.strokeWidth, expander.lineDash]).toEqual(['lime', 4, [12, 8]]);
        });
    });

    describe('expander hoverStyle', () => {
        // node.cornerRadius=0 makes both the card and pill Rects bbox-hittable in JSDOM (see
        // .claude/rules/testing.md); expander.cornerRadius defaults to `../node/cornerRadius`.
        const buildOptions = (
            expanderOverrides?: Record<string, unknown>,
            nodeOverrides: Record<string, unknown> = {}
        ): AgChartOptions => ({
            ...SIMPLE_ORG_CHART,
            series: [
                {
                    type: 'organization',
                    idKey: 'id',
                    parentIdKey: 'parentId',
                    node: { title: { key: 'name' }, subtitle: { key: 'job' }, cornerRadius: 0, ...nodeOverrides },
                    ...(expanderOverrides ? { expander: expanderOverrides } : {}),
                },
            ],
        });

        /** The expander pill's own `Rect` scene node for the card belonging to `itemId`. */
        function expanderShapeNode(itemId: string): Rect {
            return new Caster(findTaggedNode(itemId, OrganizationNodeTag.Expander)).cast(Rect).value;
        }

        /** The expander's child-count `Text` node — also tagged Expander, alongside the pill `Rect`. */
        function expanderCountTextNode(itemId: string): Text {
            const candidates = findAllDescendantsByTag(findCardNode(itemId), OrganizationNodeTag.Expander);
            const textNode = candidates.find((node) => node instanceof Text);
            expect(textNode).toBeDefined();
            return new Caster(textNode).cast(Text).value;
        }

        it('applies the configured hoverStyle fill/stroke to the expander pill while hovered', async () => {
            const options = buildOptions({ hoverStyle: { fill: '#ff00ff', stroke: '#00ffff' } });

            chart = await createEnterpriseChart(options);

            const unhovered = expanderShapeNode('cfo');
            const unhoveredFill = unhovered.fill;
            const unhoveredStroke = unhovered.stroke;
            const unhoveredStrokeWidth = unhovered.strokeWidth;

            await hoverItem('cfo', OrganizationNodeTag.Expander);

            const hovered = expanderShapeNode('cfo');
            expect(hovered.fill).toBe('#ff00ff');
            expect(hovered.stroke).toBe('#00ffff');
            expect(hovered.fill).not.toBe(unhoveredFill);
            expect(hovered.stroke).not.toBe(unhoveredStroke);
            // Properties hoverStyle doesn't override must survive unchanged, not fall through to a
            // scene-node default (e.g. `strokeWidth ?? 0`).
            expect(hovered.strokeWidth).toBe(unhoveredStrokeWidth);
        });

        it('leaves the expander pill at its un-hovered style when the card, not the pill, is hovered', async () => {
            const options = buildOptions({ hoverStyle: { fill: '#ff00ff', stroke: '#00ffff' } });

            chart = await createEnterpriseChart(options);

            const unhovered = expanderShapeNode('cfo');
            const unhoveredFill = unhovered.fill;
            const unhoveredStroke = unhovered.stroke;

            await hoverItem('cfo', OrganizationNodeTag.Card);

            const afterCardHover = expanderShapeNode('cfo');
            expect(afterCardHover.fill).toBe(unhoveredFill);
            expect(afterCardHover.stroke).toBe(unhoveredStroke);
            expect(afterCardHover.fill).not.toBe('#ff00ff');
        });

        it('applies hoverStyle to the expander pill independently of node.clickToExpand', async () => {
            const options = buildOptions(
                { hoverStyle: { fill: '#ff00ff', stroke: '#00ffff' } },
                { clickToExpand: true }
            );

            chart = await createEnterpriseChart(options);

            const unhovered = expanderShapeNode('cfo');
            const unhoveredFill = unhovered.fill;
            const unhoveredStroke = unhovered.stroke;

            await hoverItem('cfo', OrganizationNodeTag.Expander);

            const hovered = expanderShapeNode('cfo');
            expect(hovered.fill).toBe('#ff00ff');
            expect(hovered.stroke).toBe('#00ffff');
            expect(hovered.fill).not.toBe(unhoveredFill);
            expect(hovered.stroke).not.toBe(unhoveredStroke);
        });

        it('applies hoverStyle over itemStyler output while hovered, reverting once the pointer moves off the pill', async () => {
            const options = buildOptions({
                itemStyler: ({ datum }: { datum: any }) =>
                    datum.job === 'Chief Financial Officer' ? { fill: '#123456' } : undefined,
                hoverStyle: { fill: '#ff00ff' },
            });

            chart = await createEnterpriseChart(options);

            expect(expanderShapeNode('cfo').fill).toBe('#123456');

            await hoverItem('cfo', OrganizationNodeTag.Expander);
            expect(expanderShapeNode('cfo').fill).toBe('#ff00ff');

            await hoverItem('cfo', OrganizationNodeTag.Card);
            expect(expanderShapeNode('cfo').fill).toBe('#123456');
        });

        it('resolves a real, distinct default hover fill for the expander pill when no hoverStyle is configured', async () => {
            const options = buildOptions();

            chart = await createEnterpriseChart(options);

            const unhoveredFill = expanderShapeNode('cfo').fill;
            expect(typeof unhoveredFill).toBe('string');

            await hoverItem('cfo', OrganizationNodeTag.Expander);

            const hoveredFill = expanderShapeNode('cfo').fill;
            expect(typeof hoveredFill).toBe('string');
            expect(hoveredFill).not.toBe(unhoveredFill);
        });

        it('uses the theme button-hover colour as the default hover fill, independently of the expander fill', async () => {
            const themed = buildOptions();
            chart = await createEnterpriseChart(themed);
            await hoverItem('cfo', OrganizationNodeTag.Expander);
            const themedHoverFill = expanderShapeNode('cfo').fill;
            chart.destroy();

            // The default is a fixed accentColor/backgroundColor mix (the button hover state), so a
            // user-set expander fill must not move it — the r1 behaviour this replaces did move with it.
            const custom = buildOptions({ fill: '#804000' });
            chart = await createEnterpriseChart(custom);

            expect(expanderShapeNode('cfo').fill).toBe('#804000');

            await hoverItem('cfo', OrganizationNodeTag.Expander);

            expect(expanderShapeNode('cfo').fill).toBe(themedHoverFill);
        });

        it('leaves the expander stroke unchanged on hover by default — the default treatment is fill-only', async () => {
            const options = buildOptions();

            chart = await createEnterpriseChart(options);

            const unhoveredStroke = expanderShapeNode('cfo').stroke;

            await hoverItem('cfo', OrganizationNodeTag.Expander);

            expect(expanderShapeNode('cfo').stroke).toBe(unhoveredStroke);
        });

        it('requests exactly one series update for a card-to-pill move, and none for a repeat hover at the same point', async () => {
            const options = buildOptions({ hoverStyle: { fill: '#ff00ff' } });

            chart = await createEnterpriseChart(options);

            const cardCentre = centreOf('cfo', OrganizationNodeTag.Card);
            const pillCentre = centreOf('cfo', OrganizationNodeTag.Expander);

            await hoverAction(cardCentre.x, cardCentre.y)(chart);
            await waitForChartStability(chart);

            const emitSpy = vi.spyOn(deproxy(chart).ctx.eventsHub, 'emit');
            const requestUpdateCount = () =>
                emitSpy.mock.calls.filter(([event]) => event === 'chart:request-update').length;

            // Two requests: one repaint for the highlight change and one SERIES_UPDATE to re-resolve
            // expander paint. They coalesce into a single frame, so only the bound matters.
            await hoverAction(pillCentre.x, pillCentre.y)(chart);
            await waitForChartStability(chart);
            expect(requestUpdateCount()).toBe(2);

            emitSpy.mockClear();
            await hoverAction(pillCentre.x, pillCentre.y)(chart);
            await waitForChartStability(chart);
            expect(requestUpdateCount()).toBe(0);

            emitSpy.mockRestore();
        });

        it('applies hoverStyle text.color/fontWeight to the expander count text while hovered, reverting once unhovered', async () => {
            const options = buildOptions({ hoverStyle: { text: { color: '#334455', fontWeight: 'bold' } } });

            chart = await createEnterpriseChart(options);

            const unhovered = expanderCountTextNode('cfo');
            const unhoveredColor = unhovered.fill;
            const unhoveredFontWeight = unhovered.fontWeight;
            const unhoveredFontSize = unhovered.fontSize;

            await hoverItem('cfo', OrganizationNodeTag.Expander);

            const hovered = expanderCountTextNode('cfo');
            expect(hovered.fill).toBe('#334455');
            expect(hovered.fontWeight).toBe('bold');
            expect(hovered.fill).not.toBe(unhoveredColor);
            expect(hovered.fontWeight).not.toBe(unhoveredFontWeight);
            // hoverStyle.text has no fontSize, so it must fall through untouched.
            expect(hovered.fontSize).toBe(unhoveredFontSize);

            await hoverItem('cfo', OrganizationNodeTag.Card);

            const afterUnhover = expanderCountTextNode('cfo');
            expect(afterUnhover.fill).toBe(unhoveredColor);
            expect(afterUnhover.fontWeight).toBe(unhoveredFontWeight);
        });

        it('reverts the expander pill hover style once the pointer leaves the series area entirely', async () => {
            const options = buildOptions({ hoverStyle: { fill: '#ff00ff', stroke: '#00ffff' } });

            chart = await createEnterpriseChart(options);

            const unhoveredFill = expanderShapeNode('cfo').fill;
            const unhoveredStroke = expanderShapeNode('cfo').stroke;

            await hoverItem('cfo', OrganizationNodeTag.Expander);
            expect(expanderShapeNode('cfo').fill).toBe('#ff00ff');
            expect(expanderShapeNode('cfo').stroke).toBe('#00ffff');

            // (2, 2) must stay outside the series rect (default chart padding is 20px) for the
            // leave below to be a real mouseleave rather than another move-off-pill.
            const seriesRect = getSeriesRect(chart);
            expect(seriesRect.containsPoint(2, 2)).toBe(false);

            // Outside the series rect a real 'mouseleave' fires, but the clear is debounced by
            // `highlightManager.unhighlightDelay`, so advance past it.
            await hoverAction(2, 2)(chart);
            await waitForChartStability(chart, deproxy(chart).ctx.highlightManager.unhighlightDelay + 50);

            expect(expanderShapeNode('cfo').fill).toBe(unhoveredFill);
            expect(expanderShapeNode('cfo').stroke).toBe(unhoveredStroke);
        });

        it('keeps the hover style on the pill under a still pointer when a click refits the chart', async () => {
            chart = await createEnterpriseChart({
                ...buildOptions({ hoverStyle: { fill: '#ff00ff' } }),
                data: REFITTING_ORG_CHART_DATA,
            });
            // The first toggle moves the pill out from under the pointer; later ones keep it anchored.
            await clickItem('vp-1', OrganizationNodeTag.Expander);
            await hoverItem('vp-1', OrganizationNodeTag.Expander);

            const { x, y } = centreOf('vp-1', OrganizationNodeTag.Expander);
            for (let i = 0; i < 2; i++) {
                const zoomBefore = chart.getState().zoom;
                await clickAction(x, y)(chart);
                await waitForChartStability(chart);

                expect(chart.getState().zoom).not.toEqual(zoomBefore);
                expect(centreOf('vp-1', OrganizationNodeTag.Expander)).toEqual({
                    x: expect.closeTo(x),
                    y: expect.closeTo(y),
                });
                expect(expanderShapeNode('vp-1').fill).toBe('#ff00ff');
            }
        });

        it('clears the hover style on the pill when the user zooms, even with the pill still under the pointer', async () => {
            chart = await createEnterpriseChart({
                ...buildOptions({ hoverStyle: { fill: '#ff00ff' } }),
                data: REFITTING_ORG_CHART_DATA,
            });
            const unhoveredFill = expanderShapeNode('vp-1').fill;
            await hoverItem('vp-1', OrganizationNodeTag.Expander);
            expect(expanderShapeNode('vp-1').fill).toBe('#ff00ff');

            const { x, y } = centreOf('vp-1', OrganizationNodeTag.Expander);
            const zoomBefore = chart.getState().zoom;
            await scrollAction(x, y, -1)(chart);
            await waitForChartStability(chart);

            expect(chart.getState().zoom).not.toEqual(zoomBefore);
            expect(centreOf('vp-1', OrganizationNodeTag.Expander)).toEqual({
                x: expect.closeTo(x),
                y: expect.closeTo(y),
            });
            expect(expanderShapeNode('vp-1').fill).toBe(unhoveredFill);
        });
    });

    describe('expander border cut-out', () => {
        // A red card border makes the pixels attributable: any red inside the pill can only have
        // come from the card's stroke running behind it.
        const buildOptions = (
            expander: Record<string, unknown>,
            node: Record<string, unknown> = {}
        ): AgChartOptions => ({
            ...SIMPLE_ORG_CHART,
            series: [
                {
                    type: 'organization',
                    idKey: 'id',
                    parentIdKey: 'parentId',
                    node: {
                        title: { key: 'name' },
                        subtitle: { key: 'job' },
                        cornerRadius: 0,
                        stroke: '#ff0000',
                        strokeWidth: 4,
                        ...node,
                    },
                    // The pill's stroke defaults to the node's, so give it one of its own — otherwise
                    // the probe counts the pill's own outline as border bleed-through.
                    expander: { cornerRadius: 0, stroke: '#0000ff', ...expander },
                },
            ],
        });

        function countCardStrokePixels(region: BBox): number {
            const image = ctx.snapshot();
            let count = 0;
            for (let y = Math.ceil(region.y); y < Math.floor(region.y + region.height); y++) {
                for (let x = Math.ceil(region.x); x < Math.floor(region.x + region.width); x++) {
                    const offset = (y * image.width + x) * 4;
                    const [r, g, b] = image.data.slice(offset, offset + 3);
                    if (r > 200 && g < 120 && b < 120) count++;
                }
            }
            return count;
        }

        it.each([0, 0.1, 0.5, 1])(
            'keeps the card border out of the expander pill at expander.fillOpacity %s',
            async (fillOpacity) => {
                const options = buildOptions({ fillOpacity });

                chart = await createEnterpriseChart(options);

                const pill = Transformable.toCanvas(findTaggedNode('ceo', OrganizationNodeTag.Expander));

                expect(countCardStrokePixels(pill.clone().shrink(1))).toBe(0);
                // Control: the same border line is still drawn either side of the pill, so a zero
                // count above means the cut-out worked rather than that the border never rendered.
                expect(countCardStrokePixels(new BBox(pill.x - 21, pill.y, 20, pill.height))).toBeGreaterThan(0);
            }
        );

        it('cuts out the pill outline rather than its bounding box when the expander is rounded', async () => {
            // The card border must still run through the wedges between the corner arcs and the pill's
            // box, which a rectangular cut-out would erase.
            const options = buildOptions({ cornerRadius: 40, strokeWidth: 1, fillOpacity: 0 }, { strokeWidth: 20 });

            chart = await createEnterpriseChart(options);

            const pill = Transformable.toCanvas(findTaggedNode('ceo', OrganizationNodeTag.Expander));
            const radius = pill.height / 2;

            // Inside the arc, where the pill genuinely covers the border.
            expect(
                countCardStrokePixels(new BBox(pill.x + radius, pill.y + 1, pill.width - 2 * radius, pill.height - 2))
            ).toBe(0);
            // Outside it, in the pill's own bounding box — the border must survive here.
            expect(countCardStrokePixels(new BBox(pill.x, pill.y, radius, pill.height))).toBeGreaterThan(0);
        });
    });

    describe('node labels', () => {
        it('should render when a labels-array entry has `enabled: false` (AG-17252)', async () => {
            // A disabled label entry must be skipped silently, not crash `dataModel`.
            const options: AgChartOptions = {
                ...SIMPLE_ORG_CHART,
                series: [
                    {
                        type: 'organization',
                        idKey: 'id',
                        parentIdKey: 'parentId',
                        node: {
                            title: { key: 'name' },
                            subtitle: { key: 'job' },
                            labels: [{ key: 'location', enabled: false }, { key: 'tenure' }],
                        },
                    },
                ],
            };
            chart = await createEnterpriseChart(options);
            await compare();
            expect(console.error).not.toHaveBeenCalled();
        });
    });

    describe('series-area clipping', () => {
        it('should clip dragged content to the series area so nodes do not bleed into the title', async () => {
            // TALL_ORG_CHART overflows vertically, so dragging upward lands a card on the
            // series-area top boundary, where the clip-rect must cut it off.
            const options: AgChartOptions = {
                ...TALL_ORG_CHART,
                title: { text: 'Organisation Chart', fontSize: 18 },
                subtitle: { text: 'Reporting structure' },
            };

            chart = await createEnterpriseChart(options);

            setZoom(chart, 0.4, 0.6, 0.41, 0.61);
            await waitForChartStability(chart);

            // Drag far enough that an upper card straddles the title boundary.
            await dragAction({ x: 400, y: 580 }, { x: 400, y: 50 })(chart);

            await compare();
        });
    });

    describe('drag-to-select hit-testing', () => {
        it('should hit-test against the card only, excluding the expander pill overhang', async () => {
            // The expander pill overhangs below each parent card; a drag-rect touching only that
            // overhang must not pick the node.
            const options: AgChartOptions = { ...SIMPLE_ORG_CHART };

            chart = await createEnterpriseChart(options);

            const series = getSeriesInstance(chart, OrganizationSeries);

            // A parent node has an expander, so its full bbox overhangs its card (shape) bbox.
            let target: { datumIndex: number; cardBox: BBox; fullBox: BBox } | undefined;
            for (const { node, datum } of getOrganizationCards(chart)) {
                if (target || datum.collapsedByAncestor) continue;
                const cardBox = Transformable.toCanvas(node, node.getShapeBBox());
                const fullBox = Transformable.toCanvas(node, node.getFullBBox());
                if (fullBox.height > cardBox.height + 1) {
                    target = { datumIndex: datum.datumIndex, cardBox, fullBox };
                }
            }

            expect(target).toBeDefined();
            const { datumIndex, cardBox, fullBox } = target!;

            const cardBottom = cardBox.y + cardBox.height;
            const overhang = fullBox.y + fullBox.height - cardBottom;
            expect(overhang).toBeGreaterThan(1);

            const pickedIndices = (box: BBox) =>
                new Set<number>([...series.pickNodesInBBox(box)].map((d) => d.datumIndex));

            // A rect covering only the expander overhang strip below the card must not pick the node.
            const expanderOnly = new BBox(fullBox.x, cardBottom + 0.5, fullBox.width, overhang - 0.5);
            expect(pickedIndices(expanderOnly).has(datumIndex)).toBe(false);

            // Control: a rect over the card interior does pick the node.
            const cardInterior = new BBox(cardBox.x + cardBox.width / 2, cardBox.y + cardBox.height / 2, 1, 1);
            expect(pickedIndices(cardInterior).has(datumIndex)).toBe(true);
        });
    });

    describe('node content key warnings', () => {
        type OrgNodeOptions = NonNullable<AgOrganizationSeriesOptions['node']>;

        const createWithNode = async (node: OrgNodeOptions, data = SIMPLE_ORG_CHART.data) => {
            const options: AgChartOptions = {
                data,
                series: [{ type: 'organization', id: 'org', idKey: 'id', parentIdKey: 'parentId', node }],
            };
            chart = await createEnterpriseChart(options);
        };

        const missingKeyWarning = (key: string) => [
            `AG Charts - the key '${key}' was not found in any data element for org.`,
        ];

        it.each<[string, OrgNodeOptions]>([
            ['title', { title: { key: 'nope' }, subtitle: { key: 'job' }, labels: [{ key: 'location' }] }],
            ['subtitle', { title: { key: 'name' }, subtitle: { key: 'nope' }, labels: [{ key: 'location' }] }],
            [
                'image',
                {
                    image: { key: 'nope' },
                    title: { key: 'name' },
                    subtitle: { key: 'job' },
                    labels: [{ key: 'location' }],
                },
            ],
            ['labels[]', { title: { key: 'name' }, subtitle: { key: 'job' }, labels: [{ key: 'nope' }] }],
        ])('should warn when node.%s.key is not found in any data element', async (_name, node) => {
            await createWithNode(node);
            expectWarningsCalls().toEqual([missingKeyWarning('nope')]);
        });

        it('should not warn when image and subtitle keys are left at their defaults and absent from the data', async () => {
            await createWithNode(
                { title: { key: 'name' } },
                SIMPLE_ORG_CHART.data!.map(({ id, parentId, name }: any) => ({ id, parentId, name }))
            );
            expect(console.warn).not.toHaveBeenCalled();
        });

        it.each(['image', 'subtitle'] as const)(
            'should warn when node.%s.key is explicitly set to its default name and not found in any data element',
            async (key) => {
                await createWithNode(
                    { title: { key: 'name' }, [key]: { key } },
                    SIMPLE_ORG_CHART.data!.map(({ id, parentId, name }: any) => ({ id, parentId, name }))
                );
                expectWarningsCalls().toEqual([missingKeyWarning(key)]);
            }
        );

        it('should warn when a theme override sets a key that is not found in any data element', async () => {
            const options: AgChartOptions = {
                data: SIMPLE_ORG_CHART.data!.map(({ id, parentId, name }: any) => ({ id, parentId, name })),
                theme: { overrides: { organization: { series: { node: { subtitle: { key: 'subtitle' } } } } } },
                series: [
                    {
                        type: 'organization',
                        id: 'org',
                        idKey: 'id',
                        parentIdKey: 'parentId',
                        node: { title: { key: 'name' } },
                    },
                ],
            };
            chart = await createEnterpriseChart(options);
            expectWarningsCalls().toEqual([missingKeyWarning('subtitle')]);
        });

        it('should warn when a data update drops every element with an explicit key', async () => {
            await createWithNode({ image: { key: 'avatar' }, title: { key: 'name' } });
            chart.updateDelta({
                data: SIMPLE_ORG_CHART.data!.map(({ id, parentId, name }: any) => ({ id, parentId, name })),
            });
            await waitForChartStability(chart);
            expectWarningsCalls().toEqual([missingKeyWarning('avatar')]);
        });

        it('should not warn when a key is present in only some data elements', async () => {
            await createWithNode({ image: { key: 'avatar' }, title: { key: 'name' } });
            chart.updateDelta({ data: SIMPLE_ORG_CHART.data!.slice(0, 4) });
            await waitForChartStability(chart);
            expect(console.warn).not.toHaveBeenCalled();
        });
    });

    describe('layout', () => {
        it('should not overlap younger siblings over older siblings with no children', async () => {
            const options: AgChartOptions = {
                ...SIMPLE_ORG_CHART,
                data: [
                    { id: 'ceo', name: 'Alice Chen', job: 'Chief Executive Officer', parentId: null },
                    { id: 'cto', name: 'Bob Smith', job: 'Chief Technology Officer', parentId: 'ceo' },
                    { id: 'cfo', name: 'Carol Wu', job: 'Chief Financial Officer', parentId: 'ceo' },
                    { id: 'acc', name: 'Frank Cash', job: 'Accountant', parentId: 'cfo' },
                ],
                series: [{ ...SIMPLE_ORG_CHART.series[0], node: { title: { key: 'name' }, subtitle: { key: 'job' } } }],
            };

            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should use outerSpacing for cousin gaps and innerSpacing for sibling gaps', async () => {
            // innerSpacing=20, outerSpacing=40: cousin gap (D↔E) must exceed sibling gaps.
            const options: AgChartOptions = {
                ...SIMPLE_ORG_CHART,
                data: [
                    { id: 'root', name: 'Root', job: 'Root', parentId: null },
                    { id: 'a', name: 'Parent A', job: 'Manager', parentId: 'root' },
                    { id: 'b', name: 'Parent B', job: 'Manager', parentId: 'root' },
                    { id: 'c', name: 'Child C', job: 'Report', parentId: 'a' },
                    { id: 'd', name: 'Child D', job: 'Report', parentId: 'a' },
                    { id: 'e', name: 'Child E', job: 'Report', parentId: 'b' },
                    { id: 'f', name: 'Child F', job: 'Report', parentId: 'b' },
                    { id: 'g', name: 'Parent G', job: 'Manager', parentId: 'root' },
                    { id: 'h', name: 'Child H', job: 'Report', parentId: 'g' },
                    { id: 'i', name: 'Child I', job: 'Report', parentId: 'h' },
                    { id: 'j', name: 'Child J', job: 'Report', parentId: 'i' },
                ],
                series: [
                    {
                        type: 'organization',
                        idKey: 'id',
                        parentIdKey: 'parentId',
                        innerSpacing: 20,
                        outerSpacing: 40,
                        node: { title: { key: 'name' }, subtitle: { key: 'job' } },
                    },
                ],
            };

            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('should wrap text within card bounds when node.maxWidth is set', async () => {
            const options: AgChartOptions = {
                data: [
                    {
                        id: 'root',
                        name: 'Alexandra Winterbottom-Richardson',
                        job: 'Senior Vice President of Global Operations and Strategic Initiatives',
                        location: 'San Francisco, California',
                        parentId: null,
                    },
                    {
                        id: 'child',
                        name: 'Bartholomew Fitzpatrick',
                        job: 'Regional Director of Business Development',
                        location: 'New York',
                        parentId: 'root',
                    },
                ],
                series: [
                    {
                        type: 'organization',
                        idKey: 'id',
                        parentIdKey: 'parentId',
                        node: {
                            maxWidth: 180,
                            title: { key: 'name' },
                            subtitle: { key: 'job' },
                            labels: [{ key: 'location' }],
                        },
                    },
                ],
            };

            chart = await createEnterpriseChart(options);
            await compare();
        });

        const LONG_LABEL_DATA = [
            {
                id: 'ceo',
                name: 'Alexandra Winterbottom-Richardson',
                job: 'Chief Technology Officer of Global Operations',
                location: 'San Francisco, California',
                parentId: null,
            },
            {
                id: 'cto',
                name: 'Bartholomew Fitzpatrick',
                job: 'Senior Vice President of Strategic Initiatives',
                location: 'New York, New York',
                parentId: 'ceo',
            },
            {
                id: 'coo',
                name: 'Charlotte Featherington-Smythe',
                job: 'Operations Manager for International Markets',
                location: 'London, United Kingdom',
                parentId: 'ceo',
            },
        ];

        it('AG-17253 should wrap long labels with explicit narrow maxWidth and wrapping: always', async () => {
            const options: AgChartOptions = {
                data: LONG_LABEL_DATA,
                series: [
                    {
                        type: 'organization',
                        idKey: 'id',
                        parentIdKey: 'parentId',
                        node: {
                            maxWidth: 140,
                            title: { key: 'name', wrapping: 'always' },
                            subtitle: { key: 'job', wrapping: 'always' },
                            labels: [{ key: 'location', wrapping: 'always' }],
                        },
                    },
                ],
            };

            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('AG-17253 should truncate long labels with explicit narrow maxWidth and truncate: true', async () => {
            const options: AgChartOptions = {
                data: LONG_LABEL_DATA,
                series: [
                    {
                        type: 'organization',
                        idKey: 'id',
                        parentIdKey: 'parentId',
                        node: {
                            maxWidth: 140,
                            title: { key: 'name', wrapping: 'never', truncate: true },
                            subtitle: { key: 'job', wrapping: 'never', truncate: true },
                            labels: [{ key: 'location', wrapping: 'never', truncate: true }],
                        },
                    },
                ],
            };

            chart = await createEnterpriseChart(options);
            await compare();
        });

        // Clamping the card via `maxWidth`/`maxHeight` must not leave children drawing outside it.
        //   plnkr.co/edit/qA05jRd478qdnhDe  (narrow width + height)
        const OVERFLOW_DATA = [
            {
                id: 'ceo',
                name: 'Alice Chen',
                job: 'Chief Executive Officer',
                location: 'London',
                avatar: `${process.cwd()}/packages/ag-charts-website/public/example-assets/docs-images/brandColorsTile.png`,
                parentId: null,
            },
            {
                id: 'cto',
                name: 'Bob Smith',
                job: 'Chief Technology Officer',
                location: 'London',
                avatar: `${process.cwd()}/packages/ag-charts-website/public/example-assets/docs-images/brandColorsTile.png`,
                parentId: 'ceo',
            },
            {
                id: 'cfo',
                name: 'Carol Wu',
                job: 'Chief Financial Officer',
                location: 'New York',
                avatar: `${process.cwd()}/packages/ag-charts-website/public/example-assets/docs-images/brandColorsTile.png`,
                parentId: 'ceo',
            },
        ];

        it('AG-17253 pt2 should clip image overflow when card narrower than image width', async () => {
            // maxWidth (30) is well under image.width (50); image must not poke out the card sides.
            const options: AgChartOptions = {
                data: OVERFLOW_DATA,
                series: [
                    {
                        type: 'organization',
                        idKey: 'id',
                        parentIdKey: 'parentId',
                        node: {
                            maxWidth: 30,
                            image: { key: 'avatar', position: 'top' },
                            title: { key: 'name' },
                            subtitle: { key: 'job' },
                            labels: [{ key: 'location' }],
                        },
                    },
                ],
            };

            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('AG-17253 pt2 should clip vertical overflow when card shorter than content (text-only)', async () => {
            // maxHeight (50) cannot fit title + subtitle + label; tiers that do not fit are hidden, and
            // anything left is cut at the card edge instead of bleeding onto the link/child rows below.
            const options: AgChartOptions = {
                data: OVERFLOW_DATA,
                series: [
                    {
                        type: 'organization',
                        idKey: 'id',
                        parentIdKey: 'parentId',
                        node: {
                            maxHeight: 50,
                            title: { key: 'name' },
                            subtitle: { key: 'job' },
                            labels: [{ key: 'location' }],
                        },
                    },
                ],
            };

            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('AG-17253 pt2 should clip vertical overflow with image-left layout', async () => {
            // image-left forces the card to be at least image.height tall (50); maxHeight=50 then
            // leaves too little room for every tier. Tiers that do not fit are hidden, the rest clipped.
            const options: AgChartOptions = {
                data: OVERFLOW_DATA,
                series: [
                    {
                        type: 'organization',
                        idKey: 'id',
                        parentIdKey: 'parentId',
                        node: {
                            maxHeight: 50,
                            image: { key: 'avatar', position: 'left' },
                            title: { key: 'name' },
                            subtitle: { key: 'job' },
                            labels: [{ key: 'location' }],
                        },
                    },
                ],
            };

            chart = await createEnterpriseChart(options);
            await compare();
        });

        it('AG-17253 pt2 should clip overflow when both maxWidth and maxHeight are narrow', async () => {
            // The theme-default 50x50 top image fills the card entirely, so both image bleed and text
            // overflow must be contained.
            const options: AgChartOptions = {
                data: OVERFLOW_DATA,
                series: [
                    {
                        type: 'organization',
                        idKey: 'id',
                        parentIdKey: 'parentId',
                        node: {
                            maxWidth: 50,
                            maxHeight: 50,
                            image: { key: 'avatar', position: 'top' },
                            title: { key: 'name' },
                            subtitle: { key: 'job' },
                            labels: [{ key: 'location' }],
                        },
                    },
                ],
            };

            chart = await createEnterpriseChart(options);
            await compare();
        });
    });

    describe('node text fit options', () => {
        type OrgNodeOptions = NonNullable<AgOrganizationSeriesOptions['node']>;
        const FIT_DATA = [
            {
                id: 'ceo',
                name: 'Alexandra Montgomery-Fairweather',
                job: 'Chief Executive Officer',
                location: 'London',
                parentId: null,
            },
            { id: 'cto', name: 'Bob', job: 'Chief Technology Officer', location: 'Edinburgh', parentId: 'ceo' },
        ];

        type NodeTexts = { id: string; title?: string; subtitle?: string; labels: (string | undefined)[] };

        const render = async (
            node: OrgNodeOptions,
            extra: Partial<AgStandaloneChartOptions> = {},
            data: any[] = FIT_DATA
        ) => {
            const options: AgStandaloneChartOptions = {
                data,
                series: [{ type: 'organization', idKey: 'id', parentIdKey: 'parentId', node }],
                ...extra,
            };
            chart?.destroy();
            chart = await createEnterpriseChart(options);
            const texts: NodeTexts[] = [];
            for (const card of getOrganizationCards(chart)) {
                texts.push({ id: String(card.datum.itemId), ...getOrganizationCardTexts(card.node) });
            }
            return { texts, series: getSeriesInstance(chart, OrganizationSeries) };
        };

        const titleOf = (texts: NodeTexts[], id = 'ceo') => texts.find((t) => t.id === id)?.title;
        const BASE_NODE: OrgNodeOptions = {
            maxWidth: 100,
            title: { key: 'name' },
            subtitle: { key: 'job' },
            labels: [{ key: 'location' }],
        };

        it('clips a wrapped tier to maxHeight by its lineHeight', async () => {
            const node = (lineHeight?: number): OrgNodeOptions => ({
                maxWidth: 200,
                maxHeight: 100,
                title: { key: 'name', lineHeight },
            });
            expect(titleOf((await render(node())).texts)).toContain('\n');
            expect(titleOf((await render(node(60))).texts)).toBe('Alexandra Montgomer…');
        });

        it('should default to truncate: true on every tier', async () => {
            const { series } = await render(BASE_NODE);
            const { title, subtitle, labels } = series.options.node;
            expect(labels).toHaveLength(1);
            for (const tier of [title, subtitle, labels![0]]) {
                expect(tier.truncate).toBe(true);
            }
        });

        it('should render the same text with no fit options as with truncate: true', async () => {
            const { texts: defaults } = await render(BASE_NODE);
            const { texts: explicit } = await render({
                ...BASE_NODE,
                title: { key: 'name', truncate: true },
                subtitle: { key: 'job', truncate: true },
                labels: [{ key: 'location', truncate: true }],
            });
            expect(explicit).toEqual(defaults);
            expect(titleOf(defaults)).toContain('…');
        });

        it('should hide text that does not fit with truncate: false', async () => {
            const { texts } = await render({
                ...BASE_NODE,
                title: { key: 'name', wrapping: 'never', truncate: false },
            });
            expect(titleOf(texts)).toBe('');
            expect(titleOf(texts, 'cto')).toBe('Bob');
        });

        it('should apply truncate from theme overrides', async () => {
            const { texts, series } = await render(
                { ...BASE_NODE, title: { key: 'name', wrapping: 'never' } },
                {
                    theme: {
                        overrides: {
                            organization: {
                                series: { node: { title: { truncate: false } } },
                            },
                        },
                    },
                }
            );
            expect(series.options.node.title.truncate).toBe(false);
            expect(titleOf(texts)).toBe('');
        });

        it('should pass truncate to text itemStyler params', async () => {
            const itemStyler = vi.fn(() => ({}));
            await render({ ...BASE_NODE, title: { key: 'name', itemStyler } });
            expect(itemStyler).toHaveBeenCalledWith(expect.objectContaining({ truncate: true }));
        });

        it('should not fit text vertically when no card height is configured', async () => {
            const { texts: unbounded } = await render({ ...BASE_NODE, maxWidth: undefined });
            const ceo = unbounded.find((t) => t.id === 'ceo')!;
            expect(ceo.title).toBe('Alexandra Montgomery-Fairweather');
            expect(ceo.labels).toEqual(['London']);
        });

        it('should empty the lower tiers when a configured maxHeight leaves them no room', async () => {
            const node: OrgNodeOptions = { ...BASE_NODE, maxWidth: undefined, maxHeight: 40 };
            const { texts: truncated } = await render(node);
            const ceo = truncated.find((t) => t.id === 'ceo')!;
            expect(ceo.title).toBe('Alexandra Montgomery-Fairweather');
            expect(ceo.labels).toEqual(['']);
        });

        // A single node, so no expander widens the bottom padding.
        const AVATAR_DATA = FIT_DATA.slice(0, 1).map((d) => ({
            ...d,
            avatar: `${process.cwd()}/packages/ag-charts-website/public/example-assets/docs-images/brandColorsTile.png`,
        }));
        // Reads the chart `render` created last.
        const ceoContentHeight = () => {
            let height = Number.NaN;
            for (const { node, datum } of getOrganizationCards(chart)) {
                if (datum.itemId === 'ceo') height = getOrganizationCardContentHeight(node);
            }
            return height;
        };

        it.each([false, true])(
            'should fit the text inside a configured maxHeight beside the expander (reverse: %s)',
            async (reverse) => {
                // 70 fits every tier beside the default edge padding but not beside the expander's wider one.
                for (const maxHeight of [55, 70, 85]) {
                    await render(
                        { ...BASE_NODE, maxWidth: undefined, maxHeight },
                        {
                            series: [
                                {
                                    type: 'organization',
                                    idKey: 'id',
                                    parentIdKey: 'parentId',
                                    reverse,
                                    node: { ...BASE_NODE, maxWidth: undefined, maxHeight },
                                },
                            ],
                        }
                    );
                    expect(ceoContentHeight()).toBeLessThanOrEqual(maxHeight + 0.5);
                }
            }
        );

        it('should fit the text inside a configured maxHeight above a bottom image', async () => {
            // 95 fits every tier when the label's 20px gap above the image is ignored, but not with it.
            for (const maxHeight of [95, 110]) {
                await render(
                    {
                        ...BASE_NODE,
                        maxWidth: undefined,
                        maxHeight,
                        image: { key: 'avatar', position: 'bottom', height: 20, spacing: 0 },
                        labels: [{ key: 'location', spacing: 20 }],
                    },
                    {},
                    AVATAR_DATA
                );
                expect(ceoContentHeight()).toBeLessThanOrEqual(maxHeight + 0.5);
            }
        });

        it('should not reserve a bottom image spacing that the layout does not use', async () => {
            const node: OrgNodeOptions = {
                ...BASE_NODE,
                maxWidth: undefined,
                image: { key: 'avatar', position: 'bottom', height: 20, spacing: 0 },
            };
            await render(node, {}, AVATAR_DATA);
            const maxHeight = ceoContentHeight() + 1;

            const { texts } = await render(
                { ...node, maxHeight, image: { key: 'avatar', position: 'bottom', height: 20, spacing: 200 } },
                {},
                AVATAR_DATA
            );
            expect(texts.find((t) => t.id === 'ceo')!.labels).toEqual(['London']);
        });

        it('should only reserve vertical tier padding when a backing box is drawn', async () => {
            await render({ ...BASE_NODE, maxWidth: undefined });
            const node: OrgNodeOptions = {
                ...BASE_NODE,
                maxWidth: undefined,
                maxHeight: ceoContentHeight() + 1,
                labels: [{ key: 'location', padding: { top: 100, bottom: 100 } }],
            };

            const { texts: plain } = await render(node);
            expect(plain.find((t) => t.id === 'ceo')!.labels).toEqual(['London']);

            const { texts: boxed } = await render({
                ...node,
                labels: [{ key: 'location', padding: { top: 100, bottom: 100 }, fill: 'red' }],
            });
            expect(boxed.find((t) => t.id === 'ceo')!.labels).toEqual(['']);
        });

        it('should fit wrapping: never text to a configured maxHeight', async () => {
            const node: OrgNodeOptions = { ...BASE_NODE, maxWidth: undefined, maxHeight: 40 };
            const { texts: hidden } = await render({
                ...node,
                labels: [{ key: 'location', wrapping: 'never', truncate: false }],
            });
            expect(hidden.find((t) => t.id === 'ceo')!.labels).toEqual(['']);

            const multiline = [{ id: 'ceo', name: 'First line\nSecond line\nThird line', parentId: null }];
            const { texts: truncated } = await render(
                { maxHeight: 40, title: { key: 'name', wrapping: 'never' }, subtitle: { enabled: false } },
                {},
                multiline
            );
            expect(titleOf(truncated)).toBe('First line…');
        });

        // One chart per budget, each node rendering a different fit configuration through the text stylers.
        type FitVariant = Pick<AgOrganizationSeriesNodeTextStyle, 'truncate' | 'wrapping'>;
        const renderFitVariants = async (variants: Record<string, FitVariant>, node: OrgNodeOptions, data: object) => {
            const variantStyler = ({ datum }: { datum: { name: string } }) => variants[datum.name];
            const options: AgChartOptions = {
                data: Object.keys(variants).map((name, i) => ({ id: i, name, parentId: i === 0 ? null : 0, ...data })),
                series: [
                    {
                        type: 'organization',
                        idKey: 'id',
                        parentIdKey: 'parentId',
                        node: {
                            ...node,
                            title: { key: 'name' },
                            subtitle: { key: 'job', itemStyler: variantStyler },
                            labels: [{ key: 'location', itemStyler: variantStyler }],
                        },
                    },
                ],
            };
            chart = await createEnterpriseChart(options);
            await compare();
        };

        it('should render each width fit option in a node with a configured maxWidth', async () => {
            await renderFitVariants(
                {
                    default: {},
                    'truncate: false': { truncate: false },
                    "wrapping: 'never'": { wrapping: 'never' },
                },
                { maxWidth: 120 },
                { job: 'Supercalifragilisticexpialidocious Officer', location: 'Edinburgh and the Lothians' }
            );
        });

        it('should render each height fit option in a node with a configured maxHeight', async () => {
            await renderFitVariants(
                {
                    default: {},
                    'no truncate': { truncate: false },
                    'never wrap': { wrapping: 'never' },
                },
                { maxWidth: 120, maxHeight: 100 },
                { job: 'Head of IT', location: 'London\nEdinburgh\nManchester\nGlasgow\nCardiff' }
            );
        });
    });

    describe('viewportGroup zoom transform', () => {
        // The windows below must be narrower than the content-fits floor, otherwise they request a
        // zoom further out than allowed and are refused outright, leaving the initial view.
        it('should render zoomed-in centred (x/y: 0.4–0.6)', async () => {
            // Only SQUARE_OVERFLOW_ORG_CHART has comparable fitX and fitY, so the requested ranges
            // survive being reduced to one shared scale.
            const options: AgChartOptions = { ...SQUARE_OVERFLOW_ORG_CHART };

            chart = await createEnterpriseChart(options);

            setZoom(chart, 0.4, 0.6, 0.4, 0.6);
            await compare();
        });

        it('should render zoomed-in off-centre (x/y: 0.51–0.59)', async () => {
            // Padding on each side leaves content spanning only ratios ~0.375–0.625, so framing
            // off-centre needs a deeper zoom and a window kept inside that span.
            const options: AgChartOptions = { ...SQUARE_OVERFLOW_ORG_CHART };

            chart = await createEnterpriseChart(options);

            setZoom(chart, 0.51, 0.59, 0.51, 0.59);
            await compare();
        });
    });

    describe('off-screen culling', () => {
        // Narrow enough to leave most of the tree out of view, yet deep enough for the cards to show their detail,
        // which is when links are drawn. Placed so that some cards lie just outside the viewport, within the margin.
        const ZOOMED_IN = [0.38, 0.42, 0.48, 0.52] as const;

        function isDetailHidden(c: ChartOrProxy<any>) {
            const { height } = getOrganizationCards(c)[0].node.getShapeBBox();
            return height * getNetworkViewport(c).scalingY < MIN_DETAIL_CARD_HEIGHT;
        }

        /** The on-screen box that the cards of `nodes` take up together, and the margin a drawn card may lie outside it. */
        function getScreenFrame(c: ChartOrProxy<any>, nodes: OrganizationNode[]) {
            const seriesRect = getNetworkSeriesRect(c);
            const { scalingX, scalingY, translationX, translationY } = getNetworkViewport(c);
            const { width, height } = nodes[0].getShapeBBox();

            const left = Math.min(...nodes.map((node) => node.translationX)) * scalingX + translationX;
            const top = Math.min(...nodes.map((node) => node.translationY)) * scalingY + translationY;
            const right =
                Math.max(...nodes.map((node) => node.translationX)) * scalingX + translationX + width * scalingX;
            const bottom =
                Math.max(...nodes.map((node) => node.translationY)) * scalingY + translationY + height * scalingY;

            const distanceOutside = Math.max(left - seriesRect.width, -right, top - seriesRect.height, -bottom);
            return {
                left,
                top,
                right,
                bottom,
                isOutside: distanceOutside > 0,
                isBeyondMargin: distanceOutside > height * scalingY,
            };
        }

        function getCardsDrawing(c: ChartOrProxy<any>) {
            return getOrganizationCards(c).map(({ node }) => ({
                drawn: node.visible,
                ...getScreenFrame(c, [node]),
            }));
        }

        function getLinksDrawing(c: ChartOrProxy<any>) {
            const cards = new Map(getOrganizationCards(c).map(({ node, datum }) => [datum.itemId, node]));

            return getOrganizationLinks(c).flatMap(({ node, datum }) => {
                const fromItemId = String(datum.from.value);
                const from = cards.get(fromItemId);
                const to = cards.get(String(datum.to.value));
                if (from == null || to == null) return [];

                return [{ fromItemId, from, drawn: node.visible, ...getScreenFrame(c, [from, to]) }];
            });
        }

        /** Every card is drawn when in range, and only then; the cull is by on-screen distance, not by data. */
        function expectDrawnWithinMargin(items: { drawn: boolean; isOutside: boolean; isBeyondMargin: boolean }[]) {
            expect(items.some(({ isBeyondMargin }) => isBeyondMargin)).toBe(true);
            expect(items.some(({ isOutside, isBeyondMargin }) => isOutside && !isBeyondMargin)).toBe(true);
            expect(items.some(({ isOutside }) => !isOutside)).toBe(true);
            expect(items.map(({ drawn }) => drawn)).toEqual(items.map(({ isBeyondMargin }) => !isBeyondMargin));
        }

        it('should draw only the cards within a card height of the viewport, and every card again once zoomed out', async () => {
            chart = await createEnterpriseChart({ ...SQUARE_OVERFLOW_ORG_CHART });
            expect(getCardsDrawing(chart).every(({ drawn }) => drawn)).toBe(true);

            setZoom(chart, ...ZOOMED_IN);
            await waitForChartStability(chart);
            expectDrawnWithinMargin(getCardsDrawing(chart));

            setZoom(chart, 0, 1, 0, 1);
            await waitForChartStability(chart);
            expect(getCardsDrawing(chart).every(({ drawn }) => drawn)).toBe(true);
        });

        it('should draw only the links within a card height of the viewport', async () => {
            chart = await createEnterpriseChart({ ...SQUARE_OVERFLOW_ORG_CHART });

            setZoom(chart, ...ZOOMED_IN);
            await waitForChartStability(chart);

            expect(isDetailHidden(chart)).toBe(false);
            expectDrawnWithinMargin(getLinksDrawing(chart));
        });

        it('should draw every link again once zooming out hides the detail, and cull them when zooming back in', async () => {
            chart = await createEnterpriseChart({ ...SQUARE_OVERFLOW_ORG_CHART });

            setZoom(chart, ...ZOOMED_IN);
            await waitForChartStability(chart);
            expect(getLinksDrawing(chart).some(({ drawn }) => !drawn)).toBe(true);

            setZoom(chart, 0, 1, 0, 1);
            await waitForChartStability(chart);
            expect(isDetailHidden(chart)).toBe(true);
            expect(getLinksDrawing(chart).every(({ drawn }) => drawn)).toBe(true);

            setZoom(chart, ...ZOOMED_IN);
            await waitForChartStability(chart);
            expect(isDetailHidden(chart)).toBe(false);
            expectDrawnWithinMargin(getLinksDrawing(chart));
        });

        it('should keep the links of a collapsed card undrawn, and cull the rest, until it is expanded', async () => {
            chart = await createEnterpriseChart({ ...SQUARE_OVERFLOW_ORG_CHART });

            setZoom(chart, ...ZOOMED_IN);
            await waitForChartStability(chart);

            const seriesRect = getNetworkSeriesRect(chart);
            const collapsing = getLinksDrawing(chart).find(
                ({ drawn, left, top, right, bottom }) =>
                    drawn && left > 0 && top > 0 && right < seriesRect.width && bottom < seriesRect.height
            );
            expect(collapsing).toBeDefined();
            const itemId = collapsing!.fromItemId;
            const linksOf = () => getLinksDrawing(chart).filter(({ fromItemId }) => fromItemId === itemId);
            const linksElsewhere = () => getLinksDrawing(chart).filter(({ fromItemId }) => fromItemId !== itemId);

            await clickItem(itemId, OrganizationNodeTag.Expander);
            expect(isDetailHidden(chart)).toBe(false);
            expect(linksOf().length).toBeGreaterThan(0);
            expect(linksOf().every(({ drawn }) => !drawn)).toBe(true);
            expectDrawnWithinMargin(linksElsewhere());

            await clickItem(itemId, OrganizationNodeTag.Expander);
            expect(isDetailHidden(chart)).toBe(false);
            expect(linksOf().map(({ drawn }) => drawn)).toEqual(linksOf().map(({ isBeyondMargin }) => !isBeyondMargin));
        });

        it('should draw the active item that setState pans into view', async () => {
            chart = await createEnterpriseChart({ ...OVERFLOWING_ORG_CHART });

            const seriesId = getSeriesAt(chart).id;
            await chart.setState({
                version: '13.3.0',
                zoom: { ratioX: { start: 0, end: 0.2 }, ratioY: { start: 0, end: 1 } },
                active: { activeItem: { type: 'series-node', seriesId, itemId: 'leaf-7-7' } },
            });
            await waitForChartStability(chart);

            expect(findCardNode('leaf-7-7').visible).toBe(true);
        });
    });

    // OVERFLOWING_ORG_CHART throughout: the content has to overflow the viewport for centring to have
    // anywhere to move the view to.
    describe('pan-to-active', () => {
        it('should pan to active item after setState when the node is outside the zoom window', async () => {
            const options: AgChartOptions = { ...OVERFLOWING_ORG_CHART };

            chart = await createEnterpriseChart(options);

            const seriesId = getSeriesAt(chart).id;
            await chart.setState({
                version: '13.3.0',
                zoom: { ratioX: { start: 0, end: 0.2 }, ratioY: { start: 0, end: 1 } },
                active: { activeItem: { type: 'series-node', seriesId, itemId: 'leaf-7-7' } },
            });
            await waitForChartStability(chart);

            const ratioX = getZoomRatios(chart)?.ratioX;
            expect(ratioX?.start).toBeDefined();
            expect(ratioX?.end).toBeDefined();

            // Centring on the node wins over the window requested in the same call, whose centre is 0.1.
            expect(Math.abs(((ratioX?.start ?? 0) + (ratioX?.end ?? 0)) / 2 - 0.1)).toBeGreaterThan(0.01);

            await compare();
        });

        it('should pan to the active item even when it is already within the zoom window', async () => {
            const options: AgChartOptions = { ...OVERFLOWING_ORG_CHART };

            chart = await createEnterpriseChart(options);

            const seriesId = getSeriesAt(chart).id;
            await chart.setState({
                version: '13.3.0',
                zoom: { ratioX: { start: 0.8, end: 1 }, ratioY: { start: 0, end: 1 } },
                active: { activeItem: { type: 'series-node', seriesId, itemId: 'leaf-7-4' } },
            });
            await waitForChartStability(chart);

            const ratioX = getZoomRatios(chart)?.ratioX;
            expect(ratioX?.start).toBeDefined();
            expect(ratioX?.end).toBeDefined();

            // A node already inside the window is centred too, rather than left where it sits: the
            // requested window is centred on 0.9.
            expect(Math.abs(((ratioX?.start ?? 0) + (ratioX?.end ?? 0)) / 2 - 0.9)).toBeGreaterThan(0.01);
        });

        it('should NOT pan when active item changes via hover (user-interaction source)', async () => {
            const options: AgChartOptions = { ...OVERFLOWING_ORG_CHART };

            chart = await createEnterpriseChart(options);
            setZoom(chart, 0.8, 1, 0, 1);
            await waitForChartStability(chart);

            const ratiosBefore = getZoomRatios(chart);

            // `activeManager.update` is the canonical hover simulation — JSDOM canvas
            // hit-testing is stubbed so DOM events can't drive picking (testing.md).
            const seriesId = getSeriesAt(chart).id;
            deproxy(chart).ctx.activeManager.update({ type: 'series-node', seriesId, itemId: 'leaf-7-4' }, undefined);
            await waitForChartStability(chart);

            const ratiosAfter = getZoomRatios(chart);
            expect(ratiosAfter?.ratioX?.start).toBeCloseTo(ratiosBefore?.ratioX?.start ?? 0.8, 6);
            expect(ratiosAfter?.ratioX?.end).toBeCloseTo(ratiosBefore?.ratioX?.end ?? 1, 6);
            expect(ratiosAfter?.ratioY?.start).toBeCloseTo(ratiosBefore?.ratioY?.start ?? 0, 6);
            expect(ratiosAfter?.ratioY?.end).toBeCloseTo(ratiosBefore?.ratioY?.end ?? 1, 6);
        });
    });

    describe('keyboard navigation', () => {
        // Same `(otherIndexDelta, datumIndexDelta)` deltas the seriesAreaManager dispatches for
        // arrow keys.
        const ARROW_UP = { datumIndexDelta: 0, otherIndexDelta: -1 };
        const ARROW_DOWN = { datumIndexDelta: 0, otherIndexDelta: 1 };
        const ARROW_LEFT = { datumIndexDelta: -1, otherIndexDelta: 0 };
        const ARROW_RIGHT = { datumIndexDelta: 1, otherIndexDelta: 0 };

        async function setupChart() {
            const options: AgChartOptions = { ...SIMPLE_ORG_CHART };
            chart = await createEnterpriseChart(options);
            return getSeriesInstance(chart, OrganizationSeries);
        }

        function press(series: OrganizationSeries, key: typeof ARROW_DOWN, datumIndex: number, otherIndex = 0) {
            return series.pickFocus({
                datumIndex: datumIndex + key.datumIndexDelta,
                datumIndexDelta: key.datumIndexDelta,
                otherIndex: otherIndex + key.otherIndexDelta,
                otherIndexDelta: key.otherIndexDelta,
            });
        }

        it('ArrowDown moves from the root to its first child', async () => {
            const series = await setupChart();
            const pick = press(series, ARROW_DOWN, 0, 0);
            expect(pick?.datum).toHaveProperty('itemId', 'cto');
            expect(pick?.otherIndex).toBe(2);
        });

        it('ArrowDown into a leaf is a no-op', async () => {
            const series = await setupChart();
            // dev is at nodeData[2], depth 3, leaf.
            expect(press(series, ARROW_DOWN, 2, 3)).toBeUndefined();
        });

        it('ArrowUp moves from a child to its parent', async () => {
            const series = await setupChart();
            // cfo (datumIndex 4, depth 2) → ceo (datumIndex 0, depth 1).
            const pick = press(series, ARROW_UP, 4, 2);
            expect(pick?.datum).toHaveProperty('itemId', 'ceo');
            expect(pick?.otherIndex).toBe(1);
        });

        it('ArrowUp at the top tier is a no-op', async () => {
            const series = await setupChart();
            expect(press(series, ARROW_UP, 0, 1)).toBeUndefined();
        });

        it('ArrowRight moves to the next sibling', async () => {
            const series = await setupChart();
            // cto (datumIndex 1) → cfo (datumIndex 4).
            const pick = press(series, ARROW_RIGHT, 1, 2);
            expect(pick?.datum).toHaveProperty('itemId', 'cfo');
        });

        it('ArrowLeft moves to the previous sibling', async () => {
            const series = await setupChart();
            // qa (datumIndex 3) → dev (datumIndex 2).
            const pick = press(series, ARROW_LEFT, 3, 3);
            expect(pick?.datum).toHaveProperty('itemId', 'dev');
        });

        it('ArrowRight at the last sibling clamps (no wrap)', async () => {
            const series = await setupChart();
            // qa is the last sibling under cto; ArrowRight should stay on qa.
            const pick = press(series, ARROW_RIGHT, 3, 3);
            expect(pick?.datum).toHaveProperty('itemId', 'qa');
        });

        it('ArrowDown into a collapsed node auto-expands to first child', async () => {
            const options: AgChartOptions = { ...SIMPLE_ORG_CHART, initialState: { collapsed: ['cto'] } };
            chart = await createEnterpriseChart(options);
            const series = getSeriesInstance(chart, OrganizationSeries);
            const pick = press(series, ARROW_DOWN, 1, 2);
            expect(pick?.datum).toHaveProperty('itemId', 'dev');
        });

        // Follows the same DOM chain a screen reader would: the visible swap-chain announcer
        // (`aria-hidden="false"`) labelled by a hidden `<div>` carrying the message.
        function readLiveAnnouncement(): string {
            const announcer = document.querySelector<HTMLElement>('.ag-charts-swapchain[aria-hidden="false"]');
            const labelId = announcer?.getAttribute('aria-labelledby');
            const label = labelId == null ? null : document.getElementById(labelId);
            return label?.textContent ?? '';
        }

        function pressArrowOnSeriesArea(key: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight') {
            const seriesArea = document.querySelector<HTMLElement>('.ag-charts-series-area');
            if (!seriesArea) throw new Error('series-area element not found');
            seriesArea.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, bubbles: true }));
        }

        function pressKeyOnSeriesArea(key: string, code: string) {
            const seriesArea = document.querySelector<HTMLElement>('.ag-charts-series-area');
            if (!seriesArea) throw new Error('series-area element not found');
            seriesArea.dispatchEvent(new KeyboardEvent('keydown', { key, code, bubbles: true }));
        }

        async function setupChartWithClickToExpand(clickToExpand: boolean) {
            const baseSeries = SIMPLE_ORG_CHART.series[0];
            const options: AgChartOptions = {
                ...SIMPLE_ORG_CHART,
                series: [{ ...baseSeries, node: { ...baseSeries.node, clickToExpand } }],
            };
            chart = await createEnterpriseChart(options);
            return deproxy(chart).ctx.collapsedManager;
        }

        it('announces a parent node identity-first with level, position, and expanded state', async () => {
            await setupChart();
            // Default focus sits on the root (ceo); ArrowDown moves to its first child (cto).
            pressArrowOnSeriesArea('ArrowDown');
            await waitForChartStability(chart);
            // Identity-first ordering matches WAI-ARIA tree conventions: name before metadata.
            expect(readLiveAnnouncement()).toBe(
                'Bob Smith, Chief Technology Officer, London, level 2, 1 of 2, expanded, 2 children. Press ALT UP to collapse this node. Press Space or Enter to expand or collapse this node'
            );
        });

        it('omits collapsed-state from a leaf announcement', async () => {
            await setupChart();
            // ArrowDown twice: ceo → cto → dev (a leaf at depth 3).
            pressArrowOnSeriesArea('ArrowDown');
            await waitForChartStability(chart);
            pressArrowOnSeriesArea('ArrowDown');
            await waitForChartStability(chart);
            const announcement = readLiveAnnouncement();
            expect(announcement).toBe('Dave Jones, Developer, New York, level 3, 1 of 2');
            // Guard against the empty-collapsedState stutter VoiceOver caught before the
            // leaf/parent locale-key split.
            expect(announcement).not.toContain(',,');
            expect(announcement).not.toContain(', ,');
        });

        it('uses the singular template when a parent has exactly one child', async () => {
            await setupChart();
            // ceo → cto → ArrowRight → cfo (Carol Wu, parent of acc — exactly one child).
            pressArrowOnSeriesArea('ArrowDown');
            await waitForChartStability(chart);
            pressArrowOnSeriesArea('ArrowRight');
            await waitForChartStability(chart);
            expect(readLiveAnnouncement()).toBe(
                'Carol Wu, Chief Financial Officer, London, level 2, 2 of 2, expanded, 1 child. Press ALT UP to collapse this node. Press Space or Enter to expand or collapse this node'
            );
        });

        it('reports collapsed parents in the live announcement', async () => {
            const options: AgChartOptions = { ...SIMPLE_ORG_CHART, initialState: { collapsed: ['cto'] } };
            chart = await createEnterpriseChart(options);
            pressArrowOnSeriesArea('ArrowDown');
            await waitForChartStability(chart);
            expect(readLiveAnnouncement()).toBe(
                'Bob Smith, Chief Technology Officer, London, level 2, 1 of 2, collapsed, 2 children. Press ALT DOWN to expand this node. Press Space or Enter to expand or collapse this node'
            );
        });

        // With clickToExpand enabled (the default) Enter/Space must still expand/collapse the node.
        it('Enter toggles the focused parent node when clickToExpand is enabled', async () => {
            const collapsedManager = await setupChartWithClickToExpand(true);
            // ceo → cto (a parent node).
            pressArrowOnSeriesArea('ArrowDown');
            await waitForChartStability(chart);
            expect(collapsedManager.isCollapsed('cto')).toBe(false);

            pressKeyOnSeriesArea('Enter', 'Enter');
            await waitForChartStability(chart);
            expect(collapsedManager.isCollapsed('cto')).toBe(true);

            pressKeyOnSeriesArea('Enter', 'Enter');
            await waitForChartStability(chart);
            expect(collapsedManager.isCollapsed('cto')).toBe(false);
        });

        it('Space toggles the focused parent node when clickToExpand is enabled', async () => {
            const collapsedManager = await setupChartWithClickToExpand(true);
            pressArrowOnSeriesArea('ArrowDown');
            await waitForChartStability(chart);
            expect(collapsedManager.isCollapsed('cto')).toBe(false);

            pressKeyOnSeriesArea(' ', 'Space');
            await waitForChartStability(chart);
            expect(collapsedManager.isCollapsed('cto')).toBe(true);
        });

        it('Enter does not toggle a node when clickToExpand is disabled', async () => {
            const collapsedManager = await setupChartWithClickToExpand(false);
            pressArrowOnSeriesArea('ArrowDown');
            await waitForChartStability(chart);
            expect(collapsedManager.isCollapsed('cto')).toBe(false);

            pressKeyOnSeriesArea('Enter', 'Enter');
            await waitForChartStability(chart);
            // clickToExpand off → Enter/Space are inert; use Alt+Up/Down instead.
            expect(collapsedManager.isCollapsed('cto')).toBe(false);
        });

        it('omits the Enter/Space instruction from announcements when clickToExpand is disabled', async () => {
            await setupChartWithClickToExpand(false);
            pressArrowOnSeriesArea('ArrowDown');
            await waitForChartStability(chart);
            const announcement = readLiveAnnouncement();
            expect(announcement).toContain('Press ALT UP to collapse this node');
            expect(announcement).not.toContain('Press Space or Enter');
        });
    });

    // Expanding is a distinct interaction from activating a node, so a pointer event on the expander
    // pill must not reach the user's node listeners or change the data selection.
    describe('AG-17947 expander clicks do not activate the node', () => {
        type Fn = ReturnType<(typeof vi)['fn']>;
        type CollapsedManager = ReturnType<typeof deproxy>['ctx']['collapsedManager'];
        let seriesNodeClick: Fn;
        let seriesNodeDoubleClick: Fn;
        let chartSeriesNodeClick: Fn;
        let collapsedManager: CollapsedManager;

        async function setupChart(opts: { clickToExpand: boolean; selection?: boolean }) {
            const { selection, ...nodeOpts } = opts;
            seriesNodeClick = vi.fn();
            seriesNodeDoubleClick = vi.fn();
            chartSeriesNodeClick = vi.fn();
            const baseSeries = new Caster(SIMPLE_ORG_CHART.series).assertNonNullish().value[0];
            const options: AgChartOptions = {
                ...SIMPLE_ORG_CHART,
                series: [
                    {
                        ...baseSeries,
                        node: { ...baseSeries.node, ...nodeOpts },
                        listeners: { seriesNodeClick, seriesNodeDoubleClick },
                    },
                ],
                listeners: { seriesNodeClick: chartSeriesNodeClick },
                ...(selection && { selection: { enabled: true, enableClick: true } }),
            };
            chart = await createEnterpriseChart(options);
            collapsedManager = deproxy(chart).ctx.collapsedManager;
        }

        async function doubleClickItem(itemId: string, tag: OrganizationNodeTag): Promise<void> {
            const expander = centreOf(itemId, tag);
            await doubleClickAction(expander.x, expander.y)(chart);
            await waitForChartStability(chart);
        }

        describe('clickToExpand: false', () => {
            beforeEach(async () => {
                await setupChart({ clickToExpand: false });
            });

            it('collapses and expands on expander clicks without firing seriesNodeClick', async () => {
                await clickItem('cto', OrganizationNodeTag.Expander);
                expect(collapsedManager.isCollapsed('cto')).toBe(true);

                await clickItem('cto', OrganizationNodeTag.Expander);
                expect(collapsedManager.isCollapsed('cto')).toBe(false);

                expect(seriesNodeClick).not.toHaveBeenCalled();
                expect(chartSeriesNodeClick).not.toHaveBeenCalled();
            });

            it('does not fire seriesNodeDoubleClick when the expander is double-clicked', async () => {
                await doubleClickItem('cto', OrganizationNodeTag.Expander);
                expect(seriesNodeDoubleClick).not.toHaveBeenCalled();
            });

            it('still fires seriesNodeClick when the card body is clicked', async () => {
                await clickItem('cto', OrganizationNodeTag.Card);
                expect(seriesNodeClick).toHaveBeenCalledTimes(1);
                expect(seriesNodeClick.mock.calls[0][0]).toMatchObject({ itemId: 'cto' });
                expect(chartSeriesNodeClick).toHaveBeenCalledTimes(1);
            });

            it('still fires seriesNodeDoubleClick when the card body is double-clicked', async () => {
                await doubleClickItem('cto', OrganizationNodeTag.Card);
                expect(seriesNodeDoubleClick).toHaveBeenCalledTimes(1);
                expect(seriesNodeDoubleClick.mock.calls[0][0]).toMatchObject({ itemId: 'cto' });
            });
        });

        // `clickToExpand` widens the toggle to the whole card, but only the expander is exempt from
        // node events — a card-body click must both toggle and fire seriesNodeClick.
        describe('clickToExpand: true', () => {
            beforeEach(async () => {
                await setupChart({ clickToExpand: true });
            });

            it('fires seriesNodeClick for a card-body click even when clickToExpand toggles the node', async () => {
                await clickItem('cto', OrganizationNodeTag.Card);
                expect(collapsedManager.isCollapsed('cto')).toBe(true);
                expect(seriesNodeClick).toHaveBeenCalledTimes(1);
            });

            it('suppresses seriesNodeClick for an expander click even when clickToExpand is enabled', async () => {
                await clickItem('cto', OrganizationNodeTag.Expander);
                expect(collapsedManager.isCollapsed('cto')).toBe(true);
                expect(seriesNodeClick).not.toHaveBeenCalled();
            });
        });

        // An expander click must leave the selection alone in both directions, including the selection
        // of nodes the collapse hides.
        describe('data selection', () => {
            const nodeIds = new Caster(SIMPLE_ORG_CHART.data).assertNonNullish().value.map((datum) => datum.id);

            beforeEach(async () => {
                await setupChart({ clickToExpand: false, selection: true });
            });

            function dataSet() {
                return new Caster(getSeriesAt(chart).data).assertNonNullish().value;
            }

            // Selection is keyed by DataSet item id; translating via each node's data row lets the
            // expectations — and any failure message — speak in org node ids.
            function selectedNodeIds(): string[] {
                const ds = dataSet();
                const byItemId = new Map(nodeIds.map((id, index) => [ds.getItemIdFromIndex(index), id]));
                return [...chart.getSelection()]
                    .map((item: { itemId: string | number }) => String(byItemId.get(item.itemId) ?? item.itemId))
                    .sort((a, b) => a.localeCompare(b));
            }

            async function setSelectedNodes(...ids: string[]): Promise<void> {
                const { id: seriesId } = getSeriesAt(chart);
                chart.setSelection(
                    ids.map((nodeId) => ({ seriesId, itemId: dataSet().getItemIdFromIndex(nodeIds.indexOf(nodeId)) }))
                );
                await waitForChartStability(chart);
            }

            it('leaves the selection untouched when an expander is clicked', async () => {
                await clickItem('ceo', OrganizationNodeTag.Card);
                await clickItem('cfo', OrganizationNodeTag.Card, { ctrlKey: true });
                expect(selectedNodeIds()).toEqual(['ceo', 'cfo']);

                await clickItem('cto', OrganizationNodeTag.Expander);

                expect(collapsedManager.isCollapsed('cto')).toBe(true);
                expect(selectedNodeIds()).toEqual(['ceo', 'cfo']);
            });

            // Clicking a card makes it the active item, whose ancestors are reopened by design — so
            // seed the selection through the API to keep `cto` collapsed.
            it('keeps nodes selected once a collapse has hidden them', async () => {
                await setSelectedNodes('dev', 'qa');
                expect(selectedNodeIds()).toEqual(['dev', 'qa']);

                await clickItem('cto', OrganizationNodeTag.Expander);

                expect(collapsedManager.isCollapsed('cto')).toBe(true);
                expect(selectedNodeIds()).toEqual(['dev', 'qa']);
            });

            it('does not select a node when its own expander is clicked', async () => {
                await clickItem('cto', OrganizationNodeTag.Expander);
                expect(collapsedManager.isCollapsed('cto')).toBe(true);
                expect(selectedNodeIds()).toEqual([]);
            });

            it('does not change collapse state when a card is clicked', async () => {
                await clickItem('cto', OrganizationNodeTag.Card);
                expect(selectedNodeIds()).toEqual(['cto']);
                expect(collapsedManager.isCollapsed('cto')).toBe(false);
            });
        });
    });

    describe('AG-17239 native pixel floor', () => {
        it('should not pan when a zoom request asks to zoom in past the 1:1 floor', async () => {
            const options: AgChartOptions = { ...SQUARE_OVERFLOW_ORG_CHART };

            chart = await createEnterpriseChart(options);

            // Land at the 1:1 floor (both axes saturate at fitX/fitY).
            setZoom(chart, 0.45, 0.55, 0.45, 0.55);
            await waitForChartStability(chart);
            const flooredState = deproxy(chart).ctx.chartState.getValue('zoom');
            expect(flooredState).toBeDefined();

            // Further zoom-in with an off-centre mid must not translate the window.
            setZoom(chart, 0.3, 0.4, 0.3, 0.4);
            await waitForChartStability(chart);
            const afterState = deproxy(chart).ctx.chartState.getValue('zoom');
            expect(afterState).toEqual(flooredState);
        });

        it('should not pan when only one axis requests further zoom-in past the floor', async () => {
            const options: AgChartOptions = { ...SQUARE_OVERFLOW_ORG_CHART };

            chart = await createEnterpriseChart(options);

            setZoom(chart, 0.45, 0.55, 0.45, 0.55);
            await waitForChartStability(chart);
            const flooredState = deproxy(chart).ctx.chartState.getValue('zoom');

            // Shrink x only, leave y at the floored range. Off-isotropic input would otherwise
            // land at floor (t = 1) with the new x mid, leaking through `clampMid`.
            expect(flooredState?.y).toBeDefined();
            setZoom(chart, 0.3, 0.35, flooredState!.y!.min, flooredState!.y!.max);
            await waitForChartStability(chart);
            const afterState = deproxy(chart).ctx.chartState.getValue('zoom');
            expect(afterState).toEqual(flooredState);
        });
    });

    // Expanding or collapsing reflows the tree around the interacted node, which without any
    // correction moves that node — far enough, on this data, to carry it clean out of the viewport.
    describe('AG-17206 keep the interacted node fully visible', () => {
        // Holds the window size and moves only the midpoint, as a drag does: a request that also
        // resizes the window is refused outright while the chart sits at a zoom limit.
        async function panToOrigin() {
            const ratios = getZoomRatios(chart);
            const xSize = (ratios?.ratioX?.end ?? 0) - (ratios?.ratioX?.start ?? 0);
            const ySize = (ratios?.ratioY?.end ?? 0) - (ratios?.ratioY?.start ?? 0);
            expect(xSize).toBeGreaterThan(0);
            expect(ySize).toBeGreaterThan(0);

            setZoom(chart, 0, xSize, 0, ySize);
            await waitForChartStability(chart);
        }

        it('should fit and centre the chart when a collapse leaves the held view unreachable', async () => {
            // Collapsing the CTO shrinks the content past the view it was being held at, so the node
            // cannot stay where it was; the whole chart is shown rather than a clipped part of it.
            chart = await createEnterpriseChart({ ...TEAM_DIRECTORY_ORG_CHART });

            await clickItem('Joseph Howe', OrganizationNodeTag.Expander);
            // Guards the snapshot against a click that missed the expander entirely.
            expect(deproxy(chart).ctx.collapsedManager.isCollapsed('Joseph Howe')).toBe(true);

            await compare();
        });

        it('should hold a node in place when expanding would clip it', async () => {
            chart = await createEnterpriseChart({ ...TEAM_DIRECTORY_ORG_CHART });
            setZoom(chart, 0.3, 0.7, 0.3, 0.7);
            await waitForChartStability(chart);
            await panToOrigin();

            await clickItem('Justin Contreras', OrganizationNodeTag.Expander);
            expect(deproxy(chart).ctx.collapsedManager.isCollapsed('Justin Contreras')).toBe(false);

            await compare();
        });

        it('should fit and centre the chart when a collapse raises the content-fits floor', async () => {
            // The node's centre could still be held here, but only by rescaling the chart around it and
            // leaving the rest of the tree hanging off the edge of the series area; showing all of it wins.
            chart = await createEnterpriseChart({ ...TEAM_DIRECTORY_ORG_CHART });

            await clickItem('Gary Garcia', OrganizationNodeTag.Expander);
            // Guards the snapshot against a click that missed the expander entirely.
            expect(deproxy(chart).ctx.collapsedManager.isCollapsed('Gary Garcia')).toBe(true);

            await compare();
        });

        it('should not move an interacted node whose view survives the reflow', async () => {
            // Expanding then collapsing the same node returns the content to the bounds it started at,
            // so nothing forces the view to move: the baseline here is the chart's opening view,
            // unchanged. A fallback that fired when it was not needed would re-centre and show up.
            chart = await createEnterpriseChart({ ...TEAM_DIRECTORY_ORG_CHART });

            await clickItem('Jeffrey Brown', OrganizationNodeTag.Expander);
            expect(deproxy(chart).ctx.collapsedManager.isCollapsed('Jeffrey Brown')).toBe(false);

            await clickItem('Jeffrey Brown', OrganizationNodeTag.Expander);
            expect(deproxy(chart).ctx.collapsedManager.isCollapsed('Jeffrey Brown')).toBe(true);

            await compare();
        });
    });

    // An options or state change, or a resize of the series area, shows the whole chart fitted and centred,
    // wherever the view had been panned to; an interaction holds the interacted node in place instead.
    describe('re-fit and centre on update', () => {
        // The content's edges projected into the series area, with the zoom window that produced them.
        function getView(c: ChartOrProxy<any>) {
            const viewportGroup = getNetworkViewport(c);
            const contentBBox = getNetworkContentBBox(c);
            const round = (n: number) => Math.round(n * 100) / 100;

            return {
                scale: round(viewportGroup.scalingX),
                left: round(contentBBox.x * viewportGroup.scalingX + viewportGroup.translationX),
                right: round((contentBBox.x + contentBBox.width) * viewportGroup.scalingX + viewportGroup.translationX),
                top: round(contentBBox.y * viewportGroup.scalingY + viewportGroup.translationY),
                bottom: round(
                    (contentBBox.y + contentBBox.height) * viewportGroup.scalingY + viewportGroup.translationY
                ),
                zoom: getZoomRatios(c),
            };
        }

        // Reads the view of a second chart; the mock canvas only snapshots the first chart a test creates.
        async function getFreshView(options: AgChartOptions) {
            const fresh = await createEnterpriseChart(options);
            const view = getView(fresh);
            fresh.destroy();
            return view;
        }

        function getOrganizationSeries(base: AgChartOptions): AgOrganizationSeriesOptions {
            const series = base.series?.[0];
            if (series?.type !== 'organization') throw new Error('Expected an organization series');
            return series;
        }

        function withSeries(base: AgChartOptions, change: Partial<AgOrganizationSeriesOptions>): AgChartOptions {
            return { ...base, series: [{ ...getOrganizationSeries(base), ...change }] };
        }

        const NODE = getOrganizationSeries(SIMPLE_ORG_CHART).node!;

        const OPTION_CHANGES: [string, Partial<AgOrganizationSeriesOptions>][] = [
            ['node.labels removed', { node: { ...NODE, labels: [] } }],
            ['node.title.fontSize', { node: { ...NODE, title: { ...NODE.title, fontSize: 30 } } }],
            ['node.subtitle.enabled', { node: { ...NODE, subtitle: { ...NODE.subtitle, enabled: false } } }],
            ['depthSpacing', { depthSpacing: 200 }],
            ['a change that does not move the layout (node.fill)', { node: { ...NODE, fill: '#fff1e5' } }],
        ];

        it.each(OPTION_CHANGES)('should fit and centre the chart when %s changes', async (_name, change) => {
            chart = await createEnterpriseChart({ ...SIMPLE_ORG_CHART });

            const target = withSeries(SIMPLE_ORG_CHART, change);
            prepareEnterpriseTestOptions(target);
            await chart.update(target);
            await waitForChartStability(chart);

            await compare();
            expect(getView(chart)).toEqual(await getFreshView(withSeries(SIMPLE_ORG_CHART, change)));
        });

        it('should fit and centre the chart when its data changes', async () => {
            chart = await createEnterpriseChart({ ...SIMPLE_ORG_CHART });

            const data = SIMPLE_ORG_CHART.data!.slice(0, 4);
            await chart.updateDelta({ data });
            await waitForChartStability(chart);

            await compare();
            expect(getView(chart)).toEqual(await getFreshView({ ...SIMPLE_ORG_CHART, data }));
        });

        it('should fit and centre the chart when a chart-level option moves the series area', async () => {
            chart = await createEnterpriseChart({ ...SIMPLE_ORG_CHART });

            const target: AgChartOptions = { ...SIMPLE_ORG_CHART, title: { text: 'Leadership team' } };
            prepareEnterpriseTestOptions(target);
            await chart.update(target);
            await waitForChartStability(chart);

            await compare();
            expect(getView(chart)).toEqual(
                await getFreshView({ ...SIMPLE_ORG_CHART, title: { text: 'Leadership team' } })
            );
        });

        // Grows rather than shrinks: the mock canvas only clears the new, smaller area, so a shrink leaves the
        // old frame's pixels behind in the snapshot.
        it('should fit and centre the chart when the chart is resized', async () => {
            const options: AgChartOptions = { ...SIMPLE_ORG_CHART };
            prepareEnterpriseTestOptions(options);
            Object.assign(options, { width: 560, height: 420 });
            chart = AgCharts.create(options);
            await waitForChartStability(chart);

            await chart.update({ ...chart.getOptions(), width: 800, height: 600 });
            await waitForChartStability(chart);

            await compare();
            expect(getView(chart)).toEqual(await getFreshView({ ...SIMPLE_ORG_CHART }));
        });

        it('should discard a pan when the options change', async () => {
            chart = await createEnterpriseChart({ ...TEAM_DIRECTORY_ORG_CHART });

            const ratios = getZoomRatios(chart);
            const xSize = (ratios?.ratioX?.end ?? 0) - (ratios?.ratioX?.start ?? 0);
            const ySize = (ratios?.ratioY?.end ?? 0) - (ratios?.ratioY?.start ?? 0);
            setZoom(chart, 0, xSize, 0, ySize);
            await waitForChartStability(chart);

            const panned = getView(chart);
            const change = { node: { ...getOrganizationSeries(TEAM_DIRECTORY_ORG_CHART).node, fill: '#fff1e5' } };
            const target = withSeries(TEAM_DIRECTORY_ORG_CHART, change);
            prepareEnterpriseTestOptions(target);
            await chart.update(target);
            await waitForChartStability(chart);

            await compare();
            const refitted = getView(chart);
            expect(refitted.zoom).not.toEqual(panned.zoom);
            expect(refitted).toEqual(await getFreshView(withSeries(TEAM_DIRECTORY_ORG_CHART, change)));
        });

        it('should fit and centre the chart when the collapsed state is set', async () => {
            chart = await createEnterpriseChart({ ...TEAM_DIRECTORY_ORG_CHART });

            const ratios = getZoomRatios(chart);
            const xSize = (ratios?.ratioX?.end ?? 0) - (ratios?.ratioX?.start ?? 0);
            const ySize = (ratios?.ratioY?.end ?? 0) - (ratios?.ratioY?.start ?? 0);
            setZoom(chart, 0, xSize, 0, ySize);
            await waitForChartStability(chart);

            await chart.setState({ version: '13.3.0', collapsed: ['Justin Contreras'] });
            await waitForChartStability(chart);
            expect(deproxy(chart).ctx.collapsedManager.isCollapsed('Justin Contreras')).toBe(true);

            await compare();
            expect(getView(chart)).toEqual(
                await getFreshView({ ...TEAM_DIRECTORY_ORG_CHART, initialState: { collapsed: ['Justin Contreras'] } })
            );
        });

        it('should fit and centre on an options change that follows a zoom-only restore', async () => {
            chart = await createEnterpriseChart({ ...TEAM_DIRECTORY_ORG_CHART });

            await chart.setState({
                version: '13.3.0',
                zoom: { ratioX: { start: 0.1, end: 0.4 }, ratioY: { start: 0.1, end: 0.4 } },
            });
            await waitForChartStability(chart);
            const restored = getView(chart);

            const change = { node: { ...getOrganizationSeries(TEAM_DIRECTORY_ORG_CHART).node, fill: '#fff1e5' } };
            const target = withSeries(TEAM_DIRECTORY_ORG_CHART, change);
            prepareEnterpriseTestOptions(target);
            await chart.update(target);
            await waitForChartStability(chart);

            await compare();
            const refitted = getView(chart);
            expect(refitted.zoom).not.toEqual(restored.zoom);
            expect(refitted).toEqual(await getFreshView(withSeries(TEAM_DIRECTORY_ORG_CHART, change)));
        });

        it('should keep the zoom a state restores alongside a collapsed change', async () => {
            chart = await createEnterpriseChart({ ...TEAM_DIRECTORY_ORG_CHART });

            await chart.setState({
                version: '13.3.0',
                collapsed: ['Justin Contreras'],
                zoom: { ratioX: { start: 0.1, end: 0.4 }, ratioY: { start: 0.1, end: 0.4 } },
            });
            await waitForChartStability(chart);

            const refitted = await getFreshView({
                ...TEAM_DIRECTORY_ORG_CHART,
                initialState: { collapsed: ['Justin Contreras'] },
            });
            expect(getView(chart).zoom).not.toEqual(refitted.zoom);

            await compare();
        });
    });

    describe('aspect-ratio guard', () => {
        it('should project off-isotropic zoom state onto the isotropic line', async () => {
            const options: AgChartOptions = { ...OVERFLOWING_ORG_CHART };

            chart = await createEnterpriseChart(options);

            // Off-isotropic request (x=0.2 wide, y=0.1 wide) centred at 0.5,0.5. Both are inside the
            // content-fits floor, so the request is applied and y is widened to match x's scale.
            setZoom(chart, 0.4, 0.6, 0.45, 0.55);
            await waitForChartStability(chart);

            // This fixture renders very little ink at fit scale, so the image alone is weak evidence:
            // assert the normalisation on the state as well.
            const ratios = getZoomRatios(chart);
            const xSize = (ratios?.ratioX?.end ?? 0) - (ratios?.ratioX?.start ?? 0);
            const ySize = (ratios?.ratioY?.end ?? 0) - (ratios?.ratioY?.start ?? 0);
            expect(xSize).toBeCloseTo(0.2, 3);
            expect(ySize).toBeCloseTo(0.346, 3);

            await compareImageSnapshot(chart, ctx);
        });
    });

    describe('pan headroom', () => {
        // Projects the content bounds through the viewport transform, so the assertions below are in
        // the same space a user sees: pixels within the series area.
        function getContentEdges(c: ChartOrProxy<any>) {
            const seriesRect = getNetworkSeriesRect(c);
            const viewportGroup = getNetworkViewport(c);
            const contentBBox = getNetworkContentBBox(c);

            return {
                centreX: seriesRect.width / 2,
                centreY: seriesRect.height / 2,
                left: contentBBox.x * viewportGroup.scalingX + viewportGroup.translationX,
                right: (contentBBox.x + contentBBox.width) * viewportGroup.scalingX + viewportGroup.translationX,
                top: contentBBox.y * viewportGroup.scalingY + viewportGroup.translationY,
                bottom: (contentBBox.y + contentBBox.height) * viewportGroup.scalingY + viewportGroup.translationY,
            };
        }

        // Content that already fits gets the same headroom as content that overflows: the viewport
        // never scales up past native size, so its reach is wider than the fit scale suggests.
        const FIXTURES: [string, AgChartOptions][] = [
            ['overflowing content', SQUARE_OVERFLOW_ORG_CHART],
            ['content that fits the viewport', SIMPLE_ORG_CHART],
        ];

        // Moves only the window's midpoint, as a drag does: a request that also resizes it is refused
        // outright at a zoom limit, which content that fits is always at.
        async function createPanned(fixture: AgChartOptions, toFarEnd: boolean) {
            const options: AgChartOptions = { ...fixture };

            chart = await createEnterpriseChart(options);

            const ratios = getZoomRatios(chart);
            const xSize = (ratios?.ratioX?.end ?? 0) - (ratios?.ratioX?.start ?? 0);
            const ySize = (ratios?.ratioY?.end ?? 0) - (ratios?.ratioY?.start ?? 0);
            expect(xSize).toBeGreaterThan(0);
            expect(ySize).toBeGreaterThan(0);

            const xMin = toFarEnd ? 1 - xSize : 0;
            const yMin = toFarEnd ? 1 - ySize : 0;

            setZoom(chart, xMin, xMin + xSize, yMin, yMin + ySize);
            await waitForChartStability(chart);

            return getContentEdges(chart);
        }

        // Zoom y is published y-up, so the y-max end of the range is the top of the content.
        it.each(FIXTURES)('stops at the content top-left panning to the far end, %s', async (_name, fixture) => {
            const edges = await createPanned(fixture, true);

            expect(edges.right).toBeCloseTo(edges.centreX, 0);
            expect(edges.top).toBeCloseTo(edges.centreY, 0);
        });

        it.each(FIXTURES)('stops at the content bottom-right panning to the near end, %s', async (_name, fixture) => {
            const edges = await createPanned(fixture, false);

            expect(edges.left).toBeCloseTo(edges.centreX, 0);
            expect(edges.bottom).toBeCloseTo(edges.centreY, 0);
        });
    });

    describe('reset zoom', () => {
        // Double-clicks the series area's top-left corner, which no card covers at any zoom.
        async function doubleClickToReset(c: ChartOrProxy<any>) {
            const { x, y } = getNetworkSeriesRect(c);
            await doubleClickAction(x + 2, y + 2)(c);
            await waitForChartStability(c);
        }

        function getWindow(c: ChartOrProxy<any>) {
            const ratios = getZoomRatios(c);
            return {
                xMin: ratios?.ratioX?.start ?? Number.NaN,
                xMax: ratios?.ratioX?.end ?? Number.NaN,
                yMin: ratios?.ratioY?.start ?? Number.NaN,
                yMax: ratios?.ratioY?.end ?? Number.NaN,
            };
        }

        // Content that fits the viewport cannot be zoomed in, so only overflowing content is used here.
        it('returns to the fitted view after zooming in', async () => {
            chart = await createEnterpriseChart({ ...SQUARE_OVERFLOW_ORG_CHART });
            const fitted = getWindow(chart);

            // Inside the content-fits floor, so the request is honoured rather than refused outright.
            const xSize = fitted.xMax - fitted.xMin;
            const ySize = fitted.yMax - fitted.yMin;
            const xMid = (fitted.xMin + fitted.xMax) / 2;
            const yMid = (fitted.yMin + fitted.yMax) / 2;
            setZoom(chart, xMid - xSize / 4, xMid + xSize / 4, yMid - ySize / 4, yMid + ySize / 4);
            await waitForChartStability(chart);

            const zoomed = getWindow(chart);
            expect(zoomed.xMax - zoomed.xMin).toBeLessThan(xSize);

            await doubleClickToReset(chart);

            const reset = getWindow(chart);
            expect(reset.xMin).toBeCloseTo(fitted.xMin, 5);
            expect(reset.xMax).toBeCloseTo(fitted.xMax, 5);
            expect(reset.yMin).toBeCloseTo(fitted.yMin, 5);
            expect(reset.yMax).toBeCloseTo(fitted.yMax, 5);
        });

        it.each([
            ['overflowing content', SQUARE_OVERFLOW_ORG_CHART],
            ['content that fits the viewport', SIMPLE_ORG_CHART],
        ] as [string, AgChartOptions][])(
            'recentres the fitted view after panning at the zoom floor, %s',
            async (_name, fixture) => {
                chart = await createEnterpriseChart({ ...fixture });
                const fitted = getWindow(chart);
                const xSize = fitted.xMax - fitted.xMin;
                const ySize = fitted.yMax - fitted.yMin;

                setZoom(chart, 1 - xSize, 1, 1 - ySize, 1);
                await waitForChartStability(chart);
                expect(getWindow(chart).xMin).not.toBeCloseTo(fitted.xMin, 3);

                await doubleClickToReset(chart);

                const reset = getWindow(chart);
                expect(reset.xMin).toBeCloseTo(fitted.xMin, 5);
                expect(reset.xMax).toBeCloseTo(fitted.xMax, 5);
                expect(reset.yMin).toBeCloseTo(fitted.yMin, 5);
                expect(reset.yMax).toBeCloseTo(fitted.yMax, 5);
            }
        );
    });

    describe('collapsedChange event', () => {
        it('should trigger the collapsedChange event on setState', async () => {
            let source;
            let collapsed;

            const options: AgChartOptions = {
                ...SIMPLE_ORG_CHART,
                listeners: {
                    collapsedChange: (event) => {
                        collapsed = event.collapsed;
                        source = event.source;
                    },
                },
            };

            chart = await createEnterpriseChart(options);

            expect(collapsed).toEqual(undefined);
            expect(source).toEqual(undefined);

            await chart.setState({ version: '14.1.0', collapsed: ['cto'] });
            await waitForChartStability(chart);

            expect(collapsed).toEqual([{ datum: options.data![1], itemId: 'cto' }]);
            expect(source).toEqual('api-call');
        });
    });

    // Organization never drives the animation manager, so a minimal guard replaces a trajectory suite.
    describe('does not animate', () => {
        const frames = spyOnAnimationFrames();

        const cardKeys = (sample: SceneGeometrySample) =>
            [...sample.keys()].filter((k) => /^series\[0\]\/(rect|path)\[/.test(k));

        it('update data: node cards snap to their new layout without tweening', async () => {
            const options: AgChartOptions = {
                data: [
                    { id: 'ceo', name: 'Alice Chen', job: 'Chief Executive Officer', parentId: null },
                    { id: 'cto', name: 'Bob Smith', job: 'Chief Technology Officer', parentId: 'ceo' },
                    { id: 'cfo', name: 'Carol Wu', job: 'Chief Financial Officer', parentId: 'ceo' },
                ],
                series: [
                    {
                        type: 'organization',
                        idKey: 'id',
                        parentIdKey: 'parentId',
                        node: { title: { key: 'name' }, subtitle: { key: 'job' } },
                    },
                ],
            };
            chart = await createEnterpriseChart(options);
            const sampler = createSceneGeometrySampler(chart);
            const { before, trajectory, after } = await frames.captureSnap(chart, sampler, () =>
                chart.updateDelta({
                    data: [
                        { id: 'ceo', name: 'Alice Chen', job: 'Chief Executive Officer', parentId: null },
                        { id: 'cto', name: 'Bob Smith', job: 'Chief Technology Officer', parentId: 'ceo' },
                        { id: 'cfo', name: 'Carol Wu', job: 'Chief Financial Officer', parentId: 'ceo' },
                        { id: 'dev', name: 'Dave Jones', job: 'Developer', parentId: 'cto' },
                    ],
                })
            );

            // Anti-vacuity: the extra report adds a card (and its link), so the tree genuinely changed —
            // a constant trajectory over it is a real snap, not a pin over an unchanged scene.
            const beforeCount = cardKeys(before).length;
            const afterCount = cardKeys(after).length;
            expect(beforeCount).toBeGreaterThan(0);
            expect(afterCount).toBeGreaterThan(beforeCount);
            // The full new layout is present on the first captured frame (nothing grows/fades in).
            expect(cardKeys(trajectory[0]).length).toBe(afterCount);
            // expectNoAnimation rejects the step connectors' non-finite sampled stations; expectSceneSamplesMatch
            // compares NaN by identity, so it still catches a tween while tolerating that geometry.
            for (const frame of trajectory) {
                expectSceneSamplesMatch(frame, trajectory[0]);
            }
        });
    });

    describe('chart accessible name', () => {
        it.each([
            ['without captions', NUMERIC_ID_ORG_CHART, 'chart, 1 series'],
            ['with a title', { ...NUMERIC_ID_ORG_CHART, title: { text: 'Staff' } }, 'chart, Staff'],
            [
                'with every caption',
                {
                    ...NUMERIC_ID_ORG_CHART,
                    title: { text: 'Staff' },
                    subtitle: { text: 'London' },
                    footnote: { text: 'Draft' },
                },
                'chart, Staff',
            ],
        ])('names an organization chart %s', async (_name, options, expected) => {
            chart = await createEnterpriseChart(options);

            expect(getChartAriaLabel(chart)).toBe(expected);
        });
    });
});

describeSeriesConformance(ENTERPRISE_SERIES_FIXTURES.organization, AgCharts);
