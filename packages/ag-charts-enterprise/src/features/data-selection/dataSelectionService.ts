import { _ModuleSupport } from 'ag-charts-community';
import { AbstractModuleInstance, Bitfield, type DynamicContext } from 'ag-charts-core';

import type { DataSetSelectionsIterator } from './dataSelectionUtil';
import { DataSetSelection } from './dataSetSelection';

const { SelectionState } = _ModuleSupport;

type ChartRegistry = _ModuleSupport.ChartRegistry;
type DataChangeDescription = _ModuleSupport.DataChangeDescription;
type DataSet<T = unknown> = _ModuleSupport.DataSet<T>;
type IDataSelectionService = _ModuleSupport.IDataSelectionService;
type SelectionStateEnum = _ModuleSupport.SelectionState;
type SeriesLike = Parameters<IDataSelectionService['getDataSelectionState']>[0];
type LinkedSeries = _ModuleSupport.ChartRegistry['chartService']['series'][number];
type Observer = Parameters<DynamicContext<ChartRegistry>['chartState']['observe']>[0];
type ObserveGetter = Parameters<Observer>[0];

const selectionInserter = (len: number) => new DataSetSelection(len);
const candidacyInserter = (len: number) => new Bitfield(len);

function getOrInsert<T>(map: Map<string, T>, key: string, data: DataSet, inserter: (len: number) => T): T {
    let entry: T | undefined = map.get(key);
    if (entry == null) {
        entry = inserter(data.size());
        map.set(key, entry);
    }
    return entry;
}

export class DataSelectionService extends AbstractModuleInstance implements IDataSelectionService {
    private moduleEnabled = false;

    public totalSelectedCount = 0;
    public totalCandidacyCount = 0;
    private readonly queuedCandidacySeries: SeriesLike[] = [];
    private readonly queuedCandidacyIndices: number[] = [];
    // Distinguishes "no drag in progress" from "drag in progress with an empty candidacy list".
    public candidacyInProgress = false;
    // Control/Cmd unions candidacy with the existing selection instead of replacing it.
    public candidacyUnion = false;

    /** Per-series selection state. Keyed by `seriesId`. */
    selections = new Map<string, DataSetSelection>();

    /** Per-series candidacy state. Keyed by `seriesId`. */
    private readonly candidacy = new Map<string, Bitfield>();

    constructor(private readonly ctx?: DynamicContext<ChartRegistry>) {
        super();
        this.cleanup.register(
            () => this.clearSelection(),
            () => this.clearCandidacy(),
            ctx?.eventsHub.on('data:load', () => this.recountTotalSelections()),
            ctx?.eventsHub.on('data:update', () => this.recountTotalSelections()),
            ctx?.chartState.observe((get) => this.onObservation(get))
        );
    }

    private onObservation(get: ObserveGetter): void {
        get('options', 'series');
        this.recountTotalSelections();
    }

    private recountTotalSelections() {
        const shownIds = new Set(this.ctx?.chartService.series.map((s) => s.id));
        const savedIds = Array.from(this.selections.keys());
        for (const id of savedIds) {
            if (!shownIds.has(id)) {
                this.selections.delete(id);
            }
        }

        let sum = 0;
        for (const [_seriesId, selection] of this.selections) {
            sum += selection.getSelectedCount();
        }
        this.totalSelectedCount = sum;
    }

    private isSeriesSelectionEnabled(series: SeriesLike): boolean {
        return this.isEnabled() && this.ctx !== undefined && series.isSelectionEnabled();
    }

    isEnabled(): boolean {
        return this.moduleEnabled;
    }

    setEnabled(newEnabled: boolean): void {
        this.moduleEnabled = newEnabled;
        if (!newEnabled) {
            this.clearCandidacy();
        }
    }

    clearSelection(): void {
        for (const [_, selection] of this.selections) {
            selection.clear();
        }
        this.totalSelectedCount = 0;
    }

    clearCandidacy() {
        this.candidacy.clear();
        this.totalCandidacyCount = 0;
        this.candidacyInProgress = false;
    }

