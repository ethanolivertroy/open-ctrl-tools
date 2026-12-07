'use strict';

const jwt = require('jsonwebtoken');

function signSessionToken(payload, signingKeyPem) {
  return jwt.sign(payload, signingKeyPem, {
    algorithm: 'RS256',
    expiresIn: '15m',
    issuer: 'ledger-api.example',
  });
}

function verifySessionToken(token, publicKeyPem) {
  return jwt.verify(token, publicKeyPem, {
    algorithms: ['RS256'],
    issuer: 'ledger-api.example',
  });
}

module.exports = { signSessionToken, verifySessionToken };
