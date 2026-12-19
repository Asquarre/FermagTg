const { createOrderService } = require('./order-service.cjs');
const { createIntegrations } = require('./order-integrations.cjs');
const { getCatalog } = require('./catalog-runtime.cjs');
const { waitUntil } = require('@vercel/functions');
let service;
function getService() {
  if (!service) {
    service = createOrderService({ ...createIntegrations(),
      catalog: getCatalog, waitUntil });
  }
  return service;
}
module.exports = { getService };
