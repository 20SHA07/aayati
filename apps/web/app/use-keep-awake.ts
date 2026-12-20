import { useEffect } from 'react';

type Sentinel = { released: boolean; release(): Promise<void> };
type WakeLockHost = { wakeLock?: { request(type: 'screen'): Promise<Sentinel> } };

/**
 * Keeps the screen on while the app is in front. The browser drops the lock
 * whenever the page is hidden, so it is asked for again on return; a tap also
 * retries, for browsers that refused the first request. Needs https (or
 * localhost), and does nothing where the Screen Wake Lock API is missing.
 */
export function useKeepAwake() {
  useEffect(() => {
    const host = navigator as unknown as WakeLockHost;
    if (!host.wakeLock) return;
    let sentinel: Sentinel | null = null;
    let pending = false;
    let done = false;
    const acquire = async () => {
      if (done || pending || document.visibilityState !== 'visible' || (sentinel && !sentinel.released)) return;
      pending = true;
      try {
        const next = await host.wakeLock!.request('screen');
        if (done) void next.release(); else sentinel = next;
      } catch { /* Refused (low power mode, for one): try again on the next tap or return. */ }
      pending = false;
    };
    const retry = () => { void acquire(); };
    retry();
    document.addEventListener('visibilitychange', retry);
    document.addEventListener('pointerup', retry);
    return () => {
      done = true;
      document.removeEventListener('visibilitychange', retry);
      document.removeEventListener('pointerup', retry);
      void sentinel?.release().catch(() => {});
    };
  }, []);
}
