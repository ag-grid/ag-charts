import type { DragInterpreter } from '../dom/dragInterpreter';
import { FocusIndicator } from '../dom/focusIndicator';
import { FocusSwapChain } from '../dom/focusSwapChain';
import { Widget } from './widget';

/**
 * The series area. Owns its focus machinery, the FocusSwapChain that carries keyboard focus and screen-reader
 * announcements and the FocusIndicator drawn over the focused item, and the DragInterpreter for pointer gestures on it.
 */
export class SeriesAreaWidget extends Widget {
    private focusParts?: { readonly swapChain: FocusSwapChain; readonly indicator?: FocusIndicator };
    dragInterpreter?: DragInterpreter;

    /**
     * Builds the focus machinery inside the series area. Call once, before reading `swapChain`.
     * @param withIndicator - Whether to draw a focus indicator: minimal DOM mode has no room for one.
     */
    initFocus(initialLabel: string, focusVisibleOverride: boolean | undefined, withIndicator: boolean) {
        const swapChain = new FocusSwapChain(this.elem, 'img', initialLabel);
        let indicator: FocusIndicator | undefined;
        if (withIndicator) {
            indicator = new FocusIndicator(swapChain);
            indicator.overrideFocusVisible(focusVisibleOverride);
        }
        this.focusParts = { swapChain, indicator };
    }

    get swapChain(): FocusSwapChain {
        if (this.focusParts == null) throw new Error('AG Charts - the series area focus is not initialised');
        return this.focusParts.swapChain;
    }

    get focusIndicator(): FocusIndicator | undefined {
        return this.focusParts?.indicator;
    }

    protected override destructor() {
        this.dragInterpreter?.destroy();
        this.focusParts?.swapChain.destroy();
    }
}
