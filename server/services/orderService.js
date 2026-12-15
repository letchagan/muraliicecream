import crypto from 'node:crypto';
import { products } from '../../src/data/products.js';
import Order from '../models/Order.js';
import EmailLog from '../models/EmailLog.js';
import { renderOrderEmails } from './email/orderTemplates.js';
import { sendWithFailover } from './email/emailService.js';

const productIndex = new Map(products.map(product => [Number(product.id), product]));
const isEmail = value => typeof value === 'string' && value.length <= 254 && /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(value);
export const SALESPERSON_PRICE = 1000;
export const SCOOP_MATERIAL_PRICE = 250;
const cleanString = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';

export function prepareOrder(input, { paymentMethod, idempotencyKey, razorpayOrderId = null, razorpayPaymentId = null } = {}) {
  if (!input || typeof input !== 'object') throw Object.assign(new Error('Order data is required'), { status: 400 });
  if (!['cod', 'razorpay'].includes(paymentMethod)) throw Object.assign(new Error('Unsupported payment method'), { status: 400 });
  if (!idempotencyKey || !/^[\w:.-]{8,160}$/.test(idempotencyKey)) throw Object.assign(new Error('A valid idempotency key is required'), { status: 400 });

  const firstName = cleanString(input.firstName ?? input.customerInfo?.firstName, 80);
  const lastName = cleanString(input.lastName ?? input.customerInfo?.lastName, 80);
  const email = cleanString(input.email ?? input.customerInfo?.email, 254).toLowerCase();
  const phone = cleanString(input.phone ?? input.customerInfo?.phone, 30);
  const address = cleanString(input.address ?? input.customerInfo?.address, 250);
  const city = cleanString(input.city ?? input.customerInfo?.city, 100);
  const state = cleanString(input.state ?? input.customerInfo?.state, 100);
  const pincode = cleanString(input.pincode ?? input.customerInfo?.pincode, 20);

  if (!firstName || !lastName || !phone || !address || !city || !state || !pincode || !isEmail(email)) {
    throw Object.assign(new Error('Customer and delivery information is incomplete or invalid'), { status: 400 });
  }
  if (!Array.isArray(input.cartItems) || input.cartItems.length < 1 || input.cartItems.length > 100) {
    throw Object.assign(new Error('Order must contain between 1 and 100 products'), { status: 400 });
  }

  const items = input.cartItems.map(item => {
    const product = productIndex.get(Number(item.id ?? item.productId));
    const variantId = String(item.variant?.id ?? item.variantId ?? '');
    const variant = product?.variants?.find(candidate => candidate.id === variantId);
    const quantity = Number(item.quantity);
    if (!product || !variant || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 10000) {
      throw Object.assign(new Error('One or more order items are invalid'), { status: 400 });
    }
    const minimumQuantity = variant.size.includes('Bulk') ? 10
      : Number(product.id) === 19 ? 10
        : Number(product.id) === 18 ? 25
          : [12, 16].includes(Number(product.id)) ? 100
            : Number(product.id) === 9 ? 150
              : ['50ml', '100ml'].includes(variant.size) ? 200 : 1;
    if (quantity < minimumQuantity) {
      throw Object.assign(new Error(`Minimum order quantity for ${variant.size} is ${minimumQuantity}`), { status: 400 });
    }
    const unitPrice = Number(variant.price);
    return {
      productId: Number(product.id), variantId, name: product.name,
      size: variant.size, quantity, unitPrice,
      lineTotal: Math.round(unitPrice * quantity * 100) / 100,
    };
  });
  const subtotal = Math.round(items.reduce((sum, item) => sum + item.lineTotal, 0) * 100) / 100;
  const rawAddons = input.addons && typeof input.addons === 'object' ? input.addons : {};
  const salesPersonCount = Number(rawAddons.salesPersonCount || 0);
  if (!Number.isInteger(salesPersonCount) || salesPersonCount < 0 || salesPersonCount > 20) {
    throw Object.assign(new Error('Add-on selection is invalid'), { status: 400 });
  }
  // Scoop material is priced per set. `needsScoopMaterial` is accepted from older clients as one set.
  const scoopMaterialCount = rawAddons.scoopMaterialCount !== undefined
    ? Number(rawAddons.scoopMaterialCount)
    : (rawAddons.needsScoopMaterial === true ? 1 : 0);
  if (!Number.isInteger(scoopMaterialCount) || scoopMaterialCount < 0 || scoopMaterialCount > 50) {
    throw Object.assign(new Error('Add-on selection is invalid'), { status: 400 });
  }
  const addons = { salesPersonCount, scoopMaterialCount, needsScoopMaterial: scoopMaterialCount > 0 };
  const addonsTotal = salesPersonCount * SALESPERSON_PRICE + scoopMaterialCount * SCOOP_MATERIAL_PRICE;
  const totalAmount = Math.round((subtotal + addonsTotal) * 1.05 * 100) / 100;

  return {
    orderId: `MIC-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    idempotencyKey,
    ...(razorpayOrderId ? { razorpayOrderId } : {}),
    ...(razorpayPaymentId ? { razorpayPaymentId } : {}),
    customer: { firstName, lastName, email, phone },
    delivery: { address, city, state, pincode }, items, addons,
    subtotal, addonsTotal, totalAmount,
    paymentMethod,
    paymentStatus: paymentMethod === 'cod' ? 'cod' : 'paid',
    status: paymentMethod === 'cod' ? 'cash_on_delivery' : 'paid',
    instructions: cleanString(input.instructions ?? input.customerInfo?.instructions, 2000),
  };
}

export async function saveOrderOnce(orderData) {
  const existing = await Order.findOne({ $or: [
    { idempotencyKey: orderData.idempotencyKey },
    ...(orderData.razorpayPaymentId ? [{ razorpayPaymentId: orderData.razorpayPaymentId }] : []),
  ] });
  if (existing) return { order: existing, created: false };
  try {
    const order = await Order.findOneAndUpdate(
      { idempotencyKey: orderData.idempotencyKey },
      { $setOnInsert: orderData },
      { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
    );
    return { order, created: true };
  } catch (error) {
    if (error.code === 11000) {
      const existing = await Order.findOne({ $or: [
        { idempotencyKey: orderData.idempotencyKey },
        ...(orderData.razorpayPaymentId ? [{ razorpayPaymentId: orderData.razorpayPaymentId }] : []),
      ] });
      if (existing) return { order: existing, created: false };
    }
    throw error;
  }
}

const formatOrderForClient = order => ({
  ...order.toObject(),
  id: order.orderId,
  orderId: order.orderId,
  firstName: order.customer.firstName,
  lastName: order.customer.lastName,
  email: order.customer.email,
  phone: order.customer.phone,
  address: order.delivery.address,
  city: order.delivery.city,
  state: order.delivery.state,
  pincode: order.delivery.pincode,
  cartItems: order.items.map(item => ({ ...item.toObject?.() ?? item, id: item.productId, price: item.unitPrice, variant: { id: item.variantId, size: item.size } })),
});

export function toClientOrder(order) { return formatOrderForClient(order); }

async function processNotification(order, log) {
  const now = new Date();
  const claim = await EmailLog.findOneAndUpdate(
    { _id: log._id, $or: [
      { status: { $in: ['pending', 'failed'] } },
      { status: 'processing', leaseUntil: { $lt: now } },
    ] },
    { $set: { status: 'processing', leaseUntil: new Date(now.getTime() + 60000) } },
    { new: true },
  );
  if (!claim) return;

  const rendered = renderOrderEmails(order);
  const isCustomer = claim.type === 'CUSTOMER_CONFIRMATION';
  const result = await sendWithFailover({
    to: claim.recipient,
    subject: isCustomer ? `Order Confirmation - #${order.orderId}` : `New Ice Cream Order - #${order.orderId}`,
    html: isCustomer ? rendered.customer.html : rendered.provider.html,
    text: isCustomer ? rendered.customer.text : rendered.provider.text,
    metadata: { orderId: order.orderId, type: claim.type },
  }, {
    onAttempt: attempt => EmailLog.updateOne({ _id: claim._id }, { $push: { attempts: attempt }, $set: { leaseUntil: new Date(Date.now() + 60000) } }),
  });

  await EmailLog.updateOne({ _id: claim._id }, { $set: {
    status: result.success ? 'sent' : 'failed',
    provider: result.provider || null,
    messageId: result.messageId || null,
    lastError: result.error ? `${result.error.code}: ${result.error.message}` : null,
    sentAt: result.success ? new Date() : null,
    leaseUntil: null,
  } });
}

