const SERVICE_WORKER_URL = `${process.env.PUBLIC_URL || ''}/service-worker.js`;

const sendSkipWaitingMessage = (worker) => {
  if (worker) {
    worker.postMessage({ type: 'SKIP_WAITING' });
  }
};

const attachUpdateHandler = (registration) => {
  if (!registration) {
    return;
  }

  if (registration.waiting) {
    sendSkipWaitingMessage(registration.waiting);
  }

  registration.addEventListener('updatefound', () => {
    const newWorker = registration.installing;
    if (!newWorker) {
      return;
    }

    newWorker.addEventListener('statechange', () => {
      if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
        sendSkipWaitingMessage(newWorker);
      }
    });
  });
};

export const registerServiceWorker = () => {
  if (!('serviceWorker' in navigator)) {
    return;
  }
  // Dev bundles keep the same URL; a cache-first worker can serve obsolete checkout code.
  if (process.env.NODE_ENV === 'development') {
    navigator.serviceWorker.getRegistration().then((registration) => registration?.unregister()).catch(() => {});
    return;
  }

  const register = async () => {
    try {
      const registration = await navigator.serviceWorker.register(SERVICE_WORKER_URL);
      attachUpdateHandler(registration);
    } catch (error) {
      console.error('Service Worker registration failed:', error);
    }
  };

  // A worker may take control in the middle of checkout. Leave the running
  // page alone; the next navigation loads the new HTML and hashed JS bundle.
  window.addEventListener('load', register, { once: true });
};

export const unregisterServiceWorker = async () => {
  if (!('serviceWorker' in navigator)) {
    return;
  }

  const registration = await navigator.serviceWorker.getRegistration();
  if (registration) {
    registration.unregister();
  }
};
