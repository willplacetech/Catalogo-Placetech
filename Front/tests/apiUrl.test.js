import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApiBaseUrl } from '../src/services/apiUrl.js';

test('usa a API local somente no navegador em localhost', () => {
  assert.equal(
    createApiBaseUrl({ hostname: 'localhost', isNativePlatform: false }),
    'http://localhost:5000/api'
  );
});

test('usa a API remota no WebView Android mesmo com hostname localhost', () => {
  assert.equal(
    createApiBaseUrl({ hostname: 'localhost', isNativePlatform: true }),
    'https://back-ka2g.onrender.com/api'
  );
});

test('prioriza a URL da API configurada no build', () => {
  assert.equal(
    createApiBaseUrl({
      hostname: 'localhost',
      isNativePlatform: true,
      configuredApiUrl: 'https://api.example.test'
    }),
    'https://api.example.test/api'
  );
});
