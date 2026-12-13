import {
    type AgItemShadowStyle,
    type AgSankeySeriesLabelFormatterParams,
    type AgSankeySeriesNodeItemStylerParams,
    _ModuleSupport,
} from 'ag-charts-community';
import {
    BBox,
    CANDIDATE_LINE_LAYOUT,
    type CallbackParamRules,
    type DynamicContext,
    type FontOptions,
    type LabelFit,
    type LabelObstacle,
    type NormalisedChartLabelStyleOptions,
    type NormalisedSankeySeriesLinkOptions,
    type NormalisedSankeySeriesNodeOptions,
    type NormalisedSankeySeriesNodeStyle,
    type NormalisedSankeySeriesOwnOptions,
    type OverflowStrategy,
    type PlacedLabel,
    type PointLabelDatum,
    Rect,
    type RequireOptional,
    type TextMeasurer,
    Transformable,
    cachedTextMeasurer,
    drawnLineHeight,
    fitLabelTextAutoSize,
    fontWithSize,
    lineHeightAtSize,
    measureLabelText,
    mergeDefaults,
    resolveLabelAvoidance,
    toPlainText,
    writeLabelBoxCentre,
} from 'ag-charts-core';
import type { Path, Selection, TransformableText } from 'ag-charts-core';
import type { PaddingOptions } from 'ag-charts-types';

import {
    type FlowLinkDatumIndex,
    type FlowNodeDatumIndex,
    FlowProportionDatumType,
    toFlowNodeOffset,
} from '../flow-proportion/flowDatumIndex';
import {
    type FlowProportionLinkDatum,
    type FlowProportionNodeDatum,
    FlowProportionSeries,
} from '../flow-proportion/flowProportionSeries';
import type { NodeGraphEntry } from '../flow-proportion/flowProportionUtil';
import { SankeyLink, type SankeyLinkNodeEdge } from './sankeyLink';

const { SeriesNodePickMode, createDatumId, expandLabelBoxExtent, getShapeStyle, getLabelStyles, labelHasBox } =
    _ModuleSupport;

interface SankeyNodeDatum extends FlowProportionNodeDatum<SankeyNodeDatum, SankeyLinkDatum> {
    size: number;
    x: number;
    y: number;
    width: number;
    height: number;
}

interface SankeyLinkDatum extends FlowProportionLinkDatum<SankeyNodeDatum, SankeyLinkDatum> {
    x1: number;
    x2: number;
    y1: number;
    y2: number;
    height: number;
    elbows: { x: number; y: number }[];
}

type SankeyDatum = SankeyLinkDatum | SankeyNodeDatum;
type SankeyTextAlign = 'left' | 'right' | 'center';

interface SankeyNodeLabelDatum {
    x: number;
    y: number;
    textAlign: SankeyTextAlign;
    text: string;
    fontSize?: number;
    hidden: boolean;
    size: number;
    nodeDatum: SankeyNodeDatum;
    datumIndex: _ModuleSupport.DatumIndex;
    /** The label as laid out against the nodes, before the placement engine resolved collisions between labels. */
    readonly layout: SankeyLabelLayout;
}

interface SankeyLabelLayout {
    readonly x: number;
    readonly y: number;
    readonly text: string;
    readonly width: number;
    readonly height: number;
    readonly source: string;
    readonly font: FontOptions;
    readonly padding: Required<PaddingOptions>;
    readonly boxed: boolean;
    readonly room: number;
    readonly heightRoom: number;
    readonly runsPastColumn: boolean;
}

interface SankeyPlacedLabelDatum extends PointLabelDatum {
    readonly target: SankeyNodeLabelDatum;
}

function placedLabelTarget(placed: PlacedLabel<unknown>): SankeyNodeLabelDatum {
    return (placed.datum as SankeyPlacedLabelDatum).target;
}

interface GhostNodeGraphEntry {
    ghost: boolean;
    columnIndex: number;
    datum: {
        size: number;
        y: number;
        height: number;
    };
    closestColumnDiff: number;
    size: number;
    weight: number;
    link: SankeyLinkDatum;
    linksBefore: { node: { columnIndex: number; datum: { size: number } } }[];
    linksAfter: { node: { columnIndex: number; datum: { size: number } } }[];
    fromNode: { y: number };
    toNode: { y: number };
}

type EnhancedNodeGraphEntry = NodeGraphEntry<SankeyNodeDatum, SankeyLinkDatum> & {
    weight: number;
    columnIndex: number;
    closestColumnDiff: number;
};

type Column = {
    index: number;
    nodes: ((NodeGraphEntry<SankeyNodeDatum, SankeyLinkDatum> & { weight: number }) | GhostNodeGraphEntry)[];
    size: number;
    x: number;
};

/** `Rect` scales oversized radii down to fit the shape, so mirror that clamp to match what is drawn. */
function renderedCornerRadius(cornerRadius: number, node: SankeyNodeDatum) {
    if (cornerRadius <= 0 || !Number.isFinite(node.height)) return 0;
    return Math.min(cornerRadius, node.width / 2, node.height / 2);
}

function nodeEdge(node: SankeyNodeDatum, cornerRadius: number, direction: 1 | -1): SankeyLinkNodeEdge {
    const radius = renderedCornerRadius(cornerRadius, node);
    return {
        x: direction === 1 ? node.x : node.x + node.width,
        y: node.y,
        height: node.height,
        radius,
        direction,
    };
}

export class SankeySeries extends FlowProportionSeries<
    SankeyNodeDatum,
    SankeyLinkDatum,
    SankeyNodeLabelDatum,
    NormalisedSankeySeriesOwnOptions,
    Rect<SankeyNodeDatum>,
    SankeyLink<SankeyLinkDatum>
