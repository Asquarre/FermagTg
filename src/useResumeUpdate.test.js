import { act, render } from '@testing-library/react';
import { useResumeUpdate } from './useResumeUpdate';
import { saveCart, CART_KEY, loadCartNotice, clearCartNotice } from './cartStorage';
import { PENDING_ORDER_KEY } from './pendingOrder';

jest.mock('axios', () => ({ get: jest.fn() }));

const originalFetch = global.fetch;
const draft = [{ id: '0012', quantity: 1.5 }];
const reload = jest.fn();
const current = { 'main.js': '/static/js/main.0123abcd.js', 'main.css': '/static/css/main.0123abcd.css' };
const newer = { ...current, 'main.js': '/static/js/main.9876abcd.js' };
const response = files => ({ ok: true, json: async () => ({ files }) });
const script = document.createElement('script');
const style = document.createElement('link');
let visibility;
function Page({ blocked = false, ...notices }) {
  useResumeUpdate({ blocked, cart: draft, ...notices }, reload);
  return null;
}
function change(state) {
  visibility = state;
  document.dispatchEvent(new Event('visibilitychange'));
}
async function away(ms) {
  await act(async () => {
    change('hidden');
    jest.setSystemTime(Date.now() + ms);
    change('visible');
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('pageshow'));
  });
}

beforeEach(() => {
  jest.useFakeTimers('modern');
  localStorage.clear();
  sessionStorage.clear();
  saveCart(draft);
  reload.mockReset();
  visibility = 'visible';
  jest.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  script.src = current['main.js'];
  style.href = current['main.css'];
  style.rel = 'stylesheet';
  document.head.append(script, style);
  global.fetch = jest.fn().mockResolvedValue(response(newer));
});
afterEach(() => {
  script.remove();
  style.remove();
  jest.restoreAllMocks();
  jest.useRealTimers();
  global.fetch = originalFetch;
});

test('no check while active or away under five minutes, one check at exactly five minutes', async () => {
  render(<Page />);
  jest.setSystemTime(Date.now() + 600000);
  window.dispatchEvent(new Event('focus'));
  await away(299999);
  expect(global.fetch).not.toHaveBeenCalled();
  await away(300000);
  expect(global.fetch).toHaveBeenCalledTimes(1);
  expect(global.fetch).toHaveBeenCalledWith('/asset-manifest.json', expect.objectContaining({ cache: 'no-store' }));
  expect(reload).toHaveBeenCalledTimes(1);
  expect(JSON.parse(localStorage.getItem(CART_KEY))).toEqual(draft);
});

test('no reload when offline, manifest is invalid or unchanged; detect a CSS-only update on pageshow', async () => {
  render(<Page />);
  global.fetch.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(response({}))
    .mockResolvedValueOnce(response(current))
    .mockResolvedValueOnce(response({ ...current, 'main.css': '/static/css/main.abcdef12.css' }));
  await away(310000);
  await away(310000);
  await away(310000);
  expect(reload).not.toHaveBeenCalled();
  await act(async () => {
    window.dispatchEvent(new Event('pagehide'));
    jest.setSystemTime(Date.now() + 310000);
    window.dispatchEvent(new Event('pageshow'));
  });
  expect(reload).toHaveBeenCalledTimes(1);
});

test('checkout defers updates until safe, even when it starts during the version check', async () => {
  const page = render(<Page blocked />);
  await away(300000);
  expect(global.fetch).not.toHaveBeenCalled();
  let finish;
  global.fetch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  page.rerender(<Page />);
  page.rerender(<Page blocked />);
  await act(async () => finish(response(newer)));
  expect(reload).not.toHaveBeenCalled();
  await act(async () => page.rerender(<Page />));
  expect(reload).toHaveBeenCalledTimes(1);
});

test('unsaved changes or an order from another tab prevent reload', async () => {
  render(<Page />);
  localStorage.removeItem(CART_KEY);
  await away(310000);
  saveCart(draft);
  localStorage.setItem(PENDING_ORDER_KEY, JSON.stringify({ orderId: 'pending', items: draft }));
  await away(310000);
  expect(reload).not.toHaveBeenCalled();
});

test('cart notices survive a faster catalog response just before reload', async () => {
  render(<Page missingCount={1} priceNotice />);
  await away(300000);
  expect(reload).toHaveBeenCalledTimes(1);
  expect(loadCartNotice()).toEqual({ missingCount: 1, priceNotice: true });
  clearCartNotice();
  expect(loadCartNotice()).toEqual({ missingCount: 0, priceNotice: false });
});
