/**
 * Inference Operators: each provider runs its own (one per cloud account), and
 * its hosts API has the paths and bodies of the console backend's old `/cloud`,
 * so `cloud.ts` is used unchanged with a client pointed at the operator.
 */
import { ApiError } from './client';
import type { SessionInfo } from './types';

/** An Inference Operator, as the console backend's `/session` lists it under a provider. */
export interface Operator {
  id: string;
  name: string;
  url: string;
}

/** What an operator's sign-in and `GET /session` return; the roles and cluster of the console session do not apply. */
export type OperatorSessionInfo = Pick<SessionInfo, 'session' | 'account' | 'expires_at'> & {
  operator_id?: string;
  provider_name?: string;
};

/** The operator refused the wallet: it is not one of its members. */
export const isNotMember = (e: unknown): boolean =>
  e instanceof ApiError && e.status === 403 && e.code === 'not_member';
