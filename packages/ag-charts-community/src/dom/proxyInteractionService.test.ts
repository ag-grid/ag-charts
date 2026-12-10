import { describe, expect, it, vi } from 'vitest';

import { EventEmitter, type GroupWidget, Logger, createDynamicContext } from 'ag-charts-core';

import type { EventsHubMap } from '../core/eventsHub';
import { LocaleManager } from '../locale/localeManager';
import type { ChartRegistry } from '../module/moduleContext';
import type { DOMManager } from './domManager';
import { ProxyInteractionService } from './proxyInteractionService';

function setup() {
    const eventsHub = new EventEmitter<EventsHubMap>();
    const localeManager = new LocaleManager(eventsHub, new Logger());
    const domManager = { addChild: vi.fn(), removeChild: vi.fn() };
    const ctx = createDynamicContext<ChartRegistry>()
        .constant('eventsHub', eventsHub)
        .constant('localeManager', localeManager)
        .constant('domManager', domManager as unknown as DOMManager);
    const service = new ProxyInteractionService(ctx);

    const formatter = vi.fn(({ key }: { key: string }) => `${key}-translated`);
    localeManager.setLocaleTextFormatter(formatter);
    const changeLocale = () => {
        formatter.mockClear();
        localeManager.setLocaleText({});
        return formatter.mock.calls.length;
    };

    const group = () =>
        service.createProxyContainer({ type: 'group', domManagerId: 'g', classList: [], ariaLabel: { id: 'group' } });
    const button = (parent: GroupWidget = group()) =>
        service.createProxyElement({ type: 'button', parent, textContent: { id: 'button' } });

    return { eventsHub, domManager, service, changeLocale, group, button };
}

type Fixture = ReturnType<typeof setup>;

describe('ProxyInteractionService', () => {
    describe('locale listeners', () => {
        it.each([
            ['container', ({ group }: Fixture) => group(), 'aria-label', 'group-translated'],
            ['button', ({ button }: Fixture) => button(), 'textContent', 'button-translated'],
            [
                'slider',
                ({ service, group }: Fixture) =>
                    service.createProxyElement({ type: 'slider', parent: group(), ariaLabel: { id: 'slider' } }),
                'aria-label',
                'slider-translated',
            ],
        ])('re-localises a live %s on a locale change', (_, create, attribute, expected) => {
            const fixture = setup();
            const elem = create(fixture).getElement();
            const read = () => (attribute === 'textContent' ? elem.textContent : elem.getAttribute(attribute));
            elem.removeAttribute('aria-label');
            elem.textContent = '';

            fixture.changeLocale();

            expect(read()).toBe(expected);
        });

        it.each([
            [
                'directly',
                ({ button }: Fixture, liveParent: GroupWidget) => {
                    const child = button(liveParent);
                    child.destroy();
                    return child;
                },
            ],
            [
                'through their parent',
                ({ group, button }: Fixture) => {
                    const parent = group();
                    const child = button(parent);
                    parent.destroy();
                    return child;
                },
            ],
        ])('releases the listeners of elements destroyed %s, however many are recreated', (_, createAndDestroy) => {
            const fixture = setup();
            const liveParent = fixture.group();
            const live = fixture.button(liveParent);
            const callsForLiveElements = fixture.changeLocale();

            const destroyed = Array.from({ length: 10 }, () => createAndDestroy(fixture, liveParent).getElement());
            for (const elem of destroyed) elem.textContent = '';

            expect(fixture.changeLocale()).toBe(callsForLiveElements);
            expect(live.getElement().textContent).toBe('button-translated');
            expect(destroyed.map((elem) => elem.textContent)).toEqual(destroyed.map(() => ''));
        });

        it('keeps removing a domManagerId element from the DOM manager when it also localises', () => {
            const { eventsHub, domManager, service } = setup();
            const elem = service.createProxyElement({
                type: 'button',
                domManagerId: 'b',
                where: 'afterend',
                textContent: { id: 'button' },
            });

            elem.destroy();

            expect(domManager.removeChild).toHaveBeenCalledWith('canvas-proxy', 'b');
            expect(eventsHub.hasListeners('locale:change')).toBe(false);
        });

        it.each([
            ['the elements before the service', true],
            ['the service before the elements', false],
        ])('leaves no listener after destroying %s', (_, elementsFirst) => {
            const { eventsHub, service, group, button } = setup();
            const parent = group();
            button(parent);

            if (elementsFirst) parent.destroy();
            service.destroy();
            parent.destroy();

            expect(eventsHub.hasListeners('locale:change')).toBe(false);
        });
    });
});
