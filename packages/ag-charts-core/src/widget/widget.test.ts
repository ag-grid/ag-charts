import { afterEach, describe, expect, it, vi } from 'vitest';

import { createElement } from '../dom/domElements';
import type { ElementID } from '../identity/idBranding';
import { CollapseMode } from './collapseMode';
import { MenuItemWidget } from './menuItemWidget';
import { MenuWidget } from './menuWidget';
import { NativeWidget } from './nativeWidget';
import type { WidgetEvent } from './widgetEvents';

function makeWidget() {
    return new NativeWidget(createElement('div'));
}

function makeEvent(target: EventTarget | null, currentTarget: EventTarget | null): Pick<WidgetEvent, 'sourceEvent'> {
    // A dispatched Event resets `currentTarget` to null once dispatch ends, so the pair is faked; only these two
    // fields are read.
    return { sourceEvent: { target, currentTarget } as Event };
}

describe('Widget', () => {
    afterEach(() => {
        document.body.replaceChildren();
    });

    describe('setData', () => {
        it('sets and removes a data attribute by its dataset key', () => {
            const widget = makeWidget();
            widget.setData('popoverId', 'line-color');
            expect(widget.getElement().getAttribute('data-popover-id')).toBe('line-color');
            widget.setData('popoverId', undefined);
            expect(widget.getElement().hasAttribute('data-popover-id')).toBe(false);
        });

        it('keeps an empty string value', () => {
            const widget = makeWidget();
            widget.setData('agCharts', '');
            expect(widget.getElement().getAttribute('data-ag-charts')).toBe('');
        });
    });

    describe('setAriaChecked, setAriaSelected and setAriaLabelledBy', () => {
        it('writes false as the string "false" and removes the attribute when undefined', () => {
            const widget = makeWidget();
            widget.setAriaChecked(false);
            widget.setAriaSelected(true);
            widget.setAriaLabelledBy('ag-charts-label' as ElementID);
            expect(widget.getElement().getAttribute('aria-checked')).toBe('false');
            expect(widget.getElement().getAttribute('aria-selected')).toBe('true');
            expect(widget.getElement().getAttribute('aria-labelledby')).toBe('ag-charts-label');

            widget.setAriaChecked(undefined);
            widget.setAriaSelected(undefined);
            widget.setAriaLabelledBy(undefined);
            expect(widget.getElement().hasAttribute('aria-checked')).toBe(false);
            expect(widget.getElement().hasAttribute('aria-selected')).toBe(false);
            expect(widget.getElement().hasAttribute('aria-labelledby')).toBe(false);
        });
    });

    describe('isEventTarget and isEventCurrentTarget', () => {
        it('distinguish the target from the current target of a bubbled event', () => {
            const parent = makeWidget();
            const child = makeWidget();
            parent.addChild(child);
            const bubbled = makeEvent(child.getElement(), parent.getElement());

            expect(parent.isEventTarget(bubbled)).toBe(false);
            expect(parent.isEventCurrentTarget(bubbled)).toBe(true);
            expect(child.isEventTarget(bubbled)).toBe(true);
            expect(child.isEventCurrentTarget(bubbled)).toBe(false);
        });

        it('match both for an event dispatched directly on the element', () => {
            const widget = makeWidget();
            const direct = makeEvent(widget.getElement(), widget.getElement());

            expect(widget.isEventTarget(direct)).toBe(true);
            expect(widget.isEventCurrentTarget(direct)).toBe(true);
        });

        it('match neither for an event without targets', () => {
            const widget = makeWidget();
            const detached = makeEvent(null, null);

            expect(widget.isEventTarget(detached)).toBe(false);
            expect(widget.isEventCurrentTarget(detached)).toBe(false);
        });
    });

    describe('contains', () => {
        it('reports DOM containment, including itself', () => {
            const parent = makeWidget();
            const child = makeWidget();
            const unrelated = makeWidget();
            parent.addChild(child);

            expect(parent.contains(parent)).toBe(true);
            expect(parent.contains(child)).toBe(true);
            expect(child.contains(parent)).toBe(false);
            expect(parent.contains(unrelated)).toBe(false);
        });
    });

    describe('getTextContent', () => {
        it('returns the text written by setTextContent', () => {
            const widget = makeWidget();
            expect(widget.getTextContent()).toBe('');
            widget.setTextContent('Series 1');
            expect(widget.getTextContent()).toBe('Series 1');
            widget.setTextContent(undefined);
            expect(widget.getTextContent()).toBe('');
        });
    });

    describe('write on change', () => {
        function observe(widget: NativeWidget) {
            const observer = new MutationObserver(() => {});
            observer.observe(widget.getElement(), {
                attributes: true,
                characterData: true,
                childList: true,
                subtree: true,
            });
            return () => {
                const records = observer.takeRecords();
                observer.disconnect();
                return records.map((record) => record.attributeName ?? record.type);
            };
        }

        it.each([
            ['setAriaExpanded', 'aria-expanded', true, false],
            ['setAriaHasPopup', 'aria-haspopup', 'dialog', 'menu'],
            ['setAriaLabel', 'aria-label', 'Horizontal line', 'Vertical line'],
            ['setAriaRole', 'role', 'button', 'listitem'],
            ['setTabIndex', 'tabindex', 0, -1],
            ['setTitle', 'title', 'Delete', 'Lock'],
        ] as const)('%s skips the write when the value has not changed', (setter, attribute, value, other) => {
            const widget = makeWidget();
            const set = (v: typeof value | typeof other | undefined) => (widget[setter] as (v: unknown) => void)(v);
            set(value);

            let mutations = observe(widget);
            set(value);
            expect(mutations()).toEqual([]);

            mutations = observe(widget);
            set(other);
            set(undefined);
            expect(mutations()).toEqual([attribute, attribute]);
            expect(widget.getElement().hasAttribute(attribute)).toBe(false);
        });

        it('setTextContent skips the write when the text has not changed', () => {
            const widget = makeWidget();
            widget.setTextContent('Series 1');

            let mutations = observe(widget);
            widget.setTextContent('Series 1');
            expect(mutations()).toEqual([]);

            mutations = observe(widget);
            widget.setTextContent('Series 2');
            expect(mutations()).not.toEqual([]);
            expect(widget.getTextContent()).toBe('Series 2');
        });

        it('setTextContent replaces child elements even when their text matches', () => {
            const widget = makeWidget();
            const child = createElement('span');
            child.textContent = 'Series 1';
            widget.getElement().append(child);

            widget.setTextContent('Series 1');

            expect(child.isConnected).toBe(false);
            expect(widget.getElement().childElementCount).toBe(0);
            expect(widget.getTextContent()).toBe('Series 1');
        });
    });

    describe('isFocused', () => {
        it('reports whether the element is the active element', () => {
            const widget = new NativeWidget(createElement('button'));
            const other = new NativeWidget(createElement('button'));
            document.body.append(widget.getElement(), other.getElement());

            expect(widget.isFocused()).toBe(false);
            widget.focus();
            expect(widget.isFocused()).toBe(true);
            other.focus();
            expect(widget.isFocused()).toBe(false);
        });

        it('works inside a shadow root', () => {
            const host = createElement('div');
            document.body.append(host);
            const shadow = host.attachShadow({ mode: 'open' });
            const widget = new NativeWidget(createElement('button'));
            shadow.append(widget.getElement());

            widget.focus();
            expect(widget.isFocused()).toBe(true);
        });
    });

    describe('insertSiblingAfter', () => {
        it('moves the sibling element directly after this element without changing the widget tree', () => {
            const list = makeWidget();
            const first = makeWidget();
            const second = makeWidget();
            const floating = makeWidget();
            list.addChild(first);
            list.addChild(second);

            first.insertSiblingAfter(floating);

            const elems = Array.from(list.getElement().children);
            expect(elems).toEqual([first.getElement(), floating.getElement(), second.getElement()]);
            expect(floating.parent).toBeUndefined();

            second.insertSiblingAfter(floating);
            expect(list.getElement().lastElementChild).toBe(floating.getElement());
        });
    });

    describe('setRotation', () => {
        it('skips the style writes when the rotation has not changed', () => {
            const widget = makeWidget();
            widget.setRotation(0.5, 10, 2);
            const style = widget.getElement().style;
            const transform = vi.spyOn(style, 'transform', 'set');

            widget.setRotation(0.5, 10, 2);

            expect(transform).not.toHaveBeenCalled();
        });

        it('writes a rotation that has changed', () => {
            const widget = makeWidget();
            widget.setRotation(0.5, 10, 2);

            widget.setRotation(0.25, 10, 2);

            expect(widget.getElement().style.transform).toBe('rotate(0.25rad)');
        });

        it('writes the same rotation again after setTranslate replaced it', () => {
            const widget = makeWidget();
            widget.setRotation(0.5, 10, 2);
            widget.setTranslate(3, 4);

            widget.setRotation(0.5, 10, 2);

            expect(widget.getElement().style.transform).toBe('rotate(0.5rad)');
        });
    });

    describe('setBounds', () => {
        it('skips the style writes when the bounds have not changed', () => {
            const widget = makeWidget();
            widget.setBounds({ x: 4, y: 5, width: 30, height: 20 });
            const setProperty = vi.spyOn(widget.getElement().style, 'setProperty');

            widget.setBounds({ x: 4, y: 5, width: 30, height: 20 });

            expect(setProperty).not.toHaveBeenCalled();
        });

        it('writes bounds that have changed', () => {
            const widget = makeWidget();
            widget.setBounds({ x: 4, y: 5, width: 30, height: 20 });

            widget.setBounds({ x: 4, y: 6, width: 30, height: 20 });

            expect(widget.getBounds()).toEqual({ x: 4, y: 6, width: 30, height: 20 });
        });

        it('writes the same bounds again after clearWidth removed the width', () => {
            const widget = makeWidget();
            widget.setBounds({ x: 4, y: 5, width: 30, height: 20 });
            widget.clearWidth();

            widget.setBounds({ x: 4, y: 5, width: 30, height: 20 });

            expect(widget.getBounds()).toEqual({ x: 4, y: 5, width: 30, height: 20 });
        });

        it('writes the same bounds again after setCssOffset moved the widget', () => {
            const widget = makeWidget();
            widget.setBounds({ x: 4, y: 5, width: 30, height: 20 });
            widget.setCssOffset({ x: 40, y: 50 });

            widget.setBounds({ x: 4, y: 5, width: 30, height: 20 });

            expect(widget.getBounds()).toEqual({ x: 4, y: 5, width: 30, height: 20 });
        });

        it('writes the same bounds again after setWidth changed the width', () => {
            const widget = makeWidget();
            widget.setBounds({ x: 4, y: 5, width: 30, height: 20 });
            widget.setWidth(80);

            widget.setBounds({ x: 4, y: 5, width: 30, height: 20 });

            expect(widget.getBounds()).toEqual({ x: 4, y: 5, width: 30, height: 20 });
        });
    });

    describe('clearWidth', () => {
        it('drops only the width set by setBounds, so getBounds falls back to the rendered width', () => {
            const widget = makeWidget();
            widget.setBounds({ x: 4, y: 5, width: 30, height: 20 });

            widget.clearWidth();

            // jsdom does no layout, so the rendered width is 0.
            expect(widget.getBounds()).toEqual({ x: 4, y: 5, width: 0, height: 20 });
        });
    });

    describe('setCssOffset', () => {
        // jsdom ignores `right: unset` and `bottom: unset`, so only left and top are observable here.
        it('sets left and top in pixels', () => {
            const widget = makeWidget();
            widget.setCssOffset({ x: 12, y: 34.5 });
            const { style } = widget.getElement();
            expect(style.left).toBe('12px');
            expect(style.top).toBe('34.5px');
        });

        it('keeps the current value of an omitted coordinate', () => {
            const widget = makeWidget();
            widget.setCssOffset({ x: 10, y: 20 });
            widget.setCssOffset({ y: 30 });
            expect(widget.cssLeft()).toBe(10);
            expect(widget.cssTop()).toBe(30);
        });
    });

    describe('removeChildWidget', () => {
        it('leaves the other children alone when the widget is no longer a child', () => {
            const parent = makeWidget();
            const first = makeWidget();
            const second = makeWidget();
            parent.addChild(first);
            parent.addChild(second);

            first.remove();
            first.remove();

            expect(Array.from(parent.getElement().children)).toEqual([second.getElement()]);
            second.remove();
            expect(parent.getElement().children.length).toBe(0);
        });
    });

    describe('removeListener', () => {
        let menu: MenuWidget | undefined;

        afterEach(() => {
            menu?.destroy();
            menu = undefined;
        });

        // MenuWidget dispatches the internal 'collapse-widget' event from its public collapse(); it has no listener of
        // its own for any native DOM event.
        function openMenu() {
            const opened = new MenuWidget();
            opened.addChild(new MenuItemWidget());
            document.body.append(opened.getElement());
            opened.expand({ sourceEvent: new Event('click') });
            return opened;
        }

        it('stops internal event listeners, directly or through the function returned by addListener', () => {
            menu = openMenu();
            const removedDirectly = vi.fn();
            const removedByUnsubscribe = vi.fn();
            const kept = vi.fn();
            menu.addListener('collapse-widget', removedDirectly);
            const unsubscribe = menu.addListener('collapse-widget', removedByUnsubscribe);
            menu.addListener('collapse-widget', kept);

            menu.removeListener('collapse-widget', removedDirectly);
            unsubscribe();
            menu.collapse({ mode: CollapseMode.CLOSE });

            expect(removedDirectly).not.toHaveBeenCalled();
            expect(removedByUnsubscribe).not.toHaveBeenCalled();
            expect(kept).toHaveBeenCalledTimes(1);
        });
    });
});
