import express from 'express';
import bodyParser from 'body-parser';
import path from 'path';
import { fileURLToPath } from 'url';
import Razorpay from 'razorpay';
import crypto from 'crypto';
import dotenv from 'dotenv';
import rateLimit from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import helmet from 'helmet';
import mongoose from 'mongoose';
import Order from './server/models/Order.js';
import EmailLog from './server/models/EmailLog.js';
import EmailEvent from './server/models/EmailEvent.js';
import ProviderReply from './server/models/ProviderReply.js';
import { prepareOrder, saveOrderOnce, toClientOrder, queueOrderNotifications, retryOrderNotifications, recoverPendingNotifications } from './server/services/orderService.js';
import { getProviderHealth } from './server/services/email/providers/index.js';
import { verifyHmac } from './server/services/email/webhookSecurity.js';
import { Resend } from 'resend';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

// Render (and most hosts) put the app behind one reverse proxy. Without this every visitor
// shares the proxy's IP and the rate limiters below throttle the whole site at once.
app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS || 1));

// Wrap async route handlers so rejected promises reach the error handler instead of hanging.
const asyncHandler = handler => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

// ============================================================
// SECURITY: Helmet middleware — security headers
// ============================================================
app.use(helmet({
  crossOriginResourcePolicy: { policy: "cross-origin" },
  contentSecurityPolicy: false, // Disabled for Razorpay scripts to load
}));

// ============================================================
// SECURITY: Rate limiting
// ============================================================
const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // limit each IP to 100 requests per windowMs
  message: { success: false, message: 'Too many requests, please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10, // Stricter limit for auth attempts
  message: { success: false, message: 'Too many login attempts, please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
});

const contactLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 5, // 5 contact messages per hour per IP
  message: { success: false, message: 'Too many messages sent. Please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
});

const orderLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 20, // 20 order emails per hour per IP
  message: { success: false, message: 'Too many orders. Please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
});

app.use(generalLimiter);

// ============================================================
// SECURITY: Input sanitization helper
// ============================================================
const sanitizeInput = (input) => {
  if (typeof input === 'string') {
    return input
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#x27;')
      .replace(/\//g, '&#x2F;')
      .trim();
  }
  return input;
};

const sanitizeObject = (obj) => {
  if (typeof obj !== 'object' || obj === null) return obj;
  const sanitized = Array.isArray(obj) ? [] : {};
  for (const [key, value] of Object.entries(obj)) {
    sanitized[key] = typeof value === 'string' ? sanitizeInput(value) : value;
  }
  return sanitized;
};

// Resend — HTTP email API (reliable from cloud hosts, unlike SMTP)
// Free tier: 100 emails/day. Sign up at https://resend.com
const resend = process.env.RESEND_API_KEY
  ? new Resend(process.env.RESEND_API_KEY)
  : null;

const FROM_EMAIL = process.env.RESEND_FROM_EMAIL || 'onboarding@resend.dev';

// Initialize Razorpay (server-side only — live key never exposed to frontend)
const razorpay = new Razorpay({
  key_id: process.env.RAZORPAY_KEY_ID,
  key_secret: process.env.RAZORPAY_KEY_SECRET,
});

// Development may use an ephemeral signing secret. Production requires persistent credentials.
const JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(64).toString('hex');
const ADMIN_USERNAME = process.env.ADMIN_USERNAME || '';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
if (process.env.NODE_ENV === 'production' && (!process.env.JWT_SECRET || !ADMIN_USERNAME || !ADMIN_PASSWORD)) {
  throw new Error('JWT_SECRET, ADMIN_USERNAME and ADMIN_PASSWORD must be configured in production');
}

// CORS Middleware
app.use((req, res, next) => {
  const allowedOrigins = [
    'https://whitesmoke-squirrel-325874.hostingersite.com',
    'https://muraliicecream.org',
    'https://muraliicecream.com',
    'https://muraliicecream.onrender.com',
    'http://localhost:5173',
    'http://localhost:3000',
    'https://localhost:5173'
  ];

  const origin = req.headers.origin;

  // Only allow-listed browser origins get CORS headers. Server-to-server callers (webhooks)
  // send no Origin header and do not need them.
  if (origin && allowedOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Vary', 'Origin');
  }

  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Idempotency-Key');
  res.setHeader('Access-Control-Max-Age', '86400');

  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }

  next();
});

