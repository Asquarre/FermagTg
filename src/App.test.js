import { fireEvent, render, screen, waitFor, act } from '@testing-library/react';
import App from './App';
import catalog from './data/catalog.generated.json';
import { saveLastOrder } from './orderStorage';
import { CART_KEY, saveCart } from './cartStorage';
import axios from 'axios';
import { PENDING_ORDER_KEY } from './pendingOrder';
import { EXPIRED_MESSAGE } from './orderTiming';

jest.mock('axios', () => ({ get: jest.fn() }));
jest.mock('./components/Checkout', () => ({ cart, onSubmit }) => (
  <><div data-testid="restored-cart">{JSON.stringify(cart)}</div>
    <button onClick={() => onSubmit({ customerName: 'Тест', phone: '+77001234567', address: '', fulfillmentType: 'Самовывоз' })}>Тестовая отправка</button>
  </>
));

const id = '12345678-1234-4123-8123-123456789abc';
const productForOrder = Object.values(catalog.productsByCategory).flat()[0];
const originalFetch = global.fetch;
const confirmed = { status: 200, data: { status: 'confirmed', orderId: id } };
const missing = { response: { status: 404, data: { status: 'not_found' } } };
const pending = (age) => ({
  orderId: id, timestamp: new Date(Date.now() - age).toISOString(),
  items: [{ ...productForOrder, quantity: 2 }], customerName: 'Тест',
  phone: '+77001234567', address: '', fulfillmentType: 'Самовывоз',
});
const storePending = (order) => localStorage.setItem(PENDING_ORDER_KEY, JSON.stringify(order));
const response = (status, data) => ({ status, ok: status === 200, json: async () => data });
beforeEach(() => {
  localStorage.clear();
  axios.get.mockReset();
  Object.defineProperty(window, 'crypto', { configurable: true, value: { randomUUID: jest.fn(() => id) } });
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
  global.fetch = originalFetch;
});

test('reload confirms the existing order without submitting a second one', async () => {
  const product = Object.values(catalog.productsByCategory).flat()[0];
  saveCart([{ ...product, quantity: 1 }]);
  localStorage.setItem(PENDING_ORDER_KEY, JSON.stringify({orderId:'12345678-1234-4123-8123-123456789abc',items:[{...product,quantity:1}]}));
  axios.get.mockResolvedValueOnce(confirmed);
  global.fetch = jest.fn().mockResolvedValue(response(200, catalog));
  const alert = jest.spyOn(window, 'alert').mockImplementation(() => {});
  render(<App />);
  await waitFor(() => expect(alert).toHaveBeenCalledWith('Мы приняли ваш заказ!'));
  expect(global.fetch).not.toHaveBeenCalledWith('/api/submit-order', expect.anything());
  expect(localStorage.getItem(PENDING_ORDER_KEY)).toBeNull();
  expect(localStorage.getItem(CART_KEY)).toBeNull();
  expect(screen.queryByRole('button', { name: /Корзина/ })).not.toBeInTheDocument();
  alert.mockRestore();
});

test('pending Sheets operation is not shown as a successful order', async () => {
  jest.useFakeTimers();
  localStorage.setItem(PENDING_ORDER_KEY, JSON.stringify({orderId:'12345678-1234-4123-8123-123456789abc',items:[]}));
  axios.get.mockResolvedValue({data:{status:'processing'}});
  const alert = jest.spyOn(window, 'alert').mockImplementation(() => {});
  const view = render(<App />);
  await act(async () => { await Promise.resolve(); });
  expect(screen.getByRole('status')).toHaveTextContent('Ваш заказ обрабатывается');
  expect(screen.queryByText(/После перезагрузки страницы/)).not.toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Оформляем заказ' })).toHaveClass('checkout-heading');
  expect(document.querySelector('.order-pending-loader')).toHaveAttribute('aria-hidden', 'true');
  await act(async () => { jest.advanceTimersByTime(12000); });
  expect(screen.getByRole('status')).toHaveTextContent('Проверяем, принят ли заказ');
  expect(alert).not.toHaveBeenCalled();
  expect(localStorage.getItem(PENDING_ORDER_KEY)).not.toBeNull();
  view.unmount(); alert.mockRestore(); jest.useRealTimers();
});

test('renders categories heading', () => {
  render(<App />);
const headingElement = screen.getByText(/категории/i);
  expect(headingElement).toBeInTheDocument();
});

test('repeat uses the exact nomenclature code and current catalog price', () => {
  const product = Object.values(catalog.productsByCategory).flat()[0];
  saveLastOrder([{ id: product.id, name: 'Старое название', quantity: 2, price: 1 }]);
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: /Повторить прошлый заказ/ }));
  const cart = JSON.parse(screen.getByTestId('restored-cart').textContent);
  expect(cart).toEqual([{ ...product, quantity: 2 }]);
});

