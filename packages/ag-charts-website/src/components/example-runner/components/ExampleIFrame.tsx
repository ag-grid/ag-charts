import { EXAMPLE_RELOADING_MESSAGE_TYPE } from '@ag-website-shared/components/loading-logo/messages';
import { useIntersectionObserver } from '@ag-website-shared/utils/hooks/useIntersectionObserver';
import classnames from 'classnames';
import { type FunctionComponent, useEffect, useRef, useState } from 'react';

import styles from './ExampleIFrame.module.scss';

interface Props {
    title: string;
    isHidden?: boolean;
    url?: string;
    loadingIFrameId: string;
    /** Changing it reloads an example that has already loaded. */
    reloadKey?: number;
}

export const ExampleIFrame: FunctionComponent<Props> = ({ title, isHidden, url, loadingIFrameId, reloadKey }) => {
    const [isIntersecting, setIsIntersecting] = useState(false);
    const iFrameRef = useRef<HTMLIFrameElement>(null);
    const lastReloadKeyRef = useRef(reloadKey);

    useEffect(() => {
        if (reloadKey === lastReloadKeyRef.current) {
            return;
        }
        lastReloadKeyRef.current = reloadKey;

        const iFrame = iFrameRef.current;
        if (iFrame == null || iFrame.src === '') {
            return;
        }

        window.postMessage({ type: EXAMPLE_RELOADING_MESSAGE_TYPE, loadingIFrameId });
        iFrame.contentWindow?.location.reload();
    }, [reloadKey, loadingIFrameId]);

    // Only show example iFrame if it is visible on the screen
    useIntersectionObserver({
        elementRef: iFrameRef,
        onChange: ({ isIntersecting: newIsIntersecting }) => {
            const iFrame = iFrameRef.current;
            if (url != null && newIsIntersecting && iFrame?.src === '') {
                iFrame.src = url;
            }
            setIsIntersecting(newIsIntersecting);
        },
    });

    useEffect(() => {
        const currentSrcValue = iFrameRef.current?.src;
        const currentSrc = currentSrcValue == null || currentSrcValue === '' ? undefined : new URL(currentSrcValue);
        if (!isIntersecting || url == null || url === '' || !iFrameRef.current || currentSrc?.pathname === url) {
            return;
        }

        if (currentSrc != null) {
            // Post before navigating, otherwise the stale example stays visible until the loading
            // logo island handles the message
            window.postMessage({ type: EXAMPLE_RELOADING_MESSAGE_TYPE, loadingIFrameId });
        }

        iFrameRef.current.src = url;
    }, [isIntersecting, url, loadingIFrameId]);

    return (
        <div
            className={classnames(styles.container, {
                [styles.hidden]: isHidden,
            })}
        >
            {/*`exampleRunner` class is used by the dark mode toggle to post a message to this iFrame*/}
            {/* `allow` delegates clipboard-write so examples with a Copy button (e.g. the dev-validation
                overlay) can reach the Clipboard API instead of a Permissions-Policy console violation. */}
            <iframe
                id={loadingIFrameId}
                title={title}
                ref={iFrameRef}
                allow="clipboard-write"
                className={classnames('exampleRunner', styles.iframe)}
                style={{ visibility: 'hidden' }}
            />
        </div>
    );
};