// Middleware
app.use(bodyParser.json({ limit: '10kb', verify: (req, res, buffer) => { req.rawBody = Buffer.from(buffer); } })); // preserve raw signed webhook bodies

// Note: Frontend is hosted on Hostinger — Render is API-only.
// No static file serving needed here.

// ============================================================
// SECURITY: Admin Authentication — JWT-based
// ============================================================
app.post('/api/auth/login', authLimiter, (req, res) => {
  const { username, password } = req.body;

  if (!ADMIN_USERNAME || !ADMIN_PASSWORD) {
    return res.status(503).json({ success: false, message: 'Admin authentication is not configured' });
  }

  if (!username || !password) {
    return res.status(400).json({ success: false, message: 'Username and password are required' });
  }

  const sanitizedUsername = sanitizeInput(username);

  if (sanitizedUsername === ADMIN_USERNAME && password === ADMIN_PASSWORD) {
    // Create JWT token (8 hour expiry)
    const token = jwt.sign(
      { username: sanitizedUsername, role: 'admin' },
      JWT_SECRET,
      { expiresIn: '8h' }
    );

    return res.json({
      success: true,
      token,
      expiresIn: 8 * 60 * 60 * 1000 // 8 hours in ms
    });
  }

  return res.status(401).json({ success: false, message: 'Invalid credentials' });
});

// SECURITY: Verify JWT middleware
const verifyToken = (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ success: false, message: 'Authentication required' });
  }

  const token = authHeader.split(' ')[1];
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded;
    next();
  } catch (error) {
    return res.status(401).json({ success: false, message: 'Invalid or expired token' });
  }
};

// Verify token endpoint (for session validation)
app.get('/api/auth/verify', verifyToken, (req, res) => {
  res.json({ success: true, user: req.user });
});

// Razorpay Payment Routes

// Create Razorpay Order
app.post('/api/payment/create-order', async (req, res) => {
  try {
    if (!databaseReady()) return res.status(503).json({ success: false, message: 'Order database is temporarily unavailable' });
    const { amount, currency = 'INR', receipt, orderData } = req.body;
    if (!receipt || !/^[\w.-]{8,40}$/.test(String(receipt))) {
      return res.status(400).json({ success: false, message: 'A valid payment receipt id is required' });
    }
    const checkout = prepareOrder(orderData, {
      paymentMethod: 'razorpay',
      idempotencyKey: `razorpay-order:${String(receipt || '')}`,
    });
    if (currency !== 'INR' || !Number.isFinite(Number(amount)) || Math.round(Number(amount) * 100) !== Math.round(checkout.totalAmount * 100)) {
      return res.status(400).json({ success: false, message: 'Order amount does not match the server-calculated total' });
    }
    const existingOrder = await Order.findOne({ idempotencyKey: checkout.idempotencyKey });
    if (existingOrder?.razorpayOrderId && existingOrder.paymentStatus === 'pending') {
      if (Math.round(existingOrder.totalAmount * 100) !== Math.round(checkout.totalAmount * 100)) {
        return res.status(409).json({ success: false, message: 'Your cart changed since this payment was started. Please try again.' });
      }
      const existingGatewayOrder = await razorpay.orders.fetch(existingOrder.razorpayOrderId);
      return res.json({ success: true, order: existingGatewayOrder, key_id: process.env.RAZORPAY_KEY_ID });
    }
    if (existingOrder?.paymentStatus === 'paid') {
      return res.status(409).json({ success: false, message: 'This checkout has already been paid' });
    }

    const options = {
      amount: Math.round(checkout.totalAmount * 100), // Convert trusted catalog total to paise
      currency,
      receipt: String(receipt),
      notes: (() => {
        const customer = { ...checkout.customer, ...checkout.delivery };
        const items = checkout.items;

        const productSummary = items
          .map(item => `${item.quantity}x ${item.name} (${item.size})`)
          .join(', ') || 'N/A';

        const customerName = `${customer.firstName || ''} ${customer.lastName || ''}`.trim() || 'N/A';
        const address = [
          customer.address,
          customer.city,
          customer.state,
          customer.pincode
        ].filter(Boolean).join(', ') || 'N/A';

        return {
          customer_name: customerName,
          products: productSummary.slice(0, 250),
          delivery_address: address.slice(0, 250),
          phone: customer.phone || 'N/A',
        };
      })()
    };

    const order = await razorpay.orders.create(options);
    checkout.razorpayOrderId = order.id;
    checkout.paymentStatus = 'pending';
    checkout.status = 'pending';
    checkout.notificationStatus = 'not_started';
    const persisted = await saveOrderOnce(checkout);
    if (!persisted.created && persisted.order.razorpayOrderId !== order.id) {
      const canonicalGatewayOrder = await razorpay.orders.fetch(persisted.order.razorpayOrderId);
      return res.json({ success: true, order: canonicalGatewayOrder, key_id: process.env.RAZORPAY_KEY_ID });
    }

    res.json({
      success: true,
      order,
      key_id: process.env.RAZORPAY_KEY_ID // SECURITY: Only key_id is sent — never key_secret
    });
  } catch (error) {
    console.error('Error creating Razorpay order:', error);
    res.status(500).json({
      success: false,
      message: 'Error creating order',
      error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
    });
  }
});

