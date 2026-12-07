export interface DataType {
    group: string;
    value: number;
}

export function getData(): DataType[] {
    return [
        { group: 'Qualify', value: 95 },
        { group: 'Develop', value: 65 },
        { group: 'Propose', value: 60 },
        { group: 'Close', value: 90 },
    ];
}
