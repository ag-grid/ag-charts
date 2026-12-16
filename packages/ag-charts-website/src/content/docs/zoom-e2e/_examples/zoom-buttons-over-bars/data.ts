export function getData() {
    // Every bar reaches the top of the series area, so the zoom buttons sit over them.
    return Array.from({ length: 24 }, (_, i) => ({ period: `P${i + 1}`, value: 92 + (i % 5) }));
}
