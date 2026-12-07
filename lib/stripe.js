'use strict';

const Stripe = require('stripe');

function readStripeConfig() {
  const key = (process.env.STRIPE_SECRET_KEY || '').trim();
  const webhookSecret = (process.env.STRIPE_WEBHOOK_SECRET || '').trim();
  // Stripe secret keys (sk_...) and restricted keys (rk_...) both work.
  const ready = /^(?:sk|rk)_(test|live)_/.test(key) && !/PASTE|YOUR_SECRET/i.test(key);
  return { key, webhookSecret, ready };
}

let cachedClient = null;
let cachedKey = '';

function getStripe() {
  const { key, ready } = readStripeConfig();
  if (!ready) return null;
  if (!cachedClient || cachedKey !== key) {
    cachedClient = new Stripe(key);
    cachedKey = key;
  }
  return cachedClient;
}

function stripeReady() {
  return readStripeConfig().ready;
}

function webhookSecret() {
  return readStripeConfig().webhookSecret;
}

module.exports = { getStripe, stripeReady, webhookSecret };