    /** Lazy-create a per-series selection backed by a Uint8Array of `data.length`. */
    enableSelection(seriesId: string, data: DataSet<unknown>): DataSetSelection {
        return getOrInsert(this.selections, seriesId, data, selectionInserter);
    }

    enableCandidacy(seriesId: string, data: DataSet): Bitfield {
        return getOrInsert(this.candidacy, seriesId, data, candidacyInserter);
    }

    /** The other selection-enabled series in `series`' selection group. */
    getLinkedSeries(series: SeriesLike): LinkedSeries[] {
        const group = series.getSelectionGroup();
        if (group === undefined || this.ctx === undefined) return [];

        return this.ctx.chartService.series.filter(
            (other) => other !== series && other.getSelectionGroup() === group && other.isSelectionEnabled()
        );
    }

    /** The items of the other series in `series`' selection group that share the category of its `datumIndex`. */
    *iterateLinkedItems(
        series: SeriesLike,
        datumIndex: number
    ): Generator<{ series: LinkedSeries; datumIndex: number }> {
        const group = series.getSelectionGroup();
        if (group === undefined || this.ctx === undefined) return;

        const categoryValue = series.getCategoryValue(datumIndex);
        if (categoryValue == null) return;

        for (const other of this.ctx.chartService.series) {
            if (other === series || other.getSelectionGroup() !== group || !other.isSelectionEnabled()) continue;

            const otherIndex = other.datumIndexForCategoryValue(categoryValue);
            if (otherIndex !== undefined) {
                yield { series: other, datumIndex: otherIndex };
            }
        }
    }

    /** Queues the items linked to `series`' `datumIndex` (see `Series.getSelectionGroup`) to become candidates. */
    queueLinkedCandidacy(series: SeriesLike, datumIndex: number): void {
        this.queuedCandidacySeries.push(series);
        this.queuedCandidacyIndices.push(datumIndex);
    }

    /** Marks the queued items' linked items as candidates, and empties the queue. */
    applyLinkedCandidacy(): void {
        const { queuedCandidacySeries, queuedCandidacyIndices } = this;
        for (let i = 0; i < queuedCandidacySeries.length; i++) {
            for (const linked of this.iterateLinkedItems(queuedCandidacySeries[i], queuedCandidacyIndices[i])) {
                const data = linked.series.data;
                if (!data || !linked.series.isDatumSelectable(linked.datumIndex)) continue;

                this.enableCandidacy(linked.series.id, data).setBit(linked.datumIndex);
                this.totalCandidacyCount++;
            }
        }
        queuedCandidacySeries.length = 0;
        queuedCandidacyIndices.length = 0;
    }

    *iterateDataSetSelections(): Generator<DataSetSelectionsIterator> {
        if (this.ctx === undefined) return;

        const it: DataSetSelectionsIterator = {} as any;

        for (const series of this.ctx.chartService.series) {
            const seriesId = series.id;
            const dataSet = series.data;
            const selection = this.selections.get(series.id);
            if (dataSet !== undefined && selection !== undefined) {
                it.seriesId = seriesId;
                it.dataSet = dataSet;
                it.selection = selection;
                yield it;
            }
        }
    }

    /** Runs `change`, then tells each series it emptied or filled the selection of, so its raise follows at once. */
    private notifyEmptiedOrFilled(change: () => void): void {
        const selected = new Set<string>();
        for (const [seriesId, selection] of this.selections) {
            if (selection.getSelectedCount() > 0) selected.add(seriesId);
        }
        change();
        for (const series of this.ctx?.chartService.series ?? []) {
            const nowSelected = (this.selections.get(series.id)?.getSelectedCount() ?? 0) > 0;
            if (nowSelected !== selected.has(series.id)) series.events.emit('data-selection-change', null);
        }
    }

    // IDataSelectionService implementation.

    /**
     * Transfer persistent state (selections) from a predecessor DataSet.
     * Uses `idArray` + `idToIndexMap` to map selected keys from old to new index space.
     * Without `dataIdKey`, selections cannot be transferred and are dropped.
     */
    transferDataSet<T>(newDataSet: DataSet<T>, oldDataSet: DataSet<T>): void {
        this.candidacy.clear();
        if (this.selections.size === 0) return;
        this.notifyEmptiedOrFilled(() => this.transferSelections(newDataSet, oldDataSet));
    }

