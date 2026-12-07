/**
 * Optional Cloudflare Turnstile on registration. With no site key (the default)
 * nothing loads and `turnstileToken` resolves null, so registration is unchanged.
 * With a key, the Turnstile script loads on first use and an invisible widget
 * (managed mode) yields a token, which register sends as `X-Turnstile-Token`.
 */
export const TURNSTILE_SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js';

interface TurnstileApi {
  render(container: HTMLElement, opts: Record<string, unknown>): string;
  execute(widgetId: string): void;
  remove(widgetId: string): void;
}
const api = (): TurnstileApi | undefined => (window as { turnstile?: TurnstileApi }).turnstile;

let loading: Promise<TurnstileApi> | null = null;

function loadScript(): Promise<TurnstileApi> {
  const loaded = api();
  if (loaded) return Promise.resolve(loaded);
  loading ??= new Promise<TurnstileApi>((resolve, reject) => {
    const ready = () => (api() ? resolve(api() as TurnstileApi) : reject(new Error('Turnstile did not initialise')));
    const s = document.createElement('script');
    s.src = TURNSTILE_SCRIPT;
    s.async = true;
    s.onload = ready;
    s.onerror = () => reject(new Error('Turnstile script failed to load'));
    document.head.appendChild(s);
  });
  // Only a load in flight is shared; once settled, `window.turnstile` answers, and a failed load is retried.
  const settled = () => (loading = null);
  loading.then(settled, settled);
  return loading;
}

/**
 * A fresh Turnstile token, or null when no site key is set or the challenge
 * could not be completed (the service then decides whether to accept the call).
 */
export async function turnstileToken(siteKey: string | undefined): Promise<string | null> {
  if (!siteKey) return null;
  try {
    const turnstile = await loadScript();
    return await new Promise<string>((resolve, reject) => {
      const box = document.createElement('div');
      document.body.appendChild(box);
      const done = (id: string | undefined) => {
        if (id) turnstile.remove(id);
        box.remove();
      };
      const id: string = turnstile.render(box, {
        sitekey: siteKey,
        size: 'invisible',
        callback: (token: string) => {
          done(id);
          resolve(token);
        },
        'error-callback': () => {
          done(id);
          reject(new Error('Turnstile challenge failed'));
        },
      });
      turnstile.execute(id);
    });
  } catch {
    return null;
  }
}
