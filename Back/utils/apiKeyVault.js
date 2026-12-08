const crypto = require('crypto');
const ApiKey = require('../models/ApiKey');

const PROVIDERS = {
  openai: { label: 'OpenAI', environment: ['OPENAI_API_KEY'] },
  groq: { label: 'Groq', environment: ['GROQ_API_KEY'] },
  google: { label: 'Google Gemini', environment: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'] }
};

class ApiKeyVaultError extends Error {
  constructor(message, statusCode = 503) {
    super(message);
    this.name = 'ApiKeyVaultError';
    this.statusCode = statusCode;
  }
}

function providerConfig(provider) {
  const config = PROVIDERS[provider];
  if (!config) throw new ApiKeyVaultError('Provedor de API inválido.', 400);
  return config;
}

function encryptionKey() {
  const value = process.env.API_KEYS_ENCRYPTION_KEY;
  if (typeof value !== 'string' || !/^[a-f\d]{64}$/i.test(value)) {
    throw new ApiKeyVaultError('Configure API_KEYS_ENCRYPTION_KEY no ambiente do backend para salvar ou usar chaves cadastradas.');
  }
  return Buffer.from(value, 'hex');
}

function validarApiKey(value) {
  if (typeof value !== 'string') {
    throw new ApiKeyVaultError('Informe uma chave de API válida.', 400);
  }
  const apiKey = value.trim();
  if (!apiKey || apiKey.length > 512 || /\s/.test(apiKey)) {
    throw new ApiKeyVaultError('A chave deve conter de 1 a 512 caracteres, sem espaços.', 400);
  }
  return apiKey;
}

function criptografarApiKey(apiKey) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(apiKey, 'utf8'), cipher.final()]);
  return {
    ciphertext: ciphertext.toString('base64'),
    iv: iv.toString('base64'),
    authTag: cipher.getAuthTag().toString('base64')
  };
}

function descriptografarApiKey(record) {
  try {
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      encryptionKey(),
      Buffer.from(record.iv, 'base64')
    );
    decipher.setAuthTag(Buffer.from(record.authTag, 'base64'));
    return Buffer.concat([
      decipher.update(Buffer.from(record.ciphertext, 'base64')),
      decipher.final()
    ]).toString('utf8');
  } catch {
    throw new ApiKeyVaultError('Não foi possível descriptografar a chave cadastrada. Verifique API_KEYS_ENCRYPTION_KEY.');
  }
}

async function obterApiKey(provider) {
  const config = providerConfig(provider);
  const cadastrada = await ApiKey.findOne({ provider })
    .select('+ciphertext +iv +authTag')
    .lean();
  if (cadastrada) return descriptografarApiKey(cadastrada);

  for (const variable of config.environment) {
    const value = process.env[variable];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return null;
}

async function listarStatusApiKeys() {
  const cadastradas = await ApiKey.find({}, 'provider').lean();
  const cadastrados = new Set(cadastradas.map(item => item.provider));

  return Object.entries(PROVIDERS).map(([provider, config]) => {
    const source = cadastrados.has(provider)
      ? 'settings'
      : config.environment.some(variable => Boolean(process.env[variable]?.trim()))
        ? 'environment'
        : null;
    return { provider, label: config.label, configured: Boolean(source), source };
  });
}

async function salvarApiKey(provider, value) {
  providerConfig(provider);
  const apiKey = validarApiKey(value);
  const encrypted = criptografarApiKey(apiKey);
  await ApiKey.findOneAndUpdate(
    { provider },
    { $set: { ...encrypted } },
    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
  );
}

async function removerApiKey(provider) {
  providerConfig(provider);
  await ApiKey.deleteOne({ provider });
}

module.exports = {
  ApiKeyVaultError,
  PROVIDERS,
  descriptografarApiKey,
  listarStatusApiKeys,
  obterApiKey,
  removerApiKey,
  salvarApiKey,
  criptografarApiKey
};
