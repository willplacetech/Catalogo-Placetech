const {
  ApiKeyVaultError,
  listarStatusApiKeys,
  removerApiKey,
  salvarApiKey
} = require('../utils/apiKeyVault');

function responderErro(res, error, fallback) {
  if (error instanceof ApiKeyVaultError) {
    return res.status(error.statusCode).json({ error: error.message });
  }
  console.error(fallback);
  return res.status(500).json({ error: fallback });
}

exports.listar = async (_req, res) => {
  try {
    return res.json({ providers: await listarStatusApiKeys() });
  } catch (error) {
    return responderErro(res, error, 'Não foi possível carregar o status das chaves de API.');
  }
};

exports.salvar = async (req, res) => {
  try {
    await salvarApiKey(req.params.provider, req.body?.apiKey);
    return res.json({ sucesso: true, provider: req.params.provider, configured: true, source: 'settings' });
  } catch (error) {
    return responderErro(res, error, 'Não foi possível salvar a chave de API.');
  }
};

exports.remover = async (req, res) => {
  try {
    await removerApiKey(req.params.provider);
    const providers = await listarStatusApiKeys();
    const provider = providers.find(item => item.provider === req.params.provider);
    return res.json({ sucesso: true, ...provider });
  } catch (error) {
    return responderErro(res, error, 'Não foi possível remover a chave de API.');
  }
};
