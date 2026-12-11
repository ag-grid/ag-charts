import { describe, expect, it } from 'vitest';

import { EventEmitter, Logger } from 'ag-charts-core';

import type { EventsHubMap } from '../../core/eventsHub';
import { LocaleManager } from '../../locale/localeManager';
import { ToolbarButtonWidget, type ToolbarButtonWidgetOptions, getToolbarIconSize } from './toolbarButtonWidget';

describe('getToolbarIconSize', () => {
    it('keeps the natural 20px icon at the default button size', () => {
        expect(getToolbarIconSize(34)).toBe(20);
        expect(getToolbarIconSize(24, 24)).toBe(20);
    });

    it.each([
        [10, 6],
        [44, 26],
        [45, 27],
        [60, 36],
    ])('scales the icon with a %spx button to %spx', (buttonSize, iconSize) => {
        expect(getToolbarIconSize(buttonSize)).toBe(iconSize);
    });

    it.each([10, 22.5, 33, 44, 44.4, 44.6, 47, 61.25])(
        'returns a whole-pixel icon with a whole-pixel inset for a %spx button',
        (buttonSize) => {
            const iconSize = getToolbarIconSize(buttonSize);
            expect(Number.isInteger(iconSize)).toBe(true);
            expect((Math.round(buttonSize) - iconSize) % 2).toBe(0);
        }
    );
});

