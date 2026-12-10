import { describe, expect, it, vi } from 'vitest';

import { AgDocument, EventEmitter, type GroupWidget, Logger, createDynamicContext, getDocument } from 'ag-charts-core';

import type { EventsHubMap } from '../core/eventsHub';
import { LocaleManager } from '../locale/localeManager';
import type { ChartRegistry } from '../module/moduleContext';
import { DOMManager } from './domManager';
import { ProxyInteractionService } from './proxyInteractionService';

function setup() {
    const eventsHub = new EventEmitter<EventsHubMap>();
    const localeManager = new LocaleManager(eventsHub, new Logger());
    const doc = new AgDocument(getDocument());
    const container = doc.createElement('div');
    doc.body.append(container);
    const domManager = new DOMManager(eventsHub, undefined, doc, container);
    const ctx = createDynamicContext<ChartRegistry>()
        .constant('eventsHub', eventsHub)
        .constant('localeManager', localeManager)
        .constant('domManager', domManager);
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

        it('removes a destroyed container from the DOM manager and releases its listener', () => {
            const { eventsHub, domManager, group } = setup();
            const removeChild = vi.spyOn(domManager, 'removeChild');

            group().destroy();

            expect(removeChild).toHaveBeenCalledWith('canvas-proxy', 'g');
            expect(eventsHub.hasListeners('locale:change')).toBe(false);
        });

        it('releases the listeners of live elements when the service is destroyed first', () => {
            const { eventsHub, service, group, button } = setup();
            const parent = group();
            button(parent);

            service.destroy();

            expect(eventsHub.hasListeners('locale:change')).toBe(false);
            expect(() => parent.destroy()).not.toThrow();
        });
    });
});
