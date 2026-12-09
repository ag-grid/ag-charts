import type { FontIcon, IconSource, ImageIcon } from '../types/icons';
import { setAttribute } from './attributeUtil';
import { createElement } from './domElements';
import { getIconClassNames } from './domUtil';

/**
 * A built-in icon by name, or a user-supplied image or font character. A masked image or a font character takes the
 * surrounding text colour, like a built-in icon; an image with `mask: false` keeps its own colours.
 */
export function createIconElement(icon: IconSource): HTMLSpanElement | HTMLImageElement {
    if (typeof icon === 'string') return createElement('span', getIconClassNames(icon));
    if (icon.type === 'font') return createFontIconElement(icon);

    const src = imageIconSrc(icon);
    if (icon.mask === false) {
        const img = createElement('img', 'ag-charts-icon-image');
        img.src = src;
        return img;
    }

    const span = createElement('span', 'ag-charts-icon');
    span.style.setProperty('--icon', cssUrl(src));
    return span;
}

function createFontIconElement({ content, family, weight, color }: FontIcon): HTMLSpanElement {
    const span = createElement('span', 'ag-charts-icon-font');
    span.textContent = content;
    setAttribute(span, 'aria-hidden', true);
    if (family != null) span.style.fontFamily = family;
    if (weight != null) span.style.fontWeight = String(weight);
    if (color != null) span.style.color = color;
    return span;
}

function imageIconSrc({ svg, url }: ImageIcon): string {
    if (svg != null) return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    return url ?? '';
}

function cssUrl(src: string): string {
    const escaped = src.replaceAll(/["\\\n]/g, (c) => (c === '\n' ? '\\a ' : '\\' + c));
    return `url("${escaped}")`;
}
