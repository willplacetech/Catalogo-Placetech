const express = require('express');
const rateLimit = require('express-rate-limit');
const { requireAdmin } = require('../middleware/auth');
const { requireIfonteSyncToken } = require('../middleware/ifonteSyncAuth');
const IfonteSyncExecution = require('../models/IfonteSyncExecution');
const { validarSnapshot } = require('../services/ifonteSnapshot');

function criarRotasIfonte(modeloExecucao = IfonteSyncExecution, {
  aplicadorSnapshot = null,
  autenticarSnapshot = requireIfonteSyncToken
} = {}) {
  const router = express.Router();
  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 2,
    message: { erro: 'Muitas solicitações. Tente novamente em 15 minutos.' },
    standardHeaders: true,
    legacyHeaders: false
  });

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

  router.post('/snapshot', autenticarSnapshot, limiter, express.json({ limit: '10mb' }), async (req, res) => {
    if (!aplicadorSnapshot) {
      return res.status(503).json({ erro: 'Aplicador de snapshots iFonte não está configurado.' });
    }

    const startedAt = new Date();
    try {
      validarSnapshot(req.body?.snapshot, req.body?.cobertura);
    } catch (erro) {
      return res.status(400).json({ erro: erro.message });
    }

    try {
      const execucao = await aplicadorSnapshot.executar({
        snapshot: req.body.snapshot,
        cobertura: req.body.cobertura
      });
      if (execucao?.status !== 'completed') {
        throw new Error('Aplicação do snapshot não foi concluída.');
      }
      return res.json({ sucesso: true, execucao });
    } catch (erro) {
      console.error('Erro ao aplicar snapshot iFonte:', erro.message);
      try {
        await modeloExecucao.create({
          mode: 'apply',
          status: 'failed',
          startedAt,
          completedAt: new Date(),
          falhas: [{ mensagem: 'Falha ao aplicar o snapshot iFonte.' }]
        });
      } catch (erroHistorico) {
        console.error('Erro ao registrar falha da sincronização iFonte:', erroHistorico.message);
      }
      return res.status(500).json({ erro: 'Não foi possível aplicar o snapshot iFonte.' });
    }
  });

  router.post('/sincronizar', requireAdmin, limiter, (req, res) => {
    return res.status(410).json({
      erro: 'Sincronização direta desativada. Execute o workflow de monitoramento iFonte.'
    });
  });

  router.use((erro, req, res, next) => {
    if (erro.type === 'entity.too.large') {
      return res.status(413).json({ erro: 'Snapshot iFonte excede o limite de 10 MiB.' });
    }
    if (erro.type === 'entity.parse.failed') {
      return res.status(400).json({ erro: 'JSON do snapshot iFonte inválido.' });
    }
    return next(erro);
  });

  return router;
}

module.exports = criarRotasIfonte;
