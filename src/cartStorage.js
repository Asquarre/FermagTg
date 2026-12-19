export const CART_KEY = 'cart:v1';

// Match by exact code across categories. Prices and all display fields come
// from this build's catalog, never from the contents of localStorage.
export function restoreCart(saved, catalog) {
  const products = new Map(Object.values(catalog.productsByCategory).flat().map(p => [p.id, p]));
  const seen = new Set();
  const items = [];
  const missing = [];
  for (const item of saved) {
    if (!item || typeof item.id !== 'string' || seen.has(item.id) ||
        !Number.isFinite(item.quantity) || item.quantity <= 0) continue;
    seen.add(item.id);
    const product = products.get(item.id);
    if (product) items.push({ ...product, quantity: item.quantity });
    else missing.push(item.name || item.id);
  }
  return { items, missing };
}

export function loadCart(catalog) {
  try {
    const saved = JSON.parse(localStorage.getItem(CART_KEY));
    if (Array.isArray(saved)) return restoreCart(saved, catalog);
  } catch {
    // Browsers may block storage or contain an incomplete draft.
  }
  return { items: [], missing: [] };
}

export function saveCart(cart) {
  try {
    if (cart.length) {
      const saved = cart.map(({ id, quantity }) => ({ id, quantity }));
      localStorage.setItem(CART_KEY, JSON.stringify(saved));
    } else {
      localStorage.removeItem(CART_KEY);
    }
    return true;
  } catch {
    return false;
  }
}
