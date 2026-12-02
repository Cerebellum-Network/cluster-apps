import { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Box, Logo, Stack, Typography } from '@cluster-apps/ui';
import { Button, Menu, MenuItem, Tooltip } from '@mui/material';

import type { ChainSnapshot } from '~/api/types';
import { shortKey } from '~/format';
import { useView } from '~/hooks/useView';
import { nodeCounts } from '~/pages/nodeModel';
import { areaOf, homeOf, loadRole, providersOf, roleAreas, saveRole, type Area } from '~/session/role';
import { useSession } from '~/session/SessionProvider';

import { color, hairline } from './ui';

interface NavItem {
  to: string;
  label: string;
}

/** The screens with data, in the canvas's order (Side, n1). Screens with no source are listed on Data sources. */
const MANAGE: NavItem[] = [
  { to: '/', label: 'Overview' },
  { to: '/nodes', label: 'Nodes' },
  { to: '/customers', label: 'Customers' },
  { to: '/revenue', label: 'Revenue' },
];

/** One entry per service the cluster runs; each page shows its use of each node. */
const SERVICES: NavItem[] = [
  { to: '/storage', label: 'Storage' },
  { to: '/delivery', label: 'Delivery' },
  { to: '/inference', label: 'Inference' },
  { to: '/sandboxes', label: 'Sandboxes' },
];

/** What the Provider pages tell the shell: how many nodes the sidebar header counts. */
export interface ShellContext {
  setNodeCount: (n: number) => void;
}

/** The Provider area's menu; what is not built yet is greyed with a "later" tag. */
const PROVIDE: NavItem[] = [
  { to: '/provider/nodes', label: 'My nodes' },
  { to: '/provider/add', label: 'Add a machine' },
];
const PROVIDE_LATER = ['Performance', 'Cluster', 'Earnings', 'Votes', 'Find clusters'];

function Later({ label }: { label: string }) {
  return (
    <Stack
      direction="row"
      alignItems="center"
      justifyContent="space-between"
      aria-disabled
      sx={{ height: 34, padding: '0 12px', fontSize: 14, fontWeight: 500, color: color.textTertiary }}
    >
      {label}
      <Typography component="span" sx={{ fontSize: 11 }}>
        later
      </Typography>
    </Stack>
  );
}

function Item({ to, label }: NavItem) {
  return (
    <Box
      component={NavLink}
      to={to}
      end={to === '/'}
      sx={{
        display: 'flex',
        alignItems: 'center',
        height: 34,
        padding: '0 12px',
        borderRadius: '8px',
        textDecoration: 'none',
        fontSize: 14,
        fontWeight: 500,
        color: color.text,
        '&:hover': { backgroundColor: color.grid },
        '&.active': { backgroundColor: color.surface, fontWeight: 700, boxShadow: `inset 0 0 0 1px ${color.border}` },
        '&:focus-visible': { outline: `2px solid ${color.primary}`, outlineOffset: '-2px' },
      }}
    >
      {label}
    </Box>
  );
}

function Group({ label, items }: { label?: string; items: NavItem[] }) {
  return (
    <Stack spacing={0.25}>
      {label && (
        <Typography sx={{ fontSize: 12.5, fontWeight: 600, color: color.textTertiary, padding: '4px 12px 2px' }}>
          {label}
        </Typography>
      )}
      {items.map((i) => (
        <Item key={i.to} {...i} />
      ))}
    </Stack>
  );
}

/** The cluster, and its nodes counted the way they are: machines and compute identities, never one total. */
function ClusterCard() {
  const { info } = useSession();
  const chain = useView<ChainSnapshot>('/chain', undefined, 60_000);
  const c = chain.data ? nodeCounts(chain.data.nodes) : null;
  return (
    <Tooltip title={info?.cluster.id ? `Cluster ${info.cluster.id}` : ''} placement="right">
      <Box sx={{ padding: '12px 14px', border: hairline, borderRadius: '12px', backgroundColor: color.surface }}>
        <Typography sx={{ fontSize: 14, fontWeight: 700 }}>
          {info?.cluster.name || shortKey(info?.cluster.id)}
        </Typography>
        <Stack direction="row" alignItems="center" spacing={0.75} sx={{ marginTop: '4px' }}>
          <Box
            aria-hidden
            sx={{
              width: 7,
              height: 7,
              borderRadius: '50%',
              backgroundColor: chain.error ? color.warning : color.success,
            }}
          />
          <Typography sx={{ fontSize: 12.5, color: color.textSecondary }}>
            {chain.error
              ? 'Couldn’t read the blockchain'
              : c
                ? `${c.machines} nodes · ${c.compute} compute identities`
                : 'Reading the blockchain…'}
          </Typography>
        </Stack>
      </Box>
    </Tooltip>
  );
}

const ROLE_WORDS: Record<Area, string> = { manager: 'Manager', provider: 'Provider' };

