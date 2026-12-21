import { DataChangeDescription } from '../../dataChangeDescription';
import {
    type InternalDatumPropertyDefinition,
    KEY_SORT_ORDERS,
    type ProcessedData,
    type ScopeId,
} from '../../dataModelTypes';

/** Appended rows reach `Array.splice` as arguments, so a larger batch takes the full pass. */
const MAX_APPENDED_ROWS = 10_000;

/** Kept rows are compared newest first in blocks of this size, so an edit to recent rows costs one block. */
const COMPARED_BLOCK_ROWS = 10_000;

/** Data that failed the comparison beyond the first block; updates that follow it skip the comparison. */
const failedDeepComparison = new WeakSet<unknown[]>();

type Row = Record<string, unknown>;
type ColumnReader = { property: string; column: unknown[] };

/**
 * Describes `next` as `previous` with rows removed from the front and/or appended, or returns undefined when that is
 * not provable. The proof is that every kept row reads back exactly the values in the processed columns.
 */
export function describeShiftedData(
    processedData: ProcessedData<any>,
    readers: ColumnReader[],
    previous: unknown[],
    next: unknown[]
): DataChangeDescription | undefined {
    const originalLength = processedData.input.count;
    const finalLength = next.length;
    if (previous === next || previous.length !== originalLength || finalLength === 0) return;
    if (readers.some(({ column }) => column.length !== originalLength)) return;

    if (failedDeepComparison.has(previous)) {
        failedDeepComparison.add(next);
        return;
    }

    const removed = previous.indexOf(next[0]);
    if (removed < 0) return;

    const kept = originalLength - removed;
    const appended = finalLength - kept;
    if (appended < 0 || appended > MAX_APPENDED_ROWS || removed + appended === 0 || removed + appended > kept) return;

    // The newest kept row is the one appended keys are ordered against.
    if (next[kept - 1] !== previous[originalLength - 1]) return;
    if (!appendedRowsAreFinite(next, readers, kept) || !keysStayOrdered(processedData, next as Row[], kept)) return;

    for (let end = kept; end > 0; end -= COMPARED_BLOCK_ROWS) {
        if (blockMatches(readers, previous, next, removed, Math.max(0, end - COMPARED_BLOCK_ROWS), end)) continue;
        if (end < kept) failedDeepComparison.add(next);
        return;
    }

    const removedIndices = new Set<number>();
    for (let i = 0; i < removed; i++) removedIndices.add(i);
    const spliceOps = [];
    if (removed > 0) spliceOps.push({ index: 0, deleteCount: removed, insertCount: 0 });
    if (appended > 0) spliceOps.push({ index: kept, deleteCount: 0, insertCount: appended });

    return new DataChangeDescription(
        {
            originalLength,
            finalLength,
            spliceOps,
            removedIndices,
            updatedIndices: new Set(),
            totalPrependCount: 0,
            totalAppendCount: appended,
        },
        { prependValues: [], appendValues: next.slice(kept), insertionValues: [] }
    );
}

/** The columns `describeShiftedData` has to compare, or undefined when a column is not a plain read of one property. */
export function plainColumnReaders(
    processedData: ProcessedData<any>,
    keys: InternalDatumPropertyDefinition<string>[],
    values: InternalDatumPropertyDefinition<string>[],
    accessorProperties: { has(property: string): boolean }
): ColumnReader[] | undefined {
    const readers: ColumnReader[] = [];
    const addReader = (def: InternalDatumPropertyDefinition<string>, column: unknown[] | undefined) => {
        const plain =
            def.valueType === 'range' &&
            def.forceValue == null &&
            def.processor == null &&
            !accessorProperties.has(def.property);
        if (!plain || column == null) return false;
        readers.push({ property: def.property, column });
        return true;
    };

    for (const [defIndex, def] of keys.entries()) {
        const columns = new Set(processedData.keys[defIndex].values());
        if (columns.size !== 1 || !addReader(def, columns.values().next().value)) return;
    }
    for (const [defIndex, def] of values.entries()) {
        if (!addReader(def, processedData.columns[defIndex])) return;
    }
    return readers;
}

/** Whether every row of every scope was accepted, so no invalid or missing value state has to be carried over. */
export function hasOnlyValidRows({ invalidKeys, invalidData, missingData }: ProcessedData<any>): boolean {
    const isEmpty = (rows: Map<ScopeId, boolean[]> | undefined) => rows == null || rows.size === 0;
    return isEmpty(invalidKeys) && isEmpty(invalidData) && isEmpty(missingData);
}

function blockMatches(
    readers: ColumnReader[],
    previous: unknown[],
    next: unknown[],
    removed: number,
    start: number,
    end: number
): boolean {
    for (let i = start; i < end; i++) {
        if (next[i] !== previous[i + removed]) return false;
    }
    for (const { property, column } of readers) {
        for (let i = start; i < end; i++) {
            const value = (next[i] as Row)[property];
            if (typeof value !== 'number' || !Object.is(value, column[i + removed])) return false;
        }
    }
    return true;
}

function appendedRowsAreFinite(rows: unknown[], readers: ColumnReader[], start: number): boolean {
    for (let i = start; i < rows.length; i++) {
        const row = rows[i];
        if (row == null || typeof row !== 'object') return false;
        for (const { property } of readers) {
            if (!Number.isFinite((row as Row)[property])) return false;
        }
    }
    return true;
}

/** Dropping rows can restore an order that was broken, which only a full pass notices; so require it unbroken. */
function keysStayOrdered(processedData: ProcessedData<any>, rows: Row[], kept: number): boolean {
    for (const [defIndex, def] of processedData.defs.keys.entries()) {
        const { sortOrder, isUnique } = processedData[KEY_SORT_ORDERS].get(defIndex) ?? {};
        if (sortOrder == null || !isUnique) return false;
        const property = String(def.property);
        for (let i = kept; i < rows.length; i++) {
            const step = (rows[i][property] as number) - (rows[i - 1][property] as number);
            const isOrdered = step * sortOrder > 0;
            if (!isOrdered) return false;
        }
    }
    return true;
}
