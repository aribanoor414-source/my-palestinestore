'use strict';

const { stripeReady } = require('../../lib/stripe');
const { json } = require('../../lib/http');

exports.handler = async () => {
  return json(200, { stripeConfigured: stripeReady(), currency: 'GBP' });
};
