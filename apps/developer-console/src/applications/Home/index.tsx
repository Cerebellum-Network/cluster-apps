import { SvgIcon } from '@cluster-apps/ui';

import { Application } from '../types';
import Home from './Home';

const HomeIcon = () => (
  <SvgIcon viewBox="0 0 24 24">
    <path fill="currentColor" d="M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z" />
  </SvgIcon>
);

const application: Application = {
  rootComponent: Home,
  rootPath: 'home',
  title: 'Home',
  navLabel: 'Home',
  description: 'Set up your coding agent, what to ask it for, and the guides to read first',
  icon: <HomeIcon />,
  group: 'home',
  nested: true,
};

export default application;
