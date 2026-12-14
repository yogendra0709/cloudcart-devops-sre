const dotenv = require('dotenv');

function loadEnv() {
  dotenv.config({ quiet: true });
}

function readRequired(env, name) {
  const value = env[name]?.trim();
  if (!value) throw new Error(`${name} is required.`);
  return value;
}

function readInt(env, name, { defaultValue, min, max }) {
  const value = env[name]?.trim() || String(defaultValue);
  if (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}.`);
  }
  return Number(value);
}

function readSecret(env, name) {
  const value = readRequired(env, name);
  if (Buffer.byteLength(value) < 32 || /^replace(?:[-_ ]|$)/i.test(value)) {
    throw new Error(`${name} must contain at least 32 bytes and replace the example value.`);
  }
  return value;
}

function readOrigin(env, name) {
  const raw = readRequired(env, name);
  try {
    const url = new URL(raw);
    if (/^https?:\/\/[^/?#\s@]+\/?$/i.test(raw) && url.pathname === '/') return url.origin;
  } catch {
    // Report the variable name only.
  }
  throw new Error(`${name} must be an HTTP(S) origin without credentials or a path.`);
}

function readLogLevel(env) {
  const value = env.LOG_LEVEL?.trim() || 'info';
  if (!['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'].includes(value)) {
    throw new Error('LOG_LEVEL is invalid.');
  }
  return value;
}

module.exports = { loadEnv, readRequired, readInt, readSecret, readOrigin, readLogLevel };
