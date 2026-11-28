import dotenv from 'dotenv';
dotenv.config();

import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  type AuthedRequest,
  clearSessionCookie,
  createRateLimiter,
  createSession,
  hashPassword,
  hashToken,
  invalidateUserSessions,
  isSameOriginMutationAllowed,
  isStrongPassword,
  optionalAuth,
  requireAdmin,
  requireAuth,
  revokeSession,
  setSessionCookie,
  verifyPassword,
} from './server/auth.ts';
import { db, initDatabase, mapProductRow, uploadsDir } from './server/db.ts';
import { generateProductCopy, runShoppingAssistant } from './server/gemini.ts';
import { isValidBdLocation } from './src/data/bdLocations.ts';

initDatabase();

const app = express();
app.set('trust proxy', 1);
const PORT = Number(process.env.PORT || 3000);

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.use(express.json({ limit: '8mb' }));
app.use('/uploads', express.static(uploadsDir));

const authLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 25,
  message: 'Too many authentication attempts. Please wait a few minutes and try again.',
});

const adminAuthLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 12,
  message: 'Too many admin sign-in attempts. Please wait 15 minutes and try again.',
});

const adminResetLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 8,
  message: 'Too many password reset attempts. Please wait 15 minutes and try again.',
});

const trackLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 40,
  message: 'Too many order lookup requests. Please wait a moment.',
});

const orderLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: 'Too many order submissions. Please wait a few minutes before placing another order.',
});

const aiLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 25,
  message: 'Too many shopping assistant requests. Please wait a few minutes.',
});

function isSafeMediaUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/uploads/') || trimmed.startsWith('/src/assets/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function sanitizeSlug(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || `item-${Date.now()}`
  );
}

function isValidBdPhone(phone: string): boolean {
  const cleaned = phone.replace(/[\s-]/g, '');
  return /^(\+?88)?01[3-9]\d{8}$/.test(cleaned);
}

function normalizeBdPhone(phone: string): string {
  const cleaned = phone.replace(/[\s-]/g, '');
  if (cleaned.startsWith('+88')) return cleaned.slice(3);
  if (cleaned.startsWith('88')) return cleaned.slice(2);
  return cleaned;
}

function normalizeWhatsAppStorage(raw: string): string {
  const digits = raw.replace(/[^\d]/g, '');
  if (!digits) return '';
  if (/^01[3-9]\d{8}$/.test(digits)) {
    return `88${digits}`;
  }
  return digits;
}

function getSettingsMap(): Record<string, string> {
  const rows = db.prepare('SELECT key, value FROM settings').all() as Array<{ key: string; value: string }>;
  const map: Record<string, string> = {};
  for (const r of rows) map[r.key] = r.value;
  return map;
}

function parsePublicSettings() {
  const map = getSettingsMap();
  return {
    whatsapp_number: map.whatsapp_number || '8801923191973',
    whatsapp_number_2: map.whatsapp_number_2 || '8801921379332',
    delivery_dhaka: Number(map.delivery_dhaka || 60),
    delivery_outside_dhaka: Number(map.delivery_outside_dhaka || 120),
    free_delivery_threshold: Number(map.free_delivery_threshold || 2500),
    public_vendor_registration_enabled: map.public_vendor_registration_enabled === 'true',
    default_vendor_commission: Number(map.default_vendor_commission || 10),
  };
}

function evaluateCoupon(code: string, subtotal: number) {
  const cleanCode = code.trim().toUpperCase();
  if (!cleanCode) return { valid: false, discount: 0, message: 'Enter a coupon code.' };

  const coupon = db
    .prepare('SELECT * FROM coupons WHERE code = ? AND is_active = 1')
    .get(cleanCode) as any;

  if (!coupon) {
    return { valid: false, discount: 0, message: 'Invalid or inactive coupon code.' };
  }
  if (coupon.expires_at && new Date(coupon.expires_at).getTime() < Date.now()) {
    return { valid: false, discount: 0, message: 'This coupon has expired.' };
  }
  if (subtotal < Number(coupon.min_order || 0)) {
    return {
      valid: false,
      discount: 0,
      message: `Minimum order of ৳${coupon.min_order} required for ${cleanCode}.`,
    };
  }

  let discount =
    coupon.discount_type === 'percent'
      ? Math.round((subtotal * Number(coupon.discount_value)) / 100)
      : Number(coupon.discount_value);

  if (coupon.max_discount !== null && coupon.max_discount !== undefined) {
    discount = Math.min(discount, Number(coupon.max_discount));
  }
  discount = Math.min(discount, subtotal);

  return { valid: true, discount, code: cleanCode, coupon };
}

function applyOrderStatusTransition(orderId: string, nextStatus: string) {
  const allowed = ['Pending', 'Confirmed', 'Processing', 'Shipped', 'Delivered', 'Cancelled'];
  if (!allowed.includes(nextStatus)) {
    throw new Error('Invalid order status.');
  }

  return db.transaction(() => {
    const existing = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as any;
    if (!existing) {
      const err: any = new Error('Order not found.');
      err.statusCode = 404;
      throw err;
    }

    if (existing.status === nextStatus) {
      const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(orderId);
      return { order: { ...existing, items }, stockAdjusted: 0 };
    }

    const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(orderId) as any[];
    let stockAdjusted = 0;

    if (existing.status !== 'Cancelled' && nextStatus === 'Cancelled') {
      const restoreStmt = db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?');
      for (const item of items) {
        restoreStmt.run(item.quantity, item.product_id);
        stockAdjusted += Number(item.quantity);
      }
    } else if (existing.status === 'Cancelled' && nextStatus !== 'Cancelled') {
      const getProd = db.prepare('SELECT id, title_en, stock FROM products WHERE id = ?');
      const deductStmt = db.prepare('UPDATE products SET stock = stock - ? WHERE id = ?');
      for (const item of items) {
        const prod = getProd.get(item.product_id) as any;
        if (!prod || prod.stock < item.quantity) {
          const err: any = new Error(
            `Cannot reactivate order: insufficient stock for "${prod?.title_en || item.product_title}".`
          );
          err.statusCode = 400;
          throw err;
        }
        deductStmt.run(item.quantity, item.product_id);
        stockAdjusted -= Number(item.quantity);
      }
    }

    db.prepare("UPDATE orders SET status = ?, updated_at = datetime('now') WHERE id = ?").run(
      nextStatus,
      orderId
    );
    const updated = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as any;
    return { order: { ...updated, items }, stockAdjusted };
  })();
}

// ---------------- HEALTH & PUBLIC STOREFRONT ROUTES ----------------

app.get('/api/health', (_req, res) => {
  try {
    db.prepare('SELECT 1').get();
    res.json({ ok: true, status: 'healthy', database: 'connected' });
  } catch {
    res.status(503).json({ ok: false, status: 'unhealthy' });
  }
});

app.get('/api/storefront', (_req, res) => {
  const categories = db
    .prepare('SELECT * FROM categories WHERE is_active = 1 ORDER BY sort_order ASC, id ASC')
    .all();
  const banners = db
    .prepare('SELECT * FROM banners WHERE is_active = 1 ORDER BY sort_order ASC, id ASC')
    .all();
  const recentReviews = db
    .prepare(
      `SELECT r.*, p.title_bn, p.title_en, p.slug as product_slug
       FROM reviews r
       JOIN products p ON p.id = r.product_id
       ORDER BY r.created_at DESC
       LIMIT 6`
    )
    .all();
  const activeCoupons = db
    .prepare('SELECT code, discount_type, discount_value, min_order FROM coupons WHERE is_active = 1')
    .all();

  res.json({
    categories,
    banners,
    settings: parsePublicSettings(),
    recentReviews,
    activeCoupons,
  });
});

