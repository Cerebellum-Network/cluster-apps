import { inferenceDomainOf, serviceUrl } from '~/cluster/clusterDomain';
import type { AgentDefinition } from '~/compute/agentDefinition';
import { credentialsFor, ruleCredentials } from '~/compute/credentials';
import type { SecretSummary } from '~/compute/types';

/** The secrets a definition's run needs: the model's credential and every egress rule's (named or per request). */
export function neededSecrets(def: AgentDefinition): string[] {
  const names = [def.model.credential, ...(def.egress?.allow ?? []).flatMap(ruleCredentials)];
  return [...new Set(names.filter((n): n is string => !!n))];
}

/**
 * Those that resolve nowhere for a run of this agent, neither the agent's secrets nor the bucket's (`all` is
 * `GET /v1/secrets`): a create naming them is refused with 400 `unknown_credential`.
 */
export function missingSecrets(def: AgentDefinition, all: SecretSummary[] | undefined): string[] {
  const have = credentialsFor(all, { agent: def.name });
  if (!have) return [];
  return neededSecrets(def).filter((n) => !have.some((s) => s.name === n));
}

/** The Agents tab: every agent (definition) in the wallet's storage buckets. */
export const AGENTS_PATH = '/agents/list';
export const NEW_AGENT_PATH = `${AGENTS_PATH}/new`;
/** An agent's page; `/edit` after it is its form, `?tab=egress` its network rules and credentials. */
export const agentPath = (bucket: string, name: string) =>
  `${AGENTS_PATH}/${encodeURIComponent(bucket)}/${encodeURIComponent(name)}`;

/**
 * The Developer Console of the cluster whose inference API a model's base URL is on, or null for any other URL. Every
 * cluster has one domain: its inference API is `https://api.<domain>/inference` (the Anthropic-compatible base URL
 * `…/inference/anthropic`) and its console
 * `https://developer.<domain>` (src/cluster/clusterDomain.ts). A definition may still name the older
 * `https://inference-gateway.<domain>/…`, which is the same cluster's.
 */
export function consoleForModel(baseUrl: string): string | null {
  return serviceUrl(inferenceDomainOf(baseUrl), 'developer') || null;
}

const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
};

/**
 * Whether a model at `baseUrl` is on this console's own inference API (`inferenceApiUrl`, `https://api.<domain>/inference`),
 * which takes this console's COMPUTE token for the bucket as its key (and bills the calls to the same bucket): a base
 * URL on the same cluster domain, in the current form or the older one, or, for an inference API that names no
 * cluster domain (a gateway on localhost), on the same host.
 */
export function onConsoleGateway(baseUrl: string, inferenceApiUrl: string): boolean {
  const ours = inferenceDomainOf(inferenceApiUrl);
  if (ours) return inferenceDomainOf(baseUrl) === ours;
  const host = hostOf(baseUrl);
  return !!host && host === hostOf(inferenceApiUrl);
}

/** What a secret a definition names is for, and where its value comes from when that can be told. */
export type SecretPurpose =
  | {
      kind: 'model';
      name: string;
      model: string;
      baseUrl: string;
      host: string;
      /** The model is on this console's own inference API: it takes this console's token as the key. */
      sameConsole: boolean;
      /** The console of the model's cluster, when it is the inference API of another cluster. */
      console: string | null;
    }
  | {
      kind: 'rule';
      name: string;
      hosts: string[];
      /** Where the value comes from, for a service the console knows (GitHub). */
      source: { what: string; url: string } | null;
    };

/** Where a credential for these hosts comes from, for the services the examples use (as the CLI says it). */
export function credentialSource(hosts: string[]): { what: string; url: string } | null {
  if (hosts.some((h) => h === 'api.github.com' || h === 'github.com'))
    return {
      what: 'a GitHub fine-grained personal access token with read-only access, to public repositories or to the ones the agent reads (not your gh login’s token, which carries all its scopes)',
      url: 'https://github.com/settings/personal-access-tokens/new',
    };
  return null;
}

export function secretPurpose(def: AgentDefinition, name: string, inferenceApiUrl: string): SecretPurpose {
  if (name === def.model.credential) {
    const host = hostOf(def.model.base_url);
    const sameConsole = onConsoleGateway(def.model.base_url, inferenceApiUrl);
    return {
      kind: 'model',
      name,
      model: def.model.model,
      baseUrl: def.model.base_url,
      host,
      sameConsole,
      console: sameConsole ? null : consoleForModel(def.model.base_url),
    };
  }
  const hosts = [...new Set((def.egress?.allow ?? []).filter((r) => r.credential === name).map((r) => r.host))];
  return { kind: 'rule', name, hosts, source: credentialSource(hosts) };
}
