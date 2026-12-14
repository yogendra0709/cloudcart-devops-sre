const mongoose = require('mongoose');

const MAX_PRICE_CENTS = 100_000_000;
const MAX_INVENTORY_INPUT = 1_000_000_000;

const schema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, minlength: 2, maxlength: 120 },
  description: { type: String, default: '', trim: true, maxlength: 1000 },
  priceCents: { type: Number, required: true, min: 1, max: MAX_PRICE_CENTS, validate: Number.isSafeInteger },
  inventory: { type: Number, required: true, min: 0, validate: Number.isSafeInteger },
}, { timestamps: true });
schema.index({ name: 1, _id: 1 });

const Product = mongoose.model('Product', schema);

function publicProduct(product) {
  return {
    id: String(product._id),
    name: product.name,
    description: product.description,
    priceCents: product.priceCents,
    inventory: product.inventory,
  };
}

module.exports = { Product, publicProduct, MAX_PRICE_CENTS, MAX_INVENTORY_INPUT };
