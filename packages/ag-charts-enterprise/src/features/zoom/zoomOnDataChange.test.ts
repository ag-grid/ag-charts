import { AgCharts } from 'ag-charts-community';
import {
    C11_DATA_SWAPPED_WHILE_ZOOMED,
    COMMUNITY_SERIES_FIXTURES,
    type SharedConformanceCase,
    describeSeriesConformance,
} from 'ag-charts-community-test';

// Placeholder until an empty shared list skips the shared describe; then pass `shared: []`.
const PLACEHOLDER: SharedConformanceCase = { name: 'creates the chart', run: () => {} };

// The community series test files run without the zoom module, so their zoom case runs here.
for (const fixture of Object.values(COMMUNITY_SERIES_FIXTURES).filter(({ capabilities }) => capabilities.zoom)) {
    describeSeriesConformance(fixture, AgCharts, { shared: [PLACEHOLDER], fresh: [C11_DATA_SWAPPED_WHILE_ZOOMED] });
}