app.get('/api/products', (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
  const section = typeof req.query.section === 'string' ? req.query.section.trim() : '';
  const sort = typeof req.query.sort === 'string' ? req.query.sort : 'popular';
  const minPrice = Number(req.query.minPrice || 0);
  const maxPrice = Number(req.query.maxPrice || 0);

  const where: string[] = ["approval_status = 'approved'"];
  const params: any[] = [];

  if (q) {
    where.push('(title_bn LIKE ? OR title_en LIKE ? OR description_bn LIKE ? OR description_en LIKE ? OR brand LIKE ?)');
    const like = `%${q}%`;
    params.push(like, like, like, like, like);
  }
  if (category && category !== 'all') {
    where.push('category_slug = ?');
    params.push(category);
  }
  if (section && section !== 'all') {
    where.push('section_tag = ?');
    params.push(section);
  }
  if (minPrice > 0) {
    where.push('COALESCE(discount_price, regular_price) >= ?');
    params.push(minPrice);
  }
  if (maxPrice > 0) {
    where.push('COALESCE(discount_price, regular_price) <= ?');
    params.push(maxPrice);
  }

  let orderBy = 'review_count DESC, rating_avg DESC, id ASC';
  if (sort === 'newest') orderBy = 'id DESC';
  else if (sort === 'price_asc') orderBy = 'COALESCE(discount_price, regular_price) ASC';
  else if (sort === 'price_desc') orderBy = 'COALESCE(discount_price, regular_price) DESC';

  const rows = db
    .prepare(`SELECT * FROM products WHERE ${where.join(' AND ')} ORDER BY ${orderBy}`)
    .all(...params);

  res.json({ products: rows.map(mapProductRow) });
});

app.get('/api/products/:idOrSlug', (req, res) => {
  const param = req.params.idOrSlug;
  const isNumeric = /^\d+$/.test(param);
  const row = isNumeric
    ? db.prepare("SELECT * FROM products WHERE id = ? AND approval_status = 'approved'").get(Number(param))
    : db.prepare("SELECT * FROM products WHERE slug = ? AND approval_status = 'approved'").get(param);

  if (!row) {
    res.status(404).json({ error: 'Product not found.' });
    return;
  }

  const product = mapProductRow(row);
  const reviews = db
    .prepare('SELECT * FROM reviews WHERE product_id = ? ORDER BY created_at DESC')
    .all(product.id);
  const related = db
    .prepare(
      "SELECT * FROM products WHERE category_slug = ? AND id != ? AND approval_status = 'approved' LIMIT 4"
    )
    .all(product.category_slug, product.id)
    .map(mapProductRow);

  res.json({ product, reviews, related });
});

app.post('/api/coupons/validate', (req, res) => {
  const { code, subtotal } = req.body ?? {};
  if (typeof code !== 'string' || typeof subtotal !== 'number' || subtotal < 0) {
    res.status(400).json({ error: 'Invalid coupon validation request.' });
    return;
  }
  const result = evaluateCoupon(code, subtotal);
  if (!result.valid) {
    res.status(400).json({ error: result.message });
    return;
  }
  res.json({ valid: true, code: result.code, discount: result.discount });
});

