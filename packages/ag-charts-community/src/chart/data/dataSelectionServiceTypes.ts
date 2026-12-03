import type { ISeries, ISeriesOptions, SelectionState, SeriesNodeDatum } from '../series/seriesTypes';
import type { DataChangeDescriptionListener } from './dataChangeDescription';
import type { DataSet } from './dataSet';
import type { IDataSetSelection } from './dataSetSelectionTypes';

type SeriesLike = ISeries<SeriesNodeDatum, ISeriesOptions, unknown>;

export interface IDataSelectionService extends DataChangeDescriptionListener {
    transferDataSet<T>(newDataSet: DataSet<T>, oldDataSet: DataSet<T>): void;
    getDataSetSelection(series: SeriesLike): IDataSetSelection | undefined;
    getDataSelectionState(series: SeriesLike, datumIndex: number | undefined): SelectionState | undefined;
    getDataCandidateState(series: SeriesLike, datumIndex: number | undefined): SelectionState | undefined;
    /** What {@link getDataSelectionState} answers for every datum of `series` while nothing is selected. */
    getRestingSelectionState(series: SeriesLike): SelectionState | undefined;
}
