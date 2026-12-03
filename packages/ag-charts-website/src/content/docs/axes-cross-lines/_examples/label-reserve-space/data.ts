export function getData() {
    const revenue = [
        182, 175, 198, 204, 221, 246, 268, 259, 231, 214, 237, 281, 226, 219, 241, 248, 263, 287, 305, 298, 272, 256,
        279, 318,
    ];
    return revenue.map((value, index) => ({ month: new Date(2024, index, 1), revenue: value }));
}