// Marks a pending Razorpay order as paid after re-checking the payment with Razorpay itself.
// Used by both the browser verification call and the Razorpay webhook, so an order is confirmed
// even when the customer closes the tab right after paying. Safe to call more than once.
async function confirmRazorpayPayment(razorpayOrderId, razorpayPaymentId) {
  const [payment, razorpayOrder] = await Promise.all([
    razorpay.payments.fetch(razorpayPaymentId),
    razorpay.orders.fetch(razorpayOrderId),
  ]);
  const pendingOrder = await Order.findOne({ razorpayOrderId });
  if (!pendingOrder) return { ok: false, status: 404, message: 'No pending order exists for this payment' };
  const expectedAmount = Math.round(pendingOrder.totalAmount * 100);
  if (payment.order_id !== razorpayOrderId || payment.status !== 'captured' || payment.amount !== expectedAmount || razorpayOrder.amount !== expectedAmount || payment.currency !== 'INR') {
    return { ok: false, status: 400, message: 'Payment does not match the verified order total' };
  }
  let confirmedOrder;
  let newlyConfirmed = false;
  try {
    confirmedOrder = await Order.findOneAndUpdate(
      { razorpayOrderId, paymentStatus: 'pending' },
      { $set: { paymentStatus: 'paid', status: 'paid', razorpayPaymentId } },
      { new: true, runValidators: true },
    );
    newlyConfirmed = Boolean(confirmedOrder);
  } catch (error) {
    if (error.code !== 11000) throw error;
  }
  confirmedOrder ||= await Order.findOne({ $or: [{ razorpayOrderId }, { razorpayPaymentId }] });
  if (!confirmedOrder || confirmedOrder.razorpayPaymentId !== razorpayPaymentId) {
    return { ok: false, status: 409, message: 'Payment was already associated with a different order' };
  }
  if (newlyConfirmed) {
    try { await queueOrderNotifications(confirmedOrder); }
    catch (notificationError) {
      await Order.updateOne({ orderId: confirmedOrder.orderId }, { $set: { notificationStatus: 'pending' } });
      console.error(`[EMAIL] Order ${confirmedOrder.orderId} was saved; notifications are pending recovery: ${notificationError.message}`);
    }
  }
  return { ok: true, order: confirmedOrder, newlyConfirmed };
}

