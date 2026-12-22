// Bundle tree-shake test scenarios.
// Each scenario defines either an import pattern (re-exported symbols) or a `register` list (a chart
// entry point registering those modules), and a gzip size limit (bytes).
// `excludes` names classes whose static `className` must not appear in the bundle, for imports too small for
// the limit to catch. Name each one in the full bundle's `includes` too, so a rename can't disable the check.
// Limits are established via `run.sh -u` and should not be edited manually.

export const scenarios = [
    // === ag-charts-community: minimal charts ===
    {
        name: 'community/chart/floor',
        package: 'ag-charts-community',
        register: [],
        limit: 305_000,
    },
    {
        name: 'community/chart/sparkline',
        package: 'ag-charts-community',
        register: ['SparklinePresetModule', 'LineSeriesModule', 'CategoryAxisModule', 'NumberAxisModule'],
        limit: 406_000,
    },
    {
        name: 'community/chart/line',
        package: 'ag-charts-community',
        register: ['LineSeriesModule', 'CategoryAxisModule', 'NumberAxisModule'],
        limit: 404_000,
    },
    {
        name: 'community/chart/bar',
        package: 'ag-charts-community',
        register: ['BarSeriesModule', 'CategoryAxisModule', 'NumberAxisModule'],
        excludes: ['GroupedCategoryAxis'],
        limit: 407_000,
    },
    {
        name: 'community/chart/pie',
        package: 'ag-charts-community',
        register: ['PieSeriesModule'],
        limit: 357_000,
    },

    // === ag-charts-community ===
    {
        name: 'community/full',
        package: 'ag-charts-community',
        import: '*',
        includes: ['GroupedCategoryAxis'],
        limit: 532_000,
    },
    {
        name: 'community/CartesianChartModule',
        package: 'ag-charts-community',
        import: '{ CartesianChartModule }',
        limit: 119_000,
    },
    {
        name: 'community/PolarChartModule',
        package: 'ag-charts-community',
        import: '{ PolarChartModule }',
        limit: 100_000,
    },

    // === ag-charts-enterprise: minimal charts ===
    {
        name: 'enterprise/chart/floor',
        package: 'ag-charts-enterprise',
        register: [],
        limit: 419_000,
    },

    // === ag-charts-enterprise ===
    {
        name: 'enterprise/full',
        package: 'ag-charts-enterprise',
        import: '*',
        limit: 904_000,
    },
    {
        name: 'enterprise/AllEnterpriseModule',
        package: 'ag-charts-enterprise',
        import: '{ AllEnterpriseModule }',
        limit: 809_000,
    },
    {
        name: 'enterprise/BoxPlotSeriesModule',
        package: 'ag-charts-enterprise',
        import: '{ BoxPlotSeriesModule }',
        limit: 348_000,
    },
    {
        name: 'enterprise/MixedA',
        package: 'ag-charts-enterprise',
        import: '{ BoxPlotSeriesModule, NavigatorModule }',
        excludes: ['GroupedCategoryAxis'],
        limit: 356_000,
    },
    {
        name: 'enterprise/MixedB',
        package: 'ag-charts-enterprise',
        import: '{ AngleNumberAxisModule, RadialBarSeriesModule, StatusBarModule }',
        limit: 352_000,
    },
    {
        name: 'enterprise/MixedC',
        package: 'ag-charts-enterprise',
        import: '{ FunnelSeriesModule, MapLineSeriesModule, CrosshairModule, GradientLegendModule }',
        limit: 367_000,
    },
    {
        name: 'enterprise/MixedD',
        package: 'ag-charts-enterprise',
        import: '{ HeatmapSeriesModule, LinearGaugeModule, DataSourceModule, ContextMenuModule, AnimationModule }',
        limit: 376_000,
    },
    {
        name: 'enterprise/MixedE',
        package: 'ag-charts-enterprise',
        import: '{ RadarLineSeriesModule, MapMarkerSeriesModule, RangeAreaSeriesModule, BandHighlightModule, SyncModule, ZoomModule }',
        limit: 400_000,
    },
];