app.post('/api/orders', orderLimiter, optionalAuth, (req: AuthedRequest, res) => {
  const {
    items,
    customer_name,
    mobile,
    alt_phone = '',
    division,
    district,
    upazila,
    address_line,
    instructions = '',
    payment_method = 'cod',
    coupon_code = '',
  } = req.body ?? {};

  if (!Array.isArray(items) || items.length === 0 || items.length > 30) {
    res.status(400).json({ error: 'Your shopping cart must contain between 1 and 30 line items.' });
    return;
  }
  if (typeof customer_name !== 'string' || customer_name.trim().length < 2 || customer_name.trim().length > 120) {
    res.status(400).json({ error: 'Please enter a valid full name (2–120 characters).' });
    return;
  }
  if (typeof mobile !== 'string' || !isValidBdPhone(mobile)) {
    res.status(400).json({ error: 'Please enter a valid 11-digit Bangladesh mobile number (e.g. 017XXXXXXXX).' });
    return;
  }
  if (alt_phone && (typeof alt_phone !== 'string' || !isValidBdPhone(alt_phone))) {
    res.status(400).json({ error: 'Alternative phone number must be a valid Bangladesh mobile number.' });
    return;
  }
  if (
    typeof division !== 'string' ||
    typeof district !== 'string' ||
    typeof upazila !== 'string' ||
    !isValidBdLocation(division, district, upazila) ||
    typeof address_line !== 'string' ||
    address_line.trim().length < 5 ||
    address_line.trim().length > 400
  ) {
    res.status(400).json({
      error: 'Please select a valid Bangladesh Division, District, Upazila, and enter your full delivery address.',
    });
    return;
  }
  if (instructions !== undefined && instructions !== null && (typeof instructions !== 'string' || instructions.length > 400)) {
    res.status(400).json({ error: 'Delivery instructions must be text of 400 characters or fewer.' });
    return;
  }

  if (payment_method !== 'cod') {
    res.status(400).json({
      error:
        'Online payment gateways (bKash, Nagad, SSLCommerz) require live merchant credentials before activation. Please select Cash on Delivery.',
    });
    return;
  }

  const normalizedMobile = normalizeBdPhone(mobile);
  const normalizedAlt = alt_phone ? normalizeBdPhone(alt_phone) : '';
  const settings = parsePublicSettings();

  try {
    const createdOrder = db.transaction(() => {
      let subtotal = 0;
      const preparedItems: Array<{
        productId: number;
        vendorId: number | null;
        title: string;
        image: string;
        unitPrice: number;
        quantity: number;
        selectedSize: string;
        selectedColor: string;
        commissionAmount: number;
      }> = [];

      for (const item of items) {
        if (!item || typeof item !== 'object') {
          throw new Error('Invalid cart item format.');
        }
        const productId = Number(item.productId);
        const qty = Math.floor(Number(item.quantity));
        if (!Number.isInteger(productId) || !Number.isInteger(qty) || qty < 1 || qty > 50) {
          throw new Error('Invalid product quantity in cart.');
        }

        const prodRow = db
          .prepare("SELECT * FROM products WHERE id = ? AND approval_status = 'approved'")
          .get(productId) as any;

        if (!prodRow) {
          throw new Error('One or more items in your cart are no longer available.');
        }
        if (prodRow.stock < qty) {
          throw new Error(`Insufficient stock for "${prodRow.title_en}". Only ${prodRow.stock} left.`);
        }

        const unitPrice = Number(prodRow.discount_price ?? prodRow.regular_price);
        const lineTotal = unitPrice * qty;
        subtotal += lineTotal;

        const images = JSON.parse(prodRow.images_json || '[]') as string[];
        const commissionRate = Number(prodRow.commission_rate || settings.default_vendor_commission);
        const commissionAmount = prodRow.vendor_id ? Math.round((lineTotal * commissionRate) / 100) : 0;

        db.prepare('UPDATE products SET stock = stock - ? WHERE id = ?').run(qty, productId);

        preparedItems.push({
          productId,
          vendorId: prodRow.vendor_id || null,
          title: `${prodRow.title_bn} / ${prodRow.title_en}`,
          image: images[0] || '',
          unitPrice,
          quantity: qty,
          selectedSize: typeof item.selectedSize === 'string' ? item.selectedSize.trim().slice(0, 80) : '',
          selectedColor: typeof item.selectedColor === 'string' ? item.selectedColor.trim().slice(0, 80) : '',
          commissionAmount,
        });
      }

      let discountAmount = 0;
      let appliedCoupon: string | null = null;
      if (typeof coupon_code === 'string' && coupon_code.trim()) {
        const couponRes = evaluateCoupon(coupon_code, subtotal);
        if (!couponRes.valid) {
          throw new Error(couponRes.message);
        }
        discountAmount = couponRes.discount;
        appliedCoupon = couponRes.code ?? null;
      }

      const isDhaka = division.trim().toLowerCase() === 'dhaka';
      let deliveryCharge = isDhaka ? settings.delivery_dhaka : settings.delivery_outside_dhaka;
      if (settings.free_delivery_threshold > 0 && subtotal >= settings.free_delivery_threshold) {
        deliveryCharge = 0;
      }

      const totalAmount = Math.max(0, subtotal - discountAmount + deliveryCharge);
      const year = new Date().getFullYear();
      const randSuffix = crypto.randomInt(10000, 99999);
      const orderId = `PM-${year}-${randSuffix}`;

      db.prepare(
        `INSERT INTO orders (
          id, user_id, customer_name, mobile, alt_phone,
          division, district, upazila, address_line, instructions,
          payment_method, payment_gateway_status, subtotal, delivery_charge,
          discount_amount, coupon_code, total_amount, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'cod', 'cod_unpaid', ?, ?, ?, ?, ?, 'Pending')`
      ).run(
        orderId,
        req.user?.id ?? null,
        customer_name.trim(),
        normalizedMobile,
        normalizedAlt,
        division.trim(),
        district.trim(),
        upazila.trim(),
        address_line.trim(),
        String(instructions || '').trim(),
        subtotal,
        deliveryCharge,
        discountAmount,
        appliedCoupon,
        totalAmount
      );

      const insertItem = db.prepare(
        `INSERT INTO order_items (
          order_id, product_id, vendor_id, product_title, product_image,
          unit_price, quantity, selected_size, selected_color, commission_amount
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      for (const pi of preparedItems) {
        insertItem.run(
          orderId,
          pi.productId,
          pi.vendorId,
          pi.title,
          pi.image,
          pi.unitPrice,
          pi.quantity,
          pi.selectedSize,
          pi.selectedColor,
          pi.commissionAmount
        );
      }

      const orderRow = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as any;
      const itemRows = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(orderId);
      return { ...orderRow, items: itemRows };
    })();

    console.log(
      `[Ponnomela Checkout] POST /api/orders -> 201 orderId=${createdOrder.id} items=${createdOrder.items.length} total=${createdOrder.total_amount}`
    );
    res.status(201).json({ order: createdOrder });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Unable to place order.' });
  }
});

app.get('/api/orders/track/:orderId', trackLimiter, optionalAuth, (req: AuthedRequest, res) => {
  const orderId = String(req.params.orderId || '').trim().toUpperCase();
  const mobileQuery = typeof req.query.mobile === 'string' ? normalizeBdPhone(req.query.mobile) : '';

  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as any;
  if (!order) {
    res.status(404).json({ error: 'Order not found. Please verify your Order ID.' });
    return;
  }

  const isOwnerOrCustomer =
    req.user && (req.user.role === 'admin' || (order.user_id && order.user_id === req.user.id));

  if (!isOwnerOrCustomer && (!mobileQuery || order.mobile !== mobileQuery)) {
    res.status(403).json({
      error: 'Please enter the exact mobile number used during checkout to view this order.',
    });
    return;
  }

  const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(order.id);
  res.json({ order: { ...order, items } });
});

app.post('/api/orders/:orderId/cancel', trackLimiter, optionalAuth, (req: AuthedRequest, res) => {
  const orderId = String(req.params.orderId || '').trim().toUpperCase();
  const mobileInput = typeof req.body?.mobile === 'string' ? normalizeBdPhone(req.body.mobile) : '';

  const existing = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as any;
  if (!existing) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }

  const isOrderOwner =
    req.user && (req.user.role === 'admin' || (existing.user_id && existing.user_id === req.user.id));

  if (!isOrderOwner && (!mobileInput || existing.mobile !== mobileInput)) {
    res.status(403).json({
      error: 'Checkout mobile number verification is required to cancel this order.',
    });
    return;
  }

  if (existing.status !== 'Pending') {
    res.status(400).json({
      error: `Orders in "${existing.status}" status can only be cancelled by the store owner.`,
    });
    return;
  }

  try {
    const result = applyOrderStatusTransition(orderId, 'Cancelled');
    res.json(result);
  } catch (err: any) {
    res.status(err.statusCode || 400).json({ error: err.message });
  }
});

app.post('/api/newsletter', (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }
  db.prepare('INSERT OR IGNORE INTO newsletter_subscribers (email) VALUES (?)').run(email);
  res.json({ subscribed: true, message: 'Thank you for subscribing to Ponnomela updates!' });
});

app.post('/api/ai/assistant', aiLimiter, async (req, res) => {
  const { query, language = 'bn' } = req.body ?? {};
  if (typeof query !== 'string' || query.trim().length < 2 || query.trim().length > 500) {
    res.status(400).json({ error: 'Please ask a concise question (2–500 characters) about Ponnomela products.' });
    return;
  }

  try {
    const rows = db
      .prepare(
        "SELECT id, title_bn, title_en, category_slug, COALESCE(discount_price, regular_price) as price, stock FROM products WHERE approval_status = 'approved'"
      )
      .all() as any[];

    const result = await runShoppingAssistant(query.trim(), language === 'en' ? 'en' : 'bn', rows);
    res.json(result);
  } catch (err: any) {
    res.status(502).json({
      error: err?.message || 'Shopping assistant is temporarily unavailable.',
    });
  }
});

// ---------------- CUSTOMER AUTH & ACCOUNT ----------------

app.post('/api/auth/register', authLimiter, (req, res) => {
  const { full_name, email, phone = '', password } = req.body ?? {};
  if (typeof full_name !== 'string' || full_name.trim().length < 2) {
    res.status(400).json({ error: 'Full name is required.' });
    return;
  }
  if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    res.status(400).json({ error: 'Valid email address is required.' });
    return;
  }
  if (phone && (typeof phone !== 'string' || !isValidBdPhone(phone))) {
    res.status(400).json({ error: 'Please enter a valid Bangladesh mobile number.' });
    return;
  }
  if (typeof password !== 'string' || password.length < 8) {
    res.status(400).json({ error: 'Password must be at least 8 characters long.' });
    return;
  }

  const normalizedEmail = email.trim().toLowerCase();
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail);
  if (existing) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }

  const passHash = hashPassword(password);
  const info = db
    .prepare(
      "INSERT INTO users (full_name, email, phone, password_hash, role) VALUES (?, ?, ?, ?, 'customer')"
    )
    .run(full_name.trim(), normalizedEmail, phone ? normalizeBdPhone(phone) : '', passHash);

  const userId = Number(info.lastInsertRowid);
  const token = createSession(userId);
  setSessionCookie(res, token, req);

  const user = db
    .prepare('SELECT id, full_name, email, phone, role, vendor_status, created_at FROM users WHERE id = ?')
    .get(userId);

  res.status(201).json({ token, user });
});

app.post('/api/auth/login', authLimiter, (req, res) => {
  const { email, password } = req.body ?? {};
  if (typeof email !== 'string' || typeof password !== 'string') {
    res.status(400).json({ error: 'Email and password are required.' });
    return;
  }

  const row = db.prepare('SELECT * FROM users WHERE email = ?').get(email.trim().toLowerCase()) as any;
  if (!row || !verifyPassword(password, row.password_hash)) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  if (row.role === 'admin') {
    res.status(403).json({
      error: 'Administrator accounts must sign in through the dedicated Admin Login page.',
    });
    return;
  }

  const token = createSession(row.id);
  setSessionCookie(res, token, req);

  res.json({
    token,
    user: {
      id: row.id,
      full_name: row.full_name,
      email: row.email,
      phone: row.phone,
      role: row.role,
      vendor_status: row.vendor_status,
      created_at: row.created_at,
    },
  });
});

app.post('/api/auth/logout', optionalAuth, (req: AuthedRequest, res) => {
  if (req.authToken) revokeSession(req.authToken);
  if (req.headers.authorization?.startsWith('Bearer ') || isSameOriginMutationAllowed(req)) {
    clearSessionCookie(res, req);
  }
  res.json({ ok: true });
});

app.get('/api/auth/me', optionalAuth, (req: AuthedRequest, res) => {
  res.json({ user: req.user ?? null });
});

app.put('/api/account/profile', requireAuth, (req: AuthedRequest, res) => {
  const { full_name, phone = '' } = req.body ?? {};
  if (typeof full_name !== 'string' || full_name.trim().length < 2) {
    res.status(400).json({ error: 'Full name is required.' });
    return;
  }
  if (phone && (typeof phone !== 'string' || !isValidBdPhone(phone))) {
    res.status(400).json({ error: 'Valid Bangladesh mobile number required.' });
    return;
  }

  db.prepare('UPDATE users SET full_name = ?, phone = ? WHERE id = ?').run(
    full_name.trim(),
    phone ? normalizeBdPhone(phone) : '',
    req.user!.id
  );
  const updated = db
    .prepare('SELECT id, full_name, email, phone, role, vendor_status, created_at FROM users WHERE id = ?')
    .get(req.user!.id);
  res.json({ user: updated });
});

app.get('/api/account/addresses', requireAuth, (req: AuthedRequest, res) => {
  const addresses = db
    .prepare('SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, id DESC')
    .all(req.user!.id);
  res.json({ addresses });
});

app.post('/api/account/addresses', requireAuth, (req: AuthedRequest, res) => {
  const {
    label = 'Home',
    full_name,
    phone,
    alt_phone = '',
    division,
    district,
    upazila,
    address_line,
    is_default = false,
  } = req.body ?? {};

  if (
    !full_name ||
    !isValidBdPhone(String(phone || '')) ||
    !isValidBdLocation(String(division || ''), String(district || ''), String(upazila || '')) ||
    !address_line
  ) {
    res.status(400).json({ error: 'Complete Bangladesh address and valid phone number are required.' });
    return;
  }

  if (is_default) {
    db.prepare('UPDATE addresses SET is_default = 0 WHERE user_id = ?').run(req.user!.id);
  }

  const info = db
    .prepare(
      `INSERT INTO addresses (user_id, label, full_name, phone, alt_phone, division, district, upazila, address_line, is_default)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      req.user!.id,
      String(label).trim() || 'Home',
      String(full_name).trim(),
      normalizeBdPhone(String(phone)),
      alt_phone ? normalizeBdPhone(String(alt_phone)) : '',
      String(division).trim(),
      String(district).trim(),
      String(upazila).trim(),
      String(address_line).trim(),
      is_default ? 1 : 0
    );

  const address = db.prepare('SELECT * FROM addresses WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json({ address });
});

app.delete('/api/account/addresses/:id', requireAuth, (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  db.prepare('DELETE FROM addresses WHERE id = ? AND user_id = ?').run(id, req.user!.id);
  res.json({ ok: true });
});

app.get('/api/account/orders', requireAuth, (req: AuthedRequest, res) => {
  const orders = db
    .prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC')
    .all(req.user!.id) as any[];

  const getItems = db.prepare('SELECT * FROM order_items WHERE order_id = ?');
  const enriched = orders.map((o) => ({ ...o, items: getItems.all(o.id) }));
  res.json({ orders: enriched });
});

app.get('/api/account/wishlist', requireAuth, (req: AuthedRequest, res) => {
  const rows = db
    .prepare(
      `SELECT p.* FROM wishlist w
       JOIN products p ON p.id = w.product_id
       WHERE w.user_id = ? AND p.approval_status = 'approved'
       ORDER BY w.created_at DESC`
    )
    .all(req.user!.id);
  res.json({ products: rows.map(mapProductRow) });
});

app.post('/api/account/wishlist/:productId', requireAuth, (req: AuthedRequest, res) => {
  const productId = Number(req.params.productId);
  const exists = db.prepare('SELECT id FROM products WHERE id = ?').get(productId);
  if (!exists) {
    res.status(404).json({ error: 'Product not found.' });
    return;
  }
  db.prepare('INSERT OR IGNORE INTO wishlist (user_id, product_id) VALUES (?, ?)').run(
    req.user!.id,
    productId
  );
  res.json({ ok: true });
});

app.delete('/api/account/wishlist/:productId', requireAuth, (req: AuthedRequest, res) => {
  const productId = Number(req.params.productId);
  db.prepare('DELETE FROM wishlist WHERE user_id = ? AND product_id = ?').run(req.user!.id, productId);
  res.json({ ok: true });
});

app.post('/api/products/:id/reviews', requireAuth, (req: AuthedRequest, res) => {
  const productId = Number(req.params.id);
  const rating = Number(req.body?.rating);
  const comment = typeof req.body?.comment === 'string' ? req.body.comment.trim() : '';

  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    res.status(400).json({ error: 'Rating must be between 1 and 5.' });
    return;
  }
  if (comment.length < 3) {
    res.status(400).json({ error: 'Please write a brief review.' });
    return;
  }

  const product = db.prepare('SELECT id FROM products WHERE id = ?').get(productId);
  if (!product) {
    res.status(404).json({ error: 'Product not found.' });
    return;
  }

  const purchased = db
    .prepare(
      `SELECT 1 FROM orders o
       JOIN order_items oi ON oi.order_id = o.id
       WHERE o.user_id = ? AND oi.product_id = ? AND o.status != 'Cancelled'
       LIMIT 1`
    )
    .get(req.user!.id, productId);

  db.transaction(() => {
    db.prepare(
      'INSERT INTO reviews (product_id, user_id, author_name, rating, comment, verified_purchase) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(productId, req.user!.id, req.user!.full_name, rating, comment, purchased ? 1 : 0);

    const stats = db
      .prepare('SELECT AVG(rating) as avg_rating, COUNT(*) as total FROM reviews WHERE product_id = ?')
      .get(productId) as { avg_rating: number; total: number };

    db.prepare('UPDATE products SET rating_avg = ?, review_count = ? WHERE id = ?').run(
      Number(stats.avg_rating.toFixed(1)),
      stats.total,
      productId
    );
  })();

  res.status(201).json({ ok: true });
});

// ---------------- ADMIN AUTH & OWNER DASHBOARD ----------------

function safeSecretMatch(input: string, envSecret: string): boolean {
  const a = crypto.createHash('sha256').update(input).digest();
  const b = crypto.createHash('sha256').update(envSecret).digest();
  return crypto.timingSafeEqual(a, b);
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

function serializeUser(row: any) {
  return {
    id: row.id,
    full_name: row.full_name,
    email: row.email,
    phone: row.phone,
    role: row.role,
    vendor_status: row.vendor_status,
    created_at: row.created_at,
  };
}

app.get('/api/admin/status', (_req, res) => {
  const envPasscodeConfigured = Boolean(process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.trim().length > 0);
  const recoveryKeyConfigured = Boolean(
    process.env.ADMIN_RECOVERY_KEY && process.env.ADMIN_RECOVERY_KEY.trim().length > 0
  );
  const adminRow = db.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get();
  res.json({
    envPasscodeConfigured,
    ownerClaimed: Boolean(adminRow),
    recoveryKeyConfigured,
  });
});

app.post('/api/admin/claim', adminAuthLimiter, (req, res) => {
  const envPasscode = process.env.ADMIN_PASSWORD?.trim();
  if (envPasscode) {
    res.status(403).json({ error: 'Admin password is already managed via server environment configuration.' });
    return;
  }

  const existingAdmin = db.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get();
  if (existingAdmin) {
    res.status(409).json({ error: 'Admin account has already been configured. Please sign in.' });
    return;
  }

  const { full_name, email, password } = req.body ?? {};
  if (typeof full_name !== 'string' || full_name.trim().length < 2 || full_name.trim().length > 100) {
    res.status(400).json({ error: 'Admin full name (2–100 characters) is required.' });
    return;
  }
  if (typeof email !== 'string' || !isValidEmail(email)) {
    res.status(400).json({ error: 'A valid admin email address is required.' });
    return;
  }
  if (!isStrongPassword(password)) {
    res.status(400).json({
      error: 'Password must be 8–128 characters and include at least one letter and one number or symbol.',
    });
    return;
  }

  const normalizedEmail = email.trim().toLowerCase();
  const cleanName = full_name.trim();
  const passHash = hashPassword(password);

  const existingUser = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail) as any;
  let adminId: number;

  if (existingUser) {
    db.prepare("UPDATE users SET role = 'admin', password_hash = ?, full_name = ? WHERE id = ?").run(
      passHash,
      cleanName,
      existingUser.id
    );
    adminId = existingUser.id;
  } else {
    const info = db
      .prepare("INSERT INTO users (full_name, email, phone, password_hash, role) VALUES (?, ?, '', ?, 'admin')")
      .run(cleanName, normalizedEmail, passHash);
    adminId = Number(info.lastInsertRowid);
  }

  const token = createSession(adminId);
  setSessionCookie(res, token, req);

  const user = db
    .prepare('SELECT id, full_name, email, phone, role, vendor_status, created_at FROM users WHERE id = ?')
    .get(adminId);
  res.status(201).json({ token, user });
});

app.post('/api/admin/login', adminAuthLimiter, (req, res) => {
  const { email, password } = req.body ?? {};
  if (typeof email !== 'string' || !isValidEmail(email) || typeof password !== 'string' || !password || password.length > 128) {
    res.status(400).json({ error: 'Valid admin email and password are required.' });
    return;
  }

  const envPasscode = process.env.ADMIN_PASSWORD?.trim();
  const envAdminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const normalizedEmail = email.trim().toLowerCase();

  if (envPasscode) {
    if (envAdminEmail && normalizedEmail !== envAdminEmail) {
      res.status(401).json({ error: 'Invalid admin email or password.' });
      return;
    }

    let adminUser = db.prepare("SELECT * FROM users WHERE role = 'admin' LIMIT 1").get() as any;
    if (adminUser && adminUser.email.toLowerCase() !== normalizedEmail) {
      res.status(401).json({ error: 'Invalid admin email or password.' });
      return;
    }

    if (!safeSecretMatch(password, envPasscode)) {
      res.status(401).json({ error: 'Invalid admin email or password.' });
      return;
    }

    if (!adminUser) {
      const existingByEmail = db.prepare('SELECT * FROM users WHERE email = ?').get(normalizedEmail) as any;
      if (existingByEmail) {
        db.prepare("UPDATE users SET role = 'admin', password_hash = ? WHERE id = ?").run(
          hashPassword(password),
          existingByEmail.id
        );
        adminUser = db.prepare('SELECT * FROM users WHERE id = ?').get(existingByEmail.id);
      } else {
        const info = db
          .prepare("INSERT INTO users (full_name, email, phone, password_hash, role) VALUES ('Store Admin', ?, '', ?, 'admin')")
          .run(normalizedEmail, hashPassword(password));
        adminUser = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
      }
    }

    const token = createSession(adminUser.id);
    setSessionCookie(res, token, req);
    res.json({ token, user: serializeUser(adminUser) });
    return;
  }

  const adminRow = db
    .prepare("SELECT * FROM users WHERE email = ? AND role = 'admin'")
    .get(normalizedEmail) as any;

  if (!adminRow || !verifyPassword(password, adminRow.password_hash)) {
    res.status(401).json({ error: 'Invalid admin email or password.' });
    return;
  }

  const token = createSession(adminRow.id);
  setSessionCookie(res, token, req);
  res.json({ token, user: serializeUser(adminRow) });
});

app.post('/api/admin/forgot-password', adminResetLimiter, (req, res) => {
  const { email } = req.body ?? {};
  if (typeof email !== 'string' || !isValidEmail(email)) {
    res.status(400).json({ error: 'Please enter a valid admin email address.' });
    return;
  }

  const envPasscode = process.env.ADMIN_PASSWORD?.trim();
  if (envPasscode) {
    res.status(400).json({
      error:
        'Admin sign-in is currently enforced by the ADMIN_PASSWORD environment secret. Update ADMIN_PASSWORD in your deployment Secrets panel to change it.',
    });
    return;
  }

  const normalizedEmail = email.trim().toLowerCase();
  const adminRow = db
    .prepare("SELECT id, email FROM users WHERE email = ? AND role = 'admin'")
    .get(normalizedEmail) as { id: number; email: string } | undefined;

  if (adminRow) {
    const rawToken = crypto.randomBytes(24).toString('hex');
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

    db.transaction(() => {
      db.prepare('DELETE FROM password_reset_tokens WHERE user_id = ?').run(adminRow.id);
      db.prepare(
        'INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES (?, ?, ?)'
      ).run(adminRow.id, tokenHash, expiresAt);
    })();

    // Token is logged strictly on the server console for the infrastructure owner, never returned over HTTP.
    console.log(
      `[Ponnomela Admin Reset] One-time reset token generated for ${adminRow.email} (expires ${expiresAt}): ${rawToken}`
    );
  }

  res.json({
    ok: true,
    message:
      'If that email matches an administrator account, a 15-minute one-time reset token has been generated in the server logs. You can also reset using your configured server Recovery Key.',
  });
});

app.post('/api/admin/reset-password', adminResetLimiter, (req, res) => {
  const { email, token = '', recoveryKey = '', newPassword } = req.body ?? {};
  if (typeof email !== 'string' || !isValidEmail(email)) {
    res.status(400).json({ error: 'A valid admin email address is required.' });
    return;
  }
  if (!isStrongPassword(newPassword)) {
    res.status(400).json({
      error: 'New password must be 8–128 characters and include at least one letter and one number or symbol.',
    });
    return;
  }

  const envPasscode = process.env.ADMIN_PASSWORD?.trim();
  if (envPasscode) {
    res.status(403).json({
      error:
        'Admin password is managed by the ADMIN_PASSWORD environment secret. Update it in your server environment Secrets.',
    });
    return;
  }

  const normalizedEmail = email.trim().toLowerCase();
  const adminRow = db
    .prepare("SELECT * FROM users WHERE email = ? AND role = 'admin'")
    .get(normalizedEmail) as any;

  if (!adminRow) {
    res.status(400).json({ error: 'Invalid or expired reset verification.' });
    return;
  }

  const envRecoveryKey = process.env.ADMIN_RECOVERY_KEY?.trim();
  const cleanRecovery = typeof recoveryKey === 'string' ? recoveryKey.trim() : '';
  const cleanToken = typeof token === 'string' ? token.trim() : '';

  let verifiedViaRecovery = false;
  let matchedResetRowId: number | null = null;

  if (cleanRecovery && envRecoveryKey && safeSecretMatch(cleanRecovery, envRecoveryKey)) {
    verifiedViaRecovery = true;
  } else if (cleanToken) {
    const tokenHash = hashToken(cleanToken);
    const resetRow = db
      .prepare('SELECT id, token_hash, expires_at, used_at FROM password_reset_tokens WHERE user_id = ? AND token_hash = ?')
      .get(adminRow.id, tokenHash) as
      | { id: number; token_hash: string; expires_at: string; used_at: string | null }
      | undefined;

    if (
      resetRow &&
      !resetRow.used_at &&
      new Date(resetRow.expires_at).getTime() > Date.now() &&
      safeSecretMatch(resetRow.token_hash, tokenHash)
    ) {
      matchedResetRowId = resetRow.id;
    }
  }

  if (!verifiedViaRecovery && matchedResetRowId === null) {
    res.status(400).json({ error: 'Invalid or expired reset token or recovery key.' });
    return;
  }

  const newHash = hashPassword(newPassword);
  db.transaction(() => {
    if (matchedResetRowId !== null) {
      db.prepare("UPDATE password_reset_tokens SET used_at = datetime('now') WHERE id = ?").run(matchedResetRowId);
    }
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(newHash, adminRow.id);
    invalidateUserSessions(adminRow.id);
  })();

  res.json({
    ok: true,
    message: 'Admin password has been securely updated. Please sign in with your new password.',
  });
});

app.post('/api/admin/change-password', requireAdmin, adminResetLimiter, (req: AuthedRequest, res) => {
  const { currentPassword, newPassword } = req.body ?? {};
  const envPasscode = process.env.ADMIN_PASSWORD?.trim();
  if (envPasscode) {
    res.status(400).json({
      error:
        'Admin password is currently enforced by the ADMIN_PASSWORD environment secret. Update ADMIN_PASSWORD in your server environment Secrets.',
    });
    return;
  }

  if (typeof currentPassword !== 'string' || !currentPassword) {
    res.status(400).json({ error: 'Current password is required.' });
    return;
  }
  if (!isStrongPassword(newPassword)) {
    res.status(400).json({
      error: 'New password must be 8–128 characters and include at least one letter and one number or symbol.',
    });
    return;
  }
  if (currentPassword === newPassword) {
    res.status(400).json({ error: 'New password must be different from your current password.' });
    return;
  }

  const adminRow = db.prepare("SELECT * FROM users WHERE id = ? AND role = 'admin'").get(req.user!.id) as any;
  if (!adminRow || !verifyPassword(currentPassword, adminRow.password_hash)) {
    res.status(401).json({ error: 'Current password is incorrect.' });
    return;
  }

  const newHash = hashPassword(newPassword);
  db.transaction(() => {
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(newHash, adminRow.id);
    invalidateUserSessions(adminRow.id, req.authToken);
  })();

  res.json({
    ok: true,
    message: 'Admin password updated successfully. All other active sessions have been signed out.',
  });
});

app.get('/api/admin/overview', requireAdmin, (_req, res) => {
  const totalRevenueRow = db
    .prepare("SELECT COALESCE(SUM(total_amount), 0) as revenue, COUNT(*) as order_count FROM orders WHERE status != 'Cancelled'")
    .get() as { revenue: number; order_count: number };
  const pendingOrders = (
    db.prepare("SELECT COUNT(*) as c FROM orders WHERE status = 'Pending'").get() as { c: number }
  ).c;
  const totalProducts = (db.prepare('SELECT COUNT(*) as c FROM products').get() as { c: number }).c;
  const totalCustomers = (
    db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'customer'").get() as { c: number }
  ).c;
  const statusBreakdown = db
    .prepare('SELECT status, COUNT(*) as count, COALESCE(SUM(total_amount), 0) as revenue FROM orders GROUP BY status')
    .all();
  const categoryBreakdown = db
    .prepare(
      `SELECT p.category_slug, COUNT(oi.id) as units_sold, COALESCE(SUM(oi.unit_price * oi.quantity), 0) as sales
       FROM order_items oi
       JOIN products p ON p.id = oi.product_id
       JOIN orders o ON o.id = oi.order_id
       WHERE o.status != 'Cancelled'
       GROUP BY p.category_slug
       ORDER BY sales DESC`
    )
    .all();
  const lowStock = db
    .prepare('SELECT id, title_bn, title_en, stock, category_slug FROM products WHERE stock <= 10 ORDER BY stock ASC LIMIT 8')
    .all();

  res.json({
    metrics: {
      totalRevenue: totalRevenueRow.revenue,
      totalOrders: totalRevenueRow.order_count,
      pendingOrders,
      totalProducts,
      totalCustomers,
    },
    statusBreakdown,
    categoryBreakdown,
    lowStock,
  });
});

app.get('/api/admin/products', requireAdmin, (_req, res) => {
  const rows = db.prepare('SELECT * FROM products ORDER BY id DESC').all();
  res.json({ products: rows.map(mapProductRow) });
});

app.post('/api/admin/products', requireAdmin, (req, res) => {
  const {
    title_bn,
    title_en,
    description_bn,
    description_en,
    category_slug,
    brand = 'Ponnomela Studio',
    regular_price,
    discount_price = null,
    stock = 10,
    sizes = [],
    colors = [],
    images = [],
    section_tag = 'new_arrival',
  } = req.body ?? {};

  const parsedRegularPrice = Number(regular_price);
  const parsedDiscountPrice =
    discount_price !== null && discount_price !== undefined && discount_price !== ''
      ? Number(discount_price)
      : null;
  const parsedStock = Number(stock);
  if (!title_bn || !title_en || !category_slug || !Number.isFinite(parsedRegularPrice) || parsedRegularPrice <= 0) {
    res.status(400).json({ error: 'Bengali title, English title, category, and valid price are required.' });
    return;
  }
  if (parsedDiscountPrice !== null && (!Number.isFinite(parsedDiscountPrice) || parsedDiscountPrice <= 0)) {
    res.status(400).json({ error: 'Discount price must be a positive number.' });
    return;
  }
  if (!Number.isFinite(parsedStock) || parsedStock < 0) {
    res.status(400).json({ error: 'Stock must be a valid non-negative number.' });
    return;
  }
  const safeImages = Array.isArray(images)
    ? images.filter((u): u is string => typeof u === 'string' && isSafeMediaUrl(u))
    : [];

  const slug = `${sanitizeSlug(String(title_en))}-${crypto.randomInt(100, 999)}`;
  const info = db
    .prepare(
      `INSERT INTO products (
        slug, title_bn, title_en, description_bn, description_en,
        category_slug, brand, regular_price, discount_price, stock,
        sizes_json, colors_json, images_json, section_tag, is_demo, approval_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'approved')`
    )
    .run(
      slug,
      String(title_bn).trim(),
      String(title_en).trim(),
      String(description_bn || title_bn).trim(),
      String(description_en || title_en).trim(),
      String(category_slug).trim(),
      String(brand).trim(),
      parsedRegularPrice,
      parsedDiscountPrice,
      Math.max(0, Math.floor(parsedStock)),
      JSON.stringify(Array.isArray(sizes) ? sizes : []),
      JSON.stringify(Array.isArray(colors) ? colors : []),
      JSON.stringify(safeImages),
      String(section_tag || 'new_arrival')
    );

  const row = db.prepare('SELECT * FROM products WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json({ product: mapProductRow(row) });
});

app.put('/api/admin/products/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id) as any;
  if (!existing) {
    res.status(404).json({ error: 'Product not found.' });
    return;
  }

  const {
    title_bn = existing.title_bn,
    title_en = existing.title_en,
    description_bn = existing.description_bn,
    description_en = existing.description_en,
    category_slug = existing.category_slug,
    brand = existing.brand,
    regular_price = existing.regular_price,
    discount_price = existing.discount_price,
    stock = existing.stock,
    sizes,
    colors,
    images,
    section_tag = existing.section_tag,
    approval_status = existing.approval_status,
    is_demo = existing.is_demo,
  } = req.body ?? {};

  const parsedRegularPrice = Number(regular_price);
  const parsedDiscountPrice =
    discount_price !== null && discount_price !== undefined && discount_price !== ''
      ? Number(discount_price)
      : null;
  const parsedStock = Number(stock);
  if (!Number.isFinite(parsedRegularPrice) || parsedRegularPrice <= 0) {
    res.status(400).json({ error: 'Regular price must be a positive number.' });
    return;
  }
  if (parsedDiscountPrice !== null && (!Number.isFinite(parsedDiscountPrice) || parsedDiscountPrice <= 0)) {
    res.status(400).json({ error: 'Discount price must be a positive number.' });
    return;
  }
  if (!Number.isFinite(parsedStock) || parsedStock < 0) {
    res.status(400).json({ error: 'Stock must be a valid non-negative number.' });
    return;
  }
  const safeImagesJson = Array.isArray(images)
    ? JSON.stringify(images.filter((u): u is string => typeof u === 'string' && isSafeMediaUrl(u)))
    : existing.images_json;

  db.prepare(
    `UPDATE products SET
      title_bn = ?, title_en = ?, description_bn = ?, description_en = ?,
      category_slug = ?, brand = ?, regular_price = ?, discount_price = ?, stock = ?,
      sizes_json = ?, colors_json = ?, images_json = ?, section_tag = ?,
      approval_status = ?, is_demo = ?
     WHERE id = ?`
  ).run(
    String(title_bn).trim(),
    String(title_en).trim(),
    String(description_bn).trim(),
    String(description_en).trim(),
    String(category_slug).trim(),
    String(brand).trim(),
    parsedRegularPrice,
    parsedDiscountPrice,
    Math.max(0, Math.floor(parsedStock)),
    Array.isArray(sizes) ? JSON.stringify(sizes) : existing.sizes_json,
    Array.isArray(colors) ? JSON.stringify(colors) : existing.colors_json,
    safeImagesJson,
    String(section_tag),
    ['approved', 'pending', 'rejected'].includes(String(approval_status))
      ? String(approval_status)
      : existing.approval_status,
    is_demo ? 1 : 0,
    id
  );

  const row = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
  res.json({ product: mapProductRow(row) });
});

app.patch('/api/admin/products/:id/stock', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const parsedStock = Number(req.body?.stock);
  if (!Number.isInteger(id) || !Number.isFinite(parsedStock) || parsedStock < 0) {
    res.status(400).json({ error: 'Stock must be a valid non-negative number.' });
    return;
  }
  const existing = db.prepare('SELECT id FROM products WHERE id = ?').get(id);
  if (!existing) {
    res.status(404).json({ error: 'Product not found.' });
    return;
  }
  db.prepare('UPDATE products SET stock = ? WHERE id = ?').run(Math.floor(parsedStock), id);
  const updated = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
  res.json({ product: mapProductRow(updated) });
});

app.delete('/api/admin/products/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const referenced = db.prepare('SELECT 1 FROM order_items WHERE product_id = ? LIMIT 1').get(id);
  if (referenced) {
    db.prepare("UPDATE products SET approval_status = 'rejected', stock = 0 WHERE id = ?").run(id);
    res.json({ ok: true, archived: true });
    return;
  }
  db.prepare('DELETE FROM products WHERE id = ?').run(id);
  res.json({ ok: true });
});

app.post('/api/admin/upload', requireAdmin, (req, res) => {
  const { dataUrl } = req.body ?? {};
  if (typeof dataUrl !== 'string') {
    res.status(400).json({ error: 'Image file data is required.' });
    return;
  }

  const match = dataUrl.match(/^data:(image\/(png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    res.status(400).json({ error: 'Only PNG, JPEG, or WebP images are supported.' });
    return;
  }

  const ext = match[2] === 'jpeg' ? 'jpg' : match[2];
  const buffer = Buffer.from(match[3], 'base64');
  if (buffer.length > 5 * 1024 * 1024) {
    res.status(400).json({ error: 'Image exceeds 5MB upload limit.' });
    return;
  }

  const filename = `${crypto.randomUUID()}.${ext}`;
  const targetPath = path.resolve(uploadsDir, filename);
  if (!targetPath.startsWith(uploadsDir + path.sep)) {
    res.status(400).json({ error: 'Invalid upload path.' });
    return;
  }

  fs.writeFileSync(targetPath, buffer);
  res.status(201).json({ url: `/uploads/${filename}` });
});

app.get('/api/admin/orders', requireAdmin, (_req, res) => {
  const orders = db.prepare('SELECT * FROM orders ORDER BY created_at DESC').all() as any[];
  const getItems = db.prepare('SELECT * FROM order_items WHERE order_id = ?');
  res.json({ orders: orders.map((o) => ({ ...o, items: getItems.all(o.id) })) });
});

app.patch('/api/admin/orders/:id/status', requireAdmin, (req, res) => {
  const orderId = String(req.params.id);
  const status = String(req.body?.status || '');

  try {
    const result = applyOrderStatusTransition(orderId, status);
    res.json(result);
  } catch (err: any) {
    res.status(err.statusCode || 400).json({ error: err.message });
  }
});

app.get('/api/admin/categories', requireAdmin, (_req, res) => {
  const categories = db.prepare('SELECT * FROM categories ORDER BY sort_order ASC, id ASC').all();
  res.json({ categories });
});

app.post('/api/admin/categories', requireAdmin, (req, res) => {
  const { name_en, name_bn, description_bn = '', sort_order = 20 } = req.body ?? {};
  if (!name_en || !name_bn) {
    res.status(400).json({ error: 'Both English and Bengali category names are required.' });
    return;
  }
  const baseSlug = sanitizeSlug(String(name_en));
  const exists = db.prepare('SELECT id FROM categories WHERE slug = ?').get(baseSlug);
  const slug = exists ? `${baseSlug}-${crypto.randomInt(10, 99)}` : baseSlug;

  const info = db
    .prepare('INSERT INTO categories (slug, name_en, name_bn, description_bn, sort_order, is_active) VALUES (?, ?, ?, ?, ?, 1)')
    .run(slug, String(name_en).trim(), String(name_bn).trim(), String(description_bn).trim(), Number(sort_order));
  const category = db.prepare('SELECT * FROM categories WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json({ category });
});

app.put('/api/admin/categories/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM categories WHERE id = ?').get(id) as any;
  if (!existing) {
    res.status(404).json({ error: 'Category not found.' });
    return;
  }
  const {
    name_en = existing.name_en,
    name_bn = existing.name_bn,
    description_bn = existing.description_bn,
    sort_order = existing.sort_order,
    is_active = existing.is_active,
  } = req.body ?? {};
  db.prepare('UPDATE categories SET name_en = ?, name_bn = ?, description_bn = ?, sort_order = ?, is_active = ? WHERE id = ?').run(
    String(name_en).trim(),
    String(name_bn).trim(),
    String(description_bn).trim(),
    Number(sort_order),
    is_active ? 1 : 0,
    id
  );
  res.json({ category: db.prepare('SELECT * FROM categories WHERE id = ?').get(id) });
});

app.delete('/api/admin/categories/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM categories WHERE id = ?').get(id) as any;
  if (!existing) {
    res.status(404).json({ error: 'Category not found.' });
    return;
  }
  const count = (
    db.prepare('SELECT COUNT(*) as c FROM products WHERE category_slug = ?').get(existing.slug) as { c: number }
  ).c;
  if (count > 0) {
    res.status(400).json({
      error: `Cannot delete "${existing.name_en}" while ${count} product(s) belong to it. Reassign or hide it instead.`,
    });
    return;
  }
  db.prepare('DELETE FROM categories WHERE id = ?').run(id);
  res.json({ ok: true });
});

app.get('/api/admin/banners', requireAdmin, (_req, res) => {
  res.json({ banners: db.prepare('SELECT * FROM banners ORDER BY sort_order ASC, id ASC').all() });
});

app.post('/api/admin/banners', requireAdmin, (req, res) => {
  const {
    title_bn,
    title_en,
    subtitle_bn = '',
    subtitle_en = '',
    cta_text_bn = 'সংগ্রহ দেখুন',
    cta_text_en = 'Explore',
    image_url,
    target_category = 'all',
  } = req.body ?? {};
  if (!title_bn || !title_en || typeof image_url !== 'string' || !isSafeMediaUrl(image_url)) {
    res.status(400).json({ error: 'Banner titles and a valid image URL are required.' });
    return;
  }
  const info = db
    .prepare(
      `INSERT INTO banners (title_bn, title_en, subtitle_bn, subtitle_en, cta_text_bn, cta_text_en, image_url, target_category, is_active, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 10)`
    )
    .run(title_bn, title_en, subtitle_bn, subtitle_en, cta_text_bn, cta_text_en, image_url.trim(), target_category);
  res.status(201).json({ banner: db.prepare('SELECT * FROM banners WHERE id = ?').get(info.lastInsertRowid) });
});

app.put('/api/admin/banners/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM banners WHERE id = ?').get(id) as any;
  if (!existing) {
    res.status(404).json({ error: 'Banner not found.' });
    return;
  }
  const {
    title_bn = existing.title_bn,
    title_en = existing.title_en,
    subtitle_bn = existing.subtitle_bn,
    subtitle_en = existing.subtitle_en,
    cta_text_bn = existing.cta_text_bn,
    cta_text_en = existing.cta_text_en,
    image_url = existing.image_url,
    target_category = existing.target_category,
    is_active = existing.is_active,
  } = req.body ?? {};
  if (typeof image_url !== 'string' || !isSafeMediaUrl(image_url)) {
    res.status(400).json({ error: 'A valid banner image URL is required.' });
    return;
  }
  db.prepare(
    `UPDATE banners SET title_bn = ?, title_en = ?, subtitle_bn = ?, subtitle_en = ?, cta_text_bn = ?, cta_text_en = ?, image_url = ?, target_category = ?, is_active = ? WHERE id = ?`
  ).run(title_bn, title_en, subtitle_bn, subtitle_en, cta_text_bn, cta_text_en, image_url.trim(), target_category, is_active ? 1 : 0, id);
  res.json({ banner: db.prepare('SELECT * FROM banners WHERE id = ?').get(id) });
});

