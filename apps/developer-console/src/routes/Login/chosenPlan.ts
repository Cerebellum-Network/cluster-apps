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
