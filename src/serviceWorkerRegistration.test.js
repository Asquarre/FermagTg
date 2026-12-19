import { registerServiceWorker } from './serviceWorkerRegistration';

test('a worker can take over without a reload handler or periodic update requests', async () => {
  const original = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker');
  const registration = {
    waiting: { postMessage: jest.fn() },
    addEventListener: jest.fn(),
    update: jest.fn(),
  };
  const worker = { register: jest.fn().mockResolvedValue(registration), addEventListener: jest.fn() };
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: worker });
  try {
    registerServiceWorker();
    window.dispatchEvent(new Event('load'));
    await worker.register.mock.results[0].value;
    expect(worker.register).toHaveBeenCalledWith('/service-worker.js');
    expect(registration.waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    expect(worker.addEventListener).not.toHaveBeenCalledWith('controllerchange', expect.anything());
    expect(registration.update).not.toHaveBeenCalled();
  } finally {
    if (original) Object.defineProperty(navigator, 'serviceWorker', original);
    else delete navigator.serviceWorker;
  }
});
