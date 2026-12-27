import { describe } from 'vitest';

import { testIntegratedModuleCreate } from 'ag-charts-community-test';

import { AgChartsEnterpriseModule } from './integrated';

describe('AgChartsEnterpriseModule', () => {
    testIntegratedModuleCreate(AgChartsEnterpriseModule);
});
