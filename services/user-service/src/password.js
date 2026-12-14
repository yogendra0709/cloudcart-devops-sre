const bcrypt = require('bcrypt');

const PASSWORD_COST = 12;
// Do equivalent bcrypt work when the account lookup returns no user.
const DUMMY_PASSWORD_HASH = '$2b$12$LQv3c1yqBWVHxkd0LHAkCOYz6Ttx/6q/Pm5gPew2d5K51LlbGHtq.';

function hashPassword(password) {
  return bcrypt.hash(password, PASSWORD_COST);
}

function matchesPassword(password, hash) {
  return bcrypt.compare(password, hash ?? DUMMY_PASSWORD_HASH);
}

module.exports = { hashPassword, matchesPassword };
