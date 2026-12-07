'use strict';

const { getStripe } = require('../../lib/stripe');
const { json } = require('../../lib/http');
const store = require('../../lib/store');

exports.handler = async (event) => {
  if (event.httpMethod !== 'GET') {
    return json(405, { error: 'Method not allowed' });
  }

  const stripe = getStripe();
  if (!stripe) {
    return json(503, { error: 'Online card payment is not switched on yet.' });
  }

  const sessionId = String((event.queryStringParameters || {}).session_id || '');
  if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId)) {
    return json(400, { error: 'Missing or invalid checkout session id.' });
  }

  try {
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    const paid = session.payment_status === 'paid';
    const firebaseKey = session.metadata && session.metadata.firebaseKey;

    if (paid) {
      await store.markOrderPaid(firebaseKey, session).catch((err) =>
        console.error('Could not mark order paid:', err.message)
      );
    }

    return json(200, {
      paid,
      status: session.status,
      paymentStatus: session.payment_status,
      reference: session.client_reference_id || '',
      total: (session.amount_total || 0) / 100,
      currency: (session.currency || store.CURRENCY).toUpperCase(),
      customerEmail: (session.customer_details && session.customer_details.email) || ''
    });
  } catch (err) {
    console.error('Could not retrieve checkout session:', err.message);
    return json(404, { error: 'Payment session not found. If money was taken, please contact us.' });
  }
};
