import { getDocument } from '../dom/globalsProxy';
import { AbstractButtonWidget } from './abstractButtonWidget';

export class ButtonWidget extends AbstractButtonWidget<HTMLButtonElement> {
    /**
     * @param ownerDocument - The document to create the element in. Pass the container's `ownerDocument` when the
     * chart may live in another window, such as a popup.
     */
    constructor(ownerDocument: Document = getDocument()) {
        super(ownerDocument.createElement('button'));
        // A `<button>` defaults to `submit`, which would submit a `<form>` that contains the chart.
        this.elem.type = 'button';
    }
}
