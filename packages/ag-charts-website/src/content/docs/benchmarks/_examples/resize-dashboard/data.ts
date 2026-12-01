const PRODUCTS = [
    'Industrial Fasteners',
    'Precision Bearings',
    'Hydraulic Couplings',
    'Pneumatic Actuators',
    'Stainless Fittings',
    'Conveyor Components',
    'Electrical Enclosures',
    'Safety Equipment',
    'Welding Consumables',
    'Packaging Materials',
];

const REGIONS = ['Northern Europe', 'Southern Europe', 'North America', 'Latin America', 'Asia Pacific'];

/** Deterministic, so every run and every version draws the same labels. */
function seeded(seed: number) {
    let state = seed;
    return () => {
        state = (state * 16807) % 2147483647;
        return state / 2147483647;
    };
}

export function getProductData() {
    const random = seeded(1);
    return PRODUCTS.map((product) => ({
        product,
        revenue: Math.round(random() * 1000),
        units: Math.round(random() * 200),
    }));
}

export function getRegionData() {
    const random = seeded(2);
    return REGIONS.map((region) => ({
        region,
        revenue: Math.round(random() * 5000),
        units: Math.round(random() * 900),
    }));
}
