import { createElement } from '../dom/domElements';
import { Widget } from './widget';

/** Text shown as code: inline within a sentence, or as a preformatted block. */
export class CodeWidget extends Widget<HTMLElement> {
    /**
     * An inline `<code>` run, such as an option name within a message.
     * @param classNames - Class names to add.
     */
    static inline(text: string, ...classNames: string[]): CodeWidget {
        return new CodeWidget(createElement('code'), text, classNames);
    }

    /**
     * A preformatted `<pre>` block, such as a multi-line snippet.
     * @param classNames - Class names to add.
     */
    static block(text: string, ...classNames: string[]): CodeWidget {
        return new CodeWidget(createElement('pre'), text, classNames);
    }

    private constructor(elem: HTMLElement, text: string, classNames: string[]) {
        super(elem);
        if (classNames.length > 0) this.addClass(...classNames);
        this.setTextContent(text);
    }

    protected override destructor() {
        // Nothing to destroy.
    }
}
