const { createHash } = require('node:crypto');
const { isFreshOrder, EXPIRED_MESSAGE } = require('../src/orderTiming');

const validId = (id) => typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
class OrderError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
function normalize(body) {
  if (!validId(body?.orderId)) throw new OrderError(400, 'Обновите страницу и повторите оформление заказа.');
  const result = {};
  for (const key of ['customerName', 'address', 'phone', 'fulfillmentType']) {
    if (typeof body[key] !== 'string' || body[key].length > 1000) throw new OrderError(400, 'Проверьте данные покупателя.');
    result[key] = body[key].trim();
  }
  if (!result.customerName || result.phone.replace(/\D/g, '').length < 11 || !['Доставка', 'Самовывоз'].includes(result.fulfillmentType) || (result.fulfillmentType === 'Доставка' && !result.address)) {
    throw new OrderError(400, 'Проверьте имя, телефон и способ получения.');
  }
  if (!Array.isArray(body.items) || !body.items.length || body.items.length > 500) throw new OrderError(400, 'Некорректная корзина.');
  const seen = new Set();
  result.items = body.items.map((item) => {
    if (!item || typeof item.id !== 'string' || seen.has(item.id) ||
      !Number.isFinite(item.quantity) || item.quantity <= 0 || item.quantity > 100000 ||
      Math.abs(item.quantity * 10 - Math.round(item.quantity * 10)) > 0.00001 ||
      !Number.isFinite(item.price) || item.price < 0) throw new OrderError(400, 'Проверьте товары и количество.');
    seen.add(item.id);
    return { id: item.id, quantity: item.quantity, price: item.price };
  });
  return result;
}
// Canonicalize only the fingerprint; the displayed basket keeps the customer's order.
const fingerprint = (payload) => createHash('sha256').update(JSON.stringify({
  ...payload, items: [...payload.items].sort((a, b) => a.id.localeCompare(b.id)),
})).digest('hex');

async function timed(orderId, stage, operation) {
  const start = Date.now();
  try {
    const result = await operation();
    console.info('Order stage', { orderId, stage, durationMs: Date.now() - start });
    return result;
  } catch (error) {
    // Never log request bodies, credentials, provider URLs or raw provider errors.
    const status = error?.response?.status ?? error?.status;
    console.error('Order stage failed', { orderId, stage, durationMs: Date.now() - start,
      status: Number.isInteger(status) ? status : 'unknown' });
    throw error;
  }
}

// Stable across requests, cold starts and deployments. Never choose a new sheet ID on retry.
const sheetIdFor = (id) => (createHash('sha256').update(id.toLowerCase()).digest().readUInt32BE(0) & 0x7fffffff) || 1;
function createOrderService({ sheets, telegram, catalog, now = Date.now, waitUntil }) {
  async function submit(body) {
    const receivedAt = now();
    const payload = normalize(body);
    const hash = fingerprint(payload);
    const id = body.orderId.toLowerCase();
    const { existing, all } = await timed(id, 'sheets.lookup', () => sheets.lookup(id));
    if (existing) {
      if (existing.hash && existing.hash !== hash) throw new OrderError(409, 'Этот запрос уже принят с другим составом.');
      return existing;
    }
    // An already committed order remains confirmable even after the retry window.
    if (!isFreshOrder(body.timestamp, receivedAt)) {
      console.warn('Order expired', { orderId: id });
      throw new OrderError(409, EXPIRED_MESSAGE);
    }
    const currentCatalog = await timed(id, 'catalog', () => typeof catalog === 'function' ? catalog() : catalog);
    const products = new Map(Object.values(currentCatalog.productsByCategory).flat().map((item) => [item.id, item]));
    const items = payload.items.map((item) => {
      const product = products.get(item.id);
      if (!product) throw new OrderError(409, 'Товар больше недоступен. Проверьте корзину и удалите недоступные позиции.');
      if (product.price !== item.price) throw new OrderError(409, 'Цены изменились. Проверьте сумму и подтвердите заказ ещё раз.');
      return { ...item, name: product.name, catalogueName: product.catalogueName || product.name };
    });
    const total = items.reduce((sum, item) => sum + item.quantity * item.price, 0);
    if (!Number.isFinite(total)) throw new OrderError(400, 'Некорректная сумма.');
    if (payload.fulfillmentType === 'Доставка' && total < 25000) throw new OrderError(400, 'Доставка доступна от 25 000 тенге.');
    const order = { id, hash, payload: { ...payload, items }, total,
      createdAt: new Date(receivedAt).toISOString(), sheetId: sheetIdFor(id), sheetsDone: false };
    const created = await timed(id, 'sheets.write', () => sheets.ensure(order, all));
    order.sheetsDone = true;
    // Only the request that received a successful CREATE response sends Telegram.
    // Replays and ambiguous Google responses must not resend the entire order.
    if (created) {
      const delivery = timed(id, 'telegram', () => telegram.send(order)).catch(() => {
        console.error('Order saved; Telegram delivery failed or unknown', { orderId: id });
      });
      if (waitUntil) waitUntil(delivery);
      else await delivery;
    }
    return order;
  }
  async function find(id) {
    const key = id.toLowerCase();
    return (await timed(key, 'sheets.status', () => sheets.lookup(key))).existing;
  }
  return { submit, find };
}
function publicStatus(order) {
  return { orderId: order.id, status: order.sheetsDone ? 'confirmed' : 'processing', retryAfterMs: 5000 };
}
module.exports = { createOrderService, OrderError, validId, publicStatus, sheetIdFor };
