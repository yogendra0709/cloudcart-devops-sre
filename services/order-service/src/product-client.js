const { fetchJson } = require('./platform/fetch');
const { HttpError } = require('./platform/http');

function productFailure(error) {
  if (error.kind === 'timeout' || error.status === 504) {
    return new HttpError(504, 'PRODUCT_SERVICE_TIMEOUT', 'The product service timed out.');
  }
  if (error.kind === 'unavailable' || error.status >= 500) {
    return new HttpError(503, 'PRODUCT_SERVICE_UNAVAILABLE', 'The product service is unavailable.');
  }
  return new HttpError(502, 'PRODUCT_SERVICE_BAD_RESPONSE', 'The product service returned an unexpected response.');
}

function createProductClient({ productServiceUrl, internalToken, upstreamTimeoutMs, request = fetchJson }) {
  function inventoryRequest(action, { productId, quantity }, ids) {
    return request(`${productServiceUrl}/internal/inventory/${productId}/${action}`, {
      method: 'POST',
      headers: { 'x-internal-token': internalToken },
      body: { quantity },
      ids,
      timeoutMs: upstreamTimeoutMs,
    });
  }

  return {
    async isReady(ids) {
      const result = await request(`${productServiceUrl}/ready`, { timeoutMs: upstreamTimeoutMs, ids });
      return result.status === 200 && result.body?.status === 'ready' && result.body.service === 'product-service';
    },
    async reserve(line, ids) {
      let result;
      try {
        result = await inventoryRequest('reserve', line, ids);
      } catch (error) {
        throw productFailure(error);
      }

      if (result.status === 404 && result.body?.error?.code === 'PRODUCT_NOT_FOUND') {
        throw new HttpError(400, 'INVALID_PRODUCT', 'A requested product does not exist.');
      }
      if (result.status === 409 && result.body?.error?.code === 'INSUFFICIENT_INVENTORY') {
        throw new HttpError(409, 'INSUFFICIENT_INVENTORY', 'A requested product has insufficient inventory.');
      }

      const { item } = result.body ?? {};
      if (result.status !== 200 || item?.productId !== line.productId || item.quantity !== line.quantity ||
          typeof item.name !== 'string' || !item.name.trim() || !Number.isSafeInteger(item.unitPriceCents) ||
          item.unitPriceCents < 1 || item.unitPriceCents > 100000000) {
        throw productFailure(result);
      }
      return { ...line, name: item.name, unitPriceCents: item.unitPriceCents };
    },
    async release(line, ids) {
      const result = await inventoryRequest('release', line, ids);
      if (result.status !== 204) throw productFailure(result);
    },
  };
}

module.exports = { createProductClient };
