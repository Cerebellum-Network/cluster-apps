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

/** How long the challenge may take before the call goes on without a token. */
export const TURNSTILE_TIMEOUT_MS = 20_000;

/**
 * A fresh Turnstile token, or null when no site key is set or the challenge
 * could not be completed in time (the service then decides whether to accept
 * the call). The widget's box is always removed, whatever the outcome.
 */
export async function turnstileToken(
  siteKey: string | undefined,
  timeoutMs = TURNSTILE_TIMEOUT_MS,
): Promise<string | null> {
  if (!siteKey) return null;
  try {
    const turnstile = await loadScript();
    return await new Promise<string>((resolve, reject) => {
      const box = document.createElement('div');
      document.body.appendChild(box);
      // Declared before render: Turnstile may call back before render returns.
      let id: string | undefined;
      let finished = false;
      const finish = (settle: () => void) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        if (id) {
          try {
            turnstile.remove(id);
          } catch {
            // already gone
          }
        }
        box.remove();
        settle();
      };
      const fail = (why: string) => () => finish(() => reject(new Error(why)));
      const timer = setTimeout(fail('Turnstile timed out'), timeoutMs);
      try {
        id = turnstile.render(box, {
          sitekey: siteKey,
          size: 'invisible',
          // Run on `execute`, below: the default runs inside `render`, and a second run would error.
          execution: 'execute',
          callback: (token: string) => finish(() => resolve(token)),
          'error-callback': fail('Turnstile challenge failed'),
          'timeout-callback': fail('Turnstile challenge timed out'),
          'expired-callback': fail('Turnstile token expired'),
        });
        if (finished) {
          // A callback fired inside render, before the id was known.
          turnstile.remove(id);
        } else {
          turnstile.execute(id);
        }
      } catch (e) {
        finish(() => reject(e));
      }
    });
  } catch {
    return null;
  }
}
