import { PropsWithChildren, ReactNode, useEffect, useRef } from 'react';
import { observer } from 'mobx-react-lite';
import { isMobile } from 'react-device-detect';
import { useLocation } from 'react-router-dom';
import { Box, styled, MobileOverlay } from '@cluster-apps/ui';

import { DDC_CLUSTER_NAME } from '~/constants';
import { AppHeader } from '../AppHeader';
import { AccountBarStrip } from '../AccountBarStrip';
import { color } from '~/theme/tokens';
import { useApplicationTour } from '~/components/ApplicationTour';

export type HomeLayoutProps = PropsWithChildren<{
  /** Sidebar navigation. */
  rightElement?: ReactNode;
  /** Extra header controls, left of the account menu (Docs / Discord). */
  headerRight?: ReactNode;
}>;

/**
 * The app shell: exactly one viewport tall and never scrolled itself, so the
 * money bar and header stay at the top and the sidebar stays put; only the
 * page canvas (`Content`) scrolls. `dvh` so mobile browser chrome doesn't hide
 * the bottom of it.
 */
const Shell = styled(Box)(() => ({
  display: 'flex',
  flexDirection: 'column',
  height: '100dvh',
  minWidth: 800,
  overflow: 'hidden',
}));

const Top = styled(Box)(() => ({
  flexShrink: 0,
}));

/** Content row below the header: grouped sidebar + page canvas, filling the rest. */
const Sheet = styled(Box)(() => ({
  display: 'flex',
  flexDirection: 'row',
  flex: 1,
  minHeight: 0,
}));

const SidebarNav = styled('nav')(() => ({
  width: 248,
  flexShrink: 0,
  overflowY: 'auto',
  backgroundColor: color.inset,
  borderRight: `1px solid ${color.border}`,
  padding: '20px 12px',
}));

const Content = styled('main')(() => ({
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  overflowY: 'auto',
  backgroundColor: color.page,
  padding: '24px 32px',
}));

const HomeLayout = ({ children, rightElement, headerRight }: HomeLayoutProps) => {
  const { hideTour } = useApplicationTour();
  const { pathname } = useLocation();
  const content = useRef<HTMLElement>(null);

  // The canvas is the scroll container now, not the window: a new page starts at its top.
  useEffect(() => {
    content.current?.scrollTo?.({ top: 0 });
  }, [pathname]);

  return (
    <Shell>
      <Top data-tour="account" onClick={hideTour}>
        <AccountBarStrip />
        <AppHeader right={headerRight} />
      </Top>
      <Sheet>
        {rightElement && <SidebarNav aria-label="Main">{rightElement}</SidebarNav>}
        <Content ref={content}>{children}</Content>
      </Sheet>
      {isMobile && (
        <MobileOverlay
          title={DDC_CLUSTER_NAME || 'Developer Console'}
          discordLabel={DDC_CLUSTER_NAME ? `Join ${DDC_CLUSTER_NAME} on Discord` : 'Join us on Discord'}
        />
      )}
    </Shell>
  );
};

export default observer(HomeLayout);
