import { afterAll, beforeAll, describe } from 'vitest';

const onV8 = typeof process !== 'undefined' && process.versions?.v8 != null;

/** `describe`, skipped outside a Node/V8 runner, where the {@link useFastPropertiesProbe} natives do not exist. */
export const describeOnV8 = describe.skipIf(!onV8);

/**
 * Returns a probe for whether V8 keeps an object in fast-properties mode (`%HasFastProperties`). Call it in a
 * {@link describeOnV8} body: it enables `--allow-natives-syntax` for that suite only and turns it off afterwards, as
 * V8 flags are process-wide and would otherwise leak into every later test file in the worker.
 */
export function useFastPropertiesProbe(): (o: object) => boolean {
    let probe: ((o: object) => boolean) | undefined;
    let setFlags: ((flags: string) => void) | undefined;

    beforeAll(async () => {
        const [{ setFlagsFromString }, { runInThisContext }] = await Promise.all([
            import('node:v8'),
            import('node:vm'),
        ]);
        setFlags = setFlagsFromString;
        setFlags('--allow-natives-syntax');
        probe = runInThisContext('(o) => %HasFastProperties(o)') as (o: object) => boolean;
    });

    afterAll(() => {
        setFlags?.('--no-allow-natives-syntax');
    });

    return (o) => {
        if (probe == null) throw new Error('useFastPropertiesProbe() is only usable inside its own suite');
        return probe(o);
    };
}
