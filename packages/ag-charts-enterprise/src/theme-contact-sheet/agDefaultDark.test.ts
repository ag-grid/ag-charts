import { setupEnterpriseModules } from '../setup';
import { describeThemeContactSheet } from '../test/themeContactSheet';

setupEnterpriseModules();

describeThemeContactSheet('ag-default-dark', { background: '#192232', firstLineStroke: '#5090dc' });
