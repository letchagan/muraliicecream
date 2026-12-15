import mongoose from 'mongoose';

const itemSchema = new mongoose.Schema({
  productId: { type: Number, required: true },
  variantId: { type: String, required: true },
  name: { type: String, required: true },
  size: { type: String, required: true },
  quantity: { type: Number, required: true, min: 1 },
  unitPrice: { type: Number, required: true, min: 0 },
  lineTotal: { type: Number, required: true, min: 0 },
}, { _id: false });

const orderSchema = new mongoose.Schema({
  orderId: { type: String, required: true, unique: true, index: true },
  idempotencyKey: { type: String, required: true, unique: true, index: true },
  razorpayOrderId: { type: String, default: null, index: true },
  razorpayPaymentId: { type: String, default: undefined, unique: true, sparse: true },
  customer: {
    firstName: { type: String, required: true },
    lastName: { type: String, required: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    phone: { type: String, required: true },
  },
  delivery: {
    address: { type: String, required: true },
    city: { type: String, required: true },
    state: { type: String, required: true },
    pincode: { type: String, required: true },
  },
  items: { type: [itemSchema], required: true, validate: value => value.length > 0 },
  addons: {
    salesPersonCount: { type: Number, default: 0, min: 0, max: 20 },
    scoopMaterialCount: { type: Number, default: 0, min: 0, max: 50 },
    needsScoopMaterial: { type: Boolean, default: false },
  },
  subtotal: { type: Number, required: true, min: 0 },
  addonsTotal: { type: Number, default: 0, min: 0 },
  totalAmount: { type: Number, required: true, min: 0 },
  paymentMethod: { type: String, enum: ['cod', 'razorpay'], required: true },
  paymentStatus: { type: String, enum: ['pending', 'cod', 'paid'], required: true },
  status: { type: String, enum: ['pending', 'cash_on_delivery', 'paid'], required: true },
  deliveryStatus: { type: String, enum: ['pending', 'dispatched', 'delivered'], default: 'pending' },
  instructions: { type: String, default: '' },
  orderDate: { type: Date, default: Date.now },
  notificationStatus: { type: String, enum: ['not_started', 'pending', 'processing', 'sent', 'failed'], default: 'pending' },
  notificationProvider: { type: String, default: null },
  notificationAttempts: { type: Number, default: 0 },
  notificationLastError: { type: String, default: null },
  notificationSentAt: { type: Date, default: null },
  providerCommunicationStatus: { type: String, enum: ['none', 'replied'], default: 'none' },
}, { timestamps: true, strict: true });

export default mongoose.models.Order || mongoose.model('Order', orderSchema);
