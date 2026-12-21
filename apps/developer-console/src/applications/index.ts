import { Application } from './types';

import home from './Home';
import billing from './Billing';
import contentDelivery from './ContentDelivery';
import contentStorage from './ContentStorage';
import inference from './Inference';
import sandboxes from './Sandboxes';
import accessTokens from './AccessTokens';

// Home is the landing page (set up a coding agent, what to ask it, the first
// guides); the Router uses applications[0] as the index route. Agents are out
// of the console for the Dragon 2 launch: a coding agent runs agents in
// sandboxes, and Sandboxes shows them.
const applications: Application[] = [
  home,
  inference,
  sandboxes,
  contentStorage,
  contentDelivery,
  billing,
  accessTokens,
];

export * from './types';

export default applications;
