const { authenticate, requireAdmin, requireInternalToken } = require('./platform/auth');
const { createHttpApp, HttpError } = require('./platform/http');
const { Product, publicProduct } = require('./product');
const { productId, pagination, productInput, quantityInput } = require('./validation');

function productNotFound() {
  return new HttpError(404, 'PRODUCT_NOT_FOUND', 'Product was not found.');
}

function createApp({ jwtSecret, internalApiToken, productModel = Product, checkReady, logLevel, logger }) {
  const runtime = createHttpApp({ service: 'product-service', checkReady, logLevel, logger });
  const { app } = runtime;
  const admin = [authenticate(jwtSecret), requireAdmin];
  const internal = requireInternalToken(internalApiToken);

  app.get('/api/products', async (req, res) => {
    const { page, limit } = pagination(req.query);
    const [products, total] = await Promise.all([
      productModel.find().sort({ name: 1, _id: 1 }).skip((page - 1) * limit).limit(limit).lean(),
      productModel.countDocuments(),
    ]);
    res.json({ products: products.map(publicProduct), page, limit, total });
  });

  app.get('/api/products/:id', async (req, res) => {
    const product = await productModel.findById(productId(req.params.id));
    if (!product) throw productNotFound();
    res.json({ product: publicProduct(product) });
  });

  app.post('/api/products', admin, async (req, res) => {
    const product = await productModel.create(productInput(req.body));
    res.status(201).json({ product: publicProduct(product) });
  });

  app.patch('/api/products/:id', admin, async (req, res) => {
    const id = productId(req.params.id);
    const updates = productInput(req.body, { partial: true });
    const product = await productModel.findByIdAndUpdate(id, { $set: updates }, {
      returnDocument: 'after', runValidators: true,
    });
    if (!product) throw productNotFound();
    res.json({ product: publicProduct(product) });
  });

  app.delete('/api/products/:id', admin, async (req, res) => {
    const result = await productModel.deleteOne({ _id: productId(req.params.id) });
    if (result.deletedCount === 0) throw productNotFound();
    res.status(204).end();
  });

  app.post('/internal/inventory/:id/reserve', internal, async (req, res) => {
    const id = productId(req.params.id);
    const quantity = quantityInput(req.body);
    const product = await productModel.findOneAndUpdate(
      { _id: id, inventory: { $gte: quantity } },
      { $inc: { inventory: -quantity } },
      { returnDocument: 'after' },
    );
    if (!product) {
      if (!await productModel.exists({ _id: id })) throw productNotFound();
      throw new HttpError(409, 'INSUFFICIENT_INVENTORY', 'There is not enough inventory for this product.');
    }

    res.json({
      item: { productId: String(product._id), name: product.name, unitPriceCents: product.priceCents, quantity },
    });
  });

  app.post('/internal/inventory/:id/release', internal, async (req, res) => {
    const id = productId(req.params.id);
    const quantity = quantityInput(req.body);
    const result = await productModel.updateOne({ _id: id }, { $inc: { inventory: quantity } });
    if (result.matchedCount === 0) throw productNotFound();
    res.status(204).end();
  });

  runtime.finish();
  return runtime;
}

module.exports = { createApp };
