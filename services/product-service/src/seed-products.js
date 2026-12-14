const mongoose = require('mongoose');
const pino = require('pino');
const { loadEnv, readRequired } = require('./platform/config');
const { openMongo } = require('./platform/mongo');
const { Product } = require('./product');

const logger = pino({ base: { service: 'product-service' } });
const samples = [
  {
    _id: '651000000000000000000001',
    name: 'Cloud Wireless Headphones',
    description: 'Over-ear wireless headphones with soft ear cushions and up to 30 hours of listening.',
    priceCents: 8900,
    inventory: 24,
  },
  {
    _id: '651000000000000000000002',
    name: 'Studio Mechanical Keyboard',
    description: 'A compact mechanical keyboard with tactile switches and USB-C connectivity.',
    priceCents: 10900,
    inventory: 18,
  },
  {
    _id: '651000000000000000000003',
    name: 'Orbit Wireless Mouse',
    description: 'A lightweight wireless mouse with quiet clicks and an adjustable sensor.',
    priceCents: 3900,
    inventory: 36,
  },
  {
    _id: '651000000000000000000004',
    name: 'Loop USB-C Hub',
    description: 'An aluminum hub with HDMI, USB-A, an SD card reader, and USB-C power passthrough.',
    priceCents: 4900,
    inventory: 30,
  },
  {
    _id: '651000000000000000000005',
    name: 'Canvas Laptop Sleeve',
    description: 'A padded canvas sleeve for 13- to 14-inch laptops with a zippered accessory pocket.',
    priceCents: 2900,
    inventory: 22,
  },
  {
    _id: '651000000000000000000006',
    name: 'Drift Insulated Bottle',
    description: 'A 20-ounce stainless steel bottle with double-wall insulation and a leakproof lid.',
    priceCents: 3200,
    inventory: 40,
  },
];

async function seedProducts() {
  loadEnv();
  await openMongo(mongoose, readRequired(process.env, 'MONGODB_URI'), 'products_db');
  const now = new Date();
  const result = await Product.bulkWrite(samples.map(({ _id, ...product }) => ({
    updateOne: {
      filter: { _id },
      update: { $setOnInsert: { ...product, createdAt: now, updatedAt: now } },
      upsert: true,
      timestamps: false,
    },
  })));
  logger.info({ insertedCount: result.upsertedCount }, 'Sample product seed completed.');
}

seedProducts()
  .catch(() => {
    logger.error('Could not seed products. Check MongoDB availability.');
    process.exitCode = 1;
  })
  .finally(async () => {
    try {
      await mongoose.disconnect();
    } catch {
      logger.error('Could not disconnect from MongoDB.');
      process.exitCode = 1;
    }
  });
