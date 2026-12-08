const KEY = 'console.chosenPlan';

/** The plan picked before sign-in, kept across a sign-in that redirects or reloads the page. */
export function rememberPlan(id: string): void {
  try {
    sessionStorage.setItem(KEY, id);
  } catch {
    /* storage blocked: the in-memory choice still works without a reload */
  }
}

export function recalledPlan(): string | null {
  try {
    return sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function forgetPlan(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* nothing stored */
  }
}

const TRY_KEY = 'console.tryTarget';

/**
 * Where "Get started" / "Try it" sends the user after sign-in, kept across a
 * sign-in that reloads the page: a model id, or '' for Inference in general.
 */
export function rememberTry(modelId: string): void {
  try {
    sessionStorage.setItem(TRY_KEY, modelId);
  } catch {
    /* storage blocked: the in-memory choice still works without a reload */
  }
}

export function recalledTry(): string | null {
  try {
    return sessionStorage.getItem(TRY_KEY);
  } catch {
    return null;
  }
}

export function forgetTry(): void {
  try {
    sessionStorage.removeItem(TRY_KEY);
  } catch {
    /* nothing stored */
  }
}
