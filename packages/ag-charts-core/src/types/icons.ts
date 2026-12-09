import type { AgIconName, FontWeight } from 'ag-charts-types';

/** A user-supplied image icon, named to match AG Grid's `iconOverrides`. */
export interface ImageIcon {
    type: 'image';
    svg?: string;
    url?: string;
    /** Draws the image as a single-colour shape in the surrounding text colour. Default: `true`. */
    mask?: boolean;
}

/** A character, ligature or emoji drawn as text, named to match AG Grid's font `iconOverrides`. */
export interface FontIcon {
    type: 'font';
    content: string;
    family?: string;
    weight?: FontWeight;
    /** Fixes the colour; by default the icon takes the surrounding text colour, like a built-in icon. */
    color?: string;
}

export type CustomIcon = ImageIcon | FontIcon;
export type IconSource = AgIconName | CustomIcon;

export function isCustomIcon(icon: IconSource | undefined): icon is CustomIcon {
    return typeof icon === 'object';
}

/** A string that is equal for two icons exactly when they draw the same. */
export function getIconKey(icon: IconSource | undefined): string {
    if (!isCustomIcon(icon)) return icon ?? '';
    if (icon.type === 'font') {
        return `font:${icon.content}:${icon.family ?? ''}:${icon.weight ?? ''}:${icon.color ?? ''}`;
    }
    return `${icon.type}:${icon.mask ?? true}:${icon.svg ?? ''}:${icon.url ?? ''}`;
}
