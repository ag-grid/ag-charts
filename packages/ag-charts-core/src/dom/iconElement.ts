import type { AgFontIcon, AgIcon, AgImageIcon } from 'ag-charts-types';

import { toCssFontFamily } from '../types/icons';
import { setAttribute } from './attributeUtil';
import { createElement } from './domElements';
import { getIconClassNames } from './domUtil';

/**
 * A decorative, `aria-hidden` icon: a built-in by name, or a user-supplied image or font character. A masked image or
 * a font character takes the surrounding text colour, like a built-in icon; an image with `mask: false` keeps its own.
 */
export function createIconElement(icon: AgIcon): HTMLSpanElement | HTMLImageElement {
    const elem = buildIconElement(icon);
    setAttribute(elem, 'aria-hidden', true);
    return elem;
}

function buildIconElement(icon: AgIcon): HTMLSpanElement | HTMLImageElement {
    if (typeof icon === 'string') return createElement('span', getIconClassNames(icon));
    if (icon.type === 'font') return createFontIconElement(icon);

    const src = imageIconSrc(icon);
    if (icon.mask === false) {
        const img = createElement('img', 'ag-charts-icon-image');
        img.src = src;
        img.alt = '';
        return img;
    }

    const span = createElement('span', 'ag-charts-icon');
    span.style.setProperty('--icon', cssUrl(src));
    return span;
}

function createFontIconElement({ content, family, weight, color }: AgFontIcon): HTMLSpanElement {
    const span = createElement('span', 'ag-charts-icon-font');
    span.textContent = content;
    if (family != null) span.style.fontFamily = toCssFontFamily(family);
    if (weight != null) span.style.fontWeight = String(weight);
    if (color != null) span.style.color = color;
    return span;
}

function imageIconSrc({ svg, url }: AgImageIcon): string {
    if (svg != null) return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    return url ?? '';
}

function cssUrl(src: string): string {
    const escaped = src.replaceAll(/["\\\n]/g, (c) => (c === '\n' ? '\\a ' : '\\' + c));
    return `url("${escaped}")`;
}
