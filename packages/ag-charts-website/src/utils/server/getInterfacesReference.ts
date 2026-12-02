import type { ApiReferenceType } from '@generate-code-reference-plugin/doc-interfaces/types';
import { getIsDev } from '@utils/env';
import { DEV_FILE_PATH_MAP, getRootUrl } from '@utils/pages';
import { pathJoin } from '@utils/pathJoin';
import { readFileSync } from 'node:fs';

import { entries } from 'ag-charts-core';

type DevFileKey = keyof typeof DEV_FILE_PATH_MAP;

function getJsonFromDevFile(devFileKey: DevFileKey) {
    const file = pathJoin(getRootUrl().pathname, DEV_FILE_PATH_MAP[devFileKey]);
    const fileContents = readFileSync(file).toString();
    return fileContents === '' ? null : JSON.parse(fileContents);
}

let cachedReference: ApiReferenceType | undefined;

/**
 * Get interfaces reference from the file system
 *
 * For static site generation. Outside dev, the reference is parsed once and shared for the life of
 * the process: the file is several MB and is requested by every API reference table on every page,
 * so re-parsing it dominated the build. Callers share the cached reference, so must treat it as
 * read-only. Dev skips the cache so a regenerated file is picked up.
 */
export function getInterfacesReference() {
    if (cachedReference && !getIsDev()) {
        return cachedReference;
    }

    const jsonContent = getJsonFromDevFile('resolved-interfaces.json');
    const reference = new Map(entries(jsonContent)) as ApiReferenceType;
    if (!getIsDev()) {
        cachedReference = reference;
    }
    return reference;
}
