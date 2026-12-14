const { timingSafeEqual } = require('node:crypto');
const jwt = require('jsonwebtoken');
const { HttpError } = require('./http');

const issuer = 'cloudcart-user-service';
const audience = 'cloudcart';
const validUserId = /^[a-f0-9]{24}$/i;

function issueToken(user, secret, expiresIn) {
  return jwt.sign({ role: user.role }, secret, {
    algorithm: 'HS256', issuer, audience, subject: String(user._id ?? user.id), expiresIn,
  });
}

function authenticate(secret) {
  return (req, _res, next) => {
    const token = /^Bearer ([^\s]+)$/i.exec(req.get('authorization') || '')?.[1];
    try {
      if (!token) throw new Error();
      const { sub, role, exp } = jwt.verify(token, secret, { algorithms: ['HS256'], issuer, audience });
      if (typeof sub !== 'string' || !validUserId.test(sub) || !['customer', 'admin'].includes(role) || !Number.isFinite(exp)) {
        throw new Error();
      }
      req.auth = { userId: sub.toLowerCase(), role };
    } catch {
      return next(new HttpError(401, 'UNAUTHENTICATED', 'A valid access token is required.'));
    }
    next();
  };
}

function requireAdmin(req, _res, next) {
  if (req.auth?.role !== 'admin') {
    return next(new HttpError(403, 'FORBIDDEN', 'Administrator access is required.'));
  }
  next();
}

function requireInternalToken(secret) {
  const expected = Buffer.from(secret);
  return (req, _res, next) => {
    const actual = Buffer.from(req.get('x-internal-token') || '');
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
      return next(new HttpError(401, 'UNAUTHENTICATED', 'A valid internal service token is required.'));
    }
    next();
  };
}

module.exports = { authenticate, requireAdmin, requireInternalToken, issueToken };