// Verify Payment
app.post('/api/payment/verify', async (req, res) => {
  try {
    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      orderData
    } = req.body;

    // Verify signature — SECURITY: This ensures payment was actually processed by Razorpay
    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature || !orderData) {
      return res.status(400).json({ success: false, message: 'Payment verification details are incomplete' });
    }
    const body = `${razorpay_order_id}|${razorpay_payment_id}`;
    const expectedSignature = crypto
      .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
      .update(body.toString())
      .digest('hex');

    const signatureBytes = Buffer.from(String(razorpay_signature), 'hex');
    const expectedBytes = Buffer.from(expectedSignature, 'hex');
    const isAuthentic = signatureBytes.length === expectedBytes.length && crypto.timingSafeEqual(signatureBytes, expectedBytes);

    if (isAuthentic) {
      if (!databaseReady()) {
        return res.status(503).json({ success: false, message: 'Order database is temporarily unavailable. Your payment is verified; contact support with payment ID ' + razorpay_payment_id });
      }
      const result = await confirmRazorpayPayment(razorpay_order_id, razorpay_payment_id);
      if (!result.ok) return res.status(result.status).json({ success: false, message: result.message });
      const confirmedOrder = result.order;
      console.log('Payment verified successfully:', {
        order_id: razorpay_order_id,
        payment_id: razorpay_payment_id,
      });

      return res.json({
        success: true,
        message: 'Payment verified successfully',
        payment_id: razorpay_payment_id,
        order_id: razorpay_order_id,
        order: toClientOrder(confirmedOrder),
      });
    } else {
      res.status(400).json({
        success: false,
        message: 'Payment verification failed — signature mismatch'
      });
    }
  } catch (error) {
    console.error('Error verifying payment:', error);
    res.status(500).json({
      success: false,
      message: 'Error verifying payment',
      error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
    });
  }
});

// Get Payment Status
// Admin only: the payment record contains customer contact and payment-instrument details.
app.get('/api/payment/status/:paymentId', verifyToken, async (req, res) => {
  try {
    const { paymentId } = req.params;
    const payment = await razorpay.payments.fetch(paymentId);

    res.json({
      success: true,
      payment
    });
  } catch (error) {
    console.error('Error fetching payment status:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching payment status',
      error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
    });
  }
});

// Send Contact Form Email
app.post('/api/send-contact-email', contactLimiter, async (req, res) => {
  try {
    // SECURITY: Sanitize all inputs
    const sanitizedBody = sanitizeObject(req.body);
    const { name, email, phone, subject, message } = sanitizedBody;

    if (!email || !name || !message) {
      return res.status(400).json({ success: false, message: 'Missing required fields' });
    }
    const rawEmail = String(req.body.email || '').trim();
    if (rawEmail.length > 254 || !/^[^\s<>@"',;]+@[^\s<>@"',;]+\.[^\s<>@"',;]+$/.test(rawEmail)) {
      return res.status(400).json({ success: false, message: 'Please enter a valid email address' });
    }
    if (name.length > 100 || String(subject || '').length > 150 || message.length > 5000 || String(phone || '').length > 30) {
      return res.status(400).json({ success: false, message: 'One or more fields are too long' });
    }

    const adminEmailHtml = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e0e0e0; border-radius: 8px; overflow: hidden;">
        <div style="background-color: #ff4d4d; padding: 20px; text-align: center; color: white;">
          <h1 style="margin: 0;">Murali Icecream</h1>
          <p style="margin: 5px 0 0;">New Contact Form Submission</p>
        </div>
        <div style="padding: 20px;">
          <div style="background-color: #f5f5f5; padding: 15px; border-radius: 5px; margin: 20px 0;">
            <p style="margin: 5px 0;"><strong>Name:</strong> ${name}</p>
            <p style="margin: 5px 0;"><strong>Email:</strong> ${email}</p>
            <p style="margin: 5px 0;"><strong>Phone:</strong> ${phone || 'Not provided'}</p>
            <p style="margin: 5px 0;"><strong>Subject:</strong> ${subject}</p>
            <p style="margin: 5px 0;"><strong>Date:</strong> ${new Date().toLocaleString()}</p>
          </div>
          <h3>Message:</h3>
          <div style="background-color: #ffffff; padding: 15px; border-left: 4px solid #ff4d4d; margin: 10px 0;">
            <p style="white-space: pre-wrap;">${message}</p>
          </div>
        </div>
      </div>
    `;

    const customerEmailHtml = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e0e0e0; border-radius: 8px; overflow: hidden;">
        <div style="background-color: #ff4d4d; padding: 20px; text-align: center; color: white;">
          <h1 style="margin: 0;">Murali Icecream</h1>
          <p style="margin: 5px 0 0;">Thank You for Contacting Us!</p>
        </div>
        <div style="padding: 20px;">
          <p>Hello,</p>
          <p>Thank you for reaching out to us! We have received your message and our team will get back to you as soon as possible.</p>
          <!-- The visitor's message is deliberately not echoed here: this email goes to whatever
               address was typed into the form, so echoing it would let anyone send arbitrary
               content from our domain. -->
          <p>We typically respond within 24 hours during business hours.</p>
          <p>Best regards,<br><strong>Murali Icecream Team</strong></p>
        </div>
      </div>
    `;

    if (!resend) {
      console.warn('Resend not configured — email not sent');
      return res.json({ success: true, message: 'Message received (email skipped — no API key)' });
    }

    const customerMsg = {
      from: `Murali Icecream <${FROM_EMAIL}>`,
      to: rawEmail,
      subject: 'Thank you for contacting Murali Icecream',
      html: customerEmailHtml,
    };

    const adminMsg = {
      from: `Murali Icecream Website <${FROM_EMAIL}>`,
      to: 'muralicecream@gmail.com',
      subject: `New Contact Form: ${String(req.body.subject || 'General').replace(/[\r\n]/g, ' ').slice(0, 150)}`,
      html: adminEmailHtml,
      replyTo: rawEmail,
    };

    // Send both emails in parallel
    const contactResults = await Promise.allSettled([
      resend.emails.send(customerMsg),
      resend.emails.send(adminMsg),
    ]);

    if (contactResults[0].status === 'rejected') {
      console.error('Error sending customer confirmation email:', contactResults[0].reason);
    }
    if (contactResults[1].status === 'rejected') {
      console.error('Error sending admin notification email:', contactResults[1].reason);
    }

    res.json({ success: true, message: 'Your message has been sent successfully! We will get back to you soon.' });

  } catch (error) {
    console.error('Error processing contact form:', error);
    res.status(500).json({ success: false, message: 'Failed to send message. Please try again later.' });
  }
});

