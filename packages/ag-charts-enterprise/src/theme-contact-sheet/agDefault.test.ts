import { setupEnterpriseModules } from '../setup';
import { describeThemeContactSheet } from '../test/themeContactSheet';

setupEnterpriseModules();

describeThemeContactSheet('ag-default', { background: '#ffffff', firstLineStroke: '#5090dc' });
