import { Widget } from './widget';

/**
 * Wraps a container element that is already in place in the chart's DOM, with child widgets whose elements are already
 * inside it. Constructing it writes nothing to the DOM.
 */
export class HostContainerWidget extends Widget {
    constructor(elem: HTMLElement, children: readonly Widget[] = []) {
        super(elem);
        for (const child of children) {
            this.adoptChild(child);
        }
    }

    protected override destructor() {
        // Nothing to destroy.
    }
}
