export const CART_KEY = 'cart:v1';
const NOTICE_KEY = 'cartNotice:v1';

// The price request can finish just before a version check reloads the page.
// Carry only the notices across that reload, never the checkout form.
export function rememberCartNotice(missingCount, priceNotice) {
  if (!missingCount && !priceNotice) return;
  try {
    sessionStorage.setItem(NOTICE_KEY, JSON.stringify({ missingCount, priceNotice }));
  } catch { /* The cart itself is already saved in localStorage. */ }
}

export function loadCartNotice() {
  try {
    const notice = JSON.parse(sessionStorage.getItem(NOTICE_KEY));
    if (Number.isSafeInteger(notice?.missingCount) && notice.missingCount >= 0) return notice;
  } catch { /* No readable notice in this tab. */ }
  return { missingCount: 0, priceNotice: false };
}

export function clearCartNotice() {
  try { sessionStorage.removeItem(NOTICE_KEY); } catch { /* Storage is optional. */ }
}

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

const encodeCart = (cart) => JSON.stringify(cart.map(({ id, quantity }) => ({ id, quantity })));

// Another tab may have edited or checked out this draft while we were away.
// Never overwrite its version just to perform a background update.
export function isCartSaved(cart) {
  try {
    const saved = localStorage.getItem(CART_KEY);
    return cart.length ? saved === encodeCart(cart) : saved === null;
  } catch {
    return false;
  }
}

export function saveCart(cart) {
  try {
    if (cart.length) {
      localStorage.setItem(CART_KEY, encodeCart(cart));
    } else {
      localStorage.removeItem(CART_KEY);
    }
    return true;
  } catch {
    return false;
  }
}
