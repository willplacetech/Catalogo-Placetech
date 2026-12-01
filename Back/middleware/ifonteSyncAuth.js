const crypto = require('node:crypto');

function hash(valor) {
  return crypto.createHash('sha256').update(valor).digest();
}

function requireIfonteSyncToken(req, res, next) {
  const esperado = process.env.IFONTE_SYNC_TOKEN;
  if (!esperado) {
    return res.status(503).json({ erro: 'Autenticação da sincronização iFonte não está configurada.' });
  }

  const token = /^Bearer\s+([^\s]+)$/i.exec(req.get('authorization') || '')?.[1] || '';
  if (!crypto.timingSafeEqual(hash(token), hash(esperado))) {
    return res.status(401).json({ erro: 'Token de sincronização inválido ou ausente.' });
  }

  return next();
}

module.exports = { requireIfonteSyncToken };