describe('ToolbarButtonWidget', () => {
    const createButton = (
        options: Omit<ToolbarButtonWidgetOptions, 'value'>,
        value: ToolbarButtonWidgetOptions['value'] = 'reset'
    ) => {
        const widget = new ToolbarButtonWidget(
            new LocaleManager(new EventEmitter<EventsHubMap>(), new Logger()),
            false
        );
        const update = (next: Omit<ToolbarButtonWidgetOptions, 'value'>) =>
            widget.update({ value, ...next }, { isRtl: false });
        update(options);
        return { widget, elem: widget.getElement(), update };
    };

    const childClasses = (elem: HTMLElement) => Array.from(elem.children, (child) => child.className);

    it('renders the label as text', () => {
        const { elem } = createButton({ label: '< 1M & <b>x</b>' });

        expect(elem.querySelector('b')).toBeNull();
        expect(elem.querySelector('.ag-charts-toolbar__label')?.textContent).toBe('< 1M & <b>x</b>');
    });

    it('places the icon before the label unless it is positioned after', () => {
        expect(childClasses(createButton({ icon: 'zoom-in', label: 'Zoom' }).elem)).toEqual([
            'ag-charts-icon ag-charts-icon-zoom-in ag-charts-toolbar__icon',
            'ag-charts-toolbar__label',
        ]);
        expect(childClasses(createButton({ icon: 'zoom-in', iconPosition: 'after', label: 'Zoom' }).elem)).toEqual([
            'ag-charts-toolbar__label',
            'ag-charts-icon ag-charts-icon-zoom-in ag-charts-toolbar__icon',
        ]);
    });

    it('rebuilds the content only when it changes', () => {
        const { elem, update } = createButton({ icon: 'zoom-in', label: 'Zoom' });
        const [icon, label] = Array.from(elem.children);

        update({ icon: 'zoom-in', label: 'Zoom' });
        expect(Array.from(elem.children)).toEqual([icon, label]);

        update({ icon: 'zoom-in', label: 'Zoom more' });
        expect(elem.children[1]).not.toBe(label);
        expect(elem.children[1].textContent).toBe('Zoom more');
    });

    it('rebuilds a custom icon only when its value changes, not its identity', () => {
        const { elem, update } = createButton({ icon: { type: 'image', svg: '<svg/>' } });
        const [icon] = Array.from(elem.children);
        expect(icon.className).toBe('ag-charts-icon ag-charts-toolbar__icon');

        update({ icon: { type: 'image', svg: '<svg/>' } });
        expect(elem.children[0]).toBe(icon);

        update({ icon: { type: 'image', svg: '<svg></svg>' } });
        expect(elem.children[0]).not.toBe(icon);
    });

    it.each([
        ['a built-in', 'reset'],
        ['a masked image', { type: 'image', svg: '<svg/>' }],
        ['an unmasked image', { type: 'image', url: 'icon.png', mask: false }],
        ['a font', { type: 'font', content: 'X' }],
    ] as const)('hides %s icon from assistive technology', (_, icon) => {
        const { elem } = createButton({ icon });
        expect(elem.children[0].getAttribute('aria-hidden')).toBe('true');
    });

    it.each([
        ['a masked image', { type: 'image', svg: '<svg/>' }],
        ['an unmasked image', { type: 'image', url: 'icon.png', mask: false }],
        ['a font', { type: 'font', content: 'X' }],
    ] as const)('sizes %s icon with the button', (_, icon) => {
        const { elem } = createButton({ icon, ariaLabel: 'Custom', buttonSize: 48 });

        expect(elem.classList.contains('ag-charts-toolbar__button--sized')).toBe(true);
        expect(elem.style.getPropertyValue('--toolbar-icon-size')).toBe(`${getToolbarIconSize(48)}px`);
        expect(elem.children[0].classList.contains('ag-charts-toolbar__icon')).toBe(true);
    });

    it.each([
        ['ariaLabel', { ariaLabel: 'Aria', tooltip: 'Tooltip', label: 'Label' }, 'Aria'],
        ['tooltip', { tooltip: 'Tooltip', label: 'Label' }, 'Tooltip'],
        ['label', { label: 'Label' }, 'Label'],
        ['locale key', { ariaLabel: 'toolbarZoomZoomIn', label: '+' }, 'Zoom in'],
    ])('names the button from its %s', (_, options, expected) => {
        expect(createButton(options).elem.getAttribute('aria-label')).toBe(expected);
    });

    it('removes the name when no ariaLabel, tooltip or label is set', () => {
        const { elem, update } = createButton({ icon: 'zoom-in', ariaLabel: 'Zoom in' });

        update({ icon: 'zoom-in' });
        expect(elem.hasAttribute('aria-label')).toBe(false);
    });

    describe('state', () => {
        it.each([true, false])(
            'is a switch with aria-checked=%s when checked is set, and never aria-pressed',
            (checked) => {
                const { elem, update } = createButton({ icon: 'magnet', checked }, 'magnet');
                expect(elem.getAttribute('role')).toBe('switch');
                expect(elem.getAttribute('aria-checked')).toBe(String(checked));
                expect(elem.hasAttribute('aria-pressed')).toBe(false);
                expect(elem.getAttribute('aria-description')).toBe('');

                update({ icon: 'magnet', checked: !checked });
                expect(elem.getAttribute('aria-checked')).toBe(String(!checked));
            }
        );

        it('is a plain command button when checked is absent, including after being a switch', () => {
            const { elem, update } = createButton({ icon: 'magnet', checked: true }, 'magnet');
            update({ icon: 'magnet' });
            expect(elem.hasAttribute('role')).toBe(false);
            expect(elem.hasAttribute('aria-checked')).toBe(false);
            expect(elem.hasAttribute('aria-description')).toBe(false);
        });

        it.each(['line-color', 'fill-color', 'text-color', 'settings'] as const)(
            'keeps %s aria-expanded across updates with the same value',
            (value) => {
                const { widget, elem, update } = createButton({ icon: 'zoom-in' }, value);
                expect(elem.getAttribute('aria-expanded')).toBe('false');

                widget.setDialogExpanded(true);
                expect(elem.getAttribute('aria-expanded')).toBe('true');
                update({ icon: 'zoom-in' });
                expect(elem.getAttribute('aria-expanded')).toBe('true');

                widget.setDialogExpanded(false);
                update({ icon: 'zoom-in' });
                expect(elem.getAttribute('aria-expanded')).toBe('false');
            }
        );

        it('leaves menu buttons collapsed whatever the dialog state', () => {
            const { widget, elem, update } = createButton({ icon: 'zoom-in' }, 'line-style-type');
            widget.setDialogExpanded(true);
            expect(elem.getAttribute('aria-expanded')).toBe('false');
            update({ icon: 'zoom-in' });
            expect(elem.getAttribute('aria-expanded')).toBe('false');
        });

        it('sets and removes aria-current', () => {
            const { widget, elem } = createButton({ icon: 'zoom-in' });
            widget.setCurrent(true);
            expect(elem.getAttribute('aria-current')).toBe('true');
            widget.setCurrent(false);
            expect(elem.hasAttribute('aria-current')).toBe(false);
        });
    });
});
