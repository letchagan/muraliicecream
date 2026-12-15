const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const money = value => `₹${Number(value || 0).toFixed(2)}`;
const fullName = order => `${order.customer.firstName} ${order.customer.lastName}`.trim();

export function renderOrderEmails(order) {
  const lines = order.items.map(item => `${item.name} (${item.size}) × ${item.quantity} — ${money(item.lineTotal)}`);
  const list = order.items.map(item => `<tr><td style="padding:8px;border-bottom:1px solid #eee">${escapeHtml(item.name)} (${escapeHtml(item.size)}) × ${item.quantity}</td><td style="padding:8px;text-align:right;border-bottom:1px solid #eee">${money(item.lineTotal)}</td></tr>`).join('');
  const date = new Date(order.orderDate || Date.now()).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
  const total = `Subtotal: ${money(order.subtotal)}\nAdd-ons: ${money(order.addonsTotal)}\nTotal: ${money(order.totalAmount)}`;
  const base = `<div style="font-family:Arial,sans-serif;max-width:640px;margin:auto;color:#222"><h1 style="color:#dc2626">Murali Icecream</h1><p>Order <strong>#${escapeHtml(order.orderId)}</strong></p><table style="width:100%;border-collapse:collapse"><thead><tr><th align="left">Product</th><th align="right">Price</th></tr></thead><tbody>${list}</tbody></table><p>Subtotal: ${money(order.subtotal)}<br>Add-ons: ${money(order.addonsTotal)}<br><strong>Total: ${money(order.totalAmount)}</strong></p><p>Order time: ${escapeHtml(date)}<br>Status: ${escapeHtml(order.status)}</p></div>`;
  return {
    customer: {
      html: `${base}<p>Dear ${escapeHtml(fullName(order))}, thank you for your order. For help, contact ${escapeHtml(process.env.EMAIL_SUPPORT_ADDRESS || process.env.EMAIL_FROM_ADDRESS || 'muralicecream@gmail.com')}.</p>`,
      text: `Order Confirmation - #${order.orderId}\nHello ${fullName(order)},\n\n${lines.join('\n')}\n${total}\nOrder date: ${date}\nStatus: ${order.status}\nSupport: ${process.env.EMAIL_SUPPORT_ADDRESS || process.env.EMAIL_FROM_ADDRESS || 'muralicecream@gmail.com'}`,
    },
    provider: {
      html: `${base}<h2>Customer and delivery</h2><p>${escapeHtml(fullName(order))}<br>${escapeHtml(order.customer.email)}<br>${escapeHtml(order.customer.phone)}</p><p>${escapeHtml(order.delivery.address)}<br>${escapeHtml(order.delivery.city)}, ${escapeHtml(order.delivery.state)} ${escapeHtml(order.delivery.pincode)}</p><p>Payment: ${escapeHtml(order.paymentMethod)}<br>Notes: ${escapeHtml(order.instructions || 'None')}</p>`,
      text: `New Ice Cream Order - #${order.orderId}\nCustomer: ${fullName(order)}\nEmail: ${order.customer.email}\nPhone: ${order.customer.phone}\nDelivery: ${order.delivery.address}, ${order.delivery.city}, ${order.delivery.state} ${order.delivery.pincode}\n\n${lines.join('\n')}\n${total}\nPayment: ${order.paymentMethod}\nOrder time: ${date}\nNotes: ${order.instructions || 'None'}`,
    },
  };
}
