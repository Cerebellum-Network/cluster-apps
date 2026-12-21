import { useEffect, useState } from 'react';

import { getEngineSchema, type EngineSchema } from '~/api/modelControl';
import { useSession } from '~/session/SessionProvider';

import { EMPTY_SCHEMA } from './engineSchema';

/**
 * The engine's schema from its node: the empty schema until it is read, or when
 * the node cannot give it (an older node): the editors then take free text.
 * `ready` is false while the first read is under way.
 */
export function useEngineSchema(
  nodeId: string,
  framework: string | undefined,
): { schema: EngineSchema; ready: boolean } {
  const { api } = useSession();
  const key = `${nodeId}/${framework ?? ''}`;
  const [state, setState] = useState<{ key: string; schema: EngineSchema } | null>(null);
  useEffect(() => {
    if (!framework) return;
    const ctl = new AbortController();
    getEngineSchema(api, nodeId, framework, ctl.signal)
      .then((schema) => !ctl.signal.aborted && setState({ key, schema }))
      .catch(() => !ctl.signal.aborted && setState({ key, schema: EMPTY_SCHEMA }));
    return () => ctl.abort();
  }, [api, nodeId, framework, key]);
  const mine = state?.key === key ? state.schema : null;
  return { schema: mine ?? EMPTY_SCHEMA, ready: !framework || mine !== null };
}
