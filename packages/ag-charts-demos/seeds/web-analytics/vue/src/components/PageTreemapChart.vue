<script setup lang="ts">
import { computed } from 'vue';

import type { AgChartOptions, AgTreemapSeriesOptions } from 'ag-charts-community';
import { AgCharts } from 'ag-charts-vue3';

import { THEME, pageColor } from '../chartTheme';
import { fmtInt } from '../format';
import type { PageRow } from '../types';

const props = defineProps<{ data: PageRow[] }>();

const options = computed<AgChartOptions>(() => {
    const series: AgTreemapSeriesOptions<PageRow> = {
        type: 'treemap',
        labelKey: 'pageTitle',
        secondaryLabelKey: 'pageviews',
        sizeKey: 'pageviews',
        sizeName: 'Page views',
        tile: {
            cornerRadius: 6,
            gap: 8,
            itemPadding: 8,
            fillOpacity: 0.85,
            label: {
                textAlign: 'left',
                verticalAlign: 'bottom',
                fontSize: 16,
                fontWeight: 'bold',
                minimumFontSize: 10,
            },
            secondaryLabel: {
                textAlign: 'left',
                verticalAlign: 'bottom',
                minimumFontSize: 9,
                formatter: ({ value }) => fmtInt(Number(value)),
            },
        },
        itemStyler: ({ datum }) => ({ fill: pageColor(datum.pageTitle) }),
    };

    return {
        theme: THEME,
        data: props.data,
        series: [series],
        padding: 0,
        formatter: {
            size: ({ value }) => fmtInt(Number(value)),
        },
    };
});
</script>

<template>
    <AgCharts :options="options" :style="{ height: '100%', width: '100%' }" />
</template>
