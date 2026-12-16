import { getDarkModeSnippet } from './getDarkModeSnippet';

type MutationFn = (options: { theme?: unknown }, preset?: string) => { theme?: unknown };

const createMutationFn = (darkMode: boolean): MutationFn => {
    const chartAPI: { optionsMutationFn?: MutationFn } = {};
    const document = { documentElement: { dataset: { darkMode: String(darkMode) } } };
    class MutationObserver {
        observe() {}
    }
    const snippet = getDarkModeSnippet({ chartAPI: 'chartAPI' });
    new Function('chartAPI', 'document', 'MutationObserver', snippet)(chartAPI, document, MutationObserver);
    return chartAPI.optionsMutationFn!;
};

describe('getDarkModeSnippet', () => {
    describe.each(['price-volume', 'volume-profile'])('financial preset %s', (preset) => {
        test.each([
            [undefined, 'ag-financial', 'ag-financial-dark'],
            ['ag-financial', 'ag-financial', 'ag-financial-dark'],
            ['ag-financial-dark', 'ag-financial', 'ag-financial-dark'],
            ['ag-opal-financial', 'ag-opal-financial', 'ag-opal-financial-dark'],
            ['ag-opal-financial-dark', 'ag-opal-financial', 'ag-opal-financial-dark'],
            ['ag-default', 'ag-financial', 'ag-financial-dark'],
            ['ag-opal', 'ag-financial', 'ag-financial-dark'],
        ])('theme %s resolves to %s, or %s in dark mode', (theme, light, dark) => {
            expect(createMutationFn(false)({ theme }, preset).theme).toBe(light);
            expect(createMutationFn(true)({ theme }, preset).theme).toBe(dark);
        });

        test('keeps the opal financial theme as a base theme', () => {
            const theme = { baseTheme: 'ag-opal-financial', params: { fontSize: 14 } };
            expect(createMutationFn(true)({ theme }, preset).theme).toEqual({
                ...theme,
                baseTheme: 'ag-opal-financial-dark',
            });
        });
    });

    test('a non-financial opal chart follows dark mode', () => {
        expect(createMutationFn(true)({ theme: 'ag-opal' }).theme).toBe('ag-opal-dark');
    });
});
