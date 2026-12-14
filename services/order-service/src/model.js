const mongoose = require('mongoose');

const { Schema } = mongoose;
const statuses = ['placed', 'processing', 'shipped', 'delivered'];

const itemSchema = new Schema({
  productId: { type: Schema.Types.ObjectId, required: true },
  name: { type: String, required: true },
  quantity: { type: Number, required: true, min: 1, max: 100 },
  unitPriceCents: { type: Number, required: true, min: 1, max: 100000000 },
}, { _id: false });

const orderSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, required: true },
  items: { type: [itemSchema], required: true },
  totalCents: { type: Number, required: true, min: 1 },
  status: { type: String, enum: statuses, default: 'placed', required: true },
}, { timestamps: true, bufferCommands: false });

orderSchema.index({ userId: 1, createdAt: -1, _id: -1 });

const Order = mongoose.model('Order', orderSchema);

function createOrderRepository(model = Order) {
  return {
    create(data) {
      return model.create(data);
    },
    async list(userId, page, limit) {
      const filter = { userId };
      const [orders, total] = await Promise.all([
        model.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
        model.countDocuments(filter),
      ]);
      return { orders, total };
    },
    get(id, userId) {
      const filter = userId ? { _id: id, userId } : { _id: id };
      return model.findOne(filter).lean();
    },
    transition(id, from, to) {
      return model.findOneAndUpdate({ _id: id, status: from }, { $set: { status: to } }, {
        new: true,
        runValidators: true,
      }).lean();
    },
  };
}

module.exports = { Order, createOrderRepository, statuses };
