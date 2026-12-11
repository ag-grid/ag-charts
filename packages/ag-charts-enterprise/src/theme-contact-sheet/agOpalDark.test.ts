import { setupEnterpriseModules } from '../setup';
import { describeThemeContactSheet } from '../test/themeContactSheet';

setupEnterpriseModules();

describeThemeContactSheet('ag-opal-dark', { background: '#000000', firstLineStroke: '#7acdff' });
