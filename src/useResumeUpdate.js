import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { isCartSaved, rememberCartNotice } from './cartStorage';
import { loadPendingOrder } from './pendingOrder';

const MIN_ABSENCE = 5 * 60 * 1000;
const reloadPage = () => window.location.reload();

// Compare against the files actually loaded in this tab, not a version fetched
// at startup (an old tab can regain connectivity after a deployment).
export function hasNewBuild(manifest) {
  const js = manifest?.files?.['main.js'];
  const css = manifest?.files?.['main.css'];
  const script = document.querySelector('script[src*="/static/js/main."]');
  const style = document.querySelector('link[rel="stylesheet"][href*="/static/css/main."]');
  if (!script || !style || !/^\/static\/js\/main\.[a-f0-9]+\.js$/.test(js) ||
      !/^\/static\/css\/main\.[a-f0-9]+\.css$/.test(css)) return false;
  return new URL(script.src).pathname !== js || new URL(style.href).pathname !== css;
}

export function useResumeUpdate({ blocked, cart, missingCount = 0, priceNotice = false }, reload = reloadPage) {
  const [due, setDue] = useState(false);
  const snapshot = useRef();
  useLayoutEffect(() => {
    snapshot.current = { cart, missingCount, priceNotice };
  }, [cart, missingCount, priceNotice]);

  useEffect(() => {
    let hiddenAt = document.visibilityState === 'hidden' ? Date.now() : null;
    const hide = () => {
      if (hiddenAt === null) hiddenAt = Date.now();
    };
    const resume = () => {
      if (hiddenAt === null || document.visibilityState !== 'visible') return;
      const elapsed = Date.now() - hiddenAt;
      hiddenAt = null;
      if (elapsed >= MIN_ABSENCE) setDue(true);
    };
    const visibility = () => document.visibilityState === 'hidden' ? hide() : resume();
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', resume);
    window.addEventListener('focus', resume);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', resume);
      window.removeEventListener('focus', resume);
    };
  }, []);

  // Defer the check while the checkout form is open or an order is in flight.
  // Entering checkout during a slow request cancels it before it can reload.
  useLayoutEffect(() => {
    if (!due || blocked) return;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    let active = true;
    const check = async () => {
      try {
        const response = await fetch('/asset-manifest.json', { cache: 'no-store', signal: controller.signal });
        if (!response.ok || !hasNewBuild(await response.json())) return;
        if (!active || controller.signal.aborted || document.visibilityState !== 'visible' ||
            document.activeElement?.matches('input, textarea') || loadPendingOrder() ||
            !isCartSaved(snapshot.current.cart)) return;
        rememberCartNotice(snapshot.current.missingCount, snapshot.current.priceNotice);
        reload();
      } catch {
        // Offline, timeout or incomplete deployment: keep the running page.
      } finally {
        clearTimeout(timer);
        if (active) setDue(false);
      }
    };
    check();
    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [due, blocked, reload]);
}
