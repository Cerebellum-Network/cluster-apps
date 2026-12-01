/**
 * The "Load a model" picker. There is no registry list endpoint; what exists is
 * what the nodes report: a resource agent lists the whole catalogue it can
 * fetch, as `pending` models, next to the loaded ones. `GET /nodes` carries
 * those, so the picker offers the union of the models any node reports.
 * A model nobody reports can still be typed as `bucket/name/version`.
 */
import type { ModelRef } from '~/api/modelControl';
import type { NodeView } from '~/api/types';

export interface CatalogModel extends ModelRef {
  key: string;
  /** Where it is known and in what state. */
  on: Array<{ node: string; status: string }>;
}

export const refKey = (m: ModelRef) => `${m.bucket}/${m.name}/${m.version}`;

const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

/** `1338/glm-5.3/v2` as a model, or null (same rules as the backend's route check). */
export function parseModelRef(text: string): ModelRef | null {
  const parts = text.trim().split('/');
  if (parts.length !== 3) return null;
  const [bucket, name, version] = parts;
  if (!/^\d+$/.test(bucket) || Number(bucket) === 0) return null;
  if (!NAME.test(name) || !NAME.test(version)) return null;
  return { bucket: String(Number(bucket)), name, version };
}

/** Every model any node reports, once, with where it is. Sorted by name, newest version first. */
export function collectModels(nodes: NodeView[]): CatalogModel[] {
  const byKey = new Map<string, CatalogModel>();
  for (const n of nodes) {
    for (const m of n.inference?.models ?? []) {
      const key = refKey(m);
      const e = byKey.get(key) ?? { bucket: m.bucket, name: m.name, version: m.version, key, on: [] };
      e.on.push({ node: n.id, status: m.status });
      byKey.set(key, e);
    }
  }
  return Array.from(byKey.values()).sort(
    (a, b) =>
      a.name.localeCompare(b.name) ||
      b.version.localeCompare(a.version, undefined, { numeric: true }) ||
      a.bucket.localeCompare(b.bucket, undefined, { numeric: true }),
  );
}

/** Models matching every word of the query, in any of bucket, name, version. */
export function filterModels<T extends ModelRef>(models: T[], query: string): T[] {
  const words = query
    .toLowerCase()
    .split(/[\s/]+/)
    .filter(Boolean);
  if (words.length === 0) return models;
  return models.filter((m) => {
    const hay = `${m.bucket}/${m.name}/${m.version}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

export interface Availability {
  loadable: boolean;
  /** Why not, in the user's words. */
  reason?: string;
  /** State on this node, when it reports the model. */
  status?: string;
}

/** Whether a model can be loaded on this node: the backend refuses one it already holds. */
export function availabilityOn(model: CatalogModel | null, nodeId: string): Availability {
  const here = model?.on.find((o) => o.node === nodeId);
  if (!here) return { loadable: true };
  if (here.status === 'pending' || here.status === 'error') return { loadable: true, status: here.status };
  return {
    loadable: false,
    status: here.status,
    reason: `Already ${here.status} on this node. Change it from its Settings.`,
  };
}

export interface PickerOption extends CatalogModel {
  /** Typed in, not reported by any node. */
  typed?: boolean;
}

/** The options for a query: matches first, plus the typed ref when nobody reports it. */
export function pickerOptions(models: CatalogModel[], query: string): PickerOption[] {
  const out: PickerOption[] = filterModels(models, query);
  const typed = parseModelRef(query);
  if (typed && !models.some((m) => m.key === refKey(typed))) {
    out.push({ ...typed, key: refKey(typed), on: [], typed: true });
  }
  return out;
}
