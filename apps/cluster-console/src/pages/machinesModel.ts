import type { MyMachines, ProviderInvite } from '~/api/join';
import type { Tone } from '~/components/ui';
import { shortKey } from '~/format';

import { hoursSince } from './providerModel';

/**
 * The provider's own machines (T30) on My nodes: one row per invite that
 * brought one in, and what the header offers next.
 */

export interface MachineRow {
  id: string;
  name: string;
  host: string;
  hardware: string;
  status: [Tone, string];
  /** The last report, ISO; null before the first. */
  lastReport: string | null;
  /** Still connecting: the connect page continues it. */
  connecting: boolean;
  /** The provider took this invite itself, for another machine. */
  byProvider: boolean;
  /** In the cluster (online or not): the provider may take it out. */
  canLeave: boolean;
  /** Hours reported in per UTC day (My machines only), and when it first reported. */
  reported?: { days: { day: string; hours: number }[]; since: string };
}

function status(inv: ProviderInvite): [Tone, string] {
  const stage = inv.join?.stage ?? 'none';
  if (inv.status === 'revoked') {
    // Until the cluster has removed the node it is still on its way out.
    if (stage === 'leaving' || stage === 'joined') return ['warning', 'Leaving'];
    return inv.left_at ? ['neutral', 'Left'] : ['neutral', 'Removed'];
  }
  if (inv.status === 'expired') return ['neutral', 'Expired'];
  if (stage === 'joined')
    return inv.machine && !inv.machine.online ? ['danger', 'Offline'] : ['success', 'In the cluster'];
  if (stage === 'leaving') return ['warning', 'Leaving'];
  if (stage === 'left') return ['neutral', 'Left'];
  if (!inv.machine) return ['primary', 'Waiting for the command'];
  return ['primary', 'Connecting'];
}

export function machineRows(list: ProviderInvite[]): MachineRow[] {
  return list
    .filter((inv) => inv.machine || inv.status !== 'revoked') // a revoked invite that never got a machine is noise
    .map((inv) => {
      const m = inv.machine;
      const hw = m?.report.hardware;
      const st = status(inv);
      return {
        id: inv.id,
        name: m ? `node ${shortKey(m.node_key)}` : 'New machine',
        host: m?.report.host ?? '—',
        hardware: hw
          ? [
              `${hw.cpus} cores`,
              hw.memory_mb > 0 && `${Math.round(hw.memory_mb / 1024)} GB`,
              `${hw.disk_free_gb} GB free`,
              ...(hw.gpus ?? []),
            ]
              .filter(Boolean)
              .join(' · ')
          : '—',
        status: st,
        lastReport: m?.last_report_at ?? null,
        connecting: st[1] === 'Connecting' || st[1] === 'Waiting for the command',
        byProvider: !!inv.by_provider,
        canLeave: inv.status !== 'revoked' && inv.status !== 'expired' && inv.join?.stage === 'joined',
        reported:
          m?.reported_days && hoursSince(m) && inv.status !== 'revoked' && inv.join?.stage === 'joined'
            ? { days: m.reported_days, since: hoursSince(m)! }
            : undefined,
      };
    });
}

/** What the header button does: continue the machine in progress, connect another, or say the limit. */
export type NextMachine = { kind: 'continue' } | { kind: 'add' } | { kind: 'limit'; max: number } | { kind: 'none' };

export function nextMachine(all: MyMachines | null): NextMachine {
  if (!all || all.invites.length === 0) return { kind: 'none' };
  if (machineRows(all.invites).some((r) => r.connecting)) return { kind: 'continue' };
  if (all.can_add) return { kind: 'add' };
  const live = all.invites.filter((i) => i.status !== 'revoked' && i.status !== 'expired').length;
  return live >= all.max ? { kind: 'limit', max: all.max } : { kind: 'none' };
}
