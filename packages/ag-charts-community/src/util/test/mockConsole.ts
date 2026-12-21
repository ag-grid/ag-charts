import { afterEach } from 'vitest';

import { ambientLog } from 'ag-charts-core';
import * as agChartsTest from 'ag-charts-test';

export function setupMockConsole(opts?: { debugShowOutput?: boolean; includeAllLevels?: boolean }) {
    agChartsTest.setupMockConsole(opts?.debugShowOutput, { includeAllLevels: opts?.includeAllLevels ?? false });

    afterEach(() => {
        ambientLog.reset();
    });
}

const { expectErrorsCalls, expectWarningMessages, expectWarningsCalls, resetMockConsole, takeWarningMessages } =
    agChartsTest;
export { expectErrorsCalls, expectWarningMessages, expectWarningsCalls, resetMockConsole, takeWarningMessages };
