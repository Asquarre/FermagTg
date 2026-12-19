// Shared with the Node handlers. A saved request never gets a new timestamp on retry.
const MAX_ORDER_AGE_MS = 5 * 60 * 1000;
const EXPIRED_MESSAGE = 'Предыдущий заказ не был завершён. Проверьте корзину и подтвердите заказ ещё раз.';

function isFreshOrder(timestamp, now = Date.now()) {
  const sent = typeof timestamp === 'string' ? Date.parse(timestamp) : timestamp;
  return Number.isFinite(sent) && Math.abs(now - sent) <= MAX_ORDER_AGE_MS;
}

module.exports = { isFreshOrder, MAX_ORDER_AGE_MS, EXPIRED_MESSAGE };
