const { HttpError } = require('./platform/http');
const { MAX_PRICE_CENTS, MAX_INVENTORY_INPUT } = require('./product');

function invalid(message) {
  return new HttpError(400, 'INVALID_INPUT', message);
}

function productId(value) {
  if (!/^[\da-f]{24}$/i.test(value)) throw invalid('Product ID must be a MongoDB ObjectId.');
  return value.toLowerCase();
}

function positiveQueryInt(value, field, fallback, maximum) {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value) || Number(value) > maximum) {
    throw invalid(`${field} must be an integer between 1 and ${maximum}.`);
  }
  return Number(value);
}

function pagination(query) {
  return {
    page: positiveQueryInt(query.page, 'page', 1, 10_000),
    limit: positiveQueryInt(query.limit, 'limit', 20, 100),
  };
}

function productInput(body, { partial = false } = {}) {
  const fields = ['name', 'description', 'priceCents', 'inventory'];
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw invalid('A product object is required.');
  }
  const keys = Object.keys(body);
  if (keys.length === 0 || keys.some((key) => !fields.includes(key))) {
    throw invalid('Supply product fields name, description, priceCents, or inventory.');
  }

  const product = {};
  if (!partial || Object.hasOwn(body, 'name')) {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (name.length < 2 || name.length > 120) throw invalid('Name must contain 2 to 120 characters.');
    product.name = name;
  }
  if (Object.hasOwn(body, 'description')) {
    if (typeof body.description !== 'string' || body.description.trim().length > 1000) {
      throw invalid('Description must contain at most 1000 characters.');
    }
    product.description = body.description.trim();
  }
  if (!partial || Object.hasOwn(body, 'priceCents')) {
    if (!Number.isSafeInteger(body.priceCents) || body.priceCents < 1 || body.priceCents > MAX_PRICE_CENTS) {
      throw invalid(`priceCents must be an integer between 1 and ${MAX_PRICE_CENTS}.`);
    }
    product.priceCents = body.priceCents;
  }
  if (!partial || Object.hasOwn(body, 'inventory')) {
    if (!Number.isSafeInteger(body.inventory) || body.inventory < 0 || body.inventory > MAX_INVENTORY_INPUT) {
      throw invalid(`inventory must be an integer between 0 and ${MAX_INVENTORY_INPUT}.`);
    }
    product.inventory = body.inventory;
  }
  return product;
}

function quantityInput(body) {
  const quantity = body?.quantity;
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 1000) {
    throw invalid('Quantity must be an integer between 1 and 1000.');
  }
  return quantity;
}

module.exports = { productId, pagination, productInput, quantityInput };
