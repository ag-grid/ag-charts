import { setAttribute } from '../dom/attributeUtil';
import { createElement } from '../dom/domElements';
import { Widget } from './widget';

/** A `role="separator"` divider between groups of items, such as the rows of a menu. */
export class SeparatorWidget extends Widget<HTMLDivElement> {
    constructor() {
        super(createElement('div'));
        setAttribute(this.elem, 'role', 'separator');
    }

    protected override destructor() {
        // Nothing to destroy.
    }
}