app.delete('/api/admin/banners/:id', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM banners WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

app.get('/api/admin/coupons', requireAdmin, (_req, res) => {
  res.json({ coupons: db.prepare('SELECT * FROM coupons ORDER BY id DESC').all() });
});

app.post('/api/admin/coupons', requireAdmin, (req, res) => {
  const { code, discount_type = 'percent', discount_value, min_order = 0, max_discount = null } = req.body ?? {};
  const parsedDiscount = Number(discount_value);
  const parsedMinOrder = Number(min_order);
  const parsedMaxDiscount =
    max_discount !== null && max_discount !== undefined && max_discount !== ''
      ? Number(max_discount)
      : null;

  if (typeof code !== 'string' || !code.trim() || !Number.isFinite(parsedDiscount) || parsedDiscount <= 0) {
    res.status(400).json({ error: 'Coupon code and positive discount value required.' });
    return;
  }
  if (!Number.isFinite(parsedMinOrder) || parsedMinOrder < 0) {
    res.status(400).json({ error: 'Minimum order must be a valid non-negative number.' });
    return;
  }
  if (parsedMaxDiscount !== null && (!Number.isFinite(parsedMaxDiscount) || parsedMaxDiscount <= 0)) {
    res.status(400).json({ error: 'Max discount must be a positive number.' });
    return;
  }
  const cleanCode = code.trim().toUpperCase();
  const info = db
    .prepare('INSERT INTO coupons (code, discount_type, discount_value, min_order, max_discount, is_active) VALUES (?, ?, ?, ?, ?, 1)')
    .run(cleanCode, discount_type === 'fixed' ? 'fixed' : 'percent', parsedDiscount, parsedMinOrder, parsedMaxDiscount);
  res.status(201).json({ coupon: db.prepare('SELECT * FROM coupons WHERE id = ?').get(info.lastInsertRowid) });
});

app.patch('/api/admin/coupons/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT is_active FROM coupons WHERE id = ?').get(id) as any;
  if (!existing) {
    res.status(404).json({ error: 'Coupon not found.' });
    return;
  }
  const nextActive = existing.is_active ? 0 : 1;
  db.prepare('UPDATE coupons SET is_active = ? WHERE id = ?').run(nextActive, id);
  res.json({ coupon: db.prepare('SELECT * FROM coupons WHERE id = ?').get(id) });
});

