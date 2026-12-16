export interface SalesDatum {
    month: string;
    revenue: number;
}

export function getData(): SalesDatum[] {
    return [
        { month: 'Jan', revenue: 32 },
        { month: 'Feb', revenue: 45 },
        { month: 'Mar', revenue: 38 },
        { month: 'Apr', revenue: 50 },
        { month: 'May', revenue: 65 },
        { month: 'Jun', revenue: 80 },
        { month: 'Jul', revenue: 78 },
        { month: 'Aug', revenue: 72 },
        { month: 'Sep', revenue: 85 },
        { month: 'Oct', revenue: 95 },
        { month: 'Nov', revenue: 90 },
        { month: 'Dec', revenue: 105 },
    ];
}
