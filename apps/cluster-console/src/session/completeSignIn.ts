import type { OperatorOutcome } from '~/api/signIn';

import type { OperatorSessions } from './operatorSessions';

/**
 * What a finished one-click sign-in keeps. The console session goes first: it
 * vouches for the operator sessions, and storing a console session for an
 * account with no stored console session clears every operator token (they
 * belong to the wallet that made them). Operator tokens saved before it would
 * be wiped at once, and each provider section would ask to sign in again.
 */
export function completeSignIn(adoptConsole: () => void, sessions: OperatorSessions, operators: OperatorOutcome[]) {
  adoptConsole();
  sessions.record(operators);
}
