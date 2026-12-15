import mongoose from 'mongoose';

const emailEventSchema = new mongoose.Schema({
  provider: { type: String, required: true },
  eventId: { type: String, required: true },
  messageId: { type: String, default: null },
  type: { type: String, required: true },
  occurredAt: { type: Date, default: Date.now },
  payload: { type: mongoose.Schema.Types.Mixed, default: {} },
}, { timestamps: true, strict: true });

emailEventSchema.index({ provider: 1, eventId: 1 }, { unique: true });

export default mongoose.models.EmailEvent || mongoose.model('EmailEvent', emailEventSchema);
