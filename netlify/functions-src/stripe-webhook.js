'use strict';

const { getStripe, webhookSecret } = require('../../lib/stripe');
const { json } = require('../../lib/http');
const store = require('../../lib/store');

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: 'Method not allowed' };
  }

  const stripe = getStripe();
  if (!stripe) {
    return { statusCode: 503, body: 'Stripe is not configured on the server.' };
  }

  const secret = webhookSecret();
  if (!secret) {
    // Without a signing secret we cannot trust the payload, so we ignore it.
    // Orders are still confirmed by the success-page status check.
    console.warn('[webhook] Received an event but STRIPE_WEBHOOK_SECRET is not set — ignoring it.');
    return json(200, { received: true, ignored: 'no webhook secret configured' });
  }

  let stripeEvent;
  try {
    const payloadBuffer = event.isBase64Encoded
      ? Buffer.from(event.body || '', 'base64')
      : Buffer.from(event.body || '', 'utf8');
    const signature = event.headers['stripe-signature'] || event.headers['Stripe-Signature'];
    stripeEvent = stripe.webhooks.constructEvent(payloadBuffer, signature, secret);
  } catch (err) {
    console.error('[webhook] Signature verification failed:', err.message);
    return { statusCode: 400, body: `Webhook Error: ${err.message}` };
  }

  try {
    if (
      stripeEvent.type === 'checkout.session.completed' ||
      stripeEvent.type === 'checkout.session.async_payment_succeeded'
    ) {
      const session = stripeEvent.data.object;
      if (session.payment_status === 'paid') {
        await store.markOrderPaid(session.metadata && session.metadata.firebaseKey, session);
      }
    }
    return json(200, { received: true });
  } catch (err) {
    console.error('[webhook] Processing failed:', err);
    return json(500, { error: 'Webhook processing failed' });
  }
};
