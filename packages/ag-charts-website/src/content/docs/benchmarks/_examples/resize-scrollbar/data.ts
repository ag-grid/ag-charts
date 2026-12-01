export function getData() {
    const data = [];
    const start = Date.UTC(2024, 0, 1);
    const day = 24 * 60 * 60 * 1000;
    let revenue = 500;
    let cost = 300;
    for (let i = 0; i < 365; i++) {
        revenue += Math.sin(i / 7) * 20 + ((i * 37) % 11) - 5;
        cost += Math.cos(i / 9) * 12 + ((i * 53) % 7) - 3;
        data.push({ date: new Date(start + i * day), revenue, cost });
    }
    return data;
}
