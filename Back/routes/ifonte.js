const express = require('express');
const { requireAdmin } = require('../middleware/auth');
const IfonteSyncExecution = require('../models/IfonteSyncExecution');
const { criarSincronizador } = require('../services/ifonteSync');
const { criarColetorPublico } = require('../services/ifontePublicCrawler');
const { criarRepositorioIfonte } = require('../services/ifonteRepository');
const Produto = require('../models/Produto');

function criarRotasIfonte(modeloExecucao = IfonteSyncExecution) {
  const router = express.Router();

  router.get('/historico', requireAdmin, async (req, res) => {
    const rawLimit = req.query.limite;
    const limite = rawLimit === undefined ? 30 : Number(rawLimit);
    if (!Number.isInteger(limite) || limite < 1 || limite > 100) {
      return res.status(400).json({ erro: 'limite deve ser um inteiro entre 1 e 100.' });
    }

    try {
      const execucoes = await modeloExecucao.find()
        .sort({ startedAt: -1 })
        .limit(limite)
        .lean();
      return res.json({ execucoes });
    } catch (erro) {
      console.error('Erro ao consultar histórico iFonte:', erro);
      return res.status(500).json({ erro: 'Não foi possível consultar o histórico iFonte.' });
    }
  });

  router.post('/sync', requireAdmin, async (req, res) => {
    try {
      const crawler = await criarColetorPublico();
      const repository = criarRepositorioIfonte({ Produto, Execucao: IfonteSyncExecution });
      const sincronizador = criarSincronizador({ crawler, repository });
      const resultado = await sincronizador.executar({ dryRun: false, maxProducts: Infinity });
      return res.json({ status: 'completed', resultado });
    } catch (erro) {
      console.error('Erro na sincronização iFonte:', erro);
      return res.status(500).json({ erro: erro.message || 'Erro desconhecido na sincronização.' });
    }
  });

  return router;
}

module.exports = criarRotasIfonte;
