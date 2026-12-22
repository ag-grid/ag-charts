import type { AgDocument } from './agDocument';
import { type PerWindowEntry, createPerWindowRegistry } from './perWindowRegistry';

/**
 * Safari includes page zoom in devicePixelRatio but not in the `resolution` media query, so zooming there fires no
 * media query change; browsers do fire a window `resize` on zoom, which re-checks devicePixelRatio. A query built
 * from a zoomed ratio never matches in Safari, so the current query is kept until a new one matches.
 */

type SharedCallback = (pixelRatio: number) => void;

interface SharedEntry extends PerWindowEntry<SharedCallback> {
    window: Window;
    pixelRatio: number;
    mediaQuery: MediaQueryList | undefined;
    mediaQueryListener: () => void;
    resizeListener: () => void;
}

function updateMediaQuery(entry: SharedEntry) {
    const mediaQuery = entry.window.matchMedia?.(`(resolution: ${entry.pixelRatio}dppx)`);
    if (entry.mediaQuery != null && !mediaQuery?.matches) return;
    detachMediaQuery(entry);
    entry.mediaQuery = mediaQuery;
    mediaQuery?.addEventListener('change', entry.mediaQueryListener);
}

function detachMediaQuery(entry: SharedEntry) {
    entry.mediaQuery?.removeEventListener('change', entry.mediaQueryListener);
    entry.mediaQuery = undefined;
}

function checkSharedPixelRatio(entry: SharedEntry) {
    const pixelRatio = entry.window.devicePixelRatio;
    if (pixelRatio === entry.pixelRatio) return;
    entry.pixelRatio = pixelRatio;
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
            // Named functions so the listeners are identifiable in flame graphs.
            mediaQueryListener: function onPixelRatioChange() {
                checkSharedPixelRatio(entry);
                updateMediaQuery(entry);
            },
            resizeListener: function onWindowResize() {
                checkSharedPixelRatio(entry);
            },
        };
        updateMediaQuery(entry);
        window.addEventListener('resize', entry.resizeListener);
        return entry;
    },
    (entry) => {
        detachMediaQuery(entry);
        entry.window.removeEventListener('resize', entry.resizeListener);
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
        this.checkPixelRatio();
        this.updateMediaQuery();
    };

    private readonly checkPixelRatio = () => {
        this.updatePixelRatio(this.agDocument.devicePixelRatio);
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
            this.removeResizeListener ??= this.agDocument.attachListener('resize', this.checkPixelRatio);
            this.checkPixelRatio();
            this.updateMediaQuery();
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
        if (pixelRatio === this.devicePixelRatio) return;

        this.devicePixelRatio = pixelRatio;
        this.callback(pixelRatio);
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

    private updateMediaQuery() {
        const mediaQuery = this.agDocument.matchMedia(`(resolution: ${this.pixelRatio}dppx)`);
        if (this.devicePixelRatioMediaQuery != null && !mediaQuery?.matches) return;
        this.unregisterDevicePixelRatioListener();
        mediaQuery?.addEventListener('change', this.devicePixelRatioListener);
        this.devicePixelRatioMediaQuery = mediaQuery;
    }
}
