export interface DataType {
    group: string;
    value: number;
}

export function getData(): DataType[] {
    return [
        { group: 'Qualify', value: 79 },
        { group: 'Develop', value: 82 },
        { group: 'Propose', value: 73 },
        { group: 'Close', value: 45 },
    ];
}
