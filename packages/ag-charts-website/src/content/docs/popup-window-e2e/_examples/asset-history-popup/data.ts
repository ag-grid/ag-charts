export interface Holding {
    asset: string;
    value: number;
    startPrice: number;
    dailyVolatility: number;
}

export interface PricePoint {
    date: Date;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
}

export function getHoldings(): Holding[] {
    return [
        { asset: 'Bitcoin', value: 42000, startPrice: 42000, dailyVolatility: 0.035 },
        { asset: 'NVIDIA', value: 26000, startPrice: 480, dailyVolatility: 0.025 },
        { asset: 'Gold', value: 15000, startPrice: 2050, dailyVolatility: 0.008 },
        { asset: 'Bonds', value: 12000, startPrice: 98, dailyVolatility: 0.003 },
        { asset: 'Cash', value: 5000, startPrice: 1, dailyVolatility: 0.0002 },
    ];
}

/** A seeded random walk, so every asset gets a plausible but invented price history that is the same on every run. */
export function getPriceHistory(holding: Holding): PricePoint[] {
    let seed = holding.asset.length * 7919;
    const random = () => {
        seed = (seed * 16807) % 2147483647;
        return seed / 2147483647;
    };

    const history: PricePoint[] = [];
    let close = holding.startPrice;
    for (let day = 0; day < 250; day++) {
        const open = close;
        close = open * (1 + (random() - 0.48) * 2 * holding.dailyVolatility);
        history.push({
            date: new Date(2024, 0, 1 + day),
            open,
            high: Math.max(open, close) * (1 + random() * holding.dailyVolatility),
            low: Math.min(open, close) * (1 - random() * holding.dailyVolatility),
            close,
            volume: Math.round(1000 + random() * 9000),
        });
    }
    return history;
}
