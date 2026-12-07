'use strict';

function json(statusCode, data) {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    },
    body: JSON.stringify(data)
  };
}

function readJsonBody(event) {
  try {
    const raw = event.isBase64Encoded
      ? Buffer.from(event.body || '', 'base64').toString('utf8')
      : event.body || '{}';
    return { data: raw ? JSON.parse(raw) : {} };
  } catch (err) {
    return { error: 'Invalid request body.' };
  }
}

function requestBaseUrl(event) {
  if (process.env.URL) return process.env.URL.replace(/\/+$/, '');
  const headers = event.headers || {};
  const proto = headers['x-forwarded-proto'] || 'https';
  const host = headers['x-forwarded-host'] || headers.host || '';
  return `${proto}://${host}`.replace(/\/+$/, '');
}

module.exports = { json, readJsonBody, requestBaseUrl };
