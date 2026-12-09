import type { AgIconName } from 'ag-charts-types';

import { setAttribute } from '../dom/attributeUtil';
import { createElement } from '../dom/domElements';
import { getIconClassNames } from '../dom/domUtil';
import { createIconElement } from '../dom/iconElement';
import type { IconSource } from '../types/icons';
import { Widget } from './widget';

/**
 * A decorative icon. Icons are `aria-hidden` by default because the accessible name belongs on the control that
 * contains them (see `LabelIcon`); call `setAriaHidden(undefined)` to undo this.
 */
export class IconWidget extends Widget<HTMLSpanElement | HTMLImageElement> {
    /**
     * An icon from the AG Charts icon font, rendered as a `<span>` with the icon's class names.
     * @param classNames - Extra class names, added after the icon's own.
     */
    static fromName(icon: AgIconName, ...classNames: string[]): IconWidget {
        return new IconWidget(createElement('span', getIconClassNames(icon)), classNames);
    }

    /** A built-in icon by name, or a user-supplied image or font icon (see `createIconElement`). */
    static fromIcon(icon: IconSource, ...classNames: string[]): IconWidget {
        return new IconWidget(createIconElement(icon), classNames);
    }

    private constructor(elem: HTMLSpanElement | HTMLImageElement, classNames: string[]) {
        super(elem);
        if (classNames.length > 0) this.addClass(...classNames);
        setAttribute(elem, 'aria-hidden', true);
    }

    protected override destructor() {
        // Nothing to destroy.
    }
}
