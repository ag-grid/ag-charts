import { createElement, createSvgElement } from '../dom/domElements';
import { AbstractButtonWidget } from './abstractButtonWidget';

// This class represents text that is sized by bounds rather than font size.
// Its main purpose to tell screenreaders about the bounds & content of text scene nodes.
export class BoundedTextWidget extends AbstractButtonWidget<HTMLDivElement> {
    private readonly svgElement: SVGElement;
    private readonly textElement: SVGTextElement;

    set textContent(text: string | null) {
        this.textElement.textContent = text;

        // Set the viewBox of the SVG to match the bounding box of the text
        // Note: our SVG mocks do not implement getBBox(), so ignore bounds in tests.
        const bboxCalculator: { getBBox?: () => DOMRect } = this.textElement;
        const bbox = bboxCalculator.getBBox?.();
        if (bbox) {
            this.svgElement.setAttribute('viewBox', `${bbox.x} ${bbox.y} ${bbox.width} ${bbox.height}`);
        }
    }

    get textContent() {
        return this.textElement.textContent;
    }

    constructor() {
        super(createElement('div'));
        this.textElement = createSvgElement('text');
        this.textElement.role = 'presentation';

        this.svgElement = createSvgElement('svg');
        this.svgElement.appendChild(this.textElement);
        // The text is set in the SVG's own font, so only a non-uniform stretch makes it cover the bounds.
        this.svgElement.setAttribute('preserveAspectRatio', 'none');
        this.svgElement.style.width = '100%';
        this.svgElement.style.height = '100%';
        this.svgElement.style.opacity = '0';
        this.svgElement.role = 'presentation';

        this.elem.appendChild(this.svgElement);
        this.elem.role = 'presentation';
    }

    protected override destructor() {
        // Nothing to destroy.
    }
}