export async function queueOrderNotifications(order) {
  const providerEmail = process.env.PROVIDER_EMAIL;
  if (!isEmail(providerEmail)) {
    console.error(`[EMAIL] Order ${order.orderId} notification is pending: PROVIDER_EMAIL is not configured`);
  }
  // A missing PROVIDER_EMAIL must not block the customer's confirmation:
  // the shop notice is only queued once an address is configured.
  const entries = [
    { orderId: order.orderId, type: 'CUSTOMER_CONFIRMATION', recipient: order.customer.email },
    ...(isEmail(providerEmail)
      ? [{ orderId: order.orderId, type: 'PROVIDER_NOTIFICATION', recipient: providerEmail }]
      : []),
  ];
  const logs = await Promise.all(entries.map(entry => EmailLog.findOneAndUpdate(
    { orderId: entry.orderId, type: entry.type },
    { $setOnInsert: { ...entry, status: 'pending', attempts: [] } },
    { upsert: true, new: true, runValidators: true },
  )));
  await Order.updateOne({ orderId: order.orderId }, { $set: { notificationStatus: 'processing' } });
  void Promise.all(logs.map(log => processNotification(order, log)))
    .then(async () => {
      const statuses = await EmailLog.find({ orderId: order.orderId }).select('status').lean();
      const status = statuses.length && statuses.every(entry => entry.status === 'sent') ? 'sent'
        : statuses.some(entry => entry.status === 'pending' || entry.status === 'processing') ? 'processing' : 'failed';
      const sentLog = await EmailLog.findOne({ orderId: order.orderId, status: 'sent' }).sort({ sentAt: 1 }).lean();
      const totalAttempts = await EmailLog.aggregate([{ $match: { orderId: order.orderId } }, { $project: { count: { $size: '$attempts' } } }, { $group: { _id: null, total: { $sum: '$count' } } }]);
      const failedLog = await EmailLog.findOne({ orderId: order.orderId, status: 'failed' }).sort({ updatedAt: -1 }).lean();
      await Order.updateOne({ orderId: order.orderId }, { $set: {
        notificationStatus: status,
        notificationProvider: sentLog?.provider || null,
        notificationAttempts: totalAttempts[0]?.total || 0,
        notificationLastError: failedLog?.lastError || null,
        notificationSentAt: status === 'sent' ? sentLog?.sentAt || new Date() : null,
      } });
    })
    .catch(error => console.error(`[EMAIL] Notification processing failed for order ${order.orderId}: ${error.message}`));
}

