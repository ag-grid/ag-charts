export const AG_CHARTS_LOCALE_EN_US: Record<string, string> = {
    // Initial screen reader alt-text of the series area
    ariaInitSeriesArea: 'interactive chart',
    // Screen reader announcement when focusing an item in the chart
    ariaAnnounceHoverDatum: '${datum}',
    // Screen reader announcement for a datum item in the 'selected-item' state
    ariaAnnounceSelectedItem: 'selected',
    // Screen reader announcement for a datum item in the 'unselected-item' state
    ariaAnnounceUnselectedItem: 'unselected',
    // Screen reader announcement when focusing a chart
    ariaAnnounceChart: 'chart, ${seriesCount}[number] series',
    // Screen reader announcement when focusing a chart that has a title
    ariaAnnounceChartWithCaption: 'chart, ${caption}, ${seriesCount}[number] series',
    // Screen reader announcement when focusing a chart that has annotations in its keyboard list
    ariaAnnounceChartWithAnnotations: 'chart, ${seriesCount}[number] series, ${annotationCount}[number] annotations',
    // Screen reader announcement when focusing a chart that has a title and annotations in its keyboard list
    ariaAnnounceChartWithCaptionAndAnnotations:
        'chart, ${caption}, ${seriesCount}[number] series, ${annotationCount}[number] annotations',
    // Screen reader announcement when focusing a standalone chart (gauges, pyramid)
    ariaAnnounceStandaloneChart: 'chart, ${caption}',
    // Screen reader announcement when focusing a hierarchy chart
    ariaAnnounceHierarchyChart: 'hierarchy chart, ${caption}',
    // Screen reader announcement when focusing a hierarchy chart that has no title
    ariaAnnounceHierarchyChartWithoutCaption: 'hierarchy chart',
    // Screen reader announcement when focusing a gauge chart
    ariaAnnounceGaugeChart: 'gauge chart, ${caption}',
    // Screen reader announcement when focusing an item in a treemap or sunburst chart
    ariaAnnounceHierarchyDatum: 'level ${level}[number], ${count}[number] children, ${description}',
    // Screen reader announcement when focusing a link in a Sankey or chord chart
    ariaAnnounceFlowProportionLink: 'link ${index} of ${count}, from ${from} to ${to}, ${sizeName} ${size}',
    // Screen reader announcement when focusing a node in a Sankey or chord chart
    ariaAnnounceFlowProportionNode: 'node ${index} of ${count}, ${description}',
    // Screen reader announcement when focusing a leaf node in an Organization chart
    ariaAnnounceOrgChartLeaf: '${description}, level ${level}[number], ${posInSet}[number] of ${setSize}[number]',
    // Screen reader announcement when focusing a parent node in an Organization chart with multiple children
    ariaAnnounceOrgChartParent:
        '${description}, level ${level}[number], ${posInSet}[number] of ${setSize}[number], ${collapsedState}, ${childCount}[number] children',
    // Screen reader announcement when focusing a parent node in an Organization chart with exactly one child
    ariaAnnounceOrgChartParentSingular:
        '${description}, level ${level}[number], ${posInSet}[number] of ${setSize}[number], ${collapsedState}, 1 child',
    ariaOrgChartCollapsed: 'collapsed',
    ariaOrgChartExpanded: 'expanded',
    // Screen reader description for the keybinding to expand a node (such as in an Organization chart)
    ariaDescriptionExpandNode: 'Press ALT DOWN to expand this node',
    // Screen reader description for the keybinding to collapse a node (such as in an Organization chart)
    ariaDescriptionCollapseNode: 'Press ALT UP to collapse this node',
    // Screen reader description for the Enter/Space keybinding to expand or collapse a node when clickToExpand is enabled
    ariaDescriptionToggleNode: 'Press Space or Enter to expand or collapse this node',
    // Screen reader description for legend items
    ariaDescriptionLegendItem: 'Press Space or Enter to toggle visibility',
    // Screen reader description for an annotation while the arrow keys move it
    ariaDescriptionMoveAnnotation:
        'Use the arrow keys to move the annotation, hold Shift for larger steps, and press Escape when done',
    // Screen reader for the '+' horizontal line button on the Y-axis
    ariaLabelAddHorizontalLine: 'Add Horizontal Line',
    // Screen reader text for annotations toolbar
    ariaLabelAnnotationsToolbar: 'Annotations',
    // Screen reader text for annotation-options toolbar
    ariaLabelAnnotationOptionsToolbar: 'Annotation Options',
    // Screen reader text for annotation-settings dialog
    ariaLabelAnnotationSettingsDialog: 'Annotation Settings',
    // Screen reader text for the list of annotations that the keyboard can select
    ariaLabelAnnotationsList: 'Annotations',
    // Screen reader text for an annotation in the list of annotations, such as '20.2, Horizontal Line annotation'
    ariaLabelAnnotation: '${description}, ${type} annotation',
    // Screen reader text for the position of an annotation between two points
    ariaLabelAnnotationRange: '${start} to ${end}',
    // Screen reader text for the type of an annotation that marks an event, such as an earnings release, at a date on the chart
    ariaLabelAnnotationEventMarker: 'Event Marker',
    // Screen reader text for an annotation that the arrow keys move, before the first move
    ariaLabelMovingAnnotation: 'Moving annotation',
    // Screen reader announcement when undo is used while the arrow keys move an annotation, such as 'Undo, 20.2, Horizontal Line annotation'
    ariaAnnounceAnnotationUndo: 'Undo, ${description}',
    // Screen reader announcement when redo is used while the arrow keys move an annotation, such as 'Redo, 20.2, Horizontal Line annotation'
    ariaAnnounceAnnotationRedo: 'Redo, ${description}',
    // Screen reader text for the color-code label in the picker dialog
    ariaLabelColor: 'Color',
    // Screen reader text for the color picker dialog
    ariaLabelColorPicker: 'Color picker',
    // Screen reader text for the alpha-channel slider label
    ariaLabelColorPickerAlpha: 'Transparency',
    // Screen reader text for the hue slider label
    ariaLabelColorPickerHue: 'Hue',
    // Screen reader text for when the color-code is multi-colored
    ariaLabelColorPickerMultiColor: 'Multi Color',
    // Screen reader text for the 2D palette slider label
    ariaLabelColorPickerPalette: 'Palette',
    // Screen reader text for a cross line, with its position among the focusable cross lines
    ariaLabelCrossLine: '${label}, Cross line ${index}[number] of ${count}[number]',
    // Screen reader text for the financial charts toolbar
    ariaLabelFinancialCharts: 'Financial Charts',
    // Screen reader text label for the gauge targets
    ariaLabelGaugeTarget: 'Target',
    // Screen reader text label for the gauge values
    ariaLabelGaugeValue: 'Value',
    // Screen reader text for the legend toolbar
    ariaLabelLegend: 'Legend',
    // Screen reader text for the legend pagination button
    ariaLabelLegendPagination: 'Legend Pagination',
    // Screen reader text for the previous legend page button
    ariaLabelLegendPagePrevious: 'Previous Legend Page',
    // Screen reader text for the next legend page button
    ariaLabelLegendPageNext: 'Next Legend Page',
    // Screen reader text for the an item in the legend
    ariaLabelLegendItem: '${label}, Legend item ${index}[number] of ${count}[number]',
    // Screen reader text for the an unknown item in the legend
    ariaLabelLegendItemUnknown: 'Unknown legend item',
    // Screen reader text for the navigator element
    ariaLabelNavigator: 'Navigator',
    // Screen reader text for an accessibility control that changes the position of the navigator's range
    ariaLabelNavigatorRange: 'Range',
    // Screen reader text for the horizontal axis scrollbar
    ariaLabelScrollbarHorizontal: 'X-axis scrollbar',
    // Screen reader text for the vertical axis scrollbar
    ariaLabelScrollbarVertical: 'Y-axis scrollbar',
    // Screen reader text for an accessibility control that changes the start of the navigator's range
    ariaLabelNavigatorMinimum: 'Minimum',
    // Screen reader text for an accessibility control that changes the end of the navigator's range
    ariaLabelNavigatorMaximum: 'Maximum',
    // Screen reader text for ranges toolbar
    ariaLabelRangesToolbar: 'Ranges',
    // Screen reader text for the settings dialog tab-bar
    ariaLabelSettingsTabBar: 'Settings',
    // Screen reader text for zoom toolbar
    ariaLabelZoomToolbar: 'Zoom',
    // Aria role description for a 2D role="slider"
    ariaRoleDescription2DSlider: '2D slider',
    // Screen reader text for color picker's 2D slider palette
    ariaValueColorPalette: 's ${s}[percent0to2dp], v ${v}[percent0to2dp]',
    // Screen reader text for color picker's 2D slider palette (when arrowing up or down)
    ariaValueColorPaletteFirstV: 'v ${v}[percent0to2dp], s ${s}[percent0to2dp]',
    // Screen reader text for the value of the navigator's range
    ariaValuePanRange: '${min}[percent0to2dp] to ${max}[percent0to2dp]',
    // Alt-text for the solid line dash style menu item icon
    iconAltTextLineStyleSolid: 'Solid',
    // Alt-text for the long-dashed line dash style menu item icon
    iconAltTextLineStyleDashed: 'Long-dashed',
    // Alt-text for the short-dashed line dash style menu item icon
    iconAltTextLineStyleDotted: 'Short-dashed',
    // Alt-text for the 'position-top' icon
    iconAltTextPositionTop: 'Top',
    // Alt-text for the 'position-center' icon
    iconAltTextPositionCenter: 'Center',
    // Alt-text for the 'position-bottom' icon
    iconAltTextPositionBottom: 'Bottom',
    // Alt-text for the 'position-left' icon
    iconAltTextAlignLeft: 'Left',
    // Alt-text for the 'align-center' icon
    iconAltTextAlignCenter: 'Center',
    // Alt-text for the 'position-right' icon
    iconAltTextAlignRight: 'Right',
    // Alt-text for the 'close' icon
    iconAltTextClose: 'Close',
    // Default text for the 'loading data' overlay
    overlayLoadingData: 'Loading data...',
    // Default text for the 'no data' overlay
    overlayNoData: 'No data to display',
    // Default text for the 'no visible series' overlay
    overlayNoVisibleSeries: 'No visible series',
    // Default text for the 'unsupported browser' overlay
    overlayUnsupportedBrowser: 'Incompatible browser version. Please upgrade your browser.',
    // Screen-reader fallback text for the dev-time validation overlay
    overlayValidation: 'Validation issues',
    // Header summary line for the validation overlay, where ${summary} lists the issue counts
    overlayValidationSummary: 'AG Charts found ${summary}',
    // Validation overlay summary fragment for a single error
    overlayValidationErrorCountSingular: '${count}[number] error',
    // Validation overlay summary fragment for multiple errors
    overlayValidationErrorCount: '${count}[number] errors',
    // Validation overlay summary fragment for a single warning
    overlayValidationWarningCountSingular: '${count}[number] warning',
    // Validation overlay summary fragment for multiple warnings
    overlayValidationWarningCount: '${count}[number] warnings',
    // Validation overlay summary fragment for a single deprecation
    overlayValidationDeprecationCountSingular: '${count}[number] deprecation',
    // Validation overlay summary fragment for multiple deprecations
    overlayValidationDeprecationCount: '${count}[number] deprecations',
    // Heading for the errors section of the validation overlay, with a count
    overlayValidationErrorsHeading: 'Errors (${count}[number])',
    // Heading for the warnings section of the validation overlay, with a count
    overlayValidationWarningsHeading: 'Warnings (${count}[number])',
    // Heading for the deprecations section of the validation overlay, with a count
    overlayValidationDeprecationsHeading: 'Deprecations (${count}[number])',
    // Label for the button that copies the validation overlay diagnostics
    overlayValidationCopy: 'Copy',
    // Label shown on the copy button after the diagnostics have been copied
    overlayValidationCopied: 'Copied',
    // Label for the button that dismisses the validation overlay
    overlayValidationDismiss: 'Dismiss',
    // Text for frequency label in Histogram Series tooltip
    seriesHistogramTooltipFrequency: 'Frequency',
    // Text for sum label in Histogram Series tooltip
    seriesHistogramTooltipSum: '${yName} (sum)',
    // Text for sum label in Histogram Series tooltip
    seriesHistogramTooltipCount: '${yName} (count)',
    // Text for sum label in Histogram Series tooltip
    seriesHistogramTooltipMean: '${yName} (mean)',
    // Heading for the Map Marker Series tooltip when there is no idKey: the latitude and longitude with their hemisphere labels
    seriesMapMarkerTooltipCoordinates: '${lat}° ${latDirection}, ${lon}° ${lonDirection}',
    // Hemisphere label in the Map Marker Series tooltip heading for a latitude of zero or above
    seriesMapMarkerTooltipNorth: 'N',
    // Hemisphere label in the Map Marker Series tooltip heading for a negative latitude
    seriesMapMarkerTooltipSouth: 'S',
    // Hemisphere label in the Map Marker Series tooltip heading for a longitude of zero or above
    seriesMapMarkerTooltipEast: 'E',
    // Hemisphere label in the Map Marker Series tooltip heading for a negative longitude
    seriesMapMarkerTooltipWest: 'W',
    // Text for the series type toolbar's chart type button
    toolbarSeriesTypeDropdown: 'Chart Type',
    // Text for the series type toolbar's OHLC chart type button
    toolbarSeriesTypeOHLC: 'OHLC',
    // Text for the series type toolbar's HLC chart type button
    toolbarSeriesTypeHLC: 'HLC',
    // Text for the series type toolbar's high low chart type button
    toolbarSeriesTypeHighLow: 'High Low',
    // Text for the series type toolbar's candles chart type button
    toolbarSeriesTypeCandles: 'Candles',
    // Text for the series type toolbar's hollow candles chart type button
    toolbarSeriesTypeHollowCandles: 'Hollow Candles',
    // Text for the series type toolbar's line chart type button
    toolbarSeriesTypeLine: 'Line',
    // Text for the series type toolbar's line with markers chart type button
    toolbarSeriesTypeLineWithMarkers: 'Line with Markers',
    // Text for the series type toolbar's line with step line chart type button
    toolbarSeriesTypeStepLine: 'Step Line',
    // Text for the annotation toolbar's trend line button
    toolbarAnnotationsTrendLine: 'Trend Line',
    // Text for the annotation toolbar's Fibonacci Retracement button
    toolbarAnnotationsFibonacciRetracement: 'Fib Retracement',
    // Text for the annotation toolbar's Fibonacci Retracement Trend Based button
    toolbarAnnotationsFibonacciRetracementTrendBased: 'Fib Trend Based',
    // Text for the annotation toolbar's horizontal line button
    toolbarAnnotationsHorizontalLine: 'Horizontal Line',
    // Text for the annotation toolbar's vertical line button
    toolbarAnnotationsVerticalLine: 'Vertical Line',
    // Text for the annotation toolbar's parallel channel button
    toolbarAnnotationsParallelChannel: 'Parallel Channel',
    // Text for the annotation toolbar's disjoint channel button
    toolbarAnnotationsDisjointChannel: 'Disjoint Channel',
    // Text for the annotation toolbar's clear all button
    toolbarAnnotationsClearAll: 'Clear All',
    // Text for the annotation toolbar's magnet button, which snaps annotation points to the nearest data values
    toolbarAnnotationsMagnet: 'Magnet',
    // Text for the annotation toolbar's fill color picker annotation button
    toolbarAnnotationsFillColor: 'Fill Color',
    // Text for the annotation toolbar's line color picker annotation button
    toolbarAnnotationsLineColor: 'Line Color',
    // Text for the annotation toolbar's line style type button
    toolbarAnnotationsLineStyle: 'Line Style',
    // Text for the annotation toolbar's line stroke width button
    toolbarAnnotationsLineStrokeWidth: 'Line Stroke Width',
    // Text for the annotation toolbar's settings annotation button
    toolbarAnnotationsSettings: 'Settings',
    // Text for the annotation toolbar's text color picker annotation button
    toolbarAnnotationsTextColor: 'Text Color',
    // Text for the annotation toolbar's text size picker annotation button
    toolbarAnnotationsTextSize: 'Text Size',
    // Text for the annotation toolbar's lock annotation button
    toolbarAnnotationsLock: 'Lock',
    // Text for the annotation toolbar's unlock annotation button
    toolbarAnnotationsUnlock: 'Unlock',
    // Text for the annotation toolbar's delete annotation button
    toolbarAnnotationsDelete: 'Delete',
    // Text for the annotation toolbar's drag handle
    toolbarAnnotationsDragHandle: 'Drag Toolbar',
    // Text for the annotation toolbar's move annotation button, which only shows when it is opened with the keyboard
    toolbarAnnotationsMove: 'Move Annotation',
    // Text for the annotation toolbar's line drawings menu button
    toolbarAnnotationsLineAnnotations: 'Trend Lines',
    // Text for the annotation toolbar's Fibonacci drawings menu button
    toolbarAnnotationsFibonacciAnnotations: 'Fibonacci',
    // Text for the annotation toolbar's text annotations menu button
    toolbarAnnotationsTextAnnotations: 'Text Annotations',
    // Text for the annotation toolbar's shapes menu button
    toolbarAnnotationsShapeAnnotations: 'Arrows',
    // Text for the annotation toolbar's measurers menu button
    toolbarAnnotationsMeasurerAnnotations: 'Measurers',
    // Text for the annotation toolbar's callout button
    toolbarAnnotationsCallout: 'Callout',
    // Text for the annotation toolbar's comment button
    toolbarAnnotationsComment: 'Comment',
    // Text for the annotation toolbar's note button
    toolbarAnnotationsNote: 'Note',
    // Text for the annotation toolbar's text button
    toolbarAnnotationsText: 'Text',
    // Text for the annotation toolbar's button for a text annotation that keeps its place in the chart as it zooms and pans
    toolbarAnnotationsAnchoredText: 'Anchored Text',
    // Text for the annotation toolbar's button for a note annotation that keeps its place in the chart as it zooms and pans
    toolbarAnnotationsAnchoredNote: 'Anchored Note',
    // Text for the annotation toolbar's arrow button
    toolbarAnnotationsArrow: 'Arrow',
    // Text for the annotation toolbar's arrow up button
    toolbarAnnotationsArrowUp: 'Arrow Up',
    // Text for the annotation toolbar's arrow down button
    toolbarAnnotationsArrowDown: 'Arrow Down',
    // Text for the annotation toolbar's date range button
    toolbarAnnotationsDateRange: 'Date Range',
    // Text for the annotation toolbar's price range button
    toolbarAnnotationsPriceRange: 'Price Range',
    // Text for the annotation toolbar's date and price range button
    toolbarAnnotationsDatePriceRange: 'Date and Price',
    // Text for the annotation toolbar's quick date and price range button
    toolbarAnnotationsQuickDatePriceRange: 'Measure',
    // Text for the range toolbar's 1 month button
    toolbarRange1Month: '1M',
    // Text for the range toolbar's 3 month button
    toolbarRange3Months: '3M',
    // Text for the range toolbar's 6 month button
    toolbarRange6Months: '6M',
    // Text for the range toolbar's year to date button
    toolbarRangeYearToDate: 'YTD',
    // Text for the range toolbar's 1 year button
    toolbarRange1Year: '1Y',
    // Text for the range toolbar's full range button
    toolbarRangeAll: 'All',
    // Text for the range toolbar's dropdown default
    toolbarRangeSelectRange: 'Select range',
    // Aria label for the range toolbar's dropdown default
    toolbarRangeSelectRangeAria: 'Select range',
    // Text for the zoom toolbar's zoom out button
    toolbarZoomZoomOut: 'Zoom out',
    // Text for the zoom toolbar's zoom in button
    toolbarZoomZoomIn: 'Zoom in',
    // Text for the zoom toolbar's pan left button
    toolbarZoomPanLeft: 'Pan left',
    // Text for the zoom toolbar's pan right button
    toolbarZoomPanRight: 'Pan right',
    // Text for the zoom toolbar's pan to the start button
    toolbarZoomPanStart: 'Pan to the start',
    // Text for the zoom toolbar's pan to the end button
    toolbarZoomPanEnd: 'Pan to the end',
    // Text for the zoom toolbar's pan reset button
    toolbarZoomReset: 'Reset the zoom',
    // Text for the annotations cancel button, on the color picker and settings dialog, which discards the changes made since opening
    annotationsCancel: 'Cancel',
    // Text for the annotations apply button, on the color picker and settings dialog, which keeps the changes made since opening
    annotationsApply: 'Apply',
    // Text for the context menu's download button
    contextMenuDownload: 'Download',
    // Text for the context menu's toggle series visibility button
    contextMenuToggleSeriesVisibility: 'Toggle Visibility',
    // Text for the context menu's toggle other series visibility button
    contextMenuToggleOtherSeries: 'Toggle Other Series',
    // Text for the context menu's zoom to point button
    contextMenuZoomToCursor: 'Zoom to here',
    // Text for the context menu's pan to point button
    contextMenuPanToCursor: 'Pan to here',
    // Text for the context menu's reset zoom button
    contextMenuResetZoom: 'Reset zoom',
    // Text for the annotation dialog's header channel tab label
    dialogHeaderChannel: 'Channel',
    // Text for the annotation dialog's header line tab label
    dialogHeaderLine: 'Line',
    // Text for the annotation dialog's header fibonacci retracement line tab label
    dialogHeaderFibonacciRange: 'Fib Retracement',
    // Text for the annotation dialog's header date range tab label
    dialogHeaderDateRange: 'Date Range',
    // Text for the annotation dialog's header price range tab label
    dialogHeaderPriceRange: 'Price Range',
    // Text for the annotation dialog's header date and price range tab label
    dialogHeaderDatePriceRange: 'Date and Price',
    // Text for the annotation dialog's header text tab label
    dialogHeaderText: 'Text',
    // Text for the annotation dialog's header coordinates tab label
    dialogHeaderCoordinates: 'Coordinates',
    // Text for the annotation dialog's header style tab label, which holds the colours of a text or arrow marker annotation
    dialogHeaderStyle: 'Style',
    // Label and alt text for the annotation dialog's x coordinate input of an annotation anchored at a single point, e.g. a text or arrow marker annotation
    dialogInputCoordinatesPointX: 'X',
    // Label and alt text for the annotation dialog's y coordinate input of an annotation anchored at a single point, e.g. a text or arrow marker annotation
    dialogInputCoordinatesPointY: 'Y',
    // Label and alt text for the annotation dialog's input for the position of the x coordinate of an annotation anchored at a single point within its category, time band or bar, as a percentage, e.g. 'Offset: X (%)'
    dialogInputCoordinatesPointOffsetX: 'Offset: X (%)',
    // Label and alt text for the annotation dialog's input for the position of the y coordinate of an annotation anchored at a single point within its category, time band or bar, as a percentage, e.g. 'Offset: Y (%)'
    dialogInputCoordinatesPointOffsetY: 'Offset: Y (%)',
    // Text for the annotation dialog's single value coordinate label, used by horizontal and vertical lines
    dialogInputCoordinatesValue: 'Value',
    // Text for the annotation dialog's channel height label
    dialogInputCoordinatesHeight: 'Height',
    // Text for the annotation dialog's disjoint channel start height label
    dialogInputCoordinatesStartHeight: 'Start height',
    // Text for the annotation dialog's disjoint channel end height label
    dialogInputCoordinatesEndHeight: 'End height',
    // Label and alt text for the annotation dialog's start point x coordinate input, e.g. 'Start: X'
    dialogInputCoordinatesStartX: 'Start: X',
    // Label and alt text for the annotation dialog's start point y coordinate input, e.g. 'Start: Y'
    dialogInputCoordinatesStartY: 'Start: Y',
    // Label and alt text for the annotation dialog's end point x coordinate input, e.g. 'End: X'
    dialogInputCoordinatesEndX: 'End: X',
    // Label and alt text for the annotation dialog's end point y coordinate input, e.g. 'End: Y'
    dialogInputCoordinatesEndY: 'End: Y',
    // Label and alt text for the annotation dialog's trend based fibonacci retracement end point x coordinate input, e.g. 'Retracement: X'
    dialogInputCoordinatesEndRetracementX: 'Retracement: X',
    // Label and alt text for the annotation dialog's trend based fibonacci retracement end point y coordinate input, e.g. 'Retracement: Y'
    dialogInputCoordinatesEndRetracementY: 'Retracement: Y',
    // Alt text for the annotation dialog's single value x coordinate input, e.g. 'Value: X'
    dialogInputCoordinatesValueX: 'Value: X',
    // Alt text for the annotation dialog's single value y coordinate input, e.g. 'Value: Y'
    dialogInputCoordinatesValueY: 'Value: Y',
    // Label and alt text for the annotation dialog's input for the position of the start point x coordinate within its category, time band or bar, as a percentage, e.g. 'Start: X offset %'
    dialogInputCoordinatesStartOffsetX: 'Start: X offset %',
    // Label and alt text for the annotation dialog's input for the position of the start point y coordinate within its category, time band or bar, as a percentage, e.g. 'Start: Y offset %'
    dialogInputCoordinatesStartOffsetY: 'Start: Y offset %',
    // Label and alt text for the annotation dialog's input for the position of the end point x coordinate within its category, time band or bar, as a percentage, e.g. 'End: X offset %'
    dialogInputCoordinatesEndOffsetX: 'End: X offset %',
    // Label and alt text for the annotation dialog's input for the position of the end point y coordinate within its category, time band or bar, as a percentage, e.g. 'End: Y offset %'
    dialogInputCoordinatesEndOffsetY: 'End: Y offset %',
    // Label and alt text for the annotation dialog's input for the position of the trend based fibonacci retracement end point x coordinate within its category, time band or bar, as a percentage, e.g. 'Retracement: X offset %'
    dialogInputCoordinatesEndRetracementOffsetX: 'Retracement: X offset %',
    // Label and alt text for the annotation dialog's input for the position of the trend based fibonacci retracement end point y coordinate within its category, time band or bar, as a percentage, e.g. 'Retracement: Y offset %'
    dialogInputCoordinatesEndRetracementOffsetY: 'Retracement: Y offset %',
    // Label and alt text for the annotation dialog's input for the position of the single value x coordinate within its category, time band or bar, as a percentage, e.g. 'Value: X offset %'
    dialogInputCoordinatesValueOffsetX: 'Value: X offset %',
    // Label and alt text for the annotation dialog's input for the position of the single value y coordinate within its category, time band or bar, as a percentage, e.g. 'Value: Y offset %'
    dialogInputCoordinatesValueOffsetY: 'Value: Y offset %',
    // Alt text for the annotation dialog's channel height input, e.g. 'Height: Y'
    dialogInputCoordinatesHeightY: 'Height: Y',
    // Alt text for the annotation dialog's disjoint channel start height input, e.g. 'Start height: Y'
    dialogInputCoordinatesStartHeightY: 'Start height: Y',
    // Alt text for the annotation dialog's disjoint channel end height input, e.g. 'End height: Y'
    dialogInputCoordinatesEndHeightY: 'End height: Y',
    // Label for the annotation dialog's input for the percentage part of a series area position
    dialogInputCoordinatesUnitPercent: '%',
    // Label for the annotation dialog's input for the pixels part of a series area position, as an abbreviation of pixels
    dialogInputCoordinatesUnitPixels: 'px',
    // Alt text for the annotation dialog's input for the percentage of the series area's width at which the x coordinate of an annotation anchored at a single point is positioned, e.g. 'Position: X (%)'
    dialogInputCoordinatesPointRatioX: 'Position: X (%)',
    // Alt text for the annotation dialog's input for the pixel offset from the series area position of the x coordinate of an annotation anchored at a single point, e.g. 'Position: X (px)'
    dialogInputCoordinatesPointPixelsX: 'Position: X (px)',
    // Alt text for the annotation dialog's input for the percentage of the series area's height at which the y coordinate of an annotation anchored at a single point is positioned, e.g. 'Position: Y (%)'
    dialogInputCoordinatesPointRatioY: 'Position: Y (%)',
    // Alt text for the annotation dialog's input for the pixel offset from the series area position of the y coordinate of an annotation anchored at a single point, e.g. 'Position: Y (px)'
    dialogInputCoordinatesPointPixelsY: 'Position: Y (px)',
    // Alt text for the annotation dialog's input for the percentage of the series area's width at which the x coordinate of the start point is positioned, e.g. 'Start: X position %'
    dialogInputCoordinatesStartRatioX: 'Start: X position %',
    // Alt text for the annotation dialog's input for the pixel offset from the series area position of the x coordinate of the start point, e.g. 'Start: X position px'
    dialogInputCoordinatesStartPixelsX: 'Start: X position px',
    // Alt text for the annotation dialog's input for the percentage of the series area's height at which the y coordinate of the start point is positioned, e.g. 'Start: Y position %'
    dialogInputCoordinatesStartRatioY: 'Start: Y position %',
    // Alt text for the annotation dialog's input for the pixel offset from the series area position of the y coordinate of the start point, e.g. 'Start: Y position px'
    dialogInputCoordinatesStartPixelsY: 'Start: Y position px',
    // Alt text for the annotation dialog's input for the percentage of the series area's width at which the x coordinate of the end point is positioned, e.g. 'End: X position %'
    dialogInputCoordinatesEndRatioX: 'End: X position %',
    // Alt text for the annotation dialog's input for the pixel offset from the series area position of the x coordinate of the end point, e.g. 'End: X position px'
    dialogInputCoordinatesEndPixelsX: 'End: X position px',
    // Alt text for the annotation dialog's input for the percentage of the series area's height at which the y coordinate of the end point is positioned, e.g. 'End: Y position %'
    dialogInputCoordinatesEndRatioY: 'End: Y position %',
    // Alt text for the annotation dialog's input for the pixel offset from the series area position of the y coordinate of the end point, e.g. 'End: Y position px'
    dialogInputCoordinatesEndPixelsY: 'End: Y position px',
    // Alt text for the annotation dialog's input for the percentage of the series area's width at which the x coordinate of the retracement end point is positioned, e.g. 'Retracement: X position %'
    dialogInputCoordinatesEndRetracementRatioX: 'Retracement: X position %',
    // Alt text for the annotation dialog's input for the pixel offset from the series area position of the x coordinate of the retracement end point, e.g. 'Retracement: X position px'
    dialogInputCoordinatesEndRetracementPixelsX: 'Retracement: X position px',
    // Alt text for the annotation dialog's input for the percentage of the series area's height at which the y coordinate of the retracement end point is positioned, e.g. 'Retracement: Y position %'
    dialogInputCoordinatesEndRetracementRatioY: 'Retracement: Y position %',
    // Alt text for the annotation dialog's input for the pixel offset from the series area position of the y coordinate of the retracement end point, e.g. 'Retracement: Y position px'
    dialogInputCoordinatesEndRetracementPixelsY: 'Retracement: Y position px',
    // Alt text for the annotation dialog's input for the percentage of the series area's width at which the x coordinate of the single value coordinate is positioned, e.g. 'Value: X position %'
    dialogInputCoordinatesValueRatioX: 'Value: X position %',
    // Alt text for the annotation dialog's input for the pixel offset from the series area position of the x coordinate of the single value coordinate, e.g. 'Value: X position px'
    dialogInputCoordinatesValuePixelsX: 'Value: X position px',
    // Alt text for the annotation dialog's input for the percentage of the series area's height at which the y coordinate of the single value coordinate is positioned, e.g. 'Value: Y position %'
    dialogInputCoordinatesValueRatioY: 'Value: Y position %',
    // Alt text for the annotation dialog's input for the pixel offset from the series area position of the y coordinate of the single value coordinate, e.g. 'Value: Y position px'
    dialogInputCoordinatesValuePixelsY: 'Value: Y position px',
    // Text for the annotation dialog's text alignment radio label
    dialogInputAlign: 'Align',
    // Text for the annotation dialog's color picker label
    dialogInputColorPicker: 'Color',
    // Text for the annotation dialog's color picker alt text
    dialogInputColorPickerAltText: 'Text Color',
    // Text for the annotation dialog's fill color picker label
    dialogInputFillColorPicker: 'Fill',
    // Text for the annotation dialog's fill color picker alt text
    dialogInputFillColorPickerAltText: 'Fill Color',
    // Text for the annotation dialog's extend channel start checkbox
    dialogInputExtendChannelStart: 'Extend channel start',
    // Text for the annotation dialog's extend channel end checkbox
    dialogInputExtendChannelEnd: 'Extend channel end',
    // Text for the annotation dialog's extend line start checkbox
    dialogInputExtendLineStart: 'Extend line start',
    // Text for the annotation dialog's extend line end checkbox
    dialogInputExtendLineEnd: 'Extend line end',
    // Text for the annotation dialog's extend above checkbox
    dialogInputExtendAbove: 'Extend above',
    // Text for the annotation dialog's extend below checkbox
    dialogInputExtendBelow: 'Extend below',
    // Text for the annotation dialog's extend left checkbox
    dialogInputExtendLeft: 'Extend left',
    // Text for the annotation dialog's extend right checkbox
    dialogInputExtendRight: 'Extend right',
    // Text for the annotation dialog's reverse checkbox
    dialogInputReverse: 'Reverse',
    // Text for the annotation dialog's show fill checkbox
    dialogInputShowFill: 'Show Fill',
    // Text for the annotation dialog's font size select box label
    dialogInputFontSize: 'Size',
    // Text for the annotation dialog's font size select box alt text
    dialogInputFontSizeAltText: 'Font Size',
    // Text for the annotation dialog's line style radio label
    dialogInputLineStyle: 'Dash',
    // Text for the annotation dialog's text position radio label
    dialogInputPosition: 'Position',
    // Text for the annotation dialog's stroke width label
    dialogInputStrokeWidth: 'Weight',
    // Text for the annotation dialog's stroke width label
    dialogInputStrokeWidthAltText: 'Line Weight',
    // Text for the annotation dialog's Fibonacci bands label
    dialogInputFibonacciBands: 'Bands',
    // Text for the annotation dialog's Fibonacci bands label
    dialogInputFibonacciBandsAltText: 'Fibonacci Bands',
    // Text for text area input placeholders
    inputTextareaPlaceholder: 'Add Text',
    // Text for the measurer statistics date range bars value
    measurerDateRangeBars: '${value}[number] bars',
    // Text for the measurer statistics price range value
    measurerPriceRangeValue: '${value}[number]',
    // Text for the measurer statistics price range percentage
    measurerPriceRangePercent: '${value}[percent]',
    // Text for the measurer statistics volume value
    measurerVolume: 'Vol ${value}',
    // Text for the Financial Chart status bar's hovered Volume Profile price range label
    statusBarVolumeProfilePrice: 'Price',
    // Text for the Financial Chart status bar's hovered Volume Profile up volume label
    statusBarVolumeProfileUp: 'Up',
    // Text for the Financial Chart status bar's hovered Volume Profile down volume label
    statusBarVolumeProfileDown: 'Down',
    // Text for the Financial Chart status bar's hovered Volume Profile total volume label
    statusBarVolumeProfileTotal: 'Total',
    // Status when multiple data are under the cursor, and the user can click to cycle through which one appears in the tooltip
    tooltipPaginationStatus: '${index}[number] of ${count}[number]',
};