/** Role | Manager ▾: shown only to a wallet with both roles. Each row says what the role does. */
function RoleSwitch({ active, providers }: { active: Area; providers: number }) {
  const navigate = useNavigate();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const rows: [Area, string][] = [
    ['manager', 'manage clusters · 1 you manage'],
    ['provider', `run nodes · ${providers} ${providers === 1 ? 'provider' : 'providers'}`],
  ];
  return (
    <>
      <Button
        size="small"
        variant="outlined"
        color="secondary"
        aria-haspopup="menu"
        aria-expanded={!!anchor}
        onClick={(e) => setAnchor(e.currentTarget)}
        sx={{ height: 30, fontSize: 12.5, gap: 0.75, textTransform: 'none' }}
      >
        <Box component="span" sx={{ color: color.textSecondary }}>
          Role
        </Box>
        <b>{ROLE_WORDS[active]}</b> ▾
      </Button>
      <Menu
        anchorEl={anchor}
        open={!!anchor}
        onClose={() => setAnchor(null)}
        slotProps={{ paper: { sx: { width: 280 } } }}
      >
        {rows.map(([area, sub]) => (
          <MenuItem
            key={area}
            role="menuitemradio"
            aria-checked={area === active}
            selected={area === active}
            onClick={() => {
              setAnchor(null);
              saveRole(area);
              if (area !== active) navigate(homeOf(area));
            }}
            sx={{ alignItems: 'flex-start', gap: 1.25, whiteSpace: 'normal' }}
          >
            <Box
              aria-hidden
              sx={{
                width: 14,
                height: 14,
                marginTop: '3px',
                flexShrink: 0,
                borderRadius: '50%',
                boxSizing: 'border-box',
                border: area === active ? `4px solid ${color.primary}` : `1.5px solid ${color.textTertiary}`,
              }}
            />
            <Box>
              <Typography sx={{ fontSize: 13, fontWeight: 600 }}>{ROLE_WORDS[area]}</Typography>
              <Typography sx={{ fontSize: 11.5, color: color.textSecondary }}>{sub}</Typography>
            </Box>
          </MenuItem>
        ))}
      </Menu>
    </>
  );
}

export function Shell() {
  const { info, signOut } = useSession();
  const { pathname } = useLocation();
  const areas = roleAreas(info, loadRole());
  const area = areaOf(pathname);
  const byConfig = areas.manager && info?.manager_source === 'backend_config';
  const providers = providersOf(info);
  const [nodeCount, setNodeCount] = useState<number | null>(null);
  return (
    <Box sx={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', backgroundColor: color.page }}>
      <Box
        component="header"
        sx={{
          height: 56,
          flexShrink: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 20px 0 24px',
          backgroundColor: color.surface,
          borderBottom: hairline,
        }}
      >
        <Logo>
          <Typography sx={{ fontSize: 15, fontWeight: 700, lineHeight: 1.15 }}>Cluster Console</Typography>
          <Typography sx={{ fontSize: 12, color: color.textTertiary, lineHeight: 1.2 }}>
            Powered by Cere Network
          </Typography>
        </Logo>
        <Stack direction="row" spacing={2} alignItems="center">
          {areas.switcher && <RoleSwitch active={area} providers={providers.length} />}
          <Tooltip
            title={
              byConfig
                ? `${info?.account ?? ''} — devnet only: a manager because the console backend's EXTRA_MANAGERS lists this account, not because the blockchain says so.`
                : (info?.account ?? '')
            }
          >
            <Stack alignItems="flex-end" sx={{ lineHeight: '16px' }}>
              <Typography sx={{ fontSize: 13, fontWeight: 600 }}>{shortKey(info?.account)}</Typography>
              {byConfig && (
                <Typography sx={{ fontSize: 12, color: color.warning }}>Manager · set by backend config</Typography>
              )}
            </Stack>
          </Tooltip>
          <Button size="small" variant="text" color="secondary" onClick={signOut}>
            Sign out
          </Button>
        </Stack>
      </Box>
      <Box sx={{ display: 'flex', flex: 1, minHeight: 0 }}>
        <Box
          component="nav"
          aria-label="Main"
          sx={{
            width: 228,
            flexShrink: 0,
            backgroundColor: color.inset,
            borderRight: hairline,
            padding: '16px 12px',
            display: { xs: 'none', md: 'flex' },
            flexDirection: 'column',
            gap: 2.5,
          }}
        >
          {area === 'manager' ? (
            <>
              <ClusterCard />
              <Group items={MANAGE} />
              <Group label="Services" items={SERVICES} />
              <Box sx={{ marginTop: 'auto', paddingTop: 1, borderTop: hairline }}>
                <Group items={[{ to: '/sources', label: 'Data sources' }]} />
              </Box>
            </>
          ) : (
            <>
              <Box sx={{ padding: '8px 12px' }}>
                <Typography sx={{ fontSize: 14, fontWeight: 700 }}>My nodes</Typography>
                {nodeCount !== null && (
                  <Typography sx={{ fontSize: 12.5, color: color.textSecondary }}>
                    {nodeCount} {nodeCount === 1 ? 'node' : 'nodes'}
                  </Typography>
                )}
              </Box>
              <Stack spacing={0.25}>
                {PROVIDE.map((i) => (
                  <Item key={i.to} {...i} />
                ))}
                {PROVIDE_LATER.map((l) => (
                  <Later key={l} label={l} />
                ))}
              </Stack>
              <Typography
                sx={{
                  marginTop: 'auto',
                  padding: '10px 12px 0',
                  borderTop: hairline,
                  fontSize: 12.5,
                  color: color.textSecondary,
                }}
              >
                Signing as: {providers.map((p) => p.name).join(', ')}
              </Typography>
            </>
          )}
        </Box>
        <Box component="main" sx={{ flex: 1, minWidth: 0, padding: { xs: '20px 16px 32px', md: '26px 32px 40px' } }}>
          <Box sx={{ maxWidth: 1440, margin: '0 auto' }}>
            <Outlet context={{ setNodeCount } satisfies ShellContext} />
          </Box>
        </Box>
      </Box>
    </Box>
  );
}