const databaseReady = () => mongoose.connection.readyState === 1;

// Orders are persisted before notification work is queued. Email failure never rolls an order back.
app.post('/api/orders', orderLimiter, async (req, res) => {
  try {
    if (!databaseReady()) return res.status(503).json({ success: false, message: 'Order service is temporarily unavailable' });
    const idempotencyKey = req.get('Idempotency-Key');
    const prepared = prepareOrder(req.body, { paymentMethod: 'cod', idempotencyKey });
    const saved = await saveOrderOnce(prepared);
    if (saved.created) {
      try { await queueOrderNotifications(saved.order); }
      catch (notificationError) {
        await Order.updateOne({ orderId: saved.order.orderId }, { $set: { notificationStatus: 'pending' } });
        console.error(`[EMAIL] Order ${saved.order.orderId} was saved; notifications are pending recovery: ${notificationError.message}`);
      }
    }
    return res.status(saved.created ? 201 : 200).json({
      success: true, order: toClientOrder(saved.order), notificationStatus: saved.order.notificationStatus,
    });
  } catch (error) {
    console.error('[ORDER] Could not persist COD order:', error.message);
    return res.status(error.status || 500).json({ success: false, message: error.status ? error.message : 'Could not place order' });
  }
});

// Removed the old public endpoint that accepted arbitrary email/order details from any caller.
app.post('/api/send-order-email', orderLimiter, (_req, res) => {
  res.status(410).json({ success: false, message: 'Order emails are sent only for server-persisted orders' });
});

app.get('/api/admin/email/health', verifyToken, (_req, res) => {
  res.json({ database: databaseReady() ? 'connected' : 'unavailable', providers: getProviderHealth() });
});

app.get('/api/admin/orders', verifyToken, asyncHandler(async (_req, res) => {
  if (!databaseReady()) return res.status(503).json({ success: false, message: 'Order database is unavailable' });
  const orders = await Order.find().sort({ orderDate: -1 }).limit(100).lean();
  const orderIds = orders.map(order => order.orderId);
  const logs = await EmailLog.find({ orderId: { $in: orderIds } }).select('-recipient').lean();
  const logMap = new Map();
  for (const log of logs) logMap.set(log.orderId, [...(logMap.get(log.orderId) || []), log]);
  res.json({ success: true, orders: orders.map(order => ({ ...order, notifications: logMap.get(order.orderId) || [] })) });
}));

