import type { Part, PricedSandboxes } from './useMonthUsage';
import type { InferenceUsage } from './usage';

/**
 * Used: inference plus sandboxes, once both are read. A part this network
 * doesn't have adds nothing and is named. A sandboxes part that failed (no
 * access, gateway down) counts as $0 so the inference dollars still show; its
 * row carries the error. A failed inference read blanks the total.
 */
export function usedOf(
  inference: Part<InferenceUsage & { from: string | null }>,
  sandboxes: Part<PricedSandboxes>,
): Part<{ usd: number; without: string[]; from: string | null }> {
  if (inference.kind === 'error') return inference;
  if (inference.kind === 'loading' || sandboxes.kind === 'loading') return { kind: 'loading' };
  const sandboxesUsd = sandboxes.kind === 'ready' ? sandboxes.data.usd : 0;
  if (inference.kind !== 'ready' && sandboxes.kind !== 'ready') return inference;
  const ready = [inference, sandboxes].filter((p) => p.kind === 'ready');
  return {
    kind: 'ready',
    data: {
      usd: (inference.kind === 'ready' ? inference.data.usd : 0) + sandboxesUsd,
      without: [
        ...(inference.kind === 'unavailable' ? ['inference'] : []),
        ...(sandboxes.kind === 'unavailable' ? ['sandboxes'] : []),
      ],
      from: inference.kind === 'ready' ? inference.data.from : null,
    },
    at: Math.max(...ready.map((p) => (p.kind === 'ready' ? p.at : 0))),
  };
}
