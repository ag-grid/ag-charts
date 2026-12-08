export function getData() {
    return [
        {
            quarter: "Q1'18",
            iphone: 140,
            mac: 16,
            ipad: 14,
            wearables: 12,
            services: 20,
            accessories: 8,
        },
        {
            quarter: "Q2'18",
            iphone: 124,
            mac: 20,
            ipad: 14,
            wearables: 12,
            services: 30,
            accessories: 9,
        },
        {
            quarter: "Q3'18",
            iphone: 112,
            mac: 20,
            ipad: 18,
            wearables: 14,
            services: 36,
            accessories: 11,
        },
        {
            quarter: "Q4'18",
            iphone: 118,
            mac: 24,
            ipad: 14,
            wearables: 14,
            services: 36,
            accessories: 10,
        },
    ];
}
const CATEGORIES = [
    { key: 'mac', name: 'Mac' },
    { key: 'ipad', name: 'iPad' },
    { key: 'wearables', name: 'Wearables' },
    { key: 'services', name: 'Services' },
] as const;

export function getTreemapData() {
    return CATEGORIES.map(({ key, name }) => ({
        label: name,
        children: getData().map((datum) => ({ label: datum.quarter, revenue: datum[key] })),
    }));
}

export function getHeatmapData() {
    return getData().flatMap((datum) =>
        CATEGORIES.map(({ key, name }) => ({ quarter: datum.quarter, category: name, revenue: datum[key] }))
    );
}

export function getDonutData() {
    return [
        { category: 'Mac', revenue: 24 },
        { category: 'iPad', revenue: 14 },
        { category: 'Wearables', revenue: 14 },
        { category: 'Services', revenue: 36 },
    ];
}