app.get('/api/admin/customers', requireAdmin, (_req, res) => {
  const customers = db
    .prepare(
      `SELECT u.id, u.full_name, u.email, u.phone, u.role, u.vendor_status, u.created_at,
        COUNT(o.id) as order_count,
        COALESCE(SUM(CASE WHEN o.status != 'Cancelled' THEN o.total_amount ELSE 0 END), 0) as total_spent
       FROM users u
       LEFT JOIN orders o ON o.user_id = u.id
       WHERE u.role != 'admin'
       GROUP BY u.id
       ORDER BY u.created_at DESC`
    )
    .all();
  res.json({ customers });
});

app.get('/api/admin/customers/:id/orders', requireAdmin, (req, res) => {
  const customerId = Number(req.params.id);
  if (!Number.isInteger(customerId)) {
    res.status(400).json({ error: 'Invalid customer ID.' });
    return;
  }
  const orders = db
    .prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC')
    .all(customerId) as any[];
  const getItems = db.prepare('SELECT * FROM order_items WHERE order_id = ?');
  res.json({ orders: orders.map((o) => ({ ...o, items: getItems.all(o.id) })) });
});

app.get('/api/admin/settings', requireAdmin, (_req, res) => {
  res.json({ settings: parsePublicSettings() });
});

