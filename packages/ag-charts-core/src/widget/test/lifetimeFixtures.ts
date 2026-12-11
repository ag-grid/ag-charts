import type { Widget } from '../widget';

/**
 * Listens for clicks on `widget` and returns a probe that clicks its element and reports whether the listener ran.
 * `destroy()` removes a widget's listeners, so the probe tells a live widget from a destroyed one.
 */
export function listenForClicks(widget: Widget): () => boolean {
    let heard = false;
    widget.addListener('click', () => {
        heard = true;
    });
    return () => {
        heard = false;
        widget.getElement().click();
        return heard;
    };
}
