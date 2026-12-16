import { describe, expect, it, vi } from 'vitest';

import { NativeWidget } from 'ag-charts-core';

import { ZoomToolbar } from './zoomToolbar';

interface ZoomToolbarInternals {
    applyButtonSize(buttonSize: number | undefined): void;
    detectionRange: number;
    cachedContainerHeight: number | undefined;
    container: NativeWidget<HTMLDivElement>;
    toolbar: {
        setButtonSize: (size?: number) => void;
        toggleClass: () => void;
        setTransitionDuration: () => void;
        setTranslate: () => void;
    };
    verticalSpacing: number;
    shown: boolean;
}

describe('ZoomToolbar button size', () => {
    function createZoomToolbar() {
        const toolbar = {
            setButtonSize: vi.fn(),
            toggleClass: vi.fn(),
            setTransitionDuration: vi.fn(),
            setTranslate: vi.fn(),
        };
        const zoomToolbar = Object.create(ZoomToolbar.prototype) as ZoomToolbarInternals;
        zoomToolbar.container = new NativeWidget(document.createElement('div'));
        zoomToolbar.toolbar = toolbar;
        zoomToolbar.verticalSpacing = 10;
        zoomToolbar.shown = false;
        return { zoomToolbar, toolbar, element: zoomToolbar.container.getElement() };
    }

    it('sets the modifier class and size property on the container when sized', () => {
        const { zoomToolbar, toolbar, element } = createZoomToolbar();

        zoomToolbar.applyButtonSize(36);

        expect(element.classList.contains('ag-charts-zoom-buttons--sized')).toBe(true);
        expect(element.style.getPropertyValue('--toolbar-button-size')).toBe('36px');
        expect(toolbar.setButtonSize).toHaveBeenCalledWith(36);
    });

    it('emits no class or property when unset', () => {
        const { zoomToolbar, toolbar, element } = createZoomToolbar();

        zoomToolbar.applyButtonSize(undefined);

        expect(element.classList.contains('ag-charts-zoom-buttons--sized')).toBe(false);
        expect(element.style.getPropertyValue('--toolbar-button-size')).toBe('');
        expect(toolbar.setButtonSize).not.toHaveBeenCalled();
    });

    it('removes the class and property when the size is cleared', () => {
        const { zoomToolbar, element } = createZoomToolbar();

        zoomToolbar.applyButtonSize(36);
        zoomToolbar.applyButtonSize(undefined);

        expect(element.classList.contains('ag-charts-zoom-buttons--sized')).toBe(false);
        expect(element.style.getPropertyValue('--toolbar-button-size')).toBe('');
    });

    it('resets the cached height when the size changes', () => {
        const { zoomToolbar } = createZoomToolbar();
        zoomToolbar.cachedContainerHeight = 44;

        zoomToolbar.applyButtonSize(36);

        expect(zoomToolbar.cachedContainerHeight).toBeUndefined();
    });

    it('keeps the cached height when the size is unchanged', () => {
        const { zoomToolbar } = createZoomToolbar();
        zoomToolbar.applyButtonSize(36);
        zoomToolbar.cachedContainerHeight = 56;

        zoomToolbar.applyButtonSize(36);

        expect(zoomToolbar.cachedContainerHeight).toBe(56);
    });

    it('derives the detection range from the size', () => {
        const { zoomToolbar } = createZoomToolbar();
        expect(zoomToolbar.detectionRange).toBe(38);

        zoomToolbar.applyButtonSize(20);
        expect(zoomToolbar.detectionRange).toBe(38);

        zoomToolbar.applyButtonSize(48);
        expect(zoomToolbar.detectionRange).toBe(62);
    });
});
