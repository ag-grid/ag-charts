import { describe, expect, it, onTestFinished, vi } from 'vitest';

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

    const groups: GroupWidget[] = [];
    onTestFinished(() => {
        for (const g of groups) g.destroy();
        service.destroy();
        domManager.destroy();
        container.remove();
    });

    const group = () => {
        const g = service.createProxyContainer({
            type: 'group',
            domManagerId: 'g',
            classList: [],
            ariaLabel: { id: 'group' },
        });
        groups.push(g);
        return g;
    };
    const button = (parent: GroupWidget = group()) =>
        service.createProxyElement({ type: 'button', parent, textContent: { id: 'button' } });

    return { eventsHub, domManager, service, changeLocale, group, button };
}

type Fixture = ReturnType<typeof setup>;
const ariaLabel = (elem: HTMLElement) => elem.getAttribute('aria-label');
const textContent = (elem: HTMLElement) => elem.textContent;

describe('ProxyInteractionService', () => {
    describe('locale listeners', () => {
        it.each([
            ['container', ({ group }: Fixture) => group(), ariaLabel, 'group-translated'],
            ['button', ({ button }: Fixture) => button(), textContent, 'button-translated'],
            [
                'slider',
                ({ service, group }: Fixture) =>
                    service.createProxyElement({ type: 'slider', parent: group(), ariaLabel: { id: 'slider' } }),
                ariaLabel,
                'slider-translated',
            ],
        ])('re-localises a live %s on a locale change', (_, create, read, expected) => {
            const fixture = setup();
            const elem = create(fixture).getElement();
            elem.removeAttribute('aria-label');
            elem.textContent = '';

            fixture.changeLocale();

            expect(read(elem)).toBe(expected);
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

            for (let i = 0; i < 3; i++) createAndDestroy(fixture, liveParent);

            expect(fixture.changeLocale()).toBe(callsForLiveElements);
            expect(live.getElement().textContent).toBe('button-translated');
        });

        it('removes a destroyed container from the DOM manager and releases its listener', () => {
            const { eventsHub, domManager, group } = setup();
            const container = group();

            container.destroy();

            expect(domManager.addChild('canvas-proxy', 'g')).not.toBe(container.getElement());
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
