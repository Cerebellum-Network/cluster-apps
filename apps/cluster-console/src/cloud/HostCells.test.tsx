import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import type { CloudHost, HostAction } from '~/api/cloud';

import { HostActions, HostDetail, isLiveHost, removeWords } from './HostCells';
import type { Cloud } from './useCloud';

const host = (o: Partial<CloudHost> = {}): CloudHost => ({
  id: 'h1',
  provider: 'any',
  offer_id: 'any-offer',
  label: '1 × H100 80GB',
  name: 'h100-1',
  status: 'running',
  node_id: null,
  endpoint: null,
  created_at: '2026-12-01T10:00:00Z',
  expires_at: '2026-12-01T12:00:00Z',
  price_per_hour: 2.4,
  cost_so_far: 4.8,
  preload: null,
  error: null,
  stopped_at: null,
  ran_minutes: 0,
  total_cost: 0,
  key_released: false,
  ...o,
});

const cloud = { api: {}, config: null, now: Date.parse('2026-12-01T11:00:00Z') } as unknown as Cloud;
const buttons = (h: CloudHost) => {
  const html = renderToStaticMarkup(<HostActions host={h} cloud={cloud} onChanged={() => {}} />);
  return (['Extend', 'Stop', 'Start', 'Start again'] as const).filter((l) => html.includes(`aria-label="${l}"`));
};

describe('HostActions', () => {
  const cases: [HostAction[] | undefined, string[]][] = [
    [undefined, []],
    [[], []],
    [['extend', 'remove'], ['Extend']],
    [
      ['extend', 'stop'],
      ['Extend', 'Stop'],
    ],
    [['start', 'remove'], ['Start']],
    [['remove'], []],
    [
      ['extend', 'stop', 'start', 'remove'],
      ['Extend', 'Stop', 'Start'],
    ],
  ];
  it.each(cases)('actions %j render buttons %j', (actions, expected) => {
    expect(buttons(host({ actions }))).toEqual(expected);
  });

  it('infers nothing from the status, provider or offer id', () => {
    expect(buttons(host({ status: 'stopped', actions: undefined, provider: 'nebius', offer_id: 'x:spot' }))).toEqual(
      [],
    );
    expect(buttons(host({ status: 'running', actions: ['remove'], provider: 'nebius' }))).toEqual([]);
  });

  it('always has the menu for Copy node ID', () => {
    expect(renderToStaticMarkup(<HostActions host={host()} cloud={cloud} onChanged={() => {}} />)).toContain(
      'aria-label="More"',
    );
  });
});

describe('removeWords', () => {
  it('says only that the machine is deleted and billing stops for a host without a volume', () => {
    expect(removeWords(host({ status: 'failed' }))).toBe('It deletes the machine and stops billing.');
    expect(removeWords(host({ status: 'stopped' }))).not.toMatch(/volume/i);
  });
  it('adds the cost so far for a running host', () => {
    expect(removeWords(host({ status: 'running', cost_so_far: 4.8 }))).toBe(
      'It deletes the machine and stops billing. It cost $4.80 so far.',
    );
    expect(isLiveHost(host({ status: 'running' }))).toBe(true);
    expect(isLiveHost(host({ status: 'failed' }))).toBe(false);
  });
  it('mentions the weights volume only when the host has one', () => {
    expect(removeWords(host({ status: 'stopped', volume_id: 'vol-9' }))).toContain('vol-9');
  });
});

describe('HostDetail', () => {
  it('shows the stopped note and frozen run only for a stopped host', () => {
    const stopped = renderToStaticMarkup(
      <HostDetail
        h={host({ status: 'stopped', stopped_at: '2026-12-01T11:00:00Z', ran_minutes: 65, total_cost: 5 })}
      />,
    );
    expect(stopped).toContain('This host is stopped');
    expect(stopped).toContain('Ran');
    const running = renderToStaticMarkup(<HostDetail h={host()} />);
    expect(running).not.toContain('This host is stopped');
    expect(running).not.toContain('Ran');
  });
  it('shows the weights volume only when the host has one, and no weights text otherwise', () => {
    expect(renderToStaticMarkup(<HostDetail h={host({ volume_id: 'vol-9' })} />)).toContain('vol-9');
    expect(renderToStaticMarkup(<HostDetail h={host()} />)).not.toMatch(/weights volume/i);
    expect(renderToStaticMarkup(<HostDetail h={host({ status: 'stopped' })} />)).not.toMatch(/weights volume/i);
  });
});
