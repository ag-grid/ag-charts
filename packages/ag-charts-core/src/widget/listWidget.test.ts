import { afterEach, describe, expect, it } from 'vitest';

import { ButtonWidget } from './buttonWidget';
import { ListWidget } from './listWidget';
import { listenForClicks } from './test/lifetimeFixtures';
import { createOpener, pressKey } from './test/openerFixtures';

function children(list: ListWidget): ButtonWidget[] {
    return [...list.iterateChildren()];
}

describe('ListWidget', () => {
    let list: ListWidget;

    afterEach(() => {
        list?.destroy();
        document.body.replaceChildren();
    });

    function createList(length: number) {
        list = new ListWidget();
        document.body.append(list.getElement());
        list.resize(length, () => new ButtonWidget());
        return list;
    }

    it('resize grows and shrinks the list', () => {
        createList(3);
        expect(children(list)).toHaveLength(3);
        expect(list.getElement().querySelectorAll('[role="listitem"] button')).toHaveLength(3);

        list.resize(1, () => new ButtonWidget());
        expect(children(list)).toHaveLength(1);
        expect(list.getElement().querySelectorAll('[role="listitem"] button')).toHaveLength(1);
    });

    it('clear removes every child', () => {
        createList(4);
        list.clear();
        expect(children(list)).toHaveLength(0);
        expect(list.getElement().querySelectorAll('button')).toHaveLength(0);
    });

    it('resize releases the listeners of the rows it removes', () => {
        createList(3);
        const [kept, ...removed] = children(list).map(listenForClicks);

        list.resize(1, () => new ButtonWidget());

        expect(kept()).toBe(true);
        expect(removed.map((listens) => listens())).toEqual([false, false]);
    });

    describe('tab stop after a row is removed or moved', () => {
        function tabIndexes() {
            return children(list).map((child) => child.getElement().tabIndex);
        }

        it('stays on the focused row when an earlier row is removed', () => {
            createList(3);
            const [first, second, third] = children(list);
            third.focus();

            second.remove();

            expect(tabIndexes()).toEqual([-1, 0]);
            pressKey(third, 'ArrowLeft');
            expect(first.isFocused()).toBe(true);
        });

        it('stays on the focused row when re-adding it moves it to the end', () => {
            createList(3);
            const [moved, second, third] = children(list);
            moved.focus();

            list.addChild(moved);

            expect(children(list)).toEqual([second, third, moved]);
            expect(list.getElement().querySelectorAll('[role="listitem"]')).toHaveLength(3);
            expect(tabIndexes()).toEqual([-1, -1, 0]);
            createOpener(true).focus();
            list.focus();
            expect(moved.isFocused()).toBe(true);
            pressKey(moved, 'ArrowLeft');
            expect(third.isFocused()).toBe(true);
        });
    });

    it('resize(0) then regrowing leaves every child in the document', () => {
        createList(4);
        list.resize(0, () => new ButtonWidget());
        list.resize(4, () => new ButtonWidget());
        expect(children(list)).toHaveLength(4);
        expect(children(list).every((child) => child.getElement().isConnected)).toBe(true);
        expect(children(list).map((child) => child.index)).toEqual([0, 1, 2, 3]);
    });

    it('setRovingTabIndex applies to children added later', () => {
        list = new ListWidget();
        document.body.append(list.getElement());
        list.setRovingTabIndex(-1);
        list.resize(3, () => new ButtonWidget());
        expect(children(list).map((child) => child.getElement().getAttribute('tabindex'))).toEqual(['-1', '-1', '-1']);

        list.setRovingTabIndex(0);
        expect(children(list).map((child) => child.getElement().getAttribute('tabindex'))).toEqual(['0', '-1', '-1']);
    });
});