app.post('/api/orders/:orderId/notifications/retry', verifyToken, orderLimiter, asyncHandler(async (req, res) => {
  if (!databaseReady()) return res.status(503).json({ success: false, message: 'Order database is unavailable' });
  const result = await retryOrderNotifications(req.params.orderId);
  if (result.error === 'not_found') return res.status(404).json({ success: false, message: 'Order not found' });
  if (!result.retryable) return res.status(409).json({ success: false, message: 'There are no failed notifications to retry' });
  const notifications = await EmailLog.find({ orderId: req.params.orderId }).select('-recipient').lean();
  return res.json({ success: true, orderId: req.params.orderId, notifications });
}));

app.get('/api/admin/orders/:orderId/replies', verifyToken, asyncHandler(async (req, res) => {
  if (!databaseReady()) return res.status(503).json({ success: false, message: 'Order database is unavailable' });
  const replies = await ProviderReply.find({ orderId: req.params.orderId }).sort({ receivedAt: -1 }).lean();
  return res.json({ success: true, replies });
}));

const deliveryStates = {
  delivery: 'delivered', delivered: 'delivered', 'email.delivered': 'delivered',
  bounce: 'bounced', bounced: 'bounced', 'email.bounced': 'bounced', 'soft bounce': 'bounced',
  reject: 'rejected', rejected: 'rejected', 'email.failed': 'failed',
  open: 'opened', opened: 'opened', 'email.opened': 'opened',
  click: 'clicked', clicked: 'clicked', 'email.clicked': 'clicked',
};

async function recordProviderEvent(provider, event) {
  const messageId = event.message_id || event.email_id || null;
  const eventId = event.event_id || event.id || `${event.event || event.type}:${messageId}:${event.timestamp || ''}`;
  try {
    await EmailEvent.create({ provider, eventId: String(eventId), messageId, type: String(event.event || event.type || 'unknown'), occurredAt: event.timestamp ? new Date(typeof event.timestamp === 'number' ? event.timestamp * 1000 : event.timestamp) : new Date(), payload: { reason: event.reason || event.response || null } });
  } catch (error) {
    if (error.code === 11000) return;
    throw error;
  }
  const deliveryStatus = deliveryStates[String(event.event || event.type || '').toLowerCase()];
  if (messageId && deliveryStatus) await EmailLog.updateOne({ provider, messageId }, { $set: { deliveryStatus } });
}

app.post('/api/webhooks/email/mailtrap', async (req, res) => {
  if (!verifyHmac(req.rawBody, req.get('Mailtrap-Signature'), process.env.MAILTRAP_WEBHOOK_SECRET)) {
    return res.status(401).json({ success: false, message: 'Invalid webhook signature' });
  }
  if (!databaseReady()) return res.status(503).json({ success: false, message: 'Webhook storage is unavailable' });
  try {
    const events = Array.isArray(req.body?.events) ? req.body.events : [];
    for (const event of events) await recordProviderEvent('mailtrap', event);
    return res.sendStatus(200);
  } catch (error) {
    console.error('[EMAIL] Mailtrap webhook processing failed:', error.message);
    return res.sendStatus(500);
  }
});

