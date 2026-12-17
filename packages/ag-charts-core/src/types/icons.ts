import type { AgFontIcon, AgIcon, AgImageIcon, FontFamilyFull } from 'ag-charts-types';

export function isCustomIcon(icon: AgIcon | undefined): icon is AgImageIcon | AgFontIcon {
    return typeof icon === 'object';
}

/** A string that is equal for two icons exactly when they draw the same. */
export function getIconKey(icon: AgIcon | undefined): string {
    if (!isCustomIcon(icon)) return icon ?? '';
    if (icon.type === 'font') {
        return `font:${icon.content}:${toCssFontFamily(icon.family)}:${icon.weight ?? ''}:${icon.color ?? ''}`;
    }
    return `${icon.type}:${icon.mask ?? true}:${icon.svg ?? ''}:${icon.url ?? ''}`;
}

export function toCssFontFamily(family: FontFamilyFull | undefined): string {
    if (family == null) return '';
    const names = Array.isArray(family) ? family : [family];
    return names.map((name) => (typeof name === 'string' ? name : name.googleFont)).join(', ');
}
