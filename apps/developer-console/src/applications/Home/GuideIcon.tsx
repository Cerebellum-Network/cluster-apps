import { Box } from '@cluster-apps/ui';

import { color } from '~/theme/tokens';
import type { GuideId } from './guides';

/** The guides' icons, as in the mockup: a chat bubble for models, a robot for agents. */
const PATHS: Record<GuideId, JSX.Element> = {
  inference: (
    <>
      <path d="M4 5h16v11H9l-5 4z" />
      <path d="M8 9.5h8M8 12.5h5" />
    </>
  ),
  agent: (
    <>
      <rect x="4" y="7" width="16" height="12" rx="3" />
      <path d="M12 3v4M9 12.5h.01M15 12.5h.01M9.5 16h5" />
    </>
  ),
};

export const GuideIcon = ({ id, size = 40 }: { id: GuideId; size?: number }) => (
  <Box
    aria-hidden
    sx={{
      width: size,
      height: size,
      flexShrink: 0,
      borderRadius: '10px',
      backgroundColor: color.primaryTint,
      color: color.primary,
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
    }}
  >
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {PATHS[id]}
    </svg>
  </Box>
);
