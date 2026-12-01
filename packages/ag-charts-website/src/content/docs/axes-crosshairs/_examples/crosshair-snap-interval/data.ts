export function getData() {
    const prices = [101.42, 102.18, 101.63, 100.87, 99.94, 100.71, 101.86, 102.53];
    return prices.map((price, i) => ({
        date: new Date(2024, 4, 13, 9 + i, 0),
        price,
    }));
}
