import { AgCharts } from 'ag-charts-community';
import {
    C11_DATA_SWAPPED_WHILE_ZOOMED,
    COMMUNITY_SERIES_FIXTURES,
    describeSeriesConformance,
} from 'ag-charts-community-test';

// The community series test files run without the zoom module, so their zoom case runs here.
for (const fixture of Object.values(COMMUNITY_SERIES_FIXTURES).filter(({ capabilities }) => capabilities.zoom)) {
    describeSeriesConformance(fixture, AgCharts, { shared: [], fresh: [C11_DATA_SWAPPED_WHILE_ZOOMED] });
}
