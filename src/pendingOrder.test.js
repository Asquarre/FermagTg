import { loadPendingOrder, preparePendingOrder, clearPendingOrder, postOrder, PENDING_ORDER_KEY } from './pendingOrder';
jest.mock('axios', () => ({ get: jest.fn() }));
beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(window, 'crypto', { configurable: true, value: { randomUUID: jest.fn(() => '12345678-1234-4123-8123-123456789abc') } });
});
test('repeated attempts and reload reuse the saved ID and frozen cart', async () => {
  const start = jest.fn(order => expect(loadPendingOrder()).toEqual(order));
  const first = await preparePendingOrder({ items: [{id:'0012', quantity:2}] }, start);
  const second = await preparePendingOrder({ items: [{id:'0012', quantity:99}] }, start);
  expect(start).toHaveBeenCalledTimes(1);
  expect(second).toEqual(first);
  expect(loadPendingOrder()).toEqual(first);
  expect(window.crypto.randomUUID).toHaveBeenCalledTimes(1);
  clearPendingOrder('different-id');
  expect(localStorage.getItem(PENDING_ORDER_KEY)).not.toBeNull();
  clearPendingOrder(first.orderId);
  expect(loadPendingOrder()).toBeNull();
});
test('large order falls back to ordinary POST without truncating the body', async () => {
  const previous = global.fetch;
  global.fetch = jest.fn().mockResolvedValue({status:200,json:async()=>({status:'confirmed'})});
  try {
    const items = Array.from({length:500}, (_, i) => ({id:'т'.repeat(100)+i, quantity:1, price:100}));
    await postOrder({items});
    const [, options] = global.fetch.mock.calls[0];
    expect(options.keepalive).toBe(false);
    expect(JSON.parse(options.body).items).toEqual(items);
  } finally { global.fetch = previous; }
});
test('blocked storage prevents preparation of an untrackable order', async () => {
  const storage = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {throw Error('blocked');});
  await expect(preparePendingOrder({items:[]})).rejects.toThrow('blocked');
  storage.mockRestore();
});
