const { hashPassword, matchesPassword } = require('./password');
const { authenticate, issueToken } = require('./platform/auth');
const { createHttpApp, HttpError } = require('./platform/http');
const { User, publicUser } = require('./user');
const { credentials, registration } = require('./validation');

function createApp({ jwtSecret, jwtExpiresIn = '1h', userModel = User, checkReady, logLevel, logger }) {
  const runtime = createHttpApp({ service: 'user-service', checkReady, logLevel, logger });
  const { app } = runtime;

  function session(user) {
    return { user: publicUser(user), token: issueToken(user, jwtSecret, jwtExpiresIn) };
  }

  app.use('/api/users', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  app.post('/api/users/register', async (req, res) => {
    const { name, email, password } = registration(req.body);
    const passwordHash = await hashPassword(password);
    let user;
    try {
      user = await userModel.create({ name, email, passwordHash, role: 'customer' });
    } catch (error) {
      if (error.code === 11000) {
        throw new HttpError(409, 'EMAIL_IN_USE', 'An account already uses this email address.');
      }
      throw error;
    }
    res.status(201).json(session(user));
  });

  app.post('/api/users/login', async (req, res) => {
    const { email, password } = credentials(req.body);
    const user = await userModel.findOne({ email }).select('+passwordHash');
    const matches = await matchesPassword(password, user?.passwordHash);
    if (!user || !matches) {
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
    }
    res.json(session(user));
  });

  app.get('/api/users/me', authenticate(jwtSecret), async (req, res) => {
    const user = await userModel.findById(req.auth.userId);
    if (!user) {
      throw new HttpError(404, 'USER_NOT_FOUND', 'User profile was not found.');
    }
    res.json({ user: publicUser(user) });
  });

  runtime.finish();
  return runtime;
}

module.exports = { createApp };
