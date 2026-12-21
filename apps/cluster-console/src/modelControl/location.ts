/** Where the model-control screens live, and how they point back at the Inference page. */
import type { ModelRef } from '~/api/modelControl';

/** The Inference page with this node's row expanded (`?node=`). */
export const inferenceNodeUrl = (nodeId: string) => `/inference?node=${encodeURIComponent(nodeId)}`;

/** The settings page of one model instance. */
export const settingsUrl = (nodeId: string, m: ModelRef) =>
  `/inference/nodes/${encodeURIComponent(nodeId)}/models/${encodeURIComponent(m.bucket)}/${encodeURIComponent(m.name)}/${encodeURIComponent(m.version)}`;

/** The node id in an Inference page's search string, or null. The page expands that row. */
export function nodeFromSearch(search: string): string | null {
  return new URLSearchParams(search).get('node') || null;
}
