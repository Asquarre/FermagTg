import axios from 'axios';
import { isFreshOrder, EXPIRED_MESSAGE } from './orderTiming';

export const PENDING_ORDER_KEY = 'pendingOrder:v1';
export function loadPendingOrder() {
  try {
    const value = JSON.parse(localStorage.getItem(PENDING_ORDER_KEY) || 'null');
    return value && typeof value.orderId === 'string' && Array.isArray(value.items) ? value : null;
  } catch { return null; }
}
export async function preparePendingOrder(payload, onCreated) {
  const prepare = () => {
    const existing = loadPendingOrder();
    if (existing) return existing;
    const order = { ...payload, orderId: window.crypto.randomUUID() };
    // Persist BEFORE sending. If persistence is blocked, do not create an untrackable order.
    localStorage.setItem(PENDING_ORDER_KEY, JSON.stringify(order));
    onCreated?.(order);
    return order;
  };
  return navigator.locks?.request ? navigator.locks.request(PENDING_ORDER_KEY, prepare) : prepare();
}

// Start in the submit handler, before React renders the loading screen. Keep the
// complete snapshot locally for recovery, but send only the fields the API uses.
export async function postOrder(order) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45000);
  try {
    const { orderId, timestamp, customerName, address, phone, fulfillmentType, items } = order;
    const body = JSON.stringify({ orderId, timestamp, customerName, address, phone, fulfillmentType,
      items: items.map(({ id, quantity, price }) => ({ id, quantity, price })) });
    const response = await fetch('/api/submit-order', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
      keepalive: new Blob([body]).size <= 64 * 1024, signal: controller.signal,
    });
    return { status: response.status, data: await response.json() };
  } catch {
    // A network failure may happen after Google committed the order.
    return null;
  } finally {
    clearTimeout(timer);
  }
}
export function clearPendingOrder(id) {
  if (loadPendingOrder()?.orderId === id) localStorage.removeItem(PENDING_ORDER_KEY);
}

// After a reload or an ambiguous POST, only an explicit "not_found" permits a retry.
// Timers may resume hours later on mobile, so recheck the age at the point of sending.
export function trackOrder(order, firstRequest, { confirmed, rejected, waiting }) {
  let stopped = false;
  let busy = false;
  let failures = 0;
  let timer;
  const slow = setTimeout(waiting, 12000);

  async function check() {
    if (stopped || busy) return;
    busy = true;
    clearTimeout(timer);
    let response;
    let submitted = false;
    if (firstRequest) {
      submitted = true;
      response = await firstRequest;
      firstRequest = null;
    } else {
      try {
        response = await axios.get('/api/order-status', { params: { orderId: order.orderId }, timeout: 12000 });
      } catch (error) {
        if (stopped) return;
        if (error.response?.status === 404 && error.response.data?.status === 'not_found') {
          if (!isFreshOrder(order.timestamp) || loadPendingOrder()?.orderId !== order.orderId) {
            rejected(EXPIRED_MESSAGE);
            return;
          }
          submitted = true;
          response = await postOrder(order);
        }
      }
    }
    if (stopped) return;
    if (response?.data?.status === 'confirmed' && response.status === 200 && response.data.orderId === order.orderId) {
      confirmed(response.data);
      return;
    }
    if (submitted && [400, 409].includes(response?.status)) {
      rejected(response.data?.error || 'Проверьте заказ.');
      return;
    }
    busy = false;
    const delay = response?.data?.status === 'processing' ? 5000 : Math.min(30000, 2000 * 2 ** failures++);
    timer = setTimeout(check, delay);
  }
  check();
  window.addEventListener('online', check);
  return () => {
    stopped = true;
    clearTimeout(timer);
    clearTimeout(slow);
    window.removeEventListener('online', check);
  };
}
