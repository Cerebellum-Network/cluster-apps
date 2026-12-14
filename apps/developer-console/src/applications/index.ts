import { Application } from './types';

import start from './Start';
import billing from './Billing';
import contentDelivery from './ContentDelivery';
import contentStorage from './ContentStorage';
import inference from './Inference';
import sandboxes from './Sandboxes';
import agents from './Agents';
import accessTokens from './AccessTokens';

// Home is the landing page (set up a coding agent, what to ask it, the first
// guides); the Router uses applications[0] as the index route. Agents are
// experimental: always in the nav, labelled so there and on every Agents page.
const applications: Application[] = [
  start,
  inference,
  sandboxes,
  agents,
  contentStorage,
  contentDelivery,
  billing,
  accessTokens,
];

export * from './types';

export default applications;
