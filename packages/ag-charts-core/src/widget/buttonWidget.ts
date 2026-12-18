import { createElement } from '../dom/domElements';
import { AbstractButtonWidget } from './abstractButtonWidget';

export class ButtonWidget extends AbstractButtonWidget<HTMLButtonElement> {
    constructor() {
        super(createElement('button'));
        // A `<button>` defaults to `submit`, which would submit a `<form>` that contains the chart.
        this.elem.type = 'button';
    }
}