test('does not match a missing code by product name', () => {
  const product = Object.values(catalog.productsByCategory).flat()[0];
  saveLastOrder([{ id: 'missing-code', name: product.name, quantity: 2 }]);
  const alert = jest.spyOn(window, 'alert').mockImplementation(() => {});
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: /Повторить прошлый заказ/ }));
  expect(alert).toHaveBeenCalledWith(expect.stringContaining('Товары недоступны'));
  expect(screen.queryByTestId('restored-cart')).not.toBeInTheDocument();
  alert.mockRestore();
});

test('fresh order posts immediately with compact keepalive body, no status or price preflight', async () => {
  global.fetch = jest.fn().mockResolvedValue(response(200, catalog));
  saveLastOrder([{ ...productForOrder, quantity: 2 }]);
  const alert = jest.spyOn(window, 'alert').mockImplementation(() => {});
  render(<App />);
  await act(async () => {});
  fireEvent.click(screen.getByRole('button', { name: /Повторить прошлый заказ/ }));
  global.fetch.mockClear().mockResolvedValueOnce(response(200, confirmed.data));
  fireEvent.click(screen.getByRole('button', { name: 'Тестовая отправка' }));
  expect(global.fetch).toHaveBeenCalledTimes(1);
  expect(global.fetch).toHaveBeenCalledWith('/api/submit-order', expect.objectContaining({ method: 'POST', keepalive: true }));
  const sent = JSON.parse(global.fetch.mock.calls[0][1].body);
  expect(sent.items).toEqual([{ id: productForOrder.id, quantity: 2, price: productForOrder.price }]);
  expect(sent.orderId).toBe(JSON.parse(localStorage.getItem(PENDING_ORDER_KEY)).orderId);
  await waitFor(() => expect(alert).toHaveBeenCalledWith('Мы приняли ваш заказ!'));
  expect(axios.get).not.toHaveBeenCalled();
  expect(localStorage.getItem(PENDING_ORDER_KEY)).toBeNull();
});