    private transferSelections<T>(newDataSet: DataSet<T>, oldDataSet: DataSet<T>): void {
        const oldIds = oldDataSet.getIdArray();
        if (!oldIds) {
            if (oldDataSet.data.length === newDataSet.data.length) {
                // Without a dataId, equal lengths are assumed to mean matching indices; `dataIdKey` opts out.
                for (const [seriesId, oldSelObj] of this.selections) {
                    this.selections.set(seriesId, oldSelObj);
                }
            } else {
                this.selections.clear();
            }
            return;
        }

        if (
            newDataSet.dataIdKey == null ||
            newDataSet.dataIdKey === '' ||
            newDataSet.dataIdKey !== oldDataSet.dataIdKey
        ) {
            this.selections.clear();
            return;
        }

        const newIdMap = newDataSet.getIdToIndexMap();
        const oldSelections = this.selections;
        this.selections = new Map();
        for (const [seriesId, oldSelObj] of oldSelections) {
            const oldSel = oldSelObj.getSelection();
            // Collect selected keys (transient Set, O(k) where k = selected count)
            const selectedKeys = new Set<string | number>();
            for (let i = 0; i < oldSel.length; i++) {
                const id = oldIds[i];
                if (oldSel[i] !== 0 && id != null) selectedKeys.add(id);
            }
            if (selectedKeys.size === 0) continue;

            // Map into new index space (O(k) lookups)
            const newSelObj = this.enableSelection(seriesId, newDataSet);
            for (const key of selectedKeys) {
                const idx = newIdMap.get(key);
                if (idx != null) newSelObj.select(idx);
            }
        }
    }

    onDataChange(changeDescription: DataChangeDescription): void {
        this.candidacy.clear();
        if (this.selections.size > 0) {
            this.notifyEmptiedOrFilled(() => {
                for (const sel of this.selections.values()) {
                    sel.applyDataChange(changeDescription);
                }
            });
        }
        // The `data:update` event fires before transactions are committed, so its recount
        // sees stale per-series counts. Recount again here, once the commit has applied.
        this.recountTotalSelections();
    }

    getDataSetSelection(series: SeriesLike): DataSetSelection | undefined {
        return this.selections?.get(series.id);
    }

    getDataSelectionState(series: SeriesLike, datumIndex: number | undefined): SelectionStateEnum | undefined {
        if (!this.isSeriesSelectionEnabled(series)) return undefined;

        if (this.totalSelectedCount === 0) {
            return SelectionState.None;
        }

        // An aggregated marker stands in for a bucket, which counts as selected if any of its datums is.
        const selectionBuffer = this.getDataSetSelection(series);
        if (typeof datumIndex === 'number') {
            const aggregated = series.ensureBucketLookupFeature()?.isBucketSelected(datumIndex);
            const isItem = aggregated ?? selectionBuffer?.isSelected(datumIndex) ?? false;
            if (isItem) {
                return SelectionState.Item;
            } else {
                return SelectionState.OtherItem;
            }
        }
        return SelectionState.OtherSeries;
    }

    getRestingSelectionState(series: SeriesLike): SelectionStateEnum | undefined {
        return this.isSeriesSelectionEnabled(series) ? SelectionState.None : undefined;
    }

    getDataCandidateState(series: SeriesLike, datumIndex: number | undefined): SelectionStateEnum | undefined {
        if (!this.candidacyInProgress || !this.isSeriesSelectionEnabled(series)) return undefined;

        if (this.candidacyUnion) {
            const selectedState = this.getDataSelectionState(series, datumIndex);
            if (selectedState === SelectionState.Item) {
                return SelectionState.Item;
            }
        }

        if (this.totalCandidacyCount === 0) {
            return SelectionState.None;
        }
        const candidacyField = this.candidacy.get(series.id);
        if (typeof datumIndex === 'number') {
            if (candidacyField?.getBit(datumIndex) === 1) {
                return SelectionState.Item;
            } else {
                return SelectionState.OtherItem;
            }
        }
        return SelectionState.OtherSeries;
    }
}
