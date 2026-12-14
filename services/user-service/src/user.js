const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
  email: { type: String, required: true, unique: true, trim: true, lowercase: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ['customer', 'admin'], required: true, default: 'customer' },
}, { timestamps: true });

const User = mongoose.model('User', schema);

function publicUser(user) {
  return { id: String(user._id), name: user.name, email: user.email, role: user.role };
}

module.exports = { User, publicUser };