app.put('/api/admin/settings', requireAdmin, (req, res) => {
  const {
    whatsapp_number,
    whatsapp_number_2,
    delivery_dhaka,
    delivery_outside_dhaka,
    free_delivery_threshold,
  } = req.body ?? {};

  const upsert = db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  );

  if (whatsapp_number !== undefined) {
    const cleanWa = normalizeWhatsAppStorage(String(whatsapp_number));
    if (cleanWa && (cleanWa.length < 10 || cleanWa.length > 15)) {
      res.status(400).json({ error: 'Please enter a valid WhatsApp Order 1 number (e.g. +8801923191973).' });
      return;
    }
    upsert.run('whatsapp_number', cleanWa);
  }
  if (whatsapp_number_2 !== undefined) {
    const cleanWa2 = normalizeWhatsAppStorage(String(whatsapp_number_2));
    if (cleanWa2 && (cleanWa2.length < 10 || cleanWa2.length > 15)) {
      res.status(400).json({ error: 'Please enter a valid WhatsApp Order 2 number (e.g. +8801921379332).' });
      return;
    }
    upsert.run('whatsapp_number_2', cleanWa2);
  }
  if (delivery_dhaka !== undefined) {
    const val = Number(delivery_dhaka);
    if (!Number.isFinite(val) || val < 0) {
      res.status(400).json({ error: 'Dhaka delivery charge must be a valid non-negative number.' });
      return;
    }
    upsert.run('delivery_dhaka', String(val));
  }
  if (delivery_outside_dhaka !== undefined) {
    const val = Number(delivery_outside_dhaka);
    if (!Number.isFinite(val) || val < 0) {
      res.status(400).json({ error: 'Outside Dhaka delivery charge must be a valid non-negative number.' });
      return;
    }
    upsert.run('delivery_outside_dhaka', String(val));
  }
  if (free_delivery_threshold !== undefined) {
    const val = Number(free_delivery_threshold);
    if (!Number.isFinite(val) || val < 0) {
      res.status(400).json({ error: 'Free delivery threshold must be a valid non-negative number.' });
      return;
    }
    upsert.run('free_delivery_threshold', String(val));
  }

  res.json({ settings: parsePublicSettings() });
});

app.post('/api/admin/ai/copywrite', requireAdmin, async (req, res) => {
  const { brief, categoryName = 'General' } = req.body ?? {};
  if (typeof brief !== 'string' || brief.trim().length < 3) {
    res.status(400).json({ error: 'Provide a short product brief first.' });
    return;
  }
  try {
    const copy = await generateProductCopy(brief.trim(), String(categoryName));
    res.json(copy);
  } catch (err: any) {
    res.status(502).json({ error: err?.message || 'AI copywriting failed.' });
  }
});

// ---------------- VITE / STATIC SERVING ----------------

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

async function startServer() {
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Ponnomela server running on http://0.0.0.0:${PORT}`);
  });

  const shutdown = (signal: string) => {
    console.log(`[Ponnomela] Received ${signal}, closing HTTP server and SQLite...`);
    httpServer.close(() => {
      try {
        db.close();
      } catch {
        // ignore if already closed
      }
      process.exit(0);
    });
    setTimeout(() => {
      try {
        db.close();
      } catch {
        // ignore
      }
      process.exit(0);
    }, 8000).unref();
  };

  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
}

startServer();
