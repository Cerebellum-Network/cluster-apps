import { Layout as UiLayout, LayoutProps as UiLayoutProps } from '@cluster-apps/ui';

export type LayoutProps = UiLayoutProps;

const Layout = (props: LayoutProps) => <UiLayout {...props} title="Developer Console" />;

export default Layout;
