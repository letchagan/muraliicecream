import mongoose from 'mongoose';

const attemptSchema = new mongoose.Schema({
  provider: { type: String, required: true },
  status: { type: String, enum: ['failed', 'sent'], required: true },
  code: { type: String, default: null },
  error: { type: String, default: null },
  messageId: { type: String, default: null },
  attemptedAt: { type: Date, default: Date.now },
}, { _id: false });

const emailLogSchema = new mongoose.Schema({
  orderId: { type: String, required: true, index: true },
  type: { type: String, enum: ['CUSTOMER_CONFIRMATION', 'PROVIDER_NOTIFICATION'], required: true },
  recipient: { type: String, required: true },
  status: { type: String, enum: ['pending', 'processing', 'sent', 'failed'], default: 'pending', index: true },
  deliveryStatus: { type: String, enum: ['unknown', 'delivered', 'bounced', 'rejected', 'opened', 'clicked', 'failed'], default: 'unknown' },
  provider: { type: String, default: null },
  messageId: { type: String, default: null },
  attempts: { type: [attemptSchema], default: [] },
  lastError: { type: String, default: null },
  sentAt: { type: Date, default: null },
  leaseUntil: { type: Date, default: null },
}, { timestamps: true });

emailLogSchema.index({ orderId: 1, type: 1 }, { unique: true });
emailLogSchema.index({ provider: 1, messageId: 1 }, { sparse: true });

export default mongoose.models.EmailLog || mongoose.model('EmailLog', emailLogSchema);
