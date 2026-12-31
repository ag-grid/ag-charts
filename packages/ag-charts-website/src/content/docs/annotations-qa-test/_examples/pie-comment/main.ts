import {
    AgChartOptions,
    AgCharts,
    AgCommentAnnotation,
    AnnotationsModule,
    LegendModule,
    ModuleRegistry,
    PieSeriesModule,
} from 'ag-charts-enterprise';

import { getData } from './data';

ModuleRegistry.registerModules([AnnotationsModule, LegendModule, PieSeriesModule]);

// The cast is needed because pie chart options have no `annotations` property.
const options = {
    container: document.getElementById('myChart'),
    data: getData(),
    title: { text: 'Comment on a Pie' },
    series: [{ type: 'pie', angleKey: 'amount', legendItemKey: 'asset' }],
    annotations: { enabled: true },
    initialState: {
        annotations: [
            {
                type: 'comment',
                x: { ratio: 0.5, offset: 0 },
                y: { ratio: 0.5, offset: 0 },
                text: 'Comment on a pie',
            },
        ],
    },
} as AgChartOptions;

const chart = AgCharts.create(options);

function getSliderValue(id: string) {
    const { value } = document.getElementById(id) as HTMLInputElement;
    document.getElementById(`${id}Value`)!.textContent = value;
    return Number(value);
}

function updateComment() {
    const comment: AgCommentAnnotation = {
        type: 'comment',
        x: { ratio: getSliderValue('xRatio'), offset: getSliderValue('xOffset') },
        y: { ratio: getSliderValue('yRatio'), offset: getSliderValue('yOffset') },
        text: 'Comment on a pie',
    };
    chart.setState({ ...chart.getState(), annotations: [comment] });
    const count = chart.getState().annotations?.length ?? 0;
    document.getElementById('annotationCount')!.textContent = `Annotations in getState(): ${count}`;
}
