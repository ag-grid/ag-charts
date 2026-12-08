export interface DataType {
    group: string;
    value: number;
}

export function getData(): DataType[] {
    return [
        { group: 'Qualify', value: 95 },
        { group: 'Develop', value: 90 },
        { group: 'Propose', value: 85 },
        { group: 'Close', value: 80 },
    ];
}
