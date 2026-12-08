import type { CefSigner } from '@cef-ai/wallet';

/**
 * The signer, telling `onSettled` after each signature it makes (done or
 * refused). A signature from a keyless wallet runs the passkey step-up, which
 * leaves the wallet warm without the wallet hook hearing of it; this is how the
 * session learns that, instead of waiting for a click that never comes.
 */
export function watchWarmth(signer: CefSigner, onSettled: () => void): CefSigner {
  return new Proxy(signer, {
    get(target, prop) {
      const value = Reflect.get(target, prop, target);
      if (prop !== 'sign' || typeof value !== 'function') return value;
      return (...args: unknown[]) => {
        const done = (value as (...a: unknown[]) => Promise<unknown>).apply(target, args);
        done.then(onSettled, onSettled);
        return done;
      };
    },
  });
}
