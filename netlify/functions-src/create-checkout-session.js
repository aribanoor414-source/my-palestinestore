'use strict';

const { getStripe } = require('../../lib/stripe');
const { json, readJsonBody, requestBaseUrl } = require('../../lib/http');
const store = require('../../lib/store');

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return json(405, { error: 'Method not allowed' });
  }

  const stripe = getStripe();
  if (!stripe) {
    return json(503, {
      error:
        'Online card payment is not switched on yet. Add STRIPE_SECRET_KEY in Netlify → Site configuration → Environment variables, then redeploy.'
    });
  }

  const parsed = readJsonBody(event);
  if (parsed.error) return json(400, { error: parsed.error });
  const payload = parsed.data && typeof parsed.data === 'object' ? parsed.data : {};

  const rawItems = Array.isArray(payload.items) ? payload.items : [];
  if (!rawItems.length) return json(400, { error: 'Your basket is empty.' });
  if (rawItems.length > store.MAX_LINES) return json(400, { error: 'Too many different items in the basket.' });

  const customerCheck = store.validateCustomer(payload.customer);
  if (customerCheck.error) return json(400, { error: customerCheck.error });
  const customer = customerCheck.customer;

  let catalog;
  try {
    catalog = await store.getCatalogById();
  } catch (err) {
    console.error('Catalog load failed:', err);
    return json(502, { error: 'Could not check product prices. Please try again.' });
  }

  const lines = [];
  for (const rawItem of rawItems) {
    const resolved = store.resolveLine(rawItem, catalog);
    if (resolved.error) return json(400, { error: resolved.error });
    lines.push(resolved.line);
  }

  const subtotal = lines.reduce((sum, line) => sum + line.unitPrice * line.qty, 0);
  const grandTotal = Math.round(subtotal * 100) / 100;
  if (!(grandTotal > 0)) return json(400, { error: 'The basket total is invalid.' });
  if (grandTotal > store.MAX_ORDER_GBP) {
    return json(400, { error: 'The basket total is too large. Please contact us directly.' });
  }

  const orderReference = store.makeOrderReference();
  const orderRecord = {
    reference: orderReference,
    createdAt: new Date().toISOString(),
    items: lines.map((line) => ({
      name: line.name,
      price: line.unitPrice,
      quantity: line.qty,
      size: line.size,
      type: line.type,
      color: line.color,
      customText: line.customText
    })),
    customer,
    paymentMethod: 'Stripe (Card)',
    subtotal: grandTotal,
    extraDonation: 0,
    total: grandTotal,
    charityDonation: Math.round(grandTotal * 50) / 100,
    charity: store.CHARITY_LABEL,
    status: 'Awaiting Payment'
  };

  let firebaseKey;
  try {
    firebaseKey = await store.createOrderRecord(orderRecord);
  } catch (err) {
    console.error('Could not save the order to Firebase:', err);
    return json(502, { error: 'Your order could not be saved right now. Please try again in a moment.' });
  }

  const baseUrl = requestBaseUrl(event);

  try {
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      line_items: lines.map((line) => ({
        quantity: line.qty,
        price_data: {
          currency: store.CURRENCY,
          unit_amount: Math.round(line.unitPrice * 100),
          product_data: {
            name: store.stripeDisplayName(line),
            metadata: { productId: line.id.slice(0, 200) }
          }
        }
      })),
      customer_email: customer.email || undefined,
      client_reference_id: orderReference,
      metadata: { firebaseKey, orderReference },
      payment_intent_data: {
        metadata: { firebaseKey, orderReference },
        description: `mypalestine.co.uk order ${orderReference}`
      },
      billing_address_collection: 'auto',
      success_url: `${baseUrl}/?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${baseUrl}/?checkout=cancel`
    });

    await store.patchOrderRecord(firebaseKey, { stripeSessionId: session.id }).catch(() => {});

    console.log(`[stripe] Checkout session created for ${orderReference} (£${grandTotal.toFixed(2)}).`);
    return json(200, { url: session.url, id: session.id, reference: orderReference });
  } catch (err) {
    console.error('Stripe session creation failed:', err);
    await store.patchOrderRecord(firebaseKey, {
      status: 'Payment Failed',
      paymentError: String((err && err.message) || 'Stripe session creation failed').slice(0, 300)
    }).catch(() => {});
    return json(502, { error: 'Could not start the secure payment. Please try again.' });
  }
};
