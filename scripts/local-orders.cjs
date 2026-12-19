// Deliberately independent of api/submit-order.js: no external clients or credentials.
const express = require('express');
const { mkdir, writeFile, readFile } = require('node:fs/promises');
const path = require('node:path');
const { createOrderService, OrderError, publicStatus, validId } = require('../server/order-service.cjs');
const { createLocalCatalog } = require('../server/catalog-local.cjs');

function createLocalOrdersApp(directory, { catalogSecret } = {}) {
  const app = express();
  const catalog = createLocalCatalog(path.join(directory, 'catalog'), catalogSecret);
  app.all('/api/catalog', catalog.read);
  // Register before express.json: the receiver expects a bounded binary XLSX body.
  app.all('/api/catalog-sync', catalog.upload);
  app.use(express.json({ limit: '1mb' }));
  // Exercise the real validation and expiry logic, but only against local files.
  const filename = (id) => path.join(directory, `${id}.json`);
  const service = createOrderService({
    catalog: catalog.getCatalog,
    telegram: { send: async () => {} },
    sheets: {
      async lookup(id) {
        try {
          const saved = JSON.parse(await readFile(filename(id), 'utf8'));
          return { existing: { id, hash: saved.hash, sheetsDone: true } };
        } catch (error) {
          if (error.code === 'ENOENT') return { existing: null };
          throw error;
        }
      },
      async ensure(order) {
        const record = { ...order.payload, orderId: order.id, hash: order.hash, total: order.total,
          receivedAt: order.createdAt, testMode: true, delivery: { telegram: 'not_sent', googleSheets: 'not_sent' } };
        await mkdir(directory, { recursive: true });
        try {
          await writeFile(filename(order.id), JSON.stringify(record, null, 2) + '\n', { flag: 'wx' });
          return true;
        } catch (error) {
          if (error.code !== 'EEXIST') throw error;
          const { existing } = await this.lookup(order.id);
          if (existing?.hash !== order.hash) throw new OrderError(409, 'Заказ уже записан с другим составом.');
          return false;
        }
      },
    },
  });
  app.post('/api/submit-order', async (req, res) => {
    try {
      const order = await service.submit(req.body);
      return res.json({ ...publicStatus(order), testMode: true });
    } catch (error) {
      if (error instanceof OrderError) return res.status(error.status).json({ error: error.message });
      return res.status(503).json({ error: 'Не удалось сохранить тестовый заказ.' });
    }
  });
  app.get('/api/order-status', async (req, res) => {
    if (!validId(req.query.orderId)) return res.status(400).json({ error: 'Invalid order id' });
    try {
      const order = await service.find(req.query.orderId);
      if (!order) return res.status(404).json({ status: 'not_found' });
      return res.json({ ...publicStatus(order), testMode: true });
    } catch {
      return res.status(503).json({ error: 'Не удалось проверить тестовый заказ.' });
    }
  });
  app.use('/api', (req, res) => res.status(404).json({ error: 'Unknown local API route' }));
  return app;
}

module.exports = { createLocalOrdersApp };
