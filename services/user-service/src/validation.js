const { HttpError } = require('./platform/http');

function credentials(body) {
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new HttpError(400, 'INVALID_INPUT', 'A valid email address is required.');
  }

  const { password } = body;
  if (typeof password !== 'string' || Buffer.byteLength(password) > 72 || [...password].length < 8) {
    throw new HttpError(400, 'INVALID_INPUT', 'Password must contain at least 8 characters and at most 72 UTF-8 bytes.');
  }

  return { email, password };
}

function registration(body) {
  const details = credentials(body);
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (name.length < 2 || name.length > 100) {
    throw new HttpError(400, 'INVALID_INPUT', 'Name must contain 2 to 100 characters.');
  }
  return { ...details, name };
}

module.exports = { credentials, registration };
