const mongoose = require('mongoose');
const pino = require('pino');
const { hashPassword } = require('./password');
const { loadEnv, readRequired } = require('./platform/config');
const { openMongo } = require('./platform/mongo');
const { User } = require('./user');
const { registration } = require('./validation');

const logger = pino({ base: { service: 'user-service' } });

async function seedAdmin() {
  loadEnv();
  const env = process.env;
  const { name, email, password } = registration({
    name: env.ADMIN_NAME, email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD,
  });
  await openMongo(mongoose, readRequired(env, 'MONGODB_URI'), 'users_db');
  await User.init();

  const existing = await User.findOne({ email });
  if (existing?.role === 'admin') {
    logger.info('Admin already exists.');
    return;
  }
  if (existing) {
    logger.error('Admin email already belongs to a customer. Choose a different email.');
    process.exitCode = 1;
    return;
  }

  const passwordHash = await hashPassword(password);
  await User.create({ name, email, passwordHash, role: 'admin' });
  logger.info('Admin account created.');
}

seedAdmin()
  .catch(() => {
    logger.error('Could not seed admin. Check admin variables and MongoDB availability.');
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
