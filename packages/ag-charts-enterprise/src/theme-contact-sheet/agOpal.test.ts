import { setupEnterpriseModules } from '../setup';
import { describeThemeContactSheet } from '../test/themeContactSheet';

setupEnterpriseModules();

describeThemeContactSheet('ag-opal', { background: '#ffffff', firstLineStroke: '#346cae' });