export async function recoverPendingNotifications() {
  const incompleteOrders = await Order.find({ notificationStatus: 'pending', paymentStatus: { $ne: 'pending' } }).limit(100);
  for (const order of incompleteOrders) {
    await queueOrderNotifications(order);
  }
  const logs = await EmailLog.find({ $or: [
    { status: 'pending' }, { status: 'processing', leaseUntil: { $lt: new Date() } },
  ] }).limit(100);
  for (const log of logs) {
    const order = await Order.findOne({ orderId: log.orderId });
    if (order) void processNotification(order, log).catch(error => console.error(`[EMAIL] Recovery failed for ${log.orderId}: ${error.message}`));
  }
}

export async function retryOrderNotifications(orderId) {
  const order = await Order.findOne({ orderId });
  if (!order) return { error: 'not_found' };
  let logs = await EmailLog.find({ orderId });
  if (!logs.length) {
    await queueOrderNotifications(order);
    logs = await EmailLog.find({ orderId });
  }
  const providerEmail = process.env.PROVIDER_EMAIL;
  if (isEmail(providerEmail)) {
    await EmailLog.updateOne({ orderId, type: 'PROVIDER_NOTIFICATION', status: 'failed' }, { $set: { recipient: providerEmail } });
    logs = await EmailLog.find({ orderId });
  }
  const retryable = logs.filter(log => log.status === 'failed');
  if (!retryable.length) return { order, retryable: false };
  await Promise.all(retryable.map(log => processNotification(order, log)));
  const refreshedLogs = await EmailLog.find({ orderId });
  const sent = refreshedLogs.every(log => log.status === 'sent');
  await Order.updateOne({ orderId }, { $set: { notificationStatus: sent ? 'sent' : 'failed' } });
  return { order, retryable: true };
}
