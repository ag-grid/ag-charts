import { createElement } from '../dom/domElements';
import { AbstractButtonWidget } from './abstractButtonWidget';

export class ButtonWidget extends AbstractButtonWidget<HTMLButtonElement> {
    constructor() {
        super(createElement('button'));
    }

    /**
     * Sets the native button `type`. A `<button>` defaults to `submit`, so a chart inside the page's own `<form>`
     * would submit that form when the button is clicked; `'button'` prevents this.
     */
    setType(type: HTMLButtonElement['type']) {
        this.elem.type = type;
    }
}
