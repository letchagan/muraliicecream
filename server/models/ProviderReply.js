import mongoose from 'mongoose';

const providerReplySchema = new mongoose.Schema({
  provider: { type: String, required: true },
  inboundId: { type: String, required: true, unique: true },
  orderId: { type: String, required: true, index: true },
  from: { type: String, required: true },
  subject: { type: String, required: true },
  text: { type: String, default: '' },
  receivedAt: { type: Date, default: Date.now },
}, { timestamps: true, strict: true });

export default mongoose.models.ProviderReply || mongoose.model('ProviderReply', providerReplySchema);
