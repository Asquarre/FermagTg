import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import axios from 'axios';
import App from './App';
import catalog from './data/catalog.generated.json';
import { PENDING_ORDER_KEY } from './pendingOrder';
import { CART_KEY } from './cartStorage';

jest.mock('axios', () => ({ get: jest.fn() }));

test('expired order restores the real checkout form and requires an explicit new confirmation', async () => {
  const previousFetch = global.fetch;
  const previousCrypto = Object.getOwnPropertyDescriptor(window, 'crypto');
  const previous = {
    orderId: '12345678-1234-4123-8123-123456789abc', timestamp: new Date(Date.now() - 86400000).toISOString(),
    customerName: 'Тест', address: 'Проверка', phone: '+7(700)-123-4567', fulfillmentType: 'Самовывоз',
    items: [{ ...Object.values(catalog.productsByCategory).flat()[0], quantity: 2 }],
  };
  const newId = '12345678-1234-4123-8123-123456789def';
  const alert = jest.spyOn(window, 'alert').mockImplementation(() => {});
  Object.defineProperty(window, 'crypto', { configurable: true, value: { randomUUID: () => newId } });
  localStorage.setItem(PENDING_ORDER_KEY, JSON.stringify(previous));
  axios.get.mockRejectedValueOnce({ response: { status: 404, data: { status: 'not_found' } } });
  global.fetch = jest.fn(async url => ({ ok: true, status: 200, json: async () =>
    url === '/api/catalog' ? catalog : { status: 'confirmed', orderId: newId } }));
  try {
    render(<App />);
    const button = await screen.findByRole('button', { name: 'Заказать' });
    expect(screen.getByDisplayValue(previous.customerName)).toBeInTheDocument();
    expect(screen.getByDisplayValue(previous.address)).toBeInTheDocument();
    expect(screen.getByDisplayValue(previous.phone)).toBeInTheDocument();
    expect(global.fetch).not.toHaveBeenCalledWith('/api/submit-order', expect.anything());
    await act(async () => { fireEvent.click(button); });
    await waitFor(() => expect(alert).toHaveBeenCalledWith('Мы приняли ваш заказ!'));
    const posts = global.fetch.mock.calls.filter(([url]) => url === '/api/submit-order');
    expect(posts).toHaveLength(1);
    const sent = JSON.parse(posts[0][1].body);
    expect(sent.orderId).toBe(newId);
    expect(sent.timestamp).not.toBe(previous.timestamp);
    expect(sent.fulfillmentType).toBe(previous.fulfillmentType);
    expect(localStorage.getItem(PENDING_ORDER_KEY)).toBeNull();
    expect(localStorage.getItem(CART_KEY)).toBeNull();
  } finally {
    global.fetch = previousFetch;
    if (previousCrypto) Object.defineProperty(window, 'crypto', previousCrypto);
    else delete window.crypto;
    alert.mockRestore();
    localStorage.clear();
  }
});

test('a customer can leave, reopen the draft, edit it and remove the last item', () => {
  localStorage.clear();
  const category = catalog.categories.find(c => catalog.productsByCategory[c.name].length);
  const product = catalog.productsByCategory[category.name][0];
  const first = render(<App />);
  fireEvent.click(screen.getByRole('button', { name: category.name }));
  fireEvent.click(screen.getAllByRole('button', { name: 'Увеличить количество ' + product.name })[0]);
  expect(JSON.parse(localStorage.getItem(CART_KEY))).toEqual([{ id: product.id, quantity: 1 }]);
  first.unmount();
  const second = render(<App />);
  fireEvent.click(screen.getByRole('button', { name: 'Корзина (1)' }));
  const input = screen.getByLabelText('Введите количество для ' + product.name);
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: '2,5' } });
  fireEvent.blur(input);
  expect(JSON.parse(localStorage.getItem(CART_KEY))).toEqual([{ id: product.id, quantity: 2.5 }]);
  fireEvent.click(screen.getByRole('button', { name: /Назад/ }));
  expect(screen.getByRole('heading', { name: 'КАТЕГОРИИ' })).toBeInTheDocument();
  second.unmount();
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: 'Корзина (1)' }));
  expect(screen.getByLabelText('Введите количество для ' + product.name)).toHaveValue('2,5');
  fireEvent.click(screen.getByRole('button', { name: 'Удалить ' + product.name + ' из корзины' }));
  expect(localStorage.getItem(CART_KEY)).toBeNull();
  expect(localStorage.getItem(PENDING_ORDER_KEY)).toBeNull();
});
