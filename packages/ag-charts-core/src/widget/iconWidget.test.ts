import { describe, expect, it } from 'vitest';

import { IconWidget } from './iconWidget';

describe('IconWidget', () => {
    it('fromName creates an aria-hidden span with the icon classes first', () => {
        const icon = IconWidget.fromName('drag-handle', 'ag-charts-toolbar__icon');
        const elem = icon.getElement();
        expect(elem.tagName).toBe('SPAN');
        expect(elem.className).toBe('ag-charts-icon ag-charts-icon-drag-handle ag-charts-toolbar__icon');
        expect(elem.getAttribute('aria-hidden')).toBe('true');
    });

    it('fromUrl creates an aria-hidden img', () => {
        const icon = IconWidget.fromUrl('https://example.com/icon.png');
        const elem = icon.getElement();
        expect(elem).toBeInstanceOf(HTMLImageElement);
        expect(elem).toHaveProperty('src', 'https://example.com/icon.png');
        expect(elem.className).toBe('');
        expect(elem.getAttribute('aria-hidden')).toBe('true');
    });

    it.each([
        {
            name: 'svg source as a data URL',
            icon: { type: 'image', svg: '<svg fill="red"/>' } as const,
            expected: 'url("data:image/svg+xml;charset=utf-8,%3Csvg%20fill%3D%22red%22%2F%3E")',
        },
        {
            name: 'a url with CSS string escapes',
            icon: { type: 'image', url: 'icon"a\\b.svg' } as const,
            expected: 'url("icon\\"a\\\\b.svg")',
        },
    ])('fromIcon masks $name with the icon class', ({ icon, expected }) => {
        const elem = IconWidget.fromIcon(icon, 'extra').getElement();
        expect(elem.tagName).toBe('SPAN');
        expect(elem.className).toBe('ag-charts-icon extra');
        expect(elem.style.getPropertyValue('--icon')).toBe(expected);
    });

    it('fromIcon with mask false shows the image as supplied', () => {
        const elem = IconWidget.fromIcon({
            type: 'image',
            url: 'https://example.com/icon.png',
            mask: false,
        }).getElement();
        expect(elem).toBeInstanceOf(HTMLImageElement);
        expect(elem).toHaveProperty('src', 'https://example.com/icon.png');
        expect(elem.className).toBe('ag-charts-icon-image');
    });

    it('fromIcon draws a font icon as text in the given font', () => {
        const elem = IconWidget.fromIcon({
            type: 'font',
            content: 'settings',
            family: 'Phosphor',
            weight: 700,
            color: 'red',
        }).getElement();
        expect(elem.tagName).toBe('SPAN');
        expect(elem.className).toBe('ag-charts-icon-font');
        expect(elem.textContent).toBe('settings');
        const { fontFamily, fontWeight, color } = elem.style;
        expect({ fontFamily, fontWeight, color }).toEqual({ fontFamily: 'Phosphor', fontWeight: '700', color: 'red' });
    });

    it('can be exposed to assistive technology', () => {
        const icon = IconWidget.fromName('chevron-right');
        icon.setAriaHidden(undefined);
        expect(icon.getElement().hasAttribute('aria-hidden')).toBe(false);
    });
});
