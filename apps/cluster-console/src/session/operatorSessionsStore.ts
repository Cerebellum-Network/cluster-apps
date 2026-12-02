import { OperatorSessions } from './operatorSessions';

/** The tab's operator sessions: one registry, so every page reads the same tokens. */
export const operatorSessions = new OperatorSessions();
