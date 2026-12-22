import type { AgDocument } from './agDocument';
import { type PerWindowEntry, createPerWindowRegistry } from './perWindowRegistry';

/**
 * Safari includes page zoom in devicePixelRatio but not in the `resolution` media query, so zooming there fires no
 * media query change. Browsers fire a window `resize` on zoom, so that also triggers a devicePixelRatio re-check.
 */

type SharedCallback = (pixelRatio: number) => void;

interface SharedEntry extends PerWindowEntry<SharedCallback> {
    window: Window;
    pixelRatio: number;
    mediaQuery: MediaQueryList | undefined;
    checkPixelRatio: () => void;
}

function attachMediaQuery(entry: SharedEntry) {
    const mediaQuery = entry.window.matchMedia?.(`(resolution: ${entry.pixelRatio}dppx)`);
    entry.mediaQuery = mediaQuery;
    mediaQuery?.addEventListener('change', entry.checkPixelRatio);
}

function detachMediaQuery(entry: SharedEntry) {
    entry.mediaQuery?.removeEventListener('change', entry.checkPixelRatio);
    entry.mediaQuery = undefined;
}

function checkSharedPixelRatio(entry: SharedEntry) {
    const pixelRatio = entry.window.devicePixelRatio;
    if (pixelRatio === entry.pixelRatio) return;
    entry.pixelRatio = pixelRatio;
    detachMediaQuery(entry);
    attachMediaQuery(entry);
    for (const cb of sharedRegistry.snapshot(entry)) {
        cb(pixelRatio);
    }
}

const sharedRegistry = createPerWindowRegistry<SharedCallback, SharedEntry>(
    (window) => {
        const entry: SharedEntry = {
            window,
            pixelRatio: window.devicePixelRatio,
            mediaQuery: undefined,
            subscribers: new Set(),
            // Named function so the listener is identifiable in flame graphs.
            checkPixelRatio: function onPixelRatioChange() {
                checkSharedPixelRatio(entry);
            },
        };
        attachMediaQuery(entry);
        window.addEventListener('resize', entry.checkPixelRatio);
        return entry;
    },
    (entry) => {
        detachMediaQuery(entry);
        entry.window.removeEventListener('resize', entry.checkPixelRatio);
    },
    'PixelRatioObserver.shared'
);

function sharedSubscribe(window: Window, cb: SharedCallback): () => void {
    const existing = sharedRegistry.get(window);
    if (existing != null) {
        checkSharedPixelRatio(existing);
    }
    return sharedRegistry.subscribe(window, cb);
}

export class PixelRatioObserver {
    get pixelRatio(): number {
        return this.devicePixelRatio;
    }

    private devicePixelRatio: number;
    private devicePixelRatioMediaQuery: MediaQueryList | undefined = undefined;
    private removeResizeListener: (() => void) | undefined = undefined;
    private sharedUnsubscribe: (() => void) | undefined = undefined;

    private readonly devicePixelRatioListener = () => {
        if (!this.updatePixelRatio(this.agDocument.devicePixelRatio)) return;

        this.unregisterDevicePixelRatioListener();
        this.registerDevicePixelRatioListener();
    };

    private readonly sharedListener = (pixelRatio: number) => {
        this.updatePixelRatio(pixelRatio);
    };

    constructor(
        private readonly agDocument: AgDocument,
        private readonly callback: (pixelRatio: number) => void,
        private readonly shared: boolean = false
    ) {
        this.devicePixelRatio = agDocument.devicePixelRatio;
    }

    observe() {
        if (this.shared) {
            this.observeShared();
        } else {
            this.registerDevicePixelRatioListener();
            this.removeResizeListener ??= this.agDocument.attachListener('resize', this.devicePixelRatioListener);
            this.devicePixelRatioListener();
        }
    }

    disconnect() {
        if (this.shared) {
            this.sharedUnsubscribe?.();
            this.sharedUnsubscribe = undefined;
        } else {
            this.unregisterDevicePixelRatioListener();
            this.removeResizeListener?.();
            this.removeResizeListener = undefined;
        }
    }

    private updatePixelRatio(pixelRatio: number) {
        if (pixelRatio === this.devicePixelRatio) return false;

        this.devicePixelRatio = pixelRatio;
        this.callback(pixelRatio);
        return true;
    }

    private observeShared() {
        if (this.sharedUnsubscribe != null) return;
        const { window } = this.agDocument;
        this.sharedUnsubscribe = sharedSubscribe(window, this.sharedListener);
        this.updatePixelRatio(window.devicePixelRatio);
    }

    private unregisterDevicePixelRatioListener() {
        this.devicePixelRatioMediaQuery?.removeEventListener('change', this.devicePixelRatioListener);
        this.devicePixelRatioMediaQuery = undefined;
    }

    private registerDevicePixelRatioListener() {
        const devicePixelRatioMediaQuery = this.agDocument.matchMedia(`(resolution: ${this.pixelRatio}dppx)`);
        devicePixelRatioMediaQuery?.addEventListener('change', this.devicePixelRatioListener);
        this.devicePixelRatioMediaQuery = devicePixelRatioMediaQuery;
    }
}