app.post('/api/webhooks/email/smtpfast', async (req, res) => {
  if (!verifyHmac(req.rawBody, req.get('X-SMTPfast-Signature'), process.env.SMTPFAST_WEBHOOK_SECRET)) {
    return res.status(401).json({ success: false, message: 'Invalid webhook signature' });
  }
  if (!databaseReady()) return res.status(503).json({ success: false, message: 'Webhook storage is unavailable' });
  try {
    const event = req.body || {};
    if (event.type === 'email.received') {
      const inboundId = event.data?.id;
      if (!inboundId || !process.env.SMTPFAST_API_KEY) return res.sendStatus(202);
      const response = await fetch(`https://smtpfa.st/api/v1/emails/receiving/${encodeURIComponent(inboundId)}`, {
        headers: { authorization: `Bearer ${process.env.SMTPFAST_API_KEY}` },
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) return res.sendStatus(502);
      const email = await response.json();
      const subject = String(email.subject || event.data.subject || '');
      const orderId = subject.match(/MIC-\d{8}-[A-Z0-9]{8}/i)?.[0]?.toUpperCase();
      const from = String(email.from || event.data.from || '').match(/<([^>]+)>/)?.[1] || String(email.from || event.data.from || '');
      const providerEmail = String(process.env.PROVIDER_EMAIL || '').toLowerCase();
      const inboundAddress = String(process.env.SMTPFAST_INBOUND_ADDRESS || '').toLowerCase();
      const recipients = [...(Array.isArray(email.to) ? email.to : [email.to]), ...(Array.isArray(email.received_for) ? email.received_for : [])].map(value => String(value).toLowerCase());
      if (!orderId || !providerEmail || !inboundAddress || from.toLowerCase() !== providerEmail || !recipients.includes(inboundAddress)) return res.sendStatus(202);
      const order = await Order.findOne({ orderId });
      if (!order) return res.sendStatus(202);
      await ProviderReply.updateOne({ inboundId }, { $setOnInsert: {
        provider: 'smtpfast', inboundId, orderId, from,
        subject: subject.slice(0, 300), text: String(email.text || '').slice(0, 20000),
        receivedAt: email.created_at ? new Date(email.created_at) : new Date(),
      } }, { upsert: true });
      await Order.updateOne({ orderId }, { $set: { providerCommunicationStatus: 'replied' } });
      return res.sendStatus(200);
    }
    await recordProviderEvent('smtpfast', event);
    return res.sendStatus(200);
  } catch (error) {
    console.error('[EMAIL] SMTPfast webhook processing failed:', error.message);
    return res.sendStatus(500);
  }
});

// Razorpay webhook: confirms paid orders even when the customer closes the browser after paying.
// Configure in Razorpay Dashboard → Webhooks with events payment.captured and order.paid,
// URL https://<backend>/api/webhooks/razorpay and secret RAZORPAY_WEBHOOK_SECRET.
app.post('/api/webhooks/razorpay', asyncHandler(async (req, res) => {
  if (!verifyHmac(req.rawBody, req.get('X-Razorpay-Signature'), process.env.RAZORPAY_WEBHOOK_SECRET)) {
    return res.status(401).json({ success: false, message: 'Invalid webhook signature' });
  }
  // 503 makes Razorpay retry later, so a brief database outage does not lose the order.
  if (!databaseReady()) return res.status(503).json({ success: false, message: 'Order database is unavailable' });
  const event = req.body?.event;
  const payment = req.body?.payload?.payment?.entity;
  if (!['payment.captured', 'order.paid'].includes(event) || !payment?.id || !payment?.order_id) {
    return res.sendStatus(200);
  }
  const result = await confirmRazorpayPayment(payment.order_id, payment.id);
  if (!result.ok) console.warn(`[PAYMENT] Webhook for ${payment.order_id} not applied: ${result.message}`);
  else if (result.newlyConfirmed) console.info(`[PAYMENT] Order ${result.order.orderId} confirmed by webhook`);
  return res.sendStatus(200);
}));

// Frontend is served by Hostinger — no catchall route needed.

// Last-resort error handler: log the error and return a generic JSON response.
// eslint-disable-next-line no-unused-vars
app.use((error, _req, res, _next) => {
  console.error('[SERVER] Unhandled route error:', error);
  if (res.headersSent) return;
  res.status(error.status || 500).json({ success: false, message: 'Internal server error' });
});

export { app, verifyHmac };

async function startServer() {
  if (process.env.MONGODB_URI) {
    try {
      await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 8000 });
      console.info('[DB] MongoDB connected');
      await recoverPendingNotifications();
    } catch (error) {
      console.error('[DB] MongoDB connection failed; order endpoints will return 503:', error.message);
    }
  } else {
    console.warn('[DB] MONGODB_URI is not configured; order endpoints will return 503');
  }
  app.listen(PORT, '0.0.0.0', () => console.log(`Server is running on port ${PORT}`));
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) startServer();
