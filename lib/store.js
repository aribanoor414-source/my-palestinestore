'use strict';

// Shared store logic for both Netlify Functions and the local dev server.
// Prices are always recalculated here from the product catalog, never trusted
// from the browser.

const FALLBACK_PRODUCTS = require('./products-fallback.json');

const CURRENCY = 'gbp';
const MAX_LINE_QTY = 50;
const MAX_LINES = 40;
const MAX_ORDER_GBP = 10000;
const CHARITY_LABEL = 'Humanity Care Relief (HCR) - Registered Charity 1175000';
const GIFT_CARD_RE = /^giftcard-(\d+(?:\.\d{1,2})?)$/;
const CATALOG_TTL_MS = 60 * 1000;

const FIREBASE_DB_URL = (process.env.FIREBASE_DB_URL || 'https://mypalestine-store-default-rtdb.firebaseio.com')
  .trim()
  .replace(/\/+$/, '');

let catalogCache = { byId: null, fetchedAt: 0 };

async function loadCatalogFromFirebase() {
  try {
    const res = await fetch(`${FIREBASE_DB_URL}/store/products.json`, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) return null;
    const data = await res.json();
    const list = Array.isArray(data) ? data : data && typeof data === 'object' ? Object.values(data) : null;
    return Array.isArray(list) && list.length ? list : null;
  } catch (err) {
    console.warn('Catalog fetch from Firebase failed, using bundled fallback:', err.message);
    return null;
  }
}

async function getCatalogById() {
  if (catalogCache.byId && Date.now() - catalogCache.fetchedAt < CATALOG_TTL_MS) {
    return catalogCache.byId;
  }
  const list = (await loadCatalogFromFirebase()) || FALLBACK_PRODUCTS;
  const byId = new Map();
  for (const product of list) {
    if (product && product.id) byId.set(String(product.id), product);
  }
  catalogCache = { byId, fetchedAt: Date.now() };
  return byId;
}

function cleanText(value, max = 120) {
  return String(value == null ? '' : value)
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .trim()
    .slice(0, max);
}

function validateCustomer(raw) {
  const c = raw && typeof raw === 'object' ? raw : {};
  const customer = {
    name: cleanText(c.name, 120),
    phone: cleanText(c.phone, 40),
    email: cleanText(c.email, 254),
    address: cleanText(c.address, 300),
    city: cleanText(c.city, 100),
    postcode: cleanText(c.postcode, 20),
    notes: cleanText(c.notes, 500)
  };
  if (!customer.name || !customer.phone || !customer.address || !customer.city || !customer.postcode) {
    return { error: 'Please complete all required delivery details (name, phone, address, city, postcode).' };
  }
  if (customer.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer.email)) customer.email = '';
  return { customer };
}

// Same pricing rules as the website: size price if set, otherwise base price.
function resolveLine(rawItem, catalog) {
  const item = rawItem && typeof rawItem === 'object' ? rawItem : {};
  const id = cleanText(item.id, 80);
  if (!id) return { error: 'A basket item is missing its product id.' };

  const qty = Math.floor(Number(item.qty));
  if (!Number.isFinite(qty) || qty < 1 || qty > MAX_LINE_QTY) {
    return { error: 'A basket item has an invalid quantity.' };
  }

  const gift = id.match(GIFT_CARD_RE);
  if (gift) {
    const amount = Number(gift[1]);
    if (!Number.isFinite(amount) || amount < 1 || amount > 500) {
      return { error: 'A gift card amount is invalid.' };
    }
    return {
      line: {
        id,
        name: `mypalestine.co.uk £${amount} Charity Gift Card`,
        unitPrice: amount,
        qty,
        size: '',
        type: '',
        color: '',
        customText: 'Digital / Printed Voucher'
      }
    };
  }

  const product = catalog.get(id);
  if (!product) {
    return { error: 'A product in the basket is no longer available. Please refresh the page and try again.' };
  }

  const size = cleanText(item.size, 40);
  let unitPrice = Number(product.price);
  if (size && product.sizePrices && Number(product.sizePrices[size]) > 0) {
    unitPrice = Number(product.sizePrices[size]);
  }
  if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
    return { error: 'A product in the basket has no valid price. Please refresh the page and try again.' };
  }

  return {
    line: {
      id,
      name: cleanText(product.name, 120) || 'Product',
      unitPrice,
      qty,
      size,
      type: cleanText(item.type, 60),
      color: cleanText(item.color, 60),
      customText: cleanText(item.customText, 60)
    }
  };
}

function stripeDisplayName(line) {
  const parts = [];
  if (line.size) parts.push(`Size: ${line.size}`);
  if (line.type) parts.push(`Type: ${line.type}`);
  if (line.color) parts.push(`Color: ${line.color}`);
  if (line.customText) parts.push(`Name: ${line.customText}`);
  const suffix = parts.length ? ` — ${parts.join(', ')}` : '';
  return (line.name + suffix).slice(0, 250);
}

function makeOrderReference() {
  return 'MP-' + String(Date.now()).slice(-8);
}

async function firebaseRequest(pathname, options = {}) {
  const res = await fetch(`${FIREBASE_DB_URL}/store/orders${pathname}.json`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    signal: AbortSignal.timeout(6000)
  });
  if (!res.ok) throw new Error(`Firebase request failed with status ${res.status}`);
  return res.json().catch(() => null);
}

async function createOrderRecord(order) {
  const data = await firebaseRequest('', { method: 'POST', body: JSON.stringify(order) });
  if (!data || !data.name) throw new Error('Firebase did not return an order key');
  return data.name;
}

async function patchOrderRecord(key, patch) {
  return firebaseRequest(`/${encodeURIComponent(key)}`, { method: 'PATCH', body: JSON.stringify(patch) });
}

async function getOrderRecord(key) {
  return firebaseRequest(`/${encodeURIComponent(key)}`);
}

async function markOrderPaid(key, session) {
  if (!key) return;
  const order = await getOrderRecord(key);
  if (!order) return;
  if (order.status === 'Paid') return;
  await patchOrderRecord(key, {
    status: 'Paid',
    paidAt: new Date().toISOString(),
    paymentMethod: 'Stripe (Card)',
    stripePaymentIntent: (session && session.payment_intent) || '',
    stripeSessionId: (session && session.id) || ''
  });
  console.log(`[stripe] Order ${order.reference || key} marked as paid.`);
}

module.exports = {
  CURRENCY,
  MAX_LINE_QTY,
  MAX_LINES,
  MAX_ORDER_GBP,
  CHARITY_LABEL,
  getCatalogById,
  cleanText,
  validateCustomer,
  resolveLine,
  stripeDisplayName,
  makeOrderReference,
  createOrderRecord,
  patchOrderRecord,
  getOrderRecord,
  markOrderPaid
};
