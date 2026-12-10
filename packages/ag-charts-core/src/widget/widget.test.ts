import { afterEach, describe, expect, it, vi } from 'vitest';

import { createElement } from '../dom/domElements';
import type { ElementID } from '../identity/idBranding';
import { ButtonWidget } from './buttonWidget';
import { CollapseMode } from './collapseMode';
import { MenuItemWidget } from './menuItemWidget';
import { MenuWidget } from './menuWidget';
import { NativeWidget } from './nativeWidget';
import { listenForClicks } from './test/lifetimeFixtures';
import { Widget } from './widget';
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
            widget.setTextContent();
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

        it('setRotation rewrites the same rotation after a write from outside Widget replaced it', () => {
            const widget = makeWidget();
            const { style } = widget.getElement();

            widget.setRotation(0.5);
            style.transform = 'none';
            widget.setRotation(0.5);
            expect(style.transform).toBe('rotate(0.5rad)');
        });

        it('setTranslate rewrites the same translation after a write from outside Widget replaced it', () => {
            const widget = makeWidget();
            const { style } = widget.getElement();

            widget.setTranslate(0, 54);
            style.transform = 'none';
            widget.setTranslate(0, 54);
            expect(style.transform).toBe('translate(0px, 54px)');
        });

        it('setCssOffset rewrites the same offset after setBounds or a write from outside Widget replaced it', () => {
            const widget = makeWidget();
            const { style } = widget.getElement();

            widget.setCssOffset({ x: 10, y: 20 });
            widget.setBounds({ x: 4, y: 5 });
            widget.setCssOffset({ x: 10, y: 20 });
            expect([style.left, style.top]).toEqual(['10px', '20px']);

            style.top = '99px'; // A write from outside Widget.
            widget.setCssOffset({ x: 10, y: 20 });
            expect([style.left, style.top]).toEqual(['10px', '20px']);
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
            const setProperty = vi.spyOn(widget.getElement().style, 'setProperty');

            widget.setRotation(0.5, 10, 2);

            expect(setProperty).not.toHaveBeenCalled();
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

    describe('ownership', () => {
        function makeParentOf(count: number) {
            const parent = makeWidget();
            const children = Array.from({ length: count }, () => makeWidget());
            for (const child of children) parent.addChild(child);
            return { parent, children };
        }

        function elementsOf(parent: NativeWidget) {
            return Array.from(parent.getElement().children);
        }

        it('addChild moves a child of another widget, in the widget tree and the DOM', () => {
            const { parent: oldParent, children } = makeParentOf(3);
            const [moved, second, third] = children;
            const newParent = makeWidget();

            newParent.addChild(moved);

            expect(moved.parent).toBe(newParent);
            expect(elementsOf(newParent)).toEqual([moved.getElement()]);
            expect([...oldParent.iterateChildren()]).toEqual([second, third]);
            expect([second.index, third.index]).toEqual([0, 1]);
            expect(elementsOf(oldParent)).toEqual([second.getElement(), third.getElement()]);
        });

        it('re-adding a current child moves it, keeping one entry', () => {
            const { parent, children } = makeParentOf(3);
            const [first, second, third] = children;

            parent.addChild(first);
            expect([...parent.iterateChildren()]).toEqual([second, third, first]);
            expect([second.index, third.index, first.index]).toEqual([0, 1, 2]);
            expect(elementsOf(parent)).toEqual([second.getElement(), third.getElement(), first.getElement()]);

            parent.prependChild(third);
            expect([...parent.iterateChildren()]).toEqual([third, second, first]);
            expect([third.index, second.index, first.index]).toEqual([0, 1, 2]);
            expect(elementsOf(parent)).toEqual([third.getElement(), second.getElement(), first.getElement()]);
        });

        it('addChildAfter inserts after the reference in the widget tree and the DOM, and moves a current child', () => {
            class HostWidget extends NativeWidget {
                addAfter(child: Widget, reference: Widget) {
                    this.addChildAfter(child, reference);
                }
            }
            const parent = new HostWidget(createElement('div'));
            const [first, second, third] = [makeWidget(), makeWidget(), makeWidget()];
            parent.addChild(first);
            parent.addChild(second);

            parent.addAfter(third, first);
            expect([...parent.iterateChildren()]).toEqual([first, third, second]);
            expect([first.index, third.index, second.index]).toEqual([0, 1, 2]);
            expect(elementsOf(parent)).toEqual([first.getElement(), third.getElement(), second.getElement()]);

            parent.addAfter(first, second);
            expect([...parent.iterateChildren()]).toEqual([third, second, first]);
            expect([third.index, second.index, first.index]).toEqual([0, 1, 2]);
            expect(elementsOf(parent)).toEqual([third.getElement(), second.getElement(), first.getElement()]);
        });

        it('destroy() runs the destructor once, however often it is called', () => {
            class CountingWidget extends Widget<HTMLDivElement> {
                destructorCalls = 0;
                constructor() {
                    super(createElement('div'));
                }
                protected override destructor() {
                    this.destructorCalls++;
                }
            }
            const parent = makeWidget();
            const child = new CountingWidget();
            parent.addChild(child);

            child.destroy();
            child.destroy();
            parent.destroy();

            expect(child.destructorCalls).toBe(1);
        });

        it('adoptChild links a child without moving its element, and releases its listeners with the parent', () => {
            class HostWidget extends NativeWidget {
                adopt(child: Widget) {
                    this.adoptChild(child);
                }
            }
            const host = new HostWidget(createElement('div'));
            const elsewhere = createElement('div');
            document.body.append(host.getElement(), elsewhere);
            const child = makeWidget();
            elsewhere.append(child.getElement());
            const childListens = listenForClicks(child);

            host.adopt(child);
            expect(child.parent).toBe(host);
            expect(child.getElement().parentElement).toBe(elsewhere);

            host.destroy();
            expect(childListens()).toBe(false);
            expect(elsewhere.childElementCount).toBe(0);
        });
    });

    describe('capture click listener', () => {
        let owner: Widget | undefined;
        afterEach(() => {
            owner?.destroy();
            owner = undefined;
        });

        it('runs on a click that a child stops from propagating, while a bubble listener does not', () => {
            const parent = makeWidget();
            const child = makeWidget();
            owner = parent;
            parent.addChild(child);
            const heard: string[] = [];
            parent.addListener('click', () => heard.push('capture'), { capture: true });
            parent.addListener('click', () => heard.push('bubble'));
            child.addListener('click', (event) => event.sourceEvent.stopPropagation());

            child.getElement().click();

            expect(heard).toEqual(['capture']);
        });

        it('hears a keyboard activation of a button once, as a keyboard click', () => {
            const button = new ButtonWidget();
            owner = button;
            const devices: string[] = [];
            button.addListener('click', (event) => devices.push(event.device), { capture: true });

            // Core tests cannot import the community input actions, so the key is dispatched directly.
            button.getElement().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));

            expect(devices).toEqual(['keyboard']);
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