> {
    static override readonly className = 'SankeySeries';
    static readonly type = 'sankey' as const;

    constructor(moduleCtx: DynamicContext<_ModuleSupport.ChartRegistry>) {
        super({
            moduleCtx,
            pickModes: [SeriesNodePickMode.NEAREST_NODE, SeriesNodePickMode.EXACT_SHAPE_MATCH],
            usesPlacedLabels: true,
        });
    }

    private isLabelEnabled() {
        return (this.options.labelKey != null || this.nodes == null) && this.options.label.enabled;
    }

    protected linkFactory() {
        return new SankeyLink<SankeyLinkDatum>();
    }

    protected nodeFactory() {
        return new Rect<SankeyNodeDatum>();
    }

    /** The themed style of one node or link, its palette colours cycled by the source node offset. */
    private itemStyle(
        part: NormalisedSankeySeriesNodeOptions | NormalisedSankeySeriesLinkOptions,
        index: number
    ): Required<NormalisedSankeySeriesNodeStyle> {
        const { fills, strokes } = this.options;
        const {
            fillOpacity,
            strokeWidth,
            strokeOpacity,
            lineDash,
            lineDashOffset,
            fill = fills[index % fills.length],
            stroke = strokes[index % strokes.length],
        } = part;
        return { fill, fillOpacity, stroke, strokeWidth, strokeOpacity, lineDash, lineDashOffset };
    }

    override createNodeData() {
        const seriesRectWidth = this._nodeDataDependencies?.seriesRectWidth ?? 0;
        const nodeWidth = this.options.node.width;

        // Create the base node graph. This is only a graph of nodes and links and does not include any columns.
        const {
            nodeGraph: baseNodeGraph,
            links,
            maxPathLength,
        } = this.getNodeGraph(this.createNode.bind(this, nodeWidth), this.createLink, {
            includeCircularReferences: false,
        });
        const nodeGraph = baseNodeGraph as Map<string, EnhancedNodeGraphEntry>;

        if (nodeGraph.size === 0) return;

        const columns = this.initialiseColumns(maxPathLength);
        this.assignNodesToColumns(nodeGraph, columns, maxPathLength);

        const { columnLabelInsetBefore, columnLabelInsetAfter } = this.getColumnLabelInsets(columns, maxPathLength);
        const columnWidth =
            (seriesRectWidth - nodeWidth - columnLabelInsetBefore - columnLabelInsetAfter) / (maxPathLength - 1);

        this.positionNodesInColumnsX(columns, columnWidth, columnLabelInsetBefore);
        this.createGhostNodesAndColumnDiffs(nodeGraph, columns);
        this.weightNodes(columns);

        // Minimum visual height of nodes and links. Though they continue to be rendered in the correct positions as if
        // they were their calculated heights.
        const minSize = 1;

        const { sizeScale, nodeSpacing } = this.getScaleAndSpacing(columns, minSize);

        if (sizeScale < 0) {
            this.ctx.logger.warnOnce(
                'There was insufficient space to display the Sankey Series. Reduce [node.spacing], [node.minSpacing], or provide a larger container.'
            );
            return;
        }

        this.positionNodesInColumnsY(columns, minSize, sizeScale, nodeSpacing);
        this.sortAndPositionLinks(nodeGraph, sizeScale);

        const nodeData: SankeyDatum[] = [];
        const labelData: SankeyNodeLabelDatum[] = [];

        this.createNodesNodeData(nodeData, nodeGraph, columns, columnWidth, labelData);
        this.createLinksNodeData(nodeData, links, minSize, sizeScale);

        return {
            itemId: this.id,
            nodeData,
            labelData,
        };
    }

    private createNode(nodeWidth: number, node: FlowProportionNodeDatum<SankeyNodeDatum, SankeyLinkDatum>) {
        return {
            ...node,
            x: Number.NaN,
            y: Number.NaN,
            width: nodeWidth,
            height: Number.NaN,
        };
    }

    private createLink(this: void, link: FlowProportionLinkDatum<SankeyNodeDatum, SankeyLinkDatum>) {
        return {
            ...link,
            x1: Number.NaN,
            x2: Number.NaN,
            y1: Number.NaN,
            y2: Number.NaN,
            height: Number.NaN,
            elbows: [],
        };
    }

    private initialiseColumns(maxPathLength: number) {
        const columns: Column[] = [];
        for (let index = 0; index < maxPathLength; index += 1) {
            columns.push({ index, size: 0, nodes: [], x: 0 });
        }
        return columns;
    }

    private assignNodesToColumns(
        nodeGraph: Map<string, EnhancedNodeGraphEntry>,
        columns: Column[],
        maxPathLength: number
    ) {
        const { fromKey, toKey, sizeKey, labelKey, label } = this.options;

        for (const graphNode of nodeGraph.values()) {
            const { datum: node, linksBefore, linksAfter } = graphNode;
            const size = Math.max(
                linksBefore.reduce((acc, { link }) => acc + link.size, 0),
                linksAfter.reduce((acc, { link }) => acc + link.size, 0)
            );

            if ((linksBefore.length === 0 && linksAfter.length === 0) || size === 0) {
                graphNode.columnIndex = -1;
                continue;
            }

            const column = this.getNodeColumn(columns, graphNode, maxPathLength);

            node.size = size;

            const labelText = label.enabled
                ? this.getLabelText<AgSankeySeriesLabelFormatterParams>(
                      node.label,
                      node.datum,
                      labelKey!,
                      'label',
                      [],
                      label,
                      { datum: node.datum, value: node.label, fromKey, toKey, sizeKey, size }
                  )
                : undefined;
            node.label = toPlainText(labelText);

            column.nodes.push(graphNode);
            column.size += size;

            graphNode.columnIndex = column.index;
        }
    }

    private getNodeColumn(columns: Column[], graphNode: EnhancedNodeGraphEntry, maxPathLength: number) {
        const {
            node: { alignment },
        } = this.options;

        const { linksBefore, linksAfter, maxPathLengthBefore, maxPathLengthAfter } = graphNode;

        let column: Column;

        switch (alignment) {
            case 'left':
                column = columns[maxPathLengthBefore];
                break;
            case 'right':
                column = columns[maxPathLength - 1 - maxPathLengthAfter];
                break;
            case 'center': {
                if (linksBefore.length !== 0) {
                    column = columns[maxPathLengthBefore];
                } else if (linksAfter.length === 0) {
                    column = columns[0];
                } else {
                    const columnIndex =
                        linksAfter.reduce((acc, link) => Math.min(acc, link.node.maxPathLengthBefore), maxPathLength) -
                        1;
                    column = columns[columnIndex];
                }
                break;
            }
            case 'justify': {
                column = linksAfter.length === 0 ? columns[maxPathLength - 1] : columns[maxPathLengthBefore];
                break;
            }
        }

        return column;
    }

    private getColumnLabelInsets(columns: Column[], maxPathLength: number) {
        const {
            label: { spacing: labelSpacing, placement: labelPlacement, edgePlacement: edgeLabelPlacement },
            node: { width: nodeWidth },
        } = this.options;

        const seriesRectWidth = this._nodeDataDependencies?.seriesRectWidth ?? 0;

        let columnLabelInsetBefore = 0;
        let columnLabelInsetAfter = 0;

        if (this.isLabelEnabled() && (edgeLabelPlacement === 'outside' || edgeLabelPlacement == null)) {
            // If the labels are either placed outside or unplaced, add extra spacing before and after
            // based on the width of the longest label in the first and last columns, respectively.
            const reduceLabelWidthFn = (acc: number, n: Column['nodes'][number]) => {
                const node = n as EnhancedNodeGraphEntry;
                if (node.datum.label == null || node.datum.label === '') return acc;
                let maxWidth = (seriesRectWidth - nodeWidth) / (maxPathLength - 1) - labelSpacing;
                if (labelPlacement === 'center' && edgeLabelPlacement == null) maxWidth /= 2;
                const { font, hidden } = this.getLabelLayoutStyle(node.datum.size);
                if (hidden) return acc;
                const { text, fontSize } = this.fitNodeLabel(node.datum.label, font, maxWidth, Infinity, 'ellipsis');
                let { width } = this.labelMeasurer(font, fontSize).measureLines(text);
                if (labelPlacement === 'center' && edgeLabelPlacement == null) width /= 2;
                return Math.max(acc, width);
            };
            if (labelPlacement !== 'right' || edgeLabelPlacement === 'outside') {
                columnLabelInsetBefore = nodeWidth + columns[0].nodes.reduce(reduceLabelWidthFn, 0);
            }
            if (labelPlacement !== 'left' || edgeLabelPlacement === 'outside') {
                columnLabelInsetAfter = nodeWidth + columns.at(-1)!.nodes.reduce(reduceLabelWidthFn, 0);
            }
        }

        return { columnLabelInsetBefore, columnLabelInsetAfter };
    }

    private positionNodesInColumnsX(columns: Column[], columnWidth: number, columnLabelInsetBefore: number) {
        for (let index = 0; index < columns.length; index++) {
            const column = columns[index];
            column.x = columnLabelInsetBefore + index * columnWidth;
            for (const graphNode of column.nodes) {
                (graphNode.datum as SankeyNodeDatum).x = column.x;
            }
        }
    }

    private createGhostNodesAndColumnDiffs(nodeGraph: Map<string, EnhancedNodeGraphEntry>, columns: Column[]) {
        for (const graphNode of nodeGraph.values()) {
            graphNode.weight = 0;

            // Get the distance to the closest column to which this link is attached, used for sorting later
            let closestColumnDiff = Infinity;
            for (const link of graphNode.linksAfter) {
                const node = link.node as EnhancedNodeGraphEntry;
                closestColumnDiff = Math.min(closestColumnDiff, node.columnIndex - graphNode.columnIndex);
            }
            if (closestColumnDiff === Infinity) {
                for (const link of graphNode.linksBefore) {
                    const node = link.node as EnhancedNodeGraphEntry;
                    closestColumnDiff = Math.min(closestColumnDiff, graphNode.columnIndex - node.columnIndex);
                }
            }
            graphNode.closestColumnDiff = closestColumnDiff;

            this.createNodeGhostNodes(graphNode, columns, closestColumnDiff);
        }
    }

    private createNodeGhostNodes(graphNode: EnhancedNodeGraphEntry, columns: Column[], closestColumnDiff: number) {
        // Add ghost nodes into spaces within columns through which the link must pass, to reduce crossovers
        for (const link of graphNode.linksAfter) {
            const node = link.node as EnhancedNodeGraphEntry;
            if (node.columnIndex <= graphNode.columnIndex) continue;

            for (let i = node.columnIndex - 1; i > graphNode.columnIndex; i--) {
                const size = link.link.size;
                const ghostNode: GhostNodeGraphEntry = {
                    ghost: true,
                    datum: { ...graphNode.datum, size, y: 0, height: 0 },
                    weight: 0,
                    linksBefore: [{ node: { columnIndex: i - 1, datum: { size } } }],
                    linksAfter: [{ node: { columnIndex: i + 1, datum: { size } } }],
                    link: link.link,
                    columnIndex: graphNode.columnIndex,
                    size: graphNode.datum.size,
                    closestColumnDiff,
                    fromNode: { y: node.datum.y },
                    toNode: { y: 0 },
                };
                columns[i].size += size;
                columns[i].nodes.push(ghostNode);
            }
        }
    }

    private weightNodes(columns: Column[]) {
        const { sort } = this.options.node;

        if (sort === 'data') return;

        if (sort !== 'auto') {
            for (const column of columns) {
                column.nodes.sort((a, b) => this.sortNodes(a as EnhancedNodeGraphEntry, b as EnhancedNodeGraphEntry));
            }
            return;
        }

        // Weight the columns into powers of 10 so that columns with fewer and larger nodes have more influence on each
        // node's weight.
        const sortedColumns = columns.toSorted((a, b) => {
            const aMax = a.nodes.reduce((acc, n) => Math.max(acc, n.datum.size), 0);
            const bMax = b.nodes.reduce((acc, n) => Math.max(acc, n.datum.size), 0);
            return bMax - aMax;
        });

        const columnWeights: Record<number, number> = {};
        for (let i = 0; i < sortedColumns.length; i++) {
            columnWeights[sortedColumns[i].index] = Math.pow(10, sortedColumns.length - i - 1);
        }

        // Two passes: first sort nodes by their own weight, then re-weight by neighbour influence, so nodes
        // group next to their neighbours even when sizes are close or identical.
        for (const column of columns) {
            for (const node of column.nodes) {
                if ('ghost' in node && node.ghost) {
                    node.weight = (node.size / column.size) * columnWeights[column.index];
                    continue;
                }
                node.weight = (node.datum.size / column.size) * columnWeights[column.index];
            }
            column.nodes.sort((a, b) => a.weight - b.weight);
        }

        for (const column of columns) {
            for (const node of column.nodes) {
                // Ghost nodes ignore the weight of their links, as this is already factored in by the concrete nodes.
                if ('ghost' in node && node.ghost) {
                    continue;
                }

                node.weight += node.linksBefore.reduce((acc, before: any) => {
                    if (before.node.columnIndex !== column.index - 1) return acc;
                    const weight =
                        columns[before.node.columnIndex].nodes.indexOf(before.node) *
                        columnWeights[before.node.columnIndex];
                    return Math.max(acc, weight);
                }, 0);
                node.weight += node.linksAfter.reduce((acc, after: any) => {
                    if (after.node.columnIndex !== column.index + 1) return acc;
                    const weight =
                        columns[after.node.columnIndex].nodes.indexOf(after.node) *
                        columnWeights[after.node.columnIndex];
                    return Math.max(acc, weight);
                }, 0);
            }

            column.nodes.sort((a, b) => this.sortNodes(a as EnhancedNodeGraphEntry, b as EnhancedNodeGraphEntry));
        }
    }

    private getScaleAndSpacing(columns: Column[], minSize: number) {
        const seriesRectHeight = this._nodeDataDependencies?.seriesRectHeight ?? 0;

        // Get the spacing between nodes, reduced as necessary to fit into the series area
        const getSizeScale = (spacing: number) => {
            return columns.reduce((acc, { size, nodes }) => {
                const spacingAccomodation = seriesRectHeight - nodes.length * minSize;
                const spacingOccupation = ((nodes.length - 1) * spacing) / spacingAccomodation;
                const columnSizeScale = (1 - spacingOccupation) / size;
                return Math.min(acc, columnSizeScale);
            }, Infinity);
        };

        let nodeSpacing = this.options.node.spacing;
        let sizeScale = getSizeScale(nodeSpacing);
        while (sizeScale < 0 && nodeSpacing > this.options.node.minSpacing) {
            nodeSpacing -= 1;
            sizeScale = getSizeScale(nodeSpacing);
        }

        return { nodeSpacing, sizeScale };
    }

    private positionNodesInColumnsY(columns: Column[], minSize: number, sizeScale: number, nodeSpacing: number) {
        const seriesRectHeight = this._nodeDataDependencies?.seriesRectHeight ?? 0;

        for (const column of columns) {
            let columnNodesHeight = 0;
            for (const node of column.nodes) {
                const height = seriesRectHeight * node.datum.size * sizeScale;
                node.datum.height = Math.max(minSize, height);
                columnNodesHeight += height;
            }

            const spacingOccupation = nodeSpacing * (column.nodes.length - 1);
            let y = 0;
            if (this.options.node.verticalAlignment === 'bottom') {
                y = seriesRectHeight - columnNodesHeight - spacingOccupation;
            } else if (this.options.node.verticalAlignment === 'center') {
                y = (seriesRectHeight - columnNodesHeight - spacingOccupation) / 2;
            }

            for (const node of column.nodes) {
                node.datum.y = y;
                y += seriesRectHeight * node.datum.size * sizeScale + nodeSpacing;

                // Add an elbow to the link to align it with the ghost node in this column
                if ('ghost' in node && node.ghost) {
                    node.link.elbows.push({ x: column.x, y: node.datum.y });
                }
            }
        }
    }

    private sortAndPositionLinks(nodeGraph: Map<string, EnhancedNodeGraphEntry>, sizeScale: number) {
        const seriesRectHeight = this._nodeDataDependencies?.seriesRectHeight ?? 0;

        for (const { datum, linksBefore, linksAfter } of nodeGraph.values()) {
            let y2 = datum.y;
            linksBefore.sort((a, b) =>
                this.sortNodes(a.node as EnhancedNodeGraphEntry, b.node as EnhancedNodeGraphEntry)
            );
            for (const { link } of linksBefore) {
                link.y2 = y2;
                y2 += link.size * seriesRectHeight * sizeScale;
            }

            let y1 = datum.y;
            linksAfter.sort((a, b) =>
                this.sortNodes(a.node as EnhancedNodeGraphEntry, b.node as EnhancedNodeGraphEntry, {
                    invertColumnSort: true,
                })
            );
            for (const { link } of linksAfter) {
                link.y1 = y1;
                y1 += link.size * seriesRectHeight * sizeScale;
            }
        }
    }

    private createNodesNodeData(
        nodeData: SankeyDatum[],
        nodeGraph: Map<string, EnhancedNodeGraphEntry>,
        columns: Column[],
        columnWidth: number,
        labelData: SankeyNodeLabelDatum[]
    ) {
        for (const [index, column] of columns.entries()) {
            const leading = index === 0;
            const trailing = index === columns.length - 1;

            column.nodes.sort((a, b) => a.datum.y - b.datum.y);
            for (const n of column.nodes) {
                if ('ghost' in n && n.ghost) continue;

                const { datum: node } = n as EnhancedNodeGraphEntry;

                node.midPoint = {
                    x: node.x + node.width / 2,
                    y: node.y + node.height / 2,
                };
                nodeData.push(node);

                this.createNodeLabelData(nodeGraph, columnWidth, labelData, node, leading, trailing);
            }
        }
    }

    private createNodeLabelData(
        nodeGraph: Map<string, EnhancedNodeGraphEntry>,
        columnWidth: number,
        labelData: SankeyNodeLabelDatum[],
        node: SankeyNodeDatum,
        leading: boolean,
        trailing: boolean
    ) {
        if (node.label == null) return;

        const {
            label: { spacing: labelSpacing, edgePlacement: edgeLabelPlacement },
            node: { width: nodeWidth },
        } = this.options;
        const { font, hidden } = this.getLabelLayoutStyle(node.size);
        if (hidden) return;

        const y = node.y + node.height / 2;
        const { x, textAlign } = this.getNodeLabelPlacement(node, leading, trailing);

        // A centred label sits over its own column, so a wrapped one must not reach the nodes above or below.
        const columnHeightRoom = textAlign === 'center' ? this.getColumnLabelHeightRoom(nodeGraph, node, y) : Infinity;
        const heightRoom = Math.min(columnHeightRoom, this.getSeriesAreaLabelHeightRoom(node.label, font, y));
        let fitted: { text: string; fontSize?: number; room: number } | undefined;

        if (!leading && !trailing) {
            // A label may run past its column into the room clear of nodes; neighbouring labels are the engine's job.
            const lineHeight = drawnLineHeight(font);
            let halfHeight = lineHeight;
            for (let attempt = 0; attempt < 3; attempt++) {
                const room = this.getClearLabelRoom(nodeGraph, node, x, textAlign, y - halfHeight, y + halfHeight);
                const candidate = { ...this.fitNodeLabel(node.label, font, room, heightRoom), room };
                if (candidate.text === '') break;
                fitted = candidate;
                if (!candidate.text.includes('\n')) break;
                const { height } = measureLabelText(candidate.text, fontWithSize(font, candidate.fontSize));
                const wrappedHalfHeight = (height + lineHeight) / 2;
                if (wrappedHalfHeight <= halfHeight) break;
                halfHeight = wrappedHalfHeight;
                fitted = undefined;
            }
        }

        const extendsOutward = (leading && textAlign === 'right') || (trailing && textAlign === 'left');
        const labelInset = edgeLabelPlacement == null && (leading || trailing) ? labelSpacing : labelSpacing * 2;
        const columnRoom =
            textAlign === 'center' || extendsOutward
                ? columnWidth - labelInset
                : columnWidth - nodeWidth - labelSpacing * 2;
        fitted ??= { ...this.fitNodeLabel(node.label, font, columnRoom, heightRoom), room: columnRoom };

        const { text, room } = fitted;
        if (text === '') return;

        const { width, height } = measureLabelText(text, fontWithSize(font, fitted.fontSize));
        // Even a lone ellipsis can be wider than the room left, and must not be drawn over a node.
        if (width > Math.max(room, 0) + 0.5) return;

        labelData.push({
            x,
            y,
            textAlign,
            text,
            fontSize: fitted.fontSize,
            hidden: false,
            size: node.size,
            nodeDatum: node,
            datumIndex: node.datumIndex,
            layout: {
                x,
                y,
                text,
                width,
                height,
                source: node.label,
                font,
                padding: expandLabelBoxExtent(font),
                boxed: labelHasBox(font),
                room,
                heightRoom,
                runsPastColumn: width > columnRoom + 0.5,
            },
        });
    }

    /** Room the label has before the nearest node across the band `[top, bottom]` on each side it extends to. */
    private getClearLabelRoom(
        nodeGraph: Map<string, EnhancedNodeGraphEntry>,
        node: SankeyNodeDatum,
        x: number,
        textAlign: SankeyTextAlign,
        top: number,
        bottom: number
    ) {
        const labelSpacing = this.options.label.spacing;
        let minX = 0;
        let maxX = this._nodeDataDependencies?.seriesRectWidth ?? 0;
        for (const { datum } of nodeGraph.values()) {
            if (Math.max(datum.y, top) > Math.min(datum.y + datum.height, bottom)) continue;
            if (datum.x > node.x) {
                maxX = Math.min(maxX, datum.x - labelSpacing);
            } else if (datum.x < node.x) {
                minX = Math.max(minX, datum.x + datum.width + labelSpacing);
            }
        }
        if (textAlign === 'left') return maxX - x;
        if (textAlign === 'right') return x - minX;
        return 2 * Math.min(x - minX, maxX - x);
    }

    /** Height a label centred at `y` has between the nodes above and below it in its own column. */
    private getColumnLabelHeightRoom(nodeGraph: Map<string, EnhancedNodeGraphEntry>, node: SankeyNodeDatum, y: number) {
        const labelSpacing = this.options.label.spacing;
        let minY = -Infinity;
        let maxY = Infinity;
        for (const { datum } of nodeGraph.values()) {
            if (datum === node || datum.x !== node.x) continue;
            if (datum.y < node.y) {
                minY = Math.max(minY, datum.y + datum.height + labelSpacing);
            } else {
                maxY = Math.min(maxY, datum.y - labelSpacing);
            }
        }
        return 2 * Math.min(y - minY, maxY - y);
    }

    /** Height a label centred at `y` has within the series area, never less than its first line. */
    private getSeriesAreaLabelHeightRoom(text: string, font: FontOptions, y: number) {
        const seriesRectHeight = this._nodeDataDependencies?.seriesRectHeight ?? 0;
        const room = 2 * Math.min(y, seriesRectHeight - y);
        const firstLine = text.split('\n', 1)[0];
        return Math.max(room, measureLabelText(firstLine, font).height);
    }

    override getLabelData(): PointLabelDatum[] {
        if (!this.isLabelEnabled()) return [];
        const { collision } = this.options.label;
        const policy = this.labelFitPolicy();
        const avoid = resolveLabelAvoidance(collision);
        const threshold = collision.threshold ?? 0;
        const data: SankeyPlacedLabelDatum[] = [];
        // Placement is greedy, so a label within its own column claims its room before one running past it.
        for (const runsPastColumn of [false, true]) {
            for (const target of this.contextNodeData?.labelData ?? []) {
                if (target.layout.runsPastColumn !== runsPastColumn) continue;
                const { x, y, text, source, font, padding, boxed, room, heightRoom } = target.layout;
                const width = target.layout.width + padding.left + padding.right;
                const height = target.layout.height + padding.top + padding.bottom;
                const anchor = { x, y, textAlign: target.textAlign, textBaseline: 'middle' } as const;
                const centre = writeLabelBoxCentre({ x: 0, y: 0 }, anchor, width, height, padding);
                const box = { x: centre.x - width / 2, y: centre.y - height / 2, width, height };
                // A narrower refit may wrap onto more lines, up to the height room around the anchor.
                const top = Math.min(box.y, y - heightRoom / 2 - padding.top);
                const bottom = Math.max(box.y + height, y + heightRoom / 2 + padding.bottom);
                const region = { x: box.x, y: top, width, height: bottom - top };
                const { nodeDatum } = target;
                data.push({
                    point: { x: 0, y: 0, size: 0 },
                    label: { text, width, height },
                    fit: { text: source, policy, font, boxPadding: padding, boxed, boundByRegion: false },
                    anchor: undefined,
                    placement: undefined,
                    gap: 0,
                    neverDrop: collision.alwaysShow,
                    avoid,
                    threshold,
                    positionedCandidates: [
                        {
                            box,
                            region,
                            flushToRegion: false,
                            fitTo: {
                                container: { width: room, height: heightRoom },
                                ownShape: false,
                                anchor,
                                padding,
                                boxed,
                                font,
                            },
                        },
                    ],
                    ownBox: nodeDatum,
                    entityIndex: nodeDatum.datumIndex,
                    lineLayout: CANDIDATE_LINE_LAYOUT,
                    target,
                });
            }
        }
        return data;
    }

    getLabelObstacles(): LabelObstacle[] {
        const obstacles: LabelObstacle[] = [];
        for (const datum of this.contextNodeData?.nodeData ?? []) {
            if (datum.type !== FlowProportionDatumType.Node) continue;
            const { x, y, width, height, datumIndex } = datum;
            const box = { x, y, width, height };
            obstacles.push({ kind: 'rect', box, category: 'shape', sourceId: this.id, entityIndex: datumIndex });
        }
        return obstacles;
    }

    override updatePlacedLabelData(placed: PlacedLabel<SankeyNodeLabelDatum>[]) {
        for (const target of this.contextNodeData?.labelData ?? []) {
            target.hidden = true;
        }
        for (const label of placed) {
            const target = placedLabelTarget(label);
            target.hidden = false;
            target.text = toPlainText(label.text);
            target.fontSize = label.fontSize;
            target.x = target.layout.x + (label.offsetX ?? 0);
            target.y = target.layout.y + (label.offsetY ?? 0);
        }
        this.updateLabelNodes({ labelSelection: this.labelSelection });
    }

    /** Laid out with the unhighlighted `itemStyler` result, so hovering restyles a label without reflowing it. */
    private getLabelLayoutStyle(size: number): {
        font: NormalisedChartLabelStyleOptions & FontOptions;
        hidden: boolean;
    } {
        const { label } = this.options;
        if (label.itemStyler == null) return { font: label, hidden: false };
        const style = getLabelStyles(this, undefined, this.getLabelFormatterParams(size), label, false, undefined);
        return { font: style, hidden: !style.enabled };
    }

    private getLabelFormatterParams(size: number): RequireOptional<AgSankeySeriesLabelFormatterParams> {
        const { fromKey, sizeKey, toKey } = this.options;
        return { fromKey, size, sizeKey, toKey };
    }

    private labelFitPolicy(): LabelFit {
        const { maxWidth, maxHeight, wrapping = 'never', truncate, minimumFontSize } = this.options.label;
        return {
            maxWidth,
            maxHeight,
            wrapping,
            overflowStrategy: truncate === false ? 'hide' : 'ellipsis',
            minimumFontSize,
        };
    }

    private fitNodeLabel(
        text: string,
        font: FontOptions,
        room: number,
        heightRoom: number,
        overflowStrategy?: OverflowStrategy
    ) {
        const policy = this.labelFitPolicy();
        const maxHeight = Math.min(heightRoom, policy.maxHeight ?? Infinity);
        const fitted = fitLabelTextAutoSize(
            text,
            {
                ...policy,
                maxWidth: Math.min(room, policy.maxWidth ?? Infinity),
                maxHeight: Number.isFinite(maxHeight) ? maxHeight : undefined,
                overflowStrategy: overflowStrategy ?? policy.overflowStrategy,
            },
            font
        );
        return { text: toPlainText(fitted.text), fontSize: fitted.fontSize };
    }

    private labelMeasurer(font: FontOptions, fontSize: number | undefined): TextMeasurer {
        return cachedTextMeasurer(fontWithSize(font, fontSize));
    }

    private getNodeLabelPlacement(node: SankeyNodeDatum, leading: boolean, trailing: boolean) {
        const {
            label: { spacing: labelSpacing, placement: labelPlacement, edgePlacement: edgeLabelPlacement },
        } = this.options;

        let x = node.x + node.width + labelSpacing;
        let textAlign: SankeyTextAlign = 'left';

        let placement = labelPlacement;

        if (leading && edgeLabelPlacement == null && labelPlacement == null) {
            placement = 'left';
        }

        if (edgeLabelPlacement === 'outside') {
            if (leading) placement = 'left';
            if (trailing) placement = 'right';
        } else if (edgeLabelPlacement === 'inside') {
            if (leading) placement = 'right';
            if (trailing) placement = 'left';
        }

        if (placement === 'left') {
            x = node.x - labelSpacing;
            textAlign = 'right';
        } else if (placement === 'center') {
            x = node.x + node.width / 2;
            textAlign = 'center';
        }

        return { x, textAlign };
    }

    private createLinksNodeData(nodeData: SankeyDatum[], links: SankeyLinkDatum[], minSize: number, sizeScale: number) {
        const seriesRectHeight = this._nodeDataDependencies?.seriesRectHeight ?? 0;
        const { width: nodeWidth, cornerRadius } = this.options.node;

        for (const link of links) {
            const { fromNode, toNode, size } = link;
            link.height = Math.max(minSize, seriesRectHeight * size * sizeScale);
            // Links run behind each node by its rounded corner radius, so the space cut away by a corner is
            // filled by the link that meets that edge rather than showing the background through it.
            link.x1 = fromNode.x + nodeWidth - renderedCornerRadius(cornerRadius, fromNode);
            link.x2 = toNode.x + renderedCornerRadius(cornerRadius, toNode);
            link.midPoint = {
                x: (link.x1 + link.x2) / 2,
                y: (link.y1 + link.y2) / 2 + link.height / 2,
            };

            nodeData.push(link);
        }
    }

    private sortNodes(a: EnhancedNodeGraphEntry, b: EnhancedNodeGraphEntry, opts?: { invertColumnSort: boolean }) {
        const { sort } = this.options.node;

        if (sort === 'ascending') {
            return (a.datum.label ?? '').localeCompare(b.datum.label ?? '');
        } else if (sort === 'descending') {
            return (b.datum.label ?? '').localeCompare(a.datum.label ?? '');
        } else if (sort === 'data') {
            return 0;
        }

        // Ghost nodes reference their concrete column index so are sorted such that ghosts linked before are
        // given priority
        if (a.columnIndex < b.columnIndex) return opts?.invertColumnSort ? 1 : -1;
        if (a.columnIndex > b.columnIndex) return opts?.invertColumnSort ? -1 : 1;

        // Ghost nodes with the same weight are compared by their associated concrete datum's size
        if (a.weight === b.weight) {
            return a.datum.size - b.datum.size;
        }

        // Sort nodes that have distal links to the top
        if (a.closestColumnDiff < b.closestColumnDiff) return 1;
        if (a.closestColumnDiff > b.closestColumnDiff) return -1;

        // Sort heavier nodes to the bottom
        return a.weight - b.weight;
    }

    protected updateLabelSelection(opts: {
        labelData: SankeyNodeLabelDatum[];
        labelSelection: Selection<SankeyNodeLabelDatum, TransformableText<SankeyNodeLabelDatum>>;
    }) {
        const labels = this.isLabelEnabled() ? opts.labelData : [];
        return opts.labelSelection.update(labels);
    }

    protected updateLabelNodes(opts: {
        labelSelection: Selection<SankeyNodeLabelDatum, TransformableText<SankeyNodeLabelDatum>>;
    }) {
        const activeHighlightDatum = this.getHighlightedDatum();
        opts.labelSelection.each((label, datum) => {
            const { x, y, textAlign, text, datumIndex, nodeDatum, fontSize: fittedFontSize } = datum;
            if (datum.hidden) {
                label.visible = false;
                return;
            }
            const params = this.getLabelFormatterParams(datum.size);

            const isHighlight = this.isLabelHighlighted(nodeDatum, activeHighlightDatum);
            const highlightStyle = this.getHighlightStyle(isHighlight, datumIndex);
            const style = getLabelStyles(
                this,
                undefined,
                params,
                this.options.label,
                isHighlight,
                activeHighlightDatum
            );
            if (!style.enabled) {
                label.visible = false;
                return;
            }
            const { color: fill, fontStyle, fontWeight, fontSize, fontFamily } = style;
            label.visible = true;
            label.x = x;
            label.y = y;
            label.text = text;
            label.fill = fill;
            label.fontStyle = fontStyle;
            label.fontWeight = fontWeight;
            label.fontSize = fittedFontSize ?? fontSize;
            label.fontFamily = fontFamily;
            label.lineHeight = lineHeightAtSize(style, fittedFontSize);
            label.textAlign = textAlign;
            label.textBaseline = 'middle';
            const opacity = this.getLabelOpacity(nodeDatum, activeHighlightDatum, isHighlight, highlightStyle.opacity);
            label.opacity = opacity;
            label.fillOpacity = opacity;
            label.setBoxing(style);
        });
    }

    protected updateNodeSelection(opts: {
        nodeData: SankeyNodeDatum[];
        datumSelection: Selection<SankeyNodeDatum, Rect<SankeyNodeDatum>>;
    }) {
        return opts.datumSelection.update(opts.nodeData, undefined, (datum) => createDatumId(datum.type, datum.id));
    }

    protected getNodeStyle(
        nodeDatum: Partial<SankeyNodeDatum>,
        fromNodeDatumIndex: FlowNodeDatumIndex,
        isHighlight: boolean
    ) {
        const { options } = this;
        const { defaultColorRange, defaultPatternFills, fillGradientDefaults, fillPatternDefaults, fillImageDefaults } =
            options;
        const { itemStyler } = options.node;

        const nodeOffset = toFlowNodeOffset(fromNodeDatumIndex);
        const defaultColorStops = defaultColorRange[nodeOffset % defaultColorRange.length].map((color) => ({
            color,
        }));
        const defaultPatternFill = defaultPatternFills[nodeOffset % defaultPatternFills.length];

        const highlightStyle = this.getHighlightStyle(isHighlight, nodeDatum.datumIndex);
        const selectionStyle = this.getSelectionStyle(nodeDatum.datumIndex);
        const baseStyle = mergeDefaults(selectionStyle, highlightStyle, this.itemStyle(options.node, nodeOffset));
        const hasNodeFill = options.node.fill != null;
        let style = getShapeStyle(
            baseStyle,
            hasNodeFill ? fillGradientDefaults : { ...fillGradientDefaults, colorStops: defaultColorStops },
            hasNodeFill
                ? fillPatternDefaults
                : { ...fillPatternDefaults, fill: defaultPatternFill, stroke: defaultPatternFill },
            fillImageDefaults
        );

        if (itemStyler != null && nodeDatum.datumIndex != null) {
            const overrides = this.cachedDatumCallback(
                createDatumId(nodeDatum.datumIndex, 'node', isHighlight ? 'highlight' : 'node'),
                () => {
                    const params = this.makeItemStylerParams(nodeDatum, isHighlight, style);
                    return this.ctx.optionsGraphService.resolvePartial(
                        ['series', `${this.declarationOrder}`, 'node'],
                        this.callWithContext(itemStyler, params)
                    );
                }
            );

            if (overrides) {
                style = mergeDefaults(
                    overrides,
                    style,
                    { ...fillGradientDefaults, colorStops: defaultColorStops },
                    { ...fillPatternDefaults, fill: defaultPatternFill, stroke: defaultPatternFill },
                    fillImageDefaults
                );
            }
        }

        style.opacity = 1;

        return style as typeof style & AgItemShadowStyle;
    }

    private makeItemStylerParams(
        { datum, datumIndex, size = 0, label }: Partial<SankeyNodeDatum>,
        isHighlight: boolean,
        style: Required<NormalisedSankeySeriesNodeStyle>
    ) {
        const { id: seriesId } = this;
        const { fromKey, toKey, sizeKey } = this.options;

        const activeHighlight = this.ctx.highlightManager?.getActiveHighlight();
        const castState = this.getHighlightState(activeHighlight, isHighlight, datumIndex);
        const selectionState = this.getSelectionStateString(datumIndex);
        const candidateState = this.getCandidateStateString(datumIndex);
        const fill = this.filterItemStylerFillParams(style.fill) ?? style.fill;

        return {
            seriesId,
            datum,
            fromKey,
            toKey,
            sizeKey,
            shadow: this.getStylerShadow(this.options.node.shadow, castState),
            glow: this.getStylerGlow(this.options.node.glow, castState),
            highlightState: _ModuleSupport.toHighlightString(castState),
            selectionState,
            candidateState,
            ...style,
            size,
            label,
            fill,
        } satisfies CallbackParamRules<AgSankeySeriesNodeItemStylerParams<unknown, unknown>>;
    }

    protected override getSeriesGlows() {
        const { node, link } = this.options;
        return [node.glow, link.glow];
    }

    protected updateNodeNodes(opts: {
        datumSelection: Selection<SankeyNodeDatum, Rect<SankeyNodeDatum>>;
        isHighlight: boolean;
        focusedDatum?: SankeyNodeDatum | SankeyLinkDatum;
    }) {
        const { datumSelection, isHighlight, focusedDatum } = opts;

        const fillBBox = this.getShapeFillBBox();
        const { shadow, glow } = this.options.node;
        const highlightedDatum = this.ctx.highlightManager?.getActiveHighlight();

        datumSelection.each((rect, datum) => {
            const { datumIndex } = datum;
            const style = this.getNodeStyle(datum, datumIndex, isHighlight);

            rect.x = datum.x;
            rect.y = datum.y;
            rect.width = Math.max(datum.width, 0);
            rect.height = Math.max(datum.height, 0);
            rect.cornerRadius = this.options.node.cornerRadius;

            rect.setStyleProperties(style, fillBBox);
            const castState = this.getItemCastState(highlightedDatum, isHighlight, datumIndex);
            const itemShadow =
                !isHighlight && this.isHoveredInPlace(datumIndex, castState)
                    ? this.getNodeStyle(datum, datumIndex, true).shadow
                    : style.shadow;
            rect.fillShadow =
                focusedDatum == null
                    ? this.resolveItemShadow(shadow, isHighlight, datumIndex, castState, undefined, itemShadow)
                    : undefined;
            rect.fillGlow =
                focusedDatum == null
                    ? this.resolveItemGlow(glow, isHighlight, datumIndex, castState, undefined, style.glow)
                    : undefined;
        });
    }

    private getShapeFillBBox(): _ModuleSupport.ShapeFillBBox {
        const width = this._nodeDataDependencies?.seriesRectWidth ?? 0;
        const height = this._nodeDataDependencies?.seriesRectHeight ?? 0;
        const bbox = new BBox(0, 0, width, height);
        return { series: bbox, axis: bbox };
    }

    protected updateLinkSelection(opts: {
        nodeData: SankeyLinkDatum[];
        datumSelection: Selection<SankeyLinkDatum, SankeyLink<SankeyLinkDatum>>;
    }) {
        return opts.datumSelection.update(opts.nodeData, undefined, (datum) =>
            createDatumId(datum.type, datum.datumIndex, datum.fromNode.id, datum.toNode.id)
        );
    }

    protected override getLinkStyle(
        datum: SankeyLinkDatum['datum'],
        datumIndex: FlowLinkDatumIndex,
        fromNodeDatumIndex: FlowNodeDatumIndex,
        isHighlight: boolean
    ) {
        const { id: seriesId, options } = this;
        const { defaultColorRange, defaultPatternFills, fillGradientDefaults, fillPatternDefaults, fillImageDefaults } =
            options;
        const { itemStyler } = options.link;

        const nodeOffset = toFlowNodeOffset(fromNodeDatumIndex);
        const defaultColorStops = defaultColorRange[nodeOffset % defaultColorRange.length].map((color) => ({
            color,
        }));
        const defaultPatternFill = defaultPatternFills[nodeOffset % defaultPatternFills.length];

        const highlightStyle = this.getHighlightStyle(isHighlight, datumIndex);
        const selectionStyle = this.getSelectionStyle(datumIndex);
        const baseStyle = mergeDefaults(selectionStyle, highlightStyle, this.itemStyle(options.link, nodeOffset));
        const hasLinkFill = options.link.fill != null;
        let style = getShapeStyle(
            baseStyle,
            hasLinkFill ? fillGradientDefaults : { ...fillGradientDefaults, colorStops: defaultColorStops },
            hasLinkFill
                ? fillPatternDefaults
                : { ...fillPatternDefaults, fill: defaultPatternFill, stroke: defaultPatternFill },
            fillImageDefaults
        );

        if (itemStyler != null && datumIndex != null) {
            const overrides = this.cachedDatumCallback(
                createDatumId(datumIndex, 'link', isHighlight ? 'highlight' : 'node'),
                () => {
                    const activeHighlight = this.ctx.highlightManager?.getActiveHighlight();
                    const castState = this.getHighlightState(activeHighlight, isHighlight, datumIndex);

                    return this.ctx.optionsGraphService.resolvePartial(
                        ['series', `${this.declarationOrder}`, 'link'],
                        this.callWithContext(itemStyler, {
                            seriesId,
                            datum,
                            shadow: this.getStylerShadow(this.options.link.shadow, castState),
                            glow: this.getStylerGlow(this.options.link.glow, castState),
                            highlightState: _ModuleSupport.toHighlightString(castState),
                            ...style,
                        })
                    );
                }
            );

            if (overrides) {
                style = mergeDefaults(
                    overrides,
                    style,
                    { ...fillGradientDefaults, colorStops: defaultColorStops },
                    { ...fillPatternDefaults, fill: defaultPatternFill, stroke: defaultPatternFill },
                    fillImageDefaults
                );
            }
        }

        style.opacity = 1;
        return style as typeof style & AgItemShadowStyle;
    }

    protected updateLinkNodes(opts: {
        datumSelection: Selection<SankeyLinkDatum, SankeyLink<SankeyLinkDatum>>;
        isHighlight: boolean;
        focusedDatum?: SankeyNodeDatum | SankeyLinkDatum;
    }) {
        const { datumSelection, isHighlight, focusedDatum } = opts;

        const fillBBox = this.getShapeFillBBox();
        const { cornerRadius } = this.options.node;
        const { shadow, glow } = this.options.link;
        const highlightedDatum = this.ctx.highlightManager?.getActiveHighlight();

        datumSelection.each((link, datum) => {
            const style = this.getLinkStyle(datum.datum, datum.datumIndex, datum.fromNode.datumIndex, isHighlight);

            link.x1 = datum.x1;
            link.y1 = datum.y1;
            link.x2 = datum.x2;
            link.y2 = datum.y2;
            link.height = datum.height;
            link.elbows = datum.elbows;
            link.startEdge = nodeEdge(datum.fromNode, cornerRadius, -1);
            link.endEdge = nodeEdge(datum.toNode, cornerRadius, 1);

            link.setStyleProperties(style, fillBBox);
            // A rounded node leaves the link a sharp tip, which a mitred glow would spike far past.
            link.lineJoin = link.startEdge.radius > 0 || link.endEdge.radius > 0 ? 'round' : undefined;
            const castState = this.getItemCastState(highlightedDatum, isHighlight, datum.datumIndex);
            const itemShadow =
                !isHighlight && this.isHoveredInPlace(datum.datumIndex, castState)
                    ? this.getLinkStyle(datum.datum, datum.datumIndex, datum.fromNode.datumIndex, true).shadow
                    : style.shadow;
            link.fillShadow =
                focusedDatum == null
                    ? this.resolveItemShadow(shadow, isHighlight, datum.datumIndex, castState, undefined, itemShadow)
                    : undefined;
            link.fillGlow =
                focusedDatum == null
                    ? this.resolveItemGlow(glow, isHighlight, datum.datumIndex, castState, undefined, style.glow)
                    : undefined;

            link.inset = link.strokeWidth / 2;
        });
    }

    protected computeFocusBounds(node: Rect | SankeyLink): BBox | Path | undefined {
        if (node instanceof Rect) {
            const { x, y, width, height } = node;
            const bbox = new BBox(x, y, width, height);
            return Transformable.toCanvas(this.contentGroup, bbox);
        }
        return node;
    }

    protected override hasItemStylers(): boolean {
        const { node, link, label } = this.options;
        return (
            this.isSelectionEnabled() || node.itemStyler != null || link.itemStyler != null || label.itemStyler != null
        );
    }
}
