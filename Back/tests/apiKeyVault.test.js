const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const express = require('express');
const jwt = require('jsonwebtoken');
const ApiKey = require('../models/ApiKey');
const rotasApiKeys = require('../routes/apiKeys');
const {
  ApiKeyVaultError,
  descriptografarApiKey,
  listarStatusApiKeys,
  obterApiKey,
  criptografarApiKey
} = require('../utils/apiKeyVault');

function restaurarEnv(nome, valor) {
  if (valor === undefined) delete process.env[nome];
  else process.env[nome] = valor;
}

test('cofre cifra e decifra chaves e rejeita chave mestra malformada', t => {
  const anterior = process.env.API_KEYS_ENCRYPTION_KEY;
  process.env.API_KEYS_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
  t.after(() => restaurarEnv('API_KEYS_ENCRYPTION_KEY', anterior));

  const secret = 'sentinel-api-key-123';
  const encrypted = criptografarApiKey(secret);
  assert.notEqual(encrypted.ciphertext, Buffer.from(secret).toString('base64'));
  assert.equal(descriptografarApiKey(encrypted), secret);

  process.env.API_KEYS_ENCRYPTION_KEY = 'invalid';
  assert.throws(() => criptografarApiKey(secret), error =>
    error instanceof ApiKeyVaultError && error.statusCode === 503);
});

test('cofre usa fallback de ambiente e status não revela credenciais', async t => {
  const anterior = process.env.GROQ_API_KEY;
  process.env.GROQ_API_KEY = 'sentinel-env-key';
  t.after(() => restaurarEnv('GROQ_API_KEY', anterior));

  t.mock.method(ApiKey, 'findOne', () => ({
    select() { return this; },
    lean: async () => null
  }));
  t.mock.method(ApiKey, 'find', () => ({
    lean: async () => []
  }));

  assert.equal(await obterApiKey('groq'), 'sentinel-env-key');
  const status = await listarStatusApiKeys();
  assert.equal(status.find(item => item.provider === 'groq').source, 'environment');
  assert.equal(JSON.stringify(status).includes('sentinel-env-key'), false);
  await assert.rejects(obterApiKey('unknown'), error =>
    error instanceof ApiKeyVaultError && error.statusCode === 400);
});

test('rotas de chave de API exigem admin e nunca retornam o segredo', async t => {
  const jwtAnterior = process.env.JWT_SECRET;
  const masterAnterior = process.env.API_KEYS_ENCRYPTION_KEY;
  process.env.JWT_SECRET = 'api-key-test-jwt-secret';
  process.env.API_KEYS_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
  t.after(() => {
    restaurarEnv('JWT_SECRET', jwtAnterior);
    restaurarEnv('API_KEYS_ENCRYPTION_KEY', masterAnterior);
  });

  let cadastrada = false;
  t.mock.method(ApiKey, 'findOneAndUpdate', async (filter, update) => {
    cadastrada = true;
    assert.equal(filter.provider, 'openai');
    assert.equal(update.$set.ciphertext.includes('sentinel-openai-key'), false);
    return { provider: filter.provider, ...update.$set };
  });
  t.mock.method(ApiKey, 'find', () => ({
    lean: async () => cadastrada ? [{ provider: 'openai' }] : []
  }));
  t.mock.method(ApiKey, 'deleteOne', async () => {
    cadastrada = false;
  });

  const app = express();
  app.use(express.json());
  app.use('/api/configuracoes/api-keys', rotasApiKeys);
  const server = app.listen(0, '127.0.0.1');

  try {
    await new Promise(resolve => server.once('listening', resolve));
    const url = `http://127.0.0.1:${server.address().port}/api/configuracoes/api-keys`;
    const semLogin = await fetch(url);
    assert.equal(semLogin.status, 401);

    const tokenUsuario = jwt.sign({ perfil: 'usuario' }, process.env.JWT_SECRET);
    const proibido = await fetch(url, { headers: { authorization: `Bearer ${tokenUsuario}` } });
    assert.equal(proibido.status, 403);

    const tokenAdmin = jwt.sign({ perfil: 'admin' }, process.env.JWT_SECRET);
    const headers = { authorization: `Bearer ${tokenAdmin}`, 'content-type': 'application/json' };
    const salvo = await fetch(`${url}/openai`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ apiKey: 'sentinel-openai-key' })
    });
    assert.equal(salvo.status, 200);
    const respostaSalvar = await salvo.json();
    assert.equal(JSON.stringify(respostaSalvar).includes('sentinel-openai-key'), false);

    const status = await fetch(url, { headers });
    assert.equal(status.status, 200);
    const respostaStatus = await status.json();
    assert.equal(JSON.stringify(respostaStatus).includes('sentinel-openai-key'), false);
    assert.equal(respostaStatus.providers.find(item => item.provider === 'openai').configured, true);

    const removido = await fetch(`${url}/openai`, { method: 'DELETE', headers });
    assert.equal(removido.status, 200);
    assert.equal((await removido.json()).configured, false);
  } finally {
    await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
  }
});
