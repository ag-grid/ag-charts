import { getAttribute, setAttribute } from '../dom/attributeUtil';
import type { BaseAttributeTypeMap } from '../dom/attributeUtil';
import { createElement } from '../dom/domElements';
import { isDirectionRtl } from '../dom/domUtil';
import { getPrevNextKeys, hasNoModifiers } from '../dom/keynavUtil';
import type { ButtonWidget } from './buttonWidget';
import type { MenuItemWidget } from './menuItemWidget';
import type { NativeWidget } from './nativeWidget';
import type { RovingDirection } from './rovingDirection';
import type { SliderWidget } from './sliderWidget';
import { Widget } from './widget';
import type { FocusWidgetEvent, KeyboardWidgetEvent } from './widgetEvents';

type RovingChildWidgets = SliderWidget | ButtonWidget | MenuItemWidget | NativeWidget;
type RovingKeys = { readonly nextKey: string; readonly prevKey: string };

export abstract class RovingTabContainerWidget<TChildWidget extends RovingChildWidgets> extends Widget<
    HTMLDivElement,
    TChildWidget
> {
    private focusedChildIndex = 0;
    private rovingTabIndex: 0 | -1 = 0;

    /** Swap ArrowLeft and ArrowRight in RTL. Disable for children whose visual order does not mirror in RTL. */
    public mirrorHorizontalKeysInRtl = true;

    public get orientation(): RovingDirection {
        return getAttribute(this.elem, 'aria-orientation') ?? 'both';
    }
    public set orientation(orientation: RovingDirection) {
        setAttribute(this.elem, 'aria-orientation', orientation === 'both' ? undefined : orientation);
    }

    constructor(initialOrientation: RovingDirection, role: 'toolbar' | 'list' | 'menu' | 'tablist' | 'radiogroup') {
        super(createElement('div'));
        setAttribute(this.elem, 'role', role);
        this.orientation = initialOrientation;
    }

    override focus() {
        this.children[this.focusedChildIndex]?.focus();
    }

    public clear() {
        this.focusedChildIndex = 0;
        while (this.children.length > 0) {
            this.removeChildWidget(this.children[0]);
        }
        this.elem.textContent = '';
    }

    public resize(newLength: number, allocator: () => TChildWidget): void {
        if (newLength === 0) {
            return this.clear();
        }
        while (this.children.length > newLength) {
            this.removeChildWidget(this.children.at(-1)!);
        }
        while (this.children.length < newLength) {
            this.addChild(allocator());
        }
    }

    public setRovingTabIndex(tabIndex: BaseAttributeTypeMap['tabindex'] | undefined) {
        if (tabIndex !== undefined) {
            this.rovingTabIndex = tabIndex;
            this.children[this.focusedChildIndex]?.setTabIndex(tabIndex);
        }
    }

    private addChildListeners(child: RovingChildWidgets): void {
        child.addListener('focus', this.onChildFocus);
        child.addListener('keydown', this.onChildKeyDown);
    }

    private removeChildListeners(child: RovingChildWidgets): void {
        child.removeListener('focus', this.onChildFocus);
        child.removeListener('keydown', this.onChildKeyDown);
    }

    protected override onChildAdded(child: RovingChildWidgets): void {
        this.addChildListeners(child);
        child.setTabIndex(this.children.length === 1 ? this.rovingTabIndex : -1);
    }

    protected override onChildRemoved(removedChild: RovingChildWidgets): void {
        this.removeChildListeners(removedChild);

        // Repair `this.focusedChildIndex` and `this.children[].index`
        const { focusedChildIndex, children } = this;
        const removedFocusedChild = focusedChildIndex === removedChild.index;
        for (let i = 0; i < children.length; i++) {
            const child = children[i];
            if (child.index === focusedChildIndex) {
                this.focusedChildIndex = i;
            }
            child.index = i;
        }
        // Repair `this.children[this.focusedChildIndex].tabIndex`
        if (removedFocusedChild) {
            // Fall back to `focusChildIndex - 1` (if the child at the end of the array is removed)
            const newFocusChild = (children[focusedChildIndex] ?? children[focusedChildIndex - 1]) as
                RovingChildWidgets | undefined;
            if (newFocusChild == null) {
                this.focusedChildIndex = 0; // this happens when this.children ends up empty
            } else {
                this.focusedChildIndex = newFocusChild.index;
                newFocusChild.setTabIndex(this.rovingTabIndex);
            }
        }
    }

    private readonly onChildFocus = (_event: FocusWidgetEvent, child: RovingChildWidgets): void => {
        const oldFocus = this.children[this.focusedChildIndex];
        this.focusedChildIndex = child.index;
        oldFocus?.setTabIndex(-1);
        child.setTabIndex(this.rovingTabIndex);
    };

    private readonly onChildKeyDown = (event: KeyboardWidgetEvent, child: RovingChildWidgets): void => {
        const rovingOrientation = this.orientation;
        const isRtl = this.mirrorHorizontalKeysInRtl && isDirectionRtl(this.elem);
        let primaryKeys: RovingKeys;
        let secondaryKeys: RovingKeys | undefined;
        if (rovingOrientation === 'both') {
            primaryKeys = getPrevNextKeys('horizontal', isRtl);
            secondaryKeys = getPrevNextKeys('vertical');
        } else {
            primaryKeys = getPrevNextKeys(rovingOrientation, isRtl);
            secondaryKeys = undefined;
        }

        let targetIndex = -1;
        if (hasNoModifiers(event.sourceEvent)) {
            const key = event.sourceEvent.key;
            if (key === primaryKeys.nextKey || key === secondaryKeys?.nextKey) {
                targetIndex = child.index + 1;
            } else if (key === primaryKeys.prevKey || key === secondaryKeys?.prevKey) {
                targetIndex = child.index - 1;
            }
        }
        this.children[targetIndex]?.focus();
    };
}
