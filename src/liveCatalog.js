import { useEffect, useState } from 'react';
import builtCatalog from './data/catalog.generated.json';

// Only a complete, valid API response can mark a code as removed. Never
// interpret an empty response or a malformed price as a removal.
export function mergeLivePrices(data) {
  const groups = data?.productsByCategory;
  if (!groups || !Array.isArray(data.categories) || !data.categories.length ||
      Object.keys(groups).length !== data.categories.length) throw new Error('Invalid catalog');
  const prices = new Map();
  const names = new Set();
  for (const { name } of data.categories) {
    if (!name || names.has(name) || !Array.isArray(groups[name])) throw new Error('Invalid category');
    names.add(name);
    for (const product of groups[name]) {
      if (typeof product?.id !== 'string' || !product.id || prices.has(product.id) ||
          !Number.isFinite(product.price) || product.price < 0) throw new Error('Invalid catalog product');
      prices.set(product.id, product.price);
    }
  }
  if (!prices.size) throw new Error('Empty catalog');

  // Until the next build is loaded, keep its names, categories and photos.
  // A move to a different category is not a deletion: codes are global.
  const productsByCategory = Object.fromEntries(Object.entries(builtCatalog.productsByCategory)
    .map(([name, items]) => [name, items.filter(p => prices.has(p.id)).map(p => ({ ...p, price: prices.get(p.id) }))])
    .filter(([, items]) => items.length));
  const categories = builtCatalog.categories.filter(c => productsByCategory[c.name]?.length);
  return { ...builtCatalog, categories, productsByCategory };
}

export function updateCartPrices(cart, catalog) {
  const products = new Map(Object.values(catalog.productsByCategory).flat().map((p) => [p.id, p]));
  return cart.filter(item => products.has(item.id)).map(item => ({
    ...products.get(item.id), quantity: item.quantity,
  }));
}
export const pricesDiffer = (before, after) => {
  const prices = new Map(before.map(item => [item.id, item.price]));
  return after.some(item => item.price !== prices.get(item.id));
};

export function useLiveCatalog(paused) {
  const [catalog, setCatalog] = useState(builtCatalog);
  useEffect(() => {
    if (paused || typeof fetch !== 'function') return undefined;
    // Returning to a tab can fire both visibilitychange and focus.
    let pending;
    const check = async () => {
      if (document.visibilityState === 'hidden') {
        pending?.abort();
        return;
      }
      if (pending && !pending.signal.aborted) return;
      const controller = new AbortController();
      pending = controller;
      const timeout = setTimeout(() => controller.abort(), 12000);
      try {
        const response = await fetch('/api/catalog', { cache: 'no-store', signal: controller.signal });
        if (!response.ok) return;
        const data = await response.json();
        if (!controller.signal.aborted) setCatalog(mergeLivePrices(data));
      } catch {
        // Keep the last valid catalog until the next check.
      } finally {
        clearTimeout(timeout);
        if (pending === controller) pending = null;
      }
    };
    check();
    const timer = setInterval(check, 60000);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      pending?.abort();
      clearInterval(timer);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [paused]);
  return { catalog };
}
