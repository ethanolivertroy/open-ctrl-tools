'use strict';

const crypto = require('node:crypto');

// Wraps per-export AES-256-GCM data encryption keys with an RSA-2048 public key.
// Customer compliance exports are retained in external archive buckets for 7 years.
function wrapExportKey(dataKeyBuffer, recipientPublicKeyPem) {
  return crypto.publicEncrypt(
    {
      key: recipientPublicKeyPem,
      padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: 'sha256',
    },
    dataKeyBuffer,
  );
}

function generateArchiveKeyPair() {
  return crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
}

module.exports = { wrapExportKey, generateArchiveKeyPair };