test('server price conflict refreshes prices and requires a new click', async () => {
  const changed = JSON.parse(JSON.stringify(catalog));
  Object.values(changed.productsByCategory).flat()[0].price += 10;
  global.fetch = jest.fn().mockResolvedValueOnce(response(200, catalog))
    .mockResolvedValueOnce(response(409, { error: 'Проверьте цены.' }))
    .mockResolvedValue(response(200, changed));
  saveLastOrder([{ ...productForOrder, quantity: 2 }]);
  const alert = jest.spyOn(window, 'alert').mockImplementation(() => {});
  render(<App />);
  await act(async () => {});
  fireEvent.click(screen.getByRole('button', { name: /Повторить прошлый заказ/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Тестовая отправка' }));
  await waitFor(() => expect(alert).toHaveBeenCalledWith('Проверьте цены.'));
  await waitFor(() => expect(JSON.parse(screen.getByTestId('restored-cart').textContent)[0].price).toBe(productForOrder.price + 10));
  expect(global.fetch.mock.calls.filter(([url]) => url === '/api/submit-order')).toHaveLength(1);
  expect(localStorage.getItem(PENDING_ORDER_KEY)).toBeNull();
  expect(localStorage.getItem('lastOrder:v2')).not.toBeNull();
});

test('yesterday missing in Sheets returns to checkout with no automatic submission', async () => {
  const old = pending(86400000);
  storePending(old);
  axios.get.mockRejectedValueOnce(missing);
  global.fetch = jest.fn().mockResolvedValue(response(200, catalog));
  const alert = jest.spyOn(window, 'alert').mockImplementation(() => {});
  render(<App />);
  await waitFor(() => expect(alert).toHaveBeenCalledWith(EXPIRED_MESSAGE));
  expect(JSON.parse(screen.getByTestId('restored-cart').textContent)).toEqual(old.items);
  expect(JSON.parse(localStorage.getItem(CART_KEY))).toEqual([{ id: productForOrder.id, quantity: 2 }]);
  expect(global.fetch).not.toHaveBeenCalledWith('/api/submit-order', expect.anything());
  expect(localStorage.getItem(PENDING_ORDER_KEY)).toBeNull();
});

test('restoring a draft updates live prices and never starts an order', async () => {
  saveCart([{ ...productForOrder, quantity: 1.5 }]);
  const refreshed = JSON.parse(JSON.stringify(catalog));
  Object.values(refreshed.productsByCategory).flat()[0].price += 20;
  global.fetch = jest.fn().mockResolvedValue(response(200, refreshed));
  render(<App />);
  await act(async () => {});
  fireEvent.click(screen.getByRole('button', { name: /Корзина/ }));
  expect(JSON.parse(screen.getByTestId('restored-cart').textContent)).toEqual([
    { ...productForOrder, price: productForOrder.price + 20, quantity: 1.5 },
  ]);
  expect(axios.get).not.toHaveBeenCalled();
  expect(global.fetch).not.toHaveBeenCalledWith('/api/submit-order', expect.anything());
  expect(localStorage.getItem(PENDING_ORDER_KEY)).toBeNull();
});

test('a category removed while browsing disappears and the other cart item is repriced and saved', async () => {
  const changed = JSON.parse(JSON.stringify(catalog));
  const removed = changed.categories.shift();
  const oldProduct = changed.productsByCategory[removed.name][0];
  delete changed.productsByCategory[removed.name];
  const kept = Object.values(changed.productsByCategory).flat()[0];
  saveCart([{ ...oldProduct, quantity: 1 }, { ...kept, quantity: 2.5 }]);
  kept.price += 15;
  global.fetch = jest.fn().mockResolvedValueOnce(response(200, catalog)).mockResolvedValue(response(200, changed));
  render(<App />);
  await act(async () => {});
  fireEvent.click(screen.getByRole('button', { name: removed.name }));
  expect(screen.getByRole('heading', { name: 'Продукты' })).toBeInTheDocument();
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
  expect(screen.getByRole('heading', { name: 'КАТЕГОРИИ' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: removed.name })).toBeNull();
  expect(screen.getByText(/Убрали недоступные товары/)).toBeInTheDocument();
  expect(screen.getByText(/Цены обновились/)).toBeInTheDocument();
  expect(JSON.parse(localStorage.getItem(CART_KEY))).toEqual([{ id: kept.id, quantity: 2.5 }]);
  fireEvent.click(screen.getByRole('button', { name: 'Корзина (1)' }));
  expect(JSON.parse(screen.getByTestId('restored-cart').textContent)).toEqual([{ ...kept, quantity: 2.5 }]);
  expect(global.fetch).not.toHaveBeenCalledWith('/api/submit-order', expect.anything());
});

test('cancelling repeat keeps the current draft, confirming replaces it', () => {
  saveCart([{ ...productForOrder, quantity: 3 }]);
  saveLastOrder([{ ...productForOrder, quantity: 7 }]);
  const confirm = jest.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  render(<App />);
  const repeat = screen.getByRole('button', { name: /Повторить прошлый заказ/ });
  fireEvent.click(repeat);
  expect(confirm).toHaveBeenCalledTimes(1);
  expect(JSON.parse(localStorage.getItem(CART_KEY))[0].quantity).toBe(3);
  fireEvent.click(repeat);
  expect(JSON.parse(localStorage.getItem(CART_KEY))[0].quantity).toBe(7);
});

test('fresh recovery retries only after explicit not_found and retains id and time', async () => {
  const order = pending(30000);
  storePending(order);
  axios.get.mockRejectedValueOnce(missing);
  global.fetch = jest.fn().mockResolvedValueOnce(response(200, confirmed.data)).mockResolvedValue(response(200, catalog));
  const alert = jest.spyOn(window, 'alert').mockImplementation(() => {});
  render(<App />);
  await waitFor(() => expect(alert).toHaveBeenCalledWith('Мы приняли ваш заказ!'));
  const [url, options] = global.fetch.mock.calls[0];
  expect(url).toBe('/api/submit-order');
  expect(JSON.parse(options.body)).toMatchObject({ orderId: order.orderId, timestamp: order.timestamp });
});

test('offline tab restored next day cannot post even when network returns', async () => {
  jest.useFakeTimers('modern');
  storePending(pending(1000));
  axios.get.mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(missing);
  global.fetch = jest.fn().mockResolvedValue(response(200, catalog));
  const alert = jest.spyOn(window, 'alert').mockImplementation(() => {});
  render(<App />);
  await act(async () => {});
  expect(localStorage.getItem(PENDING_ORDER_KEY)).not.toBeNull();
  jest.setSystemTime(Date.now() + 86400000);
  await act(async () => { window.dispatchEvent(new Event('online')); });
  expect(alert).toHaveBeenCalledWith(EXPIRED_MESSAGE);
  expect(global.fetch).not.toHaveBeenCalledWith('/api/submit-order', expect.anything());
});

test('lost POST response triggers status lookup, never a blind second submit', async () => {
  jest.useFakeTimers('modern');
  global.fetch = jest.fn().mockResolvedValueOnce(response(200, catalog))
    .mockRejectedValueOnce(new Error('lost')).mockResolvedValue(response(200, catalog));
  axios.get.mockResolvedValueOnce(confirmed);
  saveLastOrder([{ ...productForOrder, quantity: 2 }]);
  const alert = jest.spyOn(window, 'alert').mockImplementation(() => {});
  render(<App />);
  await act(async () => {});
  fireEvent.click(screen.getByRole('button', { name: /Повторить прошлый заказ/ }));
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Тестовая отправка' })); });
  expect(localStorage.getItem(PENDING_ORDER_KEY)).not.toBeNull();
  await act(async () => { jest.advanceTimersByTime(2000); });
  expect(axios.get).toHaveBeenCalledWith('/api/order-status', expect.objectContaining({ params: { orderId: id } }));
  expect(alert).toHaveBeenCalledWith('Мы приняли ваш заказ!');
  expect(global.fetch.mock.calls.filter(([url]) => url === '/api/submit-order')).toHaveLength(1);
});
