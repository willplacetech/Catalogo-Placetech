const express = require('express');
const rateLimit = require('express-rate-limit');
const { requireAdmin } = require('../middleware/auth');
const IfonteSyncExecution = require('../models/IfonteSyncExecution');
const { main } = require('../scripts/sincronizar-ifonte');

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 2,
  message: { erro: 'Muitas solicitações. Tente novamente em 15 minutos.' },
  standardHeaders: true,
  legacyHeaders: false
});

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

  router.post('/sincronizar', requireAdmin, limiter, async (req, res) => {
    try {
      await main();
      res.json({ sucesso: true, mensagem: 'Sincronização iFonte iniciada.' });
    } catch (erro) {
      console.error('Erro na sincronização iFonte via API:', erro.message);
      res.status(500).json({ erro: 'Não foi possível iniciar a sincronização.' });
    }
  });

  return router;
}

module.exports = criarRotasIfonte;
