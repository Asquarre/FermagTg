import { CART_KEY, loadCart, saveCart } from './cartStorage';
import { ORDER_CACHE_KEY } from './orderStorage';
import { PENDING_ORDER_KEY } from './pendingOrder';

jest.mock('axios', () => ({ get: jest.fn() }));

const product = { id: '0012', name: 'Новое название', price: 180, image: '/fresh.png' };
const catalog = { productsByCategory: { 'Новая категория': [product] } };
beforeEach(() => localStorage.clear());

test('draft stores only exact codes and quantities and restores from the current catalog', () => {
  const old = { id: '0012', name: 'Хлеб', quantity: 1.5, price: 100, image: '/old.jpg', phone: 'private' };
  expect(saveCart([old])).toBe(true);
  expect(JSON.parse(localStorage.getItem(CART_KEY))).toEqual([{ id: '0012', quantity: 1.5 }]);
  expect(loadCart(catalog)).toEqual({ items: [{ ...product, quantity: 1.5 }], missing: [] });
});

test('missing products, duplicate codes and invalid entries cannot replace other products', () => {
  localStorage.setItem(CART_KEY, JSON.stringify([
    null, { id: '0012', quantity: -1 }, { id: '12', quantity: 3 },
    { id: '0012', quantity: 2 }, { id: '0012', quantity: 4 },
  ]));
  expect(loadCart(catalog)).toEqual({ items: [{ ...product, quantity: 2 }], missing: ['12'] });
  localStorage.setItem(CART_KEY, '{');
  expect(loadCart(catalog).items).toEqual([]);
});

test('emptying the draft leaves pending and previous orders alone', () => {
  localStorage.setItem(PENDING_ORDER_KEY, 'pending');
  localStorage.setItem(ORDER_CACHE_KEY, 'last');
  saveCart([{ ...product, quantity: 1 }]);
  saveCart([]);
  expect(localStorage.getItem(CART_KEY)).toBeNull();
  expect(localStorage.getItem(PENDING_ORDER_KEY)).toBe('pending');
  expect(localStorage.getItem(ORDER_CACHE_KEY)).toBe('last');
});

test('blocked storage does not prevent in-memory use', () => {
  const read = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw Error('blocked'); });
  const write = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw Error('blocked'); });
  try {
    expect(loadCart(catalog).items).toEqual([]);
    expect(saveCart([{ ...product, quantity: 1 }])).toBe(false);
  } finally {
    read.mockRestore();
    write.mockRestore();
  }
});
