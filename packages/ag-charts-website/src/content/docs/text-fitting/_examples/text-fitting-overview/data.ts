export interface DataType {
    category: string;
    sales: number;
    change: number;
}

export const data: DataType[] = [
    { category: 'Lighting', sales: 82, change: 12 },
    { category: 'Garden Furniture and Parasols', sales: 64, change: 31 },
    { category: 'Air Conditioning', sales: 95, change: -4 },
    { category: 'Bathroom Storage', sales: 9, change: 2 },
    { category: 'Kitchen Appliances', sales: 71, change: 8 },
    { category: 'Home Office Desks and Ergonomic Chairs', sales: 47, change: 15 },
    { category: 'Bedding and Linen', sales: 5, change: -11 },
    { category: 'Outdoor Cooking', sales: 38, change: 22 },
];
